"use client";

// Trading in the past (/m's replay): gold from 10 Nov, played from the stored real ticks. The clock
// runs at the chosen speed; the ticks it passes become the quote, move the chart and are handed to
// the chart one batch at a time. The server keeps the replay's account (core/mobile.py): every
// request names the replay and its moment, so an order fills at the tick of that moment, and the
// account is read again every second (the server walks the ticks in between, so a stop or a
// pending order fills at the tick that reached it).

import { useSyncExternalStore } from "react";
import { BACKEND_URL, backendFetch } from "@/lib/backend";
import { fetchVantageCandles, vantageBarTime, type Bar } from "../lib/vantageFeed";
import { api, feedSymbol, refreshCurrent, setReplayContext, setReplayQuotes, type Account, type Quote } from "./data";

export const REPLAY_SYMBOLS = ["XAUUSD"];
export const REPLAY_FROM = Date.UTC(2026, 10, 10) / 1000;
export const TICKS_FROM = Date.UTC(2026, 10, 10, 13, 15) / 1000;     // (the first stored gold tick: 18:45 IST)
export const SPEEDS = [1, 2, 5, 10, 30, 60, 300];

export type ReplayState = { id: number; symbol: string; start: number; now: number; playing: boolean; speed: number; done: boolean };
export type Tick = [number, number, number];          // [ms, bid, ask]
export type ReplaySession = { id: number; symbol: string; start: number; cursor: number; ended: boolean; balance: number };

let st: ReplayState | null = null;
const listeners = new Set<() => void>();
const emit = () => { st = st ? { ...st } : null; listeners.forEach(l => l()); };
export function useReplay(): ReplayState | null {
  return useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l); }, () => st, () => null);
}
export const replayNow = () => st?.now ?? null;

// ---------------------------------------------------------------- the ticks

let buf: Tick[] = [];            // fetched, not yet played
let bufTo = 0;                   // s: fetched up to
let fetching = false;
let session = 0;                 // (answers for an earlier replay are dropped)
let recent: Tick[] = [];         // played in the last few minutes (a chart that reloads rebuilds its bar)
const tickListeners = new Set<(t: Tick[]) => void>();
export function onReplayTicks(fn: (t: Tick[]) => void) { tickListeners.add(fn); return () => { tickListeners.delete(fn); }; }
export const recentTicks = (sinceMs: number) => recent.filter(t => t[0] >= sinceMs);

async function fetchMore() {
  if (fetching || !st) return;
  const from = bufTo, to = Math.min(from + Math.min(4 * 3600, Math.max(300, st.speed * 120)), Date.now() / 1000);
  if (to <= from + 0.5) return;
  fetching = true;
  const mine = session;
  try {
    const r = await fetch(`${BACKEND_URL}/api/users/live/ticks/?symbol=${st.symbol}&start=${from.toFixed(3)}&end=${to.toFixed(3)}&ask=1`, { cache: "no-store" });
    if (!r.ok || mine !== session) return;
    const d = await r.json();
    if (mine !== session) return;
    const ticks: Tick[] = (d.ticks || []).map((t: number[]) => [t[0], t[1], t[2] ?? t[1]]);
    buf.push(...ticks);
    bufTo = Math.max(bufTo, Number(d.to) || to);
    // (the market's quiet: nothing stored until `next`, so the clock can jump there)
    if (!ticks.length && d.next && d.next > bufTo) bufTo = d.next - 0.001;
  } catch { /* tried again on the next step */ } finally {
    fetching = false;
  }
}

// ---------------------------------------------------------------- the quote

let q: Quote | null = null;
let dayLabel: number | null = null;

function play(ticks: Tick[]) {
  if (!st || !ticks.length) return;
  for (const [t, bid, ask] of ticks) {
    const day = vantageBarTime("1day", t);
    if (q && day !== null && dayLabel !== null && day !== dayLabel) q = { ...q, prevClose: q.bid, open: bid, low: bid, high: bid };
    dayLabel = day;
    q = q
      ? { ...q, bid, ask, time: t, dir: bid > q.bid ? 1 : bid < q.bid ? -1 : q.dir, low: Math.min(q.low ?? bid, bid), high: Math.max(q.high ?? bid, bid) }
      : { bid, ask, time: t, dir: 0, open: bid, low: bid, high: bid };
  }
  recent.push(...ticks);
  const keep = ticks[ticks.length - 1][0] - 5 * 60_000;
  if (recent[0][0] < keep) recent = recent.filter(t => t[0] >= keep);
  tickListeners.forEach(fn => fn(ticks));
  setReplayQuotes({ [st.symbol]: q! });
}

// ---------------------------------------------------------------- the clock

let timer: ReturnType<typeof setInterval> | undefined;
let syncTimer: ReturnType<typeof setInterval> | undefined;
let lastStep = 0;

function step() {
  if (!st) return;
  const real = performance.now(), dt = Math.min(1, (real - lastStep) / 1000);
  lastStep = real;
  let changed = false;
  if (st.playing) {
    const limit = Date.now() / 1000 - 1;
    let n = st.now + dt * st.speed;
    // (no ticks fetched past bufTo yet: wait for them; nothing stored until bufTo: skip the quiet)
    if (!buf.length && bufTo - st.now > 60 && !fetching) n = Math.max(n, bufTo);
    n = Math.min(n, bufTo, limit);
    if (n >= limit) { st.playing = false; st.done = true; }
    if (n !== st.now) { st.now = n; changed = true; }
  }
  if (bufTo < st.now + Math.max(60, st.speed * 20)) fetchMore();
  let i = 0;
  while (i < buf.length && buf[i][0] <= st.now * 1000) i++;
  if (i) play(buf.splice(0, i));
  if (changed || i) emit();
}

function run() {
  clearInterval(timer); clearInterval(syncTimer);
  lastStep = performance.now();
  timer = setInterval(step, 100);
  // (the server's account: stops and pending orders it filled)
  let lastSynced = -1;
  syncTimer = setInterval(() => {
    if (!st || st.now === lastSynced || document.visibilityState !== "visible") return;
    lastSynced = st.now;
    refreshCurrent();
  }, 1000);
}

// The current bar of `interval` at `t` from smaller bars (whole minutes before t: the ticks of t's
// minute come from the replay), so no bar shows prices from after the replay's moment
async function partialBar(symbol: string, interval: string, t: number): Promise<Bar | null> {
  const cur = vantageBarTime(interval, t * 1000);
  if (cur === null || interval === "1min") return null;
  const m0 = Math.floor(t / 60) * 60, h0 = Math.floor(t / 3600) * 3600;
  const long = interval === "1day" || interval === "1week" || interval === "1month";
  const span = { "1day": 86400, "1week": 7 * 86400, "1month": 31 * 86400 }[interval as "1day"] ?? 4 * 3600;
  const parts: Bar[] = [];
  const pull = async (iv: string, from: number, to: number) => {
    if (to <= from) return;
    const bars = await fetchVantageCandles(feedSymbol(symbol), iv, utc(to - 1), utc(from));
    (bars || []).forEach(b => { if (b.time >= from && b.time < to && vantageBarTime(interval, b.time * 1000) === cur) parts.push(b); });
  };
  if (long) { await pull("1h", t - span, h0); await pull("1min", h0, m0); }
  else await pull("1min", t - span, m0);
  if (!parts.length) return null;
  parts.sort((a, b) => a.time - b.time);
  return { time: cur, open: parts[0].open, high: Math.max(...parts.map(b => b.high)), low: Math.min(...parts.map(b => b.low)), close: parts[parts.length - 1].close };
}
const utc = (s: number) => new Date(s * 1000).toISOString().slice(0, 19).replace("T", " ");

// The chart's bars at the replay's moment t: the closed ones, and the current one so far
export async function barsAt(symbol: string, interval: string, t: number): Promise<Bar[] | null> {
  const cur = vantageBarTime(interval, t * 1000);
  if (cur === null) return null;
  const [closed, part] = await Promise.all([fetchVantageCandles(feedSymbol(symbol), interval, utc(cur - 1)), partialBar(symbol, interval, t)]);
  if (!closed) return null;
  const out = closed.filter(b => b.time < cur);
  if (part) out.push(part);
  return out;
}

// ---------------------------------------------------------------- starting, stopping

async function begin(r: ReplaySession, state: Account) {
  session++;
  const t = r.cursor;
  st = { id: r.id, symbol: r.symbol, start: r.start, now: t, playing: false, speed: 1, done: false };
  buf = []; recent = []; fetching = false;
  bufTo = Math.floor(t / 60) * 60;                 // (the ticks of t's minute so far play at once)
  q = null; dayLabel = vantageBarTime("1day", t * 1000);
  const rep = (state as any).replay;
  if (rep?.bid) q = { bid: rep.bid, ask: rep.ask, time: t * 1000, dir: 0 };
  setReplayContext({ id: r.id, at: () => st?.now ?? t }, state);
  setReplayQuotes(q ? { [r.symbol]: q } : {});
  emit();
  run();
  // the day so far (open, low, high) and the day before's close, for the quotes
  const mine = session;
  const [day, daily] = await Promise.all([partialBar(r.symbol, "1day", t), fetchVantageCandles(feedSymbol(r.symbol), "1day", utc((vantageBarTime("1day", t * 1000) ?? t) - 1))]);
  if (mine !== session) return;
  const prevClose = daily?.length ? daily[daily.length - 1].close : undefined;
  const base = q ?? (day ? { bid: day.close, ask: day.close, time: t * 1000, dir: 0 as const } : null);
  if (!base) return;
  q = { ...base, open: day?.open ?? base.bid, low: Math.min(day?.low ?? base.bid, base.low ?? Infinity), high: Math.max(day?.high ?? base.bid, base.high ?? -Infinity), prevClose };
  setReplayQuotes({ [r.symbol]: q });
}

export async function listReplays(uid: string): Promise<ReplaySession[]> {
  const r = await backendFetch(api(`replay/${encodeURIComponent(uid)}/`)).catch(() => null);
  if (!r?.ok) return [];
  return ((await r.json()).replays || []).filter((x: ReplaySession) => !x.ended);
}

// Starts a replay at t (unix s); an error's text, or null
export async function startReplay(uid: string, symbol: string, t: number): Promise<string | null> {
  const r = await backendFetch(api(`replay/${encodeURIComponent(uid)}/start/`), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ symbol, time: t }),
  }).catch(() => null);
  if (!r) return "No connection.";
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return d.error || "The replay couldn't start.";
  await begin({ ...d.replay, ended: false }, d.state);
  return null;
}

// Carries on a replay where it was left
export async function resumeReplay(uid: string, r: ReplaySession): Promise<string | null> {
  const res = await backendFetch(api(`state/${encodeURIComponent(uid)}/?replay=${r.id}&at=${r.cursor}`)).catch(() => null);
  if (!res?.ok) return "The replay couldn't be opened.";
  const state = await res.json();
  await begin(r, state);
  return null;
}

export function setPlaying(on: boolean) { if (st && !st.done) { st.playing = on; lastStep = performance.now(); emit(); } }
export function setSpeed(s: number) { if (st) { st.speed = s; emit(); } }

// Leaves the replay (ended: it's closed for good; else it can be carried on later)
export async function exitReplay(uid: string, end: boolean) {
  const r = st;
  session++;
  clearInterval(timer); clearInterval(syncTimer);
  st = null; buf = []; recent = []; q = null;
  setReplayQuotes(null);
  setReplayContext(null);
  emit();
  if (r && end) await backendFetch(api(`replay/${encodeURIComponent(uid)}/${r.id}/end/`), { method: "POST" }).catch(() => null);
  refreshCurrent();
}
