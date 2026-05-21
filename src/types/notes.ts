export interface FullNote {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  source: "manual" | "from_inbox" | "from_retro" | "from_daily_log";
  tags: string[];
  body: string;
  /** Относительный путь папки внутри vault/notes/. Пустая строка = корень. */
  folder: string;
  /** Тип объекта (T8). undefined = обычная заметка, "book"/"person"/"program" = объект. */
  note_type?: "book" | "person" | "program";
  /** ID цели, к которой привязана ретроспектива (T15). undefined = не ретроспектива. */
  goal_id?: string;
}

export type LinkType = "develops" | "contradicts" | "example";

export interface Connection {
  id: string;
  from_id: string;
  to_id: string;
  reason: string;
  created_at: string;
  created_by: "user" | "claude_suggested";
  /** Семантический тип связи (T7). undefined = не задан. */
  link_type?: LinkType;
}

export interface LinkCandidate {
  note: FullNote;
  score: number;
}
