use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use chrono::{Datelike, Local};

// ─── Public structs ──────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Person {
    pub id: String,
    pub name: String,
    pub how_met: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub birthday: Option<String>,
    #[serde(default)]
    pub interests: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
    pub interactions: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Exercise {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub sets: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub reps: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub duration_sec: Option<u32>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ProgramVersion {
    pub version: u32,
    pub since: String,
    #[serde(default)]
    pub exercises: Vec<Exercise>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Book {
    pub id: String,
    pub title: String,
    pub author: String,
    pub status: String, // "reading" | "finished" | "want"
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub progress_pages: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub total_pages: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub started_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub finished_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub notes: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TrainingProgram {
    pub id: String,
    pub name: String,
    pub current_version: u32,
    #[serde(default)]
    pub versions: Vec<ProgramVersion>,
    pub created_at: String,
    pub updated_at: String,
    pub execution_log: String,
    /// Дни недели, в которые запланирована программа: "mon", "tue", "wed", "thu", "fri", "sat", "sun".
    #[serde(default)]
    pub scheduled_days: Vec<String>,
}

// ─── Internal frontmatter: read structs ──────────────────────────────────────

#[derive(Deserialize)]
struct PersonFm {
    #[serde(default)]
    id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    how_met: String,
    #[serde(default)]
    birthday: Option<String>,
    #[serde(default)]
    interests: Vec<String>,
    #[serde(default)]
    created_at: String,
    #[serde(default)]
    updated_at: String,
}

#[derive(Deserialize)]
struct BookFm {
    #[serde(default)]
    id: String,
    #[serde(default)]
    title: String,
    #[serde(default)]
    author: String,
    #[serde(default = "default_book_status")]
    status: String,
    #[serde(default)]
    progress_pages: Option<u32>,
    #[serde(default)]
    total_pages: Option<u32>,
    #[serde(default)]
    started_at: Option<String>,
    #[serde(default)]
    finished_at: Option<String>,
    #[serde(default)]
    created_at: String,
    #[serde(default)]
    updated_at: String,
}

fn default_book_status() -> String {
    "want".to_string()
}

#[derive(Deserialize)]
struct TrainingProgramFm {
    #[serde(default)]
    id: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    current_version: u32,
    #[serde(default)]
    versions: Vec<ProgramVersion>,
    #[serde(default)]
    created_at: String,
    #[serde(default)]
    updated_at: String,
    #[serde(default)]
    scheduled_days: Vec<String>,
}

// ─── Internal frontmatter: write structs ─────────────────────────────────────

#[derive(Serialize)]
struct PersonWrite {
    #[serde(rename = "type")]
    kind: String,
    id: String,
    /// Дублирует name — нужно для wikilinks и совместимости с Obsidian.
    title: String,
    name: String,
    how_met: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    birthday: Option<String>,
    interests: Vec<String>,
    created_at: String,
    updated_at: String,
}

#[derive(Serialize)]
struct BookWrite {
    #[serde(rename = "type")]
    kind: String,
    id: String,
    title: String,
    author: String,
    status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    progress_pages: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    total_pages: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    started_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    finished_at: Option<String>,
    created_at: String,
    updated_at: String,
}

#[derive(Serialize)]
struct TrainingProgramWrite {
    #[serde(rename = "type")]
    kind: String,
    id: String,
    /// Дублирует name — нужно для wikilinks и совместимости с Obsidian.
    title: String,
    name: String,
    current_version: u32,
    versions: Vec<ProgramVersion>,
    created_at: String,
    updated_at: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    scheduled_days: Vec<String>,
}

// ─── Utilities ───────────────────────────────────────────────────────────────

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

fn transliterate_char(c: char) -> &'static str {
    match c {
        'а' => "a",  'б' => "b",  'в' => "v",  'г' => "g",  'д' => "d",
        'е' => "e",  'ё' => "yo", 'ж' => "zh", 'з' => "z",  'и' => "i",
        'й' => "y",  'к' => "k",  'л' => "l",  'м' => "m",  'н' => "n",
        'о' => "o",  'п' => "p",  'р' => "r",  'с' => "s",  'т' => "t",
        'у' => "u",  'ф' => "f",  'х' => "kh", 'ц' => "ts", 'ч' => "ch",
        'ш' => "sh", 'щ' => "sch",'ъ' => "",   'ы' => "y",  'ь' => "",
        'э' => "e",  'ю' => "yu", 'я' => "ya",
        _ => "",
    }
}

pub fn generate_slug(name: &str) -> String {
    let mut buf = String::new();
    for c in name.chars() {
        let lc = c.to_lowercase().next().unwrap_or(c);
        if lc.is_ascii_alphanumeric() {
            buf.push(lc);
        } else if lc == ' ' || lc == '-' || lc == '_' {
            buf.push('_');
        } else {
            let t = transliterate_char(lc);
            if t.is_empty() {
                buf.push('_');
            } else {
                buf.push_str(t);
            }
        }
    }
    buf.split('_')
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("_")
}

fn unique_slug(dir: &Path, base: &str) -> String {
    if !dir.join(format!("{}.md", base)).exists() {
        return base.to_string();
    }
    let mut n = 2u32;
    loop {
        let candidate = format!("{}_{}", base, n);
        if !dir.join(format!("{}.md", candidate)).exists() {
            return candidate;
        }
        n += 1;
    }
}

fn now_str() -> String {
    Local::now().format("%Y-%m-%dT%H:%M:%S").to_string()
}

// ─── Person ──────────────────────────────────────────────────────────────────

pub fn list_people(vault_path: &Path) -> Result<Vec<Person>, String> {
    let dir = vault_path.join("notes").join("people");
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut people: Vec<Person> = fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .filter(|e| e.path().extension().and_then(|x| x.to_str()) == Some("md"))
        .filter_map(|e| {
            let content = fs::read_to_string(e.path()).ok()?;
            let (yaml, body) = split_frontmatter(&content)?;
            let fm: PersonFm = serde_yaml::from_str(&yaml).ok()?;
            Some(Person {
                id: fm.id,
                name: fm.name,
                how_met: fm.how_met,
                birthday: fm.birthday,
                interests: fm.interests,
                created_at: fm.created_at,
                updated_at: fm.updated_at,
                interactions: body.trim().to_string(),
            })
        })
        .collect();
    people.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(people)
}

pub fn save_person(vault_path: &Path, mut person: Person) -> Result<Person, String> {
    let dir = vault_path.join("notes").join("people");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let now = now_str();
    if person.id.is_empty() {
        person.id = unique_slug(&dir, &generate_slug(&person.name));
        if person.created_at.is_empty() {
            person.created_at = now.clone();
        }
    }
    person.updated_at = now;
    write_person_file(&dir.join(format!("{}.md", person.id)), &person)?;
    Ok(person)
}

pub fn delete_person(vault_path: &Path, id: &str) -> Result<(), String> {
    let path = vault_path.join("notes").join("people").join(format!("{}.md", id));
    if path.exists() {
        fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn write_person_file(path: &Path, person: &Person) -> Result<(), String> {
    let fw = PersonWrite {
        kind: "person".to_string(),
        id: person.id.clone(),
        title: person.name.clone(),
        name: person.name.clone(),
        how_met: person.how_met.clone(),
        birthday: person.birthday.clone(),
        interests: person.interests.clone(),
        created_at: person.created_at.clone(),
        updated_at: person.updated_at.clone(),
    };
    let yaml = serde_yaml::to_string(&fw).map_err(|e| e.to_string())?;
    let body = person.interactions.trim();
    let content = if body.is_empty() {
        format!("---\n{}---\n\n## История взаимодействий\n", yaml)
    } else {
        format!("---\n{}---\n\n{}\n", yaml, body)
    };
    fs::write(path, content).map_err(|e| e.to_string())
}

// ─── Book ────────────────────────────────────────────────────────────────────

pub fn list_books(vault_path: &Path) -> Result<Vec<Book>, String> {
    let dir = vault_path.join("notes").join("books");
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut books: Vec<Book> = fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .filter(|e| e.path().extension().and_then(|x| x.to_str()) == Some("md"))
        .filter_map(|e| {
            let content = fs::read_to_string(e.path()).ok()?;
            let (yaml, body) = split_frontmatter(&content)?;
            let fm: BookFm = serde_yaml::from_str(&yaml).ok()?;
            Some(Book {
                id: fm.id,
                title: fm.title,
                author: fm.author,
                status: fm.status,
                progress_pages: fm.progress_pages,
                total_pages: fm.total_pages,
                started_at: fm.started_at,
                finished_at: fm.finished_at,
                created_at: fm.created_at,
                updated_at: fm.updated_at,
                notes: body.trim().to_string(),
            })
        })
        .collect();
    books.sort_by(|a, b| a.title.cmp(&b.title));
    Ok(books)
}

pub fn save_book(vault_path: &Path, mut book: Book) -> Result<Book, String> {
    let dir = vault_path.join("notes").join("books");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let now = now_str();
    if book.id.is_empty() {
        book.id = unique_slug(&dir, &generate_slug(&book.title));
        if book.created_at.is_empty() {
            book.created_at = now.clone();
        }
    }
    book.updated_at = now;
    write_book_file(&dir.join(format!("{}.md", book.id)), &book)?;
    Ok(book)
}

pub fn delete_book(vault_path: &Path, id: &str) -> Result<(), String> {
    let path = vault_path.join("notes").join("books").join(format!("{}.md", id));
    if path.exists() {
        fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn write_book_file(path: &Path, book: &Book) -> Result<(), String> {
    let fw = BookWrite {
        kind: "book".to_string(),
        id: book.id.clone(),
        title: book.title.clone(),
        author: book.author.clone(),
        status: book.status.clone(),
        progress_pages: book.progress_pages,
        total_pages: book.total_pages,
        started_at: book.started_at.clone(),
        finished_at: book.finished_at.clone(),
        created_at: book.created_at.clone(),
        updated_at: book.updated_at.clone(),
    };
    let yaml = serde_yaml::to_string(&fw).map_err(|e| e.to_string())?;
    let body = book.notes.trim();
    let content = if body.is_empty() {
        format!("---\n{}---\n\n## Заметки и выводы\n", yaml)
    } else {
        format!("---\n{}---\n\n{}\n", yaml, body)
    };
    fs::write(path, content).map_err(|e| e.to_string())
}

// ─── Training Program ────────────────────────────────────────────────────────

pub fn list_training_programs(vault_path: &Path) -> Result<Vec<TrainingProgram>, String> {
    let dir = vault_path.join("notes").join("training-programs");
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut programs: Vec<TrainingProgram> = fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .filter(|e| e.path().extension().and_then(|x| x.to_str()) == Some("md"))
        .filter_map(|e| {
            let content = fs::read_to_string(e.path()).ok()?;
            let (yaml, body) = split_frontmatter(&content)?;
            let fm: TrainingProgramFm = serde_yaml::from_str(&yaml).ok()?;
            Some(TrainingProgram {
                id: fm.id,
                name: fm.name,
                current_version: fm.current_version,
                versions: fm.versions,
                created_at: fm.created_at,
                updated_at: fm.updated_at,
                execution_log: body.trim().to_string(),
                scheduled_days: fm.scheduled_days,
            })
        })
        .collect();
    programs.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(programs)
}

pub fn save_training_program(vault_path: &Path, mut program: TrainingProgram) -> Result<TrainingProgram, String> {
    let dir = vault_path.join("notes").join("training-programs");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let now = now_str();
    if program.id.is_empty() {
        program.id = unique_slug(&dir, &generate_slug(&program.name));
        if program.created_at.is_empty() {
            program.created_at = now.clone();
        }
        // Инициализируем версию 1 если нет версий
        if program.versions.is_empty() {
            program.current_version = 1;
            program.versions.push(ProgramVersion {
                version: 1,
                since: Local::now().format("%Y-%m-%d").to_string(),
                exercises: vec![],
            });
        }
    }
    program.updated_at = now;

    // Если файл уже существует и execution_log пришёл пустым — сохраняем старый
    let file_path = dir.join(format!("{}.md", program.id));
    if program.execution_log.is_empty() && file_path.exists() {
        if let Ok(content) = fs::read_to_string(&file_path) {
            if let Some((_, body)) = split_frontmatter(&content) {
                let existing_log = body.trim().to_string();
                if !existing_log.is_empty() {
                    program.execution_log = existing_log;
                }
            }
        }
    }

    write_training_program_file(&file_path, &program)?;
    Ok(program)
}

/// Возвращает программы тренировок, запланированные на сегодняшний день недели.
pub fn get_todays_scheduled_programs(vault_path: &Path) -> Result<Vec<TrainingProgram>, String> {
    let today_abbr = match chrono::Local::now().date_naive().weekday() {
        chrono::Weekday::Mon => "mon",
        chrono::Weekday::Tue => "tue",
        chrono::Weekday::Wed => "wed",
        chrono::Weekday::Thu => "thu",
        chrono::Weekday::Fri => "fri",
        chrono::Weekday::Sat => "sat",
        chrono::Weekday::Sun => "sun",
    };
    let all = list_training_programs(vault_path)?;
    Ok(all.into_iter()
        .filter(|p| p.scheduled_days.iter().any(|d| d == today_abbr))
        .collect())
}

pub fn delete_training_program(vault_path: &Path, id: &str) -> Result<(), String> {
    let path = vault_path.join("notes").join("training-programs").join(format!("{}.md", id));
    if path.exists() {
        fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn write_training_program_file(path: &Path, program: &TrainingProgram) -> Result<(), String> {
    let fw = TrainingProgramWrite {
        kind: "program".to_string(),
        id: program.id.clone(),
        title: program.name.clone(),
        name: program.name.clone(),
        current_version: program.current_version,
        versions: program.versions.clone(),
        created_at: program.created_at.clone(),
        updated_at: program.updated_at.clone(),
        scheduled_days: program.scheduled_days.clone(),
    };
    let yaml = serde_yaml::to_string(&fw).map_err(|e| e.to_string())?;
    let body = program.execution_log.trim();
    let content = if body.is_empty() {
        format!("---\n{}---\n\n## История выполнений\n", yaml)
    } else {
        format!("---\n{}---\n\n{}\n", yaml, body)
    };
    fs::write(path, content).map_err(|e| e.to_string())
}

// ─── Log operations ───────────────────────────────────────────────────────────

/// Записывает выполнение тренировки: обновляет frontmatter дня (если он существует)
/// и дописывает строку в «История выполнений» файла программы.
pub fn log_training_session(
    vault_path: &Path,
    program_id: &str,
    date: &str,
    notes: &str,
) -> Result<(), String> {
    let prog_path = vault_path
        .join("notes")
        .join("training-programs")
        .join(format!("{}.md", program_id));
    if !prog_path.exists() {
        return Err(format!("Программа тренировки '{}' не найдена", program_id));
    }

    // Получаем текущую версию из файла программы
    let prog_content = fs::read_to_string(&prog_path).map_err(|e| e.to_string())?;
    let (yaml, _) = split_frontmatter(&prog_content)
        .ok_or_else(|| "Неверный формат файла программы".to_string())?;
    let fm: TrainingProgramFm = serde_yaml::from_str(&yaml).map_err(|e| e.to_string())?;
    let version = fm.current_version.max(1);

    // Обновляем frontmatter дня (если файл дня существует)
    if let Ok(Some(mut day)) = crate::day::read_day(vault_path, date) {
        if !day.training_programs_done.contains(&program_id.to_string()) {
            day.training_programs_done.push(program_id.to_string());
            let _ = crate::day::save_day(vault_path, &day);
        }
    }

    // Дописываем запись в «История выполнений» программы
    let log_entry = if notes.trim().is_empty() {
        format!("- **{}** (v{})\n", date, version)
    } else {
        format!("- **{}** (v{}): {}\n", date, version, notes.trim())
    };

    let new_content = if prog_content.contains("## История выполнений") {
        format!("{}\n{}", prog_content.trim_end_matches('\n'), log_entry)
    } else {
        format!("{}\n\n## История выполнений\n{}", prog_content.trim_end_matches('\n'), log_entry)
    };
    fs::write(&prog_path, new_content).map_err(|e| e.to_string())?;
    Ok(())
}

/// Записывает сессию чтения: обновляет progress_pages книги и frontmatter дня.
pub fn log_reading_session(
    vault_path: &Path,
    book_id: &str,
    date: &str,
    pages_read: u32,
) -> Result<(), String> {
    let book_path = vault_path
        .join("notes")
        .join("books")
        .join(format!("{}.md", book_id));
    if !book_path.exists() {
        return Err(format!("Книга '{}' не найдена", book_id));
    }

    // Читаем книгу, обновляем progress_pages
    let content = fs::read_to_string(&book_path).map_err(|e| e.to_string())?;
    let (yaml, body) = split_frontmatter(&content)
        .ok_or_else(|| "Неверный формат файла книги".to_string())?;
    let fm: BookFm = serde_yaml::from_str(&yaml).map_err(|e| e.to_string())?;
    let updated_book = Book {
        id: fm.id.clone(),
        title: fm.title,
        author: fm.author,
        status: fm.status,
        progress_pages: Some(fm.progress_pages.unwrap_or(0) + pages_read),
        total_pages: fm.total_pages,
        started_at: fm.started_at,
        finished_at: fm.finished_at,
        created_at: fm.created_at,
        updated_at: now_str(),
        notes: body.trim().to_string(),
    };
    write_book_file(&book_path, &updated_book)?;

    // Обновляем frontmatter дня (если файл дня существует)
    if let Ok(Some(mut day)) = crate::day::read_day(vault_path, date) {
        let entry = crate::day::BookReadingEntry {
            id: book_id.to_string(),
            pages_read,
        };
        if let Some(existing) = day.books_reading.iter_mut().find(|e| e.id == book_id) {
            existing.pages_read += pages_read;
        } else {
            day.books_reading.push(entry);
        }
        let _ = crate::day::save_day(vault_path, &day);
    }

    Ok(())
}

// ─── Tests ────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn slug_latin_name() {
        assert_eq!(generate_slug("John Smith"), "john_smith");
    }

    #[test]
    fn slug_cyrillic_name() {
        let s = generate_slug("Олег Петров");
        assert_eq!(s, "oleg_petrov");
    }

    #[test]
    fn slug_mixed_and_numbers() {
        let s = generate_slug("Test 123 имя");
        assert!(s.contains("test"));
        assert!(s.contains("123"));
    }

    #[test]
    fn slug_collapses_underscores() {
        let s = generate_slug("  hello   world  ");
        assert_eq!(s, "hello_world");
    }

    #[test]
    fn person_save_and_list() {
        let dir = tempdir().unwrap();
        let p = Person {
            id: String::new(),
            name: "Иван Иванов".to_string(),
            how_met: "На конференции".to_string(),
            birthday: None,
            interests: vec!["программирование".to_string()],
            created_at: String::new(),
            updated_at: String::new(),
            interactions: String::new(),
        };
        let saved = save_person(dir.path(), p).unwrap();
        assert!(!saved.id.is_empty());
        assert!(!saved.updated_at.is_empty());

        let list = list_people(dir.path()).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].name, "Иван Иванов");
    }

    #[test]
    fn person_delete() {
        let dir = tempdir().unwrap();
        let p = Person {
            id: String::new(),
            name: "Тест".to_string(),
            how_met: String::new(),
            birthday: None,
            interests: vec![],
            created_at: String::new(),
            updated_at: String::new(),
            interactions: String::new(),
        };
        let saved = save_person(dir.path(), p).unwrap();
        delete_person(dir.path(), &saved.id).unwrap();
        let list = list_people(dir.path()).unwrap();
        assert!(list.is_empty());
    }

    #[test]
    fn book_save_and_list_with_progress() {
        let dir = tempdir().unwrap();
        let b = Book {
            id: String::new(),
            title: "Атомные привычки".to_string(),
            author: "Джеймс Клир".to_string(),
            status: "reading".to_string(),
            progress_pages: Some(50),
            total_pages: Some(300),
            started_at: None,
            finished_at: None,
            created_at: String::new(),
            updated_at: String::new(),
            notes: String::new(),
        };
        let saved = save_book(dir.path(), b).unwrap();
        assert_eq!(saved.status, "reading");
        assert_eq!(saved.progress_pages, Some(50));

        let list = list_books(dir.path()).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].progress_pages, Some(50));
    }

    #[test]
    fn book_delete() {
        let dir = tempdir().unwrap();
        let b = Book {
            id: String::new(),
            title: "Тест".to_string(),
            author: "Автор".to_string(),
            status: "want".to_string(),
            progress_pages: None,
            total_pages: None,
            started_at: None,
            finished_at: None,
            created_at: String::new(),
            updated_at: String::new(),
            notes: String::new(),
        };
        let saved = save_book(dir.path(), b).unwrap();
        delete_book(dir.path(), &saved.id).unwrap();
        assert!(list_books(dir.path()).unwrap().is_empty());
    }

    #[test]
    fn training_program_save_and_list() {
        let dir = tempdir().unwrap();
        let prog = TrainingProgram {
            id: String::new(),
            name: "Силовая А".to_string(),
            current_version: 0,
            versions: vec![],
            created_at: String::new(),
            updated_at: String::new(),
            execution_log: String::new(),
            scheduled_days: vec![],
        };
        let saved = save_training_program(dir.path(), prog).unwrap();
        assert!(!saved.id.is_empty());
        assert_eq!(saved.current_version, 1); // auto-инициализация

        let list = list_training_programs(dir.path()).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].name, "Силовая А");
    }

    #[test]
    fn log_training_session_appends_entry() {
        let dir = tempdir().unwrap();
        // Создаём программу
        let prog = TrainingProgram {
            id: String::new(),
            name: "Тест".to_string(),
            current_version: 0,
            versions: vec![],
            created_at: String::new(),
            updated_at: String::new(),
            execution_log: String::new(),
            scheduled_days: vec![],
        };
        let saved = save_training_program(dir.path(), prog).unwrap();

        // Логируем выполнение (без файла дня — это нормально)
        log_training_session(dir.path(), &saved.id, "2026-05-19", "тест заметка").unwrap();

        // Проверяем что запись появилась в файле
        let prog_path = dir.path()
            .join("notes")
            .join("training-programs")
            .join(format!("{}.md", saved.id));
        let content = fs::read_to_string(&prog_path).unwrap();
        assert!(content.contains("2026-05-19"));
        assert!(content.contains("тест заметка"));
    }

    #[test]
    fn log_reading_session_updates_progress() {
        let dir = tempdir().unwrap();
        let b = Book {
            id: String::new(),
            title: "Книга".to_string(),
            author: "Автор".to_string(),
            status: "reading".to_string(),
            progress_pages: Some(10),
            total_pages: None,
            started_at: None,
            finished_at: None,
            created_at: String::new(),
            updated_at: String::new(),
            notes: String::new(),
        };
        let saved = save_book(dir.path(), b).unwrap();

        log_reading_session(dir.path(), &saved.id, "2026-05-19", 25).unwrap();

        let list = list_books(dir.path()).unwrap();
        assert_eq!(list[0].progress_pages, Some(35)); // 10 + 25
    }
}
