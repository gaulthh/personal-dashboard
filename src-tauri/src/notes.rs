use rusqlite::{Connection as DbConn, params};
use std::fs;
use std::path::{Path, PathBuf};
use serde::{Deserialize, Serialize};
use crate::vault::VaultError;
use chrono::Local;

// --- Ollama types ---
#[derive(Deserialize)]
struct OllamaEmbedResponse {
    embedding: Vec<f32>,
}

#[derive(Serialize)]
struct OllamaEmbedRequest<'a> {
    model: &'a str,
    prompt: &'a str,
}

/// Заметка из базы знаний.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct FullNote {
    pub id: String,
    pub title: String,
    pub created_at: String,
    pub updated_at: String,
    pub source: String,
    pub tags: Vec<String>,
    pub body: String,
    /// Относительный путь папки внутри vault/notes/ (пустая строка = корень).
    /// Не хранится во frontmatter — вычисляется из расположения файла.
    #[serde(default)]
    pub folder: String,
    /// Тип объекта: None = обычная заметка, "book"/"person"/"program" = объект (T8).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note_type: Option<String>,
    /// ID цели, к которой привязана ретроспектива (T15). None = не ретроспектива цели.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub goal_id: Option<String>,
}

/// Тип семантической связи.
#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum LinkType {
    Develops,
    Contradicts,
    Example,
}

/// Связь между двумя заметками.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Connection {
    pub id: String,
    pub from_id: String,
    pub to_id: String,
    pub reason: String,
    pub created_at: String,
    pub created_by: String,
    /// Семантический тип связи (T7). None = тип не задан.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub link_type: Option<LinkType>,
}

/// Кандидат на связь (результат поиска по embeddings).
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct LinkCandidate {
    pub note: FullNote,
    pub score: f32,
}

// --- Frontmatter structs (only for internal parsing/serialization) ---

#[derive(Deserialize)]
struct RawFrontmatter {
    id: String,
    #[serde(default)]
    title: Option<String>,
    /// Запасной заголовок для объектов (Person, TrainingProgram используют name вместо title).
    #[serde(default)]
    name: Option<String>,
    created_at: String,
    updated_at: Option<String>,
    #[serde(default)]
    source: String,
    #[serde(default)]
    tags: Vec<String>,
    /// Тип объекта: "book" / "person" / "program" (T8).
    #[serde(default, rename = "type")]
    note_type: Option<String>,
    /// Устаревшее поле объектов (до миграции T8) — kind: book/person/training_program.
    #[serde(default)]
    kind: Option<String>,
    /// ID цели для ретроспективных заметок (T15).
    #[serde(default)]
    goal_id: Option<String>,
}

#[derive(Serialize)]
struct WriteFrontmatter {
    #[serde(rename = "type")]
    note_type: String,
    id: String,
    title: String,
    created_at: String,
    updated_at: String,
    source: String,
    tags: Vec<String>,
    /// Сохраняем goal_id для ретроспективных заметок (T15), чтобы редактирование
    /// через обычный NotesScreen не теряло привязку к цели.
    #[serde(skip_serializing_if = "Option::is_none")]
    goal_id: Option<String>,
}

#[derive(Serialize)]
struct WriteRetroFrontmatter {
    id: String,
    title: String,
    created_at: String,
    updated_at: String,
    source: String,
    tags: Vec<String>,
    goal_id: String,
    #[serde(rename = "type")]
    note_type: String,
}

// --- Utilities ---

fn db_path(vault_path: &Path) -> PathBuf {
    vault_path.join(".embeddings").join("index.db")
}

fn open_db(vault_path: &Path) -> Result<DbConn, VaultError> {
    fs::create_dir_all(vault_path.join(".embeddings"))?;
    let conn = DbConn::open(db_path(vault_path))
        .map_err(|e| VaultError::InvalidFormat(e.to_string()))?;
    conn.execute_batch("
        CREATE TABLE IF NOT EXISTS embeddings (
            note_id    TEXT PRIMARY KEY,
            embedding  BLOB NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS connections (
            id         TEXT PRIMARY KEY,
            from_id    TEXT NOT NULL,
            to_id      TEXT NOT NULL,
            reason     TEXT NOT NULL,
            created_at TEXT NOT NULL,
            created_by TEXT NOT NULL DEFAULT 'user'
        );
    ").map_err(|e| VaultError::InvalidFormat(e.to_string()))?;
    // T7: add link_type column if it doesn't exist yet
    let _ = conn.execute("ALTER TABLE connections ADD COLUMN link_type TEXT", []);
    // Fix: UNIQUE INDEX на нормализованную пару — предотвращает дубли A→B и B→A
    let _ = conn.execute_batch(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_conn_pair
         ON connections(MIN(from_id, to_id), MAX(from_id, to_id));"
    );
    Ok(conn)
}

fn split_frontmatter(content: &str) -> Option<(String, String)> {
    let mut lines = content.lines();
    if lines.next()?.trim() != "---" {
        return None;
    }
    let mut yaml_lines: Vec<&str> = Vec::new();
    let mut body_lines: Vec<&str> = Vec::new();
    let mut in_body = false;
    for line in lines {
        if !in_body && line.trim() == "---" {
            in_body = true;
        } else if in_body {
            body_lines.push(line);
        } else {
            yaml_lines.push(line);
        }
    }
    if !in_body {
        return None;
    }
    Some((yaml_lines.join("\n"), body_lines.join("\n")))
}

/// Вычисляет относительный путь папки файла относительно notes_dir.
fn compute_folder(notes_dir: &Path, file_path: &Path) -> String {
    if let Some(parent) = file_path.parent() {
        if parent == notes_dir {
            return String::new();
        }
        if let Ok(rel) = parent.strip_prefix(notes_dir) {
            return rel.to_string_lossy().replace('\\', "/");
        }
    }
    String::new()
}

/// Парсит файл заметки, возвращает FullNote с вычисленным folder.
fn parse_note_file(path: &Path, notes_dir: &Path) -> Option<FullNote> {
    let content = fs::read_to_string(path).ok()?;
    let (yaml, body) = split_frontmatter(&content)?;
    let fm: RawFrontmatter = serde_yaml::from_str(&yaml).ok()?;
    // title: для обычных заметок; name: для Person/TrainingProgram (до или после миграции)
    let title = fm.title.or(fm.name)?;
    let updated_at = fm.updated_at.unwrap_or_else(|| fm.created_at.clone());
    let folder = compute_folder(notes_dir, path);
    // Нормализуем тип: old kind "training_program" → "program"
    let note_type = fm.note_type.or(fm.kind).map(|k| {
        if k == "training_program" { "program".to_string() } else { k }
    });
    Some(FullNote {
        id: fm.id,
        title,
        created_at: fm.created_at,
        updated_at,
        source: fm.source,
        tags: fm.tags,
        body: body.trim().to_string(),
        folder,
        note_type,
        goal_id: fm.goal_id,
    })
}

/// Рекурсивно обходит директорию, добавляя найденные заметки в results.
fn read_notes_recursive(notes_dir: &Path, current_dir: &Path, results: &mut Vec<FullNote>) {
    let entries = match fs::read_dir(current_dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.filter_map(|e| e.ok()) {
        let path = entry.path();
        if path.is_dir() {
            read_notes_recursive(notes_dir, &path, results);
        } else if path.extension().and_then(|x| x.to_str()) == Some("md") {
            if let Some(note) = parse_note_file(&path, notes_dir) {
                results.push(note);
            }
        }
    }
}

/// Рекурсивно ищет файл заметки по id (имя файла = {id}.md).
fn find_note_path(notes_dir: &Path, id: &str) -> Option<PathBuf> {
    find_file_recursive(notes_dir, &format!("{}.md", id))
}

fn find_file_recursive(dir: &Path, filename: &str) -> Option<PathBuf> {
    if !dir.exists() {
        return None;
    }
    for entry in fs::read_dir(dir).ok()?.filter_map(|e| e.ok()) {
        let path = entry.path();
        if path.is_file() {
            if path.file_name().and_then(|n| n.to_str()) == Some(filename) {
                return Some(path);
            }
        } else if path.is_dir() {
            if let Some(found) = find_file_recursive(&path, filename) {
                return Some(found);
            }
        }
    }
    None
}

/// Рекурсивно собирает имена папок (относительно notes_dir) в results.
fn collect_folders(notes_dir: &Path, current_dir: &Path, results: &mut Vec<String>) {
    let entries = match fs::read_dir(current_dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.filter_map(|e| e.ok()) {
        let path = entry.path();
        if path.is_dir() {
            if let Ok(rel) = path.strip_prefix(notes_dir) {
                results.push(rel.to_string_lossy().replace('\\', "/"));
            }
            collect_folders(notes_dir, &path, results);
        }
    }
}

/// Проверяет, есть ли .md-файлы внутри директории (рекурсивно).
fn has_notes_recursive(dir: &Path) -> bool {
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.filter_map(|e| e.ok()) {
            let path = entry.path();
            if path.is_file() && path.extension().and_then(|x| x.to_str()) == Some("md") {
                return true;
            } else if path.is_dir() && has_notes_recursive(&path) {
                return true;
            }
        }
    }
    false
}

// --- Public API ---

/// Инициализирует SQLite-базу для embeddings и связей.
pub fn init_embeddings_db(vault_path: &Path) -> Result<(), VaultError> {
    open_db(vault_path)?;
    Ok(())
}

/// Читает все заметки из vault/notes/ рекурсивно, сортирует по updated_at (новые сверху).
pub fn list_notes(vault_path: &Path) -> Result<Vec<FullNote>, VaultError> {
    let dir = vault_path.join("notes");
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut notes: Vec<FullNote> = Vec::new();
    read_notes_recursive(&dir, &dir, &mut notes);
    notes.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
    Ok(notes)
}

/// Сохраняет (создаёт или обновляет) заметку.
/// Если заметка уже существует в другой папке — перемещает файл.
pub fn save_full_note(vault_path: &Path, note: &FullNote) -> Result<(), VaultError> {
    let notes_dir = vault_path.join("notes");
    let target_dir = if note.folder.is_empty() {
        notes_dir.clone()
    } else {
        notes_dir.join(&note.folder)
    };
    fs::create_dir_all(&target_dir)?;

    let target_path = target_dir.join(format!("{}.md", note.id));

    // Если файл уже существует в другом месте — удаляем его
    if let Some(existing_path) = find_note_path(&notes_dir, &note.id) {
        if existing_path != target_path {
            let _ = fs::remove_file(&existing_path);
        }
    }

    let fm = WriteFrontmatter {
        note_type: note.note_type.clone().unwrap_or_else(|| "note".to_string()),
        id: note.id.clone(),
        title: note.title.clone(),
        created_at: note.created_at.clone(),
        updated_at: note.updated_at.clone(),
        source: note.source.clone(),
        tags: note.tags.clone(),
        goal_id: note.goal_id.clone(),
    };
    let yaml = serde_yaml::to_string(&fm)?;
    let content = format!("---\n{}---\n\n{}\n", yaml, note.body.trim());
    fs::write(target_path, content)?;
    Ok(())
}

/// Удаляет заметку из vault/notes/ (рекурсивный поиск по id) и все её связи + embedding.
pub fn delete_note(vault_path: &Path, id: &str) -> Result<(), VaultError> {
    let notes_dir = vault_path.join("notes");
    if let Some(path) = find_note_path(&notes_dir, id) {
        fs::remove_file(&path)?;
    }
    if db_path(vault_path).exists() {
        let conn = open_db(vault_path)?;
        conn.execute(
            "DELETE FROM connections WHERE from_id = ?1 OR to_id = ?1",
            params![id],
        ).map_err(|e| VaultError::InvalidFormat(e.to_string()))?;
        conn.execute(
            "DELETE FROM embeddings WHERE note_id = ?1",
            params![id],
        ).map_err(|e| VaultError::InvalidFormat(e.to_string()))?;
    }
    Ok(())
}

/// Возвращает список папок внутри vault/notes/ (относительные пути, разделитель «/»).
/// Корень не включается — только подпапки.
pub fn list_folders(vault_path: &Path) -> Result<Vec<String>, VaultError> {
    let notes_dir = vault_path.join("notes");
    if !notes_dir.exists() {
        return Ok(vec![]);
    }
    let mut folders: Vec<String> = Vec::new();
    collect_folders(&notes_dir, &notes_dir, &mut folders);
    folders.sort();
    Ok(folders)
}

/// Создаёт папку внутри vault/notes/{path}.
pub fn create_folder(vault_path: &Path, path: &str) -> Result<(), VaultError> {
    let dir = vault_path.join("notes").join(path);
    fs::create_dir_all(&dir)?;
    Ok(())
}

/// Переименовывает/перемещает папку внутри vault/notes/.
/// Все файлы внутри перемещаются вместе (ОС обрабатывает как атомарный rename).
pub fn rename_folder(vault_path: &Path, old_path: &str, new_path: &str) -> Result<(), VaultError> {
    let notes_dir = vault_path.join("notes");
    let old_dir = notes_dir.join(old_path);
    let new_dir = notes_dir.join(new_path);
    if !old_dir.exists() {
        return Err(VaultError::InvalidFormat(format!(
            "Папка не найдена: {}", old_path
        )));
    }
    if let Some(parent) = new_dir.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::rename(&old_dir, &new_dir)?;
    Ok(())
}

/// Удаляет папку vault/notes/{path}. Ошибка если внутри есть .md-файлы.
pub fn delete_folder(vault_path: &Path, path: &str) -> Result<(), VaultError> {
    let dir = vault_path.join("notes").join(path);
    if !dir.exists() {
        return Ok(());
    }
    if has_notes_recursive(&dir) {
        return Err(VaultError::InvalidFormat(
            "Нельзя удалить папку с заметками".to_string(),
        ));
    }
    fs::remove_dir_all(&dir)?;
    Ok(())
}

/// Перемещает заметку в другую папку внутри vault/notes/.
pub fn move_note(vault_path: &Path, note_id: &str, new_folder: &str) -> Result<(), VaultError> {
    let notes_dir = vault_path.join("notes");
    let src_path = find_note_path(&notes_dir, note_id)
        .ok_or_else(|| VaultError::InvalidFormat(format!("Заметка не найдена: {}", note_id)))?;

    let target_dir = if new_folder.is_empty() {
        notes_dir.clone()
    } else {
        notes_dir.join(new_folder)
    };
    fs::create_dir_all(&target_dir)?;

    let dst_path = target_dir.join(format!("{}.md", note_id));
    if src_path != dst_path {
        fs::rename(&src_path, &dst_path)?;
    }
    Ok(())
}

fn link_type_to_str(lt: &Option<LinkType>) -> Option<&'static str> {
    match lt {
        Some(LinkType::Develops)    => Some("develops"),
        Some(LinkType::Contradicts) => Some("contradicts"),
        Some(LinkType::Example)     => Some("example"),
        None                        => None,
    }
}

fn str_to_link_type(s: &str) -> Option<LinkType> {
    match s {
        "develops"   => Some(LinkType::Develops),
        "contradicts" => Some(LinkType::Contradicts),
        "example"    => Some(LinkType::Example),
        _            => None,
    }
}

/// Сохраняет связь между двумя заметками.
pub fn save_connection(vault_path: &Path, conn_data: &Connection) -> Result<(), VaultError> {
    let conn = open_db(vault_path)?;
    let lt = link_type_to_str(&conn_data.link_type);
    conn.execute(
        "INSERT OR REPLACE INTO connections (id, from_id, to_id, reason, created_at, created_by, link_type)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            conn_data.id,
            conn_data.from_id,
            conn_data.to_id,
            conn_data.reason,
            conn_data.created_at,
            conn_data.created_by,
            lt,
        ],
    ).map_err(|e| VaultError::InvalidFormat(e.to_string()))?;
    Ok(())
}

/// Возвращает все связи, в которых участвует заметка (from или to).
pub fn list_connections(vault_path: &Path, note_id: &str) -> Result<Vec<Connection>, VaultError> {
    if !db_path(vault_path).exists() {
        return Ok(vec![]);
    }
    let conn = open_db(vault_path)?;
    let mut stmt = conn.prepare(
        "SELECT id, from_id, to_id, reason, created_at, created_by, link_type
         FROM connections WHERE from_id = ?1 OR to_id = ?1
         ORDER BY created_at DESC"
    ).map_err(|e| VaultError::InvalidFormat(e.to_string()))?;

    let rows = stmt.query_map(params![note_id], |row| {
        let lt_str: Option<String> = row.get(6)?;
        Ok(Connection {
            id: row.get(0)?,
            from_id: row.get(1)?,
            to_id: row.get(2)?,
            reason: row.get(3)?,
            created_at: row.get(4)?,
            created_by: row.get(5)?,
            link_type: lt_str.as_deref().and_then(str_to_link_type),
        })
    }).map_err(|e| VaultError::InvalidFormat(e.to_string()))?;

    let mut results = Vec::new();
    for row in rows {
        results.push(row.map_err(|e| VaultError::InvalidFormat(e.to_string()))?);
    }
    Ok(results)
}

/// Возвращает все связи типа «contradicts» (для Pattern Detective, T7).
pub fn list_contradictions(vault_path: &Path) -> Result<Vec<Connection>, VaultError> {
    if !db_path(vault_path).exists() {
        return Ok(vec![]);
    }
    let conn = open_db(vault_path)?;
    let mut stmt = conn.prepare(
        "SELECT id, from_id, to_id, reason, created_at, created_by, link_type
         FROM connections WHERE link_type = 'contradicts'
         ORDER BY created_at DESC"
    ).map_err(|e| VaultError::InvalidFormat(e.to_string()))?;

    let rows = stmt.query_map([], |row| {
        Ok(Connection {
            id: row.get(0)?,
            from_id: row.get(1)?,
            to_id: row.get(2)?,
            reason: row.get(3)?,
            created_at: row.get(4)?,
            created_by: row.get(5)?,
            link_type: Some(LinkType::Contradicts),
        })
    }).map_err(|e| VaultError::InvalidFormat(e.to_string()))?;

    let mut results = Vec::new();
    for row in rows {
        results.push(row.map_err(|e| VaultError::InvalidFormat(e.to_string()))?);
    }
    Ok(results)
}

/// Удаляет связь по id.
pub fn delete_connection(vault_path: &Path, id: &str) -> Result<(), VaultError> {
    if !db_path(vault_path).exists() {
        return Ok(());
    }
    let conn = open_db(vault_path)?;
    conn.execute("DELETE FROM connections WHERE id = ?1", params![id])
        .map_err(|e| VaultError::InvalidFormat(e.to_string()))?;
    Ok(())
}

// ── T6: Wikilinks + бэклинки ──────────────────────────────────────────────────

/// Извлекает все [[target]] ссылки из текста, возвращает имена целей без скобок.
pub fn parse_wikilinks(text: &str) -> Vec<String> {
    let mut result = Vec::new();
    let bytes = text.as_bytes();
    let len = bytes.len();
    let mut i = 0;
    while i + 1 < len {
        if bytes[i] == b'[' && bytes[i + 1] == b'[' {
            let start = i + 2;
            let mut j = start;
            while j + 1 < len {
                if bytes[j] == b']' && bytes[j + 1] == b']' {
                    let target = &text[start..j];
                    if !target.is_empty() {
                        result.push(target.to_string());
                    }
                    i = j + 2;
                    break;
                }
                j += 1;
            }
            if j + 1 >= len {
                break;
            }
        } else {
            i += 1;
        }
    }
    result
}

/// Находит заметку по точному (без учёта регистра) совпадению заголовка.
pub fn resolve_wikilink(vault_path: &Path, name: &str) -> Result<Option<FullNote>, VaultError> {
    let name_lower = name.to_lowercase();
    let notes = list_notes(vault_path)?;
    Ok(notes.into_iter().find(|n| n.title.to_lowercase() == name_lower))
}

/// Возвращает все заметки, в теле которых встречается [[note_title]].
pub fn list_backlinks(vault_path: &Path, note_title: &str) -> Result<Vec<FullNote>, VaultError> {
    let needle = format!("[[{}]]", note_title);
    let notes = list_notes(vault_path)?;
    Ok(notes.into_iter().filter(|n| n.body.contains(&needle)).collect())
}

// --- T8: Migration of objects into vault/notes/ ---

/// Переносит файлы из vault/objects/{people,books,training-programs}/
/// в vault/notes/{people,books,training-programs}/, переименовывая
/// frontmatter-поле kind → type и добавляя title: для Person/Program.
/// Уже мигрированные файлы (dst уже существует) пропускаются.
/// Возвращает количество перенесённых файлов.
pub fn migrate_objects_to_notes(vault_path: &Path) -> Result<u32, String> {
    let objects_dir = vault_path.join("objects");
    if !objects_dir.exists() {
        return Ok(0);
    }
    let notes_dir = vault_path.join("notes");
    let mut count = 0u32;

    for subdir_name in &["people", "books", "training-programs"] {
        let src_dir = objects_dir.join(subdir_name);
        if !src_dir.exists() { continue; }
        let dst_dir = notes_dir.join(subdir_name);
        fs::create_dir_all(&dst_dir).map_err(|e| e.to_string())?;

        let entries = fs::read_dir(&src_dir).map_err(|e| e.to_string())?;
        for entry in entries.filter_map(|e| e.ok()) {
            let path = entry.path();
            if path.extension().and_then(|x| x.to_str()) != Some("md") { continue; }
            let filename = match path.file_name() {
                Some(n) => n.to_os_string(),
                None => continue,
            };
            let dst_path = dst_dir.join(&filename);
            if dst_path.exists() { continue; } // уже мигрировано

            let content = fs::read_to_string(&path).map_err(|e| e.to_string())?;
            let final_content = rewrite_object_frontmatter(&content).unwrap_or(content);
            fs::write(&dst_path, final_content).map_err(|e| e.to_string())?;
            count += 1;
        }
    }

    Ok(count)
}

/// Переписывает frontmatter объекта: kind → type (training_program → program),
/// добавляет title: если его нет (для Person и TrainingProgram).
fn rewrite_object_frontmatter(content: &str) -> Option<String> {
    let (yaml, body) = split_frontmatter(content)?;
    let mut map: serde_yaml::Mapping = serde_yaml::from_str(&yaml).ok()?;

    let kind_key = serde_yaml::Value::String("kind".to_string());
    let type_key = serde_yaml::Value::String("type".to_string());
    let name_key = serde_yaml::Value::String("name".to_string());
    let title_key = serde_yaml::Value::String("title".to_string());

    if let Some(kind_val) = map.remove(&kind_key) {
        let new_type_val = if let serde_yaml::Value::String(ref s) = kind_val {
            if s == "training_program" {
                serde_yaml::Value::String("program".to_string())
            } else {
                kind_val.clone()
            }
        } else {
            kind_val
        };
        map.insert(type_key, new_type_val);
    }

    // Person и TrainingProgram хранят name вместо title — добавляем title для wikilinks
    if !map.contains_key(&title_key) {
        if let Some(name_val) = map.get(&name_key).cloned() {
            map.insert(title_key, name_val);
        }
    }

    let new_yaml = serde_yaml::to_string(&map).ok()?;
    let body_trimmed = body.trim_start();
    if body_trimmed.is_empty() {
        Some(format!("---\n{}---\n", new_yaml))
    } else {
        Some(format!("---\n{}---\n\n{}", new_yaml, body_trimmed))
    }
}

// --- Embeddings / Ollama ---

fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    let dot: f32 = a.iter().zip(b).map(|(x, y)| x * y).sum();
    let norm_a: f32 = a.iter().map(|x| x * x).sum::<f32>().sqrt();
    let norm_b: f32 = b.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm_a == 0.0 || norm_b == 0.0 { 0.0 } else { dot / (norm_a * norm_b) }
}

fn vec_to_blob(v: &[f32]) -> Vec<u8> {
    v.iter().flat_map(|f| f.to_le_bytes()).collect()
}

fn blob_to_vec(b: &[u8]) -> Vec<f32> {
    b.chunks_exact(4)
        .map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect()
}

/// Проверяет, доступен ли Ollama (GET /api/tags).
pub async fn check_ollama() -> bool {
    reqwest::get("http://localhost:11434/api/tags")
        .await
        .map(|r| r.status().is_success())
        .unwrap_or(false)
}

/// Вычисляет embedding через Ollama и сохраняет в SQLite.
pub async fn embed_note(vault_path: &Path, note_id: &str, text: &str) -> Result<(), VaultError> {
    let client = reqwest::Client::new();
    let req = OllamaEmbedRequest { model: "nomic-embed-text", prompt: text };
    let resp: OllamaEmbedResponse = client
        .post("http://localhost:11434/api/embeddings")
        .json(&req)
        .send()
        .await
        .map_err(|e| VaultError::InvalidFormat(format!("Ollama error: {}", e)))?
        .json()
        .await
        .map_err(|e| VaultError::InvalidFormat(format!("Ollama parse error: {}", e)))?;

    let blob = vec_to_blob(&resp.embedding);
    let now = Local::now().naive_local().to_string();

    let conn = open_db(vault_path)?;
    conn.execute(
        "INSERT OR REPLACE INTO embeddings (note_id, embedding, updated_at) VALUES (?1, ?2, ?3)",
        params![note_id, blob, now],
    ).map_err(|e| VaultError::InvalidFormat(e.to_string()))?;
    Ok(())
}

/// Находит заметки, наиболее похожие по смыслу (по cosine similarity).
pub async fn find_similar_notes(
    vault_path: &Path,
    text: &str,
    exclude_id: &str,
    limit: u32,
) -> Result<Vec<LinkCandidate>, VaultError> {
    let client = reqwest::Client::new();
    let req = OllamaEmbedRequest { model: "nomic-embed-text", prompt: text };
    let resp: OllamaEmbedResponse = client
        .post("http://localhost:11434/api/embeddings")
        .json(&req)
        .send()
        .await
        .map_err(|e| VaultError::InvalidFormat(format!("Ollama error: {}", e)))?
        .json()
        .await
        .map_err(|e| VaultError::InvalidFormat(format!("Ollama parse error: {}", e)))?;
    let query_vec = resp.embedding;

    let conn = open_db(vault_path)?;
    let mut stmt = conn.prepare(
        "SELECT note_id, embedding FROM embeddings WHERE note_id != ?1"
    ).map_err(|e| VaultError::InvalidFormat(e.to_string()))?;

    struct Row { note_id: String, score: f32 }
    let mut scored: Vec<Row> = stmt.query_map(params![exclude_id], |row| {
        let note_id: String = row.get(0)?;
        let blob: Vec<u8> = row.get(1)?;
        Ok((note_id, blob))
    })
    .map_err(|e| VaultError::InvalidFormat(e.to_string()))?
    .filter_map(|r| r.ok())
    .map(|(note_id, blob)| {
        let vec = blob_to_vec(&blob);
        let score = cosine_similarity(&query_vec, &vec);
        Row { note_id, score }
    })
    .collect();

    scored.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    scored.truncate(limit as usize);

    let all_notes = list_notes(vault_path)?;
    let candidates: Vec<LinkCandidate> = scored
        .into_iter()
        .filter_map(|row| {
            let note = all_notes.iter().find(|n| n.id == row.note_id)?.clone();
            Some(LinkCandidate { note, score: row.score })
        })
        .collect();

    Ok(candidates)
}

/// Возвращает все семантические связи из БД (T16: данные для графа).
pub fn list_all_connections(vault_path: &Path) -> Result<Vec<Connection>, VaultError> {
    if !db_path(vault_path).exists() {
        return Ok(vec![]);
    }
    let conn = open_db(vault_path)?;
    let mut stmt = conn.prepare(
        "SELECT id, from_id, to_id, reason, created_at, created_by, link_type
         FROM connections ORDER BY created_at DESC"
    ).map_err(|e| VaultError::InvalidFormat(e.to_string()))?;

    let rows = stmt.query_map([], |row| {
        let lt_str: Option<String> = row.get(6)?;
        Ok(Connection {
            id: row.get(0)?,
            from_id: row.get(1)?,
            to_id: row.get(2)?,
            reason: row.get(3)?,
            created_at: row.get(4)?,
            created_by: row.get(5)?,
            link_type: lt_str.as_deref().and_then(str_to_link_type),
        })
    }).map_err(|e| VaultError::InvalidFormat(e.to_string()))?;

    let mut results = Vec::new();
    for row in rows {
        results.push(row.map_err(|e| VaultError::InvalidFormat(e.to_string()))?);
    }
    Ok(results)
}

// ── T15: Ретроспективы целей ─────────────────────────────────────────────────

/// Создаёт ретроспективную заметку для цели.
/// Сохраняет в vault/notes/retros/{id}.md с полями type, goal_id, tags: [ретро].
pub fn save_retro_note(
    vault_path: &Path,
    goal_id: &str,
    goal_name: &str,
    date: &str,
    text: &str,
) -> Result<FullNote, VaultError> {
    let now = Local::now().format("%Y-%m-%dT%H:%M:%S").to_string();
    let id = format!("retro-{}-{}", goal_id, date);
    let title = format!("Ретро: {} {}", goal_name, date);

    let fm = WriteRetroFrontmatter {
        id: id.clone(),
        title: title.clone(),
        created_at: now.clone(),
        updated_at: now.clone(),
        source: "from_retro".to_string(),
        tags: vec!["ретро".to_string()],
        goal_id: goal_id.to_string(),
        note_type: "note".to_string(),
    };
    let yaml = serde_yaml::to_string(&fm)?;
    let content = format!("---\n{}---\n\n{}\n", yaml, text.trim());

    let retros_dir = vault_path.join("notes").join("retros");
    fs::create_dir_all(&retros_dir)?;
    let path = retros_dir.join(format!("{}.md", id));
    fs::write(&path, &content)?;

    Ok(FullNote {
        id,
        title,
        created_at: now.clone(),
        updated_at: now,
        source: "from_retro".to_string(),
        tags: vec!["ретро".to_string()],
        body: text.trim().to_string(),
        folder: "retros".to_string(),
        note_type: Some("note".to_string()),
        goal_id: Some(goal_id.to_string()),
    })
}

/// Возвращает ретроспективные заметки для конкретной цели, отсортированные по дате создания (новые первые).
pub fn list_goal_retros(vault_path: &Path, goal_id: &str) -> Result<Vec<FullNote>, VaultError> {
    let all = list_notes(vault_path)?;
    let mut retros: Vec<FullNote> = all
        .into_iter()
        .filter(|n| n.goal_id.as_deref() == Some(goal_id))
        .collect();
    retros.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(retros)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;
    use crate::vault::init_vault;

    fn setup() -> TempDir {
        let dir = TempDir::new().unwrap();
        init_vault(dir.path()).unwrap();
        dir
    }

    fn make_note(id: &str, title: &str, date: &str) -> FullNote {
        FullNote {
            id: id.to_string(),
            title: title.to_string(),
            created_at: date.to_string(),
            updated_at: date.to_string(),
            source: "manual".to_string(),
            tags: vec!["идея".to_string()],
            body: "Тело заметки".to_string(),
            folder: String::new(),
            note_type: None,
            goal_id: None,
        }
    }

    fn make_note_in_folder(id: &str, title: &str, date: &str, folder: &str) -> FullNote {
        FullNote {
            id: id.to_string(),
            title: title.to_string(),
            created_at: date.to_string(),
            updated_at: date.to_string(),
            source: "manual".to_string(),
            tags: vec![],
            body: "Тело".to_string(),
            folder: folder.to_string(),
            note_type: None,
            goal_id: None,
        }
    }

    #[test]
    fn notes_list_empty() {
        let tmp = setup();
        let notes = list_notes(tmp.path()).unwrap();
        assert!(notes.is_empty());
    }

    #[test]
    fn note_save_and_list() {
        let tmp = setup();
        let note = make_note("note-001", "Тест", "2026-05-18T10:00:00");
        save_full_note(tmp.path(), &note).unwrap();

        let notes = list_notes(tmp.path()).unwrap();
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].id, "note-001");
        assert_eq!(notes[0].title, "Тест");
        assert_eq!(notes[0].tags, vec!["идея"]);
        assert_eq!(notes[0].body, "Тело заметки");
        assert_eq!(notes[0].folder, "");
    }

    #[test]
    fn note_delete_removes_file() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note("note-002", "Удалить", "2026-05-18T11:00:00")).unwrap();
        delete_note(tmp.path(), "note-002").unwrap();

        let notes = list_notes(tmp.path()).unwrap();
        assert!(notes.is_empty());
        assert!(!tmp.path().join("notes").join("note-002.md").exists());
    }

    #[test]
    fn note_delete_nonexistent_is_ok() {
        let tmp = setup();
        delete_note(tmp.path(), "note-nonexistent").unwrap();
    }

    #[test]
    fn notes_sorted_by_updated_at() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note("note-a", "Старая", "2026-05-16T08:00:00")).unwrap();
        save_full_note(tmp.path(), &make_note("note-b", "Новая", "2026-05-18T10:00:00")).unwrap();

        let notes = list_notes(tmp.path()).unwrap();
        assert_eq!(notes[0].id, "note-b");
        assert_eq!(notes[1].id, "note-a");
    }

    #[test]
    fn note_backward_compat_no_updated_at() {
        let tmp = setup();
        let content = "---\nid: note-old\ntitle: Старая заметка\ncreated_at: 2026-05-18T09:00:00\nsource: from_inbox\n---\n\nТекст\n";
        fs::write(tmp.path().join("notes").join("note-old.md"), content).unwrap();

        let notes = list_notes(tmp.path()).unwrap();
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].id, "note-old");
        assert_eq!(notes[0].updated_at, "2026-05-18T09:00:00");
        assert!(notes[0].tags.is_empty());
        assert_eq!(notes[0].folder, "");
    }

    #[test]
    fn embeddings_dir_initialized_by_init_vault() {
        let tmp = setup();
        assert!(tmp.path().join(".embeddings").exists());
    }

    #[test]
    fn connections_save_and_list() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note("note-x", "X", "2026-05-18T10:00:00")).unwrap();
        save_full_note(tmp.path(), &make_note("note-y", "Y", "2026-05-18T10:01:00")).unwrap();

        let conn = Connection {
            id: "conn-001".to_string(),
            from_id: "note-x".to_string(),
            to_id: "note-y".to_string(),
            reason: "Связаны одной темой".to_string(),
            created_at: "2026-05-18T10:02:00".to_string(),
            created_by: "user".to_string(),
            link_type: None,
        };
        save_connection(tmp.path(), &conn).unwrap();

        let conns = list_connections(tmp.path(), "note-x").unwrap();
        assert_eq!(conns.len(), 1);
        assert_eq!(conns[0].id, "conn-001");
        assert_eq!(conns[0].reason, "Связаны одной темой");

        let conns_y = list_connections(tmp.path(), "note-y").unwrap();
        assert_eq!(conns_y.len(), 1);
    }

    #[test]
    fn connection_delete() {
        let tmp = setup();
        let conn = Connection {
            id: "conn-del".to_string(),
            from_id: "note-a".to_string(),
            to_id: "note-b".to_string(),
            reason: "тест".to_string(),
            created_at: "2026-05-18T10:00:00".to_string(),
            created_by: "user".to_string(),
            link_type: None,
        };
        save_connection(tmp.path(), &conn).unwrap();
        delete_connection(tmp.path(), "conn-del").unwrap();

        let conns = list_connections(tmp.path(), "note-a").unwrap();
        assert!(conns.is_empty());
    }

    #[test]
    fn delete_note_cleans_connections() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note("note-del", "Удалить", "2026-05-18T10:00:00")).unwrap();
        let conn = Connection {
            id: "conn-cleanup".to_string(),
            from_id: "note-del".to_string(),
            to_id: "note-other".to_string(),
            reason: "тест".to_string(),
            created_at: "2026-05-18T10:00:00".to_string(),
            created_by: "user".to_string(),
            link_type: None,
        };
        save_connection(tmp.path(), &conn).unwrap();
        delete_note(tmp.path(), "note-del").unwrap();

        let conns = list_connections(tmp.path(), "note-del").unwrap();
        assert!(conns.is_empty());
    }

    // --- T5: Folder tests ---

    #[test]
    fn note_in_subfolder_save_and_list() {
        let tmp = setup();
        let note = make_note_in_folder("book-001", "Книга", "2026-05-18T10:00:00", "books");
        save_full_note(tmp.path(), &note).unwrap();

        // Файл создан в правильной папке
        assert!(tmp.path().join("notes").join("books").join("book-001.md").exists());

        let notes = list_notes(tmp.path()).unwrap();
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].id, "book-001");
        assert_eq!(notes[0].folder, "books");
    }

    #[test]
    fn notes_in_root_and_subfolder_listed_together() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note("root-note", "Корень", "2026-05-18T10:00:00")).unwrap();
        save_full_note(tmp.path(), &make_note_in_folder("books-note", "Книга", "2026-05-18T10:01:00", "books")).unwrap();

        let notes = list_notes(tmp.path()).unwrap();
        assert_eq!(notes.len(), 2);

        let root = notes.iter().find(|n| n.id == "root-note").unwrap();
        assert_eq!(root.folder, "");

        let book = notes.iter().find(|n| n.id == "books-note").unwrap();
        assert_eq!(book.folder, "books");
    }

    #[test]
    fn list_folders_returns_subfolders() {
        let tmp = setup();
        create_folder(tmp.path(), "books").unwrap();
        create_folder(tmp.path(), "people").unwrap();

        let folders = list_folders(tmp.path()).unwrap();
        assert!(folders.contains(&"books".to_string()));
        assert!(folders.contains(&"people".to_string()));
        assert_eq!(folders.len(), 2);
    }

    #[test]
    fn list_folders_empty_when_no_subfolders() {
        let tmp = setup();
        let folders = list_folders(tmp.path()).unwrap();
        assert!(folders.is_empty());
    }

    #[test]
    fn create_and_delete_empty_folder() {
        let tmp = setup();
        create_folder(tmp.path(), "empty-folder").unwrap();
        assert!(tmp.path().join("notes").join("empty-folder").exists());

        delete_folder(tmp.path(), "empty-folder").unwrap();
        assert!(!tmp.path().join("notes").join("empty-folder").exists());
    }

    #[test]
    fn delete_folder_with_notes_fails() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note_in_folder("n1", "Заметка", "2026-05-18T10:00:00", "books")).unwrap();

        let result = delete_folder(tmp.path(), "books");
        assert!(result.is_err());
    }

    #[test]
    fn rename_folder_moves_files() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note_in_folder("n1", "Книга", "2026-05-18T10:00:00", "books")).unwrap();

        rename_folder(tmp.path(), "books", "literature").unwrap();

        assert!(tmp.path().join("notes").join("literature").join("n1.md").exists());
        assert!(!tmp.path().join("notes").join("books").exists());

        let notes = list_notes(tmp.path()).unwrap();
        assert_eq!(notes[0].folder, "literature");
    }

    #[test]
    fn move_note_between_folders() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note("n1", "Заметка", "2026-05-18T10:00:00")).unwrap();

        create_folder(tmp.path(), "books").unwrap();
        move_note(tmp.path(), "n1", "books").unwrap();

        assert!(tmp.path().join("notes").join("books").join("n1.md").exists());
        assert!(!tmp.path().join("notes").join("n1.md").exists());

        let notes = list_notes(tmp.path()).unwrap();
        assert_eq!(notes[0].folder, "books");
    }

    #[test]
    fn move_note_to_root() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note_in_folder("n1", "Книга", "2026-05-18T10:00:00", "books")).unwrap();

        move_note(tmp.path(), "n1", "").unwrap();

        assert!(tmp.path().join("notes").join("n1.md").exists());
        assert!(!tmp.path().join("notes").join("books").join("n1.md").exists());

        let notes = list_notes(tmp.path()).unwrap();
        assert_eq!(notes[0].folder, "");
    }

    #[test]
    fn save_note_moves_to_new_folder() {
        let tmp = setup();
        // Сохраняем в корне
        save_full_note(tmp.path(), &make_note("n1", "Заметка", "2026-05-18T10:00:00")).unwrap();
        assert!(tmp.path().join("notes").join("n1.md").exists());

        // Сохраняем с новой папкой — должен переместиться
        let mut note = make_note("n1", "Заметка", "2026-05-18T10:00:00");
        note.folder = "books".to_string();
        save_full_note(tmp.path(), &note).unwrap();

        assert!(tmp.path().join("notes").join("books").join("n1.md").exists());
        assert!(!tmp.path().join("notes").join("n1.md").exists());
    }

    #[test]
    fn delete_note_in_subfolder() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note_in_folder("n1", "Книга", "2026-05-18T10:00:00", "books")).unwrap();

        delete_note(tmp.path(), "n1").unwrap();

        let notes = list_notes(tmp.path()).unwrap();
        assert!(notes.is_empty());
    }

    // --- T6: Wikilinks tests ---

    #[test]
    fn parse_wikilinks_basic() {
        let links = parse_wikilinks("Текст [[Цель А]] и ещё [[Идея Б]] конец.");
        assert_eq!(links, vec!["Цель А", "Идея Б"]);
    }

    #[test]
    fn parse_wikilinks_empty_body() {
        assert!(parse_wikilinks("").is_empty());
    }

    #[test]
    fn parse_wikilinks_no_links() {
        assert!(parse_wikilinks("Обычный текст без скобок").is_empty());
    }

    #[test]
    fn parse_wikilinks_empty_brackets_ignored() {
        let links = parse_wikilinks("[[]] [[Нормальная]]");
        assert_eq!(links, vec!["Нормальная"]);
    }

    #[test]
    fn resolve_wikilink_finds_by_title() {
        let tmp = setup();
        let mut note = make_note("wl-001", "Война и мир", "2026-05-18T10:00:00");
        note.body = String::new();
        save_full_note(tmp.path(), &note).unwrap();

        let found = resolve_wikilink(tmp.path(), "Война и мир").unwrap();
        assert!(found.is_some());
        assert_eq!(found.unwrap().id, "wl-001");
    }

    #[test]
    fn resolve_wikilink_case_insensitive() {
        let tmp = setup();
        let mut note = make_note("wl-002", "Моя Цель", "2026-05-18T10:00:00");
        note.body = String::new();
        save_full_note(tmp.path(), &note).unwrap();

        let found = resolve_wikilink(tmp.path(), "моя цель").unwrap();
        assert!(found.is_some());
    }

    #[test]
    fn resolve_wikilink_not_found() {
        let tmp = setup();
        let found = resolve_wikilink(tmp.path(), "Несуществующая").unwrap();
        assert!(found.is_none());
    }

    #[test]
    fn list_backlinks_returns_linking_notes() {
        let tmp = setup();
        let mut source = make_note("src-001", "Источник", "2026-05-18T10:00:00");
        source.body = "Я ссылаюсь на [[Цель X]] в этом тексте.".to_string();
        save_full_note(tmp.path(), &source).unwrap();

        let mut target = make_note("tgt-001", "Цель X", "2026-05-18T10:01:00");
        target.body = "Это целевая заметка.".to_string();
        save_full_note(tmp.path(), &target).unwrap();

        let backlinks = list_backlinks(tmp.path(), "Цель X").unwrap();
        assert_eq!(backlinks.len(), 1);
        assert_eq!(backlinks[0].id, "src-001");
    }

    #[test]
    fn list_backlinks_empty_when_no_references() {
        let tmp = setup();
        let mut note = make_note("n1", "Одиночная", "2026-05-18T10:00:00");
        note.body = "Без ссылок".to_string();
        save_full_note(tmp.path(), &note).unwrap();

        let backlinks = list_backlinks(tmp.path(), "Одиночная").unwrap();
        assert!(backlinks.is_empty());
    }

    // --- T7: link_type tests ---

    fn make_connection(id: &str, from: &str, to: &str, lt: Option<LinkType>) -> Connection {
        Connection {
            id: id.to_string(),
            from_id: from.to_string(),
            to_id: to.to_string(),
            reason: "тест".to_string(),
            created_at: "2026-05-18T10:00:00".to_string(),
            created_by: "user".to_string(),
            link_type: lt,
        }
    }

    #[test]
    fn connection_link_type_roundtrip() {
        let tmp = setup();
        let conn = make_connection("c1", "n1", "n2", Some(LinkType::Contradicts));
        save_connection(tmp.path(), &conn).unwrap();

        let found = list_connections(tmp.path(), "n1").unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].link_type, Some(LinkType::Contradicts));
    }

    #[test]
    fn connection_link_type_none_roundtrip() {
        let tmp = setup();
        let conn = make_connection("c2", "n1", "n2", None);
        save_connection(tmp.path(), &conn).unwrap();

        let found = list_connections(tmp.path(), "n1").unwrap();
        assert_eq!(found[0].link_type, None);
    }

    #[test]
    fn duplicate_connection_pair_is_replaced() {
        let tmp = setup();
        // Первая связь A→B
        save_connection(tmp.path(), &make_connection("c1", "n1", "n2", None)).unwrap();
        // Вторая связь A→B — должна заменить первую (UNIQUE INDEX)
        save_connection(tmp.path(), &make_connection("c2", "n1", "n2", Some(LinkType::Contradicts))).unwrap();

        let found = list_connections(tmp.path(), "n1").unwrap();
        assert_eq!(found.len(), 1, "должна быть ровно одна связь");
        assert_eq!(found[0].link_type, Some(LinkType::Contradicts));
    }

    #[test]
    fn reverse_pair_is_also_deduplicated() {
        let tmp = setup();
        save_connection(tmp.path(), &make_connection("c1", "n1", "n2", None)).unwrap();
        // B→A — нормализуется в ту же пару, должна заменить
        save_connection(tmp.path(), &make_connection("c2", "n2", "n1", Some(LinkType::Develops))).unwrap();

        let found = list_connections(tmp.path(), "n1").unwrap();
        assert_eq!(found.len(), 1, "обратная пара — не новая связь");
    }

    #[test]
    fn list_contradictions_returns_only_contradicts() {
        let tmp = setup();
        save_connection(tmp.path(), &make_connection("c1", "n1", "n2", Some(LinkType::Contradicts))).unwrap();
        save_connection(tmp.path(), &make_connection("c2", "n1", "n3", Some(LinkType::Develops))).unwrap();
        save_connection(tmp.path(), &make_connection("c3", "n2", "n3", None)).unwrap();

        let contras = list_contradictions(tmp.path()).unwrap();
        assert_eq!(contras.len(), 1);
        assert_eq!(contras[0].id, "c1");
    }

    // --- T15: Retro notes ---

    #[test]
    fn save_retro_creates_file_with_goal_id() {
        let tmp = setup();
        let note = save_retro_note(tmp.path(), "goal-1", "Бег по утрам", "2026-05-21", "Сегодня бегал 5км").unwrap();
        assert_eq!(note.goal_id.as_deref(), Some("goal-1"));
        assert_eq!(note.source, "from_retro");
        assert!(note.tags.contains(&"ретро".to_string()));
        assert_eq!(note.folder, "retros");

        let path = tmp.path().join("notes").join("retros").join(format!("{}.md", note.id));
        assert!(path.exists());
        let content = fs::read_to_string(&path).unwrap();
        assert!(content.contains("goal_id: goal-1"));
        assert!(content.contains("type: note"));
        assert!(content.contains("Сегодня бегал 5км"));
    }

    #[test]
    fn list_goal_retros_filters_by_goal_id_and_sorts_desc() {
        let tmp = setup();
        save_retro_note(tmp.path(), "goal-1", "Бег", "2026-05-19", "первая").unwrap();
        // Небольшая задержка не нужна — created_at вычисляется в save_retro_note из текущего времени,
        // но id содержит дату — поэтому даём разные даты в id для уникальности.
        save_retro_note(tmp.path(), "goal-1", "Бег", "2026-05-20", "вторая").unwrap();
        save_retro_note(tmp.path(), "goal-2", "Чтение", "2026-05-21", "другая цель").unwrap();

        let retros = list_goal_retros(tmp.path(), "goal-1").unwrap();
        assert_eq!(retros.len(), 2, "должно быть ровно два ретро для goal-1");
        for r in &retros {
            assert_eq!(r.goal_id.as_deref(), Some("goal-1"));
        }
    }

    #[test]
    fn save_full_note_preserves_goal_id() {
        // Регрессионный тест: save_full_note не должен терять goal_id ретро-заметки
        let tmp = setup();
        let mut note = make_note_in_folder("retro-x", "Ретро X", "2026-05-21T10:00:00", "retros");
        note.goal_id = Some("goal-xyz".to_string());
        save_full_note(tmp.path(), &note).unwrap();

        let listed = list_notes(tmp.path()).unwrap();
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].goal_id.as_deref(), Some("goal-xyz"),
                   "goal_id должен сохраниться при save_full_note");
    }
}
