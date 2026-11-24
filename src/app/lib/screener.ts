"use client";

// The screeners (app/screener), on our own data: the symbols with our own feeds — gold and silver,
// the forex pairs (our MT5 broker's candles) and the Binance pairs — so every figure comes from the
// same candles as their charts.
//  · Screener: each symbol's figures from its daily candles (price, change, volume and relative
//    volume, performance, RSI, ATR %, volatility, the 50 / 200-day averages, the 52-week range)
//  · Pine Screener: any Pine script run on every symbol at a timeframe; its plots' last values
import { VANTAGE_SYMBOLS } from "./vantageFeed";
import { CRYPTO_PAIRS } from "./cryptoSymbols";
import { fetchPineTimeframeData } from "./pineDataFetch";
import type { Bar } from "./pineScriptEngine";

export type Group = "Metals" | "Forex" | "Crypto";
export type ScreenSymbol = { symbol: string; display: string; name: string; group: Group };

const METALS: Record<string, string> = { XAUUSD: "Gold", XAGUSD: "Silver" };
const CCY: Record<string, string> = { EUR: "Euro", USD: "US Dollar", GBP: "British Pound", JPY: "Japanese Yen", CHF: "Swiss Franc", CAD: "Canadian Dollar", AUD: "Australian Dollar", NZD: "New Zealand Dollar", INR: "Indian Rupee", MXN: "Mexican Peso" };

export function screenUniverse(): ScreenSymbol[] {
  const out: ScreenSymbol[] = [];
  VANTAGE_SYMBOLS.forEach(s => {
    const display = `${s.slice(0, 3)}/${s.slice(3)}`;
    if (METALS[s]) out.push({ symbol: display, display, name: METALS[s], group: "Metals" });
    else if (s.length === 6) out.push({ symbol: display, display, name: `${CCY[s.slice(0, 3)] || s.slice(0, 3)} / ${CCY[s.slice(3)] || s.slice(3)}`, group: "Forex" });
  });
  CRYPTO_PAIRS.forEach(p => out.push({ symbol: p.symbol, display: p.symbol, name: p.name, group: "Crypto" }));
  return out;
}

// ---- candles, kept a few minutes (both screeners and re-scans share them)
const cache = new Map<string, { at: number; p: Promise<Bar[]> }>();
export function candles(symbol: string, pineTf: string): Promise<Bar[]> {
  const k = `${symbol}|${pineTf}`;
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.p;
  const p = fetchPineTimeframeData(pineTf, symbol).catch(() => [] as Bar[]);
  cache.set(k, { at: Date.now(), p });
  return p;
}

// A few at a time, in order (the PC and the server stay responsive)
export async function eachLimited<T>(items: T[], limit: number, fn: (x: T, i: number) => Promise<void>, stop?: () => boolean) {
  let next = 0;
  const worker = async () => { while (next < items.length && !stop?.()) { const i = next++; await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

// ---- the Screener's figures
export type Metrics = {
  price: number; chg: number; chgPct: number; volume: number; relVol: number | null;
  perfW: number | null; perfM: number | null; perf3M: number | null; perfYTD: number | null; perfY: number | null;
  rsi: number | null; atrPct: number | null; volatility: number | null;
  sma50: number | null; sma200: number | null; high52: number; low52: number; fromHigh: number; fromLow: number;
  trend: "Above both" | "Above 50" | "Below 50" | "Below both" | "—";
};

const pct = (a: number, b: number) => (b ? ((a - b) / b) * 100 : 0);
const back = (bars: Bar[], n: number) => (bars.length > n ? bars[bars.length - 1 - n].close : null);
const sma = (v: number[], n: number) => (v.length >= n ? v.slice(-n).reduce((s, x) => s + x, 0) / n : null);

function rsi14(closes: number[]): number | null {
  if (closes.length < 15) return null;
  let up = 0, dn = 0;
  for (let i = 1; i <= 14; i++) { const d = closes[i] - closes[i - 1]; if (d > 0) up += d; else dn -= d; }
  up /= 14; dn /= 14;
  for (let i = 15; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    up = (up * 13 + Math.max(d, 0)) / 14; dn = (dn * 13 + Math.max(-d, 0)) / 14;
  }
  return dn === 0 ? 100 : 100 - 100 / (1 + up / dn);
}

export function metricsOf(bars: Bar[]): Metrics | null {
  if (bars.length < 2) return null;
  const last = bars[bars.length - 1], prev = bars[bars.length - 2];
  const closes = bars.map(b => b.close);
  const vols = bars.map(b => b.volume || 0);
  const avgVol = sma(vols.slice(0, -1), 20);
  const year = bars.slice(-252);
  const high52 = Math.max(...year.map(b => b.high)), low52 = Math.min(...year.map(b => b.low));
  // (ATR 14 as % of the price; volatility: daily returns' deviation over 20 days, yearly)
  let atr: number | null = null;
  if (bars.length > 15) {
    const trs = bars.slice(-14).map((b, i, a) => { const pc = i ? a[i - 1].close : bars[bars.length - 15].close; return Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc)); });
    atr = trs.reduce((s, x) => s + x, 0) / 14;
  }
  let volatility: number | null = null;
  if (closes.length > 21) {
    const r = closes.slice(-21).map((c, i, a) => (i ? Math.log(c / a[i - 1]) : 0)).slice(1);
    const m = r.reduce((s, x) => s + x, 0) / r.length;
    volatility = Math.sqrt(r.reduce((s, x) => s + (x - m) ** 2, 0) / (r.length - 1)) * Math.sqrt(252) * 100;
  }
  const yStart = new Date(new Date(last.time * 1000).getUTCFullYear(), 0, 1).getTime() / 1000;
  const ytdBase = bars.find(b => b.time >= yStart);
  const s50 = sma(closes, 50), s200 = sma(closes, 200);
  const trend: Metrics["trend"] = s50 == null ? "—" : s200 == null ? (last.close >= s50 ? "Above 50" : "Below 50")
    : last.close >= s50 && last.close >= s200 ? "Above both" : last.close < s50 && last.close < s200 ? "Below both" : last.close >= s50 ? "Above 50" : "Below 50";
  const p = (n: number) => { const b = back(bars, n); return b != null ? pct(last.close, b) : null; };
  return {
    price: last.close, chg: last.close - prev.close, chgPct: pct(last.close, prev.close), volume: last.volume || 0,
    relVol: avgVol ? (last.volume || 0) / avgVol : null,
    perfW: p(5), perfM: p(21), perf3M: p(63), perfYTD: ytdBase ? pct(last.close, ytdBase.open) : null, perfY: p(252),
    rsi: rsi14(closes), atrPct: atr != null ? (atr / last.close) * 100 : null, volatility,
    sma50: s50, sma200: s200, high52, low52, fromHigh: pct(last.close, high52), fromLow: pct(last.close, low52), trend,
  };
}
