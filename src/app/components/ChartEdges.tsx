"use client";

// A custom (Redesign) layout's chart: its four edges can be dragged outward into space the other
// widgets leave free, or inward (premium accounts with the extras). Double-click an edge: the chart
// goes back to filling what the others leave.
import React, { useRef } from "react";
import type { Rect } from "../lib/widgetLayout";

type Side = "left" | "right" | "top" | "bottom";
const SIDES: Side[] = ["left", "right", "top", "bottom"];

export default function ChartEdges({ rect, bounds, onChange, onReset }: {
  rect: Rect; bounds: { w: number; h: number };
  onChange: (r: Rect, done: boolean) => void; onReset: () => void;
}) {
  const drag = useRef<{ side: Side; x: number; y: number; r: Rect } | null>(null);
  const at = (e: React.PointerEvent): Rect => {
    const d = drag.current!, r = d.r, dx = e.clientX - d.x, dy = e.clientY - d.y, MIN = 200;
    let { x, y, w, h } = r;
    if (d.side === "left") { x = Math.max(0, Math.min(r.x + r.w - MIN, r.x + dx)); w = r.x + r.w - x; }
    if (d.side === "right") w = Math.max(MIN, Math.min(bounds.w - r.x, r.w + dx));
    if (d.side === "top") { y = Math.max(0, Math.min(r.y + r.h - MIN, r.y + dy)); h = r.y + r.h - y; }
    if (d.side === "bottom") h = Math.max(MIN, Math.min(bounds.h - r.y, r.h + dy));
    return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
  };
  return <>{SIDES.map(side => {
    const v = side === "top" || side === "bottom";
    return (
      <div key={side} role="separator" aria-label={`Stretch the chart (${side} edge)`} data-name={`chart-edge-${side}`}
        title="Drag to stretch the chart · double-click: fill the free space"
        onPointerDown={e => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); drag.current = { side, x: e.clientX, y: e.clientY, r: { ...rect } }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
        onPointerMove={e => { if (drag.current) onChange(at(e), false); }}
        onPointerUp={e => { if (drag.current) { onChange(at(e), true); drag.current = null; } }}
        onPointerCancel={() => { drag.current = null; }}
        onDoubleClick={onReset}
        style={v ? { position: "absolute", left: 8, right: 8, [side]: 0, height: 5, cursor: "ns-resize", zIndex: 40 }
          : { position: "absolute", top: 8, bottom: 8, [side]: 0, width: 5, cursor: "ew-resize", zIndex: 40 }} />
    );
  })}</>;
}
