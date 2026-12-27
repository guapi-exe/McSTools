//! Read-only import of static block assets. A mod is data, never a plugin:
//! no Java process, class loading, archive extraction or filesystem writes.
use super::batch_archive::{ARCHIVE_LIMIT, extract_filtered};
use anyhow::{Result, ensure};
use std::{collections::HashSet, sync::atomic::AtomicBool};

fn accepts(path: &str) -> bool {
    let Some(path) = path.strip_prefix("assets/") else {
        return false;
    };
    let Some((namespace, asset)) = path.split_once('/') else {
        return false;
    };
    namespace != "minecraft"
        && namespace.len() <= 64
        && path.len() <= 320
        && path.split('/').all(|s| {
            !s.is_empty()
                && !s.starts_with('.')
                && s.bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || b"_.-".contains(&c))
        })
        && (((asset.starts_with("blockstates/")
            || asset.starts_with("models/block/")
            || asset.starts_with("models/blocks/"))
            && asset.ends_with(".json"))
            || ((asset.starts_with("textures/block/") || asset.starts_with("textures/blocks/"))
                && asset.ends_with(".png")))
}

fn read(bytes: &[u8]) -> Result<Vec<u8>> {
    let entries = extract_filtered(bytes, 8192, 48 << 20, &AtomicBool::new(false), accepts)?;
    ensure!(
        entries
            .iter()
            .any(|e| e.archive_name.contains("/blockstates/")),
        "No supported mod blockstates"
    );
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    // Binary IPC avoids JSON arrays containing millions of individual bytes.
    for entry in entries {
        let path = entry.archive_name;
        ensure!(seen.insert(path.clone()), "Duplicate asset");
        ensure!(entry.bytes.len() <= 2 << 20, "Asset too large");
        out.extend_from_slice(&(path.len() as u16).to_le_bytes());
        out.extend_from_slice(&(entry.bytes.len() as u32).to_le_bytes());
        out.extend_from_slice(path.as_bytes());
        out.extend_from_slice(&entry.bytes);
    }
    Ok(out)
}

#[tauri::command]
pub async fn read_mod_assets(
    request: tauri::ipc::Request<'_>,
) -> Result<tauri::ipc::Response, String> {
    let tauri::ipc::InvokeBody::Raw(body) = request.body() else {
        return Err("Expected binary archive".into());
    };
    if body.len() > ARCHIVE_LIMIT {
        return Err("Archive exceeds 128 MiB".into());
    }
    let bytes = body.clone();
    tauri::async_runtime::spawn_blocking(move || {
        read(&bytes)
            .map(tauri::ipc::Response::new)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mod_assets_only_exposes_static_namespaced_assets() {
        use std::sync::Arc;
        for path in [
            "../assets/rails/blockstates/a.json",
            "assets/minecraft/blockstates/torch.json",
            "assets/../blockstates/a.json",
            "assets/rails/models/block/../a.json",
            "assets/rails/blockstates/a.class",
            "assets/rails/textures/block/a.png.js",
            "assets/rails/lang/en_us.json",
        ] {
            assert!(!accepts(path));
        }
        let names = [
            "assets/railways/blockstates/track.json",
            "assets/railways/models/block/track.json",
            "assets/railways/textures/block/rail.png",
            "main/Mod.class",
        ];
        let files = names
            .iter()
            .map(|n| (n.replace('/', "@"), Arc::new(vec![1, 2, 3])))
            .collect::<Vec<_>>();
        let mut zip = Vec::new();
        super::super::batch_archive::write_archive(
            &mut zip,
            &files,
            &AtomicBool::new(false),
            10000,
        )
        .unwrap();
        // Batch writer only emits flat names. Model nested JAR names in both
        // directory records without writing any fixture files.
        for byte in &mut zip {
            if *byte == b'@' {
                *byte = b'/';
            }
        }
        let result = read(&zip).unwrap();
        let text = String::from_utf8_lossy(&result);
        for n in &names[..3] {
            assert!(text.contains(n));
        }
        assert!(!text.contains(".class"));
        zip.truncate(zip.len() - 3);
        assert!(read(&zip).is_err());
    }
}
