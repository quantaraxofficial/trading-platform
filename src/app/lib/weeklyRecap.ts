"use client";

// The weekly recap: the trader's closed trades of the last full week (Monday to Sunday, their own
// time), from every paper trading account (analytics/data paperTrades), worked out against the week
// before: results, win rate, profit factor, the best and worst trades and days, by symbol, side, day
// and hour, streaks, holding time, and plain-language insights. WeeklyRecapToast offers it once a week
// on whatever page they're on; /recap shows it.
import { engine } from "../trading/store";
import { paperTrades, type ATrade } from "../analytics/data";

export type RecapStats = {
  trades: number; wins: number; losses: number; winRate: number; net: number; grossWin: number; grossLoss: number;
  profitFactor: number | null; avgWin: number; avgLoss: number; best: ATrade | null; worst: ATrade | null;
  bySymbol: { symbol: string; trades: number; net: number; winRate: number }[];
  byDay: { day: string; trades: number; net: number }[];
  byHour: { hour: number; trades: number; net: number }[];
  long: { trades: number; net: number; winRate: number }; short: { trades: number; net: number; winRate: number };
  maxWinStreak: number; maxLossStreak: number; avgHoldMin: number | null;
};
export type Recap = { from: number; to: number; week: RecapStats; prev: RecapStats; insights: string[]; weekKey: string };

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// The last full week: Monday 00:00 to the next Monday, in the trader's own time
export function lastWeek(now = new Date()): { from: number; to: number; key: string } {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dow = (d.getDay() + 6) % 7;                        // Monday = 0
  const thisMonday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow);
  const from = new Date(thisMonday.getFullYear(), thisMonday.getMonth(), thisMonday.getDate() - 7);
  return { from: from.getTime(), to: thisMonday.getTime(), key: from.toISOString().slice(0, 10) };
}

export function allClosedTrades(): ATrade[] {
  const s = engine.getState();
  return s.accounts.flatMap(a => paperTrades(s, a.id)).filter(t => !t.open && t.exitTime != null);
}

export function statsOf(trades: ATrade[]): RecapStats {
  const wins = trades.filter(t => t.pnl > 0.004), losses = trades.filter(t => t.pnl < -0.004);
  const sum = (x: ATrade[]) => x.reduce((s, t) => s + t.pnl, 0);
  const grossWin = sum(wins), grossLoss = -sum(losses);
  const group = <K extends string | number>(key: (t: ATrade) => K) => {
    const m = new Map<K, ATrade[]>();
    trades.forEach(t => { const k = key(t); m.set(k, [...(m.get(k) || []), t]); });
    return m;
  };
  const side = (x: ATrade[]) => ({ trades: x.length, net: sum(x), winRate: x.length ? x.filter(t => t.pnl > 0.004).length / x.length * 100 : 0 });
  let ws = 0, ls = 0, mws = 0, mls = 0;
  [...trades].sort((a, b) => (a.exitTime || 0) - (b.exitTime || 0)).forEach(t => {
    if (t.pnl > 0.004) { ws++; ls = 0; } else if (t.pnl < -0.004) { ls++; ws = 0; }
    mws = Math.max(mws, ws); mls = Math.max(mls, ls);
  });
  const holds = trades.filter(t => t.exitTime).map(t => (t.exitTime! - t.entryTime) / 60000);
  return {
    trades: trades.length, wins: wins.length, losses: losses.length, winRate: trades.length ? wins.length / trades.length * 100 : 0,
    net: sum(trades), grossWin, grossLoss, profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? null : 0,
    avgWin: wins.length ? grossWin / wins.length : 0, avgLoss: losses.length ? grossLoss / losses.length : 0,
    best: trades.length ? trades.reduce((a, b) => (b.pnl > a.pnl ? b : a)) : null,
    worst: trades.length ? trades.reduce((a, b) => (b.pnl < a.pnl ? b : a)) : null,
    bySymbol: Array.from(group(t => t.symbol)).map(([symbol, x]) => ({ symbol, ...side(x) })).sort((a, b) => b.net - a.net),
    byDay: DAYS.map((day, i) => { const x = trades.filter(t => (new Date(t.exitTime!).getDay() + 6) % 7 === i); return { day, trades: x.length, net: sum(x) }; }),
    byHour: Array.from(group(t => new Date(t.entryTime).getHours())).map(([hour, x]) => ({ hour, trades: x.length, net: sum(x) })).sort((a, b) => a.hour - b.hour),
    long: side(trades.filter(t => t.side === "long")), short: side(trades.filter(t => t.side === "short")),
    maxWinStreak: mws, maxLossStreak: mls, avgHoldMin: holds.length ? holds.reduce((s, x) => s + x, 0) / holds.length : null,
  };
}

const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

function insightsOf(w: RecapStats, p: RecapStats): string[] {
  const out: string[] = [];
  if (!w.trades) return ["No trades closed last week."];
  out.push(`${w.net >= 0 ? "A profitable" : "A losing"} week: ${money(w.net)} over ${w.trades} trade${w.trades === 1 ? "" : "s"}, ${w.winRate.toFixed(0)}% won.`);
  if (p.trades) {
    const d = w.net - p.net;
    out.push(`${d >= 0 ? "Better" : "Worse"} than the week before by ${money(Math.abs(d))} (${money(p.net)} then, ${p.trades} trades, ${p.winRate.toFixed(0)}% won).`);
  }
  if (w.avgLoss > 0 && w.avgWin > 0) {
    const rr = w.avgWin / w.avgLoss;
    out.push(rr >= 1 ? `Your winners averaged ${rr.toFixed(1)}× your losers: keep letting them run.`
      : `Your losers averaged ${(1 / rr).toFixed(1)}× your winners: cutting losses sooner would help most.`);
  }
  const days = w.byDay.filter(d => d.trades);
  if (days.length > 1) {
    const best = days.reduce((a, b) => (b.net > a.net ? b : a)), worst = days.reduce((a, b) => (b.net < a.net ? b : a));
    if (worst.net < 0) out.push(`${worst.day} cost you the most (${money(worst.net)}); ${best.day} was your best day (${money(best.net)}).`);
  }
  if (w.bySymbol.length > 1) {
    const worst = w.bySymbol[w.bySymbol.length - 1];
    if (worst.net < 0) out.push(`${worst.symbol} was your weakest market (${money(worst.net)} over ${worst.trades} trades).`);
  }
  if (w.long.trades && w.short.trades && Math.sign(w.long.net) !== Math.sign(w.short.net))
    out.push(`${w.long.net > w.short.net ? "Longs" : "Shorts"} made money while ${w.long.net > w.short.net ? "shorts" : "longs"} lost: lean on your stronger side.`);
  if (w.maxLossStreak >= 3) out.push(`You had ${w.maxLossStreak} losses in a row at one point: a pause after two losses can protect the week.`);
  if (p.trades && w.trades > p.trades * 1.5 && w.net < p.net) out.push("You traded more than the week before but made less: fewer, better trades may pay.");
  return out;
}

export function weeklyRecap(now = new Date()): Recap {
  const { from, to, key } = lastWeek(now);
  const all = allClosedTrades();
  const inRange = (a: number, b: number) => all.filter(t => t.exitTime! >= a && t.exitTime! < b);
  const week = statsOf(inRange(from, to));
  const prev = statsOf(inRange(from - 7 * 86400000, from));
  return { from, to, week, prev, insights: insightsOf(week, prev), weekKey: key };
}

// The toast: once per week, when last week had closed trades
const SEEN = "tv:recapSeen";
export const recapSeen = (key: string) => { try { return localStorage.getItem(SEEN) === key; } catch { return true; } };
export const markRecapSeen = (key: string) => { try { localStorage.setItem(SEEN, key); } catch { /* storage off */ } };
