// Crypto (Binance spot pairs, lib/cryptoSymbols): candles on every timeframe from our own server (built
// from the 1-second bars the market-data pipeline stores, backend core/crypto.py), live prices straight
// from Binance's public market-data stream (the same trades our collector stores), so the last candle
// moves with every trade. Bars are in UTC like TradingView's Binance charts; crypto trades every day.

import { BACKEND_URL } from "@/lib/backend";
import { engine } from "../trading/store";
import { CRYPTO_SYMBOLS, cryptoNorm, isCryptoSymbol } from "./cryptoSymbols";

export { isCryptoSymbol };

type Spec = { unit: "s" | "min" | "h" | "day" | "week" | "month"; n: number; secs: number };
const UNIT_S = { s: 1, min: 60, h: 3600, day: 86400, week: 7 * 86400, month: 31 * 86400 } as const;

// "1s", "15min", "4h", "1day", "1week", "3month" → its length; null for what isn't time-based (range,
// tick charts)
export function cryptoInterval(interval: string): Spec | null {
  const m = /^(\d+)(s|min|h|day|week|month)$/.exec(interval);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (!(n > 0)) return null;
  const unit = m[2] as Spec["unit"];
  return { unit, n, secs: n * UNIT_S[unit] };
}

// The bar (its start, unix s) a moment belongs to: the same rule as the server's (core/crypto.py)
export function cryptoBarTime(interval: string, tMs: number): number | null {
  const spec = cryptoInterval(interval);
  if (!spec) return null;
  const u = Math.floor(tMs / 1000);
  if (spec.unit === "week") return (4 + Math.floor((Math.floor(u / 86400) - 4) / (7 * spec.n)) * 7 * spec.n) * 86400;
  if (spec.unit === "month") {
    const d = new Date(u * 1000);
    const mon = Math.floor((d.getUTCFullYear() * 12 + d.getUTCMonth()) / spec.n) * spec.n;
    return Date.UTC(Math.floor(mon / 12), mon % 12, 1) / 1000;
  }
  return Math.floor(u / spec.secs) * spec.secs;
}

export type Bar = { time: number; open: number; high: number; low: number; close: number; volume?: number; buyVolume?: number };

// History for the chart (oldest first). null = not ours or the server couldn't answer (the caller
// retries); an empty page further back is a real answer (no older history)
export async function fetchCryptoCandles(symbol: string, interval: string, endDate?: string, startDate?: string): Promise<Bar[] | null> {
  if (!isCryptoSymbol(symbol) || !cryptoInterval(interval)) return null;
  let url = `${BACKEND_URL}/api/users/crypto/candles/?symbol=${encodeURIComponent(cryptoNorm(symbol))}&interval=${encodeURIComponent(interval)}`;
  if (endDate) url += `&end_date=${encodeURIComponent(endDate)}`;
  if (startDate) url += `&start_date=${encodeURIComponent(startDate)}`;
  try {
    const resp = await fetch(url, { cache: "no-store" });
    if (!resp.ok) return null;
    const data = await resp.json();
    if (!Array.isArray(data?.bars)) return null;
    // (b[6]: what takers bought, Binance's real order flow; absent from older servers)
    return data.bars.map((b: number[]) => (b.length > 6 && typeof b[6] === "number" ? { time: b[0], open: b[1], high: b[2], low: b[3], close: b[4], volume: b[5], buyVolume: b[6] } : { time: b[0], open: b[1], high: b[2], low: b[3], close: b[4], volume: b[5] }));
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ live trades

// Binance's market-data-only address (public data, no account, reachable where binance.com isn't)
const WS = "wss://data-stream.binance.vision/stream?streams=";
const FLUSH_MS = 250;     // at most four chart updates a second, however fast the trades come

let ws: WebSocket | null = null;
let wsKey = "";
let retry = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let flushTimer: ReturnType<typeof setTimeout> | undefined;
// Keyed by the pair ("BTCUSDT"); names = how the app spells it where it's watched
let names = new Map<string, Set<string>>();
const pending = new Map<string, { t: number; o: number; p: number; h: number; l: number; v: number; b: number }>();

function flush() {
  flushTimer = undefined;
  pending.forEach((q, pair) => {
    names.get(pair)?.forEach(symbol => {
      engine.setQuote(symbol, q.p, q.t);
      window.dispatchEvent(new CustomEvent("tv:live-price", {
        detail: { symbol, price: q.p, open: q.o, high: q.h, low: q.l, ticks: q.v, buy: q.b, time: q.t, marketOpen: true, source: "binance" },
      }));
    });
  });
  pending.clear();
}

// (buy: the quantity a taker bought — the buyer wasn't the resting order)
function onTrade(pair: string, t: number, p: number, v: number, buyerIsMaker: boolean) {
  if (!(p > 0) || !(t > 0)) return;
  const b = buyerIsMaker ? 0 : v;
  const q = pending.get(pair);
  if (q) { q.t = Math.max(q.t, t); q.p = p; q.h = Math.max(q.h, p); q.l = Math.min(q.l, p); q.v += v; q.b += b; }
  else pending.set(pair, { t, o: p, p, h: p, l: p, v, b });
  if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS);
}

function close() {
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = undefined; }
  const old = ws;
  ws = null;
  if (old) { old.onclose = null; try { old.close(); } catch { /* already closed */ } }
}

function connect() {
  if (!wsKey) return;
  const key = wsKey;
  let sock: WebSocket;
  try { sock = new WebSocket(WS + key.split(",").map(s => `${s.toLowerCase()}@aggTrade`).join("/")); } catch { return; }
  ws = sock;
  sock.onopen = () => { retry = 0; };
  sock.onmessage = ev => {
    try {
      const d = JSON.parse(ev.data)?.data;
      // aggTrade: s pair, p price, q quantity, T trade time (ms), m the buyer was the maker (a sell)
      if (d?.e === "aggTrade") onTrade(d.s, Number(d.T), parseFloat(d.p), parseFloat(d.q), d.m === true);
    } catch { /* ignore a bad frame */ }
  };
  sock.onclose = () => {
    if (ws !== sock || wsKey !== key) return;
    ws = null;
    // Back off 1 s, 2 s, 4 s … up to 30 s
    const wait = Math.min(30000, 1000 * 2 ** retry++);
    retryTimer = setTimeout(connect, wait);
  };
}

// Keep one live stream open for exactly these symbols (the crypto ones among them). Each caller (owner)
// has its own list and the stream follows all of them together.
const owners = new Map<string, string[]>();
export function watchCryptoSymbols(symbols: string[], owner = "main") {
  owners.set(owner, symbols);
  const want = new Map<string, Set<string>>();
  owners.forEach(list => list.forEach(name => {
    const pair = cryptoNorm(name);
    if (!CRYPTO_SYMBOLS.has(pair)) return;
    if (!want.has(pair)) want.set(pair, new Set());
    want.get(pair)!.add(name);
  }));
  names = want;
  const key = Array.from(want.keys()).sort().join(",");
  if (key === wsKey) return;
  wsKey = key;
  close();
  retry = 0;
  connect();
}
