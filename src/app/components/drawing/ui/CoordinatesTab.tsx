"use client";

// The drawing settings' Coordinates tab, as on TradingView: each point's price and bar, applied on
// Enter or on leaving the field. Changing the bar moves the point's time with it, so the point
// stays on that bar across timeframe changes (bars past either end follow the chart's spacing).

import React, { useEffect, useState } from "react";

function CoordInput({ value, onCommit, autoFocus, ariaLabel }: { value: string; onCommit: (t: string) => void; autoFocus?: boolean; ariaLabel: string }) {
  const [text, setText] = useState(value);
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(value); }, [value, focused]);
  return (
    <input
      aria-label={ariaLabel}
      autoFocus={autoFocus}
      value={focused ? text : value}
      onFocus={e => { setText(value); setFocused(true); e.currentTarget.select(); }}
      onChange={e => setText(e.target.value)}
      onBlur={() => { setFocused(false); if (text !== value) onCommit(text); }}
      onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
      style={{ width: 100, height: 34, boxSizing: "border-box", border: `1px solid ${focused ? "var(--tv-color-accent)" : "var(--tv-sub-border)"}`, borderRadius: 6, padding: "0 12px", fontSize: 14, color: "var(--tv-sub-text)", outline: "none", background: "var(--tv-sub-bg)" }}
    />
  );
}

// A point moved to another price or bar
export function movePoint(points: any[], idx: number, field: "price" | "bar", text: string): any[] | null {
  const v = parseFloat(text);
  if (!isFinite(v) || !points[idx]) return null;
  const pts = points.map(q => ({ ...q }));
  if (field === "price") pts[idx].price = v;
  else {
    const bar = Math.round(v);
    const data: any[] = (window as any).__chartFullData || [];
    const n = data.length;
    const spacing = n > 1 ? (data[n - 1].time - data[0].time) / (n - 1) : 0;
    pts[idx].logical = bar;
    pts[idx].time = bar >= 0 && bar < n ? data[bar].time : n ? (bar < 0 ? data[0].time + bar * spacing : data[n - 1].time + (bar - (n - 1)) * spacing) : pts[idx].time;
  }
  return pts;
}

// The bar a point sits on (its logical index, else found from its time)
function barOf(p: any): number {
  if (typeof p.logical === "number" && isFinite(p.logical)) return Math.round(p.logical);
  const data: any[] = (window as any).__chartFullData || [];
  if (!data.length || typeof p.time !== "number") return 0;
  let lo = 0, hi = data.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (data[mid].time < p.time) lo = mid + 1; else hi = mid; }
  return lo;
}

export default function CoordinatesTab({ drawing, update, max }: { drawing: any; update: (id: string, patch: any) => void; max?: number }) {
  if (!drawing?.points?.length) return <span style={{ fontSize: 13, color: "#787b86" }}>No points to edit</span>;
  const prec = (window as any).__pricePrecision ?? 2;
  const pts: any[] = max ? drawing.points.slice(0, max) : drawing.points;
  const set = (idx: number, field: "price" | "bar", t: string) => {
    const next = movePoint(drawing.points, idx, field, t);
    if (next) update(drawing.id, { points: next });
  };
  return (
    <div data-name="drawing-coordinates" style={{ display: "flex", flexDirection: "column", gap: 16, padding: "4px 0", maxHeight: 320, overflowY: "auto" }}>
      {pts.map((p: any, idx: number) => (
        <div key={idx} style={{ display: "flex", alignItems: "center" }}>
          <span style={{ width: 110, fontSize: 14, color: "var(--tv-sub-text)" }}>#{idx + 1} (price, bar)</span>
          <CoordInput ariaLabel={`Point ${idx + 1} price`} autoFocus={idx === 0} value={Number(p.price).toFixed(prec)} onCommit={t => set(idx, "price", t)} />
          <span style={{ width: 9 }} />
          <CoordInput ariaLabel={`Point ${idx + 1} bar`} value={String(barOf(p))} onCommit={t => set(idx, "bar", t)} />
        </div>
      ))}
    </div>
  );
}
