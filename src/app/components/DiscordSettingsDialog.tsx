"use client";

// Discord (the left toolbar's Discord button, premium with the extras): paste a channel's webhook link
// for alerts and one for buy / sell messages (blank: the alerts channel), send a test, remove; turn
// Discord on for every alert. (lib/discordAlerts; backend core/discord_alerts.py.)
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@/context/AuthContext";
import { useAlerts, DEFAULT_NOTIFY } from "@/context/AlertsContext";
import { useEscapeClose } from "../lib/useEscapeClose";
import SignalsDialog from "./SignalsDialog";
import { sentToast } from "../lib/telegramAlerts";
import { discordClear, discordSet, discordStatus, discordTest, tradesToDiscord, setTradesToDiscord, type DiscordDest, type DiscordStatus } from "../lib/discordAlerts";

export function DiscordIcon({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" aria-hidden>
      <path d="M9.5 8.2c1.4-.6 2.9-1 4.5-1s3.1.4 4.5 1c1.9 2.7 2.8 5.7 2.6 9.2-1.3 1-2.7 1.7-4.2 2.1l-.9-1.5M11 18l-.9 1.5c-1.5-.4-2.9-1.1-4.2-2.1-.2-3.5.7-6.5 2.6-9.2" />
      <path d="M9.4 17.2c3 1.4 6.2 1.4 9.2 0" /><circle cx="11.3" cy="14" r="1.2" /><circle cx="16.7" cy="14" r="1.2" />
    </svg>
  );
}

export default function DiscordSettingsDialog({ onClose }: { onClose: () => void }) {
  const [signalsOpen, setSignalsOpen] = useState(false);
  useEscapeClose(signalsOpen ? () => {} : onClose);
  const { user } = useAuth();
  const { alerts, updateAlert } = useAlerts();
  const [st, setSt] = useState<DiscordStatus | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [urls, setUrls] = useState<Record<DiscordDest, string>>({ alerts: "", trades: "" });
  const [trades, setTrades] = useState(tradesToDiscord);
  useEffect(() => { if (user?.uid) discordStatus(user.uid).then(setSt).catch(e => setMsg(e.message)); }, [user?.uid]);
  const run = (f: () => Promise<unknown>) => { setMsg(""); setBusy(true); f().catch(e => { setMsg(e.message); sentToast(`Discord: ${e.message}`); }).finally(() => setBusy(false)); };
  const withDc = alerts.filter(a => a.notify?.discord).length;
  const setAll = (on: boolean) => {
    alerts.forEach(a => updateAlert(a.id, { notify: { ...(a.notify ?? DEFAULT_NOTIFY), discord: on } }));
    setMsg(on ? `Discord on for ${alerts.length} alert${alerts.length === 1 ? "" : "s"}.` : "Discord off for every alert.");
  };

  const btn: React.CSSProperties = { height: 32, padding: "0 12px", borderRadius: 6, border: "1px solid var(--tv-color-border, #2a2e39)", background: "transparent", color: "inherit", fontSize: 13, cursor: "pointer", whiteSpace: "nowrap" };
  const primary: React.CSSProperties = { ...btn, background: "#5865f2", borderColor: "transparent", color: "#fff", fontWeight: 600 };
  const row: React.CSSProperties = { padding: "12px 0", borderTop: "1px solid var(--tv-color-border, #2a2e39)" };
  const muted: React.CSSProperties = { fontSize: 12, color: "var(--tv-color-text-muted, #868993)" };

  const channel = (dest: DiscordDest, title: string, hint: string) => {
    const name = st?.[dest];
    return (
      <div style={row} data-testid={`discord-${dest}`}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ flex: 1 }}><b>{title}</b><div style={muted}>{name ? <>Posting to <b style={{ color: "#089981" }}>{name}</b></> : hint}</div></span>
          {name && <>
            <button type="button" style={btn} disabled={busy} onClick={() => user && run(async () => { await discordTest(user.uid, dest); setMsg("Test sent: look in Discord."); })}>Send a test</button>
            <button type="button" style={btn} disabled={busy} onClick={() => user && run(async () => { setSt(await discordClear(user.uid, dest)); })}>Remove</button>
          </>}
        </div>
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <input value={urls[dest]} onChange={e => setUrls(u => ({ ...u, [dest]: e.target.value }))} placeholder="https://discord.com/api/webhooks/…"
            aria-label={`Discord webhook link for ${title.toLowerCase()}`} data-no-translate
            style={{ flex: 1, minWidth: 0, height: 32, padding: "0 10px", borderRadius: 6, border: "1px solid var(--tv-color-border, #2a2e39)", background: "transparent", color: "inherit", fontSize: 13 }} />
          <button type="button" style={primary} disabled={busy || !urls[dest].trim()} onClick={() => user && run(async () => {
            const s = await discordSet(user.uid, dest, urls[dest].trim());
            setSt(s); setUrls(u => ({ ...u, [dest]: "" }));
            setMsg(`${title} go to ${s[dest]}: a first message was posted there.`);
            sentToast(`Discord connected: ${title.toLowerCase()} go to ${s[dest]}`);
          })}>{name ? "Change" : "Save"}</button>
        </div>
      </div>
    );
  };

  return createPortal(
    <div onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 4000, background: "rgba(0,0,0,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-label="Discord" data-testid="discord-dialog"
        style={{ width: 460, maxWidth: "100%", maxHeight: "calc(100vh - 32px)", overflowY: "auto", background: "var(--st-menu-bg, var(--tv-color-pane-bg, #1e222d))", color: "var(--tv-color-text, #d1d4dc)", borderRadius: 10, padding: 20, fontSize: 14, boxShadow: "0 8px 32px rgba(0,0,0,.45)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
          <span style={{ color: "#5865f2", display: "inline-flex" }}><DiscordIcon size={30} /></span>
          <b style={{ fontSize: 18, flex: 1 }}>Discord</b>
          <button type="button" aria-label="Close" onClick={onClose} style={{ ...btn, width: 32, padding: 0, border: 0, fontSize: 18 }}>×</button>
        </div>
        <p style={{ ...muted, margin: "0 0 4px" }}>
          Your alerts and buy / sell messages posted in your Discord channels. In Discord: the channel&apos;s
          Edit Channel → Integrations → Webhooks → New Webhook → Copy Webhook URL, then paste it here.
        </p>
        {!user ? <p>Sign in to send messages to Discord.</p>
          : !st ? <p style={muted}>{msg || "Checking Discord…"}</p>
          : <>
            {channel("alerts", "Alerts", "Not set: paste a webhook link to post your alerts.")}
            <label style={{ ...row, display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }} data-testid="discord-trades-toggle">
              <input type="checkbox" checked={trades} onChange={e => { setTrades(e.target.checked); setTradesToDiscord(e.target.checked); }} style={{ width: 16, height: 16, accentColor: "#5865f2" }} />
              <span style={{ flex: 1 }}>Buy and sell messages<div style={muted}>Each executed order: entry, stop loss and take profit; a stop or target hit.</div></span>
            </label>
            {trades && channel("trades", "Buy and sell messages", st.alerts ? `Not set: they go to ${st.alerts}. Paste another channel's webhook to post them there.` : "Paste a webhook link for the channel to post them in.")}
            <div style={{ ...row, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ flex: 1, minWidth: 160 }}>Your alerts<div style={muted}>{withDc} of {alerts.length} send to Discord.</div></span>
              <button type="button" style={btn} disabled={!alerts.length} onClick={() => setAll(true)}>All on</button>
              <button type="button" style={btn} disabled={!withDc} onClick={() => setAll(false)}>All off</button>
            </div>
          </>}
        {true && user && <button type="button" data-testid="open-signals" onClick={() => setSignalsOpen(true)}
          style={{ marginTop: 8, height: 32, padding: "0 12px", borderRadius: 6, border: "1px solid var(--tv-color-border, #2a2e39)", background: "transparent", color: "inherit", fontSize: 13, cursor: "pointer" }}>
          Signals and filters…</button>}
        {signalsOpen && <SignalsDialog onClose={() => setSignalsOpen(false)} />}
        {msg && st && <div style={{ ...muted, marginTop: 8 }} role="status">{msg}</div>}
      </div>
    </div>,
    document.body,
  );
}
