"use client";

// Telegram (the left toolbar's paper-plane button): link your Telegram to the site's bot, send a test,
// unlink; whether new alerts send to Telegram by default; turn it on or off for every alert you have.
// (Alerts send with lib/telegramAlerts; backend core/telegram_alerts.py.)
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@/context/AuthContext";
import { useAlerts, DEFAULT_NOTIFY } from "@/context/AlertsContext";
import { telegramCheck, telegramLink, telegramStatus, telegramTest, telegramUnlink, type TelegramStatus } from "../lib/telegramAlerts";
import { useEscapeClose } from "../lib/useEscapeClose";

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
  useEscapeClose(onClose);
  const { user } = useAuth();
  const { alerts, updateAlert } = useAlerts();
  const [st, setSt] = useState<TelegramStatus | null>(null);
  const [msg, setMsg] = useState("");
  const [waiting, setWaiting] = useState(false);
  const [byDefault, setByDefault] = useState(readDefault);
  useEffect(() => { if (user?.uid) telegramStatus(user.uid).then(setSt).catch(e => setMsg(e.message)); }, [user?.uid]);
  const run = (f: () => Promise<unknown>) => { setMsg(""); f().catch(e => setMsg(e.message)); };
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
            <div style={{ ...row, borderTop: 0, flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 160 }}>
                <div style={{ fontWeight: 600 }}>{st.linked ? "Linked" : "Not linked"}</div>
                <div style={muted}>{st.linked ? `Messages come from @${st.bot || "the bot"}.` : "Open the bot in Telegram, press Start, then Check."}</div>
              </div>
              {st.linked ? <>
                <button type="button" style={btn} onClick={() => run(async () => { await telegramTest(user.uid); setMsg("Test sent: look in Telegram."); })}>Send a test</button>
                <button type="button" style={btn} onClick={() => run(async () => { await telegramUnlink(user.uid); setSt({ ...st, linked: false }); })}>Unlink</button>
              </> : <>
                <button type="button" style={primary} data-testid="telegram-link" onClick={() => {
                  const tab = window.open("about:blank", "_blank");
                  run(async () => { const url = await telegramLink(user.uid); if (tab) tab.location.href = url; else window.open(url, "_blank"); setWaiting(true); setMsg("Press Start in Telegram, then Check."); });
                }}>Link Telegram</button>
                {waiting && <button type="button" style={btn} onClick={() => run(async () => { const ok = await telegramCheck(user.uid); setSt({ ...st, linked: ok }); setMsg(ok ? "Linked." : "Not yet: press Start in Telegram, then Check again."); })}>Check</button>}
              </>}
            </div>
            <label style={{ ...row, cursor: "pointer" }}>
              <input type="checkbox" checked={byDefault} onChange={e => { setByDefault(e.target.checked); writeDefault(e.target.checked); }} style={{ width: 16, height: 16, accentColor: "var(--tv-color-accent, #7c3aed)" }} />
              <span style={{ flex: 1 }}>New alerts send to Telegram<div style={muted}>Ticked in the alert dialog&apos;s notifications from now on.</div></span>
            </label>
            <div style={{ ...row, flexWrap: "wrap" }}>
              <span style={{ flex: 1, minWidth: 160 }}>Your alerts<div style={muted}>{withTg} of {alerts.length} send to Telegram.</div></span>
              <button type="button" style={btn} disabled={!alerts.length} onClick={() => setAll(true)}>All on</button>
              <button type="button" style={btn} disabled={!withTg} onClick={() => setAll(false)}>All off</button>
            </div>
          </>}
        {msg && <div style={{ ...muted, marginTop: 8 }} role="status">{msg}</div>}
      </div>
    </div>,
    document.body,
  );
}
