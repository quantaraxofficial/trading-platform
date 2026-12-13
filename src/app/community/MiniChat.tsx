"use client";

// A small chat window over the community pages: "Message" on a profile opens the private chat here,
// movable by its title bar; the account menu's Message center opens it on the list of chats and groups. The same conversations as the chart's Chats panel (collab/ChatsPanel).
import React, { useRef, useState } from "react";
import { X } from "lucide-react";
import ChatsPanel, { type OpenChat } from "../components/collab/ChatsPanel";
import { useEscapeClose } from "../lib/useEscapeClose";

const W = 380, H = 520;

export default function MiniChat({ chat, title, onClose }: { chat: OpenChat | null; title: string; onClose: () => void }) {
  const [open, setOpen] = useState<OpenChat | null>(chat);
  const [pos, setPos] = useState(() => ({
    x: Math.max(8, (typeof window !== "undefined" ? window.innerWidth : 1200) - W - 24),
    y: Math.max(8, (typeof window !== "undefined" ? window.innerHeight : 800) - H - 24),
  }));
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  useEscapeClose(onClose);
  return (
    <div role="dialog" aria-label={`Chat with ${title}`} data-testid="mini-chat"
      style={{
        position: "fixed", left: pos.x, top: pos.y, width: W, height: H, maxWidth: "calc(100vw - 16px)", maxHeight: "calc(100vh - 16px)",
        zIndex: 4000, display: "flex", flexDirection: "column", borderRadius: 12, overflow: "hidden",
        boxShadow: "0 12px 40px rgba(0,0,0,.55)", border: "1px solid rgba(180,180,190,.45)", fontSize: 14,
        // (the chart's colours, which the chat panel uses, aren't set on these pages)
        background: "#131722", color: "#d1d4dc",
        ["--tv-color-pane-bg" as any]: "#131722", ["--tv-color-bg" as any]: "#131722", ["--tv-color-text" as any]: "#d1d4dc",
        ["--tv-color-text-muted" as any]: "#868993", ["--tv-color-border" as any]: "#2a2e39", ["--tv-color-item-hover" as any]: "#2a2e39",
      }}>
      <div
        onPointerDown={e => {
          if ((e.target as HTMLElement).closest("button")) return;
          drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={e => {
          if (!drag.current) return;
          setPos({ x: Math.max(0, Math.min(window.innerWidth - 120, e.clientX - drag.current.dx)), y: Math.max(0, Math.min(window.innerHeight - 40, e.clientY - drag.current.dy)) });
        }}
        onPointerUp={() => { drag.current = null; }}
        style={{ display: "flex", alignItems: "center", gap: 8, height: 36, padding: "0 6px 0 12px", cursor: "move", flex: "none",
          background: "var(--tv-color-accent)", color: "var(--tv-color-on-accent)", userSelect: "none" }}>
        <span style={{ flex: 1, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{title}</span>
        <button type="button" aria-label="Close the chat" onClick={onClose}
          style={{ width: 28, height: 28, display: "inline-flex", alignItems: "center", justifyContent: "center", border: 0, borderRadius: 6, background: "transparent", color: "var(--tv-color-on-accent)", cursor: "pointer" }}>
          <X size={16} />
        </button>
      </div>
      <div style={{ flex: 1, minHeight: 0, position: "relative" }}>
        <ChatsPanel open={open} onOpen={setOpen} />
      </div>
    </div>
  );
}
