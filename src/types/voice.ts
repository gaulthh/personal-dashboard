export type RecorderState = "idle" | "recording" | "transcribing" | "done" | "error";

export interface ParseSuggestion {
  type: "frontmatter_update" | "note_candidate" | "inbox_candidate";
  label: string;
  value: string;
  accepted: boolean;
}

export interface DayParseResult {
  frontmatter_updates: ParseSuggestion[];
  note_candidates: ParseSuggestion[];
  inbox_candidates: ParseSuggestion[];
}
