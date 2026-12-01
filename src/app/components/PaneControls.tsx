"use client";

// TradingView's pane buttons (inspected on TradingView Desktop): at the top right of a pane, by the
// price scale, shown while the mouse is over the pane (Settings → Scales and lines → Pane: on mouse
// over / always / never). Move pane up, Move pane down, Delete pane, Collapse / Restore pane,
// Maximize / Restore pane, Manage panes (…: the same as a menu). 24 px buttons, 4 px apart, TV's icons.
// The pane's height is also stretched by dragging the line between panes (the chart engine).
// The candles' pane stays first (other parts of the chart read it as pane 0): it can be maximized or
// collapsed, not moved or deleted; the indicator panes move among themselves.

import { useEffect, useRef, useState } from "react";
import type { IChartApi } from "@/app/lib/chart-engine";

const ICON = {
  up: <svg viewBox="0 0 15 15" width="15" height="15"><path fill="currentColor" d="M11.83 6.12l-.66.76L8 4.1V12H7V4.1L3.83 6.88l-.66-.76L7.5 2.34l4.33 3.78z" /></svg>,
  down: <svg viewBox="0 0 15 15" width="15" height="15"><path fill="currentColor" d="M11.83 8.88l-.66-.76L8 10.9V3H7v7.9L3.83 8.12l-.66.76 4.33 3.78 4.33-3.78z" /></svg>,
  close: <svg viewBox="0 0 15 15" width="15" height="15"><path fill="currentColor" d="M6.5 2a.5.5 0 0 0-.5.5V3h3v-.5a.5.5 0 0 0-.5-.5h-2ZM10 3h3v1h-1.05l-.86 8.65A1.5 1.5 0 0 1 9.59 14H5.4a1.5 1.5 0 0 1-1.49-1.35L3.05 4H2V3h3v-.5C5 1.67 5.67 1 6.5 1h2c.83 0 1.5.67 1.5 1.5V3ZM4.05 4l.86 8.55a.5.5 0 0 0 .5.45H9.6a.5.5 0 0 0 .5-.45L10.94 4h-6.9Z" /></svg>,
  collapse: <svg viewBox="0 0 15 15" width="15" height="15" fill="none"><path stroke="currentColor" d="M11 2 7.5 5 4 2" /><path stroke="currentColor" d="M4 13l3.5-3 3.5 3" /></svg>,
  restore: <svg viewBox="0 0 15 15" width="15" height="15" fill="none"><path stroke="currentColor" d="m4 5 3.5-3L11 5" /><path stroke="currentColor" d="M11 10l-3.5 3L4 10" /></svg>,
  maximize: <svg viewBox="0 0 15 15" width="15" height="15" fill="none"><path fill="currentColor" d="M4.5 12A1.5 1.5 0 0 1 3 10.5V9H2v1.5A2.5 2.5 0 0 0 4.5 13h6a2.5 2.5 0 0 0 2.5-2.5V9h-1v1.5c0 .83-.67 1.5-1.5 1.5h-6z" /><path fill="currentColor" d="M4.5 3C3.67 3 3 3.67 3 4.5V6H2V4.5A2.5 2.5 0 0 1 4.5 2h6A2.5 2.5 0 0 1 13 4.5V6h-1V4.5c0-.83-.67-1.5-1.5-1.5h-6z" /></svg>,
  more: <svg viewBox="0 0 15 15" width="15" height="15"><circle fill="currentColor" cx="12.75" cy="7.5" r="1.25" /><circle fill="currentColor" cx="7.5" cy="7.5" r="1.25" /><circle fill="currentColor" cx="2.25" cy="7.5" r="1.25" /></svg>,
};
const COLLAPSED_H = 30;

export default function PaneControls({ chart, host, dark, visibility, scaleW, scaleSide, onDelete }: {
  chart: IChartApi | null; host: HTMLElement | null; dark: boolean; visibility: string; scaleW: number; scaleSide: "left" | "right";
  onDelete: (paneIndex: number) => void;
}) {
  const [hover, setHover] = useState(-1);
  const [menu, setMenu] = useState(-1);
  const [, setTick] = useState(0);
  // saved stretch factors while a pane is maximized / collapsed
  const saved = useRef<{ mode: "max" | "collapse"; pane: any; stretch: number[] } | null>(null);

  useEffect(() => {
    if (!host || !chart) return;
    const move = (e: MouseEvent) => {
      const r = host.getBoundingClientRect();
      const y = e.clientY - r.top;
      let top = 0, idx = -1;
      chart.panes().forEach((p, i) => { const h = p.getHeight(); if (y >= top && y < top + h) idx = i; top += h + 1; });
      setHover(h => (h === idx ? h : idx));
    };
    const leave = () => setHover(-1);
    // (on the chart's parent, which holds these buttons too: moving onto them doesn't hide them)
    const root = host.parentElement || host;
    root.addEventListener("mousemove", move);
    root.addEventListener("mouseleave", leave);
    return () => { root.removeEventListener("mousemove", move); root.removeEventListener("mouseleave", leave); };
  }, [host, chart]);
  useEffect(() => {
    if (menu < 0) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(-1); };
    const out = () => setMenu(-1);
    window.addEventListener("keydown", esc);
    window.addEventListener("mousedown", out);
    return () => { window.removeEventListener("keydown", esc); window.removeEventListener("mousedown", out); };
  }, [menu]);

  if (!chart || visibility === "Always invisible") return null;
  const panes = chart.panes();
  if (panes.length < 2) { if (saved.current) saved.current = null; return null; }

  const restore = () => {
    const s = saved.current;
    if (!s) return;
    const ps = chart.panes();
    if (ps.length === s.stretch.length) ps.forEach((p, i) => p.setStretchFactor(s.stretch[i]));
    saved.current = null;
  };
  const stateOf = (i: number) => (saved.current && saved.current.pane === panes[i] ? saved.current.mode : null);
  const maximize = (i: number) => {
    if (stateOf(i) === "max") { restore(); return; }
    restore();
    const ps = chart.panes();
    saved.current = { mode: "max", pane: ps[i], stretch: ps.map(p => p.getStretchFactor()) };
    const total = ps.reduce((s, p) => s + p.getHeight(), 0);
    const small = COLLAPSED_H / Math.max(1, total - COLLAPSED_H * (ps.length - 1));
    ps.forEach((p, k) => p.setStretchFactor(k === i ? 1 : small));
  };
  const collapse = (i: number) => {
    if (stateOf(i) === "collapse") { restore(); return; }
    restore();
    const ps = chart.panes();
    saved.current = { mode: "collapse", pane: ps[i], stretch: ps.map(p => p.getStretchFactor()) };
    ps[i].setHeight(COLLAPSED_H);
  };
  const moveTo = (i: number, j: number) => { restore(); chart.panes()[i].moveTo(j); setTick(t => t + 1); window.dispatchEvent(new Event("tv-panes-changed")); };
  const del = (i: number) => { restore(); onDelete(i); setTick(t => t + 1); };

  const fg = dark ? "#d1d4dc" : "#131722", bg = dark ? "#131722" : "#ffffff", border = dark ? "#434651" : "#d1d4dc";
  const btn = (key: string, title: string, icon: React.ReactNode, onClick: () => void) => (
    <div key={key} role="button" title={title} aria-label={title} data-qa-id={`pane-button-${key}`}
      onMouseDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); onClick(); }}
      style={{ width: 24, height: 24, boxSizing: "border-box", border: `1px solid ${border}`, borderRadius: 4, background: bg, color: fg, display: "flex", alignItems: "center", justifyContent: "center", cursor: "default" }}>{icon}</div>
  );

  let top = 0;
  return (<>
    {panes.map((p, i) => {
      const t = top; top += p.getHeight() + 1;
      const show = visibility === "Always visible" || hover === i || menu === i;
      if (!show) return null;
      const st = stateOf(i);
      const items: [string, string, React.ReactNode, () => void][] = [];
      if (i >= 2) items.push(["up", "Move pane up", ICON.up, () => moveTo(i, i - 1)]);
      if (i >= 1 && i < panes.length - 1) items.push(["down", "Move pane down", ICON.down, () => moveTo(i, i + 1)]);
      if (i >= 1) items.push(["close", "Delete pane", ICON.close, () => del(i)]);
      items.push(st === "collapse" ? ["restore", "Restore pane", ICON.restore, () => collapse(i)] : ["collapse", "Collapse pane", ICON.collapse, () => collapse(i)]);
      items.push(st === "max" ? ["minimize", "Restore pane", ICON.restore, () => maximize(i)] : ["maximize", "Maximize pane", ICON.maximize, () => maximize(i)]);
      return (
        <div key={i} data-name="pane-controls" style={{ position: "absolute", top: t + 4, [scaleSide === "left" ? "left" : "right"]: scaleW + 6, zIndex: 7, display: "flex", columnGap: 4 }}>
          {items.map(([k, title, icon, f]) => btn(k, title, icon, f))}
          <div style={{ position: "relative" }}>
            {btn("more", "Manage panes", ICON.more, () => setMenu(m => (m === i ? -1 : i)))}
            {menu === i && (
              <div onMouseDown={e => e.stopPropagation()} style={{ position: "absolute", top: 28, right: 0, minWidth: 180, background: dark ? "#1e222d" : "#fff", color: fg, border: `1px solid ${border}`, borderRadius: 6, boxShadow: "0 4px 16px rgba(0,0,0,0.25)", padding: "4px 0", fontSize: 13 }}>
                {items.map(([k, title, icon, f]) => (
                  <div key={k} role="menuitem" onClick={() => { setMenu(-1); f(); }} style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 12px", cursor: "pointer" }}
                    onMouseEnter={e => (e.currentTarget.style.background = dark ? "#2a2e39" : "#f0f3fa")} onMouseLeave={e => (e.currentTarget.style.background = "transparent")}>{icon}{title}</div>
                ))}
              </div>
            )}
          </div>
        </div>
      );
    })}
  </>);
}
