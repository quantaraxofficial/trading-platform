"use client";
import { createPortal } from "react-dom";
import { deleteSessionVideo, listSessionVideos, sessionVideoUrl, type SessionVideo } from "./sessionRecorder";

// Backtesting in Analytics:
// - backtest sessions: bar replays you come back to, each with its own account. Start a new one
//   (symbol, timeframe, start date, balance, strategy, rules, tags), resume it on the chart exactly
//   where it was left, and see its analytics;
// - strategy backtests saved from the Strategy Tester.
// Either opens into the full performance analytics and its trades, one at a time with a journal.

import React, { useEffect, useMemo, useState } from "react";
import { Clock, FlaskConical, Pencil, Play, Plus, Trash2, Trophy, X } from "lucide-react";
import { usePremiumExtras } from "@/lib/access";
import { backtestTrades, deleteBacktest, getBacktest, listBacktests, renameBacktest, shareBacktest, type ATrade, type Journal, type SavedBacktest, type Source } from "./data";
import { chartUrlFor, createSession, deleteSession, endOf, freshAccount, getSession, lengthText, LENGTH_UNITS, listSessions, sessionTrades, spent, timeLeft, updateSession, type BacktestSession, type LengthUnit, type SessionLength } from "./sessions";
import { money, pnlClass, type Period } from "./stats";
import Performance from "./Performance";
import TradeAnalysis from "./TradeAnalysis";
import { Card, Empty, Kpi, Label, Pills } from "./ui";
import { useEscapeClose } from "../lib/useEscapeClose";
import { watchlists, listSymbols, sameSymbol } from "../components/watchlist/store";
import TvSelect from "@/app/components/ui/TvSelect";
import { usePropPrograms, startChallenge } from "../lib/propGuard";

// The symbols a session can be made on, by market (gold first: its bars are our own server's);
// the user's watchlist symbols are added under "Your watchlists", and "Other symbol…" types one in
const SESSION_SYMBOLS: [string, string[]][] = [
  ["Metals", ["XAU/USD"]],
  ["Forex", ["EUR/USD", "GBP/USD", "USD/JPY"]],
  ["Crypto", ["BTCUSDT", "ETHUSDT"]],
  ["Stocks", ["AAPL", "TSLA", "NFLX", "NVDA", "MSFT", "AMZN", "GOOGL"]],
  ["Funds", ["SPY"]],
];
const OTHER_SYMBOL = "__other__";


type Opened = { kind: "session"; s: BacktestSession } | { kind: "strategy"; b: SavedBacktest };
const INTERVALS: [string, string][] = [["1min", "1m"], ["5min", "5m"], ["15min", "15m"], ["30min", "30m"], ["1h", "1h"], ["4h", "4h"], ["1day", "1D"], ["1week", "1W"]];
const STATUS_STYLE: Record<string, string> = {
  active: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40", paused: "bg-amber-500/15 text-amber-300 border-amber-500/40",
  completed: "bg-purple-500/15 text-purple-200 border-purple-500/40",
};

export default function Backtests({ uid, journals, onJournal, openSessionId }: {
  uid: string; journals: Record<Source, Record<string, Journal>>; onJournal: (src: Source) => (key: string, j: Journal | null) => void; openSessionId?: number | null;
}) {
  const extras = usePremiumExtras();   // (the leaderboard: premium with the extras)
  const [runs, setRuns] = useState<SavedBacktest[] | null>(null);
  const [sessions, setSessions] = useState<BacktestSession[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [view, setView] = useState<"performance" | "trades">("performance");
  const [period, setPeriod] = useState<Period>("all");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ key: string; name: string } | null>(null);
  const [creating, setCreating] = useState(false);

  const reload = () => {
    listBacktests(uid).then(setRuns, e => setError(e.message));
    listSessions(uid).then(setSessions, e => setError(e.message));
  };
  useEffect(() => { reload(); }, [uid]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Back from the chart (or another tab): fresh progress
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === "visible") listSessions(uid).then(setSessions, () => {}); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [uid]);
  useEffect(() => { if (openSessionId) openSession(openSessionId); }, [openSessionId]);   // eslint-disable-line react-hooks/exhaustive-deps
  // An opened session follows its trading on the chart (another tab saves it every 15 s): read
  // again every 10 s while this page is visible, and on coming back to it
  const openedSessionId = opened?.kind === "session" ? opened.s.id : null;
  useEffect(() => {
    if (!openedSessionId) return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      getSession(uid, openedSessionId).then(s => setOpened(o => (o?.kind === "session" && o.s.id === s.id ? { kind: "session", s } : o)), () => {});
    };
    const t = setInterval(refresh, 10000);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", refresh); };
  }, [uid, openedSessionId]);

  const openSession = (id: number) => getSession(uid, id).then(s => { setOpened({ kind: "session", s }); setView("performance"); setSelectedKey(null); }, e => setError(e.message));
  const openRun = (id: number) => getBacktest(uid, id).then(b => { setOpened({ kind: "strategy", b }); setView("performance"); setSelectedKey(null); }, e => setError(e.message));

  const totals = useMemo(() => {
    const ss = sessions || [], rs = runs || [];
    return {
      sessions: ss.length, time: ss.reduce((a, s) => a + s.time_spent, 0),
      trades: ss.reduce((a, s) => a + s.trade_count, 0) + rs.reduce((a, b) => a + b.trade_count, 0),
      net: ss.reduce((a, s) => a + s.net_pnl, 0) + rs.reduce((a, b) => a + b.net_profit, 0),
    };
  }, [sessions, runs]);

  const remove = async (key: string, fn: () => Promise<unknown>) => {
    if (confirmDelete !== key) { setConfirmDelete(key); return; }
    await fn().catch(e => setError(e.message));
    setConfirmDelete(null);
    reload();
  };
  const rename = async () => {
    if (!renaming) return;
    const [kind, id] = renaming.key.split(":");
    const name = renaming.name.trim();
    setRenaming(null);
    if (!name) return;
    await (kind === "s" ? updateSession(uid, +id, { name }) : renameBacktest(uid, +id, name)).catch(e => setError(e.message));
    reload();
  };
  const nameField = (key: string, name: string) => renaming?.key === key ? (
    <input autoFocus value={renaming.name} onClick={e => e.stopPropagation()} onChange={e => setRenaming({ key, name: e.target.value })}
      onKeyDown={e => { e.stopPropagation(); if (e.key === "Enter") rename(); if (e.key === "Escape") setRenaming(null); }} onBlur={rename}
      className="w-full bg-gray-900/60 border border-purple-600/60 rounded px-2 py-1 text-sm text-white focus:outline-none" />
  ) : <div className="text-white font-semibold truncate">{name}</div>;
  const cardActions = (key: string, name: string, del: () => Promise<unknown>) => (
    <div className="flex gap-1 opacity-60 group-hover:opacity-100" onClick={e => e.stopPropagation()}>
      <button aria-label="Rename" onClick={() => setRenaming({ key, name })} className="w-7 h-7 rounded-lg hover:bg-purple-800/40 text-purple-300 flex items-center justify-center"><Pencil size={14} /></button>
      <button aria-label={confirmDelete === key ? "Click again to delete" : "Delete"} onClick={() => remove(key, del)}
        className={`h-7 rounded-lg flex items-center justify-center gap-1 px-1.5 ${confirmDelete === key ? "bg-rose-500/20 text-rose-300 text-xs" : "hover:bg-purple-800/40 text-purple-300 w-7"}`}>
        <Trash2 size={14} />{confirmDelete === key && "Delete?"}
      </button>
    </div>
  );

  if (opened) {
    const isSession = opened.kind === "session";
    const trades: ATrade[] = isSession ? sessionTrades(opened.s) : backtestTrades(opened.b);
    const src: Source = isSession ? "session" : "backtest";
    const name = isSession ? opened.s.name : opened.b.name;
    const capital = isSession ? opened.s.initial_balance : opened.b.initial_capital;
    return (
      <div className="space-y-5" data-testid="backtest-open">
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={() => { setOpened(null); setSelectedKey(null); reload(); }} className="text-sm text-purple-300 hover:text-white">← All backtests</button>
          <h2 className="text-xl font-bold text-white">{name}</h2>
          {isSession ? (
            <>
              <span className={`text-[11px] px-2 py-0.5 rounded-full border capitalize ${STATUS_STYLE[opened.s.status]}`}>{opened.s.status}</span>
              <span className="text-xs text-purple-300/70">{opened.s.symbol} · {opened.s.interval_label || opened.s.interval} · at {new Date(opened.s.current_time * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · {spent(opened.s.time_spent)} spent</span>
              <a href={chartUrlFor(opened.s)} target="_blank" rel="noreferrer" data-testid="session-resume"
                className="flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold hover:from-purple-700 hover:to-indigo-700"><Play size={14} />Resume on chart</a>
            </>
          ) : <span className="text-xs text-purple-300/70">{opened.b.symbol} · {opened.b.timeframe} · {opened.b.language} · capital {money(opened.b.initial_capital)}</span>}
          <div className="ml-auto"><Pills value={view} onChange={setView} testId="backtest-view" options={[{ id: "performance", label: "Performance" }, { id: "trades", label: "Trades" }]} /></div>
        </div>
        {isSession && (opened.s.strategy || opened.s.rules.length > 0 || opened.s.description) && (
          <Card title={opened.s.strategy || "Strategy"} subtitle={opened.s.description || undefined}>
            {opened.s.rules.length > 0 && <ol className="list-decimal list-inside text-sm text-purple-100 space-y-1">{opened.s.rules.map((r, i) => <li key={i}>{r}</li>)}</ol>}
            {opened.s.tags.length > 0 && <div className="flex gap-1.5 mt-3 flex-wrap">{opened.s.tags.map(t => <span key={t} className="text-xs px-2 py-0.5 rounded-full bg-purple-700/30 border border-purple-600/40 text-purple-100">{t}</span>)}</div>}
          </Card>
        )}
        {isSession && <OpenNow s={opened.s} />}
        {view === "performance"
          ? <Performance trades={trades} initialBalance={capital} period={period} onPeriod={setPeriod} journals={journals[src]} exportName={name}
              exportSubtitle={isSession ? `Backtest session · ${opened.s.symbol} ${opened.s.interval_label || opened.s.interval}` : `Strategy backtest · ${opened.b.symbol} ${opened.b.timeframe}`}
              onOpenTrade={t => { setSelectedKey(t.key); setView("trades"); }}
              note={!isSession && opened.b.period_from && opened.b.period_to ? `Backtested ${new Date(opened.b.period_from).toLocaleDateString()} – ${new Date(opened.b.period_to).toLocaleDateString()}`
                : isSession ? `Started ${new Date(opened.s.start_time * 1000).toLocaleDateString()} · balance ${money(opened.s.balance)}` : undefined} />
          : <TradeAnalysis uid={uid} source={src} trades={trades} journals={journals[src]} onJournal={onJournal(src)} selectedKey={selectedKey} onSelect={setSelectedKey} exportName={name} />}
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="backtests">
      <Card pad={false}>
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 divide-purple-800/30">
          <Kpi label="Sessions" value={totals.sessions} icon={<FlaskConical size={16} />} sub="Bar replays you come back to" />
          <Kpi label="Time backtesting" value={spent(totals.time)} icon={<Clock size={16} />} sub="Across your sessions" testId="kpi-time" />
          <Kpi label="Closed trades" value={totals.trades} sub="Sessions and saved backtests" />
          <Kpi label="Net P&L" value={money(totals.net, "USD", true)} valueClass={pnlClass(totals.net)} sub="Sessions and saved backtests" />
        </div>
      </Card>
      {error && <div role="alert" className="p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm">{error}</div>}

      <section>
        <div className="flex items-center gap-3 mb-3">
          <h2 className="text-lg font-semibold">Backtest sessions</h2>
          <span className="text-xs text-purple-300/70">Replay a market from a date, trade it, and come back to it exactly where you left</span>
          <button onClick={() => setCreating(true)} data-testid="new-session"
            className="ml-auto flex items-center gap-1.5 text-sm px-3 py-2 rounded-lg bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-semibold hover:from-purple-700 hover:to-indigo-700 shadow-lg shadow-purple-700/25">
            <Plus size={15} />New session</button>
        </div>
        {sessions === null ? <Card><Empty>Loading…</Empty></Card> : sessions.length === 0 ? (
          <Card><Empty icon={<FlaskConical size={22} />}><div className="text-white font-semibold">No sessions yet</div>
            Start one here, or during a bar replay choose <b className="text-purple-200">Save as backtest session</b> in the replay menu.</Empty></Card>
        ) : (
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
            {sessions.map(s => (
              <div key={s.id} data-testid="session-card" data-session={s.id} onClick={() => openSession(s.id)}
                className="group bg-black/50 backdrop-blur-xl border border-purple-800/40 rounded-2xl p-5 hover:border-purple-500/60 transition-all cursor-pointer">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-600 to-indigo-600 flex items-center justify-center text-white text-[11px] font-bold">{s.symbol.replace(/[^A-Z]/gi, "").slice(0, 3).toUpperCase()}</div>
                  <div className="flex-1 min-w-0">
                    {nameField(`s:${s.id}`, s.name)}
                    <div className="text-xs text-purple-300/70 mt-0.5">{s.symbol} · {s.interval_label || s.interval}{s.strategy ? ` · ${s.strategy}` : ""}</div>
                  </div>
                  {cardActions(`s:${s.id}`, s.name, () => deleteSession(uid, s.id))}
                </div>
                <div className="flex items-center gap-2 mt-3 text-xs">
                  <span className={`px-2 py-0.5 rounded-full border capitalize ${STATUS_STYLE[s.status]}`}>{s.status}</span>
                  <span className="text-purple-300/80" data-testid="session-at">At {new Date(s.current_time * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
                </div>
                {(() => {
                  const left = timeLeft(s);
                  if (!left) return null;
                  return (
                    <div className="mt-2" data-testid="session-left">
                      <div className={`text-xs ${left.done ? "text-emerald-400" : "text-purple-200"}`}>{left.text}{s.length && !left.done ? ` of ${lengthText(s.length)}` : ""}</div>
                      <div className="mt-1 h-1 rounded-full bg-purple-900/60 overflow-hidden"><div className={`h-full ${left.done ? "bg-emerald-500" : "bg-purple-500"}`} style={{ width: `${Math.round(left.progress * 100)}%` }} /></div>
                    </div>
                  );
                })()}
                <div className="grid grid-cols-4 gap-2 mt-4">
                  <div><Label>Balance</Label><div className="mt-0.5 text-sm font-semibold text-white tabular-nums">{money(s.balance)}</div></div>
                  <div><Label>P&L</Label><div className={`mt-0.5 text-sm font-semibold tabular-nums ${pnlClass(s.net_pnl)}`}>{money(s.net_pnl, "USD", true)}</div></div>
                  <div><Label>Trades</Label><div className="mt-0.5 text-sm font-semibold text-white">{s.trade_count}{s.open_count ? <span className="text-purple-300/60 text-xs"> +{s.open_count} open</span> : null}</div></div>
                  <div><Label>Time</Label><div className="mt-0.5 text-sm font-semibold text-white">{spent(s.time_spent)}</div></div>
                </div>
                {/* (on the leaderboard's Manual backtests tab: its name, symbol and results; at least 10 closed trades) */}
                {extras && (
                <button data-testid="session-share" disabled={s.trade_count < 10 && !s.on_leaderboard}
                  title={s.trade_count < 10 ? "The leaderboard needs at least 10 closed trades" : undefined}
                  onClick={e => { e.stopPropagation(); updateSession(uid, s.id, { on_leaderboard: !s.on_leaderboard }).then(reload, x => setError(x.message)); }}
                  className={`mt-3 w-full flex items-center justify-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border disabled:opacity-40 ${s.on_leaderboard
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-300" : "border-purple-700/50 text-purple-300 hover:bg-purple-800/30"}`}>
                  <Trophy size={13} />{s.on_leaderboard ? "On the leaderboard · remove" : "Show on the leaderboard"}
                </button>
                )}
                {/* (always: the sessions list doesn't carry the account, where the record choice is) */}
                <SessionVideos uid={uid} sid={s.id} />
                <a href={chartUrlFor(s)} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} data-testid="session-card-resume"
                  className="mt-4 flex items-center justify-center gap-1.5 text-sm py-2 rounded-lg border border-purple-600/50 text-purple-100 hover:bg-purple-700/30">
                  <Play size={14} />{s.status === "completed" ? "Open on chart" : "Resume on chart"}</a>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="flex items-center gap-3 mb-3">
          <h2 className="text-lg font-semibold">Strategy backtests</h2>
          <span className="text-xs text-purple-300/70">Saved from the Strategy Tester (Pine, Python, MQL5)</span>
        </div>
        {runs === null ? <Card><Empty>Loading…</Empty></Card> : runs.length === 0 ? (
          <Card><Empty icon={<FlaskConical size={22} />}><div className="text-white font-semibold">No strategy backtests saved yet</div>
            Run a strategy on the chart, then press <b className="text-purple-200">Save to Analytics</b> in its Strategy Tester report.</Empty></Card>
        ) : (
          <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
            {runs.map(b => (
              <div key={b.id} data-testid="backtest-card" onClick={() => openRun(b.id)}
                className="group bg-black/50 backdrop-blur-xl border border-purple-800/40 rounded-2xl p-5 hover:border-purple-500/60 transition-all cursor-pointer">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-600 to-indigo-600 flex items-center justify-center text-white"><FlaskConical size={18} /></div>
                  <div className="flex-1 min-w-0">
                    {nameField(`b:${b.id}`, b.name)}
                    <div className="text-xs text-purple-300/70 mt-0.5">{b.symbol} · {b.timeframe || "—"} · {new Date(b.created_at).toLocaleDateString()}</div>
                  </div>
                  {cardActions(`b:${b.id}`, b.name, () => deleteBacktest(uid, b.id))}
                </div>
                <div className="grid grid-cols-3 gap-2 mt-4">
                  <div><Label>Net P&L</Label><div className={`mt-0.5 font-semibold tabular-nums ${pnlClass(b.net_profit)}`}>{money(b.net_profit, "USD", true)}</div></div>
                  <div><Label>Trades</Label><div className="mt-0.5 font-semibold text-white">{b.trade_count}</div></div>
                  <div><Label>Return</Label><div className={`mt-0.5 font-semibold tabular-nums ${pnlClass(b.net_profit)}`}>{b.initial_capital ? `${((b.net_profit / b.initial_capital) * 100).toFixed(2)}%` : "—"}</div></div>
                </div>
                {/* (on the leaderboard's Algo backtests tab: its name, symbol and results; its strategy published,
                    privately or publicly; at least 10 trades) */}
                {extras && (
                <button data-testid="backtest-share" disabled={(b.trade_count < 10 || !b.published) && !b.on_leaderboard}
                  title={!b.published ? "Publish the strategy (privately or publicly) to put its backtests on the leaderboard"
                    : b.trade_count < 10 ? "The leaderboard needs at least 10 trades" : undefined}
                  onClick={e => { e.stopPropagation(); shareBacktest(uid, b.id, !b.on_leaderboard).then(reload, x => setError(x.message)); }}
                  className={`mt-3 w-full flex items-center justify-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border disabled:opacity-40 ${b.on_leaderboard
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-300" : "border-purple-700/50 text-purple-300 hover:bg-purple-800/30"}`}>
                  <Trophy size={13} />{b.on_leaderboard ? "On the leaderboard · remove" : b.published ? "Show on the leaderboard" : "Publish the strategy to show it on the leaderboard"}
                </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {creating && <NewSessionDialog uid={uid} onClose={() => setCreating(false)} onCreated={s => { setCreating(false); reload(); window.open(chartUrlFor(s), "_blank"); }} />}
    </div>
  );
}

// "New session": what to replay, from when, with what balance — and what you're testing
// A session's open positions and working orders (its book as last saved): the closed trades are
// in Performance / Trades, these are what's still running
function OpenNow({ s }: { s: BacktestSession }) {
  const positions = s.book?.positions || [];
  const orders = (s.book?.orders || []).filter(o => o.status === "working");
  if (!positions.length && !orders.length) return null;
  const px = (v?: number) => (typeof v === "number" ? v.toLocaleString(undefined, { maximumFractionDigits: 5 }) : "—");
  const when = (ms?: number) => (ms ? new Date(ms).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "");
  return (
    <Card title="Open now" subtitle="Positions and orders still running in this session (as last saved from the chart)">
      <div className="grid md:grid-cols-2 gap-4" data-testid="session-open-now">
        <div>
          <Label>Positions ({positions.length})</Label>
          {positions.length ? positions.map((p, i) => (
            <div key={i} className="flex items-center gap-2 text-sm mt-2">
              <span className={`text-xs font-semibold px-1.5 py-0.5 rounded ${p.side === "buy" ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`}>{p.side === "buy" ? "Long" : "Short"}</span>
              <span className="text-white">{p.qty} {p.symbol}</span>
              <span className="text-purple-300/80">at {px(p.avgPrice)}</span>
              <span className="ml-auto text-xs text-purple-300/60">{when(p.openedAt)}</span>
            </div>
          )) : <div className="text-sm text-purple-300/60 mt-2">None</div>}
        </div>
        <div>
          <Label>Working orders ({orders.length})</Label>
          {orders.length ? orders.map(o => (
            <div key={o.id} className="flex items-center gap-2 text-sm mt-2">
              <span className={`text-xs font-semibold px-1.5 py-0.5 rounded ${o.side === "buy" ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`}>{o.side === "buy" ? "Buy" : "Sell"} {o.type}</span>
              <span className="text-white">{o.qty} {o.symbol}</span>
              <span className="text-purple-300/80">at {px(o.type === "stop" ? o.stopPrice : o.limitPrice ?? o.stopPrice)}</span>
              <span className="ml-auto text-xs text-purple-300/60">{o.role !== "entry" ? o.role : when(o.placedAt)}</span>
            </div>
          )) : <div className="text-sm text-purple-300/60 mt-2">None</div>}
        </div>
      </div>
    </Card>
  );
}

function NewSessionDialog({ uid, onClose, onCreated }: { uid: string; onClose: () => void; onCreated: (s: BacktestSession) => void }) {
  useEscapeClose(onClose);
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("XAU/USD");
  // (typing a symbol that isn't in the list)
  const [otherSymbol, setOtherSymbol] = useState(false);
  const watchlistSymbols = useMemo(() => {
    const listed = SESSION_SYMBOLS.flatMap(([, list]) => list);
    const out: string[] = [];
    try {
      for (const l of watchlists.get().lists) for (const sym of listSymbols(l)) {
        if (!listed.some(x => sameSymbol(x, sym)) && !out.some(x => sameSymbol(x, sym))) out.push(sym.toUpperCase());
      }
    } catch { /* no watchlists here */ }
    return out;
  }, []);
  const [interval, setInterval] = useState("15min");
  const [date, setDate] = useState(() => new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10));
  const [time, setTime] = useState("00:00");
  const [balance, setBalance] = useState("10000");
  // A prop firm's challenge to simulate (optional, lib/propGuard): its account size becomes the balance
  const extras = usePremiumExtras();   // (the prop firm challenge: premium with the extras)
  const propPrograms = usePropPrograms();
  const [propId, setPropId] = useState("");
  const [propPhase, setPropPhase] = useState(0);
  const prop = propPrograms?.find(p => p.id === propId) || null;
  const [positionOrders, setPositionOrders] = useState(false);
  // How much to backtest (optional): e.g. 3 months from the start
  const [lengthValue, setLengthValue] = useState("");
  const [lengthUnit, setLengthUnit] = useState<LengthUnit>("months");
  // or an end date (and time)
  const [riskPct, setRiskPct] = useState("");
  const [recordVideo, setRecordVideo] = useState(false);
  const [endMode, setEndMode] = useState<"length" | "date">("length");
  const [endDate, setEndDate] = useState("");
  const [endTime, setEndTime] = useState("");
  const [strategy, setStrategy] = useState("");
  const [description, setDescription] = useState("");
  const [rules, setRules] = useState<string[]>([]);
  const [ruleDraft, setRuleDraft] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = INTERVALS.find(([id]) => id === interval)?.[1] || interval;
  const daily = /day|week/.test(interval);
  const field = "w-full bg-gray-900/50 border border-purple-700/50 rounded-lg px-3 py-2 text-sm text-white placeholder-purple-500/70 focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20";
  const create = async () => {
    setError(null);
    const sym = symbol.trim().toUpperCase();
    const start = Math.floor(new Date(daily ? `${date}T00:00:00Z` : `${date}T${time || "00:00"}`).getTime() / 1000);
    const bal = parseFloat(balance);
    if (!sym) { setError("Pick a symbol"); return; }
    if (!(start > 0) || start * 1000 > Date.now()) { setError("Pick a start date in the past"); return; }
    if (!(bal > 0)) { setError("The starting balance must be above 0"); return; }
    let length: SessionLength | null = null;
    if (endMode === "date" && endDate) {
      const end = Math.floor(new Date(daily ? `${endDate}T23:59:59Z` : `${endDate}T${endTime || "23:59"}`).getTime() / 1000);
      if (!(end > start)) { setError("The end date must be after the start"); return; }
      if (end * 1000 > Date.now()) { setError("Pick an end date in the past (or leave it empty)"); return; }
      length = { value: end, unit: "until" };
    } else if (endMode === "length" && lengthValue.trim()) {
      const n = Number(lengthValue);
      if (!Number.isInteger(n) || n < 1) { setError("How much to backtest: a whole number of hours, days, weeks, months or years (or leave it empty)"); return; }
      length = { value: n, unit: lengthUnit };
      if (endOf(start, length) * 1000 > Date.now()) { setError(`${lengthText(length)} from the start date runs past today: start earlier or test less`); return; }
    }
    const risk = riskPct.trim() ? Number(riskPct) : null;
    if (risk !== null && !(risk > 0 && risk <= 100)) { setError("Risk per trade: a % above 0 and up to 100 (or leave it empty)"); return; }
    setBusy(true);
    try {
      const account: any = freshAccount(`Backtest · ${name.trim() || sym}`, bal);
      if (risk) account.riskPct = risk;
      if (recordVideo) account.recordVideo = true;
      if (prop) startChallenge(account.id, prop.id, propPhase, bal, start, bal);
      const s = await createSession(uid, {
        name: name.trim() || `${sym} ${label} backtest`, symbol: sym, interval, interval_label: label, start_time: start, initial_balance: bal,
        strategy: strategy.trim(), description: description.trim(), rules, tags, account: prop ? { ...account, prop: { programId: prop.id, phase: propPhase, size: bal } } as typeof account : account, book: {} as any,
        length, positions_as_orders: positionOrders,
      });
      onCreated(s);
    } catch (e: any) { setError(e?.message || "Couldn't create the session"); }
    finally { setBusy(false); }
  };
  const chips = (items: string[], set: (v: string[]) => void) => items.map(x => (
    <span key={x} className="flex items-center gap-1 text-xs px-2 py-1 rounded-full bg-purple-700/30 border border-purple-600/40 text-purple-100">
      {x}<button aria-label={`Remove ${x}`} onClick={() => set(items.filter(i => i !== x))}><X size={11} /></button></span>
  ));
  // (on the page itself: inside a blurred card a "fixed" box is placed against the card, off screen;
  // the heading and the buttons stay in view, the fields scroll between them)
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="New backtest session" data-testid="new-session-dialog"
        className="w-full max-w-xl max-h-[calc(100dvh-2rem)] flex flex-col bg-black/80 backdrop-blur-xl border border-purple-800/60 rounded-2xl p-6 shadow-2xl shadow-purple-900/40" onKeyDown={e => e.stopPropagation()}>
        <div className="flex items-center gap-3 mb-5 shrink-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 flex items-center justify-center"><FlaskConical size={18} /></div>
          <div className="flex-1"><h2 className="text-xl font-bold">New backtest session</h2><p className="text-purple-300 text-sm">Replay a market from a date and trade it with its own balance</p></div>
          <button aria-label="Close" onClick={onClose} className="text-purple-300 hover:text-white"><X size={20} /></button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto -mx-2 px-2">
        <div className="grid grid-cols-2 gap-3">
          <label className="col-span-2"><span className="block text-purple-300 text-sm font-medium mb-1.5">Name</span>
            <input className={field} value={name} onChange={e => setName(e.target.value)} placeholder={`${symbol || "XAU/USD"} ${label} backtest`} data-testid="ns-name" /></label>
          <label><span className="block text-purple-300 text-sm font-medium mb-1.5">Symbol</span>
            {otherSymbol ? (
              <div className="flex gap-2">
                <input className={field} value={symbol} onChange={e => setSymbol(e.target.value)} placeholder="e.g. AMD or EUR/GBP" autoFocus data-testid="ns-symbol" />
                <button type="button" onClick={() => { setOtherSymbol(false); setSymbol("XAU/USD"); }} title="Back to the list"
                  className="px-2 rounded-lg border border-purple-700/50 text-purple-200 hover:bg-purple-800/30 text-sm">List</button>
              </div>
            ) : (
              <TvSelect className={field} value={symbol} data-testid="ns-symbol"
                onChange={e => { if (e.target.value === OTHER_SYMBOL) { setOtherSymbol(true); setSymbol(""); } else setSymbol(e.target.value); }}>
                {SESSION_SYMBOLS.map(([group, list]) => (
                  <optgroup key={group} label={group} className="bg-gray-900">
                    {list.map(sym => <option key={sym} value={sym} className="bg-gray-900">{sym}</option>)}
                  </optgroup>
                ))}
                {watchlistSymbols.length > 0 && (
                  <optgroup label="Your watchlists" className="bg-gray-900">
                    {watchlistSymbols.map(sym => <option key={sym} value={sym} className="bg-gray-900">{sym}</option>)}
                  </optgroup>
                )}
                <option value={OTHER_SYMBOL} className="bg-gray-900">Other symbol…</option>
              </TvSelect>
            )}</label>
          <label><span className="block text-purple-300 text-sm font-medium mb-1.5">Timeframe (optional, 15m if not changed)</span>
            <TvSelect className={field} value={interval} onChange={e => setInterval(e.target.value)} data-testid="ns-interval">
              {INTERVALS.map(([id, l]) => <option key={id} value={id} className="bg-gray-900">{l}</option>)}
            </TvSelect></label>
          <label><span className="block text-purple-300 text-sm font-medium mb-1.5">Start date</span>
            <input type="date" className={field} value={date} onChange={e => setDate(e.target.value)} data-testid="ns-date" style={{ colorScheme: "dark" }} /></label>
          <label><span className="block text-purple-300 text-sm font-medium mb-1.5">Start time {daily ? "(daily bars)" : ""}</span>
            <input type="time" className={field} value={time} disabled={daily} onChange={e => setTime(e.target.value)} style={{ colorScheme: "dark" }} /></label>
          <div className="col-span-2"><span className="flex items-center gap-2 text-purple-300 text-sm font-medium mb-1.5">
              {(["length", "date"] as const).map(m => (
                <button key={m} type="button" onClick={() => setEndMode(m)} data-testid={`ns-end-${m}`}
                  className={`px-2.5 h-7 rounded-lg ${endMode === m ? "bg-purple-600 text-white" : "border border-purple-700/50 text-purple-300"}`}>{m === "length" ? "How much to backtest" : "End date"}</button>
              ))}
              <span className="text-purple-400/70 text-xs">(optional)</span></span>
            {endMode === "date" ? (<>
              <div className="flex gap-2">
                <input type="date" className={field} style={{ flex: 1, colorScheme: "dark" }} value={endDate} min={date} onChange={e => setEndDate(e.target.value)} aria-label="End date" data-testid="ns-end-date" />
                <input type="time" className={field} style={{ flex: 1, colorScheme: "dark" }} value={endTime} disabled={daily} onChange={e => setEndTime(e.target.value)} aria-label="End time" />
              </div>
              <span className="block text-purple-400/70 text-xs mt-1">{endDate ? "The session ends at this date; the side panel shows what's left." : "Leave empty to backtest as long as you like."}</span>
            </>) : (<>
            <div className="flex gap-2">
              <input className={field} style={{ flex: 1 }} value={lengthValue} onChange={e => setLengthValue(e.target.value.replace(/[^0-9]/g, ""))} inputMode="numeric"
                placeholder="e.g. 3" aria-label="How much to backtest" data-testid="ns-length" />
              <TvSelect className={field} style={{ flex: 1 }} value={lengthUnit} onChange={e => setLengthUnit(e.target.value as LengthUnit)} aria-label="Unit" data-testid="ns-length-unit">
                {LENGTH_UNITS.map(u => <option key={u} value={u} className="bg-gray-900">{u[0].toUpperCase() + u.slice(1)}</option>)}
              </TvSelect>
            </div>
            <span className="block text-purple-400/70 text-xs mt-1">{lengthValue ? `The session covers ${lengthText({ value: Number(lengthValue) || 1, unit: lengthUnit })} of market time from the start; the side panel shows what's left.` : "Leave empty to backtest as long as you like."}</span>
            </>)}
          </div>
          {extras && <div className="col-span-2 rounded-lg border border-purple-700/40 bg-purple-950/30 p-3" data-testid="ns-prop">
            <span className="block text-purple-300 text-sm font-medium mb-1.5">Prop firm challenge (optional)</span>
            <div className="grid grid-cols-2 gap-2">
              <TvSelect className={field} value={propId} aria-label="Prop firm challenge" data-testid="ns-prop-program"
                onChange={e => { const id = e.target.value; setPropId(id); setPropPhase(0); const p = propPrograms?.find(x => x.id === id); if (p) setBalance(String(p.sizes[Math.min(2, p.sizes.length - 1)])); }}>
                <option value="" className="bg-gray-900">None: my own rules</option>
                {Array.from(new Set((propPrograms || []).map(p => p.firm))).map(f => (
                  <optgroup key={f} label={f} className="bg-gray-900">
                    {(propPrograms || []).filter(p => p.firm === f).map(p => <option key={p.id} value={p.id} className="bg-gray-900">{p.program}</option>)}
                  </optgroup>
                ))}
              </TvSelect>
              {prop && (
                <TvSelect className={field} value={String(propPhase)} aria-label="Phase" onChange={e => setPropPhase(Number(e.target.value))}>
                  {prop.phases.map((x, i) => <option key={x.name} value={i} className="bg-gray-900">{x.name}</option>)}
                </TvSelect>
              )}
            </div>
            {prop && (() => {
              const x = prop.phases[propPhase];
              return <p className="text-xs text-purple-300/80 mt-2">
                Target {x.target ?? "none"}{x.target != null ? "%" : ""} · daily loss {x.daily ?? "none"}{x.daily != null ? "%" : ""} · max loss {x.max}%{x.maxType !== "static" ? " trailing" : ""}{x.minDays ? ` · at least ${x.minDays} trading days` : ""}.
                A breach fails the session&apos;s challenge, as the firm would. (Rules from <a href={prop.source} target="_blank" rel="noreferrer" className="underline">the firm&apos;s site</a>{prop.checked ? `, read ${prop.checked}` : ""}.)
              </p>;
            })()}
          </div>}
          <label className="col-span-2"><span className="block text-purple-300 text-sm font-medium mb-1.5">{prop ? "Account size (USD)" : "Starting balance (USD)"}</span>
            {prop ? (
              <TvSelect className={field} value={balance} onChange={e => setBalance(e.target.value)} data-testid="ns-balance">
                {prop.sizes.map(x => <option key={x} value={String(x)} className="bg-gray-900">{"$" + x.toLocaleString()}{prop.fees?.[String(x)] != null ? ` · fee ${"$" + prop.fees[String(x)]}` : ""}</option>)}
              </TvSelect>
            ) : (
              <input className={field} value={balance} onChange={e => setBalance(e.target.value)} inputMode="decimal" data-testid="ns-balance" />
            )}</label>
          <label className="col-span-2"><span className="block text-purple-300 text-sm font-medium mb-1.5">Risk per trade, % of the balance (optional)</span>
            <input className={field} value={riskPct} onChange={e => setRiskPct(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" placeholder="e.g. 1" data-testid="ns-risk" />
            <span className="block text-purple-400/70 text-xs mt-1">New Long / Short Positions and order tickets in this session risk this much of the balance.</span></label>
          <label className="col-span-2 flex items-start gap-3 cursor-pointer rounded-lg border border-purple-700/40 bg-purple-950/30 p-3" data-testid="ns-record-video">
            <input type="checkbox" checked={recordVideo} onChange={e => setRecordVideo(e.target.checked)} className="mt-0.5 w-4 h-4 accent-purple-600" />
            <span><span className="block text-sm text-white font-medium">Record a video of this session (optional)</span>
              <span className="block text-xs text-purple-300/80">The chart is recorded while you backtest; download the videos from the session's card.</span></span>
          </label>
          <label className="col-span-2 flex items-start gap-3 cursor-pointer rounded-lg border border-purple-700/40 bg-purple-950/30 p-3" data-testid="ns-position-orders">
            <input type="checkbox" checked={positionOrders} onChange={e => setPositionOrders(e.target.checked)} className="mt-0.5 w-4 h-4 accent-purple-600" />
            <span><span className="block text-purple-100 text-sm font-medium">Long / Short Position drawings place orders</span>
              <span className="block text-purple-400/80 text-xs mt-0.5">Drawing a Long or Short Position buys or sells in the session's account at its entry, with its take profit and stop loss; moving the drawing moves the order. Change it any time from the session's bar.</span></span>
          </label>
          <label className="col-span-2"><span className="block text-purple-300 text-sm font-medium mb-1.5">Strategy (optional)</span>
            <input className={field} value={strategy} onChange={e => setStrategy(e.target.value)} placeholder="e.g. London breakout" /></label>
          <label className="col-span-2"><span className="block text-purple-300 text-sm font-medium mb-1.5">What are you testing? (optional)</span>
            <textarea className={field} rows={2} value={description} onChange={e => setDescription(e.target.value)} placeholder="The idea, the conditions, what would prove it wrong…" /></label>
          <div className="col-span-2"><span className="block text-purple-300 text-sm font-medium mb-1.5">Rules (optional)</span>
            <div className="flex flex-wrap gap-1.5 items-center">{chips(rules, setRules)}
              <input className="flex-1 min-w-[160px] bg-transparent border-b border-purple-700/50 px-1 py-1 text-sm text-white placeholder-purple-500/70 focus:outline-none" value={ruleDraft}
                onChange={e => setRuleDraft(e.target.value)} placeholder="Type rule + Enter"
                onKeyDown={e => { if (e.key === "Enter" && ruleDraft.trim()) { e.preventDefault(); setRules(r => [...r, ruleDraft.trim()]); setRuleDraft(""); } }} /></div></div>
          <div className="col-span-2"><span className="block text-purple-300 text-sm font-medium mb-1.5">Tags (optional)</span>
            <div className="flex flex-wrap gap-1.5 items-center">{chips(tags, setTags)}
              <input className="flex-1 min-w-[160px] bg-transparent border-b border-purple-700/50 px-1 py-1 text-sm text-white placeholder-purple-500/70 focus:outline-none" value={tagDraft}
                onChange={e => setTagDraft(e.target.value)} placeholder="Type tag + Enter"
                onKeyDown={e => { if (e.key === "Enter" && tagDraft.trim()) { e.preventDefault(); setTags(t => Array.from(new Set([...t, tagDraft.trim()]))); setTagDraft(""); } }} /></div></div>
        </div>
        {error && <div role="alert" className="mt-4 p-3 rounded-lg bg-red-500/10 border border-red-500/20 text-red-400 text-sm">{error}</div>}
        </div>
        <div className="flex justify-end gap-3 mt-6 shrink-0">
          <button onClick={onClose} className="px-4 py-2 rounded-lg border border-purple-700/50 text-purple-200 hover:bg-purple-800/30">Cancel</button>
          <button onClick={create} disabled={busy} data-testid="ns-create"
            className="px-5 py-2 rounded-lg bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white font-semibold disabled:opacity-60 flex items-center gap-2">
            <Play size={15} />{busy ? "Creating…" : "Create & open on chart"}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// A session's videos (recorded while it ran, analytics/sessionRecorder): download or delete
function SessionVideos({ uid, sid }: { uid: string; sid: number }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<SessionVideo[] | null>(null);
  useEffect(() => { if (open && !list) listSessionVideos(uid, sid).then(setList); }, [open, list, uid, sid]);
  const len = (n: number) => (n >= 3600 ? `${Math.floor(n / 3600)} h ${Math.floor((n % 3600) / 60)} min` : n >= 60 ? `${Math.floor(n / 60)} min` : `${n} s`);
  return (
    <div className="mt-3" onClick={e => e.stopPropagation()} data-testid="session-videos">
      <button type="button" onClick={() => setOpen(o => !o)} className="w-full text-xs px-3 py-1.5 rounded-lg border border-purple-700/50 text-purple-300 hover:bg-purple-800/30">
        {open ? "Hide videos" : "Videos of this session"}</button>
      {open && (
        <div className="mt-2 space-y-1.5">
          {list === null ? <div className="text-xs text-purple-300/70">Loading…</div>
            : list.length === 0 ? <div className="text-xs text-purple-300/70">No video yet: one is recorded each time you run the session.</div>
            : list.map(v => (
              <div key={v.id} className="flex items-center gap-2 text-xs text-purple-200">
                <span className="flex-1">{new Date(v.created_at * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} · {len(v.seconds)} · {(v.size / 1048576).toFixed(1)} MB</span>
                <a href={sessionVideoUrl(uid, sid, v.id)} download className="px-2 py-0.5 rounded border border-purple-600/50 hover:bg-purple-700/30">Download</a>
                <button type="button" onClick={() => deleteSessionVideo(uid, sid, v.id).then(() => setList(l => (l || []).filter(x => x.id !== v.id)))} className="px-2 py-0.5 rounded text-rose-300 hover:bg-rose-500/10">Delete</button>
              </div>
            ))}
        </div>
      )}
    </div>
  );
}
