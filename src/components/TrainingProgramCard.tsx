import type { TrainingProgram } from "@/types/objects";

interface TrainingProgramCardProps {
  program: TrainingProgram;
  selected: boolean;
  onClick: () => void;
}

function lastExecutionDate(log: string): string {
  const match = log.match(/\*\*(\d{4}-\d{2}-\d{2})\*\*/);
  return match ? match[1] : "Ещё не выполнялась";
}

export function TrainingProgramCard({ program, selected, onClick }: TrainingProgramCardProps) {
  const lastDate = lastExecutionDate(program.execution_log);

  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "w-full text-left rounded-lg p-3 transition-colors space-y-1.5 border",
        selected
          ? "bg-accent border-primary/40"
          : "bg-card border-border hover:bg-accent/40",
      ].join(" ")}
    >
      <div className="font-semibold text-foreground leading-snug text-sm">{program.name}</div>
      <div className="flex items-center gap-2">
        <span className="text-[11px] bg-muted text-muted-foreground rounded px-1.5 py-0.5">
          Версия {program.current_version}
        </span>
      </div>
      <div className="text-xs text-muted-foreground">{lastDate}</div>
    </button>
  );
}
