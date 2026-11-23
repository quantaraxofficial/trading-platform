"use client";

// Dragging a side panel's inner edge makes it wider or narrower (premium accounts with the extras): the
// right-hand panel (watchlist, alerts, chats…) and the left drawing toolbar, without Redesign. The widths
// are kept in "tv:panelWidths", a synced setting (they follow the account and go into the settings file).
import React, { useRef } from "react";
import { useSyncExternalStore } from "react";

export type PanelWidths = { left?: number; right?: number };
const KEY = "tv:panelWidths";
const LIMITS = { left: [40, 200], right: [240, 760] } as const;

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

const NONE: PanelWidths = {};
export const usePanelWidths = (): PanelWidths => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => state, () => NONE);

// The handle on a panel's inner edge (inside the panel, which is position: relative); double-click: back to the default
export default function PanelResizer({ side, current }: { side: "left" | "right"; current: number }) {
  const drag = useRef<{ x: number; w: number } | null>(null);
  const [min, max] = LIMITS[side];
  const widthAt = (x: number) => {
    const d = drag.current!;
    const w = side === "right" ? d.w - (x - d.x) : d.w + (x - d.x);
    return Math.round(Math.max(min, Math.min(max, w)));
  };
  return (
    <div role="separator" aria-orientation="vertical" aria-label={side === "right" ? "Resize the side panel" : "Resize the drawing toolbar"}
      data-name={`panel-resizer-${side}`} title="Drag to resize · double-click for the default width"
      onPointerDown={e => { if (e.button !== 0) return; e.preventDefault(); drag.current = { x: e.clientX, w: current }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
      onPointerMove={e => { if (drag.current) set({ ...state, [side]: widthAt(e.clientX) }, false); }}
      onPointerUp={e => { if (drag.current) { set({ ...state, [side]: widthAt(e.clientX) }, true); drag.current = null; } }}
      onPointerCancel={() => { drag.current = null; set(read(), false); }}
      onDoubleClick={() => { const next = { ...state }; delete next[side]; set(next, true); }}
      style={{ position: "absolute", top: 0, bottom: 0, [side === "right" ? "left" : "right"]: -3, width: 6, cursor: "ew-resize", zIndex: 30 }} />
  );
}
