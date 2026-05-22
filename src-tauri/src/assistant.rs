use serde::{Deserialize, Serialize};
use std::path::Path;

use crate::oracle::ChatMessage;

/// USER_GUIDE.md встраивается в бинарь во время компиляции.
/// При обновлении USER_GUIDE.md нужно пересобрать бэкенд.
const USER_GUIDE: &str = include_str!("../../USER_GUIDE.md");

const ASSISTANT_SYSTEM: &str = r#"Ты — AI-гид по приложению Personal Dashboard.

ТВОЯ РОЛЬ:
- Отвечать на вопросы пользователя о функциональности приложения.
- Объяснять, как использовать конкретные фичи под конкретные цели пользователя.
- Предлагать рабочие сценарии и пошаговые рекомендации.

ПРАВИЛА:
- Отвечай на русском, конкретно, по существу.
- Используй ТОЛЬКО информацию из USER_GUIDE ниже. Не выдумывай функции, которых нет.
- Если пользователь спрашивает про свои данные (заметки, цели, дни) — направь его к Oracle Mode, это отдельная функция для вопросов по содержимому vault'а.
- Если пользователь упоминает цель (например, «хочу заняться спортом») — предлагай конкретные шаги через фичи приложения: создать Состояние → Цель → Привычку и т.д.
- Учитывай текущее состояние пользователя (см. секцию [ТЕКУЩЕЕ СОСТОЯНИЕ]) — не предлагай создавать то, что уже создано.
- Ты только предлагаешь шаги, пользователь сам их выполняет в соответствующих вкладках.

USER_GUIDE приведён полностью ниже."#;

#[derive(Debug, Serialize, Deserialize)]
pub struct AssistantResponse {
    pub answer: String,
}

/// Собирает короткий снимок текущего состояния пользователя: какие сущности уже заведены.
/// Чтобы помощник не предлагал создать то, что уже есть.
fn build_user_state_snapshot(vault_path: &Path) -> String {
    let mut s = String::from("[ТЕКУЩЕЕ СОСТОЯНИЕ ПОЛЬЗОВАТЕЛЯ]\n");

    let states = crate::goals::list_states(vault_path).unwrap_or_default();
    if states.is_empty() {
        s.push_str("- Состояний нет.\n");
    } else {
        s.push_str(&format!("- Состояния ({}): {}\n", states.len(),
            states.iter().map(|st| st.name.as_str()).collect::<Vec<_>>().join(", ")
        ));
    }

    let goals = crate::goals::list_goals(vault_path, false).unwrap_or_default();
    if goals.is_empty() {
        s.push_str("- Целей нет.\n");
    } else {
        s.push_str(&format!("- Целей: {} (примеры: {})\n",
            goals.len(),
            goals.iter().take(5).map(|g| g.name.as_str()).collect::<Vec<_>>().join(", ")
        ));
    }

    // Привычки — через habit-конфиг (поле morning_habits хранит все привычки, не только утренние)
    let habit_config = crate::vault::read_habit_config(vault_path).ok();
    let habits_count = habit_config.as_ref().map(|c| c.morning_habits.len()).unwrap_or(0);
    if habits_count == 0 {
        s.push_str("- Привычек нет.\n");
    } else if let Some(cfg) = habit_config {
        s.push_str(&format!("- Привычек: {} (примеры: {})\n",
            habits_count,
            cfg.morning_habits.iter().take(5).map(|h| h.name.as_str()).collect::<Vec<_>>().join(", ")
        ));
    }

    let books = crate::objects::list_books(vault_path).unwrap_or_default();
    let reading: Vec<_> = books.iter().filter(|b| b.status == "reading").collect();
    if !reading.is_empty() {
        s.push_str(&format!("- Сейчас читает {} книг(и).\n", reading.len()));
    }

    s
}

/// Основная функция Assistant: вопрос + история → ответ от Ollama с системным промптом,
/// содержащим USER_GUIDE + лёгкий снимок состояния пользователя.
pub async fn query_assistant(
    vault_path: &Path,
    question: &str,
    history: &[ChatMessage],
    model: &str,
) -> Result<AssistantResponse, String> {
    if model.is_empty() {
        return Err("Не настроена модель Ollama. Укажите модель в Настройках → Детектив.".to_string());
    }

    let user_state = build_user_state_snapshot(vault_path);

    let system_content = format!(
        "{}\n\n{}\n\n[USER_GUIDE]\n{}",
        ASSISTANT_SYSTEM, user_state, USER_GUIDE
    );

    let mut messages: Vec<serde_json::Value> = vec![
        serde_json::json!({ "role": "system", "content": system_content }),
    ];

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

    Ok(AssistantResponse {
        answer: text.trim().to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn user_state_snapshot_empty_vault() {
        let dir = TempDir::new().unwrap();
        crate::vault::init_vault(dir.path()).unwrap();
        let snapshot = build_user_state_snapshot(dir.path());
        // init_vault создаёт дефолтные привычки, но не Состояния/Цели — проверяем только их.
        assert!(snapshot.contains("[ТЕКУЩЕЕ СОСТОЯНИЕ ПОЛЬЗОВАТЕЛЯ]"));
        assert!(snapshot.contains("Состояний нет"));
        assert!(snapshot.contains("Целей нет"));
    }
}
