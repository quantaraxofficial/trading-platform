"use client";

// The voice assistant's history button (a clock): a dropdown of its conversations (lib/voice/chats) —
// New chat, open one, rename, delete, export (Markdown, JSON for other AI tools, or copy as text).
import React, { useEffect, useRef, useState } from "react";
import { chatAsText, deleteChat, downloadChat, renameChat, useVoiceChats, type VoiceChat } from "../lib/voice/chats";
import { clearVoiceChat, openVoiceChat } from "../lib/voice/assistant";

const when = (t: number) => {
  const d = new Date(t), now = new Date();
  return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString([], { day: "numeric", month: "short" });
};

function Row({ c, current, onDone }: { c: VoiceChat; current: boolean; onDone: () => void }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(c.title);
  const [menu, setMenu] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [copied, setCopied] = useState(false);
  const small: React.CSSProperties = { background: "none", border: 0, color: "var(--tv-color-text-muted)", cursor: "pointer", padding: "2px 4px", fontSize: 12 };
  const item: React.CSSProperties = { display: "block", width: "100%", textAlign: "left", padding: "6px 10px", background: "none", border: 0, color: "var(--tv-color-text)", fontSize: 12, cursor: "pointer", whiteSpace: "nowrap" };
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", gap: 4, padding: "6px 8px", borderRadius: 6, background: current ? "var(--tv-color-item-hover, #2a2e39)" : undefined }}>
      {editing ? (
        <input autoFocus value={title} onChange={e => setTitle(e.target.value)} aria-label="Chat name"
          onKeyDown={e => { e.stopPropagation(); if (e.key === "Enter") { renameChat(c.id, title); setEditing(false); } if (e.key === "Escape") { setTitle(c.title); setEditing(false); } }}
          onBlur={() => { renameChat(c.id, title); setEditing(false); }}
          style={{ flex: 1, minWidth: 0, height: 26, padding: "0 6px", borderRadius: 4, border: "1px solid var(--tv-color-accent, #7c3aed)", background: "var(--tv-color-pane-bg)", color: "var(--tv-color-text)", fontSize: 13 }} />
      ) : (
        <button type="button" onClick={() => { openVoiceChat(c.id); onDone(); }} title={c.title}
          style={{ flex: 1, minWidth: 0, textAlign: "left", background: "none", border: 0, color: "var(--tv-color-text)", cursor: "pointer", padding: 0 }}>
          <div style={{ fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: current ? 600 : 400 }}>{c.title}</div>
          <div style={{ fontSize: 11, color: "var(--tv-color-text-muted)" }}>{when(c.updatedAt)} · {c.messages.length} message{c.messages.length === 1 ? "" : "s"}</div>
        </button>
      )}
      {!editing && <>
        <button type="button" style={small} title="Rename" aria-label="Rename" onClick={() => setEditing(true)}>✎</button>
        <button type="button" style={small} title="Export" aria-label="Export" onClick={() => setMenu(m => !m)}>⇩</button>
        {confirmDel
          ? <button type="button" style={{ ...small, color: "#f23645", fontWeight: 600 }} onClick={() => deleteChat(c.id)}>Delete?</button>
          : <button type="button" style={small} title="Delete" aria-label="Delete" onClick={() => { setConfirmDel(true); setTimeout(() => setConfirmDel(false), 3000); }}>🗑</button>}
      </>}
      {menu && (
        <div style={{ position: "absolute", right: 8, top: "100%", zIndex: 5, background: "var(--st-menu-bg, var(--tv-color-pane-bg, #1e222d))", border: "1px solid var(--tv-color-border)", borderRadius: 6, padding: "4px 0", boxShadow: "0 6px 20px rgba(0,0,0,.35)" }}>
          <button type="button" style={item} onClick={() => { downloadChat(c, "md"); setMenu(false); }}>Download as Markdown (.md)</button>
          <button type="button" style={item} onClick={() => { downloadChat(c, "json"); setMenu(false); }}>Download as JSON (for other AIs)</button>
          <button type="button" style={item} onClick={() => { navigator.clipboard?.writeText(chatAsText(c)).then(() => { setCopied(true); setTimeout(() => { setCopied(false); setMenu(false); }, 900); }); }}>
            {copied ? "Copied ✓" : "Copy as text (paste into another AI)"}
          </button>
        </div>
      )}
    </div>
  );
}

export default function VoiceChatsMenu({ iconBtn }: { iconBtn: React.CSSProperties }) {
  const { chats, currentId } = useVoiceChats();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // Placed from the button on the screen, kept inside it: in the narrow assistant panel a list
  // hanging off the button's right edge went off the left side, cut off
  const [at, setAt] = useState<{ left: number; top: number; width: number } | null>(null);
  const place = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.min(300, window.innerWidth - 16);
    setAt({ width, top: r.bottom + 6, left: Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)) });
  };
  useEffect(() => {
    if (!open) return;
    place();
    window.addEventListener("resize", place);
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); window.removeEventListener("resize", place); };
  }, [open]);
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button type="button" className="tv-icon-btn" style={iconBtn} title="Your chats" aria-label="Your chats" aria-expanded={open} onClick={() => setOpen(o => !o)} data-name="voice-chats">
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden><circle cx="9" cy="9" r="6.5" /><path d="M9 5.5V9l2.5 1.5" /></svg>
      </button>
      {open && (
        <div role="menu" data-testid="voice-chats-menu"
          style={{ position: "fixed", left: at?.left ?? 8, top: at?.top ?? 0, zIndex: 1000, width: at?.width ?? 300, maxHeight: `min(420px, calc(100vh - ${(at?.top ?? 0) + 12}px))`, visibility: at ? "visible" : "hidden", overflowY: "auto", padding: 6, borderRadius: 8,
            background: "var(--st-menu-bg, var(--tv-color-pane-bg, #1e222d))", border: "1px solid var(--tv-color-border)", boxShadow: "0 10px 28px rgba(0,0,0,.4)" }}>
          <button type="button" onClick={() => { clearVoiceChat(); setOpen(false); }}
            style={{ display: "flex", alignItems: "center", gap: 6, width: "100%", padding: "8px 10px", marginBottom: 4, borderRadius: 6, border: "1px dashed var(--tv-color-accent, #7c3aed)", background: "none", color: "var(--tv-color-accent, #7c3aed)", fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
            + New chat
          </button>
          {chats.length === 0
            ? <div style={{ padding: "10px", fontSize: 12, color: "var(--tv-color-text-muted)" }}>Your conversations will be listed here.</div>
            : chats.map(c => <Row key={c.id} c={c} current={c.id === currentId} onDone={() => setOpen(false)} />)}
        </div>
      )}
    </div>
  );
}
