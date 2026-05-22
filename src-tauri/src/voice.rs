use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::Path;
use chrono::Local;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ParseSuggestion {
    pub r#type: String, // "frontmatter_update" | "note_candidate" | "inbox_candidate"
    pub label: String,
    pub value: String,
    pub accepted: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DayParseResult {
    pub frontmatter_updates: Vec<ParseSuggestion>,
    pub note_candidates: Vec<ParseSuggestion>,
    pub inbox_candidates: Vec<ParseSuggestion>,
}

impl Default for DayParseResult {
    fn default() -> Self {
        DayParseResult {
            frontmatter_updates: vec![],
            note_candidates: vec![],
            inbox_candidates: vec![],
        }
    }
}

/// Сохраняет WAV-байты во временный файл, вызывает whisper-cli, возвращает текст.
pub fn transcribe_audio_impl(
    audio_bytes: &[u8],
    whisper_bin_path: &str,
    whisper_model_path: &str,
) -> Result<String, String> {
    if whisper_bin_path.is_empty() || whisper_model_path.is_empty() {
        return Err("Whisper не настроен. Укажите пути в Настройках → Голосовой ввод.".into());
    }

    // Записываем WAV во временный файл.
    // into_temp_path() закрывает дескриптор файла (flush + close) — это важно на Windows:
    // whisper-cli открывает файл в другом процессе и должен видеть полные данные.
    let wav_path = {
        let mut tmp = tempfile::Builder::new()
            .suffix(".wav")
            .tempfile()
            .map_err(|e| format!("Не удалось создать временный файл: {e}"))?;
        tmp.write_all(audio_bytes)
            .map_err(|e| format!("Не удалось записать аудио: {e}"))?;
        tmp.flush()
            .map_err(|e| format!("Не удалось сохранить аудио: {e}"))?;
        tmp.into_temp_path() // закрывает handle, файл остаётся до конца блока
    };

    // Запускаем whisper-cli (без открывающегося консольного окна на Windows)
    let output = crate::util::build_command(whisper_bin_path)
        .args([
            "-m",
            whisper_model_path,
            "-f",
            wav_path.to_str().unwrap_or(""),
            "-l",
            "ru",
            "-nt", // no timestamps
        ])
        .output()
        .map_err(|e| format!("Не удалось запустить Whisper: {e}"))?;

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();

    // Разные версии whisper-cli пишут транскрипцию в stdout или в stderr.
    // Берём первый непустой из двух, очищаем от ANSI и служебных строк.
    let raw = if !stdout.trim().is_empty() {
        stdout
    } else {
        stderr.clone()
    };

    let text = strip_ansi(&raw);

    // Отфильтровываем строки whisper, которые не являются транскрипцией:
    // "[00:00:00.000 --> 00:00:02.000]", "whisper_*", "main:", "system_info:" и т.д.
    let transcript: String = text
        .lines()
        .filter(|line| {
            let t = line.trim();
            if t.is_empty() { return false; }
            if t.starts_with('[') && t.contains("-->") { return false; } // временные метки
            if t.starts_with("whisper_") || t.starts_with("main:") || t.starts_with("system_info:") { return false; }
            if t.starts_with("ggml_") || t.starts_with("WARNING") || t.starts_with("log_") { return false; }
            true
        })
        .collect::<Vec<_>>()
        .join("\n");

    if transcript.trim().is_empty() {
        // Возвращаем stderr в сообщении об ошибке для диагностики
        let diag = if stderr.trim().is_empty() { "(нет вывода)" } else { stderr.trim() };
        return Err(format!("Whisper не вернул текст. Вывод:\n{}", &diag[..diag.len().min(400)]));
    }

    Ok(transcript.trim().to_string())
}

/// Убирает ANSI escape-последовательности из текста.
fn strip_ansi(s: &str) -> String {
    let mut result = String::with_capacity(s.len());
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\x1b' {
            if chars.peek() == Some(&'[') {
                chars.next();
                // Пропускаем всё до буквы
                for ch in chars.by_ref() {
                    if ch.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
        } else {
            result.push(c);
        }
    }
    result
}

const DEFAULT_DAILY_LOG_PROMPT: &str = r#"Ты — Daily Log-парсер. Анализируй текст итога дня и возвращай ТОЛЬКО JSON без пояснений.

JSON-структура ответа:
{
  "frontmatter_updates": [
    { "type": "frontmatter_update", "label": "Шаги: 8000", "value": "steps: 8000", "accepted": false }
  ],
  "note_candidates": [
    { "type": "note_candidate", "label": "Инсайт о ...", "value": "Полный текст инсайта", "accepted": false }
  ],
  "inbox_candidates": [
    { "type": "inbox_candidate", "label": "Задача: ...", "value": "Текст задачи", "accepted": false }
  ]
}

Правила:
- frontmatter_updates: только числовые или бинарные факты (шаги, сон в часах, вес).
  Поля только из текущего frontmatter дня. Не придумывай новые поля.
- note_candidates: мысли, инсайты, выводы — достойные отдельной заметки.
- inbox_candidates: задачи, идеи, упоминания людей/дел — требующие обработки.
- Если нечего предложить в категории — оставь пустой массив.
- Не повторяй текст из frontmatter_updates в других категориях."#;

/// Возвращает содержимое промпта из vault/system/claude-prompts/daily-log-parser.md.
/// Если файл не существует — создаёт его с дефолтным содержимым.
fn load_or_init_prompt(vault_path: &Path) -> Result<String, String> {
    let prompts_dir = vault_path.join("system").join("claude-prompts");
    std::fs::create_dir_all(&prompts_dir)
        .map_err(|e| format!("Не удалось создать папку промптов: {e}"))?;

    let prompt_file = prompts_dir.join("daily-log-parser.md");
    if prompt_file.exists() {
        std::fs::read_to_string(&prompt_file)
            .map_err(|e| format!("Не удалось прочитать промпт: {e}"))
    } else {
        std::fs::write(&prompt_file, DEFAULT_DAILY_LOG_PROMPT)
            .map_err(|e| format!("Не удалось записать промпт: {e}"))?;
        Ok(DEFAULT_DAILY_LOG_PROMPT.to_string())
    }
}

/// Отправляет текст итога дня в Ollama и возвращает структурированный DayParseResult.
pub async fn parse_daily_log_impl(
    vault_path: &Path,
    day_text: &str,
    frontmatter_json: &str,
    model: &str,
) -> Result<DayParseResult, String> {
    if day_text.trim().is_empty() {
        return Err("Текст итога дня пустой.".into());
    }

    let model = if model.is_empty() { "llama3.2:3b" } else { model };
    let system_prompt = load_or_init_prompt(vault_path)?;

    let prompt_text = format!(
        "Frontmatter дня (структурированные поля):\n{frontmatter_json}\n\nТекст итога дня:\n{day_text}"
    );

    let body = serde_json::json!({
        "model": model,
        "system": system_prompt,
        "prompt": prompt_text,
        "format": "json",
        "stream": false
    });

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .post("http://localhost:11434/api/generate")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Ollama недоступна: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("Ollama вернула статус {}", resp.status()));
    }

    let json: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let response_text = json["response"].as_str().unwrap_or("{}");

    serde_json::from_str::<DayParseResult>(response_text).map_err(|e| {
        format!("Не удалось разобрать ответ Ollama как JSON: {e}\nОтвет: {response_text}")
    })
}

/// Применяет принятые предложения парсера: обновляет frontmatter дня, создаёт заметки, добавляет во Входящие.
pub fn apply_parse_results_impl(
    vault_path: &Path,
    date: &str,
    accepted: &[ParseSuggestion],
) -> Result<(), String> {
    let vault_path_buf = vault_path.to_path_buf();
    let mut day_modified = false;

    // Читаем день один раз
    let mut day_opt = crate::day::read_day(&vault_path_buf, date)
        .map_err(|e| e.to_string())?;

    for suggestion in accepted {
        match suggestion.r#type.as_str() {
            "frontmatter_update" => {
                if let Some(ref mut day) = day_opt {
                    if apply_frontmatter_update(day, &suggestion.value) {
                        day_modified = true;
                    }
                }
            }
            "note_candidate" => {
                let now = Local::now().format("%Y-%m-%dT%H:%M:%S").to_string();
                let note = crate::notes::FullNote {
                    id: format!("note-{}", Local::now().timestamp_millis()),
                    title: suggestion.label.clone(),
                    created_at: now.clone(),
                    updated_at: now,
                    source: "from_daily_log".to_string(),
                    tags: vec![],
                    body: suggestion.value.clone(),
                    folder: String::new(),
                    note_type: None,
                    goal_id: None,
                };
                crate::notes::save_full_note(&vault_path_buf, &note)
                    .map_err(|e| e.to_string())?;
            }
            "inbox_candidate" => {
                let now = Local::now().format("%Y-%m-%dT%H:%M:%S").to_string();
                let item = crate::inbox::InboxItem {
                    id: format!("inbox-{}", Local::now().timestamp_millis()),
                    text: suggestion.value.clone(),
                    created_at: now,
                    processed: false,
                };
                crate::inbox::save_inbox_item(&vault_path_buf, &item)
                    .map_err(|e| e.to_string())?;
            }
            _ => {}
        }
    }

    if day_modified {
        if let Some(ref day) = day_opt {
            crate::day::save_day(&vault_path_buf, day).map_err(|e| e.to_string())?;
        }
    }

    Ok(())
}

/// Разбирает строку "field: value" и обновляет соответствующее поле Day.
/// Возвращает true если поле было обновлено.
fn apply_frontmatter_update(day: &mut crate::day::Day, value: &str) -> bool {
    let parts: Vec<&str> = value.splitn(2, ':').collect();
    if parts.len() != 2 {
        return false;
    }
    let field = parts[0].trim();
    let val = parts[1].trim();
    match field {
        "steps" => {
            if let Ok(n) = val.parse::<u32>() {
                day.steps = Some(n);
                return true;
            }
        }
        "sleep_hours" => {
            if let Ok(n) = val.parse::<f32>() {
                day.sleep_hours = Some(n);
                return true;
            }
        }
        "self_score" => {
            if let Ok(n) = val.parse::<u8>() {
                day.self_score = Some(n);
                return true;
            }
        }
        "wake_time" => {
            day.wake_time = Some(val.to_string());
            return true;
        }
        _ => {}
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transcribe_fails_without_config() {
        let result = transcribe_audio_impl(b"dummy", "", "");
        assert!(result.is_err());
        assert!(result.unwrap_err().contains("Whisper не настроен"));
    }

    #[test]
    fn transcribe_fails_missing_bin() {
        let result = transcribe_audio_impl(b"dummy", "/nonexistent/whisper", "/some/model.bin");
        assert!(result.is_err());
    }

    #[test]
    fn strip_ansi_removes_escape_codes() {
        let input = "\x1b[32mПривет\x1b[0m мир";
        assert_eq!(strip_ansi(input), "Привет мир");
    }

    #[test]
    fn day_parse_result_default_is_empty() {
        let r = DayParseResult::default();
        assert!(r.frontmatter_updates.is_empty());
        assert!(r.note_candidates.is_empty());
        assert!(r.inbox_candidates.is_empty());
    }

    #[test]
    fn parse_day_result_deserializes() {
        let json = r#"{
            "frontmatter_updates": [{"type":"frontmatter_update","label":"Шаги: 9000","value":"steps: 9000","accepted":false}],
            "note_candidates": [],
            "inbox_candidates": [{"type":"inbox_candidate","label":"Позвонить другу","value":"Позвонить другу","accepted":false}]
        }"#;
        let r: DayParseResult = serde_json::from_str(json).unwrap();
        assert_eq!(r.frontmatter_updates.len(), 1);
        assert_eq!(r.inbox_candidates.len(), 1);
        assert_eq!(r.frontmatter_updates[0].label, "Шаги: 9000");
    }

    #[test]
    fn load_or_init_prompt_creates_file() {
        let tmp = tempfile::tempdir().unwrap();
        let prompt = load_or_init_prompt(tmp.path()).unwrap();
        assert!(prompt.contains("Daily Log-парсер"));
        assert!(tmp.path().join("system/claude-prompts/daily-log-parser.md").exists());
    }

    #[test]
    fn load_or_init_prompt_reads_existing() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("system/claude-prompts");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("daily-log-parser.md"), "мой промпт").unwrap();
        let prompt = load_or_init_prompt(tmp.path()).unwrap();
        assert_eq!(prompt, "мой промпт");
    }

    #[test]
    fn apply_frontmatter_update_steps() {
        let mut day = crate::day::Day {
            date: "2026-05-18".to_string(),
            day_of_week: "воскресенье".to_string(),
            wake_time: None,
            self_score: None,
            self_score_notes: String::new(),
            morning_habits: Default::default(),
            processed_by_claude: false,
            steps: None,
            sleep_hours: None,
            tasks: vec![],
            training_programs_done: vec![],
            books_reading: vec![],
            scale_scores: Default::default(),
            voice_link: None,
        };
        assert!(apply_frontmatter_update(&mut day, "steps: 9500"));
        assert_eq!(day.steps, Some(9500));
    }

    #[test]
    fn apply_frontmatter_update_unknown_field() {
        let mut day = crate::day::Day {
            date: "2026-05-18".to_string(),
            day_of_week: "воскресенье".to_string(),
            wake_time: None,
            self_score: None,
            self_score_notes: String::new(),
            morning_habits: Default::default(),
            processed_by_claude: false,
            steps: None,
            sleep_hours: None,
            tasks: vec![],
            training_programs_done: vec![],
            books_reading: vec![],
            scale_scores: Default::default(),
            voice_link: None,
        };
        assert!(!apply_frontmatter_update(&mut day, "unknown_field: 42"));
    }

    #[test]
    fn apply_parse_results_creates_note() {
        let tmp = tempfile::tempdir().unwrap();
        let vault = tmp.path();
        std::fs::create_dir_all(vault.join("notes")).unwrap();
        std::fs::create_dir_all(vault.join(".embeddings")).unwrap();

        let suggestions = vec![ParseSuggestion {
            r#type: "note_candidate".to_string(),
            label: "Тестовая заметка".to_string(),
            value: "Текст заметки".to_string(),
            accepted: true,
        }];
        apply_parse_results_impl(vault, "2026-05-18", &suggestions).unwrap();

        let entries: Vec<_> = std::fs::read_dir(vault.join("notes")).unwrap().collect();
        assert_eq!(entries.len(), 1);
    }
}
