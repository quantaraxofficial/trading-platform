"use client";

// Chart tabs (premium with live replay): several charts kept as tabs in the header, each with its
// own symbol and timeframe. The active tab follows the chart as you change it; clicking another
// tab switches the chart to that tab's symbol and timeframe. "+" opens a new tab on the current
// chart, ✕ or a middle click closes one. Kept in this browser (localStorage); voice: "new tab",
// "next tab", "close tab", "tab 2".

import { useEffect, useRef } from "react";
import { makeStore } from "@/app/trading/settings";
import { registerVoiceCommands, registerVoiceFunctions } from "@/app/lib/voice/registry";

interface Tab { id: string; symbol: string; interval: string }
const tabsStore = makeStore<{ tabs: Tab[]; active: string | null }>("tv:chartTabs", { tabs: [], active: null });
const newId = () => Math.random().toString(36).slice(2, 9);
const short = (iv: string) => iv.replace(/min$/, "m").replace(/^(\d+)h$/, "$1H").replace(/day$/, "D").replace(/week$/, "W").replace(/month$/, "M");

export default function ChartTabs({ symbol, interval }: { symbol: string; interval: string }) {
  const st = tabsStore.useValue();
  const switching = useRef<Tab | null>(null);

  // The active tab follows the chart (and the first visit starts with one tab)
  useEffect(() => {
    const s = tabsStore.get();
    const want = switching.current;
    if (want) {
      if (want.symbol === symbol && want.interval === interval) switching.current = null;
      return;
    }
    if (!s.tabs.length) { const t = { id: newId(), symbol, interval }; tabsStore.set({ tabs: [t], active: t.id }); return; }
    const act = s.tabs.find(t => t.id === s.active) ?? s.tabs[0];
    if (act.symbol !== symbol || act.interval !== interval) tabsStore.set({ tabs: s.tabs.map(t => t.id === act.id ? { ...t, symbol, interval } : t), active: act.id });
  }, [symbol, interval]);

  const open = (t: Tab) => {
    tabsStore.set({ active: t.id });
    switching.current = t;
    setTimeout(() => { if (switching.current === t) switching.current = null; }, 4000);
    window.dispatchEvent(new CustomEvent("tv:set-symbol", { detail: { symbol: t.symbol } }));
    window.dispatchEvent(new CustomEvent("tv:set-interval", { detail: { interval: t.interval } }));
  };
  const add = () => { const s = tabsStore.get(); const t = { id: newId(), symbol, interval }; tabsStore.set({ tabs: [...s.tabs, t].slice(-12), active: t.id }); };
  const close = (id: string) => {
    const s = tabsStore.get();
    if (s.tabs.length <= 1) return;
    const i = s.tabs.findIndex(t => t.id === id);
    const tabs = s.tabs.filter(t => t.id !== id);
    if (s.active === id) open(tabs[Math.min(i, tabs.length - 1)]);
    tabsStore.set({ tabs });
  };

  const api = useRef({ open, add, close });
  api.current = { open, add, close };
  useEffect(() => {
    const step = (d: number) => { const s = tabsStore.get(); const i = s.tabs.findIndex(t => t.id === s.active); const t = s.tabs[(i + d + s.tabs.length) % s.tabs.length]; if (t) api.current.open(t); };
    registerVoiceCommands("chart-tabs", [
      { id: "chart-tab-new", run: () => api.current.add() },
      { id: "chart-tab-next", run: () => step(1) },
      { id: "chart-tab-previous", run: () => step(-1) },
      { id: "chart-tab-close", run: () => { const a = tabsStore.get().active; if (a) api.current.close(a); } },
    ]);
    registerVoiceFunctions("chart-tabs", [{
      name: "chart_tab", signature: "chart_tab(number) switches to chart tab number N (1 = first)",
      run: a => { const t = tabsStore.get().tabs[Number(a.number) - 1]; if (!t) return "There's no such tab"; api.current.open(t); return `Tab ${a.number}: ${t.symbol}`; },
    }]);
    // Ctrl+Alt+→ / ← between tabs
    const onKey = (e: KeyboardEvent) => { if (e.ctrlKey && e.altKey && (e.key === "ArrowRight" || e.key === "ArrowLeft")) { e.preventDefault(); step(e.key === "ArrowRight" ? 1 : -1); } };
    window.addEventListener("keydown", onKey);
    return () => { registerVoiceCommands("chart-tabs", null); registerVoiceFunctions("chart-tabs", null); window.removeEventListener("keydown", onKey); };
  }, []);

  return (
    <div data-name="chart-tabs" role="tablist" style={{ display: "flex", alignItems: "center", gap: 2, minWidth: 0, maxWidth: "38%", overflowX: "auto", scrollbarWidth: "none", margin: "0 6px", flexShrink: 1 }}>
      {st.tabs.map((t, i) => {
        const on = t.id === st.active;
        return (
          <div key={t.id} role="tab" aria-selected={on} title={`${t.symbol} · ${short(t.interval)} (tab ${i + 1})`}
            onClick={() => !on && open(t)} onAuxClick={e => { if (e.button === 1) close(t.id); }}
            style={{ display: "flex", alignItems: "center", gap: 4, height: 28, padding: "0 6px 0 10px", borderRadius: 6, cursor: "pointer", whiteSpace: "nowrap", fontSize: 12,
              background: on ? "var(--tv-active-neutral, rgba(120,123,134,.25))" : "transparent", fontWeight: on ? 600 : 400 }}>
            <span>{t.symbol}</span><span style={{ opacity: .6 }}>{short(t.interval)}</span>
            {st.tabs.length > 1 && (
              <button type="button" aria-label={`Close tab ${t.symbol}`} onClick={e => { e.stopPropagation(); close(t.id); }}
                style={{ border: "none", background: "none", color: "inherit", opacity: .55, cursor: "pointer", padding: "0 2px", fontSize: 12 }}>✕</button>
            )}
          </div>
        );
      })}
      <button type="button" className="tv-hdr-btn" aria-label="New chart tab" data-name="chart-tab-add" title="New chart tab" onClick={add} style={{ fontSize: 16, minWidth: 28 }}>+</button>
    </div>
  );
}
