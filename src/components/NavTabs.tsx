import { useState, useRef, useEffect, useMemo } from "react";
import type { ActiveTab } from "@/store/dayStore";
import { useDayStore } from "@/store/dayStore";
import { useInboxStore } from "@/store/inboxStore";
import { useTabsVisibilityStore } from "@/store/tabsVisibilityStore";
import { getTodayIso } from "@/lib/dates";

const TABS: { id: ActiveTab; label: string }[] = [
  { id: "morning",  label: "Утро" },
  { id: "evening",  label: "Вечер" },
  { id: "inbox",    label: "Входящие" },
  { id: "tasks",    label: "Задачи" },
  { id: "notes",    label: "Заметки" },
  { id: "feed",     label: "Лента" },
  { id: "charts",   label: "Графики" },
  { id: "goals",     label: "Состояния" },
  { id: "goalsList", label: "Цели" },
  { id: "scales",       label: "Шкалы" },
  { id: "voiceArchive", label: "Голосовой архив" },
  { id: "oracle",       label: "Oracle" },
  { id: "assistant",    label: "Помощник" },
  { id: "graph",        label: "Граф" },
  { id: "settings",     label: "Настройки" },
];

const ALL_IDS = TABS.map((t) => t.id);
const STORAGE_KEY = "nav-tab-order";

function loadOrder(): ActiveTab[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: ActiveTab[] = JSON.parse(raw);
      if (parsed.length === ALL_IDS.length && ALL_IDS.every((id) => parsed.includes(id))) {
        return parsed;
      }
    }
  } catch {}
  return ALL_IDS;
}

function saveOrder(order: ActiveTab[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(order));
}

export function NavTabs() {
  const activeTab = useDayStore((s) => s.activeTab);
  const setActiveTab = useDayStore((s) => s.setActiveTab);
  const currentDate = useDayStore((s) => s.currentDate);
  const inboxCount = useInboxStore((s) => s.items.length);
  const hidden = useTabsVisibilityStore((s) => s.hidden);
  const isFuture = currentDate > getTodayIso();

  // Если активная вкладка только что скрыта — перебросить на «Утро» (кроме settings, которая не скрывается).
  useEffect(() => {
    if (activeTab !== "settings" && hidden.has(activeTab)) {
      setActiveTab("morning");
    }
  }, [hidden, activeTab, setActiveTab]);

  const [tabOrder, setTabOrder] = useState<ActiveTab[]>(loadOrder);
  const [dragTabId, setDragTabId] = useState<ActiveTab | null>(null);
  const [insertBefore, setInsertBefore] = useState<number | null>(null);

  const navRef = useRef<HTMLElement>(null);
  const dragRef = useRef<{
    tabId: ActiveTab;
    startX: number;
    startY: number;
    isDragging: boolean;
  } | null>(null);
  const tabOrderRef = useRef(tabOrder);
  useEffect(() => { tabOrderRef.current = tabOrder; }, [tabOrder]);

  const orderedTabs = useMemo(
    () =>
      tabOrder
        .map((id) => TABS.find((t) => t.id === id)!)
        .filter(Boolean)
        .filter((t) => !(isFuture && t.id === "evening"))
        .filter((t) => t.id === "settings" || !hidden.has(t.id)),
    [tabOrder, isFuture, hidden],
  );

  // Вкладки в том порядке, который отображается прямо сейчас (live reorder во время drag)
  const displayTabs = useMemo(() => {
    if (dragTabId === null || insertBefore === null) return orderedTabs;
    const dragging = orderedTabs.find((t) => t.id === dragTabId);
    if (!dragging) return orderedTabs;
    const rest = orderedTabs.filter((t) => t.id !== dragTabId);
    const clamped = Math.min(insertBefore, rest.length);
    const result = [...rest];
    result.splice(clamped, 0, dragging);
    return result;
  }, [orderedTabs, dragTabId, insertBefore]);

  function calcInsertBefore(clientX: number): number {
    if (!navRef.current) return orderedTabs.length;
    const buttons = navRef.current.querySelectorAll<HTMLElement>("[data-tab]");
    for (let i = 0; i < buttons.length; i++) {
      const rect = buttons[i].getBoundingClientRect();
      if (clientX < rect.left + rect.width / 2) return i;
    }
    return buttons.length;
  }

  function handleMouseDown(e: React.MouseEvent, tabId: ActiveTab) {
    if (e.button !== 0) return;
    dragRef.current = { tabId, startX: e.clientX, startY: e.clientY, isDragging: false };
    e.preventDefault();
  }

  useEffect(() => {
    function onMouseMove(e: MouseEvent) {
      const d = dragRef.current;
      if (!d) return;
      if (!d.isDragging && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 5) return;
      d.isDragging = true;
      setDragTabId(d.tabId);
      setInsertBefore(calcInsertBefore(e.clientX));
    }

    function onMouseUp(e: MouseEvent) {
      const d = dragRef.current;
      dragRef.current = null;
      if (!d) return;

      if (d.isDragging) {
        const ib = calcInsertBefore(e.clientX);
        const order = [...tabOrderRef.current];
        const fromIdx = order.indexOf(d.tabId);
        if (fromIdx !== -1) {
          order.splice(fromIdx, 1);
          const visibleAfter = tabOrderRef.current
            .filter((id) => id !== d.tabId)
            .map((id) => TABS.find((t) => t.id === id)!)
            .filter(Boolean)
            .filter((t) => !(isFuture && t.id === "evening"));
          const targetTab = visibleAfter[Math.min(ib, visibleAfter.length - 1)];
          const insertIdx = ib >= visibleAfter.length
            ? order.length
            : targetTab ? order.indexOf(targetTab.id) : order.length;
          order.splice(insertIdx, 0, d.tabId);
        }
        setTabOrder(order);
        saveOrder(order);
      } else {
        setActiveTab(d.tabId);
      }

      setDragTabId(null);
      setInsertBefore(null);
    }

    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
    return () => {
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFuture, setActiveTab]);

  return (
    <nav
      ref={navRef}
      className="flex border-b border-border bg-background overflow-x-auto select-none"
      style={{ cursor: dragTabId ? "grabbing" : undefined }}
    >
      {displayTabs.map((tab) => {
        const isActive = activeTab === tab.id;
        const isDragging = dragTabId === tab.id;

        return (
          <button
            key={tab.id}
            data-tab={tab.id}
            type="button"
            onMouseDown={(e) => handleMouseDown(e, tab.id)}
            style={{ transition: "opacity 80ms ease, box-shadow 80ms ease" }}
            className={[
              "px-4 py-3 text-sm font-medium relative whitespace-nowrap flex items-center gap-1",
              "cursor-grab",
              isDragging
                ? "opacity-50 shadow-[0_2px_8px_rgba(0,0,0,0.15)] rounded-sm z-10 bg-background"
                : isActive
                ? "text-foreground after:absolute after:bottom-0 after:left-0 after:right-0 after:h-0.5 after:bg-primary"
                : "text-muted-foreground hover:text-foreground",
            ].join(" ")}
          >
            {tab.label}
            {tab.id === "inbox" && inboxCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-semibold leading-none">
                {inboxCount}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
