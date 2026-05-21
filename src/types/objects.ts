export type BookStatus = "reading" | "finished" | "want";

export interface Exercise {
  name: string;
  sets?: number;
  reps?: number;
  duration_sec?: number;
}

export interface ProgramVersion {
  version: number;
  since: string;
  exercises: Exercise[];
}

export interface Person {
  id: string;
  name: string;
  how_met: string;
  birthday?: string;
  interests: string[];
  created_at: string;
  updated_at: string;
  interactions: string;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  status: BookStatus;
  progress_pages?: number;
  total_pages?: number;
  started_at?: string;
  finished_at?: string;
  created_at: string;
  updated_at: string;
  notes: string;
}

export interface TrainingProgram {
  id: string;
  name: string;
  current_version: number;
  versions: ProgramVersion[];
  created_at: string;
  updated_at: string;
  execution_log: string;
  /** Дни недели: "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun" */
  scheduled_days: string[];
}
