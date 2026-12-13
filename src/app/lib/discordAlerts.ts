"use client";

// Alerts and buy / sell messages to Discord (premium with the extras; backend core/discord_alerts.py):
// the user pastes a channel's webhook link (Discord: Channel settings → Integrations → Webhooks → Copy
// URL), one for alerts and one for buy / sell messages (that one falls back to the alerts channel).
// The links stay on the server; the site only sees the webhooks' names.
import { BACKEND_URL, sessionKey } from "@/lib/backend";
import { sentToast } from "./telegramAlerts";

export type DiscordDest = "alerts" | "trades";
export type DiscordStatus = { alerts: string | null; trades: string | null };

async function call<T>(uid: string, method: "GET" | "POST", body?: object): Promise<T> {
  const r = await fetch(`${BACKEND_URL}/api/users/alerts/discord/${encodeURIComponent(uid)}/?session_key=${encodeURIComponent(sessionKey())}`, {
    method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Discord request failed (${r.status})`);
  return d as T;
}

export const discordStatus = (uid: string) => call<DiscordStatus>(uid, "GET");
export const discordSet = (uid: string, dest: DiscordDest, url: string) => call<DiscordStatus>(uid, "POST", { action: "set", dest, url });
export const discordClear = (uid: string, dest: DiscordDest) => call<DiscordStatus>(uid, "POST", { action: "clear", dest });
export const discordTest = (uid: string, dest: DiscordDest) => call<{ sent: boolean }>(uid, "POST", { action: "test", dest });

export function discordSend(uid: string, msg: { symbol: string; title: string; text: string; price?: number; dest?: DiscordDest; side?: "buy" | "sell" }) {
  return call<{ sent: boolean }>(uid, "POST", { action: "send", ...msg })
    .then(r => { sentToast(`Sent to Discord: ${msg.title}`); return r; })
    .catch(e => { sentToast(`Couldn't send to Discord: ${e.message}`); return undefined; });
}

// Alerts to Discord by default for new alerts / buy and sell messages on: this browser's choice
const TRADES_KEY = "tv:dcTrades";
export const tradesToDiscord = () => { try { return localStorage.getItem(TRADES_KEY) === "1"; } catch { return false; } };
export const setTradesToDiscord = (on: boolean) => { try { localStorage.setItem(TRADES_KEY, on ? "1" : "0"); } catch { /* storage off */ } };
