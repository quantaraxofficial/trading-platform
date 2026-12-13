"use client";

// A chat's ⋯ menu (private chats, group chats, a collab's chat): export it (Markdown, JSON with role /
// content for other AI tools, or copy as text), delete it for me (backend core/chat_clear: the messages
// until now are hidden on my side only; the others keep theirs), and the group's rename when given.
import React, { useEffect, useRef, useState } from "react";
import { collabApi, type ChatMessage } from "../../lib/collab/session";

const nameOf = (m: ChatMessage, uid: string) => (m.author === uid ? "You" : m.author_name || "Someone");
const lineOf = (m: ChatMessage) => m.kind === "file" ? `[file] ${m.attachment?.name || ""} ${m.text || ""}`.trim() : m.text;

function download(name: string, body: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([body], { type }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default function ChatActionsMenu({ uid, title, messages, clearKey, onCleared, onRename }: {
  uid: string; title: string; messages: ChatMessage[]; clearKey: string; onCleared: () => void; onRename?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) { setOpen(false); setConfirm(false); } };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  const list = messages.filter(m => m.kind !== "system" && !m.pending && !m.upload);
  const file = title.replace(/[^\w\- ]+/g, "").trim().slice(0, 40) || "chat";
  const md = () => `# ${title}\n\n_Exported from VelorisCharts · ${new Date().toLocaleString()}_\n\n` +
    list.map(m => `**${nameOf(m, uid)}** (${new Date(m.time).toLocaleString()}): ${lineOf(m)}`).join("\n\n") + "\n";
  const json = () => JSON.stringify({ title, exported: new Date().toISOString(),
    messages: list.map(m => ({ role: m.author === uid ? "user" : "assistant", name: nameOf(m, uid), time: new Date(m.time).toISOString(), content: lineOf(m) })) }, null, 2);
  const text = () => `${title}\n\n` + list.map(m => `${nameOf(m, uid)}: ${lineOf(m)}`).join("\n");
  const item: React.CSSProperties = { display: "block", width: "100%", textAlign: "left", padding: "7px 12px", background: "none", border: 0, color: "var(--tv-co-text, var(--tv-color-text))", fontSize: 13, cursor: "pointer", whiteSpace: "nowrap" };
  const clear = async () => {
    try { await collabApi(uid, "chats/clear/", { method: "POST", body: { key: clearKey } }); setOpen(false); setConfirm(false); onCleared(); }
    catch (e: any) { setNote(e?.message || "Couldn't delete the chat"); }
  };
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button className="tv-co-iconbtn small" title="Chat options" aria-label="Chat options" aria-expanded={open} onClick={() => setOpen(o => !o)} data-name="chat-actions">
        <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden><circle cx="4" cy="9" r="1.4" /><circle cx="9" cy="9" r="1.4" /><circle cx="14" cy="9" r="1.4" /></svg>
      </button>
      {open && (
        <div role="menu" style={{ position: "absolute", right: 0, top: "calc(100% + 4px)", zIndex: 50, minWidth: 230, padding: "4px 0", borderRadius: 8,
          background: "var(--st-menu-bg, var(--tv-color-pane-bg, #1e222d))", border: "1px solid var(--tv-color-border)", boxShadow: "0 8px 24px rgba(0,0,0,.4)" }}>
          {onRename && <button type="button" style={item} onClick={() => { setOpen(false); onRename(); }}>✎ Rename the group</button>}
          <button type="button" style={item} disabled={!list.length} onClick={() => { download(`${file}.md`, md(), "text/markdown"); setOpen(false); }}>⇩ Export as Markdown (.md)</button>
          <button type="button" style={item} disabled={!list.length} onClick={() => { download(`${file}.json`, json(), "application/json"); setOpen(false); }}>⇩ Export as JSON (for other AIs)</button>
          <button type="button" style={item} disabled={!list.length} onClick={() => navigator.clipboard?.writeText(text()).then(() => { setNote("Copied"); setTimeout(() => { setNote(""); setOpen(false); }, 900); })}>⧉ Copy as text</button>
          <div style={{ height: 1, background: "var(--tv-color-border)", margin: "4px 0" }} />
          {confirm ? (
            <div style={{ padding: "6px 12px", fontSize: 12 }}>
              <div style={{ marginBottom: 6 }}>Delete this chat for you? The others keep their messages.</div>
              <button type="button" className="tv-co-btn danger" style={{ height: 28 }} onClick={clear}>Delete for me</button>
              <button type="button" className="tv-co-btn secondary" style={{ height: 28, marginLeft: 6 }} onClick={() => setConfirm(false)}>Cancel</button>
            </div>
          ) : <button type="button" style={{ ...item, color: "#f23645" }} onClick={() => setConfirm(true)}>🗑 Delete chat (for me)</button>}
          {note && <div style={{ padding: "4px 12px", fontSize: 12, color: "var(--tv-color-text-muted)" }}>{note}</div>}
        </div>
      )}
    </div>
  );
}
