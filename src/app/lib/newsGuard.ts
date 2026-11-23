"use client";

// News guard: while it's on, Buy / Sell during high-impact news (the economic calendar's red events
// for the symbol's currencies, from `minutes` before to `minutes` after) first opens a warning; the
// trader can still go ahead ("Trade anyway"). Turned on / off from the top bar's icon, Settings or the
// voice assistant ("don't let me trade during high impact news"). Kept in "tv:newsGuard" (synced).
import { useSyncExternalStore } from "react";
import { fetchEconomicEvents, type EconEvent } from "./economicCalendar";

export type NewsGuard = { on: boolean; minutes: number };
const KEY = "tv:newsGuard";
const DEFAULT: NewsGuard = { on: false, minutes: 15 };

function read(): NewsGuard {
  try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return DEFAULT; }
}
let state: NewsGuard = typeof window === "undefined" ? DEFAULT : read();
const subs = new Set<() => void>();
const emit = () => subs.forEach(f => f());
if (typeof window !== "undefined") window.addEventListener("storage", e => { if (e.key === KEY) { state = read(); emit(); } });

export const newsGuard = {
  get: () => state,
  set(patch: Partial<NewsGuard>) {
    state = { ...state, ...patch };
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage off */ }
    emit();
  },
};
export const useNewsGuard = (): NewsGuard => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => state, () => DEFAULT);

// The currencies a symbol moves with: EUR/USD → EUR, USD; XAU/USD → USD; BTCUSDT → USD; a stock → USD
export function symbolCurrencies(symbol: string): string[] {
  const s = symbol.toUpperCase().replace(/^[A-Z]+:/, "");
  const known = ["USD", "EUR", "GBP", "JPY", "AUD", "NZD", "CAD", "CHF", "CNY"];
  const out = new Set<string>();
  const parts = s.includes("/") ? s.split("/") : s.length === 6 ? [s.slice(0, 3), s.slice(3)] : [s];
  for (const p of parts) {
    const c = p === "USDT" || p === "USDC" ? "USD" : p;
    if (known.includes(c)) out.add(c);
  }
  if (/USDT$|USDC$|USD$/.test(s)) out.add("USD");
  if (!out.size) out.add("USD");
  return Array.from(out);
}

// High-impact events for the symbol now (within the window); [] when the guard is off
export async function newsNow(symbol: string): Promise<EconEvent[]> {
  const g = state;
  if (!g.on) return [];
  const now = Math.floor(Date.now() / 1000), w = g.minutes * 60;
  try {
    const r = await fetchEconomicEvents(now - 3600 * 3, now + 3600 * 3);
    const cur = symbolCurrencies(symbol);
    return r.events.filter(e => e.impact === "high" && !e.all_day && (cur.includes(e.currency) || e.currency === "ALL") && Math.abs(e.time - now) <= w);
  } catch { return []; }   // (the calendar unreachable: no warning rather than no trading)
}

// The warning dialog (NewsGuardDialog) asks; this resolves true for "Trade anyway"
type Ask = { symbol: string; side: string; events: EconEvent[]; resolve: (go: boolean) => void };
let ask: Ask | null = null;
const askSubs = new Set<() => void>();
export const useNewsAsk = (): Ask | null => useSyncExternalStore(f => { askSubs.add(f); return () => { askSubs.delete(f); }; }, () => ask, () => null);
export function answerNews(go: boolean) {
  const a = ask; ask = null; askSubs.forEach(f => f());
  a?.resolve(go);
}

// Before an order: runs `go` straight away, or after the warning when news is on
export function guardTrade(symbol: string, side: string, go: () => void) {
  if (!state.on) { go(); return; }
  newsNow(symbol).then(events => {
    if (!events.length) { go(); return; }
    new Promise<boolean>(resolve => { ask = { symbol, side, events, resolve }; askSubs.forEach(f => f()); })
      .then(ok => { if (ok) go(); });
  });
}
