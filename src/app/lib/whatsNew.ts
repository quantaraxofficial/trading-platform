"use client";

// "What's new" (the account menu, as TradingView's): the site's latest changes, newest first, with a
// red count of the ones this browser hasn't seen on the avatar and the menu row. Add an entry here
// with each release (id: its date, unique, newest first).
import { useSyncExternalStore } from "react";

export type NewsItem = { id: string; date: string; title: string; text: string; premium?: boolean };

export const WHATS_NEW: NewsItem[] = [
  { id: "2026-12-13-signals", date: "2026-12-13", title: "Strategy signals, your way",
    text: "Telegram or Discord → Signals and filters: pick symbols and strategies, and send strategy signals and trades to Telegram, Discord, group chats, collabs and chats.", premium: true },
  { id: "2026-12-13-discord", date: "2026-12-13", title: "Alerts and trades on Discord",
    text: "The Discord button on the left toolbar: paste a channel's webhook link and your alerts and buys / sells post there as cards.", premium: true },
  { id: "2026-12-13-languages", date: "2026-12-13", title: "The site in your language",
    text: "Account menu → Language: Hindi, Spanish, German, Japanese, Chinese, Arabic and more.", premium: true },
  { id: "2026-12-12-menu", date: "2026-12-12", title: "Account menu as TradingView's",
    text: "Home, Help, What's new, Language, Get desktop app and Refer a friend, all from the avatar." },
  { id: "2026-12-12-toolbar-clicks", date: "2026-12-12", title: "Left toolbar clicks",
    text: "Click a selected tool again to open its list.", premium: true },
  { id: "2026-12-12-cursor-image", date: "2026-12-12", title: "Your own picture as the pointer",
    text: "Tool settings → Arrow cursor → Custom image: upload any picture, 24 to 64 px.", premium: true },
  { id: "2026-12-12-telegram-trades", date: "2026-12-12", title: "Buys and sells on Telegram",
    text: "Each executed order with its entry, stop loss and take profit, to your chat with the bot or your own channel.", premium: true },
  { id: "2026-12-12-telegram-alerts", date: "2026-12-12", title: "Telegram alerts arrive",
    text: "Alerts with Send to Telegram ticked now always reach you." },
  { id: "2026-12-12-tool-settings", date: "2026-12-12", title: "Tool settings",
    text: "Every left-toolbar tool's style in one place, and pointer styles TradingView doesn't have.", premium: true },
  { id: "2026-12-12-demonstration", date: "2026-12-12", title: "Demonstration cursor",
    text: "A pink spot that shows in screenshots; hold Alt and drag to draw a highlight that fades away in 4 seconds." },
];

const KEY = "tv:whatsNewSeen";
const listeners = new Set<() => void>();
const seen = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch { return []; } };
let snapshot = -1;
const count = () => { const s = new Set(seen()); return WHATS_NEW.filter(i => !s.has(i.id)).length; };

export function markWhatsNewSeen() {
  try { localStorage.setItem(KEY, JSON.stringify(WHATS_NEW.map(i => i.id))); } catch { /* storage off */ }
  snapshot = count();
  listeners.forEach(l => l());
}

// How many entries this browser hasn't opened yet
export function useWhatsNewCount(): number {
  return useSyncExternalStore(
    l => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => (snapshot < 0 ? (snapshot = count()) : snapshot),
    () => 0,
  );
}
