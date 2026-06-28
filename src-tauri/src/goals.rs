use std::fs;
use std::path::{Path, PathBuf};
use serde::{Deserialize, Serialize};
use crate::vault::VaultError;

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum GoalType {
    Numeric,
    Binary,
    HabitMetric,
    Qualitative,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum GoalStatus {
    Active,
    Achieved,
    Failed,
    Cancelled,
    Reopened,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct State {
    pub id: String,
    pub name: String,
    pub description: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Goal {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub state_id: Option<String>,
    pub goal_type: GoalType,
    pub unit: Option<String>,
    pub target_value: Option<f64>,
    pub current_value: Option<f64>,
    pub created_at: String,
    pub deadline: Option<String>,
    pub status: GoalStatus,
    pub next_retro: Option<String>,
    /// Интервал плановых обзоров в днях (T15). None = обзоры не запланированы.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub review_interval_days: Option<u32>,
}

fn default_true() -> bool { true }

/// Разбивает содержимое markdown-файла на (yaml_frontmatter, body).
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

/// Читает и парсит frontmatter из файла. Возвращает (T, body) или None при ошибке.
fn parse_file<T: for<'de> serde::Deserialize<'de>>(path: &Path) -> Option<(T, String)> {
    let content = fs::read_to_string(path).ok()?;
    let (yaml, body) = split_frontmatter(&content)?;
    let parsed: T = serde_yaml::from_str(&yaml).ok()?;
    Some((parsed, body))
}

// ─── States ────────────────────────────────────────────────────────────────

pub fn list_states(vault_path: &Path) -> Result<Vec<State>, VaultError> {
    let dir = vault_path.join("states");
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut states: Vec<State> = fs::read_dir(&dir)?
        .filter_map(|e| e.ok())
        .filter(|e| e.path().extension().and_then(|x| x.to_str()) == Some("md"))
        .filter_map(|e| parse_file::<State>(&e.path()).map(|(s, _)| s))
        .collect();
    states.sort_by(|a, b| a.created_at.cmp(&b.created_at));
    Ok(states)
}

pub fn save_state(vault_path: &Path, state: &State) -> Result<(), VaultError> {
    let dir = vault_path.join("states");
    fs::create_dir_all(&dir)?;
    let path = dir.join(format!("{}.md", state.id));

    let existing_body = if path.exists() {
        parse_file::<State>(&path).map(|(_, b)| b).unwrap_or_default()
    } else {
        String::new()
    };

    let yaml = serde_yaml::to_string(state)?;
    let content = if existing_body.trim().is_empty() {
        format!("---\n{}---\n", yaml)
    } else {
        format!("---\n{}---\n{}", yaml, existing_body)
    };
    fs::write(&path, content)?;
    Ok(())
}

// ─── Goals ─────────────────────────────────────────────────────────────────

fn goal_dir(vault_path: &Path, status: &GoalStatus) -> PathBuf {
    match status {
        GoalStatus::Active | GoalStatus::Reopened => vault_path.join("goals").join("active"),
        GoalStatus::Achieved  => vault_path.join("goals").join("archive").join("achieved"),
        GoalStatus::Failed    => vault_path.join("goals").join("archive").join("failed"),
        GoalStatus::Cancelled => vault_path.join("goals").join("archive").join("cancelled"),
    }
}

/// Находит файл цели по id, перебирая все возможные папки.
fn find_goal_file(vault_path: &Path, id: &str) -> Option<PathBuf> {
    let candidates = [
        vault_path.join("goals").join("active"),
        vault_path.join("goals").join("archive").join("achieved"),
        vault_path.join("goals").join("archive").join("failed"),
        vault_path.join("goals").join("archive").join("cancelled"),
    ];
    for dir in &candidates {
        let p = dir.join(format!("{}.md", id));
        if p.exists() {
            return Some(p);
        }
    }
    None
}

pub fn list_goals(vault_path: &Path, include_archived: bool) -> Result<Vec<Goal>, VaultError> {
    let mut dirs = vec![vault_path.join("goals").join("active")];
    if include_archived {
        dirs.push(vault_path.join("goals").join("archive").join("achieved"));
        dirs.push(vault_path.join("goals").join("archive").join("failed"));
        dirs.push(vault_path.join("goals").join("archive").join("cancelled"));
    }
    let mut goals: Vec<Goal> = dirs.iter()
        .filter(|d| d.exists())
        .flat_map(|d| {
            fs::read_dir(d).into_iter().flatten()
                .filter_map(|e| e.ok())
                .filter(|e| e.path().extension().and_then(|x| x.to_str()) == Some("md"))
                .filter_map(|e| parse_file::<Goal>(&e.path()).map(|(g, _)| g))
        })
        .collect();
    goals.sort_by(|a, b| a.created_at.cmp(&b.created_at));
    Ok(goals)
}

pub fn save_goal(vault_path: &Path, goal: &Goal) -> Result<(), VaultError> {
    let target_dir = goal_dir(vault_path, &goal.status);
    fs::create_dir_all(&target_dir)?;
    let target_path = target_dir.join(format!("{}.md", goal.id));

    let existing_body = if let Some(current_path) = find_goal_file(vault_path, &goal.id) {
        let body = parse_file::<Goal>(&current_path)
            .map(|(_, b)| b)
            .unwrap_or_default();
        if current_path != target_path {
            fs::remove_file(&current_path)?;
        }
        body
    } else {
        String::new()
    };

    let body = if existing_body.trim().is_empty() {
        "\n## Ретроспективы\n\n(пусто до первой ретроспективы)\n".to_string()
    } else {
        existing_body
    };

    let yaml = serde_yaml::to_string(goal)?;
    let content = format!("---\n{}---\n{}", yaml, body);
    fs::write(&target_path, content)?;
    Ok(())
}

/// Меняет статус цели и перемещает файл в нужную папку.
pub fn update_goal_status(vault_path: &Path, id: &str, status: GoalStatus) -> Result<(), VaultError> {
    let current_path = find_goal_file(vault_path, id)
        .ok_or_else(|| VaultError::InvalidFormat(format!("цель '{}' не найдена", id)))?;
    let content = fs::read_to_string(&current_path)?;
    let (mut goal, body) = split_frontmatter(&content)
        .and_then(|(yaml, body)| {
            serde_yaml::from_str::<Goal>(&yaml).ok().map(|g| (g, body))
        })
        .ok_or_else(|| VaultError::InvalidFormat(format!("неверный формат файла цели '{}'", id)))?;

    goal.status = status;
    let target_dir = goal_dir(vault_path, &goal.status);
    fs::create_dir_all(&target_dir)?;
    let target_path = target_dir.join(format!("{}.md", id));

    let yaml = serde_yaml::to_string(&goal)?;
    let new_content = format!("---\n{}---\n{}", yaml, body);
    fs::write(&target_path, new_content)?;

    if current_path != target_path {
        fs::remove_file(&current_path)?;
    }
    Ok(())
}

// ─── Tests ─────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;
    use crate::vault::init_vault;

    fn setup() -> TempDir {
        let dir = TempDir::new().unwrap();
        init_vault(dir.path()).unwrap();
        dir
    }

    fn make_state(id: &str) -> State {
        State {
            id: id.to_string(),
            name: format!("Состояние {}", id),
            description: "Описание".to_string(),
            enabled: true,
            created_at: "2026-05-18".to_string(),
        }
    }

    fn make_goal(id: &str, state_id: &str, status: GoalStatus) -> Goal {
        Goal {
            id: id.to_string(),
            name: format!("Цель {}", id),
            description: "Описание цели".to_string(),
            state_id: Some(state_id.to_string()),
            goal_type: GoalType::Numeric,
            unit: Some("км".to_string()),
            target_value: Some(5.0),
            current_value: Some(0.0),
            created_at: "2026-05-18".to_string(),
            deadline: Some("2026-08-01".to_string()),
            status,
            next_retro: None,
            review_interval_days: None,
        }
    }

    #[test]
    fn state_save_and_list() {
        let tmp = setup();
        let state = make_state("health");
        save_state(tmp.path(), &state).unwrap();

        let states = list_states(tmp.path()).unwrap();
        assert_eq!(states.len(), 1);
        assert_eq!(states[0].id, "health");
        assert_eq!(states[0].name, "Состояние health");
        assert!(states[0].enabled);
    }

    #[test]
    fn state_update_preserves_enabled_false() {
        let tmp = setup();
        let mut state = make_state("finance");
        save_state(tmp.path(), &state).unwrap();

        state.enabled = false;
        save_state(tmp.path(), &state).unwrap();

        let states = list_states(tmp.path()).unwrap();
        assert_eq!(states.len(), 1);
        assert!(!states[0].enabled);
    }

    #[test]
    fn state_empty_vault_returns_empty() {
        let tmp = setup();
        let states = list_states(tmp.path()).unwrap();
        assert!(states.is_empty());
    }

    #[test]
    fn goal_save_and_list_active() {
        let tmp = setup();
        let goal = make_goal("goal-001", "health", GoalStatus::Active);
        save_goal(tmp.path(), &goal).unwrap();

        let goals = list_goals(tmp.path(), false).unwrap();
        assert_eq!(goals.len(), 1);
        assert_eq!(goals[0].id, "goal-001");
        assert_eq!(goals[0].status, GoalStatus::Active);
    }

    #[test]
    fn goal_update_status_moves_file() {
        let tmp = setup();
        let goal = make_goal("goal-002", "health", GoalStatus::Active);
        save_goal(tmp.path(), &goal).unwrap();

        // файл активной цели существует
        let active_path = tmp.path().join("goals").join("active").join("goal-002.md");
        assert!(active_path.exists());

        // меняем статус на achieved
        update_goal_status(tmp.path(), "goal-002", GoalStatus::Achieved).unwrap();

        // файл переехал в archive/achieved
        let achieved_path = tmp.path().join("goals").join("archive").join("achieved").join("goal-002.md");
        assert!(achieved_path.exists());
        assert!(!active_path.exists());

        // список активных пуст, архив содержит цель
        let active_goals = list_goals(tmp.path(), false).unwrap();
        assert!(active_goals.is_empty());
        let all_goals = list_goals(tmp.path(), true).unwrap();
        assert_eq!(all_goals.len(), 1);
        assert_eq!(all_goals[0].status, GoalStatus::Achieved);
    }

    #[test]
    fn goal_update_status_preserves_body() {
        let tmp = setup();
        let goal = make_goal("goal-003", "health", GoalStatus::Active);
        save_goal(tmp.path(), &goal).unwrap();

        update_goal_status(tmp.path(), "goal-003", GoalStatus::Failed).unwrap();

        let failed_path = tmp.path().join("goals").join("archive").join("failed").join("goal-003.md");
        let content = fs::read_to_string(&failed_path).unwrap();
        assert!(content.contains("Ретроспективы"));
    }

    #[test]
    fn goal_update_status_nonexistent_returns_error() {
        let tmp = setup();
        let result = update_goal_status(tmp.path(), "nonexistent", GoalStatus::Achieved);
        assert!(result.is_err());
    }

    #[test]
    fn goal_save_updates_current_value() {
        let tmp = setup();
        let mut goal = make_goal("goal-004", "health", GoalStatus::Active);
        save_goal(tmp.path(), &goal).unwrap();

        goal.current_value = Some(3.5);
        save_goal(tmp.path(), &goal).unwrap();

        let goals = list_goals(tmp.path(), false).unwrap();
        assert_eq!(goals[0].current_value, Some(3.5));
    }
}
