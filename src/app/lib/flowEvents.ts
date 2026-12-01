"use client";

// The live order-flow event feed (components/orderflow: the panel's "Live events" tab) and the
// liquidations behind the chart's liquidation markers. Events, newest last:
//   whale        one aggressive print of at least whaleUsd (trades of one moment and side grouped)
//   burst        trades per second jumping to 5× the last minute's pace (at least 20 a second)
//   sweep        one aggressive order taking 3+ price levels at once (sweepUsd or more)
//   absorption   takers hitting one side for absorbUsd or more in 5 s while the price holds   (chart pair)
//   iceberg      more filled at a price than the book ever showed there                    (chart pair)
//   pulled       a resting wall of pulledUsd or more near the price withdrawn without trades (chart pair)
//   liquidation  a forced liquidation on Bybit's perpetual futures (the watched markets; long or short)
// whale / burst / sweep are watched on several markets at once over one connection (Binance's public
// trade stream, the markets in WATCH plus the chart's); liquidations from Binance futures' public
// public liquidation stream (each watched market); the chart pair's book-based events come from its OrderFlowHub (lib/orderFlow).
// Everything is live from when it starts: Binance publishes no history of liquidations.

const SPOT_WS = "wss://data-stream.binance.vision/stream?streams=";
// (liquidations from Bybit's public stream: Binance's futures streams were seen delivering nothing in India)
const LIQ_WS = "wss://stream.bybit.com/v5/public/linear";
export const WATCH = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "DOGEUSDT"];

export type FlowKind = "whale" | "burst" | "sweep" | "absorption" | "iceberg" | "pulled" | "liquidation";
export type FlowEvent = { id: number; t: number; sym: string; kind: FlowKind; buy: boolean; usd: number; price: number; text: string };
export type Liquidation = { t: number; sym: string; long: boolean; price: number; qty: number; usd: number };

export const flowThresholds = { whaleUsd: 250_000, sweepUsd: 50_000, absorbUsd: 300_000, pulledUsd: 500_000 };

// ---- the events, shared
let seq = 0;
export const flowEvents: FlowEvent[] = [];
const subs = new Set<() => void>();
let pingT: ReturnType<typeof setTimeout> | undefined;
const ping = () => { if (!pingT) pingT = setTimeout(() => { pingT = undefined; subs.forEach(f => f()); }, 300); };
export const subscribeFlowEvents = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function pushFlowEvent(e: Omit<FlowEvent, "id">) {
  flowEvents.push({ ...e, id: ++seq });
  if (flowEvents.length > 600) flowEvents.splice(0, flowEvents.length - 500);
  ping();
}
export const usdText = (v: number) => (v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}K` : `$${v.toFixed(0)}`);

// ---- liquidations (Binance futures, every market)
export const liquidations = new Map<string, Liquidation[]>();     // symbol -> its liquidations, the last 6 hours
const LIQ_KEEP = 6 * 3600_000;

// ---- the watcher: several markets' trades + the liquidation stream, while anything needs it
type PairState = { since: number; perSec: Map<number, number>; lastBurst: number; open: { t: number; buy: boolean; q: number; usd: number; prices: Set<number>; lo: number; hi: number } | null };

class Watcher {
  private spot: WebSocket | null = null;
  private fut: WebSocket | null = null;
  private closed = false;
  private pairs: string[] = [];
  private st = new Map<string, PairState>();
  private retry = 0;
  private futRetry = 0;

  constructor(extra: string[]) { this.setPairs(extra); }

  setPairs(extra: string[]) {
    const next = Array.from(new Set([...WATCH, ...extra.filter(Boolean)]));
    if (next.join() === this.pairs.join()) return;
    this.pairs = next;
    for (const ws of [this.spot, this.fut]) if (ws) { ws.onclose = null; try { ws.close(); } catch { /* closed */ } }
    this.spot = this.fut = null;
    this.openSpot();
    this.openFut();
  }

  private openSpot() {
    if (this.closed) return;
    let ws: WebSocket;
    try { ws = new WebSocket(SPOT_WS + this.pairs.map(p => `${p.toLowerCase()}@aggTrade`).join("/")); } catch { return; }
    this.spot = ws;
    ws.onopen = () => { this.retry = 0; };
    ws.onmessage = ev => {
      try { const d = JSON.parse(ev.data)?.data; if (d?.e === "aggTrade") this.trade(d.s, Number(d.T), +d.p, +d.q, d.m === true); } catch { /* a bad frame */ }
    };
    ws.onclose = () => { if (this.spot !== ws || this.closed) return; this.spot = null; setTimeout(() => this.openSpot(), Math.min(30000, 1000 * 2 ** this.retry++)); };
  }

  private openFut() {
    if (this.closed) return;
    let ws: WebSocket;
    try { ws = new WebSocket(LIQ_WS); } catch { return; }
    this.fut = ws;
    let hb: ReturnType<typeof setInterval> | undefined;
    ws.onopen = () => {
      this.futRetry = 0;
      ws.send(JSON.stringify({ op: "subscribe", args: this.pairs.map(p => `allLiquidation.${p}`) }));
      // (Bybit closes a quiet connection: a ping every 20 s)
      hb = setInterval(() => { try { ws.send(JSON.stringify({ op: "ping" })); } catch { /* closed */ } }, 20_000);
    };
    ws.onmessage = ev => {
      try {
        const m = JSON.parse(ev.data);
        if (!String(m?.topic || "").startsWith("allLiquidation.")) return;
        for (const o of m.data || []) {
          const price = +o.p, qty = +o.v, usd = price * qty;
          // (Bybit: side "Buy" means a long position was liquidated, "Sell" a short one)
          const L: Liquidation = { t: Number(o.T), sym: String(o.s), long: o.S === "Buy", price, qty, usd };
          const list = liquidations.get(L.sym) || [];
          list.push(L);
          while (list.length && list[0].t < L.t - LIQ_KEEP) list.shift();
          liquidations.set(L.sym, list);
          if (usd >= 10_000) pushFlowEvent({ t: L.t, sym: L.sym, kind: "liquidation", buy: !L.long, usd, price, text: `${L.long ? "Long" : "Short"} liquidated ${usdText(usd)} at ${price}` });
          else ping();
        }
      } catch { /* a bad frame */ }
    };
    ws.onclose = () => { if (hb) clearInterval(hb); if (this.fut !== ws || this.closed) return; this.fut = null; setTimeout(() => this.openFut(), Math.min(60000, 2000 * 2 ** this.futRetry++)); };
  }

  private state(sym: string): PairState {
    let s = this.st.get(sym);
    if (!s) { s = { since: Date.now(), perSec: new Map(), lastBurst: 0, open: null }; this.st.set(sym, s); }
    return s;
  }

  private trade(sym: string, t: number, p: number, q: number, sold: boolean) {
    const s = this.state(sym);
    const buy = !sold, usd = p * q;
    const sec = Math.floor(t / 1000);
    s.perSec.set(sec, (s.perSec.get(sec) ?? 0) + 1);
    // one moment and one side: one print (an order filling several resting orders / levels)
    const o = s.open;
    if (o && o.t === t && o.buy === buy) { o.q += q; o.usd += usd; o.prices.add(p); o.lo = Math.min(o.lo, p); o.hi = Math.max(o.hi, p); }
    else { this.closePrint(sym, s); s.open = { t, buy, q, usd, prices: new Set([p]), lo: p, hi: p }; }
    // bursts: the last 2 s against the minute before
    // (only once a full minute has been seen: before that the "last minute" isn't one)
    if (t - s.lastBurst > 30_000 && Date.now() - s.since > 65_000) {
      let last2 = 0, prev = 0;
      for (let k = sec - 1; k <= sec; k++) last2 += s.perSec.get(k) ?? 0;
      for (let k = sec - 61; k < sec - 1; k++) prev += s.perSec.get(k) ?? 0;
      const rate = last2 / 2, avg = prev / 60;
      if (rate >= 20 && avg > 0 && rate >= 5 * avg) {
        s.lastBurst = t;
        pushFlowEvent({ t, sym, kind: "burst", buy, usd: 0, price: p, text: `Trade burst: ${rate.toFixed(0)} trades/s (${(rate / avg).toFixed(1)}× the last minute)` });
      }
    }
    if (s.perSec.size > 120) s.perSec.forEach((_, k) => { if (k < sec - 90) s.perSec.delete(k); });
  }

  private closePrint(sym: string, s: PairState) {
    const o = s.open;
    if (!o) return;
    s.open = null;
    const side = o.buy ? "buy" : "sell";
    if (o.prices.size >= 3 && o.usd >= flowThresholds.sweepUsd)
      pushFlowEvent({ t: o.t, sym, kind: "sweep", buy: o.buy, usd: o.usd, price: o.buy ? o.hi : o.lo, text: `${o.buy ? "Buy" : "Sell"} sweep ${usdText(o.usd)}: one order cleared ${o.prices.size} price levels, ${o.buy ? o.lo : o.hi} → ${o.buy ? o.hi : o.lo}` });
    else if (o.usd >= flowThresholds.whaleUsd)
      pushFlowEvent({ t: o.t, sym, kind: "whale", buy: o.buy, usd: o.usd, price: o.lo, text: `Whale ${side} ${usdText(o.usd)} at ${o.lo}` });
  }

  close() {
    this.closed = true;
    for (const ws of [this.spot, this.fut]) if (ws) { ws.onclose = null; try { ws.close(); } catch { /* closed */ } }
    this.spot = this.fut = null;
  }
}

let watcher: Watcher | null = null;
const users = new Map<number, string>();
let userSeq = 0;
/** start (or share) the watcher, the chart's pair watched too; returns its release */
export function acquireFlowWatch(chartPair: string): () => void {
  const id = ++userSeq;
  users.set(id, chartPair);
  const extra = Array.from(users.values());
  if (!watcher) watcher = new Watcher(extra); else watcher.setPairs(extra);
  return () => {
    users.delete(id);
    if (!users.size) { watcher?.close(); watcher = null; }
    else watcher?.setPairs(Array.from(users.values()));
  };
}
