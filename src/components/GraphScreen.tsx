import { useEffect, useRef, useState, useCallback } from "react";
import ForceGraph2D from "react-force-graph-2d";
import { getGraphData } from "@/lib/tauri-api";
import type { GraphNode, GraphLink } from "@/lib/tauri-api";
import { useDayStore } from "@/store/dayStore";

// Цвета узлов по типу (Obsidian-style)
const NODE_COLORS: Record<string, string> = {
  note:    "#6c8ebf",
  book:    "#82b366",
  person:  "#d6b656",
  program: "#d68a56",
  retro:   "#9d7ec9",
};
const DEFAULT_NODE_COLOR = "#888888";

const LINK_COLORS: Record<string, string> = {
  wikilink: "rgba(120,140,200,0.45)",
  semantic: "rgba(180,120,120,0.55)",
};

type FgNode = GraphNode & { x?: number; y?: number };
type FgLink = GraphLink & { source: FgNode | string; target: FgNode | string };

function nodeId(n: FgNode | string): string {
  return typeof n === "string" ? n : n.id;
}

export function GraphScreen() {
  const setActiveTab = useDayStore((s) => s.setActiveTab);
  const containerRef = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState({ w: 800, h: 600 });
  const [graphData, setGraphData] = useState<{ nodes: FgNode[]; links: FgLink[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<FgNode | null>(null);
  const [filter, setFilter] = useState<string>("all");

  useEffect(() => {
    function update() {
      if (containerRef.current) {
        const r = containerRef.current.getBoundingClientRect();
        setDims({ w: r.width, h: r.height });
      }
    }
    update();
    const ro = new ResizeObserver(update);
    if (containerRef.current) ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    setLoading(true);
    getGraphData()
      .then((data) => {
        setGraphData({
          nodes: data.nodes as FgNode[],
          links: data.links as FgLink[],
        });
      })
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
  }, []);

  const filteredData = graphData
    ? {
        nodes: filter === "all"
          ? graphData.nodes
          : graphData.nodes.filter((n) => n.node_type === filter),
        links: filter === "all"
          ? graphData.links
          : graphData.links.filter((l) => {
              const sid = nodeId(l.source as FgNode);
              const tid = nodeId(l.target as FgNode);
              const keep = new Set(graphData.nodes
                .filter((n) => n.node_type === filter)
                .map((n) => n.id));
              return keep.has(sid) && keep.has(tid);
            }),
      }
    : { nodes: [], links: [] };

  const handleNodeClick = useCallback((node: FgNode) => {
    setSelected((prev) => prev?.id === node.id ? null : node);
  }, []);

  const nodeLabel = useCallback((n: FgNode) => n.label, []);

  const linkColor = useCallback((l: FgLink) => LINK_COLORS[l.kind] ?? "rgba(150,150,150,0.3)", []);

  const nodeCanvasObject = useCallback((
    node: FgNode,
    ctx: CanvasRenderingContext2D,
    globalScale: number,
  ) => {
    const isSelected = selected?.id === node.id;
    const r = isSelected ? 7 : 4.5;
    const color = NODE_COLORS[node.node_type] ?? DEFAULT_NODE_COLOR;

    // Glow for selected
    if (isSelected) {
      ctx.beginPath();
      ctx.arc(node.x ?? 0, node.y ?? 0, r + 4, 0, 2 * Math.PI);
      ctx.fillStyle = "rgba(240,160,48,0.2)";
      ctx.fill();
    }

    // Node circle
    ctx.beginPath();
    ctx.arc(node.x ?? 0, node.y ?? 0, r, 0, 2 * Math.PI);
    ctx.fillStyle = isSelected ? "#f0a030" : color;
    ctx.fill();

    // Label if zoomed in or selected
    if (globalScale >= 1.2 || isSelected) {
      const label = node.label.length > 24 ? node.label.slice(0, 22) + "…" : node.label;
      const fontSize = Math.min(12, 10 / (globalScale * 0.5));
      ctx.font = `${fontSize}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#e8e0d0";
      ctx.fillText(label, node.x ?? 0, (node.y ?? 0) + r + 2);
    }
  }, [selected]);

  const NODE_TYPES = ["all", "note", "book", "person", "program", "retro"];
  const TYPE_LABELS: Record<string, string> = {
    all: "Все", note: "Заметки", book: "Книги",
    person: "Люди", program: "Программы", retro: "Ретро",
  };

  const totalNodes = graphData?.nodes.length ?? 0;
  const totalLinks = graphData?.links.length ?? 0;

  return (
    <div className="h-full flex flex-col bg-[#1a1a2e] text-[#e8e0d0]">
      {/* Заголовок */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-4">
          <span className="text-sm font-medium">Граф связей</span>
          {!loading && graphData && (
            <span className="text-xs text-white/40">
              {totalNodes} узлов · {totalLinks} связей
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {NODE_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFilter(t)}
              className={[
                "px-2 py-0.5 text-xs rounded transition-colors",
                filter === t
                  ? "bg-white/20 text-white"
                  : "text-white/40 hover:text-white/70 hover:bg-white/10",
              ].join(" ")}
            >
              {TYPE_LABELS[t]}
            </button>
          ))}
        </div>
      </div>

      {/* Основная область */}
      <div className="flex flex-1 min-h-0 relative">
        {/* Граф */}
        <div ref={containerRef} className="flex-1 min-w-0">
          {loading && (
            <div className="absolute inset-0 flex items-center justify-center text-white/50 text-sm">
              Загрузка графа…
            </div>
          )}
          {error && (
            <div className="absolute inset-0 flex items-center justify-center text-red-400 text-sm px-8 text-center">
              {error}
            </div>
          )}
          {!loading && !error && graphData && (
            <ForceGraph2D
              width={dims.w}
              height={dims.h}
              backgroundColor="#1a1a2e"
              graphData={filteredData}
              nodeId="id"
              nodeLabel={nodeLabel}
              nodeCanvasObject={nodeCanvasObject}
              nodeCanvasObjectMode={() => "replace"}
              linkColor={linkColor}
              linkWidth={1}
              linkDirectionalParticles={0}
              onNodeClick={handleNodeClick}
              cooldownTicks={120}
              nodeRelSize={4}
            />
          )}
        </div>

        {/* Панель выбранного узла */}
        {selected && (
          <div className="w-64 border-l border-white/10 p-4 space-y-3 overflow-y-auto shrink-0 bg-[#1f1f35]">
            <div>
              <p className="text-xs text-white/40 uppercase tracking-wide mb-1">
                {TYPE_LABELS[selected.node_type] ?? selected.node_type}
              </p>
              <p className="text-sm font-medium leading-snug">{selected.label}</p>
              {selected.folder && (
                <p className="text-xs text-white/40 mt-1">{selected.folder}</p>
              )}
            </div>

            {/* Связи с другими узлами */}
            {graphData && (() => {
              const nid = selected.id;
              const connected = graphData.links
                .filter((l) => nodeId(l.source as FgNode) === nid || nodeId(l.target as FgNode) === nid)
                .map((l) => {
                  const otherId = nodeId(l.source as FgNode) === nid
                    ? nodeId(l.target as FgNode)
                    : nodeId(l.source as FgNode);
                  const other = graphData.nodes.find((n) => n.id === otherId);
                  return { node: other, kind: l.kind };
                })
                .filter((x) => x.node != null);

              return connected.length > 0 ? (
                <div>
                  <p className="text-xs text-white/40 uppercase tracking-wide mb-1.5">
                    Связи ({connected.length})
                  </p>
                  <div className="space-y-1">
                    {connected.slice(0, 12).map(({ node, kind }, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => node && setSelected(node as FgNode)}
                        className="w-full text-left flex items-center gap-2 text-xs text-white/70 hover:text-white transition-colors"
                      >
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ background: node ? (NODE_COLORS[node.node_type] ?? DEFAULT_NODE_COLOR) : "#888" }}
                        />
                        <span className="truncate">{node?.label}</span>
                        <span className="text-white/30 shrink-0">{kind === "wikilink" ? "[[]]" : "→"}</span>
                      </button>
                    ))}
                    {connected.length > 12 && (
                      <p className="text-xs text-white/30">…ещё {connected.length - 12}</p>
                    )}
                  </div>
                </div>
              ) : null;
            })()}

            <button
              type="button"
              onClick={() => setActiveTab("notes")}
              className="w-full text-xs text-center text-white/40 hover:text-white/70 transition-colors border border-white/10 rounded px-2 py-1.5"
            >
              Открыть в Заметках →
            </button>

            <button
              type="button"
              onClick={() => setSelected(null)}
              className="w-full text-xs text-center text-white/30 hover:text-white/50 transition-colors"
            >
              Закрыть
            </button>
          </div>
        )}
      </div>

      {/* Легенда */}
      <div className="flex items-center gap-4 px-4 py-2 border-t border-white/10 shrink-0">
        {Object.entries(NODE_COLORS).map(([type, color]) => (
          <div key={type} className="flex items-center gap-1.5 text-xs text-white/40">
            <span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} />
            {TYPE_LABELS[type] ?? type}
          </div>
        ))}
        <div className="flex items-center gap-1.5 text-xs text-white/40 ml-4">
          <span className="w-4 h-px" style={{ background: LINK_COLORS.wikilink }} />
          wikilink
        </div>
        <div className="flex items-center gap-1.5 text-xs text-white/40">
          <span className="w-4 h-px" style={{ background: LINK_COLORS.semantic }} />
          семантическая
        </div>
      </div>
    </div>
  );
}
