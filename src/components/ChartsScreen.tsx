import { useEffect } from "react";
import { useDayStore } from "@/store/dayStore";
import { HabitHeatmap } from "@/components/HabitHeatmap";

function getTodayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

function addDaysIso(iso: string, n: number) {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

const MONTHS_SHORT = ["янв","фев","мар","апр","май","июн","июл","авг","сен","окт","ноя","дек"];

function formatAxisLabel(isoDate: string) {
  const d = new Date(isoDate + "T00:00:00");
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}

// Minimal SVG line chart — no external dep
function ScoreChart({ dates, scores }: { dates: string[]; scores: (number | null)[] }) {
  const W = 320, H = 80, PAD = { top: 8, right: 8, bottom: 20, left: 24 };
  const innerW = W - PAD.left - PAD.right;
  const innerH = H - PAD.top - PAD.bottom;
  const n = dates.length;
  if (n === 0) return <p className="text-sm text-muted-foreground">Нет данных</p>;

  const xOf = (i: number) => PAD.left + (i / Math.max(n - 1, 1)) * innerW;
  const yOf = (v: number) => PAD.top + innerH - ((v - 1) / 4) * innerH;

  // Build path segments — break on null
  const segments: string[][] = [];
  let cur: string[] = [];
  for (let i = 0; i < n; i++) {
    const s = scores[i];
    if (s === null) {
      if (cur.length) { segments.push(cur); cur = []; }
    } else {
      cur.push(`${i === 0 || scores[i-1] === null ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(s).toFixed(1)}`);
    }
  }
  if (cur.length) segments.push(cur);

  // Y-axis ticks
  const yTicks = [1, 2, 3, 4, 5];
  // X-axis: show first and last
  const xLabels = [{ i: 0, label: formatAxisLabel(dates[0]) }, { i: n-1, label: formatAxisLabel(dates[n-1]) }];

  return (
    <svg width={W} height={H} className="w-full max-w-sm overflow-visible">
      {/* Y grid */}
      {yTicks.map((v) => (
        <g key={v}>
          <line x1={PAD.left} y1={yOf(v)} x2={PAD.left + innerW} y2={yOf(v)} stroke="currentColor" strokeOpacity={0.1} />
          <text x={PAD.left - 4} y={yOf(v)} textAnchor="end" dominantBaseline="middle" fontSize={9} fill="currentColor" opacity={0.5}>{v}</text>
        </g>
      ))}
      {/* X labels */}
      {xLabels.map(({ i, label }) => (
        <text key={i} x={xOf(i)} y={H - 4} textAnchor={i === 0 ? "start" : "end"} fontSize={9} fill="currentColor" opacity={0.5}>{label}</text>
      ))}
      {/* Lines */}
      {segments.map((seg, idx) => (
        <path key={idx} d={seg.join(" ")} fill="none" stroke="var(--color-primary)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      ))}
      {/* Dots */}
      {dates.map((_, i) => {
        const s = scores[i];
        if (s === null) return null;
        return <circle key={i} cx={xOf(i)} cy={yOf(s)} r={3} fill="var(--color-primary)" />;
      })}
    </svg>
  );
}

export function ChartsScreen() {
  const { chartDays, chartLoaded, loadCharts, habitConfig } = useDayStore();

  useEffect(() => {
    if (!chartLoaded) loadCharts();
  }, [chartLoaded, loadCharts]);

  const today = getTodayIso();
  const dates60: string[] = [];
  for (let i = 59; i >= 0; i--) dates60.push(addDaysIso(today, -i));

  const dates30 = dates60.slice(-30);

  const dayMap: Record<string, (typeof chartDays)[0]> = {};
  for (const d of chartDays) dayMap[d.date] = d;

  const scores = dates30.map((date) => dayMap[date]?.self_score ?? null);

  return (
    <div className="max-w-md mx-auto px-4 py-8 space-y-10">

      {/* Самооценка */}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Самооценка (30 дней)</h2>
        <ScoreChart dates={dates30} scores={scores} />
      </section>

      {/* Heatmap привычек */}
      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Привычки за 60 дней</h2>
        {habitConfig ? (
          <div className="space-y-4">
            {habitConfig.morning_habits.map((habit) => (
              <HabitHeatmap
                key={habit.id}
                habitId={habit.id}
                habitName={habit.name}
                habitIcon={habit.icon}
                days={chartDays}
                dates={dates60}
              />
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Загрузка…</p>
        )}
      </section>

    </div>
  );
}
