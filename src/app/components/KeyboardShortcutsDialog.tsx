"use client";

import React, { useEffect, useState, useSyncExternalStore } from "react";
import { Search, X } from "lucide-react";
import { keyLabel } from "../lib/appShortcuts";
import { actionOnKeys, comboOf, isChanged, keysOf, onShortcutsChange, resetAllKeys, setKeys, shortcutActions, type ShortcutAction } from "../lib/shortcuts";
import { usePremiumExtras } from "@/lib/access";

// Every shortcut on the site (lib/shortcuts), each one changeable: click its keys, press the new ones
// (Esc cancels, Backspace / Delete clears). Keys another action has are moved here after asking.
let version = 0;
const sub = (f: () => void) => onShortcutsChange(() => { version++; f(); });

export default function KeyboardShortcutsDialog({ onClose }: { onClose: () => void }) {
  useSyncExternalStore(sub, () => version, () => 0);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [clash, setClash] = useState<{ id: string; keys: string; other: ShortcutAction } | null>(null);
  const extras = usePremiumExtras();
  const q = query.trim().toLowerCase();

  // Esc closes the dialog, unless a shortcut is being set (then it cancels that)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editing) {
        e.preventDefault(); e.stopPropagation();
        if (e.key === "Escape") { setEditing(null); return; }
        if ((e.key === "Backspace" || e.key === "Delete") && !e.ctrlKey && !e.altKey && !e.shiftKey) { setKeys(editing, ""); setEditing(null); return; }
        const c = comboOf(e);
        if (!c) return;
        const other = actionOnKeys(c, editing);
        if (other) setClash({ id: editing, keys: c, other }); else setKeys(editing, c);
        setEditing(null);
        return;
      }
      if (e.key === "Escape") { e.stopPropagation(); if (clash) setClash(null); else onClose(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [editing, clash, onClose]);

  const acts = shortcutActions().filter(a => !a.premium || extras);
  const shown = acts.filter(a => !q || a.label.toLowerCase().includes(q) || keysOf(a).toLowerCase().includes(q) || a.group.toLowerCase().includes(q));
  const groups = Array.from(new Set(shown.map(a => a.group)));
  const keysView = (keys: string) => keys ? keys.split("+").map((k, i) => (
    <React.Fragment key={i}>{i > 0 && "+"}<span style={{ padding: "1px 6px", borderRadius: 4, border: "1px solid var(--tv-color-border)", color: "var(--tv-color-text)", fontWeight: 600, lineHeight: "18px" }}>{keyLabel(k)}</span></React.Fragment>
  )) : <span style={{ fontStyle: "italic" }}>none</span>;

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 10005, display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.4)" }}
      onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div data-shortcut-capture role="dialog" aria-label="Keyboard shortcuts" style={{
        width: 600, maxWidth: "calc(100vw - 32px)", height: 680, maxHeight: "calc(100dvh - 32px)",
        display: "flex", flexDirection: "column", backgroundColor: "var(--tv-color-pane-bg)", color: "var(--tv-color-text)",
        border: "1px solid var(--tv-color-border)", borderRadius: 8, boxShadow: "0 8px 32px rgba(0,0,0,0.2)", overflow: "hidden",
      }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 20px", height: 64, flexShrink: 0 }}>
          <span style={{ fontSize: 20, fontWeight: 600 }}>Keyboard shortcuts</span>
          <button onClick={onClose} className="tv-icon-btn" style={{ width: 28, height: 28, color: "var(--tv-color-text)" }} aria-label="Close"><X size={22} strokeWidth={1.25} /></button>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, height: 42, padding: "0 20px", flexShrink: 0, borderTop: "1px solid var(--tv-color-border)", borderBottom: "1px solid var(--tv-color-border)" }}>
          <Search size={18} strokeWidth={1.25} style={{ color: "var(--tv-color-text-muted)", flexShrink: 0 }} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search" autoFocus
            style={{ flex: 1, border: "none", outline: "none", background: "transparent", color: "var(--tv-color-text)", fontSize: 15 }} />
          <button type="button" onClick={resetAllKeys} data-name="shortcuts-reset-all" style={{ border: "1px solid var(--tv-color-border)", background: "transparent", color: "var(--tv-color-text)", borderRadius: 4, padding: "3px 10px", fontSize: 12, cursor: "pointer" }}>Reset all</button>
        </div>
        <div style={{ padding: "8px 20px 0", fontSize: 12, color: "var(--tv-color-text-muted)" }}>Click a shortcut to change it, then press the new keys. Esc cancels, Backspace removes it.</div>
        {clash && (
          <div role="alert" style={{ margin: "8px 20px 0", padding: "8px 10px", borderRadius: 6, border: "1px solid #f7a600", fontSize: 13, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ flex: 1 }}><b>{clash.keys}</b> is already used by “{clash.other.label}”. Move it here (that one will have no shortcut)?</span>
            <button type="button" onClick={() => { setKeys(clash.other.id, ""); setKeys(clash.id, clash.keys); setClash(null); }} style={{ background: "#2962FF", color: "#fff", border: "none", borderRadius: 4, padding: "4px 10px", cursor: "pointer" }}>Move</button>
            <button type="button" onClick={() => setClash(null)} style={{ background: "transparent", color: "var(--tv-color-text)", border: "1px solid var(--tv-color-border)", borderRadius: 4, padding: "4px 10px", cursor: "pointer" }}>Cancel</button>
          </div>
        )}
        <div style={{ flex: 1, overflowY: "auto", padding: "4px 0 12px" }}>
          {groups.length === 0 && <div style={{ padding: "32px 20px", textAlign: "center", color: "var(--tv-color-text-muted)", fontSize: 14 }}>No shortcuts match “{query}”</div>}
          {groups.map(g => (
            <div key={g}>
              <div style={{ padding: "16px 20px 6px", fontSize: 11, color: "var(--tv-color-text-muted)", letterSpacing: "0.4px", textTransform: "uppercase" }}>{g}</div>
              {shown.filter(a => a.group === g).map(a => (
                <div key={a.id} data-shortcut-id={a.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, padding: "0 20px", minHeight: 34, fontSize: 14 }}>
                  <span>{a.label}</span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                    {isChanged(a) && <button type="button" title={`Back to ${a.def || "none"}`} onClick={() => setKeys(a.id, null)} style={{ background: "none", border: "none", color: "var(--tv-color-text-muted)", cursor: "pointer", fontSize: 12 }}>↺</button>}
                    <button type="button" disabled={a.fixed} onClick={() => setEditing(a.id)} title={a.fixed ? "Fixed" : "Change"}
                      style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--tv-color-text-muted)", fontSize: 12, background: editing === a.id ? "rgba(41,98,255,0.15)" : "transparent",
                        border: editing === a.id ? "1px solid #2962FF" : "1px solid transparent", borderRadius: 4, padding: "2px 4px", cursor: a.fixed ? "default" : "pointer" }}>
                      {editing === a.id ? <span style={{ color: "#2962FF" }}>Press keys…</span> : keysView(keysOf(a))}
                    </button>
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
