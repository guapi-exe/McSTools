use crate::data_files::files::FileManager;
use crate::database::db_apis::schematics_api::find_schematic;
use crate::database::db_control::DatabaseState;
use crate::mcedit::legacy_map;
use crate::modules::blueprint_import::{persist_import, prepare_import};
use crate::modules::modules_data::replace_data::{ReplacementRule, apply_rules};
use crate::utils::blueprint_export::{ExportOptions, encode_named, extension};
use crate::utils::minecraft_data::{je_blocks_data::BlocksData, versions_data::VersionData};
use anyhow::{Context, Result, ensure};
use tauri::Manager;

#[tauri::command]
pub async fn schematic_replacement(
    rules: Vec<ReplacementRule>,
    app: tauri::AppHandle,
) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || replace_copy(&app, &rules))
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())
}

fn replace_copy(app: &tauri::AppHandle, rules: &[ReplacementRule]) -> Result<bool> {
    let id = rules.first().context("请先添加替换规则")?.schematic_id;
    let db = app.state::<DatabaseState>();
    let files = app.state::<FileManager>();
    let versions = app.state::<VersionData>();
    let source = {
        let conn = db.0.get()?;
        find_schematic(&conn, id)?
    };
    let format = source.schematic_type;
    let (mut data, embedded) =
        files.get_schematic_with_version(id, source.version, source.sub_type, format)?;
    ensure!(
        apply_rules(&mut data.blocks, rules)? > 0,
        "没有匹配的方块，或替换前后相同"
    );

    // Use the original file's format, including its Litematica and WorldEdit
    // variants. Older files may rely on the version set in blueprint details.
    let version = embedded.or_else(|| versions.game_version_id(&source.game_version));
    if !matches!(format, 4 | 5) {
        ensure!(version.is_some(), "请先在蓝图详情中设置游戏版本");
    }
    if format == 6 {
        let release = version
            .and_then(legacy_map::legacy_version_for_data_version)
            .context("请先设置正确的旧版游戏版本")?;
        data = legacy_map::normalize_schematic_for_legacy(release, &data)?;
    }
    let options = ExportOptions {
        format,
        subtype: match format {
            2 => source.lm_version,
            3 | 4 => source.sub_type,
            _ => -1,
        },
        include_air: format == 1,
        target_data_version: None,
        overrides: vec![],
    };
    let name = format!("replace_schematic_{id}");
    let bytes = encode_named(&data, &options, version, &name)?;
    drop(data);
    // Validate the encoded file, regenerate its actual palette/counts, and
    // commit file, library record, history and user count together.
    let mut prepared = prepare_import(
        &format!("{name}.{}", extension(format)?),
        bytes,
        &versions,
        &app.state::<BlocksData>(),
    )?;
    prepared.schematic.name = name;
    prepared.schematic.user = source.user;
    prepared.schematic.description = source.description;
    if format == 4 || format == 5 {
        prepared.schematic.game_version = source.game_version;
    }
    let mut conn = db.0.get()?;
    persist_import(&mut conn, &files, prepared, None)?;
    Ok(true)
}
