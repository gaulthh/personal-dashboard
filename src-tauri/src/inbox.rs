use std::fs;
use std::path::Path;
use serde::{Deserialize, Serialize};
use crate::vault::VaultError;

#[derive(Debug, Serialize, Deserialize, Clone)]
struct InboxFrontmatter {
    #[serde(rename = "type")]
    item_type: String,
    id: String,
    created_at: String,
    #[serde(default)]
    processed: bool,
}

/// Запись во Входящих.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct InboxItem {
    pub id: String,
    pub text: String,
    pub created_at: String,
    #[serde(default)]
    pub processed: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
struct NoteFrontmatter {
    id: String,
    title: String,
    created_at: String,
    source: String,
}

/// Простая заметка (Срез 4: source = from_inbox).
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Note {
    pub id: String,
    pub title: String,
    pub created_at: String,
    pub source: String,
    pub body: String,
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

/// Читает все записи из vault/inbox/, отсортированные по дате (новые сверху).
pub fn list_inbox(vault_path: &Path) -> Result<Vec<InboxItem>, VaultError> {
    let dir = vault_path.join("inbox");
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut items: Vec<InboxItem> = fs::read_dir(&dir)?
        .filter_map(|e| e.ok())
        .filter(|e| e.path().extension().and_then(|x| x.to_str()) == Some("md"))
        .filter_map(|e| {
            let content = fs::read_to_string(e.path()).ok()?;
            let (yaml, body) = split_frontmatter(&content)?;
            let fm: InboxFrontmatter = serde_yaml::from_str(&yaml).ok()?;
            Some(InboxItem {
                id: fm.id,
                text: body.trim().to_string(),
                created_at: fm.created_at,
                processed: fm.processed,
            })
        })
        .collect();
    items.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Ok(items)
}

/// Сохраняет запись в vault/inbox/{id}.md.
pub fn save_inbox_item(vault_path: &Path, item: &InboxItem) -> Result<(), VaultError> {
    let dir = vault_path.join("inbox");
    fs::create_dir_all(&dir)?;
    let fm = InboxFrontmatter {
        item_type: "inbox".to_string(),
        id: item.id.clone(),
        created_at: item.created_at.clone(),
        processed: item.processed,
    };
    let yaml = serde_yaml::to_string(&fm)?;
    let content = format!("---\n{}---\n\n{}\n", yaml, item.text.trim());
    fs::write(dir.join(format!("{}.md", item.id)), content)?;
    Ok(())
}

/// Удаляет запись из vault/inbox/. Если файл не найден — не ошибка.
pub fn delete_inbox_item(vault_path: &Path, id: &str) -> Result<(), VaultError> {
    let path = vault_path.join("inbox").join(format!("{}.md", id));
    if path.exists() {
        fs::remove_file(&path)?;
    }
    Ok(())
}

/// Пытается найти полный путь к исполняемому файлу `claude`.
///
/// Сначала — через PATH-резолюшен. Если не нашли (например, потому что Tauri-процесс,
/// запущенный через ярлык, унаследовал stale PATH от explorer'а без user-добавок) —
/// проверяем известные fallback-локации, куда обычно ставится Claude Code CLI:
/// - `%USERPROFILE%\.local\bin\claude.exe` (стандартный путь установщика Anthropic)
/// - `%APPDATA%\npm\claude.cmd` (если установлен через npm globally)
fn resolve_claude_path() -> Option<std::path::PathBuf> {
    let exe_names: &[&str] = if cfg!(target_os = "windows") {
        &["claude.cmd", "claude.exe", "claude"]
    } else {
        &["claude"]
    };

    // Первичный поиск через PATH.
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            for name in exe_names {
                let full = dir.join(name);
                if full.is_file() {
                    return Some(full);
                }
            }
        }
    }

    // Fallback-локации. Только Windows — на Unix претензий к PATH меньше.
    #[cfg(target_os = "windows")]
    {
        let mut fallback_dirs: Vec<std::path::PathBuf> = Vec::new();

        // %USERPROFILE%\.local\bin
        if let Ok(home) = std::env::var("USERPROFILE") {
            fallback_dirs.push(std::path::PathBuf::from(&home).join(".local").join("bin"));
        }

        // %APPDATA%\npm
        if let Ok(appdata) = std::env::var("APPDATA") {
            fallback_dirs.push(std::path::PathBuf::from(&appdata).join("npm"));
        }

        for dir in fallback_dirs {
            for name in exe_names {
                let full = dir.join(name);
                if full.is_file() {
                    return Some(full);
                }
            }
        }
    }

    None
}

/// Запускает `claude -p <prompt>` как субпроцесс и возвращает stdout.
///
/// Использует прямой полный путь до `claude.exe` (через `resolve_claude_path`), а не
/// доверяет резолюшену через CreateProcess: в installed-режиме PATH может быть stale,
/// и `Command::new("claude")` фейлит даже когда CLI прекрасно работает в PowerShell.
pub fn run_claude(prompt: &str) -> Result<String, String> {
    let claude_path = resolve_claude_path()
        .ok_or_else(|| {
            "Не найден claude CLI. Убедитесь, что Claude Code установлен \
             (обычно в %USERPROFILE%\\.local\\bin или %APPDATA%\\npm) \
             и доступен в PATH.".to_string()
        })?;

    let output = crate::util::build_command(&claude_path)
        .arg("-p")
        .arg(prompt)
        .output()
        .map_err(|e| format!("Не удалось запустить claude ({}): {}", claude_path.display(), e))?;

    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).to_string())
    } else {
        // Собираем диагностический отчёт — exit code + stderr + stdout + резолюшен пути.
        // Иначе в installed-режиме непонятно почему claude падает: stderr может быть пустым,
        // PATH может быть другим, или claude не находит свои creds.
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).to_string();
        let resolved = resolve_claude_path()
            .map(|p| p.display().to_string())
            .unwrap_or_else(|| "не удалось найти claude в PATH".to_string());
        let path_var = std::env::var("PATH").unwrap_or_else(|_| "(PATH не задан)".to_string());

        let mut msg = format!(
            "claude завершился с кодом {:?}\n",
            output.status.code()
        );
        if !stderr.trim().is_empty() {
            msg.push_str(&format!("\nstderr:\n{}\n", stderr.trim()));
        }
        if !stdout.trim().is_empty() {
            msg.push_str(&format!("\nstdout:\n{}\n", stdout.trim()));
        }
        msg.push_str(&format!("\nразрешённый путь к claude: {}\n", resolved));
        msg.push_str(&format!("\nPATH:\n{}", path_var));

        Err(msg)
    }
}

/// Сохраняет заметку в vault/notes/{id}.md.
pub fn save_note(vault_path: &Path, note: &Note) -> Result<(), VaultError> {
    let dir = vault_path.join("notes");
    fs::create_dir_all(&dir)?;
    let fm = NoteFrontmatter {
        id: note.id.clone(),
        title: note.title.clone(),
        created_at: note.created_at.clone(),
        source: note.source.clone(),
    };
    let yaml = serde_yaml::to_string(&fm)?;
    let content = format!("---\n{}---\n\n{}\n", yaml, note.body.trim());
    fs::write(dir.join(format!("{}.md", note.id)), content)?;
    Ok(())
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

    fn make_item(id: &str, text: &str, date: &str) -> InboxItem {
        InboxItem {
            id: id.to_string(),
            text: text.to_string(),
            created_at: date.to_string(),
            processed: false,
        }
    }

    #[test]
    fn inbox_list_empty_returns_empty() {
        let tmp = setup();
        let items = list_inbox(tmp.path()).unwrap();
        assert!(items.is_empty());
    }

    #[test]
    fn inbox_save_and_list() {
        let tmp = setup();
        let item = make_item("inbox-001", "Погуглить Вим Хофа", "2026-05-18T10:30:00");
        save_inbox_item(tmp.path(), &item).unwrap();

        let items = list_inbox(tmp.path()).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].id, "inbox-001");
        assert_eq!(items[0].text, "Погуглить Вим Хофа");
        assert_eq!(items[0].created_at, "2026-05-18T10:30:00");
        assert!(!items[0].processed);
    }

    #[test]
    fn inbox_delete_removes_item() {
        let tmp = setup();
        save_inbox_item(tmp.path(), &make_item("inbox-002", "Удалить меня", "2026-05-18T11:00:00")).unwrap();
        delete_inbox_item(tmp.path(), "inbox-002").unwrap();

        let items = list_inbox(tmp.path()).unwrap();
        assert!(items.is_empty());
        assert!(!tmp.path().join("inbox").join("inbox-002.md").exists());
    }

    #[test]
    fn inbox_delete_nonexistent_is_ok() {
        let tmp = setup();
        delete_inbox_item(tmp.path(), "inbox-nonexistent").unwrap();
    }

    #[test]
    fn inbox_sorted_newest_first() {
        let tmp = setup();
        save_inbox_item(tmp.path(), &make_item("inbox-a", "Старая",   "2026-05-16T08:00:00")).unwrap();
        save_inbox_item(tmp.path(), &make_item("inbox-b", "Новая",    "2026-05-18T10:00:00")).unwrap();
        save_inbox_item(tmp.path(), &make_item("inbox-c", "Средняя",  "2026-05-17T12:00:00")).unwrap();

        let items = list_inbox(tmp.path()).unwrap();
        assert_eq!(items[0].id, "inbox-b");
        assert_eq!(items[1].id, "inbox-c");
        assert_eq!(items[2].id, "inbox-a");
    }

    #[test]
    fn inbox_text_with_newlines_roundtrip() {
        let tmp = setup();
        let text = "Строка первая\nСтрока вторая\nСтрока третья";
        save_inbox_item(tmp.path(), &make_item("inbox-multiline", text, "2026-05-18T15:00:00")).unwrap();

        let items = list_inbox(tmp.path()).unwrap();
        assert_eq!(items[0].text, text);
    }

    #[test]
    fn note_save_creates_file() {
        let tmp = setup();
        let note = Note {
            id: "note-001".to_string(),
            title: "Идея о дыхании".to_string(),
            created_at: "2026-05-18T10:30:00".to_string(),
            source: "from_inbox".to_string(),
            body: "Текст заметки здесь".to_string(),
        };
        save_note(tmp.path(), &note).unwrap();

        let path = tmp.path().join("notes").join("note-001.md");
        assert!(path.exists());
        let content = fs::read_to_string(&path).unwrap();
        assert!(content.contains("id: note-001"));
        assert!(content.contains("source: from_inbox"));
        assert!(content.contains("Текст заметки здесь"));
    }

    #[test]
    fn note_body_multiline_roundtrip() {
        let tmp = setup();
        let body = "Многострочный\nтекст заметки";
        let note = Note {
            id: "note-002".to_string(),
            title: "Заметка".to_string(),
            created_at: "2026-05-18T12:00:00".to_string(),
            source: "from_inbox".to_string(),
            body: body.to_string(),
        };
        save_note(tmp.path(), &note).unwrap();

        let content = fs::read_to_string(tmp.path().join("notes").join("note-002.md")).unwrap();
        assert!(content.contains(body));
    }
}
