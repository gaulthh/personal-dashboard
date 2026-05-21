use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use thiserror::Error;

/// Тип поля привычки (соответствует ТЗ 1.6 / Срез 1)
#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "snake_case")]
pub enum HabitType {
    Boolean,
    DurationMinSec,
    SetsReps,
}

/// Слот отображения привычки: утро, вечер, оба или по требованию.
#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum HabitSlot {
    Morning,
    Evening,
    Both,
    OnDemand,
}

impl Default for HabitSlot {
    fn default() -> Self {
        HabitSlot::Morning
    }
}

/// Описание одной привычки.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Habit {
    pub id: String,
    pub name: String,
    pub icon: String,
    #[serde(rename = "type")]
    pub habit_type: HabitType,
    #[serde(default)]
    pub slot: HabitSlot,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

fn default_true() -> bool { true }

/// Конфиг привычек (то, что лежит в vault/system/habit-config.yaml).
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct HabitConfig {
    pub morning_habits: Vec<Habit>,
}

/// Ошибки работы с vault.
#[derive(Debug, Error)]
pub enum VaultError {
    #[error("ошибка ввода-вывода: {0}")]
    Io(#[from] std::io::Error),

    #[error("ошибка парсинга YAML: {0}")]
    Yaml(#[from] serde_yaml::Error),

    #[error("vault path is empty")]
    EmptyPath,

    #[error("неверный формат файла: {0}")]
    InvalidFormat(String),
}

fn make_habit(id: &str, name: &str, icon: &str, habit_type: HabitType, slot: HabitSlot) -> Habit {
    Habit { id: id.into(), name: name.into(), icon: icon.into(), habit_type, slot, enabled: true }
}

/// Дефолтный набор привычек для первого запуска (ТЗ §6, Срез 2).
fn default_habit_config() -> HabitConfig {
    use HabitType::*;
    use HabitSlot::*;
    HabitConfig {
        morning_habits: vec![
            make_habit("cold_shower",    "Холодный душ",  "❄️",  DurationMinSec, Morning),
            make_habit("stretching",     "Растяжка",      "🧘",  Boolean,        Morning),
            make_habit("pushups",        "Отжимания",     "💪",  SetsReps,       Morning),
            make_habit("plank",          "Планка",        "⏱️",  DurationMinSec, Morning),
            make_habit("breakfast",      "Завтрак",       "🍳",  Boolean,        Morning),
            make_habit("tongue_twisters","Скороговорки",  "🗣️",  Boolean,        Morning),
            make_habit("reading",        "Чтение",        "📖",  Boolean,        Evening),
            make_habit("learning",       "Обучение",      "🎓",  Boolean,        Evening),
            make_habit("walk",           "Прогулка",      "🚶",  Boolean,        Evening),
            make_habit("no_alcohol",     "Без алкоголя",  "🚱",  Boolean,        Evening),
        ],
    }
}

/// Создаёт структуру vault на диске и кладёт дефолтный habit-config.yaml.
/// Если папки уже существуют — не трогает их.
pub fn init_vault(vault_path: &Path) -> Result<(), VaultError> {
    if vault_path.as_os_str().is_empty() {
        return Err(VaultError::EmptyPath);
    }

    // Создаём корень vault и подпапки
    fs::create_dir_all(vault_path.join("days"))?;
    fs::create_dir_all(vault_path.join("system"))?;
    // Срез 3: Состояния и Цели
    fs::create_dir_all(vault_path.join("states"))?;
    fs::create_dir_all(vault_path.join("goals").join("active"))?;
    fs::create_dir_all(vault_path.join("goals").join("archive").join("achieved"))?;
    fs::create_dir_all(vault_path.join("goals").join("archive").join("failed"))?;
    fs::create_dir_all(vault_path.join("goals").join("archive").join("cancelled"))?;
    // Срез 4: Входящие и Заметки
    fs::create_dir_all(vault_path.join("inbox"))?;
    fs::create_dir_all(vault_path.join("notes"))?;
    // Срез 5: Embeddings
    fs::create_dir_all(vault_path.join(".embeddings"))?;

    // Кладём habit-config.yaml только если его ещё нет
    let habit_config_path = vault_path.join("system").join("habit-config.yaml");
    if !habit_config_path.exists() {
        let yaml = serde_yaml::to_string(&default_habit_config())?;
        fs::write(&habit_config_path, yaml)?;
    }

    Ok(())
}

/// Проверяет, что vault существует и содержит необходимые файлы.
pub fn is_vault_valid(vault_path: &Path) -> bool {
    vault_path.is_dir() && vault_path.join("system").join("habit-config.yaml").is_file()
}

/// Читает habit-config.yaml из указанного vault.
pub fn read_habit_config(vault_path: &Path) -> Result<HabitConfig, VaultError> {
    let path: PathBuf = vault_path.join("system").join("habit-config.yaml");
    let content = fs::read_to_string(&path)?;
    let config: HabitConfig = serde_yaml::from_str(&content)?;
    Ok(config)
}

/// Записывает обновлённый HabitConfig в vault/system/habit-config.yaml.
pub fn save_habit_config(vault_path: &Path, config: &HabitConfig) -> Result<(), VaultError> {
    let path: PathBuf = vault_path.join("system").join("habit-config.yaml");
    let yaml = serde_yaml::to_string(config)?;
    fs::write(&path, yaml)?;
    Ok(())
}

// ─── Видение (T3) ────────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Deserialize)]
struct VisionFrontmatter {
    #[serde(rename = "type", default)]
    pub doc_type: String,
    #[serde(default)]
    pub modified: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct VisionData {
    pub body: String,
    pub modified: Option<String>,
}

fn vision_path(vault_path: &Path) -> PathBuf {
    vault_path.join("system").join("vision.md")
}

fn split_frontmatter_vision(content: &str) -> Option<(String, String)> {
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
    if !in_body { return None; }
    Some((yaml_lines.join("\n"), body_lines.join("\n").trim_start_matches('\n').to_string()))
}

/// Читает Видение из vault/system/vision.md.
/// Возвращает None если файл ещё не создан (пользователь ещё не писал Vision).
pub fn read_vision(vault_path: &Path) -> Result<Option<VisionData>, VaultError> {
    let path = vision_path(vault_path);
    if !path.exists() {
        return Ok(None);
    }
    let content = fs::read_to_string(&path)?;
    match split_frontmatter_vision(&content) {
        Some((yaml, body)) => {
            let fm: VisionFrontmatter = serde_yaml::from_str(&yaml).unwrap_or_default();
            Ok(Some(VisionData {
                body,
                modified: if fm.modified.is_empty() { None } else { Some(fm.modified) },
            }))
        }
        None => {
            // Файл без frontmatter — весь контент считаем телом
            Ok(Some(VisionData { body: content, modified: None }))
        }
    }
}

/// Сохраняет тело Видения в vault/system/vision.md.
/// Обновляет поле modified текущей датой.
pub fn save_vision(vault_path: &Path, body: &str) -> Result<(), VaultError> {
    let system_dir = vault_path.join("system");
    fs::create_dir_all(&system_dir)?;

    let today = {
        use chrono::Local;
        Local::now().format("%Y-%m-%d").to_string()
    };

    let content = format!("---\ntype: vision\nmodified: {today}\n---\n\n{body}");
    fs::write(vision_path(vault_path), content)?;
    Ok(())
}

impl Default for VisionFrontmatter {
    fn default() -> Self {
        VisionFrontmatter { doc_type: "vision".into(), modified: String::new() }
    }
}