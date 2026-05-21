import { useEffect, useState } from "react";
import { getDetectiveInsights, runPatternDetective } from "@/lib/tauri-api";
import type { DetectiveCache, InsightRefKind } from "@/types/detective";
import { DetectiveInsightCard } from "@/components/DetectiveInsightCard";

interface Props {
  onNavigate?: (kind: InsightRefKind, id: string) => void;
  autoRun?: boolean;
  isWeeklyReview?: boolean;
}

function formatTimestamp(iso: string): string {
  try {
    const d = new Date(iso);
    const today = new Date();
    const isToday =
      d.getDate() === today.getDate() &&
      d.getMonth() === today.getMonth() &&
      d.getFullYear() === today.getFullYear();
    const time = d.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
    if (isToday) return `сегодня ${time}`;
    return `${d.toLocaleDateString("ru-RU", { day: "numeric", month: "short" })} ${time}`;
  } catch {
    return iso;
  }
}

export function DetectivePanel({ onNavigate, autoRun = false, isWeeklyReview = false }: Props) {
  const [cache, setCache] = useState<DetectiveCache | null | undefined>(undefined);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (autoRun) {
      // При автозапуске сразу запускаем полный анализ (он же обновит кэш)
      handleRefresh();
    } else {
      // Загружаем только кэш — быстро, без LLM-вызова
      getDetectiveInsights()
        .then((result) => setCache(result))
        .catch(() => setCache(null));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleRefresh() {
    setLoading(true);
    setError(null);
    try {
      const result = await runPatternDetective();
      setCache(result);
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="space-y-3">
      {/* Заголовок */}
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium text-foreground">🔍 Детектив</p>
        <div className="flex items-center gap-3">
          {isWeeklyReview && cache && (
            <span className="text-xs font-semibold text-amber-700 bg-amber-100 rounded px-1.5 py-0.5 whitespace-nowrap">
              ★ Еженедельный обзор — {formatTimestamp(cache.analyzed_at)}
            </span>
          )}
          {!isWeeklyReview && cache && (
            <div className="flex items-center gap-1.5">
              {cache.llm_used && (
                <span className="text-[10px] font-semibold rounded px-1 py-0.5 bg-primary/10 text-primary">
                  AI
                </span>
              )}
              <span className="text-xs text-muted-foreground">
                {formatTimestamp(cache.analyzed_at)}
              </span>
            </div>
          )}
          <button
            type="button"
            onClick={handleRefresh}
            disabled={loading}
            title="Обновить анализ"
            className="text-muted-foreground hover:text-foreground transition-colors disabled:opacity-40"
          >
            {loading ? (
              <span className="inline-block animate-spin text-sm">↻</span>
            ) : (
              <span className="text-sm">↻</span>
            )}
          </button>
        </div>
      </div>

      {/* Ошибка */}
      {error && (
        <div className="rounded-lg border border-destructive bg-destructive/10 px-4 py-3">
          <p className="text-sm text-destructive">Ошибка анализа: {error}</p>
        </div>
      )}

      {/* Состояние: анализ выполняется */}
      {loading && (
        <p className="text-sm text-muted-foreground">Анализирую…</p>
      )}

      {/* Состояние: ещё не загружен кэш */}
      {cache === undefined && !loading && !error && (
        <p className="text-sm text-muted-foreground">Загрузка…</p>
      )}

      {/* Состояние: кэш пустой (анализ не запускался) */}
      {cache === null && !loading && !error && (
        <div className="rounded-lg border border-dashed border-border px-4 py-4 text-center space-y-2">
          <p className="text-sm text-muted-foreground">
            Анализ ещё не запускался.
          </p>
          <button
            type="button"
            onClick={handleRefresh}
            className="text-sm text-primary hover:underline"
          >
            Запустить
          </button>
        </div>
      )}

      {/* Состояние: нет инсайтов */}
      {cache !== null && cache !== undefined && cache.insights.length === 0 && !loading && (
        <p className="text-sm text-muted-foreground">
          Нет инсайтов за последние {cache.days_analyzed} дней.
        </p>
      )}

      {/* Инсайты */}
      {cache !== null && cache !== undefined && cache.insights.length > 0 && (
        <div className="space-y-2">
          {cache.insights.map((insight, idx) => (
            <DetectiveInsightCard
              key={idx}
              insight={insight}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      )}
    </section>
  );
}
