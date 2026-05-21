interface ScaleSliderProps {
  value: number | null;
  onChange: (value: number) => void;
  descriptions: string[];
  rangeMin?: number;
  rangeMax?: number;
  label?: string;
}

export function ScaleSlider({
  value,
  onChange,
  descriptions,
  rangeMin = 1,
  rangeMax = 5,
  label,
}: ScaleSliderProps) {
  const current = value ?? rangeMin;
  const idx = current - rangeMin;
  const description = descriptions[idx] ?? "";

  return (
    <div className="space-y-3">
      {label && <p className="text-sm text-muted-foreground">{label}</p>}
      <div className="flex items-center gap-3">
        <span className="text-sm text-muted-foreground w-4 text-right">{rangeMin}</span>
        <input
          type="range"
          min={rangeMin}
          max={rangeMax}
          step={1}
          value={current}
          onChange={(e) => onChange(Number(e.target.value))}
          className="flex-1 accent-primary cursor-pointer"
        />
        <span className="text-sm text-muted-foreground w-4">{rangeMax}</span>
        <span className="text-lg font-semibold w-6 text-center">{current}</span>
      </div>
      <p
        key={current}
        className="text-sm text-foreground min-h-[1.25rem] animate-in fade-in duration-200"
      >
        {description}
      </p>
    </div>
  );
}
