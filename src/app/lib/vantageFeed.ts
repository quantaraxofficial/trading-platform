// Vantage (MT5) market data, served by our own backend: candles on every timeframe from the
// ClickHouse history, and live ticks over a WebSocket (ws/ticks/<symbol>/) that the MT5 collector
// feeds. For these symbols the chart uses nothing else; every other symbol stays on TwelveData.
//
// Bars start where TradingView's OANDA bars start: the trading day opens at 17:00 New York (00:00
// on Vantage's server clock, New York + 7 h), intraday bars count from there, daily bars carry
// the server date (at 00:00 UTC, like the other feed's daily bars), weeks start on Monday.

import { BACKEND_URL } from "@/lib/backend";
import { engine } from "../trading/store";
import { isNseSymbol, NSE_SHIFT, nseMarketOpen } from "./nseSymbols";

// Gold and the forex pairs whose full history is stored (pipeline/start_backfill.ps1) and which the
// live collector streams (pipeline/start_live_collector.ps1). A pair joins this list only once its
// backfill is done: before that its charts would show just the collector's last few days.
// Still to join when their backfill finishes: NZDUSD, EURJPY, GBPJPY, EURGBP, AUDJPY, USDINR,
// USDMXN, EURAUD. NEXT_PUBLIC_VANTAGE_SYMBOLS, when set at build time, replaces the list.
// (NIFTY50, BANKNIFTY: NSE indices from Angel One, on India's clock: lib/nseSymbols; XAUUSD.DUKAS: gold's
// Dukascopy prices as a chart of their own, history published hour by hour, no live ticks)
const DEFAULT_VANTAGE_SYMBOLS = "XAUUSD,XAGUSD,EURUSD,GBPUSD,USDJPY,USDCHF,USDCAD,AUDUSD,NIFTY50,BANKNIFTY,XAUUSD.DUKAS";
export const VANTAGE_SYMBOLS = new Set(
  (process.env.NEXT_PUBLIC_VANTAGE_SYMBOLS || DEFAULT_VANTAGE_SYMBOLS).split(",").map(s => s.trim().toUpperCase()).filter(Boolean),
);

// Streamed live by the collector, tick by tick, but without stored history yet (their candles stay
// TwelveData's until a backfill is done; the ticks themselves are never saved): none now (XAG/USD has its own history).
// NEXT_PUBLIC_LIVE_ONLY_SYMBOLS replaces the list.
export const LIVE_ONLY_SYMBOLS = new Set(
  (process.env.NEXT_PUBLIC_LIVE_ONLY_SYMBOLS || "").split(",").map(s => s.trim().toUpperCase()).filter(Boolean),
);

const norm = (symbol: string) => symbol.toUpperCase().replace(/\//g, "");
export const isLiveStreamed = (symbol: string) => VANTAGE_SYMBOLS.has(norm(symbol)) || LIVE_ONLY_SYMBOLS.has(norm(symbol));
export const isVantageSymbol = (symbol: string) => VANTAGE_SYMBOLS.has(norm(symbol));

type Spec = { kind: "intraday" | "day" | "week" | "month"; n: number };

// "30s", "15min", "4h", "1day", "1week", "3month" → how the backend builds it; null when it can't
// be made from the stored 30- or 15-second bars (other seconds, range / tick charts)
export function vantageInterval(interval: string): Spec | null {
  const m = /^(\d+)(s|min|h|day|week|month)$/.exec(interval);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (!(n > 0)) return null;
  if (m[2] === "s" || m[2] === "min" || m[2] === "h") {
    const secs = n * (m[2] === "s" ? 1 : m[2] === "min" ? 60 : 3600);
    // (15 s / 45 s come from the 15-second bars the server keeps too, other seconds from its 1-second bars)
    return secs <= 86400 ? { kind: "intraday", n: secs } : null;
  }
  return { kind: m[2] as Spec["kind"], n };
}

// New York's UTC offset (seconds) at a moment, cached per hour
const nyFmt = typeof Intl !== "undefined"
  ? new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })
  : null;
const offsetCache = new Map<number, number>();
function nyOffset(utcS: number): number {
  const hour = Math.floor(utcS / 3600);
  const hit = offsetCache.get(hour);
  if (hit !== undefined) return hit;
  let off = -5 * 3600;
  if (nyFmt) {
    const p: Record<string, number> = {};
    for (const x of nyFmt.formatToParts(new Date(hour * 3600 * 1000))) if (x.type !== "literal") p[x.type] = parseInt(x.value, 10);
    off = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) / 1000 - hour * 3600;
  }
  if (offsetCache.size > 500) offsetCache.clear();
  offsetCache.set(hour, off);
  return off;
}

// A moment (UTC s) on the symbol's bar clock: Vantage's server clock (New York + 7 h), or India's
// shifted to the 09:15 open for NSE indices
const clock = (u: number, symbol?: string) => (symbol && isNseSymbol(symbol) ? u + NSE_SHIFT : u + 7 * 3600 + nyOffset(u));

// Intraday bars shorter than 4 hours that don't fit evenly into 4 hours (45m, 50m, 70m…) restart at each
// 4-hour bar's start, as the backend builds them (core/market.py): five 45-minute bars, then a
// 15-minute one, so none crosses a 4-hour candle's edge
const BLOCK = 4 * 3600;
// (up to 2 hours: 3h and longer keep counting from the day's start)
const inBlocks = (n: number) => n <= 7200 && BLOCK % n !== 0;

// When the bar starting at `barTime` (unix s) ends: its length, or sooner for the short last bar
// before a 4-hour boundary
export function vantageBarEnd(interval: string, barTime: number, symbol?: string): number | null {
  const spec = vantageInterval(interval);
  if (!spec || spec.kind !== "intraday") return null;
  const { n } = spec;
  if (!inBlocks(n)) return barTime + n;
  const s = clock(barTime, symbol);
  return Math.min(barTime + n, barTime + (BLOCK - (s % BLOCK)));
}

// When a bar really starts (unix s). Day, week and month bars are labelled with the server's date
// (00:00 UTC) but start at the server's midnight: 17:00 New York the evening before (21:00 / 22:00
// UTC). Intraday labels are their real start already. null: not a Vantage interval
export function vantageBarStart(interval: string, barTime: number, symbol?: string): number | null {
  const spec = vantageInterval(interval);
  if (!spec) return null;
  if (spec.kind === "intraday") return barTime;
  if (symbol && isNseSymbol(symbol)) return barTime - NSE_SHIFT;      // (09:15 IST)
  const guess = barTime - 2 * 3600;
  return barTime - 7 * 3600 - nyOffset(guess);
}

// Whether Vantage's gold is trading at a moment: on its server clock (New York + 7 h) Monday 01:00 to
// Friday 23:57, closed each day 23:57 → 01:00 (its daily break) and from Friday 23:57 to Monday 01:00
// (NSE indices: their own session, lib/nseSymbols)
export function vantageMarketOpen(tMs: number, symbol?: string): boolean {
  if (symbol && isNseSymbol(symbol)) return nseMarketOpen(tMs);
  const u = Math.floor(tMs / 1000);
  const s = u + 7 * 3600 + nyOffset(u);
  const day = new Date(s * 1000).getUTCDay();        // the server clock's weekday (0 = Sunday)
  const mins = Math.floor((s % 86400) / 60);
  if (day === 0 || day === 6) return false;
  return mins >= 60 && mins < 23 * 60 + 57;
}

// The time (unix s) of the bar a moment belongs to: the same rule the backend uses
export function vantageBarTime(interval: string, tMs: number, symbol?: string): number | null {
  const spec = vantageInterval(interval);
  if (!spec) return null;
  const u = Math.floor(tMs / 1000);
  const s = clock(u, symbol);
  const { kind, n } = spec;
  // (a length that doesn't fit evenly into 4 hours, 45m say, restarts at each 4-hour boundary)
  if (kind === "intraday" && inBlocks(n)) return Math.floor(s / BLOCK) * BLOCK + Math.floor((s % BLOCK) / n) * n - (s - u);
  if (kind === "intraday") return Math.floor(s / 86400) * 86400 + Math.floor((s % 86400) / n) * n - (s - u);
  const d = Math.floor(s / 86400);
  if (kind === "day") return Math.floor(d / n) * n * 86400;
  if (kind === "week") return (4 + Math.floor((d - 4) / (7 * n)) * 7 * n) * 86400;
  const dt = new Date(d * 86400 * 1000);
  const mon = Math.floor((dt.getUTCFullYear() * 12 + dt.getUTCMonth()) / n) * n;
  return Date.UTC(Math.floor(mon / 12), mon % 12, 1) / 1000;
}

export type Bar = { time: number; open: number; high: number; low: number; close: number; volume?: number };

// History for the chart (oldest first), in the shape the TwelveData path returns. Dates are what
// the chart already passes for paging ("YYYY-MM-DD" or "YYYY-MM-DD HH:MM:SS", UTC).
// null = not a Vantage symbol / interval, or the backend has nothing: the caller falls back.
export async function fetchVantageCandles(symbol: string, interval: string, endDate?: string, startDate?: string): Promise<Bar[] | null> {
  if (!isVantageSymbol(symbol) || !vantageInterval(interval)) return null;
  let url = `${BACKEND_URL}/api/users/live/candles/?symbol=${encodeURIComponent(norm(symbol))}&interval=${encodeURIComponent(interval)}`;
  if (endDate) url += `&end_date=${encodeURIComponent(endDate)}`;
  if (startDate) url += `&start_date=${encodeURIComponent(startDate)}`;
  try {
    const resp = await fetch(url, { cache: "no-store" });
    if (!resp.ok) return null;
    const data = await resp.json();
    if (!Array.isArray(data?.bars)) return null;
    // An empty page further back is a real answer (no older history); an empty latest window
    // means the store is empty, so the other feed is better than nothing
    if (!data.bars.length && !endDate && !startDate) return null;
    return data.bars.map((b: number[]) => ({ time: b[0], open: b[1], high: b[2], low: b[3], close: b[4], volume: b[5] }));
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ live ticks

type Tick = { s: string; t: number; o?: number; p: number; a?: number; h: number; l: number; n: number };

// Keyed by the feed's symbol ("XAUUSD"); names = how the app spells it where it's watched
const sockets = new Map<string, { ws: WebSocket | null; closed: boolean; retry: number; names: Set<string>; timer?: ReturnType<typeof setTimeout> }>();
const pending = new Map<string, { t: number; o: number; p: number; h: number; l: number; a?: number; n: number }>();
let flushTimer: ReturnType<typeof setTimeout> | undefined;
const FLUSH_MS = 250;   // at most four chart updates a second, however fast the ticks come

function wsUrl(symbol: string): string {
  const base = BACKEND_URL.replace(/^http/, "ws");
  return `${base}/ws/ticks/${encodeURIComponent(symbol)}/`;
}

function flush() {
  flushTimer = undefined;
  pending.forEach((q, feed) => {
    sockets.get(feed)?.names.forEach(symbol => {
      engine.setQuote(symbol, q.p, q.t);
      window.dispatchEvent(new CustomEvent("tv:live-price", {
        detail: { symbol, price: q.p, open: q.o, high: q.h, low: q.l, ticks: q.n, time: q.t, marketOpen: true, source: "vantage", ask: q.a, seed: !!(q as any).seed },
      }));
    });
  });
  pending.clear();
}

function onTick(symbol: string, m: Tick) {
  if (!(m.p > 0) || !(m.t > 0)) return;
  const q = pending.get(symbol);
  if (q) {
    q.t = m.t; q.p = m.p; q.a = m.a; q.h = Math.max(q.h, m.h); q.l = Math.min(q.l, m.l); q.n += m.n;
  } else {
    pending.set(symbol, { t: m.t, o: m.o ?? m.p, p: m.p, a: m.a, h: m.h, l: m.l, n: m.n });
  }
  if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS);
}

function connect(symbol: string) {
  const entry = sockets.get(symbol);
  if (!entry || entry.closed) return;
  let ws: WebSocket;
  try { ws = new WebSocket(wsUrl(symbol)); } catch { return; }
  entry.ws = ws;
  ws.onopen = () => { entry.retry = 0; };
  ws.onmessage = ev => {
    try {
      const m = JSON.parse(ev.data);
      if (m?.type === "tick") onTick(symbol, m);
    } catch { /* ignore a bad frame */ }
  };
  ws.onclose = () => {
    entry.ws = null;
    if (entry.closed) return;
    // Back off 1 s, 2 s, 4 s … up to 30 s
    const wait = Math.min(30000, 1000 * 2 ** entry.retry++);
    entry.timer = setTimeout(() => connect(symbol), wait);
  };
}

// Keep a live socket open for exactly these symbols (the Vantage ones among them). Each caller
// (owner) has its own list and the sockets follow all of them together, so the paper-trading feed
// (on every page) doesn't close the ones another page opened, such as the mobile terminal's.
const owners = new Map<string, string[]>();
export function watchVantageSymbols(symbols: string[], owner = "main") {
  owners.set(owner, symbols);
  const all: string[] = [];
  owners.forEach(list => all.push(...list));
  const want = new Map<string, Set<string>>();
  for (const name of all) {
    const s = norm(name);
    if (!VANTAGE_SYMBOLS.has(s) && !LIVE_ONLY_SYMBOLS.has(s)) continue;
    if (!want.has(s)) want.set(s, new Set());
    want.get(s)!.add(name);
  }
  Array.from(sockets.entries()).forEach(([s, e]) => {
    if (want.has(s)) return;
    e.closed = true;
    if (e.timer) clearTimeout(e.timer);
    try { e.ws?.close(); } catch { /* already closed */ }
    sockets.delete(s);
  });
  want.forEach((names, s) => {
    const e = sockets.get(s);
    if (e) { e.names = names; return; }
    sockets.set(s, { ws: null, closed: false, retry: 0, names });
    connect(s);
    // (the latest price at once, from the last minute candle: with the market closed no tick comes, and
    // paper trading kept whatever price it last had — an old replay's, say)
    void fetchVantageCandles(s, "1min").then(bars => {
      const b = bars && bars[bars.length - 1];
      if (b && sockets.has(s) && !pending.has(s)) { onTick(s, { s, t: (b.time + 59) * 1000, p: b.close, a: b.close, h: b.close, l: b.close, n: 0 } as Tick); const q = pending.get(s); if (q) (q as any).seed = true; }
    }, () => { /* the stream brings it */ });
  });
}

// Whether our server serves a symbol's candles: always, for these symbols (the merge branch's code
// asks, for machines without the store; here the store is always there)
export const vantageServing = (symbol: string) => isVantageSymbol(symbol);
