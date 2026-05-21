export interface InboxItem {
  id: string;
  text: string;
  created_at: string;
  processed: boolean;
}

export interface Note {
  id: string;
  title: string;
  created_at: string;
  source: string;
  body: string;
}

export type ClaudeAction = "task" | "note" | "delete" | "keep";

export interface ClaudeProposal {
  action: ClaudeAction;
  task_title?: string;
  goal_id?: string | null;
  note_title?: string;
  reason: string;
}
