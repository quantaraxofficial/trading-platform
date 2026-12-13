"use client";

// Signals and filters (premium; from the Telegram and Discord dialogs, or voice "open signal settings"):
//  - which symbols' buy / sell messages and strategy signals go out: all, only these, all except these
//  - strategy signals (a Pine strategy on the chart entering / exiting live) to Telegram, Discord or both
//  - chats on this site (group chats, collabs, private chats) that get the signals and / or buy / sell messages
// Settings: lib/messageFilters.
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@/context/AuthContext";
import { useEscapeClose } from "../lib/useEscapeClose";
import { parseSymbols, setMessagePrefs, useMessagePrefs, useSignalTabs, thisTabId, type SiteTarget, type SymbolMode } from "../lib/messageFilters";
import { collabApi } from "../lib/collab/session";
import { sentToast } from "../lib/telegramAlerts";
import { useDms, refreshDms } from "../lib/collab/dms";

export default function SignalsDialog({ onClose }: { onClose: () => void }) {
  useEscapeClose(onClose);
  const { user } = useAuth();
  const p = useMessagePrefs();
  const dms = useDms();
  const openTabs = useSignalTabs();
  const me = thisTabId();
  const pickedGone = !!p.signalTab && !openTabs.some(t => t.id === p.signalTab);
  const [symbolsText, setSymbolsText] = useState(p.symbols.join(", "));
  const [rooms, setRooms] = useState<{ token: string; name: string }[]>([]);
  useEffect(() => {
    if (!user?.uid) return;
    refreshDms();
    collabApi<{ rooms: { token: string; name: string; owner_name?: string; pending?: boolean }[] }>(user.uid, "rooms/")
      .then(d => setRooms((d.rooms || []).filter(r => !r.pending).map(r => ({ token: r.token, name: `${r.name || "Collab"}${r.owner_name ? ` · ${r.owner_name}` : ""}` })))).catch(() => setRooms([]));
  }, [user?.uid]);

  const options: SiteTarget[] = [
    ...dms.groups.map(g => ({ kind: "group" as const, token: g.token, name: g.name })),
    ...rooms.map(r => ({ kind: "collab" as const, token: r.token, name: r.name || "Collab" })),
    ...dms.conversations.map(c => ({ kind: "dm" as const, token: c.token, partner: c.partner.uid, name: c.partner.name })),
  ];
  const same = (a: SiteTarget, b: SiteTarget) => a.kind === b.kind && a.token === b.token && a.partner === b.partner;
  const picked = (t: SiteTarget) => p.siteTargets.some(x => same(x, t));
  const toggle = (t: SiteTarget) => {
    const on = !picked(t);
    setMessagePrefs({ siteTargets: on ? [...p.siteTargets, t] : p.siteTargets.filter(x => !same(x, t)) });
    const what = [p.siteSignals && "strategy signals", p.siteTrades && "buy and sell messages"].filter(Boolean).join(" and ") || "signals";
    sentToast(on ? `Connected: ${what} will be posted in ${t.name}` : `Disconnected: nothing more is posted in ${t.name}`);
  };
  const label = { group: "Group", collab: "Collab", dm: "Chat" } as const;

  const muted: React.CSSProperties = { fontSize: 12, color: "var(--tv-color-text-muted, #868993)" };
  const row: React.CSSProperties = { padding: "12px 0", borderTop: "1px solid var(--tv-color-border, #2a2e39)" };
  const check = (on: boolean, set: (v: boolean) => void, text: React.ReactNode, testid?: string) => (
    <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", padding: "4px 0" }} data-testid={testid}>
      <input type="checkbox" checked={on} onChange={e => set(e.target.checked)} style={{ width: 16, height: 16, accentColor: "var(--tv-color-accent, #7c3aed)" }} />
      <span>{text}</span>
    </label>
  );

  return createPortal(
    <div onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 4100, background: "rgba(0,0,0,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-label="Signals and filters" data-testid="signals-dialog"
        style={{ width: 480, maxWidth: "100%", maxHeight: "calc(100vh - 32px)", overflowY: "auto", background: "var(--st-menu-bg, var(--tv-color-pane-bg, #1e222d))", color: "var(--tv-color-text, #d1d4dc)", borderRadius: 10, padding: 20, fontSize: 14, boxShadow: "0 8px 32px rgba(0,0,0,.45)" }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 6 }}>
          <b style={{ fontSize: 18, flex: 1 }}>Signals and filters</b>
          <button type="button" aria-label="Close" onClick={onClose} style={{ width: 32, height: 32, border: 0, background: "transparent", color: "inherit", fontSize: 18, cursor: "pointer" }}>×</button>
        </div>
        <p style={{ ...muted, margin: "0 0 4px" }}>What&apos;s sent to Telegram, Discord and your chats here, besides alerts.</p>

        <div style={row}>
          <b>Symbols</b>
          <div style={muted}>Buy / sell messages and strategy signals for…</div>
          <div style={{ display: "flex", gap: 14, margin: "8px 0" }}>
            {([["all", "All symbols"], ["only", "Only these"], ["except", "All except these"]] as [SymbolMode, string][]).map(([m, t]) => (
              <label key={m} style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                <input type="radio" name="sig-mode" checked={p.mode === m} onChange={() => setMessagePrefs({ mode: m })} />{t}
              </label>
            ))}
          </div>
          {p.mode !== "all" && <input value={symbolsText} aria-label="Symbols" placeholder="BTCUSDT, XAUUSD, EURUSD" data-no-translate
            onChange={e => setSymbolsText(e.target.value)} onBlur={() => { const s = parseSymbols(symbolsText); setMessagePrefs({ symbols: s }); setSymbolsText(s.join(", ")); }}
            style={{ width: "100%", boxSizing: "border-box", height: 32, padding: "0 10px", borderRadius: 6, border: "1px solid var(--tv-color-border, #2a2e39)", background: "transparent", color: "inherit", fontSize: 13 }} />}
        </div>

        <div style={row}>
          <b>Strategy signals</b>
          <div style={muted}>A strategy on your chart entering or exiting on the live bar (not its history), sent as it happens.</div>
          {check(p.signalsTelegram, v => setMessagePrefs({ signalsTelegram: v }), "To Telegram", "signals-telegram")}
          {check(p.signalsDiscord, v => setMessagePrefs({ signalsDiscord: v }), "To Discord", "signals-discord")}
          <div style={{ ...muted, marginTop: 8 }}>Which strategies send their signals (everywhere: Telegram, Discord and chats here):</div>
          <div style={{ marginTop: 4 }} data-testid="signals-strategies">
            {!p.strategies.length ? <div style={{ ...muted, padding: "4px 0" }}>Run a strategy on the chart and it&apos;s listed here.</div>
              : p.strategies.map(n => <React.Fragment key={n}>{check(!p.mutedStrategies.includes(n),
                  v => setMessagePrefs({ mutedStrategies: v ? p.mutedStrategies.filter(x => x !== n) : [...p.mutedStrategies, n] }),
                  <span data-no-translate>{n}</span>)}</React.Fragment>)}
          </div>
        </div>

        <div style={row} data-testid="signals-tabs">
          <b>Which tab sends</b>
          <div style={muted}>With the site open in several tabs, each running strategies: send signals from every tab, or only one.</div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0", cursor: "pointer" }}>
            <input type="radio" name="sig-tab" checked={!p.signalTab} onChange={() => setMessagePrefs({ signalTab: null })} />Every tab
          </label>
          {openTabs.map((t, i) => (
            <label key={t.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 0", cursor: "pointer" }}>
              <input type="radio" name="sig-tab" checked={p.signalTab === t.id} onChange={() => setMessagePrefs({ signalTab: t.id })} />
              <span data-no-translate>Tab {i + 1}: {t.label || "Chart"}</span>
              {t.id === me && <span style={muted}>(this tab)</span>}
            </label>
          ))}
          {pickedGone && <div style={{ ...muted, color: "#f23645" }}>The tab you picked is closed: no signals are sent until you pick another tab or Every tab.</div>}
        </div>

        <div style={row}>
          <b>Chats on this site</b>
          <div style={muted}>Posted as your message in the chats you pick.</div>
          {check(p.siteSignals, v => setMessagePrefs({ siteSignals: v }), "Strategy signals")}
          {check(p.siteTrades, v => setMessagePrefs({ siteTrades: v }), "Buy and sell messages")}
          <div style={{ maxHeight: 200, overflowY: "auto", marginTop: 6, border: "1px solid var(--tv-color-border, #2a2e39)", borderRadius: 6, padding: "4px 10px" }} data-testid="signals-chats">
            {!options.length ? <div style={{ ...muted, padding: "6px 0" }}>No group chats, collabs or chats yet.</div>
              : options.map(t => (
                <label key={`${t.kind}:${t.token}:${t.partner || ""}`} style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 0", cursor: "pointer" }}>
                  <input type="checkbox" checked={picked(t)} onChange={() => toggle(t)} style={{ width: 16, height: 16, accentColor: "var(--tv-color-accent, #7c3aed)" }} />
                  <span style={{ flex: 1 }} data-no-translate>{t.name}</span>
                  <span style={muted}>{label[t.kind]}</span>
                </label>
              ))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
