use chrono::{Duration, Local, NaiveDate};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

// ─── Публичные типы ──────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum InsightType {
    ZombieTask,
    OldInbox,
    DeadGoal,
    HabitGap,
    MoodDip,
    Contradiction,
    ForgottenConnection,
    TextPattern,
    ForgottenPerson,
    AbandonedBook,
    ForgottenProgram,
    OverdueGoalReview,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum InsightSeverity {
    Info,
    Warning,
    Alert,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum InsightRefKind {
    Task,
    Note,
    Inbox,
    Goal,
    Day,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InsightRef {
    pub kind: InsightRefKind,
    pub id: String,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DetectiveInsight {
    pub r#type: InsightType,
    pub title: String,
    pub body: String,
    pub severity: InsightSeverity,
    pub references: Vec<InsightRef>,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DetectiveCache {
    pub insights: Vec<DetectiveInsight>,
    pub analyzed_at: String,
    pub days_analyzed: u32,
    pub llm_used: bool,
}

// ─── Кэш ────────────────────────────────────────────────────────────────────

pub fn load_cache(vault_path: &Path) -> Option<DetectiveCache> {
    let path = vault_path.join("system").join("detective-cache.json");
    let content = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&content).ok()
}

pub fn save_cache(vault_path: &Path, cache: &DetectiveCache) -> Result<(), String> {
    let system_dir = vault_path.join("system");
    std::fs::create_dir_all(&system_dir).map_err(|e| e.to_string())?;
    let path = system_dir.join("detective-cache.json");
    let json = serde_json::to_string_pretty(cache).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())
}

// ─── Локальный анализ ────────────────────────────────────────────────────────

/// Запускает все локальные детекторы, возвращает отсортированный список инсайтов.
pub fn run_local_analysis(vault_path: &Path, lookback_days: u32) -> Vec<DetectiveInsight> {
    let today = Local::now().date_naive();
    let from = today - Duration::days(lookback_days as i64 - 1);
    let from_str = from.format("%Y-%m-%d").to_string();
    let to_str = today.format("%Y-%m-%d").to_string();

    let days = crate::day::read_days_range(vault_path, &from_str, &to_str)
        .unwrap_or_default();

    let mut insights: Vec<DetectiveInsight> = Vec::new();
    insights.extend(detect_zombie_tasks(vault_path, &days));
    insights.extend(detect_old_inbox(vault_path, lookback_days));
    insights.extend(detect_dead_goals(vault_path, &days, lookback_days));
    insights.extend(detect_habit_gap(vault_path, &days));
    insights.extend(detect_mood_dip(&days));
    insights.extend(detect_contradictions(vault_path));
    insights.extend(detect_forgotten_people(vault_path, &days, lookback_days));
    insights.extend(detect_abandoned_books(vault_path, &days, lookback_days));
    insights.extend(detect_forgotten_programs(vault_path, &days, lookback_days));
    insights.extend(detect_overdue_goal_reviews(vault_path));

    // alert → warning → info
    insights.sort_by_key(|i| match i.severity {
        InsightSeverity::Alert   => 0u8,
        InsightSeverity::Warning => 1,
        InsightSeverity::Info    => 2,
    });
    insights.truncate(10);
    insights
}

// ─── Детектор 1: задачи-зомби ────────────────────────────────────────────────

fn count_transfer_chain(vault_path: &Path, start_date: &str, title: &str) -> u32 {
    let mut depth = 0u32;
    let mut current = start_date.to_string();
    let mut visited = std::collections::HashSet::new();
    loop {
        if depth >= 10 || visited.contains(&current) { break; }
        visited.insert(current.clone());
        let day = match crate::day::read_day(vault_path, &current) {
            Ok(Some(d)) => d,
            _ => break,
        };
        let task = day.tasks.iter().find(|t| {
            t.title.trim().to_lowercase() == title.trim().to_lowercase()
        });
        match task.and_then(|t| t.transferred_from.as_deref()) {
            Some(prev) => { depth += 1; current = prev.to_string(); }
            None => break,
        }
    }
    depth
}

fn detect_zombie_tasks(vault_path: &Path, days: &[crate::day::Day]) -> Vec<DetectiveInsight> {
    // Берём самые свежие дни первыми, чтобы взять последнюю версию каждой задачи
    let mut sorted = days.to_vec();
    sorted.sort_by(|a, b| b.date.cmp(&a.date));

    // title_key → (date, title, transfers, transferred_from)
    type SeenVal = (String, String, Vec<String>, Option<String>);
    let mut seen: HashMap<String, SeenVal> = HashMap::new();
    for day in &sorted {
        for task in &day.tasks {
            let is_candidate = task.status == crate::day::TaskStatus::Open
                && (!task.transfers.is_empty() || task.transferred_from.is_some());
            if is_candidate {
                let key = task.title.trim().to_lowercase();
                seen.entry(key).or_insert_with(|| (
                    day.date.clone(),
                    task.title.clone(),
                    task.transfers.clone(),
                    task.transferred_from.clone(),
                ));
            }
        }
    }

    let mut insights = Vec::new();
    for (_, (date, title, transfers, transferred_from)) in seen {
        let depth = if !transfers.is_empty() {
            transfers.len() as u32
        } else {
            // Fallback для старых задач без поля transfers
            count_transfer_chain(vault_path, &date, &title)
                .saturating_add(transferred_from.is_some() as u32)
        };
        if depth >= 3 {
            insights.push(DetectiveInsight {
                r#type: InsightType::ZombieTask,
                title: format!("Задача-зомби: «{}»", title),
                body: format!(
                    "Задача «{}» переносится уже {} раз. Возможно, её стоит пересмотреть, разбить на части или отменить.",
                    title, depth
                ),
                severity: if depth >= 5 { InsightSeverity::Alert } else { InsightSeverity::Warning },
                references: vec![InsightRef {
                    kind: InsightRefKind::Task,
                    id: date.clone(),
                    label: format!("Задачи на {}", date),
                }],
                source: "local".into(),
            });
        }
    }
    // Не более 5 зомби за раз, Alert первее Warning
    insights.sort_by_key(|i| if i.severity == InsightSeverity::Alert { 0u8 } else { 1 });
    insights.truncate(5);
    insights
}

// ─── Детектор 2: старые Входящие ────────────────────────────────────────────

fn detect_old_inbox(vault_path: &Path, lookback_days: u32) -> Vec<DetectiveInsight> {
    let items = crate::inbox::list_inbox(vault_path).unwrap_or_default();
    if items.is_empty() {
        return vec![];
    }

    let today = Local::now().date_naive();
    let threshold_warn = today - Duration::days(lookback_days as i64 / 2);
    let threshold_alert = today - Duration::days(30);

    let old_warn: usize = items.iter()
        .filter(|item| parse_date_prefix(&item.created_at)
            .map(|d| d < threshold_warn)
            .unwrap_or(false))
        .count();
    let old_alert: usize = items.iter()
        .filter(|item| parse_date_prefix(&item.created_at)
            .map(|d| d < threshold_alert)
            .unwrap_or(false))
        .count();

    let mut insights = Vec::new();

    if old_alert > 0 {
        insights.push(DetectiveInsight {
            r#type: InsightType::OldInbox,
            title: "Очень старые Входящие".into(),
            body: format!(
                "{} запис{} во Входящих старше 30 дней. Пора разобрать или удалить.",
                old_alert, ru_plural(old_alert, "ь", "и", "ей")
            ),
            severity: InsightSeverity::Alert,
            references: vec![InsightRef {
                kind: InsightRefKind::Inbox,
                id: "inbox".into(),
                label: "Открыть Входящие".into(),
            }],
            source: "local".into(),
        });
    } else if old_warn > 0 {
        insights.push(DetectiveInsight {
            r#type: InsightType::OldInbox,
            title: "Старые Входящие".into(),
            body: format!(
                "{} запис{} во Входящих старше {} дней.",
                old_warn, ru_plural(old_warn, "ь", "и", "ей"),
                lookback_days / 2
            ),
            severity: InsightSeverity::Warning,
            references: vec![InsightRef {
                kind: InsightRefKind::Inbox,
                id: "inbox".into(),
                label: "Открыть Входящие".into(),
            }],
            source: "local".into(),
        });
    }

    insights
}

// ─── Детектор 3: мёртвые цели ────────────────────────────────────────────────

fn detect_dead_goals(
    vault_path: &Path,
    days: &[crate::day::Day],
    lookback_days: u32,
) -> Vec<DetectiveInsight> {
    let goals = crate::goals::list_goals(vault_path, false).unwrap_or_default();
    if goals.is_empty() {
        return vec![];
    }

    let today = Local::now().date_naive();
    let min_age_days = (lookback_days / 2).max(7) as i64;
    let threshold = today - Duration::days(min_age_days);

    let mut insights = Vec::new();
    for goal in &goals {
        // Пропускаем недавно созданные цели
        let created = parse_date_prefix(&goal.created_at).unwrap_or(threshold);
        if created > threshold {
            continue;
        }

        // Проверяем, есть ли хоть одна задача этой цели в диапазоне
        let has_task = days.iter().any(|d| {
            d.tasks.iter().any(|t| t.goal_id.as_deref() == Some(&goal.id))
        });

        if !has_task {
            insights.push(DetectiveInsight {
                r#type: InsightType::DeadGoal,
                title: format!("Цель без задач: «{}»", goal.name),
                body: format!(
                    "Цель «{}» не имела задач последние {} дней.",
                    goal.name, min_age_days
                ),
                severity: InsightSeverity::Warning,
                references: vec![InsightRef {
                    kind: InsightRefKind::Goal,
                    id: goal.id.clone(),
                    label: goal.name.clone(),
                }],
                source: "local".into(),
            });
        }
    }

    insights.truncate(3);
    insights
}

// ─── Детектор 4: пробел в привычке ──────────────────────────────────────────

fn is_habit_done(entry: &crate::day::HabitEntry) -> bool {
    match entry {
        crate::day::HabitEntry::Boolean { completed } => *completed,
        crate::day::HabitEntry::DurationMinSec { minutes, seconds } => *minutes > 0 || *seconds > 0,
        crate::day::HabitEntry::SetsReps { sets, reps } => *sets > 0 || *reps > 0,
    }
}

fn detect_habit_gap(vault_path: &Path, days: &[crate::day::Day]) -> Vec<DetectiveInsight> {
    if days.len() < 6 {
        return vec![];
    }

    // Читаем конфиг привычек, чтобы знать их названия
    let habit_names: HashMap<String, String> = crate::vault::read_habit_config(vault_path)
        .map(|cfg| cfg.morning_habits.iter()
            .filter(|h| h.enabled)
            .map(|h| (h.id.clone(), h.name.clone()))
            .collect())
        .unwrap_or_default();

    if habit_names.is_empty() {
        return vec![];
    }

    // Сортируем дни по дате
    let mut sorted = days.to_vec();
    sorted.sort_by(|a, b| a.date.cmp(&b.date));

    let n = sorted.len();
    let half = n / 2;
    let first_half = &sorted[..half];
    let last_3 = &sorted[n.saturating_sub(3)..];

    let mut insights = Vec::new();

    for (habit_id, habit_name) in &habit_names {
        // Считаем, в скольких днях первой половины привычка была выполнена
        let done_in_first_half = first_half.iter().filter(|d| {
            d.morning_habits.get(habit_id).map(is_habit_done).unwrap_or(false)
        }).count();

        let ratio = done_in_first_half as f64 / half.max(1) as f64;
        if ratio < 0.70 {
            continue; // Привычка не была регулярной — не считаем пробелом
        }

        // Проверяем последние 3 дня
        let done_in_last_3 = last_3.iter().filter(|d| {
            d.morning_habits.get(habit_id).map(is_habit_done).unwrap_or(false)
        }).count();

        if done_in_last_3 == 0 && !last_3.is_empty() {
            insights.push(DetectiveInsight {
                r#type: InsightType::HabitGap,
                title: format!("Пробел в привычке: «{}»", habit_name),
                body: format!(
                    "«{}» последние {} дней не выполнялась, хотя до этого шла регулярно ({:.0}% дней).",
                    habit_name, last_3.len(), ratio * 100.0
                ),
                severity: InsightSeverity::Info,
                references: vec![],
                source: "local".into(),
            });
        }
    }

    insights.truncate(3);
    insights
}

// ─── Детектор 5: отклонение самочувствия ────────────────────────────────────

fn detect_mood_dip(days: &[crate::day::Day]) -> Vec<DetectiveInsight> {
    // Собираем дни с оценкой self_score
    let scored: Vec<(String, f64)> = days.iter()
        .filter_map(|d| d.self_score.map(|s| (d.date.clone(), s as f64)))
        .collect();

    if scored.len() < 5 {
        return vec![]; // Слишком мало данных
    }

    let overall_avg = scored.iter().map(|(_, s)| s).sum::<f64>() / scored.len() as f64;

    // Берём последние 3 дня с оценкой
    let last_3: Vec<f64> = scored.iter().rev().take(3).map(|(_, s)| *s).collect();
    let last_avg = last_3.iter().sum::<f64>() / last_3.len() as f64;

    if overall_avg - last_avg >= 1.5 {
        vec![DetectiveInsight {
            r#type: InsightType::MoodDip,
            title: "Самочувствие ниже обычного".into(),
            body: format!(
                "Последние {} дней самочувствие {:.1} — ниже среднего за период ({:.1}).",
                last_3.len(), last_avg, overall_avg
            ),
            severity: if overall_avg - last_avg >= 2.0 {
                InsightSeverity::Warning
            } else {
                InsightSeverity::Info
            },
            references: vec![],
            source: "local".into(),
        }]
    } else {
        vec![]
    }
}

// ─── Детектор 6: противоречия (T7) ───────────────────────────────────────────

fn detect_contradictions(vault_path: &Path) -> Vec<DetectiveInsight> {
    let contras = match crate::notes::list_contradictions(vault_path) {
        Ok(v) => v,
        Err(_) => return vec![],
    };
    if contras.is_empty() {
        return vec![];
    }

    let all_notes = crate::notes::list_notes(vault_path).unwrap_or_default();
    let find_title = |id: &str| -> String {
        all_notes.iter()
            .find(|n| n.id == id)
            .map(|n| n.title.clone())
            .unwrap_or_else(|| id.to_string())
    };

    contras.into_iter().map(|conn| {
        let title_a = find_title(&conn.from_id);
        let title_b = find_title(&conn.to_id);
        DetectiveInsight {
            r#type: InsightType::Contradiction,
            title: format!("Противоречие: «{}» и «{}»", title_a, title_b),
            body: conn.reason.clone(),
            severity: InsightSeverity::Warning,
            references: vec![
                InsightRef { kind: InsightRefKind::Note, id: conn.from_id.clone(), label: title_a },
                InsightRef { kind: InsightRefKind::Note, id: conn.to_id.clone(), label: title_b },
            ],
            source: "local".into(),
        }
    }).collect()
}

// ─── Детектор 7: забытые люди ────────────────────────────────────────────────

fn detect_forgotten_people(vault_path: &Path, days: &[crate::day::Day], lookback_days: u32) -> Vec<DetectiveInsight> {
    let people = crate::objects::list_people(vault_path).unwrap_or_default();
    if people.is_empty() {
        return vec![];
    }

    let today = Local::now().date_naive();
    let min_age = today - Duration::days(lookback_days as i64);

    // Собираем имена, упомянутые через [[wikilinks]] в телах дней
    let mut mentioned: std::collections::HashSet<String> = std::collections::HashSet::new();
    for day in days {
        let body = crate::day::read_day_body(vault_path, &day.date)
            .unwrap_or(None)
            .unwrap_or_default();
        for link in crate::notes::parse_wikilinks(&body) {
            mentioned.insert(link.to_lowercase());
        }
    }

    let mut insights = Vec::new();
    for person in &people {
        let created = parse_date_prefix(&person.created_at).unwrap_or(today);
        if created > min_age {
            continue; // Недавно добавленный человек — не считается забытым
        }
        if !mentioned.contains(&person.name.to_lowercase()) {
            insights.push(DetectiveInsight {
                r#type: InsightType::ForgottenPerson,
                title: format!("Давно не упоминали: «{}»", person.name),
                body: format!(
                    "«{}» не появлялся в дневнике последние {} дней.",
                    person.name, lookback_days
                ),
                severity: InsightSeverity::Info,
                references: vec![InsightRef {
                    kind: InsightRefKind::Note,
                    id: person.id.clone(),
                    label: person.name.clone(),
                }],
                source: "local".into(),
            });
        }
    }
    insights.truncate(3);
    insights
}

// ─── Детектор 8: брошенные книги ─────────────────────────────────────────────

fn detect_abandoned_books(vault_path: &Path, days: &[crate::day::Day], lookback_days: u32) -> Vec<DetectiveInsight> {
    let books = crate::objects::list_books(vault_path).unwrap_or_default();
    let reading: Vec<_> = books.iter().filter(|b| b.status == "reading").collect();
    if reading.is_empty() {
        return vec![];
    }

    let today = Local::now().date_naive();
    let half = (lookback_days / 2).max(5) as i64;
    let min_started = today - Duration::days(half);

    // Книги, по которым были сессии чтения в период lookback
    let mut recently_read: std::collections::HashSet<String> = std::collections::HashSet::new();
    for day in days {
        for entry in &day.books_reading {
            recently_read.insert(entry.id.clone());
        }
    }

    let mut insights = Vec::new();
    for book in &reading {
        let started = book.started_at.as_deref()
            .and_then(|s| parse_date_prefix(s))
            .or_else(|| parse_date_prefix(&book.updated_at))
            .unwrap_or(today);
        if started > min_started {
            continue; // Только что начатая книга
        }
        if !recently_read.contains(&book.id) {
            let days_reading = (today - started).num_days().max(1);
            insights.push(DetectiveInsight {
                r#type: InsightType::AbandonedBook,
                title: format!("Брошенная книга: «{}»", book.title),
                body: format!(
                    "«{}» в статусе «читаю» уже {} дней, но страницы не записывались последние {} дней.",
                    book.title, days_reading, half
                ),
                severity: InsightSeverity::Info,
                references: vec![InsightRef {
                    kind: InsightRefKind::Note,
                    id: book.id.clone(),
                    label: book.title.clone(),
                }],
                source: "local".into(),
            });
        }
    }
    insights.truncate(3);
    insights
}

// ─── Детектор 9: пропущенные тренировки ──────────────────────────────────────

fn detect_forgotten_programs(vault_path: &Path, days: &[crate::day::Day], lookback_days: u32) -> Vec<DetectiveInsight> {
    let programs = crate::objects::list_training_programs(vault_path).unwrap_or_default();
    if programs.is_empty() {
        return vec![];
    }

    let today = Local::now().date_naive();
    let min_age = today - Duration::days((lookback_days / 2).max(7) as i64);

    // Программы, выполнявшиеся в период lookback
    let mut recently_done: std::collections::HashSet<String> = std::collections::HashSet::new();
    for day in days {
        for prog_id in &day.training_programs_done {
            recently_done.insert(prog_id.clone());
        }
    }

    let mut insights = Vec::new();
    for program in &programs {
        let created = parse_date_prefix(&program.created_at).unwrap_or(today);
        if created > min_age {
            continue; // Слишком новая программа
        }
        if !recently_done.contains(&program.id) {
            insights.push(DetectiveInsight {
                r#type: InsightType::ForgottenProgram,
                title: format!("Давно не тренировался: «{}»", program.name),
                body: format!(
                    "Программа «{}» не выполнялась последние {} дней.",
                    program.name, lookback_days
                ),
                severity: InsightSeverity::Info,
                references: vec![InsightRef {
                    kind: InsightRefKind::Note,
                    id: program.id.clone(),
                    label: program.name.clone(),
                }],
                source: "local".into(),
            });
        }
    }
    insights.truncate(3);
    insights
}

// ─── Вспомогательные функции ─────────────────────────────────────────────────

/// Парсит YYYY-MM-DD из начала строки (ISO datetime или просто дата).
fn parse_date_prefix(s: &str) -> Option<NaiveDate> {
    let date_part = s.get(..10)?;
    NaiveDate::parse_from_str(date_part, "%Y-%m-%d").ok()
}

fn ru_plural<'a>(n: usize, one: &'a str, few: &'a str, many: &'a str) -> &'a str {
    let m = n % 100;
    if (11..=14).contains(&m) {
        return many;
    }
    match n % 10 {
        1 => one,
        2..=4 => few,
        _ => many,
    }
}

// ─── LLM-анализ ─────────────────────────────────────────────────────────────

const DEFAULT_DETECTIVE_PROMPT: &str = r#"Ты — Pattern Detective. Анализируй данные личного дашборда и находи паттерны.
Возвращай ТОЛЬКО JSON без пояснений.

JSON-структура ответа:
{
  "insights": [
    {
      "type": "contradiction",
      "title": "Краткий заголовок (до 60 символов)",
      "body": "Инсайт 1-3 предложения. Конкретно, без воды.",
      "severity": "info",
      "references": [
        { "kind": "note", "id": "имя файла или дата", "label": "отображаемое название" }
      ]
    }
  ]
}

Типы инсайтов:
- contradiction: два утверждения в заметках, которые логически противоречат друг другу. Дай цитаты. Не более 2.
- forgotten_connection: две заметки на близкую тему, не связанные явной ссылкой. Не более 3.
- text_pattern: повторяющаяся тема в текстах дней (эмоция, ситуация, упоминание человека). Не более 2.

Значения severity: "info", "warning", "alert".

Правила:
- Если не нашёл инсайтов в категории — не включай её в массив.
- Не придумывай — только то, что явно следует из предоставленных данных.
- Суммарно не более 5 инсайтов.
- Пустой массив {} если ничего нет: {"insights": []}"#;

fn load_or_init_detective_prompt(vault_path: &Path) -> Result<String, String> {
    let prompts_dir = vault_path.join("system").join("claude-prompts");
    std::fs::create_dir_all(&prompts_dir)
        .map_err(|e| format!("Не удалось создать папку промптов: {e}"))?;
    let prompt_file = prompts_dir.join("pattern-detective.md");
    if prompt_file.exists() {
        return std::fs::read_to_string(&prompt_file)
            .map_err(|e| format!("Ошибка чтения промпта: {e}"));
    }
    std::fs::write(&prompt_file, DEFAULT_DETECTIVE_PROMPT)
        .map_err(|e| format!("Не удалось записать промпт: {e}"))?;
    Ok(DEFAULT_DETECTIVE_PROMPT.to_string())
}

/// Формирует текстовый контекст для LLM из дней и заметок.
fn build_llm_context(vault_path: &Path, days: &[crate::day::Day]) -> String {
    let mut ctx = String::new();

    // Последние 7 дней с телом
    let mut sorted_days = days.to_vec();
    sorted_days.sort_by(|a, b| b.date.cmp(&a.date));

    ctx.push_str("[ТЕКСТЫ ДНЕЙ (последние 7)]\n");
    let mut day_count = 0;
    for day in &sorted_days {
        if day_count >= 7 { break; }
        let body = crate::day::read_day_body(vault_path, &day.date)
            .unwrap_or(None)
            .unwrap_or_default();
        if !body.trim().is_empty() {
            let snippet: String = body.chars().take(300).collect();
            ctx.push_str(&format!("{}: {}\n", day.date, snippet.replace('\n', " ")));
            day_count += 1;
        }
    }

    // До 20 заметок по 200 символов
    let notes = crate::notes::list_notes(vault_path).unwrap_or_default();
    if !notes.is_empty() {
        ctx.push_str("\n[ЗАМЕТКИ]\n");
        for note in notes.iter().take(20) {
            let snippet: String = note.body.chars().take(200).collect();
            let title = if note.title.is_empty() { &note.id } else { &note.title };
            ctx.push_str(&format!("- \"{}\" ({}): {}\n",
                title,
                &note.updated_at.get(..10).unwrap_or("?"),
                snippet.replace('\n', " ")
            ));
        }
    }

    ctx
}

#[derive(Deserialize)]
struct LlmInsightRaw {
    #[serde(rename = "type")]
    insight_type: String,
    title: String,
    body: String,
    #[serde(default = "default_severity_str")]
    severity: String,
    #[serde(default)]
    references: Vec<LlmRefRaw>,
}

fn default_severity_str() -> String { "info".into() }

#[derive(Deserialize)]
struct LlmRefRaw {
    kind: String,
    id: String,
    label: String,
}

#[derive(Deserialize)]
struct LlmResponse {
    #[serde(default)]
    insights: Vec<LlmInsightRaw>,
}

fn parse_insight_type(s: &str) -> InsightType {
    match s {
        "contradiction"        => InsightType::Contradiction,
        "forgotten_connection" => InsightType::ForgottenConnection,
        "text_pattern"         => InsightType::TextPattern,
        _                      => InsightType::TextPattern,
    }
}

fn parse_severity(s: &str) -> InsightSeverity {
    match s {
        "alert"   => InsightSeverity::Alert,
        "warning" => InsightSeverity::Warning,
        _         => InsightSeverity::Info,
    }
}

fn parse_ref_kind(s: &str) -> InsightRefKind {
    match s {
        "note"  => InsightRefKind::Note,
        "goal"  => InsightRefKind::Goal,
        "inbox" => InsightRefKind::Inbox,
        "day"   => InsightRefKind::Day,
        _       => InsightRefKind::Note,
    }
}

/// Запускает LLM-анализ через Ollama. При любой ошибке возвращает пустой список.
pub async fn run_llm_analysis(
    vault_path: &Path,
    days: &[crate::day::Day],
    model: &str,
) -> Vec<DetectiveInsight> {
    if model.is_empty() {
        return vec![];
    }

    let system_prompt = match load_or_init_detective_prompt(vault_path) {
        Ok(p) => p,
        Err(_) => return vec![],
    };

    let context = build_llm_context(vault_path, days);
    if context.trim().is_empty() {
        return vec![];
    }

    let body = serde_json::json!({
        "model": model,
        "system": system_prompt,
        "prompt": context,
        "format": "json",
        "stream": false
    });

    let client = match reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(90))
        .build()
    {
        Ok(c) => c,
        Err(_) => return vec![],
    };

    let response = match client
        .post("http://localhost:11434/api/generate")
        .json(&body)
        .send()
        .await
    {
        Ok(r) => r,
        Err(_) => return vec![],
    };

    let resp: serde_json::Value = match response.json().await {
        Ok(v) => v,
        Err(_) => return vec![],
    };

    let text = match resp["response"].as_str() {
        Some(t) => t,
        None => return vec![],
    };

    let parsed: LlmResponse = match serde_json::from_str(text) {
        Ok(p) => p,
        Err(_) => return vec![],
    };

    parsed.insights.into_iter()
        .take(5)
        .map(|raw| DetectiveInsight {
            r#type: parse_insight_type(&raw.insight_type),
            title: raw.title,
            body: raw.body,
            severity: parse_severity(&raw.severity),
            references: raw.references.into_iter().map(|r| InsightRef {
                kind: parse_ref_kind(&r.kind),
                id: r.id,
                label: r.label,
            }).collect(),
            source: "llm".into(),
        })
        .collect()
}

// ─── T15: Просроченные обзоры целей ─────────────────────────────────────────

fn detect_overdue_goal_reviews(vault_path: &Path) -> Vec<DetectiveInsight> {
    let goals = match crate::goals::list_goals(vault_path, false) {
        Ok(g) => g,
        Err(_) => return vec![],
    };

    let today = Local::now().date_naive();
    let mut insights = vec![];

    for goal in goals {
        let interval = match goal.review_interval_days {
            Some(d) if d > 0 => d,
            _ => continue,
        };

        let retros = crate::notes::list_goal_retros(vault_path, &goal.id)
            .unwrap_or_default();

        let last_retro_date: Option<NaiveDate> = retros
            .iter()
            .filter_map(|n| NaiveDate::parse_from_str(&n.created_at[..10], "%Y-%m-%d").ok())
            .max();

        let goal_created: Option<NaiveDate> = NaiveDate::parse_from_str(&goal.created_at[..10], "%Y-%m-%d").ok();

        let is_overdue = match last_retro_date {
            Some(d) => (today - d).num_days() as u32 > interval,
            None => {
                // нет ретро — считаем просроченным если цель старше одного периода
                goal_created.map_or(false, |gc| (today - gc).num_days() as u32 > interval)
            }
        };

        if !is_overdue { continue; }

        let days_since = last_retro_date
            .map(|d| (today - d).num_days())
            .or_else(|| goal_created.map(|gc| (today - gc).num_days()));

        let body = match (last_retro_date, days_since) {
            (Some(_), Some(d)) => format!("Последний обзор был {} дн. назад (план: каждые {} дн.)", d, interval),
            (None, Some(d))    => format!("Обзоров ещё не было. Цель существует {} дн., план: каждые {} дн.", d, interval),
            _                  => format!("Обзор не проводился (план: каждые {} дн.)", interval),
        };

        insights.push(DetectiveInsight {
            r#type: InsightType::OverdueGoalReview,
            title: format!("Пора сделать обзор: «{}»", goal.name),
            body,
            severity: InsightSeverity::Warning,
            references: vec![InsightRef {
                kind: InsightRefKind::Goal,
                id: goal.id.clone(),
                label: goal.name.clone(),
            }],
            source: "local".into(),
        });
    }

    insights
}

// ─── Тесты ───────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;
    use tempfile::TempDir;

    #[test]
    fn cache_roundtrip() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        std::fs::create_dir_all(vault.join("system")).unwrap();

        let cache = DetectiveCache {
            insights: vec![DetectiveInsight {
                r#type: InsightType::OldInbox,
                title: "Старые Входящие".into(),
                body: "5 записей старше 14 дней".into(),
                severity: InsightSeverity::Warning,
                references: vec![InsightRef {
                    kind: InsightRefKind::Inbox,
                    id: "inbox".into(),
                    label: "Входящие".into(),
                }],
                source: "local".into(),
            }],
            analyzed_at: "2025-01-15T09:00:00Z".into(),
            days_analyzed: 14,
            llm_used: false,
        };

        save_cache(vault, &cache).unwrap();
        let loaded = load_cache(vault).unwrap();
        assert_eq!(loaded.days_analyzed, 14);
        assert_eq!(loaded.insights.len(), 1);
        assert_eq!(loaded.insights[0].title, "Старые Входящие");
    }

    #[test]
    fn load_cache_missing_returns_none() {
        let dir = TempDir::new().unwrap();
        assert!(load_cache(dir.path()).is_none());
    }

    #[test]
    fn ru_plural_words() {
        assert_eq!(ru_plural(1, "ь", "и", "ей"), "ь");
        assert_eq!(ru_plural(2, "ь", "и", "ей"), "и");
        assert_eq!(ru_plural(5, "ь", "и", "ей"), "ей");
        assert_eq!(ru_plural(11, "ь", "и", "ей"), "ей");
        assert_eq!(ru_plural(21, "ь", "и", "ей"), "ь");
    }

    #[test]
    fn parse_date_prefix_iso() {
        let d = parse_date_prefix("2025-01-15T09:30:00Z").unwrap();
        assert_eq!(d.to_string(), "2025-01-15");
    }

    #[test]
    fn detect_mood_dip_not_enough_data() {
        // Меньше 5 дней с оценкой — нет инсайта
        let days: Vec<crate::day::Day> = (0..3).map(|i| crate::day::Day {
            date: format!("2025-01-{:02}", i + 1),
            day_of_week: "понедельник".into(),
            wake_time: None,
            self_score: Some(2),
            self_score_notes: String::new(),
            morning_habits: BTreeMap::new(),
            processed_by_claude: false,
            steps: None,
            sleep_hours: None,
            tasks: vec![],
            training_programs_done: vec![],
            books_reading: vec![],
            scale_scores: BTreeMap::new(),
            voice_link: None,
        }).collect();
        assert!(detect_mood_dip(&days).is_empty());
    }

    #[test]
    fn detect_mood_dip_triggers() {
        // 7 дней с оценкой 5, последние 3 с оценкой 1 → diff=2.8 >= 1.5
        let mut days: Vec<crate::day::Day> = (0..7).map(|i| crate::day::Day {
            date: format!("2025-01-{:02}", i + 1),
            day_of_week: "понедельник".into(),
            wake_time: None,
            self_score: Some(5),
            self_score_notes: String::new(),
            morning_habits: BTreeMap::new(),
            processed_by_claude: false,
            steps: None,
            sleep_hours: None,
            tasks: vec![],
            training_programs_done: vec![],
            books_reading: vec![],
            scale_scores: BTreeMap::new(),
            voice_link: None,
        }).collect();
        // Последние 3 дня с оценкой 1
        for i in 7..10 {
            days.push(crate::day::Day {
                date: format!("2025-01-{:02}", i + 1),
                day_of_week: "вторник".into(),
                wake_time: None,
                self_score: Some(1),
                self_score_notes: String::new(),
                morning_habits: BTreeMap::new(),
                processed_by_claude: false,
                steps: None,
                sleep_hours: None,
                tasks: vec![],
                training_programs_done: vec![],
                books_reading: vec![],
                scale_scores: BTreeMap::new(),
                voice_link: None,
            });
        }
        let insights = detect_mood_dip(&days);
        assert_eq!(insights.len(), 1);
        assert_eq!(insights[0].r#type, InsightType::MoodDip);
    }

    fn make_day(date: &str, tasks: Vec<crate::day::Task>) -> crate::day::Day {
        crate::day::Day {
            date: date.into(),
            day_of_week: "понедельник".into(),
            wake_time: None,
            self_score: None,
            self_score_notes: String::new(),
            morning_habits: BTreeMap::new(),
            processed_by_claude: false,
            steps: None,
            sleep_hours: None,
            tasks,
            training_programs_done: vec![],
            books_reading: vec![],
            scale_scores: BTreeMap::new(),
            voice_link: None,
        }
    }

    fn make_task(title: &str, transfers: Vec<&str>, transferred_from: Option<&str>) -> crate::day::Task {
        crate::day::Task {
            id: format!("task-{}", title),
            title: title.into(),
            goal_id: None,
            source: crate::day::TaskSource::Manual,
            status: crate::day::TaskStatus::Open,
            transferred_to: None,
            transferred_from: transferred_from.map(|s| s.into()),
            transfers: transfers.into_iter().map(|s| s.into()).collect(),
            time_slot: None,
            duration_min: None,
        }
    }

    #[test]
    fn zombie_detected_via_transfers_field() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        // Задача с 4 переносами — должна стать зомби
        let task = make_task(
            "Написать отчёт",
            vec!["2025-01-01", "2025-01-02", "2025-01-03", "2025-01-04"],
            Some("2025-01-04"),
        );
        let days = vec![make_day("2025-01-05", vec![task])];
        let insights = detect_zombie_tasks(vault, &days);
        assert_eq!(insights.len(), 1, "должен быть один зомби-инсайт");
        assert_eq!(insights[0].r#type, InsightType::ZombieTask);
    }

    #[test]
    fn zombie_not_triggered_below_threshold() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        // Задача с 2 переносами — ниже порога 3
        let task = make_task("Ответить на письмо", vec!["2025-01-01", "2025-01-02"], None);
        let days = vec![make_day("2025-01-03", vec![task])];
        let insights = detect_zombie_tasks(vault, &days);
        assert!(insights.is_empty(), "2 переноса — не зомби");
    }

    #[test]
    fn zombie_severity_alert_at_5_transfers() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        let task = make_task(
            "Долгая задача",
            vec!["2025-01-01","2025-01-02","2025-01-03","2025-01-04","2025-01-05"],
            None,
        );
        let days = vec![make_day("2025-01-06", vec![task])];
        let insights = detect_zombie_tasks(vault, &days);
        assert_eq!(insights.len(), 1);
        assert_eq!(insights[0].severity, InsightSeverity::Alert);
    }

    #[test]
    fn local_analysis_empty_vault_returns_empty() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        std::fs::create_dir_all(vault.join("days")).unwrap();
        std::fs::create_dir_all(vault.join("inbox")).unwrap();
        std::fs::create_dir_all(vault.join("goals").join("active")).unwrap();
        std::fs::create_dir_all(vault.join("system")).unwrap();

        // Создаём минимальный habit-config
        std::fs::write(
            vault.join("system").join("habit-config.yaml"),
            "morning_habits: []\n",
        ).unwrap();

        let insights = run_local_analysis(vault, 14);
        assert!(insights.is_empty());
    }

    // ─── Тесты T12: объекты ───────────────────────────────────────────────────

    fn old_timestamp() -> String {
        "2025-01-01T00:00:00".to_string()
    }

    #[test]
    fn forgotten_program_triggers_when_no_recent_sessions() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        std::fs::create_dir_all(vault.join("notes").join("training-programs")).unwrap();

        let prog = crate::objects::TrainingProgram {
            id: String::new(),
            name: "Силовая А".to_string(),
            current_version: 0,
            versions: vec![],
            created_at: old_timestamp(),
            updated_at: old_timestamp(),
            execution_log: String::new(),
            scheduled_days: vec![],
        };
        crate::objects::save_training_program(vault, prog).unwrap();

        let days = vec![make_day("2025-01-15", vec![])];
        let insights = detect_forgotten_programs(vault, &days, 14);
        assert_eq!(insights.len(), 1);
        assert_eq!(insights[0].r#type, InsightType::ForgottenProgram);
    }

    #[test]
    fn forgotten_program_not_triggered_when_recently_done() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        std::fs::create_dir_all(vault.join("notes").join("training-programs")).unwrap();

        let prog = crate::objects::TrainingProgram {
            id: String::new(),
            name: "Силовая А".to_string(),
            current_version: 0,
            versions: vec![],
            created_at: old_timestamp(),
            updated_at: old_timestamp(),
            execution_log: String::new(),
            scheduled_days: vec![],
        };
        let saved = crate::objects::save_training_program(vault, prog).unwrap();

        let mut day = make_day("2025-01-15", vec![]);
        day.training_programs_done = vec![saved.id.clone()];
        let insights = detect_forgotten_programs(vault, &[day], 14);
        assert!(insights.is_empty(), "программа выполнялась — не должна попасть в инсайты");
    }

    #[test]
    fn forgotten_program_skips_new_program() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        std::fs::create_dir_all(vault.join("notes").join("training-programs")).unwrap();

        // Программа создана только что (используем chrono::Local)
        let now = Local::now().format("%Y-%m-%dT%H:%M:%S").to_string();
        let prog = crate::objects::TrainingProgram {
            id: String::new(),
            name: "Новая".to_string(),
            current_version: 1,
            versions: vec![],
            created_at: now.clone(),
            updated_at: now,
            execution_log: String::new(),
            scheduled_days: vec![],
        };
        crate::objects::save_training_program(vault, prog).unwrap();

        let days = vec![make_day("2025-01-15", vec![])];
        let insights = detect_forgotten_programs(vault, &days, 14);
        assert!(insights.is_empty(), "новая программа не должна быть «забытой»");
    }

    #[test]
    fn abandoned_book_triggers_when_no_reading_sessions() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        std::fs::create_dir_all(vault.join("notes").join("books")).unwrap();

        let book = crate::objects::Book {
            id: String::new(),
            title: "Атомные привычки".to_string(),
            author: "Джеймс Клир".to_string(),
            status: "reading".to_string(),
            progress_pages: Some(50),
            total_pages: Some(300),
            started_at: Some("2025-01-01".to_string()),
            finished_at: None,
            created_at: old_timestamp(),
            updated_at: old_timestamp(),
            notes: String::new(),
        };
        crate::objects::save_book(vault, book).unwrap();

        let days = vec![make_day("2025-01-15", vec![])];
        let insights = detect_abandoned_books(vault, &days, 14);
        assert_eq!(insights.len(), 1);
        assert_eq!(insights[0].r#type, InsightType::AbandonedBook);
    }

    #[test]
    fn abandoned_book_not_triggered_when_recently_read() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        std::fs::create_dir_all(vault.join("notes").join("books")).unwrap();

        let book = crate::objects::Book {
            id: String::new(),
            title: "Книга".to_string(),
            author: "Автор".to_string(),
            status: "reading".to_string(),
            progress_pages: Some(50),
            total_pages: None,
            started_at: Some("2025-01-01".to_string()),
            finished_at: None,
            created_at: old_timestamp(),
            updated_at: old_timestamp(),
            notes: String::new(),
        };
        let saved = crate::objects::save_book(vault, book).unwrap();

        let mut day = make_day("2025-01-15", vec![]);
        day.books_reading = vec![crate::day::BookReadingEntry {
            id: saved.id.clone(),
            pages_read: 20,
        }];
        let insights = detect_abandoned_books(vault, &[day], 14);
        assert!(insights.is_empty(), "книга читалась — не должна быть брошенной");
    }

    #[test]
    fn abandoned_book_ignores_finished_and_want_status() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        std::fs::create_dir_all(vault.join("notes").join("books")).unwrap();

        for status in &["want", "finished"] {
            let book = crate::objects::Book {
                id: String::new(),
                title: format!("Книга-{}", status),
                author: "Автор".to_string(),
                status: status.to_string(),
                progress_pages: None,
                total_pages: None,
                started_at: Some("2025-01-01".to_string()),
                finished_at: None,
                created_at: old_timestamp(),
                updated_at: old_timestamp(),
                notes: String::new(),
            };
            crate::objects::save_book(vault, book).unwrap();
        }

        let days = vec![make_day("2025-01-15", vec![])];
        let insights = detect_abandoned_books(vault, &days, 14);
        assert!(insights.is_empty(), "want/finished книги не должны попадать в инсайты");
    }

    #[test]
    fn forgotten_person_triggers_when_not_in_day_bodies() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        std::fs::create_dir_all(vault.join("notes").join("people")).unwrap();

        let person = crate::objects::Person {
            id: String::new(),
            name: "Иван Иванов".to_string(),
            how_met: "Работа".to_string(),
            birthday: None,
            interests: vec![],
            created_at: old_timestamp(),
            updated_at: old_timestamp(),
            interactions: String::new(),
        };
        crate::objects::save_person(vault, person).unwrap();

        // Дни без файлов на диске → read_day_body вернёт пусто → имя не упоминается
        let days = vec![make_day("2025-01-15", vec![])];
        let insights = detect_forgotten_people(vault, &days, 14);
        assert_eq!(insights.len(), 1);
        assert_eq!(insights[0].r#type, InsightType::ForgottenPerson);
    }

    #[test]
    fn forgotten_person_not_triggered_when_in_day_body() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        crate::vault::init_vault(vault).unwrap();

        let person = crate::objects::Person {
            id: String::new(),
            name: "Иван Иванов".to_string(),
            how_met: "Работа".to_string(),
            birthday: None,
            interests: vec![],
            created_at: old_timestamp(),
            updated_at: old_timestamp(),
            interactions: String::new(),
        };
        crate::objects::save_person(vault, person).unwrap();

        // Создаём файл дня с упоминанием человека через wikilink
        let day_dir = vault.join("days").join("2025").join("01");
        std::fs::create_dir_all(&day_dir).unwrap();
        let day_content = "---\ndate: 2025-01-15\nday_of_week: среда\n---\n\n# Среда, 15 января\n\nВстретился с [[Иван Иванов]] сегодня.\n";
        std::fs::write(day_dir.join("2025-01-15.md"), day_content).unwrap();

        let days = vec![make_day("2025-01-15", vec![])];
        let insights = detect_forgotten_people(vault, &days, 14);
        assert!(insights.is_empty(), "человек упомянут в дне — не должен быть в инсайтах");
    }

    #[test]
    fn forgotten_person_skips_recently_added() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        std::fs::create_dir_all(vault.join("notes").join("people")).unwrap();

        let now = Local::now().format("%Y-%m-%dT%H:%M:%S").to_string();
        let person = crate::objects::Person {
            id: String::new(),
            name: "Новый Человек".to_string(),
            how_met: "Недавно".to_string(),
            birthday: None,
            interests: vec![],
            created_at: now.clone(),
            updated_at: now,
            interactions: String::new(),
        };
        crate::objects::save_person(vault, person).unwrap();

        let days = vec![make_day("2025-01-15", vec![])];
        let insights = detect_forgotten_people(vault, &days, 14);
        assert!(insights.is_empty(), "недавно добавленный человек не должен быть «забытым»");
    }
}
