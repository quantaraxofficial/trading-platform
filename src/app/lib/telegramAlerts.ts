"use client";

// Alerts to Telegram (backend core/telegram_alerts.py): link your Telegram chat to the site's bot (open
// the link, press Start: linked at once), then alerts with "Send to Telegram" on post their message
// there, with an Open chart button. The bot also answers /alerts, /mute, /unmute and /stop.
import { BACKEND_URL, sessionKey } from "@/lib/backend";

export type TelegramStatus = { configured: boolean; linked: boolean; bot: string | null; muted_until?: number | null; blocked?: boolean; trades_chat?: string | null };

export class TelegramError extends Error { code?: string; constructor(m: string, code?: string) { super(m); this.code = code; } }

async function call<T>(uid: string, method: "GET" | "POST" | "DELETE", body?: object): Promise<T> {
  const r = await fetch(`${BACKEND_URL}/api/users/alerts/telegram/${encodeURIComponent(uid)}/?session_key=${encodeURIComponent(sessionKey())}`, {
    method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new TelegramError(d.error || `Telegram request failed (${r.status})`, d.code);
  return d as T;
}

const LINKED_KEY = "tv:tgLinked";   // (this browser has seen the account linked: alert summaries are sent)
const remember = (st: TelegramStatus) => { try { if (st.linked) localStorage.setItem(LINKED_KEY, "1"); else localStorage.removeItem(LINKED_KEY); } catch { /* storage off */ } return st; };
export const seenLinked = () => { try { return localStorage.getItem(LINKED_KEY) === "1"; } catch { return false; } };

export const telegramStatus = (uid: string) => call<TelegramStatus>(uid, "GET").then(remember);
export const telegramLink = (uid: string) => call<{ url: string }>(uid, "POST", { action: "link" }).then(d => d.url);
export const telegramTest = (uid: string) => call<{ sent: boolean }>(uid, "POST", { action: "test" });
export const telegramUnlink = (uid: string) => call<{ linked: boolean }>(uid, "DELETE").then(d => { remember({ configured: true, linked: false, bot: null }); return d; });

// An alert fired: its message to Telegram (a blocked bot is announced, so the site can say so)
// Where buy / sell messages go: a channel / group (the site's bot an admin there), "" for your own chat
export const telegramTradesTarget = (uid: string, target: string) => call<{ trades_chat: string | null }>(uid, "POST", { action: "trades_target", target });

// (each one shown on the page too: "Sent to Telegram: Buy BTCUSDT", or why it wasn't)
export const sentToast = (text: string) => { if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("tv:toast", { detail: { text } })); };

export function telegramSend(uid: string, alert: { symbol: string; title: string; text: string; price?: number; dest?: "trades" }) {
  return call<{ sent: boolean; muted?: boolean }>(uid, "POST", { action: "send", ...alert }).then(r => {
    sentToast(r.sent ? `Sent to Telegram: ${alert.title}` : `Telegram is muted: ${alert.title} not sent`);
    return r;
  }).catch(e => {
    if (e instanceof TelegramError && e.code === "blocked") window.dispatchEvent(new CustomEvent("tv:telegram-blocked"));
    sentToast(`Couldn't send to Telegram: ${e.message}`);
    return undefined;
  });
}

// What the bot's /alerts lists: a short summary, sent when the alerts change (debounced)
let syncTimer: ReturnType<typeof setTimeout> | undefined;
export function telegramSyncAlerts(uid: string, alerts: { symbol: string; condition: string; value: number | string; status?: string }[]) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    call(uid, "POST", { action: "alerts", alerts: alerts.slice(0, 100).map(a => ({ symbol: a.symbol, condition: a.condition, value: String(a.value), status: a.status || "active" })) }).catch(() => {});
  }, 2000);
}
