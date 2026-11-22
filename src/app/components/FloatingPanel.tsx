"use client";

// A right-hand panel popped out of its dock (lib/floatingPanels): a window over the page, dragged by
// its title bar anywhere on the screen, resized from any edge or corner (FloatHandles ResizeEdges),
// brought to the front on a click. Double-clicking the title (or its ✕-less dock button) puts it back where it was docked.
import React, { useRef } from "react";
import { bringToFront, dockPanel, moveFloat, type FloatRect } from "../lib/floatingPanels";
import { ResizeEdges } from "./FloatHandles";

export default function FloatingPanel({ id, title, rect, children }: { id: string; title: string; rect: FloatRect; children: React.ReactNode }) {
  const drag = useRef<{ dx: number; dy: number; w: number; h: number; mode: "move" | "size"; x0: number; y0: number } | null>(null);

  const start = (e: React.PointerEvent, mode: "move" | "size") => {
    if (e.button !== 0) return;
    if (mode === "move" && (e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    bringToFront(id);
    drag.current = { dx: e.clientX - rect.x, dy: e.clientY - rect.y, w: rect.w, h: rect.h, mode, x0: e.clientX, y0: e.clientY };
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
    <div role="dialog" aria-label={`${title} (floating)`} data-name="floating-panel" data-panel={id}
      onPointerDownCapture={() => bringToFront(id)}
      style={{ position: "fixed", left: rect.x, top: rect.y, width: rect.w, height: rect.h, zIndex: 3000 + (rect.z || 0),
        display: "flex", flexDirection: "column", background: "var(--tv-color-pane-bg)", color: "var(--tv-color-text)",
        border: "1px solid var(--tv-color-border)", borderRadius: 8, boxShadow: "0 8px 28px rgba(0,0,0,0.28)", overflow: "hidden" }}>
      <div onPointerDown={e => start(e, "move")} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
        onDoubleClick={() => dockPanel(id)} title="Drag to move · double-click to put it back"
        style={{ height: 30, flex: "none", display: "flex", alignItems: "center", gap: 8, padding: "0 6px 0 12px", cursor: "move",
          userSelect: "none", fontSize: 13, fontWeight: 600, borderBottom: "1px solid var(--tv-color-border)", background: "var(--tv-color-bg)" }}>
        <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</span>
        <button type="button" onClick={() => dockPanel(id)} aria-label={`Put ${title} back`} title="Put it back in the side panel" data-name="floating-panel-dock"
          style={{ width: 24, height: 24, border: "none", borderRadius: 4, background: "transparent", color: "inherit", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden><rect x="2.5" y="2.5" width="11" height="11" rx="1.5" /><path d="M10 2.5v11" /></svg>
        </button>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflow: "auto", position: "relative" }}>{children}</div>
      <ResizeEdges id={id} rect={rect} />
    </div>
  );
}
