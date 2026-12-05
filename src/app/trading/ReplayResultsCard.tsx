"use client";

// When a bar replay with trades ends: a card with its results (premium with live replay) — trades,
// wins and losses, win rate, net P&L, profit factor, best and worst trade, max drawdown, and the
// replay account's balance from start to end. From the engine as the replay ends (trading/engine.ts
// replayResults); Esc, ✕ or a click outside closes it.

import { useEffect, useState } from "react";
import type { ReplayResults } from "./engine";
import { hasExtras } from "@/lib/access";
import { useEscapeClose } from "@/app/lib/useEscapeClose";

const money = (v: number) => `${v < 0 ? "−" : ""}$${Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function ReplayResultsCard() {
  const [r, setR] = useState<ReplayResults | null>(null);
  useEffect(() => {
    const on = (e: Event) => { if (hasExtras()) setR((e as CustomEvent<ReplayResults>).detail); };
    window.addEventListener("tv:replay-results", on);
    return () => window.removeEventListener("tv:replay-results", on);
  }, []);
  useEscapeClose(() => setR(null), !!r);
  if (!r) return null;
  const winRate = r.trades ? (r.wins / r.trades) * 100 : 0;
  const pf = r.grossLoss > 0 ? (r.grossWin / r.grossLoss).toFixed(2) : r.grossWin > 0 ? "∞" : "–";
  const pos = r.net >= 0;
  const cell = (label: string, value: React.ReactNode, color?: string) => (
    <div style={{ padding: "10px 12px", borderRadius: 8, background: "var(--tv-hover-neutral, rgba(120,123,134,.12))" }}>
      <div style={{ fontSize: 11, color: "var(--tv-legend-args, #787b86)" }}>{label}</div>
      <div style={{ fontSize: 17, fontWeight: 700, color, marginTop: 2, fontVariantNumeric: "tabular-nums" }}>{value}</div>
    </div>
  );
  return (
    <div onMouseDown={e => { if (e.target === e.currentTarget) setR(null); }}
      style={{ position: "fixed", inset: 0, zIndex: 3000, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,.35)" }}>
      <div role="dialog" aria-label="Replay results" data-name="replay-results"
        style={{ width: 440, maxWidth: "calc(100vw - 32px)", background: "var(--tv-color-pane-bg, #1e222d)", color: "var(--tv-color-text, #d1d4dc)", border: "1px solid var(--tv-color-border, #363a45)", borderRadius: 12, boxShadow: "0 12px 40px rgba(0,0,0,.4)", padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 4 }}>
          <b style={{ fontSize: 17, flex: 1 }}>Replay results</b>
          <button type="button" aria-label="Close" onClick={() => setR(null)} style={{ background: "none", border: "none", color: "inherit", fontSize: 18, cursor: "pointer" }}>✕</button>
        </div>
        <div style={{ fontSize: 12, color: "var(--tv-legend-args, #787b86)", marginBottom: 12 }}>{r.symbols.join(", ")} · {r.trades} trade{r.trades === 1 ? "" : "s"}</div>
        <div style={{ textAlign: "center", padding: "10px 0 14px" }}>
          <div style={{ fontSize: 30, fontWeight: 800, color: pos ? "#089981" : "#F23645" }}>{pos ? "+" : ""}{money(r.net)}</div>
          <div style={{ fontSize: 12, color: "var(--tv-legend-args, #787b86)" }}>{money(r.startBalance)} → {money(r.endBalance)} ({r.startBalance ? `${pos ? "+" : ""}${((r.net / r.startBalance) * 100).toFixed(2)}%` : "–"})</div>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
          {cell("Win rate", `${winRate.toFixed(0)}%`)}
          {cell("Wins / losses", `${r.wins} / ${r.losses}`)}
          {cell("Profit factor", pf)}
          {cell("Best trade", money(r.best), "#089981")}
          {cell("Worst trade", money(r.worst), "#F23645")}
          {cell("Max drawdown", money(r.maxDrawdown), r.maxDrawdown > 0 ? "#F23645" : undefined)}
        </div>
      </div>
    </div>
  );
}
