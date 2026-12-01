"use client";
import { binanceGet } from "./binanceRest";

// Binance's order book, live, recorded for the liquidity heatmap (chartPrimitives/LiquidityHeatmap).
// The book: a REST snapshot plus the 100 ms diff stream, kept in step as Binance documents it (events
// at or before the snapshot are dropped, a gap in update ids starts it over). Every second a column is
// recorded: the resting quantity (bids and asks together) in 1-basis-point price bins within ±1.5% of
// the price, and that second's trades (bought / sold by takers, their average price) for the bubbles.
// Columns are kept for two hours, in memory: the history starts when the heatmap is opened.

const WS = "wss://data-stream.binance.vision/stream?streams=";
const RANGE = 0.015;                // recorded around the price: ±1.5%
const KEEP_S = 2 * 3600;            // seconds of columns kept

// A price bin: a round step near 1 basis point (1, 2 or 5 × 10^n: BTC $5, ETH $0.2), the same as the
// server's recorder (pipeline/marketdata/book_recorder.nice_grain), so recorded history lines up
export function niceGrain(price: number): number {
  const raw = price * 1e-4, p = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) if (raw <= m * p * 1.5) return m * p;
  return 10 * p;
}

export type Column = { t: number; base: number; q: Float32Array; buy: number; sell: number; vwap: number };
type Diff = { U: number; u: number; b: [string, string][]; a: [string, string][] };

class Recorder {
  readonly pair: string;
  columns: Column[] = [];
  grain = 0;                        // the bin size in price, fixed when the first column is made
  readonly bids = new Map<number, number>();      // (read by lib/orderFlow: DOM pressure, icebergs)
  readonly asks = new Map<number, number>();
  private lastId = 0;
  private synced = false;
  private queue: Diff[] = [];
  private ws: WebSocket | null = null;
  private tick: ReturnType<typeof setInterval> | undefined;
  private retry = 0;
  private closed = false;
  private trades = { buy: 0, sell: 0, pv: 0 };
  readonly listeners = new Set<() => void>();
  // every trade as it comes (time ms, price, quantity, sold = the buyer was resting): lib/orderFlow
  readonly tradeListeners = new Set<(t: number, p: number, q: number, sold: boolean) => void>();
  // every change of a level's resting size (bid?, price, was, now): lib/orderFlow's pulled-liquidity watch
  readonly levelListeners = new Set<(bid: boolean, p: number, was: number, now: number) => void>();
  get isSynced() { return this.synced; }

  constructor(pair: string) { this.pair = pair; this.open(); this.tick = setInterval(() => this.record(), 1000); }

  private open() {
    if (this.closed) return;
    const p = this.pair.toLowerCase();
    let ws: WebSocket;
    try { ws = new WebSocket(`${WS}${p}@depth@100ms/${p}@aggTrade`); } catch { return; }
    this.ws = ws;
    this.synced = false; this.queue = [];
    ws.onopen = () => { this.retry = 0; void this.snapshot(); };
    ws.onmessage = ev => {
      try {
        const d = JSON.parse(ev.data)?.data;
        if (d?.e === "depthUpdate") this.onDiff({ U: d.U, u: d.u, b: d.b, a: d.a });
        else if (d?.e === "aggTrade") {
          const q = parseFloat(d.q), px = parseFloat(d.p);
          if (d.m) this.trades.sell += q; else this.trades.buy += q;
          this.trades.pv += px * q;
          if (this.tradeListeners.size) this.tradeListeners.forEach(f => f(Number(d.T), px, q, d.m === true));
        }
      } catch { /* a bad frame */ }
    };
    ws.onclose = () => {
      if (this.ws !== ws || this.closed) return;
      this.ws = null;
      setTimeout(() => this.open(), Math.min(30000, 1000 * 2 ** this.retry++));
    };
  }

  private async snapshot() {
    try {
      const r = await binanceGet(`depth?symbol=${this.pair}&limit=5000`);
      if (!r.ok) throw new Error(String(r.status));
      const s = await r.json();
      this.bids.clear(); this.asks.clear();
      for (const [p, q] of s.bids) this.bids.set(+p, +q);
      for (const [p, q] of s.asks) this.asks.set(+p, +q);
      this.lastId = s.lastUpdateId;
      // buffered events: those at or before the snapshot are dropped, the rest applied in order
      const pending = this.queue; this.queue = [];
      this.synced = true;
      for (const d of pending) if (d.u > this.lastId) this.onDiff(d);
    } catch {
      setTimeout(() => { if (!this.closed && this.ws) void this.snapshot(); }, 3000);
    }
  }

  private onDiff(d: Diff) {
    if (!this.synced) { this.queue.push(d); if (this.queue.length > 2000) this.queue.shift(); return; }
    if (d.u <= this.lastId) return;
    // (the first event after the snapshot straddles it; after that each starts where the last ended)
    if (d.U > this.lastId + 1) { this.synced = false; this.queue = [d]; void this.snapshot(); return; }
    const watch = this.levelListeners.size > 0;
    for (const [p, q] of d.b) { const pr = +p, qt = +q; const was = watch ? this.bids.get(pr) ?? 0 : 0; if (qt === 0) this.bids.delete(pr); else this.bids.set(pr, qt); if (watch && was !== qt) this.levelListeners.forEach(f => f(true, pr, was, qt)); }
    for (const [p, q] of d.a) { const pr = +p, qt = +q; const was = watch ? this.asks.get(pr) ?? 0 : 0; if (qt === 0) this.asks.delete(pr); else this.asks.set(pr, qt); if (watch && was !== qt) this.levelListeners.forEach(f => f(false, pr, was, qt)); }
    this.lastId = d.u;
  }

  private record() {
    const t = Math.floor(Date.now() / 1000);
    const tr = this.trades; this.trades = { buy: 0, sell: 0, pv: 0 };
    if (!this.synced || !this.bids.size || !this.asks.size) return;
    let bestBid = 0, bestAsk = Infinity;
    this.bids.forEach((_, p) => { if (p > bestBid) bestBid = p; });
    this.asks.forEach((_, p) => { if (p < bestAsk) bestAsk = p; });
    const mid = (bestBid + bestAsk) / 2;
    if (!this.grain) this.grain = niceGrain(mid);
    const g = this.grain;
    const lo = Math.floor(mid * (1 - RANGE) / g), hi = Math.ceil(mid * (1 + RANGE) / g);
    const q = new Float32Array(hi - lo + 1);
    const add = (p: number, qt: number) => { const k = Math.floor(p / g) - lo; if (k >= 0 && k < q.length) q[k] += qt; };
    this.bids.forEach((qt, p) => add(p, qt));
    this.asks.forEach((qt, p) => add(p, qt));
    const vol = tr.buy + tr.sell;
    this.columns.push({ t, base: lo, q, buy: tr.buy, sell: tr.sell, vwap: vol ? tr.pv / vol : 0 });
    while (this.columns.length && this.columns[0].t < t - KEEP_S) this.columns.shift();
    this.listeners.forEach(f => f());
  }

  close() {
    this.closed = true;
    if (this.tick) clearInterval(this.tick);
    const ws = this.ws; this.ws = null;
    if (ws) { ws.onclose = null; try { ws.close(); } catch { /* closed */ } }
  }
}

// One recorder per pair, shared by every heatmap showing it; closed when the last one lets go
const recorders = new Map<string, { r: Recorder; users: number }>();
export function acquireBook(pair: string): Recorder {
  let e = recorders.get(pair);
  if (!e) { e = { r: new Recorder(pair), users: 0 }; recorders.set(pair, e); }
  e.users++;
  return e.r;
}
export function releaseBook(pair: string) {
  const e = recorders.get(pair);
  if (!e) return;
  if (--e.users <= 0) { e.r.close(); recorders.delete(pair); }
}
export type { Recorder };
