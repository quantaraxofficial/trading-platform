"use client";

// Dragging a side panel's inner edge makes it wider or narrower (premium accounts with the extras): the
// right-hand panel (watchlist, alerts, chats…) and the left drawing toolbar, without Redesign. The widths
// are kept in "tv:panelWidths", a synced setting (they follow the account and go into the settings file).
import React, { useRef } from "react";
import { useSyncExternalStore } from "react";

export type PanelWidths = { left?: number; right?: number; top?: number; bottom?: number };
const KEY = "tv:panelWidths";
const LIMITS = { left: [40, 200], right: [200, 760], top: [42, 200], bottom: [39, 700] } as const;

let state: PanelWidths = read();
const subs = new Set<() => void>();
function read(): PanelWidths {
  try { const v = JSON.parse(localStorage.getItem(KEY) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
}
function set(next: PanelWidths, save: boolean) {
  state = next;
  if (save) { try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage off */ } }
  subs.forEach(f => f());
}
if (typeof window !== "undefined") window.addEventListener("storage", e => { if (e.key === KEY) { state = read(); subs.forEach(f => f()); } });

// one side's size set from elsewhere (the chart's edge dragged: the bar next to it gives way)
export function setPanelWidth(side: keyof PanelWidths, w: number | undefined, save = true) {
  const next = { ...state };
  if (w === undefined) delete next[side]; else next[side] = Math.round(Math.max(LIMITS[side][0], Math.min(LIMITS[side][1], w)));
  set(next, save);
}

// The layout lock (the padlock on the top bar): no panel, bar or chart edge can be resized while it's on.
// Kept in "tv:layoutLocked", a synced setting.
const LOCK_KEY = "tv:layoutLocked";
let locked = (() => { try { return localStorage.getItem(LOCK_KEY) === "1"; } catch { return false; } })();
const lockSubs = new Set<() => void>();
export function setLayoutLocked(v: boolean) {
  locked = v;
  try { if (v) localStorage.setItem(LOCK_KEY, "1"); else localStorage.removeItem(LOCK_KEY); } catch { /* storage off */ }
  lockSubs.forEach(f => f());
}
if (typeof window !== "undefined") window.addEventListener("storage", e => { if (e.key === LOCK_KEY) { locked = e.newValue === "1"; lockSubs.forEach(f => f()); } });
export const useLayoutLocked = (): boolean => useSyncExternalStore(f => { lockSubs.add(f); return () => { lockSubs.delete(f); }; }, () => locked, () => false);

const NONE: PanelWidths = {};
export const usePanelWidths = (): PanelWidths => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => state, () => NONE);

// The handle on a panel's inner edge (inside the panel, which is position: relative); double-click: back to the default
// onChange: a layout of its own sizes the panel instead (a Redesign layout: its rectangle), `done` on release
export default function PanelResizer({ side, current, onChange }: { side: "left" | "right" | "top" | "bottom"; current: number; onChange?: (width: number, done: boolean) => void }) {
  const drag = useRef<{ x: number; w: number } | null>(null);
  const isLocked = useLayoutLocked();
  const [min, max] = LIMITS[side];
  // (the top bar: its height, dragged at its bottom edge)
  const v = side === "top" || side === "bottom";
  const widthAt = (x: number) => {
    const d = drag.current!;
    const w = side === "right" || side === "bottom" ? d.w - (x - d.x) : d.w + (x - d.x);
    return Math.round(Math.max(min, Math.min(max, w)));
  };
  if (isLocked) return null;
  const apply = (w: number, done: boolean) => (onChange ? onChange(w, done) : set({ ...state, [side]: w }, done));
  return (
    <div role="separator" aria-orientation={v ? "horizontal" : "vertical"} aria-label={side === "right" ? "Resize the side panel" : side === "top" ? "Resize the top bar" : side === "bottom" ? "Resize the bottom panel" : "Resize the drawing toolbar"}
      data-name={`panel-resizer-${side}`} title="Drag to resize · double-click for the default width"
      onPointerDown={e => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); drag.current = { x: v ? e.clientY : e.clientX, w: current }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
      onPointerMove={e => { if (drag.current) apply(widthAt(v ? e.clientY : e.clientX), false); }}
      onPointerUp={e => { if (drag.current) { apply(widthAt(v ? e.clientY : e.clientX), true); drag.current = null; } }}
      onPointerCancel={() => { drag.current = null; if (!onChange) set(read(), false); }}
      onDoubleClick={() => { if (onChange) { onChange(side === "right" ? 320 : side === "top" ? 42 : side === "bottom" ? 39 : 56, true); return; } const next = { ...state }; delete next[side]; set(next, true); }}
      // (inside the panel's own edge: a panel clips what sticks out of it)
      style={v ? { position: "absolute", left: 0, right: 0, [side === "top" ? "bottom" : "top"]: 0, height: 6, cursor: "ns-resize", zIndex: 3000 }
        : { position: "absolute", top: 0, bottom: 0, [side === "right" ? "left" : "right"]: 0, width: 6, cursor: "ew-resize", zIndex: 3000 }} />
  );
}
