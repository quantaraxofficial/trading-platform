"use client";

// What goes out to Telegram / Discord besides alerts (premium):
//  - which symbols' buy / sell messages and strategy signals are sent: all, only some, or all but some
//  - strategy signals: a Pine strategy on the chart entering or exiting on the live bar, to Telegram,
//    Discord or both (only new ones as they happen: never the strategy's history)
// Kept in this browser. Used by trading/telegramTrades, trading/discordTrades and observeStrategy below
// (called by the chart each time a strategy has run).
import { useSyncExternalStore } from "react";
import { engine } from "../trading/store";
import { formatPrice, formatQty } from "../trading/instruments";
import { telegramSend } from "./telegramAlerts";
import { discordSend } from "./discordAlerts";
import { hasExtras } from "@/lib/access";
import type { PineStrategyReport } from "./pineScriptEngine";
import { collabApi } from "./collab/session";
import { dmApi, groupApi } from "./collab/dms";
import { sentToast } from "./telegramAlerts";

export type SymbolMode = "all" | "only" | "except";
// A chat on this site: a group chat, a collab's group chat, or a private chat (partner: the other person)
export type SiteTarget = { kind: "group" | "collab" | "dm"; token: string; partner?: string; name: string };
export type MessagePrefs = { mode: SymbolMode; symbols: string[]; signalsTelegram: boolean; signalsDiscord: boolean;
  siteTargets: SiteTarget[]; siteSignals: boolean; siteTrades: boolean;
  // strategies seen on the charts (newest first) and the ones whose signals are NOT sent
  strategies: string[]; mutedStrategies: string[];
  // the one chart tab that sends strategy signals (null: every tab)
  signalTab: string | null };
const KEY = "tv:msgPrefs";
const DEFAULTS: MessagePrefs = { mode: "all", symbols: [], signalsTelegram: false, signalsDiscord: false, siteTargets: [], siteSignals: true, siteTrades: false, strategies: [], mutedStrategies: [], signalTab: null };

let prefs: MessagePrefs = DEFAULTS;
let loaded = false;
const subs = new Set<() => void>();
function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try { prefs = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { /* storage off */ }
}
export function getMessagePrefs(): MessagePrefs { load(); return prefs; }
// (changed in another tab: the same here at once)
if (typeof window !== "undefined") window.addEventListener("storage", e => {
  if (e.key !== KEY) return;
  try { prefs = { ...DEFAULTS, ...JSON.parse(e.newValue || "{}") }; loaded = true; } catch { /* bad value */ }
  subs.forEach(f => f());
});
export function setMessagePrefs(patch: Partial<MessagePrefs>) {
  load();
  prefs = { ...prefs, ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* storage off */ }
  subs.forEach(f => f());
}
export function useMessagePrefs(): MessagePrefs {
  return useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, getMessagePrefs, () => DEFAULTS);
}

// ---- which tab sends: every open chart tab says it's here (and what it shows) every few seconds
export type SignalTabInfo = { id: string; label: string; seen: number };
const TAB_TTL = 12000;
let myTabId = "";
const tabs = new Map<string, SignalTabInfo>();
let tabLabel = "";
let channel: BroadcastChannel | null = null;
const tabSubs = new Set<() => void>();
let tabSnap: SignalTabInfo[] = [];
const tabsChanged = () => { tabSnap = Array.from(tabs.values()).sort((a, b) => a.id.localeCompare(b.id)); tabSubs.forEach(f => f()); };
function announce() { if (channel && myTabId) channel.postMessage({ id: myTabId, label: tabLabel || titleLabel() }); }
function startTabs() {
  if (channel || typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
  try { myTabId = sessionStorage.getItem("tv:tabId") || ""; } catch { /* storage off */ }
  if (!myTabId) { myTabId = Math.random().toString(36).slice(2, 10); try { sessionStorage.setItem("tv:tabId", myTabId); } catch { /* storage off */ } }
  channel = new BroadcastChannel("tv:signal-tabs");
  channel.onmessage = e => {
    const d = e.data as { id?: string; label?: string; bye?: boolean; hello?: boolean; signal?: string };
    if (d?.signal) { sentToast(d.signal); return; }   // (a signal another tab sent: shown here too)
    if (!d?.id) return;
    if (d.bye) tabs.delete(d.id); else tabs.set(d.id, { id: d.id, label: d.label || "", seen: Date.now() });
    if (d.hello) announce();
    tabsChanged();
  };
  tabs.set(myTabId, { id: myTabId, label: titleLabel(), seen: Date.now() });
  channel.postMessage({ id: myTabId, label: titleLabel(), hello: true });
  setInterval(() => {
    announce();
    tabs.set(myTabId, { id: myTabId, label: tabLabel || titleLabel(), seen: Date.now() });
    const now = Date.now();
    tabs.forEach((t, id) => { if (now - t.seen > TAB_TTL) tabs.delete(id); });
    tabsChanged();
  }, 4000);
  window.addEventListener("pagehide", () => channel?.postMessage({ id: myTabId, bye: true }));
  tabsChanged();
}
// (every chart tab is listed from the start, by its symbol until a strategy names its timeframe too)
const titleLabel = () => (typeof document !== "undefined" ? document.title.split(/\s/)[0] : "");
if (typeof window !== "undefined") setTimeout(startTabs, 0);

// what this tab is called in the list ("XAUUSD 15m")
export function setSignalTabLabel(label: string) { startTabs(); if (label !== tabLabel) { tabLabel = label; announce(); tabs.set(myTabId, { id: myTabId, label, seen: Date.now() }); tabsChanged(); } }
export const thisTabId = () => { startTabs(); return myTabId; };
export const signalTabsNow = () => { startTabs(); return tabSnap; };
export function useSignalTabs(): SignalTabInfo[] {
  startTabs();
  return useSyncExternalStore(f => { tabSubs.add(f); return () => tabSubs.delete(f); }, () => tabSnap, () => tabSnap);
}
// this tab sends: every tab does, or only the one picked (once it's closed, its signals stop: no
// other tab takes over)
function tabSends(): boolean {
  startTabs();
  const pick = getMessagePrefs().signalTab;
  return !pick || pick === myTabId;
}

// "BINANCE:BTCUSDT", "btcusdt", "BTC/USDT" all name BTCUSDT
const bare = (s: string) => s.trim().toUpperCase().split(":").pop()!.replace(/[^A-Z0-9.!_-]/g, "");
export const parseSymbols = (text: string) => Array.from(new Set(text.split(/[\s,;]+/).map(bare).filter(Boolean)));

export function symbolAllowed(symbol: string): boolean {
  const p = getMessagePrefs();
  if (p.mode === "all" || !p.symbols.length) return true;
  const on = p.symbols.includes(bare(symbol));
  return p.mode === "only" ? on : !on;
}

// A new signal: a notice in this tab and every other open tab of the site, and a desktop notification
// when the site may already show them (never asks for the permission here)
function signalNotice(text: string, body: string) {
  sentToast(text);
  startTabs();
  channel?.postMessage({ signal: text });
  try {
    if (typeof Notification !== "undefined" && Notification.permission === "granted") new Notification(text, { body, tag: text });
  } catch { /* not available */ }
}

// ---- strategy signals
const GAP_MS = 2100;
type Dest = "telegram" | "discord" | "site";
const queues: Record<Dest, { items: { symbol: string; title: string; text: string; side: "buy" | "sell" }[]; timer?: ReturnType<typeof setTimeout>; last: number }> = {
  telegram: { items: [], last: 0 }, discord: { items: [], last: 0 }, site: { items: [], last: 0 },
};
let currentUid: string | null = null;
export function setSignalsUser(uid: string | null) { currentUid = uid; }

// One message to each chosen chat on this site (as the trader's own message)
function sendToSite(uid: string, title: string, text: string) {
  const body = `${title}\n${text}`;
  for (const t of getMessagePrefs().siteTargets) {
    const p = t.kind === "group" ? groupApi.send(uid, t.token, body)
      : t.kind === "dm" && t.partner ? dmApi.send(uid, t.token, t.partner, body)
      : collabApi(uid, `room/${encodeURIComponent(t.token)}/message/`, { method: "POST", body: { text: body } });
    p.then(() => sentToast(`Sent to ${t.name}: ${title}`)).catch((e: Error) => sentToast(`Couldn't send to ${t.name}: ${e.message}`));
  }
}

// Buy / sell messages to the chosen chats on this site (trading/telegramTrades calls it for each fill)
export function tradeToSite(uid: string, symbol: string, title: string, text: string, side: "buy" | "sell") {
  const p = getMessagePrefs();
  if (!p.siteTrades || !p.siteTargets.length || !hasExtras() || !symbolAllowed(symbol)) return;
  currentUid = uid;
  enqueue("site", { symbol, title, text, side });
}

function enqueue(dest: Dest, m: { symbol: string; title: string; text: string; side: "buy" | "sell" }) {
  const q = queues[dest];
  q.items.push(m);
  const flush = () => {
    q.timer = undefined;
    const n = q.items.shift();
    if (!n || !currentUid) { q.items = []; return; }
    q.last = Date.now();
    if (dest === "site") sendToSite(currentUid, n.title, n.text);
    else if (dest === "telegram") telegramSend(currentUid, { symbol: n.symbol, title: n.title, text: n.text, dest: "trades" });
    else discordSend(currentUid, { symbol: n.symbol, title: n.title, text: n.text, dest: "trades", side: n.side });
    if (q.items.length) q.timer = setTimeout(flush, GAP_MS);
  };
  if (!q.timer) q.timer = setTimeout(flush, Math.max(50, GAP_MS - (Date.now() - q.last)));
}

// What each strategy (by chart symbol, timeframe and name) has already shown: its first run only
// records them, later runs send what's new
const seen = new Map<string, Set<string>>();

export function observeStrategy(o: { symbol: string; interval: string; name: string; report: PineStrategyReport | null; lastBarTime?: number; precision?: number }) {
  const r = o.report;
  setSignalTabLabel(`${o.symbol} ${o.interval}`);
  if (!r) return;
  const key = `${o.symbol}|${o.interval}|${o.name}`;
  const events: { id: string; side: "buy" | "sell"; title: string; text: string; time: number }[] = [];
  const p = (v: number) => formatPrice(v, o.precision ?? 2);
  const where = `${o.symbol} ${o.interval}`;
  const all = [...r.trades, ...(r.openTrade ? [r.openTrade] : [])];
  for (const t of all) {
    const long = t.type === "Long";
    events.push({
      id: `e:${t.entryTime}:${t.entrySignal}:${t.type}`, side: long ? "buy" : "sell", time: t.entryTime,
      title: `${o.name}: ${long ? "Buy" : "Sell"} ${o.symbol}`,
      text: `Strategy signal on ${where}\n${t.type} entry (${t.entrySignal || "entry"}) ${formatQty(t.qty)} at ${p(t.entryPrice)}`,
    });
    if (t !== r.openTrade && t.exitTime) {
      events.push({
        id: `x:${t.exitTime}:${t.exitSignal}:${t.entryTime}`, side: long ? "sell" : "buy", time: t.exitTime,
        title: `${o.name}: close ${t.type.toLowerCase()} ${o.symbol}`,
        text: `Strategy signal on ${where}\nExit (${t.exitSignal || "exit"}) at ${p(t.exitPrice)}\nP&L: ${t.netPnl >= 0 ? "+" : ""}${t.netPnl.toFixed(2)}`,
      });
    }
  }
  // (listed in Signals and filters, to pick which strategies send)
  const pr = getMessagePrefs();
  if (pr.strategies[0] !== o.name) setMessagePrefs({ strategies: [o.name, ...pr.strategies.filter(n => n !== o.name)].slice(0, 30) });
  const known = seen.get(key);
  seen.set(key, new Set(events.map(e => e.id)));
  if (!known) return;   // (first run on this chart: its history, not news)
  const prefs = getMessagePrefs();
  const toSite = prefs.siteSignals && prefs.siteTargets.length > 0;
  if (!currentUid || !hasExtras() || engine.inReplay() || !(prefs.signalsTelegram || prefs.signalsDiscord || toSite) || !symbolAllowed(o.symbol) || prefs.mutedStrategies.includes(o.name) || !tabSends()) return;
  // only what happened on the latest bars, not a re-run's reshuffled past
  const recent = (t: number) => !o.lastBarTime || t >= o.lastBarTime - 1;
  const sentTo: string[] = [];
  if (prefs.signalsTelegram) sentTo.push("Telegram");
  if (prefs.signalsDiscord) sentTo.push("Discord");
  if (toSite) sentTo.push(prefs.siteTargets.length === 1 ? prefs.siteTargets[0].name : `${prefs.siteTargets.length} chats`);
  for (const ev of events) {
    const e = { ...ev, symbol: o.symbol };
    if (known.has(ev.id) || !recent(ev.time)) continue;
    if (prefs.signalsTelegram) enqueue("telegram", e);
    if (prefs.signalsDiscord) enqueue("discord", e);
    if (toSite) enqueue("site", e);
    signalNotice(`New signal: ${ev.title} → ${sentTo.join(", ")}`, ev.text);
  }
}
