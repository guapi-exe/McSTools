use crate::database::db_control::DatabaseState;
use crate::database::db_data::{PaginatedResponse, Schematic};
use anyhow::Result;
use r2d2::PooledConnection;
use r2d2_sqlite::SqliteConnectionManager;
use rusqlite::params;
use std::collections::HashMap;
use tauri::State;

/// Mark only the requested library entries as deleted, never touch the files.
/// A stale or invalid selection rolls back, including the local library counter.
pub(crate) fn soft_delete_selection(conn: &mut rusqlite::Connection, ids: &[i64]) -> Result<usize> {
    anyhow::ensure!(
        !ids.is_empty() && ids.iter().all(|id| *id > 0),
        "invalid blueprint selection"
    );
    let unique = ids
        .iter()
        .copied()
        .collect::<std::collections::BTreeSet<_>>();
    let tx = conn.transaction()?;
    let changed = tx.execute(
        "UPDATE schematics SET is_deleted=TRUE, updated_at=strftime('%Y-%m-%d %H:%M:%f', 'now')
         WHERE is_deleted=FALSE AND id IN (SELECT value FROM json_each(?1))",
        [serde_json::to_string(&unique)?],
    )?;
    anyhow::ensure!(changed == unique.len(), "蓝图库已更改，请刷新后重新选择");
    anyhow::ensure!(tx.execute(
        "UPDATE user_data SET schematics=(SELECT COUNT(*) FROM schematics WHERE is_deleted=FALSE) WHERE id=1", [],
    )? == 1, "local user counter is missing");
    tx.commit()?;
    Ok(changed)
}

pub fn update_schematic(
    conn: &mut PooledConnection<SqliteConnectionManager>,
    schematic: Schematic,
) -> Result<i64> {
    let tx = conn.transaction()?;

    tx.execute(
        r#"UPDATE schematics
        SET
            name = ?1,
            description = ?2,
            type = ?3,
            sub_type = ?4,
            sizes = ?5,
            user = ?6,
            version = ?7,
            game_version = ?8,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?9"#,
        params![
            schematic.name,
            schematic.description,
            schematic.schematic_type,
            schematic.sub_type,
            schematic.sizes,
            schematic.user,
            schematic.version,
            schematic.game_version,
            schematic.id
        ],
    )?;

    tx.commit()?;

    Ok(schematic.id)
}

pub fn update_schematic_name(
    conn: &mut PooledConnection<SqliteConnectionManager>,
    name: String,
    description: String,
    schematic_tags: String,
    schematic_id: i64,
) -> Result<i64> {
    let tx = conn.transaction()?;

    tx.execute(
        r#"UPDATE schematics
        SET
            name = ?1,
            description = ?2,
            schematic_tags = ?3,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?4"#,
        params![name, description, schematic_tags, schematic_id],
    )?;

    tx.commit()?;

    Ok(schematic_id)
}

pub fn update_schematic_classification(
    conn: &mut PooledConnection<SqliteConnectionManager>,
    classification: String,
    schematic_id: i64,
) -> Result<i64> {
    let tx = conn.transaction()?;

    tx.execute(
        r#"UPDATE schematics
        SET
            classification = ?1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?2"#,
        params![classification, schematic_id],
    )?;

    tx.commit()?;

    Ok(schematic_id)
}

pub fn update_schematic_lm_version(
    conn: &mut PooledConnection<SqliteConnectionManager>,
    lm_version: i32,
    schematic_id: i64,
) -> Result<i64> {
    let tx = conn.transaction()?;

    tx.execute(
        r#"UPDATE schematics
        SET
            lm_version = ?1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?2"#,
        params![lm_version, schematic_id],
    )?;

    tx.commit()?;

    Ok(schematic_id)
}

pub fn update_schematic_game_version(
    conn: &mut PooledConnection<SqliteConnectionManager>,
    game_version: &str,
    schematic_id: i64,
) -> Result<i64> {
    let tx = conn.transaction()?;

    tx.execute(
        r#"UPDATE schematics
        SET
            game_version = ?1,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?2"#,
        params![game_version, schematic_id],
    )?;

    tx.commit()?;

    Ok(schematic_id)
}

pub fn new_schematic(
    conn: &mut PooledConnection<SqliteConnectionManager>,
    schematic: Schematic,
) -> Result<i64> {
    let tx = conn.transaction()?;
    tx.execute(
        r#"INSERT INTO schematics (
            name, description, type, sub_type,
            sizes, user, version_list, game_version, lm_version
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)"#,
        params![
            schematic.name,
            schematic.description,
            schematic.schematic_type,
            schematic.sub_type,
            schematic.sizes,
            schematic.user,
            schematic.version_list,
            schematic.game_version,
            schematic.lm_version
        ],
    )?;
    let rowid = tx.last_insert_rowid();
    tx.commit()?;

    Ok(rowid)
}

pub fn find_schematic(conn: &rusqlite::Connection, id: i64) -> Result<Schematic> {
    let schematic = conn.query_row(
        "SELECT * FROM schematics WHERE id = ? AND is_deleted = FALSE",
        [id],
        |row| {
            Ok(Schematic {
                id: row.get("id")?,
                name: row.get("name")?,
                description: row.get("description")?,
                schematic_type: row.get("type")?,
                sub_type: row.get("sub_type")?,
                is_deleted: row.get("is_deleted")?,
                sizes: row.get("sizes")?,
                user: row.get("user")?,
                is_upload: row.get("is_upload")?,
                version: row.get("version")?,
                version_list: row.get("version_list")?,
                created_at: row.get("created_at")?,
                updated_at: row.get("updated_at")?,
                schematic_tags: row.get("schematic_tags")?,
                game_version: row.get("game_version")?,
                lm_version: row.get("lm_version")?,
                classification: row.get("classification")?,
            })
        },
    );
    Ok(schematic?)
}

pub fn get_schematic_version(
    conn: &mut PooledConnection<SqliteConnectionManager>,
    id: i64,
) -> Result<i32> {
    let tx = conn.transaction()?;
    let schematic = tx.query_row(
        "SELECT * FROM schematics WHERE id = ? AND is_deleted = FALSE",
        [id],
        |row| Ok(row.get("version")?),
    );
    tx.commit()?;
    Ok(schematic?)
}

#[tauri::command]
pub fn add_schematic(db: State<'_, DatabaseState>, schematic: Schematic) -> Result<i64, String> {
    let mut conn = db.0.get().map_err(|e| e.to_string())?;

    let new = new_schematic(&mut conn, schematic).map_err(|e| e.to_string())?;
    Ok(new)
}

#[tauri::command]
pub fn update_schematic_tauri(
    db: State<'_, DatabaseState>,
    schematic: Schematic,
) -> Result<i64, String> {
    let mut conn = db.0.get().map_err(|e| e.to_string())?;

    let new = update_schematic(&mut conn, schematic).map_err(|e| e.to_string())?;
    Ok(new)
}

#[tauri::command]
pub fn get_schematic(db: State<'_, DatabaseState>, id: i64) -> Result<Schematic, String> {
    let mut conn = db.0.get().map_err(|e| e.to_string())?;
    let schematic = find_schematic(&mut conn, id);
    Ok(schematic.map_err(|e| e.to_string())?)
}
// Folder names and labels are literal comma-delimited entries, not LIKE
// expressions. json_quote also preserves quotes and backslashes in old labels.
const CATEGORY_FILTER: &str = r#"(?2 = '' OR EXISTS (
    SELECT 1 FROM json_each('[' || replace(json_quote(COALESCE(schematic_tags,'')), ',', '","') || ']') j
    WHERE trim(j.value) = ?2
))"#;

#[tauri::command]
pub fn get_schematics(
    db: State<'_, DatabaseState>,
    filter: &str,
    classification_filter: &str,
    page: i32,
    page_size: i32,
    sort_by: Option<String>,
    sort_order: Option<String>,
    schematic_type: Option<i32>,
    game_version: Option<String>,
) -> Result<PaginatedResponse<Schematic>, String> {
    let conn = db.0.get().map_err(|e| e.to_string())?;
    let page = page.max(1);
    let page_size = page_size.clamp(1, 100);

    let offset = i64::from(page - 1) * i64::from(page_size);

    let search_pattern = if filter.is_empty() {
        "".to_string()
    } else {
        format!("%{}%", filter)
    };

    let classification_pattern = classification_filter.trim();
    // -1 / "" mean "no filter" for the optional dimension filters.
    let type_param = schematic_type.unwrap_or(-1);
    let version_param = game_version.unwrap_or_default();

    // Sort keys are formatted into the SQL, so only whitelisted values are
    // accepted — anything else falls back to the default ordering.
    let sort_column = match sort_by.as_deref() {
        Some("updated_at") => "updated_at",
        Some("name") => "name",
        _ => "created_at",
    };
    let sort_direction = match sort_order.as_deref() {
        Some("asc") => "ASC",
        _ => "DESC",
    };

    let where_clause = format!(
        r#"
        WHERE
            is_deleted = FALSE
            AND {CATEGORY_FILTER}
            AND (?1 = '' OR name LIKE ?1 OR description LIKE ?1 OR schematic_tags LIKE ?1)
            AND (?3 < 0 OR type = ?3)
            AND (?4 = '' OR game_version = ?4)
    "#
    );

    let total: i64 = conn
        .query_row(
            &format!("SELECT COUNT(*) FROM schematics {where_clause}"),
            rusqlite::params![
                search_pattern,
                classification_pattern,
                type_param,
                version_param
            ],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;

    // Many imports share a timestamp or name. Never split a tie differently
    // across LIMIT/OFFSET requests, even when SQLite changes the query plan.
    let sql = format!(
        r#"SELECT * FROM schematics {where_clause} ORDER BY {sort_column} {sort_direction}, id {sort_direction} LIMIT ?5 OFFSET ?6"#
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;

    let schematics = stmt
        .query_map(
            rusqlite::params![
                search_pattern,
                classification_pattern,
                type_param,
                version_param,
                page_size,
                offset
            ],
            |row| {
                Ok(Schematic {
                    id: row.get("id")?,
                    name: row.get("name")?,
                    description: row.get("description")?,
                    schematic_type: row.get("type")?,
                    sub_type: row.get("sub_type")?,
                    is_deleted: row.get("is_deleted")?,
                    sizes: row.get("sizes")?,
                    user: row.get("user")?,
                    is_upload: row.get("is_upload")?,
                    version: row.get("version")?,
                    version_list: row.get("version_list")?,
                    created_at: row.get("created_at")?,
                    updated_at: row.get("updated_at")?,
                    schematic_tags: row.get("schematic_tags")?,
                    game_version: row.get("game_version")?,
                    lm_version: row.get("lm_version")?,
                    classification: row.get("classification")?,
                })
            },
        )
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(PaginatedResponse {
        data: schematics,
        page,
        page_size,
        total,
    })
}

#[tauri::command]
pub fn delete_schematic_database(db: State<'_, DatabaseState>, id: i64) -> Result<i64, String> {
    let mut conn = db.0.get().map_err(|e| e.to_string())?;

    soft_delete_selection(&mut conn, &[id]).map_err(|e| e.to_string())?;
    Ok(id)
}

#[tauri::command]
pub fn count_schematics(
    db: State<'_, DatabaseState>,
    classification_filter: &str,
    filter: Option<String>,
) -> Result<i64, String> {
    let conn = db.0.get().map_err(|e| e.to_string())?;

    let filter_pattern = classification_filter.trim();
    // Same text matching as get_schematics so counts stay consistent with the
    // list when a search keyword is active.
    let keyword = filter.unwrap_or_default();
    let search_pattern = if keyword.is_empty() {
        "".to_string()
    } else {
        format!("%{}%", keyword)
    };

    let mut stmt = conn
        .prepare(&format!(
            r#"
            SELECT COUNT(*) FROM schematics
            WHERE
                {CATEGORY_FILTER}
                AND (?1 = '' OR name LIKE ?1 OR description LIKE ?1 OR schematic_tags LIKE ?1)
                AND is_deleted = FALSE
            "#
        ))
        .map_err(|e| e.to_string())?;

    let count: i64 = stmt
        .query_row(rusqlite::params![search_pattern, filter_pattern], |row| {
            row.get(0)
        })
        .map_err(|e| e.to_string())?;

    Ok(count)
}

fn category_counts(
    conn: &rusqlite::Connection,
    categories: &[String],
) -> Result<HashMap<String, i64>> {
    // Expand each distinct tag set once, not once per requested category per row.
    // DISTINCT avoids counting a blueprint twice for a repeated tag.
    let mut stmt = conn.prepare(
        r#"
        WITH tag_sets AS MATERIALIZED (
            SELECT COALESCE(schematic_tags,'') AS tags, COUNT(*) AS n FROM schematics
            WHERE is_deleted = FALSE GROUP BY COALESCE(schematic_tags,'')
        ), expanded AS (
            SELECT DISTINCT tags, trim(j.value) AS tag, n FROM tag_sets,
            json_each('[' || replace(json_quote(tags), ',', '","') || ']') j
        ), totals AS (
            SELECT tag, SUM(n) AS n FROM expanded WHERE tag <> '' GROUP BY tag
            UNION ALL SELECT '', SUM(n) FROM tag_sets
        ), requested AS (SELECT DISTINCT value AS name FROM json_each(?1))
        SELECT name, COALESCE(n,0) FROM requested LEFT JOIN totals ON trim(name)=tag
    "#,
    )?;
    let counts = stmt.query_map([serde_json::to_string(categories)?], |row| {
        Ok((row.get(0)?, row.get(1)?))
    })?;
    Ok(counts.collect::<rusqlite::Result<_>>()?)
}

#[tauri::command]
pub async fn get_schematic_category_counts(
    db: State<'_, DatabaseState>,
    categories: Vec<String>,
) -> Result<HashMap<String, i64>, String> {
    let pool = db.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = pool.get().map_err(|error| error.to_string())?;
        category_counts(&conn, &categories).map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod category_count_tests {
    use super::*;

    #[test]
    fn batch_delete_rejects_stale_selections_and_rolls_back_counter_failures() {
        let mut db = rusqlite::Connection::open_in_memory().unwrap();
        db.execute_batch(
            "CREATE TABLE schematics (id INTEGER PRIMARY KEY, is_deleted INTEGER, updated_at TEXT);
            INSERT INTO schematics VALUES (42,0,NULL),(100,0,NULL),(124,0,NULL),(190,1,NULL);
            CREATE TABLE user_data (id INTEGER PRIMARY KEY, schematics INTEGER);
            INSERT INTO user_data VALUES (1,3);",
        )
        .unwrap();
        let remaining = |db: &rusqlite::Connection| {
            db.query_row(
                "SELECT COUNT(*) FROM schematics WHERE is_deleted=0",
                [],
                |r| r.get::<_, i64>(0),
            )
            .unwrap()
        };
        assert!(soft_delete_selection(&mut db, &[]).is_err());
        assert!(soft_delete_selection(&mut db, &[100, 190]).is_err());
        assert!(soft_delete_selection(&mut db, &[42, 999]).is_err());
        assert_eq!(remaining(&db), 3);
        assert_eq!(soft_delete_selection(&mut db, &[42, 42, 124]).unwrap(), 2);
        assert_eq!(remaining(&db), 1);
        assert_eq!(
            db.query_row("SELECT schematics FROM user_data", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            1
        );
        db.execute("DELETE FROM user_data", []).unwrap();
        assert!(soft_delete_selection(&mut db, &[100]).is_err());
        assert_eq!(remaining(&db), 1);
    }

    #[test]
    fn badges_match_library_filters_for_existing_tag_strings() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE schematics (schematic_tags TEXT, is_deleted INTEGER);
             INSERT INTO schematics VALUES ('Wood, 家具',0), ('Wood, 家具',0),
               ('redwood',0), ('家_具',0), ('100%',0), (NULL,0), ('wood',1),
               ('wood,wood',0), ('1001',0), ('家木具',0), ('山谷/北,红石',0), ('山谷/北桥',0);",
        )
        .unwrap();
        let categories = [
            "wood",
            "家具",
            "家_具",
            "100%",
            "",
            "缺失",
            "wood",
            "山谷/北",
        ]
        .map(String::from);
        let counts = category_counts(&conn, &categories).unwrap();
        assert_eq!(
            (
                counts["wood"],
                counts["家具"],
                counts["家_具"],
                counts["100%"],
                counts["山谷/北"],
                counts[""]
            ),
            (1, 2, 1, 1, 1, 11)
        );
        for category in categories {
            let expected: i64 = conn
                .query_row(
                    &format!("SELECT COUNT(*) FROM schematics WHERE is_deleted = FALSE AND {CATEGORY_FILTER}"),
                    ["", category.as_str()],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(counts[&category], expected, "{category}");
        }
    }
}

/// Distinct game versions actually present in the library, newest first.
/// Drives the game-version filter dropdown without hardcoding a list.
#[tauri::command]
pub fn get_distinct_game_versions(db: State<'_, DatabaseState>) -> Result<Vec<String>, String> {
    let conn = db.0.get().map_err(|e| e.to_string())?;

    let mut stmt = conn
        .prepare(
            r#"
            SELECT DISTINCT game_version FROM schematics
            WHERE is_deleted = FALSE AND game_version != ''
            ORDER BY game_version DESC
            "#,
        )
        .map_err(|e| e.to_string())?;

    let versions = stmt
        .query_map([], |row| row.get::<_, String>(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    Ok(versions)
}
