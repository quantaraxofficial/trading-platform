"use client";

// The move strip and resize corner for something popped out in place (the chart, the Pine Editor, the
// bottom panel: lib/floatingPanels): put inside its own box, which is position: fixed at the float's
// rectangle. The strip along the top drags it; double-clicking the strip puts it back; the bottom-right
// corner resizes it.
import React, { useRef } from "react";
import { bringToFront, dockPanel, moveFloat, type FloatRect } from "../lib/floatingPanels";

export default function FloatHandles({ id, rect, label }: { id: string; rect: FloatRect; label: string }) {
  const drag = useRef<{ dx: number; dy: number; w: number; h: number; x0: number; y0: number; mode: "move" | "size" } | null>(null);
  const start = (e: React.PointerEvent, mode: "move" | "size") => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    bringToFront(id);
    drag.current = { dx: e.clientX - rect.x, dy: e.clientY - rect.y, w: rect.w, h: rect.h, x0: e.clientX, y0: e.clientY, mode };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.mode === "move") moveFloat(id, { x: e.clientX - d.dx, y: e.clientY - d.dy });
    else moveFloat(id, { w: d.w + e.clientX - d.x0, h: d.h + e.clientY - d.y0 });
  };
  const end = () => { drag.current = null; };
  return (
    <>
      <div data-name="float-move" title={`${label}: drag to move · double-click to put it back`} aria-label={`Move ${label}`}
        onPointerDown={e => start(e, "move")} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
        onDoubleClick={e => { e.stopPropagation(); dockPanel(id); }}
        style={{ position: "absolute", left: 0, right: 0, top: 0, height: 8, cursor: "move", zIndex: 50,
          background: "linear-gradient(var(--tv-color-accent, #7c3aed), transparent)", opacity: 0.55 }} />
      <ResizeEdges id={id} rect={rect} />
    </>
  );
}

// Resizing from the left, right and bottom edges and every corner but the top ones' outer sides (the
// top is the move bar): each zone moves the sides it touches
type Dir = "w" | "e" | "s" | "sw" | "se" | "nw" | "ne";
const ZONES: { dir: Dir; style: React.CSSProperties; cursor: string }[] = [
  { dir: "w", style: { left: 0, top: 10, bottom: 10, width: 6 }, cursor: "ew-resize" },
  { dir: "e", style: { right: 0, top: 10, bottom: 10, width: 6 }, cursor: "ew-resize" },
  { dir: "s", style: { left: 10, right: 10, bottom: 0, height: 6 }, cursor: "ns-resize" },
  { dir: "sw", style: { left: 0, bottom: 0, width: 12, height: 12 }, cursor: "nesw-resize" },
  { dir: "se", style: { right: 0, bottom: 0, width: 16, height: 16, background: "linear-gradient(135deg, transparent 50%, var(--tv-color-border) 50%)" }, cursor: "nwse-resize" },
  { dir: "nw", style: { left: 0, top: 0, width: 8, height: 8 }, cursor: "nwse-resize" },
  { dir: "ne", style: { right: 0, top: 0, width: 8, height: 8 }, cursor: "nesw-resize" },
];

export function ResizeEdges({ id, rect }: { id: string; rect: FloatRect }) {
  const drag = useRef<{ dir: Dir; x0: number; y0: number; r: FloatRect } | null>(null);
  const start = (e: React.PointerEvent, dir: Dir) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    bringToFront(id);
    drag.current = { dir, x0: e.clientX, y0: e.clientY, r: { ...rect } };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x0, dy = e.clientY - d.y0, r = d.r, MIN_W = 240, MIN_H = 200;
    const next: Partial<FloatRect> = {};
    if (d.dir.includes("e")) next.w = r.w + dx;
    if (d.dir.includes("w")) { const w = Math.max(MIN_W, r.w - dx); next.w = w; next.x = r.x + (r.w - w); }
    if (d.dir.includes("s")) next.h = r.h + dy;
    if (d.dir === "nw" || d.dir === "ne") { const h = Math.max(MIN_H, r.h - dy); next.h = h; next.y = r.y + (r.h - h); }
    moveFloat(id, next);
  };
  const end = () => { drag.current = null; };
  return <>{ZONES.map(z => (
    <div key={z.dir} aria-hidden data-name={`float-resize-${z.dir}`} onPointerDown={e => start(e, z.dir)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
      style={{ position: "absolute", zIndex: 51, cursor: z.cursor, ...z.style }} />
  ))}</>;
}

// The box style for something floating in place
export const floatBox = (r: FloatRect, extra: React.CSSProperties = {}): React.CSSProperties => ({
  position: "fixed", left: r.x, top: r.y, width: r.w, height: r.h, right: "auto", bottom: "auto",
  gridColumn: "auto", gridRow: "auto", zIndex: 3000 + (r.z || 0), borderRadius: 8, overflow: "hidden",
  border: "1px solid var(--tv-color-border)", boxShadow: "0 8px 28px rgba(0,0,0,0.28)", ...extra,
});
