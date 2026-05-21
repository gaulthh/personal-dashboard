use chrono::Local;
use serde::{Deserialize, Serialize};
use std::path::Path;

// ─── Типы ────────────────────────────────────────────────────────────────────

/// Одно сообщение в диалоге с Oracle.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ChatMessage {
    pub role: String, // "user" | "assistant"
    pub content: String,
}

// ─── Системный промпт ─────────────────────────────────────────────────────────

const ORACLE_SYSTEM: &str = r#"Ты — Oracle, персональный помощник для дашборда личного развития.
Ниже предоставлены реальные данные пользователя: дневниковые записи, цели, заметки, книги, люди, программы тренировок.
Отвечай на русском языке. Используй только данные из контекста — не придумывай ничего.
Если нужной информации нет — честно скажи об этом. Отвечай конкретно и по существу."#;

// ─── Контекст из vault ───────────────────────────────────────────────────────

pub fn build_oracle_context(vault_path: &Path, lookback_days: u32) -> String {
    let today = Local::now().date_naive();
    let from = today - chrono::Duration::days(lookback_days as i64 - 1);
    let from_str = from.format("%Y-%m-%d").to_string();
    let to_str   = today.format("%Y-%m-%d").to_string();

    let mut ctx = format!("Сегодня: {}\n", today.format("%Y-%m-%d"));

    // ── Дни ──────────────────────────────────────────────────────────────────
    let days = crate::day::read_days_range(vault_path, &from_str, &to_str).unwrap_or_default();
    let mut sorted = days;
    sorted.sort_by(|a, b| b.date.cmp(&a.date));

    ctx.push_str("\n[ДНЕВНИКОВЫЕ ЗАПИСИ]\n");
    let mut written = 0;
    for day in &sorted {
        if written >= 7 { break; }
        let body = crate::day::read_day_body(vault_path, &day.date)
            .unwrap_or(None)
            .unwrap_or_default();
        if body.trim().is_empty() { continue; }
        let snippet: String = body.chars().take(400).collect();
        ctx.push_str(&format!("{}: {}\n", day.date, snippet.replace('\n', " ")));
        written += 1;
    }

    // ── Цели ─────────────────────────────────────────────────────────────────
    let goals = crate::goals::list_goals(vault_path, false).unwrap_or_default();
    if !goals.is_empty() {
        ctx.push_str("\n[ЦЕЛИ]\n");
        for goal in goals.iter().take(10) {
            let status = match goal.status {
                crate::goals::GoalStatus::Active    => "активная",
                crate::goals::GoalStatus::Achieved  => "достигнута",
                crate::goals::GoalStatus::Failed    => "провалена",
                crate::goals::GoalStatus::Cancelled => "отменена",
                crate::goals::GoalStatus::Reopened  => "возобновлена",
            };
            ctx.push_str(&format!("- {} ({})\n", goal.name, status));
        }
    }

    // ── Заметки ───────────────────────────────────────────────────────────────
    let notes = crate::notes::list_notes(vault_path).unwrap_or_default();
    if !notes.is_empty() {
        ctx.push_str("\n[ЗАМЕТКИ]\n");
        for note in notes.iter().take(15) {
            let title = if note.title.is_empty() { &note.id } else { &note.title };
            let snippet: String = note.body.chars().take(150).collect();
            if snippet.trim().is_empty() {
                ctx.push_str(&format!("- «{}»\n", title));
            } else {
                ctx.push_str(&format!("- «{}»: {}\n", title, snippet.replace('\n', " ")));
            }
        }
    }

    // ── Читаемые книги ────────────────────────────────────────────────────────
    let books = crate::objects::list_books(vault_path).unwrap_or_default();
    let reading: Vec<_> = books.iter().filter(|b| b.status == "reading").collect();
    if !reading.is_empty() {
        ctx.push_str("\n[ЧИТАЮ СЕЙЧАС]\n");
        for book in &reading {
            let progress = match (book.progress_pages, book.total_pages) {
                (Some(p), Some(t)) => format!(" (стр. {}/{})", p, t),
                (Some(p), None)    => format!(" (стр. {})", p),
                _                  => String::new(),
            };
            ctx.push_str(&format!("- «{}» — {}{}\n", book.title, book.author, progress));
        }
    }

    // ── Люди ─────────────────────────────────────────────────────────────────
    let people = crate::objects::list_people(vault_path).unwrap_or_default();
    if !people.is_empty() {
        ctx.push_str("\n[ЛЮДИ]\n");
        for person in people.iter().take(10) {
            ctx.push_str(&format!("- {}\n", person.name));
        }
    }

    // ── Программы тренировок ──────────────────────────────────────────────────
    let programs = crate::objects::list_training_programs(vault_path).unwrap_or_default();
    if !programs.is_empty() {
        ctx.push_str("\n[ПРОГРАММЫ ТРЕНИРОВОК]\n");
        for prog in &programs {
            ctx.push_str(&format!("- {}\n", prog.name));
        }
    }

    ctx
}

// ─── Запрос к Ollama ─────────────────────────────────────────────────────────

pub async fn query_oracle(
    vault_path: &Path,
    question: &str,
    history: &[ChatMessage],
    model: &str,
    lookback_days: u32,
) -> Result<String, String> {
    if model.is_empty() {
        return Err("Не настроена модель Ollama. Укажите модель в Настройках → Pattern Detective.".to_string());
    }

    let context = build_oracle_context(vault_path, lookback_days);
    let system_content = format!("{}\n\n[ДАННЫЕ ХРАНИЛИЩА]\n{}", ORACLE_SYSTEM, context);

    let mut messages: Vec<serde_json::Value> = vec![
        serde_json::json!({ "role": "system", "content": system_content }),
    ];

    // Включаем последние 6 сообщений истории (3 обмена)
    for msg in history.iter().rev().take(6).collect::<Vec<_>>().into_iter().rev() {
        messages.push(serde_json::json!({
            "role": msg.role,
            "content": msg.content
        }));
    }

    messages.push(serde_json::json!({
        "role": "user",
        "content": question
    }));

    let body = serde_json::json!({
        "model": model,
        "messages": messages,
        "stream": false
    });

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;

    let response = client
        .post("http://localhost:11434/api/chat")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Ollama недоступен: {}", e))?;

    let resp: serde_json::Value = response
        .json()
        .await
        .map_err(|e| format!("Ошибка разбора ответа Ollama: {}", e))?;

    let text = resp["message"]["content"]
        .as_str()
        .ok_or_else(|| "Пустой ответ от Ollama".to_string())?;

    Ok(text.trim().to_string())
}

// ─── Тесты ───────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn build_context_empty_vault_has_today() {
        let dir = TempDir::new().unwrap();
        crate::vault::init_vault(dir.path()).unwrap();
        let ctx = build_oracle_context(dir.path(), 14);
        assert!(ctx.starts_with("Сегодня:"), "контекст должен начинаться с даты");
    }

    #[test]
    fn build_context_includes_book_title() {
        let dir = TempDir::new().unwrap();
        crate::vault::init_vault(dir.path()).unwrap();

        let book = crate::objects::Book {
            id: String::new(),
            title: "Атомные привычки".to_string(),
            author: "Джеймс Клир".to_string(),
            status: "reading".to_string(),
            progress_pages: Some(80),
            total_pages: Some(300),
            started_at: None,
            finished_at: None,
            created_at: "2025-01-01T00:00:00".to_string(),
            updated_at: "2025-01-01T00:00:00".to_string(),
            notes: String::new(),
        };
        crate::objects::save_book(dir.path(), book).unwrap();

        let ctx = build_oracle_context(dir.path(), 14);
        assert!(ctx.contains("Атомные привычки"), "контекст должен содержать название книги");
    }
}
