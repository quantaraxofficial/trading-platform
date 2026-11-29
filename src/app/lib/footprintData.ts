"use client";

// Crypto footprint data: each candle's traded volume per price, split into what takers bought and sold,
// from Binance's trades (aggTrade: price, quantity, and whether the buyer was the resting order).
// Live trades from the stream; the newest candles on screen from Binance's public trade history,
// fetched once each (at most MAX_FETCH_BARS of them, intervals up to an hour, gently paced).

const WS = "wss://data-stream.binance.vision/stream?streams=";
const REST = "https://data-api.binance.vision/api/v3/aggTrades";
export const TICK = 0;              // (price levels are kept at the trade price; rows are grouped when drawn)
const MAX_FETCH_BARS = 40;
const MAX_BAR_S = 3600;

// One candle: price -> [bought, sold]
export type Levels = Map<number, [number, number]>;

class Feed {
  readonly pair: string;
  barSec: number;
  readonly bars = new Map<number, Levels>();      // candle start (s) -> levels
  private complete = new Set<number>();           // candles whose whole history is in
  private fetching = new Set<number>();
  private queue: number[] = [];
  private busy = false;
  private liveFrom = Math.floor(Date.now() / 1000);  // trades before this come from the history
  private ws: WebSocket | null = null;
  private retry = 0;
  private closed = false;
  readonly listeners = new Set<() => void>();

  constructor(pair: string, barSec: number) { this.pair = pair; this.barSec = barSec; this.open(); }

  private add(bar: number, price: number, qty: number, sold: boolean) {
    let lv = this.bars.get(bar);
    if (!lv) { lv = new Map(); this.bars.set(bar, lv); }
    const e = lv.get(price);
    if (e) { if (sold) e[1] += qty; else e[0] += qty; } else lv.set(price, sold ? [0, qty] : [qty, 0]);
  }

  private open() {
    if (this.closed) return;
    let ws: WebSocket;
    try { ws = new WebSocket(`${WS}${this.pair.toLowerCase()}@aggTrade`); } catch { return; }
    this.ws = ws;
    ws.onopen = () => { this.retry = 0; };
    ws.onmessage = ev => {
      try {
        const d = JSON.parse(ev.data)?.data;
        if (d?.e !== "aggTrade") return;
        const t = Math.floor(Number(d.T) / 1000);
        this.add(Math.floor(t / this.barSec) * this.barSec, +d.p, +d.q, d.m === true);
        this.ping();
      } catch { /* a bad frame */ }
    };
    ws.onclose = () => {
      if (this.ws !== ws || this.closed) return;
      this.ws = null;
      // (trades missed while away: the history fills the candles again)
      this.liveFrom = Math.floor(Date.now() / 1000);
      setTimeout(() => this.open(), Math.min(30000, 1000 * 2 ** this.retry++));
    };
  }

  private pingTimer: ReturnType<typeof setTimeout> | undefined;
  private ping() { if (!this.pingTimer) this.pingTimer = setTimeout(() => { this.pingTimer = undefined; this.listeners.forEach(f => f()); }, 250); }

  // The candles on screen (start times, newest last): the newest ones without their history get it
  want(barStarts: number[]) {
    if (this.barSec > MAX_BAR_S) return;
    const need = barStarts.slice(-MAX_FETCH_BARS).filter(b => !this.complete.has(b) && !this.fetching.has(b) && b < this.liveFrom);
    // newest first: the ones people look at
    for (const b of need.reverse()) if (!this.queue.includes(b)) this.queue.push(b);
    void this.drain();
  }

  private async drain() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length && !this.closed) {
        const bar = this.queue.shift()!;
        this.fetching.add(bar);
        const end = Math.min(bar + this.barSec, this.liveFrom) * 1000 - 1;
        let from = bar * 1000;
        const got: [number, number, boolean][] = [];
        // (a page is up to 1,000 trades: a busy candle takes a few)
        for (let page = 0; page < 30 && from <= end; page++) {
          const r = await fetch(`${REST}?symbol=${this.pair}&startTime=${from}&endTime=${end}&limit=1000`, { cache: "no-store" });
          if (r.status === 429 || r.status === 418) { await new Promise(res => setTimeout(res, 30000)); page--; continue; }
          if (!r.ok) break;
          const rows: any[] = await r.json();
          for (const x of rows) got.push([+x.p, +x.q, x.m === true]);
          if (rows.length < 1000) break;
          from = Number(rows[rows.length - 1].T) + 1;
          await new Promise(res => setTimeout(res, 120));
        }
        // the history replaces this candle's levels up to where the live stream took over
        const live = this.bars.get(bar);
        const lv: Levels = new Map();
        for (const [p, q, sold] of got) { const e = lv.get(p); if (e) { if (sold) e[1] += q; else e[0] += q; } else lv.set(p, sold ? [0, q] : [q, 0]); }
        if (live && bar + this.barSec > this.liveFrom) live.forEach(([b, s], p) => { const e = lv.get(p); if (e) { e[0] += b; e[1] += s; } else lv.set(p, [b, s]); });
        this.bars.set(bar, lv);
        this.complete.add(bar);
        this.fetching.delete(bar);
        this.ping();
        await new Promise(res => setTimeout(res, 150));
      }
    } catch { /* tried again when the view asks */ } finally { this.busy = false; }
  }

  close() {
    this.closed = true;
    const ws = this.ws; this.ws = null;
    if (ws) { ws.onclose = null; try { ws.close(); } catch { /* closed */ } }
  }
}

// One feed per pair and candle length, shared; closed when the last chart lets go
const feeds = new Map<string, { f: Feed; users: number }>();
export function acquireFootprint(pair: string, barSec: number): Feed {
  const key = `${pair}|${barSec}`;
  let e = feeds.get(key);
  if (!e) { e = { f: new Feed(pair, barSec), users: 0 }; feeds.set(key, e); }
  e.users++;
  return e.f;
}
export function releaseFootprint(pair: string, barSec: number) {
  const key = `${pair}|${barSec}`;
  const e = feeds.get(key);
  if (!e) return;
  if (--e.users <= 0) { e.f.close(); feeds.delete(key); }
}
export type { Feed };
