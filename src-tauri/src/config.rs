use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use thiserror::Error;

/// Структура конфигурационного файла приложения.
/// Хранится в %APPDATA%\PersonalDashboard\config.yaml
#[derive(Debug, Serialize, Deserialize)]
pub struct AppConfig {
    pub vault_path: String,
    pub schema_version: String,
    #[serde(default)]
    pub whisper_bin_path: String,
    #[serde(default)]
    pub whisper_model_path: String,
    #[serde(default = "default_parser_model")]
    pub daily_log_parser_model: String,
    #[serde(default = "default_detective_model")]
    pub detective_model: String,
    #[serde(default = "default_lookback_days")]
    pub detective_lookback_days: u32,
    #[serde(default)]
    pub detective_auto_run: bool,
    #[serde(default = "default_weekly_review")]
    pub weekly_review_enabled: bool,
    /// Путь к папке voice-archive. Если пустой — вычисляется как сиблинг vault.
    #[serde(default)]
    pub voice_archive_path: String,
    /// Путь к ffmpeg.exe. Если пустой — ищется в PATH.
    #[serde(default)]
    pub ffmpeg_path: String,
}

fn default_weekly_review() -> bool { true }

fn default_parser_model() -> String {
    "llama3.2:3b".to_string()
}

fn default_detective_model() -> String {
    "llama3.2:3b".to_string()
}

fn default_lookback_days() -> u32 {
    14
}

/// Ошибки, которые могут возникнуть при работе с конфигом.
#[derive(Debug, Error)]
pub enum ConfigError {
    #[error("не удалось определить папку APPDATA")]
    NoAppDataDir,

    #[error("ошибка ввода-вывода: {0}")]
    Io(#[from] std::io::Error),

    #[error("ошибка парсинга YAML: {0}")]
    Yaml(#[from] serde_yaml::Error),
}

/// Возвращает путь к папке с конфигом приложения.
/// Под Windows это %APPDATA%\PersonalDashboard
fn config_dir() -> Result<PathBuf, ConfigError> {
    let mut dir = dirs::config_dir().ok_or(ConfigError::NoAppDataDir)?;
    dir.push("PersonalDashboard");
    Ok(dir)
}

/// Возвращает полный путь к файлу конфига.
fn config_file_path() -> Result<PathBuf, ConfigError> {
    let mut path = config_dir()?;
    path.push("config.yaml");
    Ok(path)
}

/// Читает конфиг из файла. Возвращает None, если файла нет (первый запуск).
pub fn load_config() -> Result<Option<AppConfig>, ConfigError> {
    let path = config_file_path()?;
    if !path.exists() {
        return Ok(None);
    }
    let content = fs::read_to_string(&path)?;
    let config: AppConfig = serde_yaml::from_str(&content)?;
    Ok(Some(config))
}

/// Сохраняет конфиг в файл. Создаёт папку конфига, если её нет.
pub fn save_config(config: &AppConfig) -> Result<(), ConfigError> {
    let dir = config_dir()?;
    fs::create_dir_all(&dir)?;
    let path = config_file_path()?;
    let yaml = serde_yaml::to_string(config)?;
    fs::write(path, yaml)?;
    Ok(())
}