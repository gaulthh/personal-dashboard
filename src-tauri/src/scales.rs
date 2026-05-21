use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use serde::{Deserialize, Serialize};
use crate::vault::VaultError;

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ScaleSlot {
    Morning,
    Evening,
    OnDemand,
}

impl Default for ScaleSlot {
    fn default() -> Self { ScaleSlot::Morning }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct Scale {
    pub id: String,
    pub name: String,
    #[serde(default = "default_range_min")]
    pub range_min: i32,
    #[serde(default = "default_range_max")]
    pub range_max: i32,
    #[serde(default)]
    pub criteria: BTreeMap<String, String>,
    pub state_id: Option<String>,
    #[serde(default)]
    pub slot: ScaleSlot,
    #[serde(default = "default_true")]
    pub active: bool,
}

fn default_range_min() -> i32 { 1 }
fn default_range_max() -> i32 { 5 }
fn default_true() -> bool { true }

#[derive(Debug, Serialize, Deserialize)]
struct ScaleFrontmatter {
    #[serde(rename = "type", default)]
    pub doc_type: String,
    pub name: String,
    #[serde(default = "default_range_min")]
    pub range_min: i32,
    #[serde(default = "default_range_max")]
    pub range_max: i32,
    #[serde(default)]
    pub criteria: BTreeMap<String, String>,
    pub state_id: Option<String>,
    #[serde(default)]
    pub slot: ScaleSlot,
    #[serde(default = "default_true")]
    pub active: bool,
}

fn scales_dir(vault_path: &Path) -> PathBuf {
    vault_path.join("scales")
}

fn scale_path(vault_path: &Path, id: &str) -> PathBuf {
    scales_dir(vault_path).join(format!("{id}.md"))
}

fn split_fm(content: &str) -> Option<(String, String)> {
    let mut lines = content.lines();
    if lines.next()?.trim() != "---" { return None; }
    let mut yaml: Vec<&str> = Vec::new();
    let mut body: Vec<&str> = Vec::new();
    let mut in_body = false;
    for line in lines {
        if !in_body && line.trim() == "---" { in_body = true; }
        else if in_body { body.push(line); }
        else { yaml.push(line); }
    }
    if !in_body { return None; }
    Some((yaml.join("\n"), body.join("\n")))
}

fn parse_scale(path: &Path, id: &str) -> Option<Scale> {
    let content = fs::read_to_string(path).ok()?;
    let (yaml, _) = split_fm(&content)?;
    let fm: ScaleFrontmatter = serde_yaml::from_str(&yaml).ok()?;
    Some(Scale {
        id: id.to_string(),
        name: fm.name,
        range_min: fm.range_min,
        range_max: fm.range_max,
        criteria: fm.criteria,
        state_id: fm.state_id,
        slot: fm.slot,
        active: fm.active,
    })
}

fn scale_to_file(scale: &Scale) -> Result<String, VaultError> {
    let fm = ScaleFrontmatter {
        doc_type: "scale".into(),
        name: scale.name.clone(),
        range_min: scale.range_min,
        range_max: scale.range_max,
        criteria: scale.criteria.clone(),
        state_id: scale.state_id.clone(),
        slot: scale.slot.clone(),
        active: scale.active,
    };
    let yaml = serde_yaml::to_string(&fm)?;
    Ok(format!("---\n{yaml}---\n"))
}

pub fn list_scales(vault_path: &Path) -> Result<Vec<Scale>, VaultError> {
    let dir = scales_dir(vault_path);
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut scales: Vec<Scale> = Vec::new();
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) != Some("md") { continue; }
        let id = path.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
        if let Some(scale) = parse_scale(&path, &id) {
            scales.push(scale);
        }
    }
    scales.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(scales)
}

pub fn save_scale(vault_path: &Path, scale: &Scale) -> Result<(), VaultError> {
    let dir = scales_dir(vault_path);
    fs::create_dir_all(&dir)?;
    let content = scale_to_file(scale)?;
    fs::write(scale_path(vault_path, &scale.id), content)?;
    Ok(())
}

pub fn delete_scale(vault_path: &Path, id: &str) -> Result<(), VaultError> {
    let path = scale_path(vault_path, id);
    if path.exists() {
        fs::remove_file(path)?;
    }
    Ok(())
}

/// Создаёт дефолтную шкалу «Самочувствие» при первом запуске vault.
/// Не перезаписывает если уже существует.
pub fn init_default_scales(vault_path: &Path) -> Result<(), VaultError> {
    let dir = scales_dir(vault_path);
    fs::create_dir_all(&dir)?;
    let wellbeing_path = scale_path(vault_path, "wellbeing");
    if !wellbeing_path.exists() {
        let mut criteria = BTreeMap::new();
        criteria.insert("1".into(), "💀 Труп. Едва встал. Всё болит / тревога / разбит.".into());
        criteria.insert("2".into(), "😣 Тяжело. Не выспался, настроение ниже плинтуса.".into());
        criteria.insert("3".into(), "😐 Средне. Не очень, но день начинать можно.".into());
        criteria.insert("4".into(), "🙂 Хорошо. Выспался, бодр, в строю.".into());
        criteria.insert("5".into(), "🚀 Идеально. Энергия, ясность, давайте день.".into());
        let scale = Scale {
            id: "wellbeing".into(),
            name: "Самочувствие".into(),
            range_min: 1,
            range_max: 5,
            criteria,
            state_id: None,
            slot: ScaleSlot::Morning,
            active: true,
        };
        save_scale(vault_path, &scale)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn scale_save_and_list() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        let mut criteria = BTreeMap::new();
        criteria.insert("1".into(), "Плохо".into());
        criteria.insert("5".into(), "Отлично".into());
        let scale = Scale {
            id: "energy".into(),
            name: "Энергия".into(),
            range_min: 1,
            range_max: 5,
            criteria,
            state_id: Some("health".into()),
            slot: ScaleSlot::OnDemand,
            active: true,
        };
        save_scale(vault, &scale).unwrap();
        let list = list_scales(vault).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].name, "Энергия");
        assert_eq!(list[0].slot, ScaleSlot::OnDemand);
        assert_eq!(list[0].state_id.as_deref(), Some("health"));
        assert_eq!(list[0].criteria.get("1").map(|s| s.as_str()), Some("Плохо"));
    }

    #[test]
    fn scale_delete() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        let scale = Scale {
            id: "test".into(),
            name: "Тест".into(),
            range_min: 1,
            range_max: 5,
            criteria: BTreeMap::new(),
            state_id: None,
            slot: ScaleSlot::Morning,
            active: true,
        };
        save_scale(vault, &scale).unwrap();
        assert_eq!(list_scales(vault).unwrap().len(), 1);
        delete_scale(vault, "test").unwrap();
        assert_eq!(list_scales(vault).unwrap().len(), 0);
    }

    #[test]
    fn init_default_creates_wellbeing() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        init_default_scales(vault).unwrap();
        let list = list_scales(vault).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, "wellbeing");
        assert_eq!(list[0].slot, ScaleSlot::Morning);
        assert_eq!(list[0].criteria.len(), 5);
    }

    #[test]
    fn init_default_idempotent() {
        let dir = TempDir::new().unwrap();
        let vault = dir.path();
        init_default_scales(vault).unwrap();
        init_default_scales(vault).unwrap(); // второй раз не перезаписывает
        assert_eq!(list_scales(vault).unwrap().len(), 1);
    }
}
