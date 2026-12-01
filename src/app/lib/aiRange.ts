"use client";

// AI range, as on TradingView: the left toolbar's AI range button, then click the start and the end of
// the range (a Date range drawn on the chart); a menu by it offers "Explain this price move", "Find
// events behind this move", "Analyze technicals in this area" and "Ask about this range…". The site
// measures the candles (the move, high and low and when, volatility, up / down candles, volume), adds
// the economic calendar's events inside the range, and the AI (backend core/ai_range) answers from
// them; follow-up questions about the same range go on in the answer card (AiRangeCard). By voice:
// "AI range" arms the tool; "explain the move from Monday 9am to now" answers at once.
import { useSyncExternalStore } from "react";
import { BACKEND_URL, sessionKey } from "@/lib/backend";
import { getChartBars, getChartInfo, type ChartBar } from "./chartBars";
import { pickTool } from "./voice/registry";
import { fetchEconomicEvents } from "./economicCalendar";

export type RangeFacts = {
  bars: number; open: number; close: number; change: number; changePct: number;
  high: number; highTime: number; low: number; lowTime: number; rangePct: number;
  up: number; down: number; avgBarRange: number; biggestBar: { time: number; size: number; up: boolean };
  volume?: number; volumeVsBefore?: number;
};
export type AiRangeResult = {
  symbol: string; interval: string; from: number; to: number; facts: RangeFacts;
  question: string;
  ai?: { summary: string; points: string[]; bias: "bullish" | "bearish" | "neutral"; levels: { price: number; label: string }[] };
  error?: string;
};
// The range picked, waiting for a question (the menu by it)
export type PickedRange = { from: number; to: number; x: number; y: number };
type State = { armed: boolean; busy: boolean; picked: PickedRange | null; result: AiRangeResult | null; history: AiRangeResult[] };

export const SUGGESTIONS = ["Explain this price move", "Find events behind this move", "Analyze technicals in this area"];

let state: State = { armed: false, busy: false, picked: null, result: null, history: [] };
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; if (typeof window !== "undefined") (window as any).__aiRangeArmed = state.armed; subs.forEach(f => f()); };
const NONE: State = { armed: false, busy: false, picked: null, result: null, history: [] };
export const useAiRange = (): State => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => state, () => NONE);
export const closeAiRange = () => { set({ result: null, armed: false, picked: null, history: [] }); clearRange(); };

// The range on the chart: purple, from the first candle to the last, in its own group (removed on close)
const RANGE_GROUP = "ai-range";
function clearRange() { window.dispatchEvent(new CustomEvent("tv:remove-drawings", { detail: { groupPrefix: RANGE_GROUP } })); }
export function showRange(from: number, to: number) {
  const bars = getChartBars();
  if (!bars.length) return;
  const idx = (t: number) => { let k = 0; while (k < bars.length - 1 && bars[k + 1].time <= t) k++; return k; };
  const i0 = idx(from), i1 = idx(to);
  const hi = Math.max(...bars.slice(i0, i1 + 1).map(b => b.high)), lo = Math.min(...bars.slice(i0, i1 + 1).map(b => b.low));
  const drawing = { id: `${RANGE_GROUP}-${Date.now().toString(36)}`, type: "date_range", visible: true, locked: false, group: { id: RANGE_GROUP, name: "AI range" },
    stroke: "#2962FF", aiRange: true, backgroundVisible: true,
    points: [{ logical: i0, price: hi, time: bars[i0].time }, { logical: i1, price: lo, time: bars[i1].time }] };
  window.dispatchEvent(new CustomEvent("tv:add-drawings", { detail: { drawings: [drawing], replaceGroup: RANGE_GROUP } }));
}

let uidNow: string | null = null;
let lastUp = { x: 400, y: 200 };

// The button (or "AI range"): the next Date range drawn is the range
export function armAiRange(uid: string | null) {
  uidNow = uid;
  set({ armed: true, picked: null, result: null, history: [] });
  pickTool("date_range");
}
// A question about the picked range (a suggestion, or typed)
export function askAboutRange(question: string) {
  const p = state.picked || (state.result ? { from: state.result.from, to: state.result.to } : null);
  if (!p || !question.trim()) return;
  set({ picked: null });
  void analyseRange(uidNow, p.from, p.to, question.trim());
}
export function disarmAiRange() { set({ armed: false, picked: null }); pickTool("cursor"); clearRange(); }

if (typeof window !== "undefined") {
  window.addEventListener("tv:drawing-added", e => {
    const d = (e as CustomEvent).detail;
    if (!state.armed || d?.type !== "date_range" || !Array.isArray(d.points) || d.points.length < 2) return;
    const bars = getChartBars();
    const t = (p: any) => (typeof p.time === "number" ? p.time : bars[Math.max(0, Math.min(bars.length - 1, Math.round(p.logical)))]?.time);
    const a = t(d.points[0]), b = t(d.points[1]);
    set({ armed: false });
    if (a == null || b == null) return;
    // (the range as drawn goes; a candle-snapped one in the AI range's colour takes its place)
    window.dispatchEvent(new CustomEvent("tv:remove-drawings", { detail: { ids: [d.id] } }));
    showRange(Math.min(a, b), Math.max(a, b));
    // (the menu opens where the range was finished)
    set({ picked: { from: Math.min(a, b), to: Math.max(a, b), x: lastUp.x, y: lastUp.y }, result: null, history: [] });
    pickTool("cursor");
  });
  window.addEventListener("pointerup", e => { lastUp = { x: e.clientX, y: e.clientY }; }, true);
  window.addEventListener("keydown", e => { if (e.key === "Escape" && state.armed) disarmAiRange(); });
}

const fmtTime = (s: number) => new Date(s * 1000).toISOString().slice(0, 16).replace("T", " ");

export function rangeFacts(all: ChartBar[], from: number, to: number): RangeFacts | null {
  const bars = all.filter(b => b.time >= from && b.time <= to);
  if (bars.length < 3) return null;
  let hi = bars[0], lo = bars[0], big = bars[0], up = 0, down = 0, sumRange = 0, vol = 0, hasVol = false;
  for (const b of bars) {
    if (b.high > hi.high) hi = b;
    if (b.low < lo.low) lo = b;
    if (Math.abs(b.close - b.open) > Math.abs(big.close - big.open)) big = b;
    if (b.close > b.open) up++; else if (b.close < b.open) down++;
    sumRange += b.high - b.low;
    if (typeof b.volume === "number") { vol += b.volume; hasVol = true; }
  }
  const open = bars[0].open, close = bars[bars.length - 1].close;
  const out: RangeFacts = {
    bars: bars.length, open, close, change: close - open, changePct: open ? ((close - open) / open) * 100 : 0,
    high: hi.high, highTime: hi.time, low: lo.low, lowTime: lo.time, rangePct: lo.low ? ((hi.high - lo.low) / lo.low) * 100 : 0,
    up, down, avgBarRange: sumRange / bars.length, biggestBar: { time: big.time, size: Math.abs(big.close - big.open), up: big.close >= big.open },
  };
  if (hasVol) {
    out.volume = vol;
    // (against the same number of candles just before the range)
    const i0 = all.indexOf(bars[0]);
    const before = all.slice(Math.max(0, i0 - bars.length), i0);
    const bv = before.reduce((s, b) => s + (b.volume || 0), 0);
    if (before.length === bars.length && bv > 0) out.volumeVsBefore = vol / bv;
  }
  return out;
}

// At most 240 candles go to the AI: a longer range is merged into 240
function compress(bars: ChartBar[]): number[][] {
  const n = Math.ceil(bars.length / 240);
  const out: number[][] = [];
  for (let i = 0; i < bars.length; i += n) {
    const g = bars.slice(i, i + n);
    out.push([g[0].time, g[0].open, Math.max(...g.map(b => b.high)), Math.min(...g.map(b => b.low)), g[g.length - 1].close, g.reduce((s, b) => s + (b.volume || 0), 0)]);
  }
  return out;
}

// The calendar's medium / high impact events inside the range (for "the events behind this move")
async function eventsIn(from: number, to: number) {
  try {
    const r = await fetchEconomicEvents(from - 3600, to + 3600);
    return r.events.filter(e => (e.impact === "high" || e.impact === "medium") && e.time >= from - 3600 && e.time <= to)
      .slice(0, 30).map(e => ({ time: fmtTime(e.time), currency: e.currency, impact: e.impact, title: e.title, actual: e.actual, forecast: e.forecast, previous: e.previous }));
  } catch { return []; }
}

export async function analyseRange(uid: string | null, from: number, to: number, question = SUGGESTIONS[0]): Promise<AiRangeResult> {
  if (uid) uidNow = uid;
  uid = uid ?? uidNow;
  const info = getChartInfo();
  const all = getChartBars();
  const facts = rangeFacts(all, from, to);
  const base = { symbol: info?.symbol || "", interval: info?.interval || "", from, to, question };
  if (!facts) { const r = { ...base, facts: null as any, error: "That range has fewer than 3 candles on this chart: pick a wider one, or a smaller timeframe." }; set({ result: r }); return r; }
  set({ busy: true, result: { ...base, facts } });
  showRange(from, to);
  let result: AiRangeResult = { ...base, facts };
  const events = await eventsIn(from, to);
  if (!uid) result.error = "Sign in for the AI's reading; the figures are below.";
  else {
    try {
      const r = await fetch(`${BACKEND_URL}/api/users/ai/range/${encodeURIComponent(uid)}/?session_key=${encodeURIComponent(sessionKey())}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...base, events, earlier: state.history.slice(-3).map(h => ({ question: h.question, answer: h.ai?.summary || "" })), from_utc: fmtTime(from), to_utc: fmtTime(to), facts: { ...facts, highTime: fmtTime(facts.highTime), lowTime: fmtTime(facts.lowTime) },
          bars: compress(all.filter(b => b.time >= from && b.time <= to)) }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) result.ai = d; else result.error = d.error || `The AI couldn't answer (${r.status}); the figures are below.`;
    } catch { result.error = "The AI couldn't be reached; the figures are below."; }
  }
  set({ busy: false, result, history: [...state.history, result].slice(-10) });
  return result;
}

// Said by the voice assistant: the AI's summary, or the figures
export function rangeSpeech(r: AiRangeResult, fmt: (n: number) => string): string {
  if (!r.facts) return r.error || "I couldn't read that range.";
  if (r.ai?.summary) return r.ai.summary;
  const f = r.facts;
  return `${r.symbol} ${f.change >= 0 ? "rose" : "fell"} ${Math.abs(f.changePct).toFixed(2)}% over ${f.bars} candles, from ${fmt(f.open)} to ${fmt(f.close)}, with a high of ${fmt(f.high)} and a low of ${fmt(f.low)}.`;
}
