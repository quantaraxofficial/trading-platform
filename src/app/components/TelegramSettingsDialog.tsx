"use client";

// Telegram (the left toolbar's paper-plane button): link your Telegram to the site's bot, send a test,
// unlink; whether new alerts send to Telegram by default; turn it on or off for every alert you have.
// (Alerts send with lib/telegramAlerts; backend core/telegram_alerts.py.)
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@/context/AuthContext";
import { useAlerts, DEFAULT_NOTIFY } from "@/context/AlertsContext";
import { sentToast, telegramLink, telegramStatus, telegramTest, telegramUnlink, telegramTradesTarget, type TelegramStatus } from "../lib/telegramAlerts";
import QRCode from "qrcode";
import { useEscapeClose } from "../lib/useEscapeClose";
import SignalsDialog from "./SignalsDialog";
import { tradesToTelegram, setTradesToTelegram } from "../trading/telegramTrades";
import { usePremiumExtras } from "@/lib/access";

const NOTIFY_KEY = "tv:alert-notify";   // the alert dialog's remembered notifications (CreateAlertModal)
const readDefault = () => { try { return !!JSON.parse(localStorage.getItem(NOTIFY_KEY) || "{}").telegram; } catch { return false; } };
const writeDefault = (on: boolean) => {
  try { localStorage.setItem(NOTIFY_KEY, JSON.stringify({ ...DEFAULT_NOTIFY, ...JSON.parse(localStorage.getItem(NOTIFY_KEY) || "{}"), telegram: on })); } catch { /* storage off */ }
};

export function TelegramIcon({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" aria-hidden>
      <path d="M22.5 6.5 4.5 13.6l5.6 2 2 6 3.1-3.6 4.8 3.5 2.5-15Z" /><path d="m10.1 15.6 9.1-6.1-7.1 8.1" />
    </svg>
  );
}

export default function TelegramSettingsDialog({ onClose }: { onClose: () => void }) {
  const [signalsOpen, setSignalsOpen] = useState(false);
  useEscapeClose(signalsOpen ? () => {} : onClose);
  const { user } = useAuth();
  const premium = usePremiumExtras();
  const [trades, setTrades] = useState(tradesToTelegram);
  const [target, setTarget] = useState("");
  const { alerts, updateAlert } = useAlerts();
  const [st, setSt] = useState<TelegramStatus | null>(null);
  const [msg, setMsg] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [qr, setQr] = useState("");
  const [byDefault, setByDefault] = useState(readDefault);
  useEffect(() => { if (user?.uid) telegramStatus(user.uid).then(setSt).catch(e => setMsg(e.message)); }, [user?.uid]);
  // After Link: Telegram tells the server when Start is pressed; this notices it (every 3 s, up to 10 min)
  useEffect(() => {
    if (!waiting || !user?.uid) return;
    let n = 0;
    const id = setInterval(() => {
      if (++n > 200) { clearInterval(id); setWaiting(false); return; }
      telegramStatus(user.uid).then(x => { if (x.linked) { setSt(x); setWaiting(false); setLinkUrl(""); setMsg("Linked: your alerts will arrive in Telegram."); sentToast("Telegram connected: your alerts will arrive there."); } }).catch(() => {});
    }, 3000);
    return () => clearInterval(id);
  }, [waiting, user?.uid]);
  useEffect(() => { if (linkUrl) QRCode.toDataURL(linkUrl, { margin: 1, width: 168 }).then(setQr).catch(() => setQr("")); else setQr(""); }, [linkUrl]);
  const startLink = (openTab: boolean) => {
    if (!user) return;
    const tab = openTab ? window.open("about:blank", "_blank") : null;
    run(async () => {
      const url = await telegramLink(user.uid);
      setLinkUrl(url); setWaiting(true);
      if (openTab) { if (tab) tab.location.href = url; else window.open(url, "_blank"); }
    });
  };
  const mutedUntil = st?.muted_until ? new Date(st.muted_until * 1000) : null;
  const run = (f: () => Promise<unknown>) => { setMsg(""); f().catch(e => { setMsg(e.message); sentToast(`Telegram: ${e.message}`); }); };
  const withTg = alerts.filter(a => a.notify?.telegram).length;
  const setAll = (on: boolean) => {
    alerts.forEach(a => updateAlert(a.id, { notify: { ...(a.notify ?? DEFAULT_NOTIFY), telegram: on } }));
    setMsg(on ? `Telegram on for ${alerts.length} alert${alerts.length === 1 ? "" : "s"}.` : "Telegram off for every alert.");
  };

  const btn: React.CSSProperties = { height: 32, padding: "0 12px", borderRadius: 6, border: "1px solid var(--tv-color-border, #2a2e39)", background: "transparent", color: "inherit", fontSize: 13, cursor: "pointer", whiteSpace: "nowrap" };
  const primary: React.CSSProperties = { ...btn, background: "var(--tv-color-accent, #7c3aed)", borderColor: "transparent", color: "#fff", fontWeight: 600 };
  const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 10, padding: "12px 0", borderTop: "1px solid var(--tv-color-border, #2a2e39)" };
  const muted: React.CSSProperties = { fontSize: 12, color: "var(--tv-color-text-muted, #868993)" };

  return createPortal(
    <div onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 4000, background: "rgba(0,0,0,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-label="Telegram" data-testid="telegram-dialog"
        style={{ width: 440, maxWidth: "100%", background: "var(--st-menu-bg, var(--tv-color-pane-bg, #1e222d))", color: "var(--tv-color-text, #d1d4dc)", borderRadius: 10, padding: 20, fontSize: 14, boxShadow: "0 8px 32px rgba(0,0,0,.45)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
          <span style={{ color: "#229ed9", display: "inline-flex" }}><TelegramIcon size={30} /></span>
          <b style={{ fontSize: 18, flex: 1 }}>Telegram</b>
          <button type="button" aria-label="Close" onClick={onClose} style={{ ...btn, width: 32, padding: 0, border: 0, fontSize: 18 }}>×</button>
        </div>
        <p style={{ ...muted, margin: "0 0 12px" }}>Your price alerts sent to your Telegram, from the site&apos;s bot.</p>

        {!user ? <p>Sign in to send alerts to Telegram.</p>
          : !st ? <p style={muted}>{msg || "Checking Telegram…"}</p>
          : !st.configured ? <p style={muted}>Telegram isn&apos;t set up on this server yet.</p>
          : <>
            {st.blocked && (
              <div role="alert" style={{ padding: "8px 10px", borderRadius: 6, background: "rgba(242,54,69,.12)", color: "#f23645", fontSize: 13, marginBottom: 8 }}>
                Telegram can&apos;t reach your chat: the bot was blocked or the chat deleted. Link it again below.
              </div>
            )}
            <div style={{ ...row, borderTop: 0, flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 160 }}>
                <div style={{ fontWeight: 600, color: st.linked && !st.blocked ? "#089981" : "inherit" }}>{st.linked && !st.blocked ? "✓ Linked" : "Not linked"}</div>
                <div style={muted}>{st.linked && !st.blocked
                  ? <>Messages come from @{st.bot || "the bot"}{mutedUntil ? ` · muted until ${mutedUntil.toLocaleString([], { dateStyle: "short", timeStyle: "short" })}` : ""}. In Telegram: /alerts, /mute 1h, /stop.</>
                  : "Press Link Telegram, then Start in the bot. That's all."}</div>
              </div>
              {st.linked && !st.blocked ? <>
                <button type="button" style={btn} onClick={() => run(async () => { await telegramTest(user.uid); setMsg("Test sent: look in Telegram."); })}>Send a test</button>
                <button type="button" style={btn} onClick={() => run(async () => { await telegramUnlink(user.uid); setSt({ ...st, linked: false }); })}>Unlink</button>
              </> : !waiting && <button type="button" style={primary} data-testid="telegram-link" onClick={() => startLink(true)}>Link Telegram</button>}
            </div>
            {waiting && (
              <div data-testid="telegram-waiting" style={{ display: "flex", gap: 14, alignItems: "center", padding: "4px 0 12px" }}>
                {qr && <img src={qr} alt="QR code: scan with your phone to open the bot" width={120} height={120} style={{ borderRadius: 6, background: "#fff", padding: 4, flex: "none" }} />}
                <div style={{ fontSize: 13, display: "grid", gap: 6 }}>
                  <b>Press Start in Telegram</b>
                  <span style={muted}>Telegram opened in a new tab. No Telegram on this computer? Scan the code with your phone.</span>
                  <span style={muted}>Waiting for Telegram…</span>
                  <span><a href={linkUrl} target="_blank" rel="noreferrer" style={{ color: "var(--tv-color-accent, #7c3aed)" }}>Open the bot again</a> · <button type="button" onClick={() => { setWaiting(false); setLinkUrl(""); }} style={{ background: "none", border: 0, padding: 0, color: "inherit", textDecoration: "underline", cursor: "pointer", fontSize: 13 }}>Cancel</button></span>
                </div>
              </div>
            )}
            <label style={{ ...row, cursor: "pointer" }}>
              <input type="checkbox" checked={byDefault} onChange={e => { setByDefault(e.target.checked); writeDefault(e.target.checked); }} style={{ width: 16, height: 16, accentColor: "var(--tv-color-accent, #7c3aed)" }} />
              <span style={{ flex: 1 }}>New alerts send to Telegram<div style={muted}>Ticked in the alert dialog&apos;s notifications from now on.</div></span>
            </label>
            {premium && <label style={{ ...row, cursor: "pointer" }} data-testid="telegram-trades">
              <input type="checkbox" checked={trades} onChange={e => { setTrades(e.target.checked); setTradesToTelegram(e.target.checked); }} style={{ width: 16, height: 16, accentColor: "var(--tv-color-accent, #7c3aed)" }} />
              <span style={{ flex: 1 }}>Buy and sell messages<div style={muted}>Each executed order: entry, stop loss and take profit; a stop or target hit.</div></span>
            </label>}
            {premium && trades && <div style={{ padding: "0 0 12px 26px" }} data-testid="telegram-trades-target">
              <div style={muted}>
                Sent to: <b style={{ color: "inherit" }}>{st?.trades_chat || "your chat with the bot"}</b>.
                {" "}To post them in your channel or group instead, add @{st?.bot || "the bot"} to it as an admin that can post messages, then give its @name here.
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                <input value={target} onChange={e => setTarget(e.target.value)} placeholder="@yourchannel" aria-label="Channel for buy and sell messages"
                  style={{ flex: 1, minWidth: 0, height: 32, padding: "0 10px", borderRadius: 6, border: "1px solid var(--tv-color-border, #2a2e39)", background: "transparent", color: "inherit", fontSize: 13 }} />
                <button type="button" style={primary} disabled={!target.trim() || !user} onClick={() => user && run(async () => {
                  const r = await telegramTradesTarget(user.uid, target.trim());
                  setSt(x => (x ? { ...x, trades_chat: r.trades_chat } : x)); setTarget("");
                  setMsg(`Buy and sell messages go to ${r.trades_chat}: a first message was posted there.`);
                  sentToast(`Telegram channel connected: ${r.trades_chat}`);
                })}>Save</button>
                {st?.trades_chat && <button type="button" style={btn} onClick={() => user && run(async () => {
                  await telegramTradesTarget(user.uid, "");
                  setSt(x => (x ? { ...x, trades_chat: null } : x)); setMsg("Buy and sell messages go to your chat with the bot.");
                })}>Use my chat</button>}
              </div>
            </div>}
            <div style={{ ...row, flexWrap: "wrap" }}>
              <span style={{ flex: 1, minWidth: 160 }}>Your alerts<div style={muted}>{withTg} of {alerts.length} send to Telegram.</div></span>
              <button type="button" style={btn} disabled={!alerts.length} onClick={() => setAll(true)}>All on</button>
              <button type="button" style={btn} disabled={!withTg} onClick={() => setAll(false)}>All off</button>
            </div>
          </>}
        {premium && user && <button type="button" data-testid="open-signals" onClick={() => setSignalsOpen(true)}
          style={{ marginTop: 8, height: 32, padding: "0 12px", borderRadius: 6, border: "1px solid var(--tv-color-border, #2a2e39)", background: "transparent", color: "inherit", fontSize: 13, cursor: "pointer" }}>
          Signals and filters…</button>}
        {signalsOpen && <SignalsDialog onClose={() => setSignalsOpen(false)} />}
        {msg && <div style={{ ...muted, marginTop: 8 }} role="status">{msg}</div>}
      </div>
    </div>,
    document.body,
  );
}
