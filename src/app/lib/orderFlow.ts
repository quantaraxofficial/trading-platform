"use client";
import { binanceGet } from "./binanceRest";
import { flowThresholds, pushFlowEvent, usdText } from "./flowEvents";

// Crypto order flow (ATAS-style tools), from Binance's real trades and order book, shared by everything
// that shows it (components/orderflow): one connection per pair, the liquidity heatmap's (lib/liquidityBook).
//   Smart Tape   the trades, those of one moment and one side grouped into one print (as one market
//                order filling several resting orders), with a minimum size filter
//   Big trades   prints much larger than usual: at least the 99th percentile of the last 3,000 prints
//                (adaptive) or the size set by the user
//   Icebergs     a price where takers filled clearly more than the book ever showed resting there while
//                the level kept standing (refilled): hidden size. Binance gives no order-by-order data,
//                so this is the executed-vs-displayed test, as ATAS does on markets without MBO
//   Speed        trades per second (live), and each candle's trade count (Binance klines for history)
//   Pressure     DOM pressure: resting bids vs asks within ±0.5% of the price; market pressure: what
//                takers bought vs sold in the last 30 seconds
// The last half hour of trades is fetched once when it starts, so the tape and big trades aren't empty.

import { acquireBook, releaseBook, type Recorder } from "./liquidityBook";

const KEEP_MS = 2 * 3600_000;

export type Print = { t: number; p: number; q: number; buy: boolean; n: number };
export type Iceberg = { t: number; p: number; buy: boolean; executed: number; shown: number };

type Level = { exec: number; shown: number; t0: number; last: number; reported: boolean };

export class OrderFlowHub {
  readonly pair: string;
  readonly book: Recorder;
  tape: Print[] = [];                       // newest last, the last 2 hours
  big: Print[] = [];
  icebergs: Iceberg[] = [];
  bigMin = 0;
  iceRatio = 2;                             // an iceberg: filled >= this x the most the level showed                               // user's minimum size for a big trade (0: adaptive only)
  private sizes: number[] = [];             // recent print sizes, for the adaptive threshold
  private threshold = Infinity;
  private perSec = new Map<number, number>();      // second -> trades
  private flow: { t: number; buy: number; sell: number }[] = [];
  private levels = new Map<string, Level>();
  private open: Print | null = null;
  readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private onTrade = (t: number, p: number, q: number, sold: boolean) => this.trade(t, p, q, sold, true);
  // the event feed's book-based events (lib/flowEvents): absorption and pulled walls
  private lastTradeAt = new Map<number, number>();    // price -> when it last traded
  private absorb = { buy: [] as { t: number; usd: number }[], sell: [] as { t: number; usd: number }[], at: { buy: 0, sell: 0 } };
  private onLevel = (bid: boolean, p: number, was: number, now: number) => this.level(bid, p, was, now);

  constructor(pair: string) {
    this.pair = pair;
    this.book = acquireBook(pair);
    this.book.tradeListeners.add(this.onTrade);
    this.book.levelListeners.add(this.onLevel);
    void this.history();
  }

  private async history() {
    try {
      const end = Date.now(), from = end - 30 * 60_000;
      const r = await binanceGet(`aggTrades?symbol=${this.pair}&startTime=${from}&endTime=${end}&limit=1000`);
      if (!r.ok) return;
      let rows: any[] = await r.json();
      // (a busy pair has far more than 1,000 trades in half an hour: the newest ones are what's wanted)
      if (rows.length === 1000) {
        const r2 = await binanceGet(`aggTrades?symbol=${this.pair}&limit=1000`);
        if (r2.ok) rows = await r2.json();
      }
      const firstLive = this.tape.length ? this.tape[0].t : Infinity;
      const live = this.tape, liveBig = this.big;
      this.tape = []; this.big = []; this.open = null;
      for (const x of rows) { const t = Number(x.T); if (t < firstLive) this.trade(t, +x.p, +x.q, x.m === true, false); }
      this.flush();
      this.tape.push(...live); this.big.push(...liveBig);
      this.ping();
    } catch { /* live only */ }
  }

  private trade(t: number, p: number, q: number, sold: boolean, live: boolean) {
    const buy = !sold;
    const sec = Math.floor(t / 1000);
    this.perSec.set(sec, (this.perSec.get(sec) ?? 0) + 1);
    // Smart Tape: the same moment, side and price-direction → one print
    const o = this.open;
    if (o && o.t === t && o.buy === buy) { o.q += q; o.n++; o.p = p; }
    else { this.flush(); this.open = { t, p, q, buy, n: 1 }; }
    if (live) {
      this.flow.push({ t, buy: buy ? q : 0, sell: sold ? q : 0 });
      this.lastTradeAt.set(p, t);
      if (this.lastTradeAt.size > 4000) { const cut = t - 10_000; this.lastTradeAt.forEach((v, k) => { if (v < cut) this.lastTradeAt.delete(k); }); }
      this.absorption(t, p, q, buy);
      this.iceberg(t, p, q, buy);
      this.ping();
    }
  }

  private flush() {
    const o = this.open;
    if (!o) return;
    this.open = null;
    this.tape.push(o);
    this.sizes.push(o.q);
    if (this.sizes.length > 3000) this.sizes.splice(0, this.sizes.length - 3000);
    if (this.sizes.length % 100 === 0 || this.threshold === Infinity) {
      const s = [...this.sizes].sort((a, b) => a - b);
      this.threshold = s.length >= 200 ? s[Math.floor(s.length * 0.99)] : Infinity;
    }
    if (o.q >= this.bigThreshold()) this.big.push(o);
    const cut = o.t - KEEP_MS;
    if (this.tape.length > 20000) this.tape.splice(0, 5000);
    while (this.big.length && this.big[0].t < cut) this.big.shift();
  }

  // Absorption: takers hitting one side for absorbUsd or more in 5 s while the price holds (within 0.02%)
  private absorption(t: number, p: number, q: number, buy: boolean) {
    const side = buy ? "buy" : "sell";
    const w = this.absorb[side];
    w.push({ t, usd: p * q });
    while (w.length && w[0].t < t - 5000) w.shift();
    if (t - this.absorb.at[side] < 20_000) return;
    const usd = w.reduce((a, x) => a + x.usd, 0);
    if (usd < flowThresholds.absorbUsd) return;
    const first = this.tape.find(x => x.t >= t - 5000);
    if (!first) return;
    const moved = Math.abs(p - first.p) / p;
    if (moved > 0.0002) return;
    this.absorb.at[side] = t;
    pushFlowEvent({ t, sym: this.pair, kind: "absorption", buy, usd, price: p, text: `Absorption: ${buy ? "buyers lifted" : "sellers hit"} ${usdText(usd)} in 5 s at ${p}, price held (passive ${buy ? "seller" : "buyer"})` });
  }

  // Pulled: a resting wall of pulledUsd or more within 0.5% of the price withdrawn (down to under 20%)
  // without trades at that price in the last 3 s
  private level(bid: boolean, p: number, was: number, now: number) {
    if (!(was > now) || was * p < flowThresholds.pulledUsd || now > was * 0.2) return;
    const t = Date.now();
    if ((this.lastTradeAt.get(p) ?? 0) > t - 3000) return;
    const mid = this.tape.length ? this.tape[this.tape.length - 1].p : p;
    if (Math.abs(p - mid) / mid > 0.005) return;
    pushFlowEvent({ t, sym: this.pair, kind: "pulled", buy: bid, usd: (was - now) * p, price: p, text: `Pulled ${usdText((was - now) * p)} ${bid ? "bid" : "offer"} at ${p} (withdrawn, not traded)` });
  }

  bigThreshold() { return this.bigMin > 0 ? this.bigMin : this.threshold; }

  // An aggressive buy lifts the ask at p; a sell hits the bid at p. The level's resting size is read as
  // the trade lands (the book's diff for it comes a moment later)
  private iceberg(t: number, p: number, q: number, buy: boolean) {
    const side = buy ? this.book.asks : this.book.bids;
    if (!this.book.isSynced) return;
    const shown = side.get(p) ?? 0;
    const key = `${buy ? "a" : "b"}${p}`;
    let L = this.levels.get(key);
    if (!L || t - L.last > 60_000) { L = { exec: 0, shown, t0: t, last: t, reported: false }; this.levels.set(key, L); }
    L.exec += q; L.last = t; L.shown = Math.max(L.shown, shown);
    // check a little later: the level must still be standing after the fills
    const typical = this.sizes.length ? this.sizes[Math.floor(this.sizes.length / 2)] : 0;
    setTimeout(() => {
      const still = (buy ? this.book.asks : this.book.bids).get(p) ?? 0;
      if (L!.reported || still <= 0 || L!.shown <= 0) return;
      if (L!.exec >= this.iceRatio * L!.shown && L!.exec >= 10 * typical) {
        L!.reported = true;
        this.icebergs.push({ t: L!.t0, p, buy, executed: L!.exec, shown: L!.shown });
        // (to the event feed from $25K: smaller ones are everyday noise; the Icebergs tab lists all)
        if (L!.exec * p >= 25_000) pushFlowEvent({ t: L!.t0, sym: this.pair, kind: "iceberg", buy, usd: L!.exec * p, price: p, text: `Iceberg: ${usdText(L!.exec * p)} filled at ${p} where the book showed ${usdText(L!.shown * p)} (hidden ${buy ? "seller" : "buyer"})` });
        if (this.icebergs.length > 300) this.icebergs.shift();
        this.ping();
      }
    }, 400);
    if (this.levels.size > 5000) { const cut = t - 60_000; this.levels.forEach((v, k) => { if (v.last < cut) this.levels.delete(k); }); }
  }

  /** trades per second over the last `s` seconds */
  speed(s = 10): number {
    const now = Math.floor(Date.now() / 1000);
    let n = 0;
    for (let k = now - s; k < now; k++) n += this.perSec.get(k) ?? 0;
    if (this.perSec.size > 7200) this.perSec.forEach((_, k) => { if (k < now - 7200) this.perSec.delete(k); });
    return n / s;
  }
  /** trades in [from, to) seconds, from what was seen live */
  tradesIn(from: number, to: number): number | null {
    let n = 0, any = false;
    for (let k = from; k < to; k++) { const v = this.perSec.get(k); if (v) { n += v; any = true; } }
    return any ? n : null;
  }
  /** 0..1: share of resting size on the bid side within ±0.5% of the price */
  domPressure(): { bid: number; ask: number } | null {
    if (!this.book.isSynced) return null;
    let bb = 0, ba = Infinity;
    this.book.bids.forEach((_, p) => { if (p > bb) bb = p; });
    this.book.asks.forEach((_, p) => { if (p < ba) ba = p; });
    if (!bb || ba === Infinity) return null;
    const mid = (bb + ba) / 2, lo = mid * 0.995, hi = mid * 1.005;
    let bid = 0, ask = 0;
    this.book.bids.forEach((q, p) => { if (p >= lo) bid += q; });
    this.book.asks.forEach((q, p) => { if (p <= hi) ask += q; });
    return { bid, ask };
  }
  marketPressure(ms = 30_000): { buy: number; sell: number } {
    const cut = Date.now() - ms;
    while (this.flow.length && this.flow[0].t < cut) this.flow.shift();
    let buy = 0, sell = 0;
    for (const f of this.flow) { buy += f.buy; sell += f.sell; }
    return { buy, sell };
  }

  private ping() { if (!this.timer) this.timer = setTimeout(() => { this.timer = undefined; this.flush(); this.listeners.forEach(f => f()); }, 300); }

  close() {
    this.book.tradeListeners.delete(this.onTrade);
    this.book.levelListeners.delete(this.onLevel);
    releaseBook(this.pair);
    if (this.timer) clearTimeout(this.timer);
  }
}

const hubs = new Map<string, { h: OrderFlowHub; users: number }>();
export function acquireOrderFlow(pair: string): OrderFlowHub {
  let e = hubs.get(pair);
  if (!e) { e = { h: new OrderFlowHub(pair), users: 0 }; hubs.set(pair, e); }
  e.users++;
  return e.h;
}
export function releaseOrderFlow(pair: string) {
  const e = hubs.get(pair);
  if (!e) return;
  if (--e.users <= 0) { e.h.close(); hubs.delete(pair); }
}

// Each candle's trade count, from Binance's klines (field 8), for the intervals Binance has
const KLINE: Record<number, string> = { 1: "1s", 60: "1m", 180: "3m", 300: "5m", 900: "15m", 1800: "30m", 3600: "1h", 7200: "2h", 14400: "4h", 21600: "6h", 28800: "8h", 43200: "12h", 86400: "1d" };
const countCache = new Map<string, Map<number, number>>();
export async function tradeCounts(pair: string, barSec: number, from: number, to: number): Promise<Map<number, number>> {
  const key = `${pair}|${barSec}`;
  let m = countCache.get(key);
  if (!m) { m = new Map(); countCache.set(key, m); }
  const iv = KLINE[barSec];
  if (!iv) return m;
  // (only what's missing, newest 1,000 candles at a time)
  let end = to * 1000 + barSec * 1000 - 1;
  for (let i = 0; i < 3 && end >= from * 1000; i++) {
    const missing = (() => { for (let t = Math.floor(end / 1000 / barSec) * barSec; t >= Math.max(from, end / 1000 - barSec * 1000); t -= barSec) if (!m!.has(t)) return true; return false; })();
    if (!missing) { end -= barSec * 1000 * 1000; continue; }
    try {
      const r = await binanceGet(`klines?symbol=${pair}&interval=${iv}&endTime=${Math.floor(end)}&limit=1000`);
      if (!r.ok) break;
      const rows: any[] = await r.json();
      if (!rows.length) break;
      for (const k of rows) m.set(Math.floor(Number(k[0]) / 1000), Number(k[8]));
      end = Number(rows[0][0]) - 1;
    } catch { break; }
  }
  return m;
}
