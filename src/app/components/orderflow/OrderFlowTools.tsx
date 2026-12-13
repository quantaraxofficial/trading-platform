"use client";

// Order flow tools for crypto charts (premium with live replay), as in ATAS, from Binance's real trades
// and book (lib/orderFlow; each candle's bought volume comes with our candles):
//   panes:   Delta (bought − sold per candle), Cumulative delta (CVD), Speed of tape (trades per candle,
//            bursts in yellow)
//   chart:   Big trades (bubbles sized by the print), Icebergs (diamonds where hidden size filled)
//   panel:   Cluster statistics (per candle: ask, bid, delta, delta/volume, session delta, volume,
//            session volume, trades, time), Smart tape, DOM and market pressure, speed, the iceberg list
// The volume footprint (chart type), the liquidity heatmap and the DOM are elsewhere.

import { useEffect, useRef, useState } from "react";
import { HistogramSeries, LineSeries, type IChartApi } from "@/app/lib/chart-engine";
import { hasExtras } from "@/lib/access";
import { LIQUIDITY_HEATMAP } from "../pine/usePineIndicators";
import { cryptoNorm, isCryptoSymbol } from "@/app/lib/cryptoSymbols";
import { acquireOrderFlow, releaseOrderFlow, tradeCounts, type OrderFlowHub } from "@/app/lib/orderFlow";
import { acquireFlowWatch, flowEvents, flowThresholds, liquidations, subscribeFlowEvents, usdText, type FlowKind } from "@/app/lib/flowEvents";
import { registerVoiceFunctions, VoiceQuestion } from "@/app/lib/voice/registry";

type Bar = { time: number; open: number; high: number; low: number; close: number; volume?: number; buyVolume?: number };
// Each tool's look, set in its settings (the gear in the Order flow menu)
export type FlowStyle = {
  deltaUp: string; deltaDown: string;
  cvdColor: string; cvdWidth: number;
  speedColor: string; speedBurst: string; burstX: number;
  bigBuy: string; bigSell: string; bigOpacity: number; bigScale: number; bigMaxR: number; bigLabels: boolean;
  iceColor: string; iceSize: number; iceLabels: boolean; iceRatio: number;
  panelBars: number;
  liqLong: string; liqShort: string; liqMinUsd: number; liqLabels: boolean;
  wallBid: string; wallAsk: string; wallWidth: number; wallLabels: boolean;
  whaleUsd: number; sweepUsd: number; absorbUsd: number; pulledUsd: number;
};
export const DEFAULT_STYLE: FlowStyle = {
  deltaUp: "#089981", deltaDown: "#F23645",
  cvdColor: "#2962FF", cvdWidth: 2,
  speedColor: "#787B86", speedBurst: "#FFD400", burstX: 2,
  bigBuy: "#089981", bigSell: "#F23645", bigOpacity: 45, bigScale: 1, bigMaxR: 26, bigLabels: true,
  iceColor: "#00BCD4", iceSize: 7, iceLabels: true, iceRatio: 2,
  panelBars: 12,
  liqLong: "#F23645", liqShort: "#089981", liqMinUsd: 1000, liqLabels: true,
  wallBid: "#089981", wallAsk: "#F23645", wallWidth: 140, wallLabels: true,
  whaleUsd: 250_000, sweepUsd: 50_000, absorbUsd: 300_000, pulledUsd: 500_000,
};
type Tools = { delta: boolean; cvd: boolean; speed: boolean; big: boolean; iceberg: boolean; liq: boolean; walls: boolean; panel: boolean; bigMin: number; style: FlowStyle };
const DEFAULT: Tools = { delta: false, cvd: false, speed: false, big: false, iceberg: false, liq: false, walls: false, panel: false, bigMin: 0, style: DEFAULT_STYLE };
const KEY = "tp-orderflow";
const load = (): Tools => { try { const v = JSON.parse(localStorage.getItem(KEY) || "{}"); return { ...DEFAULT, ...v, style: { ...DEFAULT_STYLE, ...(v.style || {}) } }; } catch { return DEFAULT; } };
const alpha = (hex: string, a: number) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex); if (!m) return hex; const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };
const save = (t: Tools) => { try { localStorage.setItem(KEY, JSON.stringify(t)); } catch { /* fine */ } };
export const ORDER_FLOW_TOOLS: Record<keyof Omit<Tools, "bigMin" | "style">, string> = {
  delta: "Delta", cvd: "Cumulative delta (CVD)", speed: "Speed of tape", big: "Big trades", iceberg: "Icebergs",
  liq: "Liquidations (Bybit futures, live)", walls: "Order book walls", panel: "Order flow panel (cluster statistics, smart tape, pressure, live events)",
};

const UP = "#089981", DN = "#F23645";
const fmt = (v: number) => { const a = Math.abs(v); return a >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : a >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : a >= 100 ? v.toFixed(0) : a >= 1 ? v.toFixed(2) : v.toFixed(4); };
const hhmm = (s: number) => new Date(s * 1000).toISOString().slice(11, 19);
const sold = (b: Bar) => Math.max(0, (b.volume ?? 0) - (b.buyVolume ?? 0));

// Big trades and icebergs on the candles
class FlowMarks {
  private chart: IChartApi | null = null;
  private series: any = null;
  req: (() => void) | null = null;
  constructor(private get: () => { hub: OrderFlowHub | null; big: boolean; ice: boolean; liq: boolean; walls: boolean; pair: string; st: FlowStyle; barTime: (ms: number) => number }) {}
  attached(p: any) { this.chart = p.chart; this.series = p.series; this.req = p.requestUpdate; }
  detached() { this.chart = null; this.series = null; this.req = null; }
  updateAllViews() { /* drawn from the hub each time */ }
  paneViews() { return [{ zOrder: () => "top" as const, renderer: () => ({ draw: (t: any) => this.draw(t) }) }]; }
  private draw(target: any) {
    const { hub, big, ice, liq, walls, pair, st, barTime } = this.get();
    const chart = this.chart, series = this.series;
    if (!chart || !series) return;
    // Liquidations (Bybit futures): per candle and side, a diamond at their average price,
    // "Longs −$X" (forced sells) below / "Shorts −$X" (forced buys) above
    if (liq) {
      const ts0 = chart.timeScale();
      const per = new Map<string, { t: number; long: boolean; usd: number; pq: number; q: number }>();
      for (const L of liquidations.get(pair) || []) {
        const bt = barTime(L.t), k = `${bt}|${L.long}`;
        const e = per.get(k) || { t: bt, long: L.long, usd: 0, pq: 0, q: 0 };
        e.usd += L.usd; e.pq += L.price * L.qty; e.q += L.qty; per.set(k, e);
      }
      target.useMediaCoordinateSpace(({ context: c, mediaSize }: any) => {
        c.save(); c.font = "bold 10px -apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
        per.forEach(e => {
          if (e.usd < st.liqMinUsd) return;
          const x = ts0.timeToCoordinate(e.t as any), y = series.priceToCoordinate(e.pq / e.q);
          if (x == null || y == null || x < -30 || x > mediaSize.width + 30) return;
          const col = e.long ? st.liqLong : st.liqShort, z = Math.min(10, 4 + Math.log10(Math.max(10, e.usd)) - 2);
          c.beginPath(); c.moveTo(x, y - z); c.lineTo(x + z, y); c.lineTo(x, y + z); c.lineTo(x - z, y); c.closePath();
          c.fillStyle = col; c.fill(); c.strokeStyle = "#fff"; c.lineWidth = 1; c.stroke();
          if (st.liqLabels) { c.fillStyle = col; c.fillText(`${e.long ? "Longs" : "Shorts"} −${usdText(e.usd)}`, x, e.long ? y + z + 8 : y - z - 8); }
        });
        c.restore();
      });
    }
    // Order book walls: the book's resting size now, in rows, as bars from the pane's right edge
    if (walls && hub && hub.book.isSynced) {
      target.useMediaCoordinateSpace(({ context: c, mediaSize }: any) => {
        const H = mediaSize.height, W = mediaSize.width;
        const pTop = series.coordinateToPrice(0), pBot = series.coordinateToPrice(H);
        if (pTop == null || pBot == null) return;
        const hi = Math.max(pTop, pBot), lo = Math.min(pTop, pBot);
        const rows = Math.max(20, Math.min(160, Math.floor(H / 4))), step = (hi - lo) / rows;
        if (!(step > 0)) return;
        const bid = new Float64Array(rows), ask = new Float64Array(rows);
        hub.book.bids.forEach((q, p) => { if (p >= lo && p < hi) bid[Math.floor((p - lo) / step)] += q; });
        hub.book.asks.forEach((q, p) => { if (p >= lo && p < hi) ask[Math.floor((p - lo) / step)] += q; });
        let max = 0; for (let i = 0; i < rows; i++) max = Math.max(max, bid[i], ask[i]);
        if (!(max > 0)) return;
        c.save();
        const rowH = H / rows, tops: { v: number; y: number; p: number; bid: boolean }[] = [];
        for (let i = 0; i < rows; i++) {
          const y = H - (i + 1) * rowH;
          for (const [arr, isBid] of [[bid, true], [ask, false]] as const) {
            const v = arr[i]; if (!v) continue;
            const len = st.wallWidth * Math.sqrt(v / max);
            c.fillStyle = alpha(isBid ? st.wallBid : st.wallAsk, 0.25 + 0.5 * v / max);
            c.fillRect(W - len, y + 0.5, len, Math.max(1, rowH - 1));
            tops.push({ v, y: y + rowH / 2, p: lo + (i + 0.5) * step, bid: isBid });
          }
        }
        if (st.wallLabels) {
          c.font = "10px -apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, sans-serif"; c.textAlign = "right"; c.textBaseline = "middle";
          for (const w of tops.sort((a, b) => b.v - a.v).slice(0, 4)) {
            c.fillStyle = w.bid ? st.wallBid : st.wallAsk;
            c.fillText(usdText(w.v * w.p), W - st.wallWidth - 4, w.y);
          }
        }
        c.restore();
      });
    }
    if (!hub) return;
    const ts = chart.timeScale();
    const th = hub.bigThreshold();
    target.useMediaCoordinateSpace(({ context: c, mediaSize }: any) => {
      c.save();
      c.font = "10px -apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, sans-serif";
      c.textAlign = "center"; c.textBaseline = "middle";
      if (big && th < Infinity) {
        for (const p of hub.big) {
          const x = ts.timeToCoordinate(barTime(p.t) as any), y = series.priceToCoordinate(p.p);
          if (x == null || y == null || x < -20 || x > mediaSize.width + 20) continue;
          const r = Math.min(st.bigMaxR, (4 + 5 * Math.sqrt(p.q / th)) * st.bigScale);
          const col = p.buy ? st.bigBuy : st.bigSell;
          c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2);
          c.fillStyle = alpha(col, st.bigOpacity / 100); c.fill();
          c.lineWidth = 1; c.strokeStyle = col; c.stroke();
          if (st.bigLabels && r >= 11) { c.fillStyle = "#fff"; c.fillText(fmt(p.q), x, y); }
        }
      }
      if (ice) {
        for (const k of hub.icebergs) {
          const x = ts.timeToCoordinate(barTime(k.t) as any), y = series.priceToCoordinate(k.p);
          if (x == null || y == null) continue;
          const z = st.iceSize;
          c.beginPath(); c.moveTo(x, y - z); c.lineTo(x + z, y); c.lineTo(x, y + z); c.lineTo(x - z, y); c.closePath();
          c.fillStyle = alpha(st.iceColor, 0.85); c.fill(); c.strokeStyle = "#fff"; c.lineWidth = 1; c.stroke();
          if (st.iceLabels) { c.fillStyle = st.iceColor; c.fillText(`ICE ${fmt(k.executed)}`, x, y - z - 7); }
        }
      }
      c.restore();
    });
  }
}

export default function OrderFlowTools({ chart, series, symbol, barSec, bars, dark }: {
  chart: IChartApi | null; series: any; symbol: string; barSec: number; bars: () => Bar[]; dark: boolean;
}) {
  const [tools, setToolsState] = useState<Tools>(DEFAULT);
  const [menu, setMenu] = useState(false);
  // (the menu closes on a click outside it or Escape, as TradingView's menus do)
  const menuWrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const down = (e: MouseEvent) => { if (menuWrap.current && !menuWrap.current.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("mousedown", down, true);
    window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", down, true); window.removeEventListener("keydown", esc); };
  }, [menu]);
  // Heatmap: the liquidity heatmap indicator (Binance's order book), added / removed from here too
  const heatOn = () => ((window as any).__activeIndicatorNames || []).includes(LIQUIDITY_HEATMAP);
  const [heat, setHeat] = useState(false);
  useEffect(() => {
    const f = () => setHeat(heatOn());
    f();
    window.addEventListener("tv:indicators-changed", f);
    return () => window.removeEventListener("tv:indicators-changed", f);
  }, []);
  const toggleHeat = (on: boolean) => window.dispatchEvent(new CustomEvent(on ? "tv:add-indicator" : "tv:remove-indicator", { detail: { name: LIQUIDITY_HEATMAP } }));
  const [tab, setTab] = useState<"stats" | "tape" | "pressure" | "ice" | "events">("stats");
  const [evKind, setEvKind] = useState<FlowKind | "all">("all");
  const [evMine, setEvMine] = useState(false);
  const [, setTick] = useState(0);
  const hubRef = useRef<OrderFlowHub | null>(null);
  const toolsRef = useRef(tools); toolsRef.current = tools;
  const countsRef = useRef<Map<number, number>>(new Map());
  const restyleRef = useRef<(() => void) | null>(null);
  const [editing, setEditing] = useState<keyof typeof ORDER_FLOW_TOOLS | null>(null);
  useEffect(() => { restyleRef.current?.(); }, [tools.style]);
  const available = !!symbol && isCryptoSymbol(symbol) && hasExtras() && barSec > 0;
  const pair = available ? cryptoNorm(symbol) : "";
  const setTools = (t: Tools) => { setToolsState(t); save(t); };
  useEffect(() => { setToolsState(load()); }, []);
  const needHub = available && (tools.big || tools.iceberg || tools.panel || tools.speed || tools.walls);
  // the multi-market watcher (live events, liquidations): while the panel or the liquidation markers are on
  const needWatch = available && (tools.panel || tools.liq);
  useEffect(() => { if (!needWatch) return; return acquireFlowWatch(pair); }, [needWatch, pair]);
  useEffect(() => { const s = tools.style; Object.assign(flowThresholds, { whaleUsd: s.whaleUsd, sweepUsd: s.sweepUsd, absorbUsd: s.absorbUsd, pulledUsd: s.pulledUsd }); }, [tools.style]);
  // the marks redraw as events / liquidations come in, and the walls with the book (every second)
  useEffect(() => {
    if (!available || !(tools.liq || tools.walls)) return;
    const unsub = subscribeFlowEvents(() => marksRef.current?.req?.());
    const iv = tools.walls ? setInterval(() => marksRef.current?.req?.(), 1000) : undefined;
    return () => { unsub(); if (iv) clearInterval(iv); };
  }, [available, tools.liq, tools.walls]);

  // the hub, while something needs it
  useEffect(() => {
    if (!needHub) return;
    const h = acquireOrderFlow(pair);
    hubRef.current = h;
    const on = () => { marksRef.current?.req?.(); };
    h.listeners.add(on);
    return () => { h.listeners.delete(on); releaseOrderFlow(pair); hubRef.current = null; };
  }, [needHub, pair]);
  useEffect(() => { const h = hubRef.current; if (h) { h.bigMin = tools.bigMin; h.iceRatio = tools.style.iceRatio; } marksRef.current?.req?.(); }, [tools.bigMin, tools.style, needHub, pair]);

  // big trades / icebergs on the candles
  const marksRef = useRef<FlowMarks | null>(null);
  useEffect(() => {
    if (!series || !available || !(tools.big || tools.iceberg || tools.liq || tools.walls)) return;
    const m = new FlowMarks(() => ({ hub: hubRef.current, big: toolsRef.current.big, ice: toolsRef.current.iceberg, liq: toolsRef.current.liq, walls: toolsRef.current.walls, pair, st: toolsRef.current.style, barTime: ms => Math.floor(ms / 1000 / barSec) * barSec }));
    marksRef.current = m;
    try { series.attachPrimitive(m); } catch { return; }
    return () => { try { series.detachPrimitive(m); } catch { /* gone */ } marksRef.current = null; };
  }, [series, available, tools.big, tools.iceberg, tools.liq, tools.walls, barSec, pair]);

  // the panes: Delta, CVD, Speed of tape
  useEffect(() => {
    if (!chart || !available || !(tools.delta || tools.cvd || tools.speed)) return;
    const made: any[] = [];
    const add = (def: any, opts: any) => { const s = chart.addSeries(def, { priceLineVisible: false, lastValueVisible: true, ...opts }, chart.panes().length); made.push(s); return s; };
    const dS = tools.delta ? add(HistogramSeries, { title: "Delta", priceFormat: { type: "volume" } }) : null;
    const cS = tools.cvd ? add(LineSeries, { title: "CVD", color: toolsRef.current.style.cvdColor, lineWidth: toolsRef.current.style.cvdWidth, priceFormat: { type: "volume" } }) : null;
    const sS = tools.speed ? add(HistogramSeries, { title: "Speed of tape", priceFormat: { type: "volume" } }) : null;
    let sig = "", stop = false, fetching = false;
    restyleRef.current = () => { sig = ""; try { cS?.applyOptions({ color: toolsRef.current.style.cvdColor, lineWidth: toolsRef.current.style.cvdWidth }); } catch { /* gone */ } run(); };
    // Delete pane (PaneControls): the tool in that pane turns off
    const onDel = (e: Event) => {
      const pane = (e as CustomEvent).detail?.pane;
      const off: Record<string, boolean> = {};
      ([[dS, "delta"], [cS, "cvd"], [sS, "speed"]] as const).forEach(([sr, k]) => { try { if (sr && sr.getPane() === pane) off[k] = false; } catch { /* gone */ } });
      if (Object.keys(off).length) setTools({ ...toolsRef.current, ...off });
    };
    window.addEventListener("tv:pane-delete", onDel);
    const run = () => {
      if (stop) return;
      const st = toolsRef.current.style;
      const all = bars();
      if (!all.length) return;
      const last = all[all.length - 1];
      if (sS && !fetching) {
        fetching = true;
        const from = all[Math.max(0, all.length - 3000)].time;
        void tradeCounts(pair, barSec, from, last.time).then(m => { countsRef.current = m; fetching = false; sig = ""; }).catch(() => { fetching = false; });
      }
      const s = `${all.length}|${all[0].time}|${last.time}|${last.volume}|${last.buyVolume}|${countsRef.current.size}`;
      if (s === sig) return;
      const whole = sig.split("|").slice(0, 2).join("|") !== s.split("|").slice(0, 2).join("|") || sig.split("|")[5] !== s.split("|")[5];
      sig = s;
      const rows = whole ? all : all.slice(-1);
      if (dS) {
        const d = rows.filter(b => typeof b.buyVolume === "number").map(b => { const v = 2 * (b.buyVolume as number) - (b.volume ?? 0); return { time: b.time, value: v, color: v >= 0 ? st.deltaUp : st.deltaDown }; });
        if (whole) dS.setData(d); else if (d.length) dS.update(d[0]);
      }
      if (cS) {
        // (cumulative over the loaded candles: recomputed in full, it's one pass)
        let cum = 0; const d: any[] = [];
        for (const b of all) if (typeof b.buyVolume === "number") { cum += 2 * b.buyVolume - (b.volume ?? 0); d.push({ time: b.time, value: cum }); }
        if (whole) cS.setData(d); else if (d.length) cS.update(d[d.length - 1]);
      }
      if (sS) {
        const cnt = (b: Bar) => countsRef.current.get(b.time) ?? hubRef.current?.tradesIn(b.time, b.time + barSec) ?? null;
        const vals = all.slice(-200).map(cnt).filter((v): v is number => v != null);
        const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
        const d = rows.map(b => { const v = cnt(b); return v == null ? null : { time: b.time, value: v, color: avg && v >= st.burstX * avg ? st.speedBurst : alpha(st.speedColor, 0.7) }; }).filter(Boolean) as any[];
        if (whole) sS.setData(d); else if (d.length) sS.update(d[0]);
      }
    };
    run();
    const iv = setInterval(run, 1000);
    return () => { stop = true; clearInterval(iv); window.removeEventListener("tv:pane-delete", onDel); restyleRef.current = null; made.forEach(s => { try { chart.removeSeries(s); } catch { /* gone */ } }); };
  }, [chart, available, tools.delta, tools.cvd, tools.speed, pair, barSec, bars]);

  // the panel refreshes once a second while open
  useEffect(() => {
    if (!available || !tools.panel) return;
    const iv = setInterval(() => setTick(x => x + 1), 1000);
    // the candles' trade counts for the Trades row (Binance's klines), now and every 30 s
    const counts = () => { const all = bars(); if (all.length) void tradeCounts(pair, barSec, all[Math.max(0, all.length - 300)].time, all[all.length - 1].time).then(m => { countsRef.current = m; }); };
    counts();
    const civ = setInterval(counts, 30_000);
    // (Esc closes the menu or a settings dialog first, when one is open: the panel on the next press)
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector('[data-name="order-flow-menu"],[data-name="order-flow-settings"]')) setTools({ ...toolsRef.current, panel: false }); };
    window.addEventListener("keydown", esc);
    return () => { clearInterval(iv); clearInterval(civ); window.removeEventListener("keydown", esc); };
  }, [available, tools.panel, pair, barSec]);
  useEffect(() => {
    if (!menu) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [menu]);

  // a tool's own shortcut (lib/shortcuts): on / off
  useEffect(() => {
    const onT = (e: Event) => {
      const k = (e as CustomEvent).detail?.tool as keyof typeof ORDER_FLOW_TOOLS;
      if (!available || !(k in ORDER_FLOW_TOOLS)) return;
      setTools({ ...toolsRef.current, [k]: !toolsRef.current[k] });
    };
    window.addEventListener("tv:order-flow-toggle", onT);
    return () => window.removeEventListener("tv:order-flow-toggle", onT);
  }, [available]);
  // voice
  useEffect(() => {
    registerVoiceFunctions("order-flow", [{
      name: "order_flow",
      signature: `order_flow(tool, on?) turns a crypto chart's order flow tool on or off: tool one of ${Object.keys(ORDER_FLOW_TOOLS).join(", ")} (${Object.values(ORDER_FLOW_TOOLS).join("; ")}), or "all"; on true / false`,
      run: (a: any) => {
        if (!hasExtras()) throw new VoiceQuestion("The order flow tools come with premium with live replay.");
        if (!isCryptoSymbol(symbol)) throw new VoiceQuestion("Order flow is for crypto charts. Shall I open BTCUSDT?");
        const on = a.on === undefined ? true : a.on === true || /^(true|on|yes|1)$/i.test(String(a.on));
        const t = String(a.tool || "").toLowerCase();
        const keys = t === "all" ? Object.keys(ORDER_FLOW_TOOLS) : Object.keys(ORDER_FLOW_TOOLS).filter(k => k === t || ORDER_FLOW_TOOLS[k as keyof typeof ORDER_FLOW_TOOLS].toLowerCase().includes(t));
        if (!t || !keys.length) throw new VoiceQuestion(`Which order flow tool: ${Object.values(ORDER_FLOW_TOOLS).join(", ")}?`);
        const next: any = { ...toolsRef.current };
        keys.forEach(k => { next[k] = on; });
        setTools(next);
        return `${keys.map(k => ORDER_FLOW_TOOLS[k as keyof typeof ORDER_FLOW_TOOLS]).join(", ")} ${on ? "on" : "off"}.`;
      },
    }]);
    return () => registerVoiceFunctions("order-flow", null);
  }, [symbol]);

  if (!available) return null;
  const bg = dark ? "#1e222d" : "#ffffff", fg = dark ? "#d1d4dc" : "#131722", line = dark ? "#363a45" : "#e0e3eb", sub = dark ? "#787b86" : "#6a6d78";
  const anyOn = heat || Object.keys(ORDER_FLOW_TOOLS).some(k => (tools as any)[k]);
  const hub = hubRef.current;

  const panel = () => {
    const all = bars();
    const shown = all.slice(-tools.style.panelBars);
    const day = (t: number) => Math.floor(t / 86400);
    const sess = new Map<number, { d: number; v: number }>();
    { let cd = 0, cv = 0, dd = -1;
      for (const b of all.slice(-500)) { if (day(b.time) !== dd) { dd = day(b.time); cd = 0; cv = 0; } cv += b.volume ?? 0; if (typeof b.buyVolume === "number") cd += 2 * b.buyVolume - (b.volume ?? 0); sess.set(b.time, { d: cd, v: cv }); } }
    const cnt = (b: Bar) => countsRef.current.get(b.time) ?? hub?.tradesIn(b.time, b.time + barSec) ?? null;
    const maxV = Math.max(1, ...shown.map(b => b.volume ?? 0));
    const cell = (v: number | null, tone?: "pos" | "neg" | "vol", w = 0) => (
      <td style={{ padding: "2px 6px", textAlign: "right", whiteSpace: "nowrap", borderLeft: `1px solid ${line}`,
        background: tone === "pos" ? `rgba(8,153,129,${0.15 + 0.6 * w})` : tone === "neg" ? `rgba(242,54,69,${0.15 + 0.6 * w})` : tone === "vol" ? `rgba(41,98,255,${0.1 + 0.5 * w})` : undefined }}>{v == null ? "–" : fmt(v)}</td>);
    const rows: [string, (b: Bar) => React.ReactNode][] = [
      ["Ask (bought)", b => cell(b.buyVolume ?? null, "pos", (b.buyVolume ?? 0) / maxV)],
      ["Bid (sold)", b => cell(typeof b.buyVolume === "number" ? sold(b) : null, "neg", sold(b) / maxV)],
      ["Delta", b => { const d = typeof b.buyVolume === "number" ? 2 * b.buyVolume - (b.volume ?? 0) : null; return cell(d, d == null ? undefined : d >= 0 ? "pos" : "neg", d == null ? 0 : Math.min(1, Math.abs(d) / maxV * 2)); }],
      ["Delta / Volume", b => <td style={{ padding: "2px 6px", textAlign: "right", borderLeft: `1px solid ${line}` }}>{typeof b.buyVolume === "number" && b.volume ? `${((2 * b.buyVolume - b.volume) / b.volume * 100).toFixed(1)}%` : "–"}</td>],
      ["Session delta", b => { const s = sess.get(b.time)?.d ?? null; return cell(s, s == null ? undefined : s >= 0 ? "pos" : "neg", 0.2); }],
      ["Volume", b => cell(b.volume ?? null, "vol", (b.volume ?? 0) / maxV)],
      ["Session volume", b => cell(sess.get(b.time)?.v ?? null)],
      ["Trades", b => cell(cnt(b))],
      ["Time (UTC)", b => <td style={{ padding: "2px 6px", textAlign: "right", borderLeft: `1px solid ${line}`, color: sub }}>{hhmm(b.time)}</td>],
    ];
    const dp = hub?.domPressure(), mp = hub?.marketPressure();
    const gauge = (label: string, a: number, b: number, la: string, lb: string) => {
      const share = a + b > 0 ? a / (a + b) : 0.5;
      return (<div style={{ marginBottom: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 3 }}><span>{label}</span><span style={{ color: sub }}>{(share * 100).toFixed(0)}% {la}</span></div>
        <div style={{ display: "flex", height: 14, borderRadius: 3, overflow: "hidden" }}><div style={{ width: `${share * 100}%`, background: UP }} /><div style={{ flex: 1, background: DN }} /></div>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: sub }}><span>{la} {fmt(a)}</span><span>{lb} {fmt(b)}</span></div>
      </div>);
    };
    return (
      <div data-name="order-flow-panel" style={{ position: "absolute", left: 8, bottom: 36, zIndex: 20, width: "min(760px, calc(100% - 90px))", height: "min(300px, 48%)", display: "flex", flexDirection: "column", background: bg, color: fg, border: `1px solid ${line}`, borderRadius: 6, boxShadow: "0 4px 16px rgba(0,0,0,0.25)", fontSize: 12 }}
        onMouseDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
        <div style={{ display: "flex", alignItems: "center", borderBottom: `1px solid ${line}`, padding: "0 4px" }}>
          {([["stats", "Cluster statistics"], ["tape", "Smart tape"], ["pressure", "Pressure & speed"], ["ice", "Icebergs"], ["events", "Live events"]] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setTab(k)} style={{ background: "none", border: "none", borderBottom: tab === k ? "2px solid #2962FF" : "2px solid transparent", color: tab === k ? fg : sub, padding: "6px 8px", cursor: "pointer", fontSize: 12 }}>{l}</button>
          ))}
          <span style={{ flex: 1 }} />
          <button type="button" aria-label="Close" onClick={() => setTools({ ...tools, panel: false })} style={{ background: "none", border: "none", color: sub, cursor: "pointer", fontSize: 16 }}>✕</button>
        </div>
        <div style={{ overflow: "auto", padding: 6 }}>
          {tab === "stats" && (
            <table style={{ borderCollapse: "collapse", width: "100%" }}><tbody>
              {rows.map(([l, f]) => <tr key={l} style={{ borderTop: `1px solid ${line}` }}><th style={{ textAlign: "left", fontWeight: 400, padding: "2px 6px", whiteSpace: "nowrap", color: sub }}>{l}</th>{shown.map(b => <FragmentCell key={b.time}>{f(b)}</FragmentCell>)}</tr>)}
            </tbody></table>
          )}
          {tab === "tape" && (<>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 6, color: sub }}>
              Grouped prints (one moment, one side). Big from
              <input type="number" min={0} step="any" value={tools.bigMin || ""} placeholder={hub && hub.bigThreshold() < Infinity ? `auto ${fmt(hub.bigThreshold())}` : "auto"}
                onChange={e => setTools({ ...tools, bigMin: Math.max(0, Number(e.target.value) || 0) })} style={{ width: 90, background: "transparent", color: fg, border: `1px solid ${line}`, borderRadius: 3, padding: "1px 4px" }} />
            </div>
            <table style={{ borderCollapse: "collapse", width: "100%" }}><thead><tr style={{ color: sub }}><th style={{ textAlign: "left" }}>Time</th><th style={{ textAlign: "right" }}>Price</th><th style={{ textAlign: "right" }}>Size</th><th style={{ textAlign: "right" }}>Trades</th></tr></thead><tbody>
              {(hub?.tape ?? []).slice(-60).reverse().map((p, i) => { const isBig = p.q >= (hub?.bigThreshold() ?? Infinity); return (
                <tr key={i} style={{ color: p.buy ? UP : DN, fontWeight: isBig ? 700 : 400, background: isBig ? (p.buy ? "rgba(8,153,129,0.15)" : "rgba(242,54,69,0.15)") : undefined }}>
                  <td>{new Date(p.t).toISOString().slice(11, 23)}</td><td style={{ textAlign: "right" }}>{p.p}</td><td style={{ textAlign: "right" }}>{fmt(p.q)}</td><td style={{ textAlign: "right" }}>{p.n}</td></tr>); })}
            </tbody></table>
          </>)}
          {tab === "pressure" && (<div style={{ padding: 4 }}>
            {dp ? gauge("DOM pressure (resting size within ±0.5%)", dp.bid, dp.ask, "bids", "asks") : <div style={{ color: sub, marginBottom: 10 }}>Order book loading…</div>}
            {mp && gauge("Market pressure (last 30 s, takers)", mp.buy, mp.sell, "bought", "sold")}
            <div>Speed of tape: <b>{hub ? hub.speed(10).toFixed(1) : "–"}</b> trades/s (last 10 s) · <b>{hub ? hub.speed(60).toFixed(1) : "–"}</b> trades/s (last minute)</div>
          </div>)}
          {tab === "events" && (() => {
            const KINDS: [FlowKind | "all", string][] = [["all", "All"], ["whale", "Whales"], ["burst", "Bursts"], ["absorption", "Absorption"], ["iceberg", "Icebergs"], ["pulled", "Pulled"], ["sweep", "Sweeps"], ["liquidation", "Liquidations"]];
            const list = flowEvents.filter(e => (evKind === "all" || e.kind === evKind) && (!evMine || e.sym === pair)).slice(-80).reverse();
            const icon: Record<FlowKind, string> = { whale: "🐋", burst: "⚡", sweep: "🧹", absorption: "🧱", iceberg: "🧊", pulled: "↩", liquidation: "💥" };
            return (<div data-name="order-flow-events">
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center", marginBottom: 6 }}>
                {KINDS.map(([k, l]) => <button key={k} type="button" onClick={() => setEvKind(k)} style={{ fontSize: 11, padding: "2px 8px", borderRadius: 10, cursor: "pointer", border: `1px solid ${line}`, background: evKind === k ? "#2962FF" : "transparent", color: evKind === k ? "#fff" : fg }}>{l}</button>)}
                <label style={{ marginLeft: "auto", fontSize: 11, color: sub, display: "flex", gap: 4, alignItems: "center" }}><input type="checkbox" checked={evMine} onChange={e => setEvMine(e.target.checked)} />This chart only</label>
              </div>
              {list.length === 0 ? <div style={{ color: sub, padding: 4 }}>Watching {pair} and BTC, ETH, SOL, BNB, XRP, DOGE, and their Bybit futures liquidations. Events appear here as they happen.</div>
                : list.map(e => (
                  <div key={e.id} style={{ display: "flex", gap: 8, padding: "4px 2px", borderBottom: `1px solid ${line}`, alignItems: "baseline" }}>
                    <span style={{ width: 18 }}>{icon[e.kind]}</span>
                    <b style={{ minWidth: 70 }}>{e.sym.replace(/USDT$/, "")}</b>
                    <span style={{ flex: 1, color: e.buy ? UP : DN }}>{e.text}</span>
                    <span style={{ color: sub, fontSize: 11 }}>{new Date(e.t).toLocaleTimeString()}</span>
                  </div>
                ))}
            </div>);
          })()}
          {tab === "ice" && (
            (hub?.icebergs.length ?? 0) === 0 ? <div style={{ color: sub, padding: 4 }}>No icebergs since this chart opened. One is found where takers fill more than twice what the book showed at a price while it keeps standing.</div> :
            <table style={{ borderCollapse: "collapse", width: "100%" }}><thead><tr style={{ color: sub }}><th style={{ textAlign: "left" }}>Time</th><th style={{ textAlign: "left" }}>Side</th><th style={{ textAlign: "right" }}>Price</th><th style={{ textAlign: "right" }}>Filled</th><th style={{ textAlign: "right" }}>Shown</th></tr></thead><tbody>
              {hub!.icebergs.slice().reverse().map((k, i) => <tr key={i}><td>{new Date(k.t).toISOString().slice(11, 19)}</td><td style={{ color: k.buy ? DN : UP }}>{k.buy ? "Hidden seller (ask)" : "Hidden buyer (bid)"}</td><td style={{ textAlign: "right" }}>{k.p}</td><td style={{ textAlign: "right" }}>{fmt(k.executed)}</td><td style={{ textAlign: "right" }}>{fmt(k.shown)}</td></tr>)}
            </tbody></table>
          )}
        </div>
      </div>
    );
  };

  return (<>
    <div ref={menuWrap} style={{ position: "absolute", top: 6, right: 72, zIndex: 20 }} onMouseDown={e => e.stopPropagation()}>
      <button type="button" data-name="order-flow-button" onClick={() => setMenu(m => !m)} title="Order flow tools"
        style={{ fontSize: 12, padding: "3px 8px", borderRadius: 4, cursor: "pointer", border: `1px solid ${line}`, background: anyOn ? "#2962FF" : bg, color: anyOn ? "#fff" : fg }}>Order flow</button>
      {menu && (
        <div data-name="order-flow-menu" style={{ position: "absolute", right: 0, top: 28, width: 290, background: bg, color: fg, border: `1px solid ${line}`, borderRadius: 6, boxShadow: "0 4px 16px rgba(0,0,0,0.25)", padding: 6, fontSize: 13 }}>
          {(Object.keys(ORDER_FLOW_TOOLS) as (keyof typeof ORDER_FLOW_TOOLS)[]).map(k => (
            <label key={k} style={{ display: "flex", gap: 8, alignItems: "center", padding: "5px 6px", cursor: "pointer" }}>
              <input type="checkbox" checked={tools[k]} onChange={e => setTools({ ...tools, [k]: e.target.checked })} /><span style={{ flex: 1 }}>{ORDER_FLOW_TOOLS[k]}</span>
              <button type="button" title="Settings" aria-label={`${ORDER_FLOW_TOOLS[k]} settings`} data-name={`order-flow-settings-${k}`} onClick={e => { e.preventDefault(); setMenu(false); setEditing(k); }}
                style={{ background: "none", border: "none", color: sub, cursor: "pointer", fontSize: 15, padding: "0 2px" }}>⚙</button>
            </label>
          ))}
          <label data-name="order-flow-heatmap" style={{ display: "flex", gap: 8, alignItems: "center", padding: "5px 6px", cursor: "pointer" }}>
            <input type="checkbox" checked={heat} onChange={e => toggleHeat(e.target.checked)} /><span style={{ flex: 1 }}>Heatmap (order book liquidity)</span>
          </label>
          <div style={{ color: sub, fontSize: 11, padding: "4px 6px", borderTop: `1px solid ${line}`, marginTop: 4 }}>Footprint: chart type → Volume footprint. DOM: the trading panel.</div>
        </div>
      )}
    </div>
    {tools.panel && panel()}
    {editing && <FlowSettings tool={editing} tools={tools} dark={dark} onChange={setTools} onClose={() => setEditing(null)} />}
  </>);
}

function FragmentCell({ children }: { children: React.ReactNode }) { return <>{children}</>; }

// A tool's settings: changes show at once; Ok keeps them, Cancel / Escape / ✕ put them back
function FlowSettings({ tool, tools, dark, onChange, onClose }: { tool: keyof typeof ORDER_FLOW_TOOLS; tools: Tools; dark: boolean; onChange: (t: Tools) => void; onClose: () => void }) {
  const start = useRef(tools);
  const cancel = () => { onChange(start.current); onClose(); };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); cancel(); } };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  });
  const st = tools.style;
  const set = (p: Partial<FlowStyle>) => onChange({ ...tools, style: { ...st, ...p } });
  const bg = dark ? "#1e222d" : "#ffffff", fg = dark ? "#d1d4dc" : "#131722", line = dark ? "#363a45" : "#e0e3eb";
  const row = (label: string, el: React.ReactNode) => <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 0", gap: 12 }}><span>{label}</span>{el}</div>;
  const color = (k: keyof FlowStyle) => <input type="color" value={String(st[k])} onChange={e => set({ [k]: e.target.value } as Partial<FlowStyle>)} style={{ width: 40, height: 24, border: `1px solid ${line}`, background: "none", padding: 0 }} />;
  const num = (k: keyof FlowStyle, min: number, max: number, step = 1) => <input type="number" min={min} max={max} step={step} value={Number(st[k])} onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) set({ [k]: Math.min(max, Math.max(min, v)) } as Partial<FlowStyle>); }} style={{ width: 80, background: "transparent", color: fg, border: `1px solid ${line}`, borderRadius: 4, padding: "2px 6px" }} />;
  const check = (k: keyof FlowStyle) => <input type="checkbox" checked={!!st[k]} onChange={e => set({ [k]: e.target.checked } as Partial<FlowStyle>)} />;
  const body: Record<string, React.ReactNode> = {
    delta: <>{row("Positive delta", color("deltaUp"))}{row("Negative delta", color("deltaDown"))}</>,
    cvd: <>{row("Line colour", color("cvdColor"))}{row("Line width", num("cvdWidth", 1, 4))}</>,
    speed: <>{row("Bars", color("speedColor"))}{row("Burst colour", color("speedBurst"))}{row("Burst at × average", num("burstX", 1.2, 10, 0.1))}</>,
    big: <>{row("Buy colour", color("bigBuy"))}{row("Sell colour", color("bigSell"))}{row("Fill opacity %", num("bigOpacity", 5, 100))}{row("Bubble size ×", num("bigScale", 0.3, 4, 0.1))}{row("Largest bubble (px)", num("bigMaxR", 8, 60))}{row("Show sizes", check("bigLabels"))}
      {row("Minimum size (0 = adaptive)", <input type="number" min={0} step="any" value={tools.bigMin} onChange={e => onChange({ ...tools, bigMin: Math.max(0, Number(e.target.value) || 0) })} style={{ width: 80, background: "transparent", color: fg, border: `1px solid ${line}`, borderRadius: 4, padding: "2px 6px" }} />)}</>,
    iceberg: <>{row("Colour", color("iceColor"))}{row("Diamond size (px)", num("iceSize", 3, 20))}{row("Show filled size", check("iceLabels"))}{row("Filled ≥ × shown", num("iceRatio", 1.2, 20, 0.1))}</>,
    panel: <>{row("Candles in cluster statistics", num("panelBars", 4, 40))}
      {row("Whale: one print of at least ($)", num("whaleUsd", 1000, 100_000_000, 1000))}
      {row("Sweep: at least ($)", num("sweepUsd", 1000, 100_000_000, 1000))}
      {row("Absorption: in 5 s at least ($)", num("absorbUsd", 1000, 100_000_000, 1000))}
      {row("Pulled wall: at least ($)", num("pulledUsd", 1000, 100_000_000, 1000))}</>,
    liq: <>{row("Longs liquidated", color("liqLong"))}{row("Shorts liquidated", color("liqShort"))}{row("Smallest shown ($)", num("liqMinUsd", 0, 10_000_000, 100))}{row("Show amounts", check("liqLabels"))}</>,
    walls: <>{row("Bids", color("wallBid"))}{row("Asks", color("wallAsk"))}{row("Longest bar (px)", num("wallWidth", 40, 400))}{row("Show the biggest walls' size", check("wallLabels"))}</>,
  };
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.25)" }} onMouseDown={e => { if (e.target === e.currentTarget) cancel(); }}>
      <div role="dialog" aria-label={`${ORDER_FLOW_TOOLS[tool]} settings`} data-name="order-flow-settings" style={{ width: 340, background: bg, color: fg, border: `1px solid ${line}`, borderRadius: 6, boxShadow: "0 8px 24px rgba(0,0,0,0.3)", fontSize: 13 }}>
        <div style={{ display: "flex", alignItems: "center", padding: "12px 16px", borderBottom: `1px solid ${line}`, fontSize: 16 }}>
          <span style={{ flex: 1 }}>{ORDER_FLOW_TOOLS[tool].replace(/ \(.*/, "")}</span>
          <button type="button" aria-label="Close" onClick={cancel} style={{ background: "none", border: "none", color: fg, cursor: "pointer", fontSize: 16 }}>✕</button>
        </div>
        <div style={{ padding: "8px 16px" }}>{body[tool]}</div>
        <div style={{ display: "flex", gap: 8, padding: "12px 16px", borderTop: `1px solid ${line}` }}>
          <button type="button" onClick={() => onChange({ ...tools, style: { ...DEFAULT_STYLE }, bigMin: tool === "big" ? 0 : tools.bigMin })} style={{ background: "none", border: `1px solid ${line}`, color: fg, borderRadius: 4, padding: "6px 12px", cursor: "pointer" }}>Defaults</button>
          <span style={{ flex: 1 }} />
          <button type="button" onClick={cancel} style={{ background: "none", border: `1px solid ${line}`, color: fg, borderRadius: 4, padding: "6px 14px", cursor: "pointer" }}>Cancel</button>
          <button type="button" onClick={onClose} style={{ background: fg, color: bg, border: "none", borderRadius: 4, padding: "6px 18px", cursor: "pointer" }}>Ok</button>
        </div>
      </div>
    </div>
  );
}
