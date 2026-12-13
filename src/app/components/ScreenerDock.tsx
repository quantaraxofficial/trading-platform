"use client";

// The Screeners and Pine Screener from the right toolbar (as on TradingView): a panel over the right
// half of the chart, beside it, with the screener switch at its top and ✕ to close. A row switches the
// chart to that symbol. (The same views as the /screener page: ScreenerViews.)
import React, { useSyncExternalStore } from "react";
import { PineScreener, Screener, type Mode } from "./ScreenerViews";
import { useEscapeClose } from "../lib/useEscapeClose";
import { raisePanel, usePanelZ } from "../lib/panelStack";

let open: Mode | null = null;
const subs = new Set<() => void>();
export function setScreenerDock(m: Mode | null) { open = m; if (m) raisePanel("screener"); subs.forEach(f => f()); }
// (the same button again closes it)
export const toggleScreenerDock = (m: Mode) => setScreenerDock(open === m ? null : m);
// (Alt / Option + Shift + X, lib/appShortcuts)
if (typeof window !== "undefined") window.addEventListener("tv:toggle-screener", () => toggleScreenerDock("screener"));
export const useScreenerDock = (): Mode | null => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => open, () => null);

function Dock({ mode }: { mode: Mode }) {
  const z = usePanelZ("screener");
  useEscapeClose(() => setScreenerDock(null));
  return (
    <div data-testid="screener-dock" onPointerDownCapture={() => raisePanel("screener")}
      style={{ position: "fixed", top: "var(--tv-header-height, 38px)", bottom: 0, right: "var(--tv-right-sidebar-width, 46px)", width: "min(50vw, 920px)", zIndex: z,
        background: "#0b0712", color: "#fff", borderLeft: "1px solid var(--tv-color-border, #2a2e39)", display: "flex", flexDirection: "column", boxShadow: "-4px 0 16px rgba(0,0,0,.35)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", borderBottom: "1px solid rgba(180,180,190,.3)" }}>
        <select value={mode} onChange={e => setScreenerDock(e.target.value as Mode)} aria-label="Screener"
          style={{ background: "transparent", color: "inherit", border: 0, fontSize: 15, fontWeight: 700, cursor: "pointer" }}>
          <option value="screener" style={{ background: "#111" }}>Screener</option>
          <option value="pine" style={{ background: "#111" }}>Pine Screener</option>
        </select>
        <span style={{ flex: 1 }} />
        <a href={mode === "pine" ? "/screener?mode=pine" : "/screener"} target="_blank" rel="noreferrer" title="Open in a page of its own" style={{ fontSize: 12, color: "var(--tv-color-accent-soft)" }}>Full page ↗</a>
        <button type="button" aria-label="Close" onClick={() => setScreenerDock(null)} style={{ background: "none", border: 0, color: "inherit", fontSize: 20, cursor: "pointer", lineHeight: 1 }}>×</button>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: 12 }}>
        {mode === "pine"
          ? <PineScreener onOpen={s => window.dispatchEvent(new CustomEvent("tv:set-symbol", { detail: { symbol: s } }))} />
          : <Screener onOpen={s => window.dispatchEvent(new CustomEvent("tv:set-symbol", { detail: { symbol: s } }))} />}
      </div>
    </div>
  );
}

export default function ScreenerDock() {
  const mode = useScreenerDock();
  return mode ? <Dock mode={mode} /> : null;
}
