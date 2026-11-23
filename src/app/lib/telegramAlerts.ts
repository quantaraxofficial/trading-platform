"use client";

// Alerts to Telegram (backend core/telegram_alerts.py): link your Telegram chat to the site's bot,
// then an alert with "Send to Telegram" on sends its message there.
import { BACKEND_URL, sessionKey } from "@/lib/backend";

export type TelegramStatus = { configured: boolean; linked: boolean; bot: string | null };

async function call<T>(uid: string, method: "GET" | "POST" | "DELETE", body?: object): Promise<T> {
  const r = await fetch(`${BACKEND_URL}/api/users/alerts/telegram/${encodeURIComponent(uid)}/?session_key=${encodeURIComponent(sessionKey())}`, {
    method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `Telegram request failed (${r.status})`);
  return d as T;
}

export const telegramStatus = (uid: string) => call<TelegramStatus>(uid, "GET");
export const telegramLink = (uid: string) => call<{ url: string }>(uid, "POST", { action: "link" }).then(d => d.url);
export const telegramCheck = (uid: string) => call<{ linked: boolean }>(uid, "POST", { action: "check" }).then(d => d.linked);
export const telegramTest = (uid: string) => call<{ sent: boolean }>(uid, "POST", { action: "test" });
export const telegramUnlink = (uid: string) => call<{ linked: boolean }>(uid, "DELETE");
export const telegramSend = (uid: string, text: string) => call<{ sent: boolean }>(uid, "POST", { action: "send", text }).catch(() => undefined);
