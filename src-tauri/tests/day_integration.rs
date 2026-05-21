use personal_dashboard_lib::day::{read_day, read_days_range, read_day_body, save_day, save_day_body, Day, HabitEntry, Task, TaskStatus, TaskSource};
use std::collections::BTreeMap;
use tempfile::TempDir;

// --- Helpers ---

fn make_vault() -> TempDir {
    tempfile::tempdir().expect("не удалось создать temp dir")
}

fn make_minimal_day(date: &str) -> Day {
    Day {
        date: date.to_string(),
        day_of_week: "воскресенье".to_string(),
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
}

fn make_full_day() -> Day {
    let mut habits = BTreeMap::new();
    habits.insert(
        "breakfast".to_string(),
        HabitEntry::Boolean { completed: false },
    );
    habits.insert(
        "cold_shower".to_string(),
        HabitEntry::DurationMinSec { minutes: 2, seconds: 15 },
    );
    habits.insert(
        "pushups".to_string(),
        HabitEntry::SetsReps { sets: 3, reps: 15 },
    );
    habits.insert(
        "stretching".to_string(),
        HabitEntry::Boolean { completed: true },
    );
    habits.insert(
        "tongue_twisters".to_string(),
        HabitEntry::Boolean { completed: false },
    );
    Day {
        date: "2026-04-26".to_string(),
        day_of_week: "воскресенье".to_string(),
        wake_time: Some("07:42".to_string()),
        self_score: Some(4),
        self_score_notes: String::new(),
        morning_habits: habits,
        processed_by_claude: false,
        steps: Some(8500),
        sleep_hours: Some(7.5),
        tasks: Vec::new(),
        training_programs_done: Vec::new(),
        books_reading: Vec::new(),
        scale_scores: BTreeMap::new(),
        voice_link: None,
    }
}

/// Извлекает YAML-строку из frontmatter файла.
fn extract_yaml(content: &str) -> String {
    let mut lines = content.lines();
    assert_eq!(lines.next().unwrap().trim(), "---", "файл должен начинаться с ---");
    let mut yaml_lines: Vec<&str> = Vec::new();
    for line in lines {
        if line.trim() == "---" {
            break;
        }
        yaml_lines.push(line);
    }
    yaml_lines.join("\n")
}

// --- A1: путь и существование файла ---

#[test]
fn a1_file_created_at_correct_path() {
    let vault = make_vault();
    save_day(vault.path(), &make_minimal_day("2026-04-26")).unwrap();

    assert!(vault.path().join("days/2026/04/2026-04-26.md").exists());
    assert!(vault.path().join("days/2026/04").is_dir());
    assert!(vault.path().join("days/2026").is_dir());
    assert!(vault.path().join("days").is_dir());
}

// --- A2: новые подпапки YYYY/MM создаются ---

#[test]
fn a2_new_year_month_dirs_created() {
    let vault = make_vault();
    save_day(vault.path(), &make_minimal_day("2027-01-01")).unwrap();

    assert!(vault.path().join("days/2027/01/2027-01-01.md").exists());
    assert!(vault.path().join("days/2027/01").is_dir());
}

// --- A3: полный frontmatter — все поля присутствуют ---

#[test]
fn a3_full_frontmatter_all_fields_present() {
    let vault = make_vault();
    save_day(vault.path(), &make_full_day()).unwrap();

    let content = std::fs::read_to_string(
        vault.path().join("days/2026/04/2026-04-26.md"),
    )
    .unwrap();
    let yaml = extract_yaml(&content);
    let parsed: serde_yaml::Value = serde_yaml::from_str(&yaml).unwrap();

    assert_eq!(parsed["date"].as_str().unwrap(), "2026-04-26");
    assert_eq!(parsed["day_of_week"].as_str().unwrap(), "воскресенье");
    assert_eq!(parsed["wake_time"].as_str().unwrap(), "07:42");
    assert_eq!(parsed["self_score"].as_u64().unwrap(), 4);
    assert!(parsed["morning_habits"].is_mapping(), "morning_habits должен быть mapping");
    assert!(parsed.get("processed_by_claude").is_some(), "processed_by_claude должен присутствовать");
}

// --- A4: все три типа HabitEntry round-trip без поля type ---

#[test]
fn a4_habit_entries_untagged_roundtrip() {
    let vault = make_vault();
    save_day(vault.path(), &make_full_day()).unwrap();

    let content = std::fs::read_to_string(
        vault.path().join("days/2026/04/2026-04-26.md"),
    )
    .unwrap();
    // Untagged: поля type не должно быть в YAML
    assert!(
        !content.contains("type: boolean") && !content.contains("type: duration") && !content.contains("type: sets"),
        "HabitEntry не должен содержать поле type в YAML"
    );

    let loaded = read_day(vault.path(), "2026-04-26").unwrap().unwrap();

    match &loaded.morning_habits["cold_shower"] {
        HabitEntry::DurationMinSec { minutes, seconds } => {
            assert_eq!(*minutes, 2);
            assert_eq!(*seconds, 15);
        }
        _ => panic!("cold_shower: ожидался DurationMinSec"),
    }
    match &loaded.morning_habits["pushups"] {
        HabitEntry::SetsReps { sets, reps } => {
            assert_eq!(*sets, 3);
            assert_eq!(*reps, 15);
        }
        _ => panic!("pushups: ожидался SetsReps"),
    }
    match &loaded.morning_habits["stretching"] {
        HabitEntry::Boolean { completed } => assert!(*completed),
        _ => panic!("stretching: ожидался Boolean"),
    }
}

// --- A5: None-поля записываются как ~ (null), не опускаются ---

#[test]
fn a5_null_optional_fields_written_and_read() {
    let vault = make_vault();
    save_day(vault.path(), &make_minimal_day("2026-04-26")).unwrap();

    let loaded = read_day(vault.path(), "2026-04-26").unwrap().unwrap();
    assert!(loaded.wake_time.is_none(), "wake_time должен быть None");
    assert!(loaded.self_score.is_none(), "self_score должен быть None");

    let content = std::fs::read_to_string(
        vault.path().join("days/2026/04/2026-04-26.md"),
    )
    .unwrap();
    let yaml = extract_yaml(&content);
    assert!(yaml.contains("wake_time:"), "wake_time должен присутствовать в frontmatter");
    assert!(yaml.contains("self_score:"), "self_score должен присутствовать в frontmatter");
}

// --- A6: round-trip эквивалентность по всем полям ---

#[test]
fn a6_roundtrip_equivalence() {
    let vault = make_vault();
    let day = make_full_day();
    save_day(vault.path(), &day).unwrap();

    let loaded = read_day(vault.path(), "2026-04-26").unwrap().unwrap();

    assert_eq!(loaded.date, day.date);
    assert_eq!(loaded.day_of_week, day.day_of_week);
    assert_eq!(loaded.wake_time, day.wake_time);
    assert_eq!(loaded.self_score, day.self_score);
    assert_eq!(loaded.self_score_notes, day.self_score_notes);
    assert_eq!(loaded.processed_by_claude, day.processed_by_claude);
    assert_eq!(loaded.morning_habits.len(), day.morning_habits.len());
}

// --- A7: read несуществующего дня → None, не паника ---

#[test]
fn a7_read_nonexistent_date_returns_none() {
    let vault = make_vault();
    let result = read_day(vault.path(), "2026-04-26");
    assert!(result.is_ok(), "не должно быть Err");
    assert!(result.unwrap().is_none(), "должен вернуть None");
}

// --- A8: тело файла содержит русский заголовок ---

#[test]
fn a8_body_contains_russian_header() {
    let vault = make_vault();
    save_day(vault.path(), &make_minimal_day("2026-04-26")).unwrap();

    let content = std::fs::read_to_string(
        vault.path().join("days/2026/04/2026-04-26.md"),
    )
    .unwrap();
    assert!(
        content.contains("# Воскресенье, 26 апреля"),
        "тело должно содержать русский заголовок, получили:\n{}",
        content
    );
}

// --- A9: повторный save обновляет frontmatter, сохраняет тело (критичный тест) ---

#[test]
fn a9_update_preserves_user_body() {
    let vault = make_vault();
    let path = vault.path().join("days/2026/04/2026-04-26.md");

    let mut day = make_minimal_day("2026-04-26");
    day.self_score = Some(3);
    save_day(vault.path(), &day).unwrap();

    // Дописываем пользовательскую заметку в тело файла
    let existing = std::fs::read_to_string(&path).unwrap();
    std::fs::write(&path, format!("{}Произвольная заметка пользователя\n", existing)).unwrap();

    // Обновляем frontmatter
    day.self_score = Some(4);
    save_day(vault.path(), &day).unwrap();

    let final_content = std::fs::read_to_string(&path).unwrap();
    let yaml = extract_yaml(&final_content);
    let parsed: serde_yaml::Value = serde_yaml::from_str(&yaml).unwrap();

    assert_eq!(
        parsed["self_score"].as_u64().unwrap(), 4,
        "frontmatter должен содержать обновлённый балл"
    );
    assert!(
        final_content.contains("Произвольная заметка пользователя"),
        "пользовательская заметка должна сохраниться"
    );
    assert!(
        final_content.contains("# Воскресенье"),
        "заголовок тела должен сохраниться"
    );
}

// --- A10: байтовая идемпотентность (save → read → save) ---

#[test]
fn a10_byte_idempotency() {
    let vault = make_vault();
    let day = make_full_day();

    save_day(vault.path(), &day).unwrap();
    let bytes1 = std::fs::read(vault.path().join("days/2026/04/2026-04-26.md")).unwrap();

    let day2 = read_day(vault.path(), "2026-04-26").unwrap().unwrap();
    save_day(vault.path(), &day2).unwrap();
    let bytes2 = std::fs::read(vault.path().join("days/2026/04/2026-04-26.md")).unwrap();

    assert_eq!(bytes1, bytes2, "повторный save не должен изменять байты файла");
}

// --- A12: steps и sleep_hours round-trip ---

#[test]
fn a12_steps_sleep_hours_roundtrip() {
    let vault = make_vault();
    let day = make_full_day(); // steps: Some(8500), sleep_hours: Some(7.5)
    save_day(vault.path(), &day).unwrap();
    let loaded = read_day(vault.path(), "2026-04-26").unwrap().unwrap();
    assert_eq!(loaded.steps, Some(8500));
    assert_eq!(loaded.sleep_hours, Some(7.5));
}

// --- A13: read_days_range возвращает только существующие дни ---

#[test]
fn a13_read_days_range_skips_missing() {
    let vault = make_vault();
    save_day(vault.path(), &make_minimal_day("2026-05-01")).unwrap();
    save_day(vault.path(), &make_minimal_day("2026-05-03")).unwrap();

    let days = read_days_range(vault.path(), "2026-05-01", "2026-05-05").unwrap();
    assert_eq!(days.len(), 2);
    assert_eq!(days[0].date, "2026-05-01");
    assert_eq!(days[1].date, "2026-05-03");
}

// --- A14: read_day_body / save_day_body ---

#[test]
fn a14_body_roundtrip() {
    let vault = make_vault();
    save_day(vault.path(), &make_minimal_day("2026-05-10")).unwrap();

    // Тело пустое до записи
    assert!(read_day_body(vault.path(), "2026-05-10").unwrap().is_none());

    save_day_body(vault.path(), "2026-05-10", "Сегодня был хороший день.").unwrap();
    let body = read_day_body(vault.path(), "2026-05-10").unwrap().unwrap();
    assert_eq!(body, "Сегодня был хороший день.");

    // Заголовок и frontmatter не должны измениться
    let content = std::fs::read_to_string(
        vault.path().join("days/2026/05/2026-05-10.md"),
    ).unwrap();
    assert!(content.contains("# Воскресенье, 10 мая"), "заголовок должен сохраниться");
    assert!(content.contains("date:"), "frontmatter должен сохраниться");
}

// --- A15: save_day_body перезаписывает старый текст ---

#[test]
fn a15_body_overwrite() {
    let vault = make_vault();
    save_day(vault.path(), &make_minimal_day("2026-05-11")).unwrap();
    save_day_body(vault.path(), "2026-05-11", "Первая версия.").unwrap();
    save_day_body(vault.path(), "2026-05-11", "Вторая версия.").unwrap();

    let body = read_day_body(vault.path(), "2026-05-11").unwrap().unwrap();
    assert_eq!(body, "Вторая версия.");
    // Первой версии быть не должно
    let content = std::fs::read_to_string(
        vault.path().join("days/2026/05/2026-05-11.md"),
    ).unwrap();
    assert!(!content.contains("Первая версия."), "старый текст должен быть заменён");
}

// --- A16: transfer_task перемещает задачу между днями ---

fn make_task(id: &str, title: &str) -> Task {
    Task {
        id: id.to_string(),
        title: title.to_string(),
        goal_id: None,
        source: TaskSource::Manual,
        status: TaskStatus::Open,
        transferred_to: None,
        transferred_from: None,
        transfers: Vec::new(),
    }
}

#[test]
fn a16_transfer_task_moves_between_days() {
    use personal_dashboard_lib::day::transfer_task;
    let vault = make_vault();

    let mut from_day = make_minimal_day("2026-05-18");
    from_day.tasks.push(make_task("task-2026-05-18-001", "Сделать пробежку"));
    save_day(vault.path(), &from_day).unwrap();

    transfer_task(vault.path(), "task-2026-05-18-001", "2026-05-18", "2026-05-19").unwrap();

    let loaded_from = read_day(vault.path(), "2026-05-18").unwrap().unwrap();
    assert_eq!(loaded_from.tasks[0].status, TaskStatus::Transferred);
    assert_eq!(loaded_from.tasks[0].transferred_to, Some("2026-05-19".to_string()));

    let loaded_to = read_day(vault.path(), "2026-05-19").unwrap().unwrap();
    assert_eq!(loaded_to.tasks.len(), 1);
    assert_eq!(loaded_to.tasks[0].status, TaskStatus::Open);
    assert_eq!(loaded_to.tasks[0].transferred_from, Some("2026-05-18".to_string()));
    assert_eq!(loaded_to.tasks[0].title, "Сделать пробежку");
}

#[test]
fn a17_transfer_task_nonexistent_task_returns_error() {
    use personal_dashboard_lib::day::transfer_task;
    let vault = make_vault();
    let day = make_minimal_day("2026-05-18");
    save_day(vault.path(), &day).unwrap();

    let result = transfer_task(vault.path(), "nonexistent", "2026-05-18", "2026-05-19");
    assert!(result.is_err());
}

// --- T1/Шаг 5: list_all_tasks обходит весь vault/days ---
#[test]
fn a19_list_all_tasks_empty_vault_returns_empty() {
    use personal_dashboard_lib::day::list_all_tasks;
    let vault = make_vault();
    let result = list_all_tasks(vault.path()).unwrap();
    assert!(result.is_empty());
}

#[test]
fn a20_list_all_tasks_aggregates_across_days() {
    use personal_dashboard_lib::day::list_all_tasks;
    let vault = make_vault();

    // День 1: две задачи.
    let mut day1 = make_minimal_day("2026-05-18");
    day1.tasks.push(make_task("task-2026-05-18-001", "Прочитать главу"));
    day1.tasks.push(make_task("task-2026-05-18-002", "Сходить в зал"));
    save_day(vault.path(), &day1).unwrap();

    // День 2: одна задача.
    let mut day2 = make_minimal_day("2026-05-19");
    day2.tasks.push(make_task("task-2026-05-19-001", "Позвонить родителям"));
    save_day(vault.path(), &day2).unwrap();

    let all = list_all_tasks(vault.path()).unwrap();
    assert_eq!(all.len(), 3);
    // Дата проставляется на каждую задачу.
    let dates: Vec<&str> = all.iter().map(|t| t.date.as_str()).collect();
    assert!(dates.contains(&"2026-05-18"));
    assert!(dates.contains(&"2026-05-19"));
    let titles: Vec<&str> = all.iter().map(|t| t.task.title.as_str()).collect();
    assert!(titles.contains(&"Прочитать главу"));
    assert!(titles.contains(&"Сходить в зал"));
    assert!(titles.contains(&"Позвонить родителям"));
}

// --- T1/Шаг 3: история переносов накапливается в Task.transfers ---
#[test]
fn a18_transfer_task_chain_accumulates_transfers() {
    use personal_dashboard_lib::day::transfer_task;
    let vault = make_vault();

    // День 1: создаём задачу, сохраняем.
    let mut day1 = make_minimal_day("2026-05-18");
    day1.tasks.push(make_task("task-2026-05-18-001", "Прочитать главу"));
    save_day(vault.path(), &day1).unwrap();

    // Перенос 1: 18-е → 19-е (transfers должно стать [18]).
    transfer_task(vault.path(), "task-2026-05-18-001", "2026-05-18", "2026-05-19").unwrap();
    let day2 = read_day(vault.path(), "2026-05-19").unwrap().unwrap();
    let new_id_19 = day2.tasks[0].id.clone();
    assert_eq!(day2.tasks[0].transfers, vec!["2026-05-18".to_string()]);

    // Перенос 2: 19-е → 20-е (transfers должно стать [18, 19]).
    transfer_task(vault.path(), &new_id_19, "2026-05-19", "2026-05-20").unwrap();
    let day3 = read_day(vault.path(), "2026-05-20").unwrap().unwrap();
    let new_id_20 = day3.tasks[0].id.clone();
    assert_eq!(
        day3.tasks[0].transfers,
        vec!["2026-05-18".to_string(), "2026-05-19".to_string()]
    );

    // Перенос 3: 20-е → 21-е (transfers должно стать [18, 19, 20], len == 3).
    transfer_task(vault.path(), &new_id_20, "2026-05-20", "2026-05-21").unwrap();
    let day4 = read_day(vault.path(), "2026-05-21").unwrap().unwrap();
    assert_eq!(day4.tasks[0].transfers.len(), 3);
    assert_eq!(
        day4.tasks[0].transfers,
        vec!["2026-05-18".to_string(), "2026-05-19".to_string(), "2026-05-20".to_string()]
    );
}

// --- A11: все семь дней недели на русском ---

#[test]
fn a11_all_weekdays_in_russian() {
    let vault = make_vault();
    let cases = [
        ("2026-04-27", "понедельник"),
        ("2026-04-28", "вторник"),
        ("2026-04-29", "среда"),
        ("2026-04-30", "четверг"),
        ("2026-05-01", "пятница"),
        ("2026-05-02", "суббота"),
        ("2026-05-03", "воскресенье"),
    ];
    for (date, dow) in cases {
        let mut day = make_minimal_day(date);
        day.day_of_week = dow.to_string();
        save_day(vault.path(), &day).unwrap();

        let loaded = read_day(vault.path(), date).unwrap().unwrap();
        assert_eq!(loaded.day_of_week, dow, "неверный день недели для {}", date);
    }
}
