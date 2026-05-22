use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use crate::vault::VaultError;

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum TaskStatus {
    Open,
    Done,
    Transferred,
    Cancelled,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum TaskSource {
    Manual,
    FromGoal,
    FromInbox,
    FromRetro,
    FromClaude,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Task {
    pub id: String,
    pub title: String,
    pub goal_id: Option<String>,
    pub source: TaskSource,
    pub status: TaskStatus,
    pub transferred_to: Option<String>,
    pub transferred_from: Option<String>,
    /// История переноса: список дат, с которых задачу переносили на следующий
    /// день. Длина == количество переносов в цепочке. Пустой массив для свежих
    /// задач и для старых задач из vault без миграции (Pattern Detective
    /// держит fallback на цепочку через transferred_from).
    #[serde(default)]
    pub transfers: Vec<String>,
    /// T25: время начала задачи в формате HH:MM. Если None — задача без привязки ко времени,
    /// отображается в плоском списке, не в календарном таймлайне.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time_slot: Option<String>,
    /// T25: длительность задачи в минутах. Используется для рендеринга блока в таймлайне.
    /// Если None — отображается как блок дефолтной высоты (30 минут).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_min: Option<u32>,
}

/// Ссылка на прочитанную книгу в конкретный день.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BookReadingEntry {
    pub id: String,
    pub pages_read: u32,
}

/// Запись привычки в файле дня. Поля зависят от типа, тип не дублируется —
/// он хранится в habit-config.yaml (паттерн «День стучится в объект»).
#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(untagged)]
pub enum HabitEntry {
    DurationMinSec {
        minutes: u32,
        seconds: u32,
    },
    SetsReps {
        sets: u32,
        reps: u32,
    },
    Boolean {
        completed: bool,
    },
}

/// Структура дня. Новые поля Среза 2 помечены #[serde(default)] для совместимости
/// со старыми файлами, которые не содержат этих полей.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Day {
    pub date: String,
    pub day_of_week: String,
    pub wake_time: Option<String>,
    pub self_score: Option<u8>,
    #[serde(default)]
    pub self_score_notes: String,
    #[serde(default)]
    pub morning_habits: BTreeMap<String, HabitEntry>,
    #[serde(default)]
    pub processed_by_claude: bool,
    // Срез 2: вечерние количественные поля
    pub steps: Option<u32>,
    pub sleep_hours: Option<f32>,
    // Срез 3: задачи дня
    #[serde(default)]
    pub tasks: Vec<Task>,
    // Срез 8: объекты дня
    #[serde(default)]
    pub training_programs_done: Vec<String>,
    #[serde(default)]
    pub books_reading: Vec<BookReadingEntry>,
    // T4: оценки по настраиваемым шкалам (scale_id → значение)
    #[serde(default)]
    pub scale_scores: BTreeMap<String, i32>,
    // T11: ссылка на аудиофайл в голосовом архиве
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub voice_link: Option<String>,
}

/// Разбивает содержимое файла дня на (yaml_frontmatter, body).
/// Использует построчный обход, чтобы корректно работать с \r\n и \n.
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

/// Читает Day из файла по дате YYYY-MM-DD. Возвращает None если файл не существует.
pub fn read_day(vault_path: &Path, date: &str) -> Result<Option<Day>, VaultError> {
    let path = day_file_path(vault_path, date);
    if !path.exists() {
        return Ok(None);
    }
    let content = fs::read_to_string(&path)?;
    let (yaml, _body) = split_frontmatter(&content)
        .ok_or_else(|| VaultError::InvalidFormat(format!("нет frontmatter в {}", date)))?;
    let day: Day = serde_yaml::from_str(&yaml)?;
    Ok(Some(day))
}

/// Сохраняет Day в файл. Если файл уже есть — обновляет только frontmatter, тело не трогает.
pub fn save_day(vault_path: &Path, day: &Day) -> Result<(), VaultError> {
    let path = day_file_path(vault_path, &day.date);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let yaml = serde_yaml::to_string(day)?;
    let raw = if path.exists() {
        let existing = fs::read_to_string(&path)?;
        let body = split_frontmatter(&existing)
            .map(|(_, b)| b)
            .unwrap_or_default();
        format!("---\n{}---\n{}", yaml, body)
    } else {
        let header = date_header(&day.date, &day.day_of_week);
        format!("---\n{}---\n\n{}\n", yaml, header)
    };
    let content = format!("{}\n", raw.trim_end_matches('\n'));
    fs::write(&path, content)?;
    Ok(())
}

fn day_file_path(vault_path: &Path, date: &str) -> PathBuf {
    let mut parts = date.splitn(3, '-');
    let year = parts.next().unwrap_or("0000");
    let month = parts.next().unwrap_or("00");
    vault_path
        .join("days")
        .join(year)
        .join(month)
        .join(format!("{}.md", date))
}

/// Формирует заголовок тела файла: «# Воскресенье, 26 апреля»
fn date_header(date: &str, day_of_week: &str) -> String {
    let mut parts = date.splitn(3, '-');
    let _year = parts.next().unwrap_or("0000");
    let month_num: u32 = parts.next().unwrap_or("0").parse().unwrap_or(0);
    let day_num: u32 = parts.next().unwrap_or("0").parse().unwrap_or(0);
    let dow = capitalize_first(day_of_week);
    format!("# {}, {} {}", dow, day_num, month_genitive(month_num))
}

fn month_genitive(month: u32) -> &'static str {
    match month {
        1 => "января",
        2 => "февраля",
        3 => "марта",
        4 => "апреля",
        5 => "мая",
        6 => "июня",
        7 => "июля",
        8 => "августа",
        9 => "сентября",
        10 => "октября",
        11 => "ноября",
        12 => "декабря",
        _ => "?",
    }
}

fn capitalize_first(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        None => String::new(),
        Some(c) => c.to_uppercase().collect::<String>() + chars.as_str(),
    }
}

/// Задача с прикреплённой датой дня — для общего среза задач (T1/Шаг 5).
/// При сериализации `task` разворачивается на верхний уровень, JSON получается плоским.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TaskWithDate {
    pub date: String,
    #[serde(flatten)]
    pub task: Task,
}

/// Обходит `vault/days/YYYY/MM/*.md`, возвращает все задачи из всех дней
/// с проставленной датой исходного дня. Используется во вкладке «Задачи».
pub fn list_all_tasks(vault_path: &Path) -> Result<Vec<TaskWithDate>, VaultError> {
    let days_dir = vault_path.join("days");
    if !days_dir.exists() {
        return Ok(Vec::new());
    }
    let mut result = Vec::new();
    for year_entry in fs::read_dir(&days_dir)? {
        let year_entry = year_entry?;
        if !year_entry.file_type()?.is_dir() {
            continue;
        }
        for month_entry in fs::read_dir(year_entry.path())? {
            let month_entry = month_entry?;
            if !month_entry.file_type()?.is_dir() {
                continue;
            }
            for day_entry in fs::read_dir(month_entry.path())? {
                let day_entry = day_entry?;
                let path = day_entry.path();
                if path.extension().and_then(|s| s.to_str()) != Some("md") {
                    continue;
                }
                let stem = match path.file_stem().and_then(|s| s.to_str()) {
                    Some(s) => s.to_string(),
                    None => continue,
                };
                if NaiveDate::parse_from_str(&stem, "%Y-%m-%d").is_err() {
                    continue;
                }
                if let Some(day) = read_day(vault_path, &stem)? {
                    for task in day.tasks {
                        result.push(TaskWithDate {
                            date: stem.clone(),
                            task,
                        });
                    }
                }
            }
        }
    }
    Ok(result)
}

/// Читает все дни в диапазоне [from, to] включительно.
/// Дни без файла пропускаются (не добавляются как None).
pub fn read_days_range(vault_path: &Path, from: &str, to: &str) -> Result<Vec<Day>, VaultError> {
    let from_date = NaiveDate::parse_from_str(from, "%Y-%m-%d")
        .map_err(|e| VaultError::InvalidFormat(format!("неверная дата from: {}", e)))?;
    let to_date = NaiveDate::parse_from_str(to, "%Y-%m-%d")
        .map_err(|e| VaultError::InvalidFormat(format!("неверная дата to: {}", e)))?;

    let mut days = Vec::new();
    let mut current = from_date;
    while current <= to_date {
        let date_str = current.format("%Y-%m-%d").to_string();
        if let Some(day) = read_day(vault_path, &date_str)? {
            days.push(day);
        }
        current = current.succ_opt()
            .ok_or_else(|| VaultError::InvalidFormat("дата вышла за пределы диапазона".into()))?;
    }
    Ok(days)
}

/// Возвращает пользовательский текст из тела файла дня (всё после заголовка # ...).
/// Возвращает None если файла нет или пользовательский текст пустой.
pub fn read_day_body(vault_path: &Path, date: &str) -> Result<Option<String>, VaultError> {
    let path = day_file_path(vault_path, date);
    if !path.exists() {
        return Ok(None);
    }
    let content = fs::read_to_string(&path)?;
    let (_, body) = match split_frontmatter(&content) {
        Some(pair) => pair,
        None => return Ok(None),
    };
    // Пропускаем строки до заголовка (включительно), возвращаем остаток.
    let user_text = body.lines()
        .skip_while(|l| !l.starts_with('#'))
        .skip(1)
        .collect::<Vec<_>>()
        .join("\n")
        .trim_matches('\n')
        .to_string();
    if user_text.is_empty() { Ok(None) } else { Ok(Some(user_text)) }
}

/// Переносит задачу из одного дня в другой.
/// В исходном дне: status=transferred, transferred_to=to_date.
/// В целевом дне: добавляется копия с status=open, transferred_from=from_date.
/// Если файл целевого дня не существует — создаётся минимальный файл с frontmatter-заглушкой.
pub fn transfer_task(
    vault_path: &Path,
    task_id: &str,
    from_date: &str,
    to_date: &str,
) -> Result<(), VaultError> {
    // Читаем исходный день
    let mut from_day = read_day(vault_path, from_date)?
        .ok_or_else(|| VaultError::InvalidFormat(format!("файл дня {} не существует", from_date)))?;

    // Находим задачу и помечаем как transferred
    let task_idx = from_day.tasks.iter().position(|t| t.id == task_id)
        .ok_or_else(|| VaultError::InvalidFormat(format!("задача '{}' не найдена в дне {}", task_id, from_date)))?;
    let mut task_copy = from_day.tasks[task_idx].clone();
    from_day.tasks[task_idx].status = TaskStatus::Transferred;
    from_day.tasks[task_idx].transferred_to = Some(to_date.to_string());
    save_day(vault_path, &from_day)?;

    // Читаем или создаём целевой день
    let mut to_day = read_day(vault_path, to_date)?.unwrap_or_else(|| {
        Day {
            date: to_date.to_string(),
            day_of_week: String::new(),
            wake_time: None,
            self_score: None,
            self_score_notes: String::new(),
            morning_habits: BTreeMap::new(),
            processed_by_claude: false,
            steps: None,
            sleep_hours: None,
            tasks: Vec::new(),
            training_programs_done: Vec::new(),
            books_reading: Vec::new(),
            scale_scores: BTreeMap::new(),
            voice_link: None,
        }
    });

    // Генерируем новый ID для перенесённой задачи
    let new_id = format!("task-{}-{:03}", to_date, to_day.tasks.len() + 1);
    task_copy.id = new_id;
    task_copy.status = TaskStatus::Open;
    task_copy.transferred_from = Some(from_date.to_string());
    task_copy.transferred_to = None;
    task_copy.transfers.push(from_date.to_string());
    to_day.tasks.push(task_copy);
    save_day(vault_path, &to_day)?;

    Ok(())
}

/// Сохраняет пользовательский текст в тело файла дня, не трогая frontmatter и заголовок.
/// Файл должен уже существовать (создаётся через save_day перед вызовом).
pub fn save_day_body(vault_path: &Path, date: &str, body_text: &str) -> Result<(), VaultError> {
    let path = day_file_path(vault_path, date);
    if !path.exists() {
        return Err(VaultError::InvalidFormat(
            format!("файл дня {} не существует; сначала вызовите save_day", date)
        ));
    }
    let existing = fs::read_to_string(&path)?;
    let (yaml, old_body) = split_frontmatter(&existing)
        .ok_or_else(|| VaultError::InvalidFormat(format!("нет frontmatter в {}", date)))?;

    let heading = old_body.lines()
        .find(|l| l.starts_with('#'))
        .unwrap_or("")
        .to_string();

    let new_body = if body_text.trim().is_empty() {
        format!("\n{}\n", heading)
    } else {
        format!("\n{}\n\n{}\n", heading, body_text.trim_end())
    };

    // yaml из split_frontmatter не имеет trailing newline, но serde_yaml-выход имел.
    // Пересборка: ---\n{yaml}\n---{new_body}
    let content = format!("---\n{}\n---{}", yaml, new_body);
    fs::write(&path, content)?;
    Ok(())
}
