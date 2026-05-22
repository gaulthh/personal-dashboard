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

/// Режим работы Oracle: какой контекст подбирать под вопрос.
///
/// - `Recent` — только за последние `lookback_days` дней (старое поведение).
/// - `Semantic` — top-K самых релевантных заметок по cosine similarity, без оглядки на время.
/// - `Hybrid` — top-K релевантных + последние 7 дней (для свежести).
#[derive(Debug, Serialize, Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
pub enum OracleMode {
    Recent,
    Semantic,
    Hybrid,
}

impl Default for OracleMode {
    fn default() -> Self { OracleMode::Recent }
}

/// Источник, использованный для формирования ответа Oracle. Возвращается на фронт
/// для прозрачности: пользователь видит, на чём основан ответ.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct OracleSource {
    pub kind: String,    // "note" | "book" | "person" | "program" | "retro" | "day"
    pub id: String,
    pub title: String,
    pub snippet: String, // ~200 символов превью
    pub score: f32,      // similarity score (0..1) или 1.0 для recent-режима
}

/// Ответ Oracle с указанием источников.
#[derive(Debug, Serialize, Deserialize)]
pub struct OracleResponse {
    pub answer: String,
    pub sources: Vec<OracleSource>,
}

// ─── Системный промпт ─────────────────────────────────────────────────────────

const ORACLE_SYSTEM: &str = r#"Ты — Oracle, персональный помощник для дашборда личного развития.
Ниже предоставлены реальные данные пользователя: дневниковые записи, цели, заметки, книги, люди, программы тренировок.
Отвечай на русском языке. Используй только данные из контекста — не придумывай ничего.
Если нужной информации нет — честно скажи об этом. Отвечай конкретно и по существу."#;

// ─── Контекст из vault ───────────────────────────────────────────────────────

/// Сколько top-K заметок брать в семантическом/гибридном режиме.
const SEMANTIC_TOP_K: usize = 20;

/// Сколько дней брать в гибридном режиме как «свежее окно».
const HYBRID_RECENT_DAYS: i64 = 7;

/// Строит контекст для Oracle. Возвращает `(текст_контекста, список_источников)`.
///
/// В режиме `Recent` источники — это заметки/книги/люди, попавшие в выборку, со score=1.0.
/// В режимах `Semantic`/`Hybrid` источники включают cosine score из embedding-поиска.
pub async fn build_oracle_context(
    vault_path: &Path,
    question: &str,
    mode: OracleMode,
    lookback_days: u32,
) -> (String, Vec<OracleSource>) {
    let today = Local::now().date_naive();
    let mut ctx = format!("Сегодня: {}\n", today.format("%Y-%m-%d"));
    let mut sources: Vec<OracleSource> = Vec::new();

    // ── Дни (recent + hybrid: оба тянут окно lookback или последние 7 дней) ────
    let days_lookback = match mode {
        OracleMode::Recent => lookback_days as i64,
        OracleMode::Hybrid => HYBRID_RECENT_DAYS,
        OracleMode::Semantic => 0,
    };
    if days_lookback > 0 {
        let from = today - chrono::Duration::days(days_lookback - 1);
        let from_str = from.format("%Y-%m-%d").to_string();
        let to_str   = today.format("%Y-%m-%d").to_string();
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
            sources.push(OracleSource {
                kind: "day".to_string(),
                id: day.date.clone(),
                title: day.date.clone(),
                snippet: snippet.chars().take(200).collect(),
                score: 1.0,
            });
            written += 1;
        }
    }

    // ── Цели — всегда (для свежего контекста, что вообще преследуем) ─────────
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

    // ── Заметки: режим-зависимо ──────────────────────────────────────────────
    match mode {
        OracleMode::Recent => {
            // старое поведение — первые 15 заметок без сортировки по релевантности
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
                    sources.push(OracleSource {
                        kind: "note".to_string(),
                        id: note.id.clone(),
                        title: title.to_string(),
                        snippet: snippet.chars().take(200).collect(),
                        score: 1.0,
                    });
                }
            }
        }
        OracleMode::Semantic | OracleMode::Hybrid => {
            // Семантический поиск top-K по embedding'ам.
            // Не падаем, если Ollama недоступен — просто пропускаем секцию.
            match crate::notes::find_similar_notes(vault_path, question, "", SEMANTIC_TOP_K as u32).await {
                Ok(candidates) if !candidates.is_empty() => {
                    ctx.push_str("\n[РЕЛЕВАНТНЫЕ ЗАМЕТКИ (по смыслу вопроса)]\n");
                    for cand in &candidates {
                        let title = if cand.note.title.is_empty() { &cand.note.id } else { &cand.note.title };
                        // в Semantic/Hybrid режимах берём больше тела заметки — это и есть основной контекст
                        let snippet: String = cand.note.body.chars().take(400).collect();
                        ctx.push_str(&format!("- «{}» [{:.2}]: {}\n", title, cand.score, snippet.replace('\n', " ")));
                        sources.push(OracleSource {
                            kind: "note".to_string(),
                            id: cand.note.id.clone(),
                            title: title.to_string(),
                            snippet: snippet.chars().take(200).collect(),
                            score: cand.score,
                        });
                    }
                }
                Ok(_) => {
                    ctx.push_str("\n[РЕЛЕВАНТНЫЕ ЗАМЕТКИ]\nНичего не найдено по смыслу вопроса.\n");
                }
                Err(e) => {
                    ctx.push_str(&format!(
                        "\n[ПРИМЕЧАНИЕ] Семантический поиск недоступен (вероятно, Ollama не запущен): {}\n",
                        e
                    ));
                }
            }
        }
    }

    // ── Читаемые книги — всегда ──────────────────────────────────────────────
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

    // ── Люди — всегда ────────────────────────────────────────────────────────
    let people = crate::objects::list_people(vault_path).unwrap_or_default();
    if !people.is_empty() {
        ctx.push_str("\n[ЛЮДИ]\n");
        for person in people.iter().take(10) {
            ctx.push_str(&format!("- {}\n", person.name));
        }
    }

    // ── Программы тренировок — всегда ────────────────────────────────────────
    let programs = crate::objects::list_training_programs(vault_path).unwrap_or_default();
    if !programs.is_empty() {
        ctx.push_str("\n[ПРОГРАММЫ ТРЕНИРОВОК]\n");
        for prog in &programs {
            ctx.push_str(&format!("- {}\n", prog.name));
        }
    }

    (ctx, sources)
}

// ─── Запрос к Ollama ─────────────────────────────────────────────────────────

pub async fn query_oracle(
    vault_path: &Path,
    question: &str,
    history: &[ChatMessage],
    model: &str,
    lookback_days: u32,
    mode: OracleMode,
) -> Result<OracleResponse, String> {
    if model.is_empty() {
        return Err("Не настроена модель Ollama. Укажите модель в Настройках → Pattern Detective.".to_string());
    }

    let (context, sources) = build_oracle_context(vault_path, question, mode, lookback_days).await;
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

    Ok(OracleResponse {
        answer: text.trim().to_string(),
        sources,
    })
}

// ─── Тесты ───────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[tokio::test]
    async fn build_context_empty_vault_has_today() {
        let dir = TempDir::new().unwrap();
        crate::vault::init_vault(dir.path()).unwrap();
        let (ctx, _) = build_oracle_context(dir.path(), "", OracleMode::Recent, 14).await;
        assert!(ctx.starts_with("Сегодня:"), "контекст должен начинаться с даты");
    }

    #[tokio::test]
    async fn build_context_includes_book_title() {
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

        let (ctx, _) = build_oracle_context(dir.path(), "", OracleMode::Recent, 14).await;
        assert!(ctx.contains("Атомные привычки"), "контекст должен содержать название книги");
    }
}
