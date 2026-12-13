"use client";

// Settings → Shared (premium accounts with the extras): share your settings on your account, find
// other people's and apply them (lib/sharedSettings). Applying asks first, keeps a copy of what it
// replaces ("Restore my previous settings") and reloads with them, as Import does.
import React, { useEffect, useState } from "react";
import { useEscapeClose } from "../lib/useEscapeClose";
import { applyShared, getShared, listShared, removeShared, restoreBackup, settingsBackup, shareMine, type SharedItem } from "../lib/sharedSettings";

type C = { panel: string; text: string; muted: string; border: string; hover: string };

const kb = (n: number) => (n > 1_000_000 ? `${(n / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} KB`);

export default function SharedSettingsDialog({ c, uid, accountName, onClose }: { c: C; uid: string; accountName?: string | null; onClose: () => void }) {
  useEscapeClose(onClose);
  const [q, setQ] = useState("");
  const [data, setData] = useState<{ items: SharedItem[]; mine: SharedItem[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<SharedItem | null>(null);
  const backup = settingsBackup();

  const reload = (query = q) => listShared(uid, query).then(d => { setData(d); setError(null); }, e => setError(e.message));
  useEffect(() => { const t = setTimeout(() => reload(q), 250); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  const share = async () => {
    if (!name.trim()) return;
    setBusy("share");
    try { await shareMine(uid, name.trim(), desc.trim(), { name: accountName }); setName(""); setDesc(""); await reload(); }
    catch (e: any) { setError(e.message); }
    setBusy(null);
  };
  const apply = async (it: SharedItem) => {
    setBusy(`apply:${it.id}`);
    try {
      const full = await getShared(uid, it.id);
      if (!full.data) throw new Error("That settings file is empty");
      await applyShared(full.data, `${it.name} · ${it.owner.name}`, uid);   // (reloads the page)
    } catch (e: any) { setError(e.message); setBusy(null); setConfirm(null); }
  };
  const remove = async (it: SharedItem) => {
    setBusy(`rm:${it.id}`);
    try { await removeShared(uid, it.id); await reload(); } catch (e: any) { setError(e.message); }
    setBusy(null);
  };

  const input: React.CSSProperties = { height: 34, boxSizing: "border-box", borderRadius: 6, border: `1px solid ${c.border}`, padding: "0 10px", fontSize: 14, background: "transparent", color: c.text, outline: "none" };
  const btn: React.CSSProperties = { height: 32, padding: "0 12px", borderRadius: 6, border: `1px solid ${c.border}`, background: "transparent", color: c.text, fontSize: 13, cursor: "pointer", whiteSpace: "nowrap" };
  const primary: React.CSSProperties = { ...btn, border: "none", background: "var(--tv-color-accent)", color: "var(--tv-color-on-accent)" };
  const row = (it: SharedItem, mine: boolean) => (
    <div key={it.id} data-name="shared-settings-item" style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 4px", borderBottom: `1px solid ${c.border}` }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.name}</div>
        <div style={{ fontSize: 12, color: c.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {mine ? "Yours" : `by ${it.owner.name}`} · {it.uses} use{it.uses === 1 ? "" : "s"} · {kb(it.size)}{it.description ? ` · ${it.description}` : ""}
        </div>
      </div>
      {mine
        ? <button type="button" style={btn} disabled={!!busy} onClick={() => remove(it)} aria-label={`Remove ${it.name}`}>Remove</button>
        : <button type="button" style={primary} disabled={!!busy} onClick={() => setConfirm(it)} data-name="shared-settings-apply">Apply</button>}
    </div>
  );

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 10002, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.35)" }} onMouseDown={onClose}>
      <div role="dialog" aria-label="Shared settings" data-name="shared-settings-dialog" onMouseDown={e => e.stopPropagation()}
        style={{ width: 560, maxWidth: "calc(100vw - 32px)", maxHeight: "calc(100vh - 40px)", display: "flex", flexDirection: "column", background: c.panel, color: c.text, borderRadius: 8, boxShadow: "0 2px 24px rgba(0,0,0,0.35)" }}>
        <div style={{ display: "flex", alignItems: "center", padding: "20px 20px 8px" }}>
          <div style={{ flex: 1, fontSize: 20, fontWeight: 600 }}>Shared settings</div>
          <button type="button" aria-label="Close" onClick={onClose} style={{ ...btn, border: "none", width: 32, padding: 0, fontSize: 18 }}>✕</button>
        </div>
        <div style={{ padding: "0 20px", fontSize: 13, color: c.muted, lineHeight: "19px" }}>
          Share your chart look, theme, layout, floating panels and templates with other premium traders, or use theirs. Your watchlists, chart tabs, replays and alert delivery are never shared.
        </div>
        {error && <div role="alert" style={{ margin: "10px 20px 0", fontSize: 13, color: "#f23645" }}>{error}</div>}
        {backup && (
          <div style={{ margin: "12px 20px 0", padding: "10px 12px", borderRadius: 6, border: `1px solid ${c.border}`, display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}>
            <span style={{ flex: 1 }}>You applied “{backup.from}”.</span>
            <button type="button" style={btn} onClick={() => restoreBackup()} data-name="shared-settings-restore">Restore my previous settings</button>
          </div>
        )}
        <div style={{ padding: "14px 20px 4px", fontSize: 14, fontWeight: 600 }}>Share mine</div>
        <div style={{ display: "flex", gap: 8, padding: "0 20px" }}>
          <input value={name} onChange={e => setName(e.target.value)} placeholder="Name, e.g. Night desk" maxLength={80} style={{ ...input, flex: 1 }} aria-label="Name" />
          <input value={desc} onChange={e => setDesc(e.target.value)} placeholder="What it is (optional)" maxLength={300} style={{ ...input, flex: 1.4 }} aria-label="Description" />
          <button type="button" style={primary} disabled={!name.trim() || !!busy} onClick={share} data-name="shared-settings-share">{busy === "share" ? "Sharing…" : "Share"}</button>
        </div>
        <div style={{ padding: "16px 20px 4px", display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: 14, fontWeight: 600, flex: 1 }}>Find settings</span>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search by name or trader" style={{ ...input, width: 220 }} aria-label="Search shared settings" />
        </div>
        <div style={{ flex: 1, minHeight: 120, overflowY: "auto", padding: "0 20px 16px" }}>
          {data === null ? <div style={{ padding: 16, color: c.muted, fontSize: 13 }}>Loading…</div> : <>
            {data.mine.map(it => row(it, true))}
            {data.items.length === 0
              ? <div style={{ padding: 16, color: c.muted, fontSize: 13 }}>{q ? "Nothing matches" : "Nobody has shared settings yet"}</div>
              : data.items.map(it => row(it, false))}
          </>}
        </div>
      </div>
      {confirm && (
        <div style={{ position: "fixed", inset: 0, zIndex: 10003, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.35)" }} onMouseDown={e => { e.stopPropagation(); if (!busy) setConfirm(null); }}>
          <div role="dialog" aria-label="Apply shared settings" onMouseDown={e => e.stopPropagation()}
            style={{ width: 440, maxWidth: "calc(100vw - 32px)", background: c.panel, color: c.text, borderRadius: 8, boxShadow: "0 2px 24px rgba(0,0,0,0.35)", padding: "24px 28px 20px" }}>
            <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 10 }}>Use “{confirm.name}”?</div>
            <div style={{ fontSize: 14, lineHeight: "21px" }}>
              {confirm.owner.name}&apos;s chart look, theme, layout, floating panels and templates replace yours, and the page reloads with them. Your watchlists and chart tabs stay. You can go back with “Restore my previous settings”.
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 20 }}>
              <button type="button" style={btn} disabled={!!busy} onClick={() => setConfirm(null)}>Cancel</button>
              <button type="button" style={primary} disabled={!!busy} onClick={() => apply(confirm)} data-name="shared-settings-confirm">{busy ? "Applying…" : "Apply"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
