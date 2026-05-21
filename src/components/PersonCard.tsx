import type { Person } from "@/types/objects";

interface PersonCardProps {
  person: Person;
  selected: boolean;
  onClick: () => void;
}

export function PersonCard({ person, selected, onClick }: PersonCardProps) {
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
      <div className="font-semibold text-foreground leading-snug">{person.name}</div>
      {person.how_met && (
        <div className="text-xs text-muted-foreground">{person.how_met}</div>
      )}
      {person.interests.length > 0 && (
        <div className="flex flex-wrap gap-1 pt-0.5">
          {person.interests.map((interest) => (
            <span
              key={interest}
              className="text-[11px] bg-muted text-muted-foreground rounded px-1.5 py-0.5"
            >
              {interest}
            </span>
          ))}
        </div>
      )}
    </button>
  );
}
