use std::collections::{HashMap, HashSet};
use std::path::Path;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GraphNode {
    pub id: String,
    pub label: String,
    /// "note" | "book" | "person" | "program" | "retro"
    pub node_type: String,
    pub folder: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GraphLink {
    pub source: String,
    pub target: String,
    /// "wikilink" | "semantic"
    pub kind: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GraphData {
    pub nodes: Vec<GraphNode>,
    pub links: Vec<GraphLink>,
}

pub fn get_graph_data(vault_path: &Path) -> Result<GraphData, String> {
    let notes = crate::notes::list_notes(vault_path)
        .map_err(|e| e.to_string())?;

    // Строим два индекса для разрешения wikilinks:
    // title (lowercase) → id  и  id → node_type
    let mut title_to_id: HashMap<String, String> = HashMap::new();
    let mut id_set: HashSet<String> = HashSet::new();

    for note in &notes {
        title_to_id.insert(note.title.to_lowercase(), note.id.clone());
        id_set.insert(note.id.clone());
    }

    // Узлы
    let nodes: Vec<GraphNode> = notes.iter().map(|n| {
        let node_type = if n.goal_id.is_some() {
            "retro".to_string()
        } else {
            n.note_type.clone().unwrap_or_else(|| "note".to_string())
        };
        GraphNode {
            id: n.id.clone(),
            label: n.title.clone(),
            node_type,
            folder: n.folder.clone(),
        }
    }).collect();

    let mut links: Vec<GraphLink> = Vec::new();
    let mut seen_links: HashSet<(String, String)> = HashSet::new();

    // Рёбра 1: wikilinks из тел заметок
    for note in &notes {
        let wikilinks = crate::notes::parse_wikilinks(&note.body);
        for target_name in wikilinks {
            if let Some(target_id) = title_to_id.get(&target_name.to_lowercase()) {
                if target_id == &note.id { continue; } // самоссылка
                let key = if note.id < *target_id {
                    (note.id.clone(), target_id.clone())
                } else {
                    (target_id.clone(), note.id.clone())
                };
                if seen_links.insert(key) {
                    links.push(GraphLink {
                        source: note.id.clone(),
                        target: target_id.clone(),
                        kind: "wikilink".to_string(),
                    });
                }
            }
        }
    }

    // Рёбра 2: семантические связи из БД
    let connections = crate::notes::list_all_connections(vault_path)
        .unwrap_or_default();

    for conn in &connections {
        if !id_set.contains(&conn.from_id) || !id_set.contains(&conn.to_id) {
            continue; // одна из вершин не существует
        }
        let key = if conn.from_id < conn.to_id {
            (conn.from_id.clone(), conn.to_id.clone())
        } else {
            (conn.to_id.clone(), conn.from_id.clone())
        };
        if seen_links.insert(key) {
            links.push(GraphLink {
                source: conn.from_id.clone(),
                target: conn.to_id.clone(),
                kind: "semantic".to_string(),
            });
        }
    }

    Ok(GraphData { nodes, links })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;
    use crate::vault::init_vault;
    use crate::notes::{FullNote, Connection, save_full_note, save_connection, save_retro_note};

    fn setup() -> TempDir {
        let dir = TempDir::new().unwrap();
        init_vault(dir.path()).unwrap();
        dir
    }

    fn make_note(id: &str, title: &str, body: &str) -> FullNote {
        FullNote {
            id: id.to_string(),
            title: title.to_string(),
            created_at: "2026-05-21T10:00:00".to_string(),
            updated_at: "2026-05-21T10:00:00".to_string(),
            source: "manual".to_string(),
            tags: vec![],
            body: body.to_string(),
            folder: String::new(),
            note_type: None,
            goal_id: None,
        }
    }

    #[test]
    fn empty_vault_returns_empty_graph() {
        let tmp = setup();
        let data = get_graph_data(tmp.path()).unwrap();
        assert!(data.nodes.is_empty());
        assert!(data.links.is_empty());
    }

    #[test]
    fn wikilinks_in_body_become_edges() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note("n1", "Альфа", "ссылка на [[Бета]]")).unwrap();
        save_full_note(tmp.path(), &make_note("n2", "Бета", "обычный текст")).unwrap();

        let data = get_graph_data(tmp.path()).unwrap();
        assert_eq!(data.nodes.len(), 2);
        assert_eq!(data.links.len(), 1);
        let link = &data.links[0];
        assert_eq!(link.kind, "wikilink");
        let endpoints = (link.source.as_str(), link.target.as_str());
        assert!(endpoints == ("n1", "n2") || endpoints == ("n2", "n1"));
    }

    #[test]
    fn wikilink_resolution_is_case_insensitive() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note("n1", "Альфа", "ссылка [[бЕта]]")).unwrap();
        save_full_note(tmp.path(), &make_note("n2", "Бета", "")).unwrap();

        let data = get_graph_data(tmp.path()).unwrap();
        assert_eq!(data.links.len(), 1);
    }

    #[test]
    fn wikilink_to_nonexistent_note_is_dropped() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note("n1", "Альфа", "ссылка [[Несуществующая]]")).unwrap();
        let data = get_graph_data(tmp.path()).unwrap();
        assert_eq!(data.nodes.len(), 1);
        assert!(data.links.is_empty());
    }

    #[test]
    fn self_wikilink_is_dropped() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note("n1", "Альфа", "ссылка на [[Альфа]]")).unwrap();
        let data = get_graph_data(tmp.path()).unwrap();
        assert!(data.links.is_empty());
    }

    #[test]
    fn mutual_wikilinks_dedupe_to_single_edge() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note("n1", "Альфа", "ссылка [[Бета]]")).unwrap();
        save_full_note(tmp.path(), &make_note("n2", "Бета",  "ссылка [[Альфа]]")).unwrap();
        let data = get_graph_data(tmp.path()).unwrap();
        assert_eq!(data.links.len(), 1);
    }

    #[test]
    fn retro_notes_are_typed_as_retro() {
        let tmp = setup();
        save_retro_note(tmp.path(), "goal-a", "Бег", "2026-05-21", "Бегал").unwrap();
        let data = get_graph_data(tmp.path()).unwrap();
        let retro_node = data.nodes.iter().find(|n| n.node_type == "retro");
        assert!(retro_node.is_some(), "ретро должен иметь node_type=retro");
    }

    #[test]
    fn semantic_connections_become_edges() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note("n1", "А", "")).unwrap();
        save_full_note(tmp.path(), &make_note("n2", "Б", "")).unwrap();

        let conn = Connection {
            id: "c1".to_string(),
            from_id: "n1".to_string(),
            to_id: "n2".to_string(),
            reason: "похожие".to_string(),
            created_at: "2026-05-21T10:00:00".to_string(),
            created_by: "user".to_string(),
            link_type: None,
        };
        save_connection(tmp.path(), &conn).unwrap();

        let data = get_graph_data(tmp.path()).unwrap();
        assert_eq!(data.links.len(), 1);
        assert_eq!(data.links[0].kind, "semantic");
    }

    #[test]
    fn semantic_connection_to_missing_note_is_dropped() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note("n1", "А", "")).unwrap();
        // n2 не создан — связь должна быть отфильтрована
        let conn = Connection {
            id: "c1".to_string(),
            from_id: "n1".to_string(),
            to_id: "ghost".to_string(),
            reason: String::new(),
            created_at: "2026-05-21T10:00:00".to_string(),
            created_by: "user".to_string(),
            link_type: None,
        };
        save_connection(tmp.path(), &conn).unwrap();
        let data = get_graph_data(tmp.path()).unwrap();
        assert!(data.links.is_empty());
    }

    #[test]
    fn wikilink_and_semantic_same_pair_dedupe() {
        let tmp = setup();
        save_full_note(tmp.path(), &make_note("n1", "А", "ссылка [[Б]]")).unwrap();
        save_full_note(tmp.path(), &make_note("n2", "Б", "")).unwrap();
        let conn = Connection {
            id: "c1".to_string(),
            from_id: "n1".to_string(),
            to_id: "n2".to_string(),
            reason: String::new(),
            created_at: "2026-05-21T10:00:00".to_string(),
            created_by: "user".to_string(),
            link_type: None,
        };
        save_connection(tmp.path(), &conn).unwrap();

        let data = get_graph_data(tmp.path()).unwrap();
        // Одна и та же пара (n1,n2) — должна быть только одна связь,
        // wikilink выигрывает (вставляется раньше).
        assert_eq!(data.links.len(), 1);
        assert_eq!(data.links[0].kind, "wikilink");
    }
}
