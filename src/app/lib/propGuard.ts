"use client";

// Prop guard: a trading account run under a prop firm's challenge rules (the firms' published rules,
// backend core/prop_firms.py, with public/prop-firms.json as the copy when the server's isn't there).
// Daily loss, maximum loss (static, trailing from the equity high, or trailing the end-of-day balance),
// the profit target, minimum trading days and the time limit are tracked on the account as it trades —
// live, or in a backtest session's replay (its market time). A breach fails the challenge as the firm
// would; Buy / Sell asks first when the account is close to a limit or has failed.
// Kept per account in "tv:propGuard" (synced).
import { useSyncExternalStore } from "react";
import { BACKEND_URL } from "@/lib/backend";

export type Basis = "day_start_balance" | "day_start_equity" | "day_start_higher";
export type MaxType = "static" | "trailing" | "eod_trailing";
export interface PropPhase { name: string; target: number | null; daily: number | null; dailyBasis: Basis; max: number; maxType: MaxType; minDays: number; maxDays: number | null }
export interface PropProgram {
  id: string; firm: string; program: string; market: string; sizes: number[]; fees: Record<string, number> | null; split: number | null;
  phases: PropPhase[]; notes: string[]; source: string; checked: string | null;
}

// ---- the firms' programs
let programs: PropProgram[] | null = null;
let loading: Promise<PropProgram[]> | null = null;
const progSubs = new Set<() => void>();
export function loadPrograms(): Promise<PropProgram[]> {
  if (programs) return Promise.resolve(programs);
  if (!loading) {
    const get = (u: string) => fetch(u).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<PropProgram[]>; });
    loading = get(`${BACKEND_URL}/api/users/prop-firms/`).then(l => (l.length ? l : Promise.reject(new Error("empty"))))
      .catch(() => get("/prop-firms.json"))
      .then(l => { programs = l; progSubs.forEach(f => f()); return l; })
      .catch(e => { loading = null; throw e; });
  }
  return loading;
}
export const usePropPrograms = (): PropProgram[] | null => {
  const v = useSyncExternalStore(f => { progSubs.add(f); return () => { progSubs.delete(f); }; }, () => programs, () => null);
  if (!v && typeof window !== "undefined") loadPrograms().catch(() => {});
  return v;
};
export const programById = (id: string) => programs?.find(p => p.id === id) || null;

// ---- per account: which challenge, and where it stands
export interface PropTrack {
  day: string; dayStartBalance: number; dayStartEquity: number;
  peakEquity: number; eodPeak: number;                // for the trailing limits
  days: string[];                                     // days with a trade
  status: "active" | "passed" | "failed"; reason?: string; endedAt?: number;
}
// custom: rules of one's own (the guard's "Custom drawdown rule"), kept on the guard instead of a firm's program
export interface PropConfig { programId: string; phase: number; size: number; startedAt: number; track: PropTrack; custom?: PropProgram }
// A guard: a challenge followed on an account. Several can run on one account at once (the same
// trades against each firm's rules): each follows the account's profit and loss from when it was
// added (`base`, the account's balance then), on its own account size.
// challenge: started from the Prop challenge simulator (its own paper account, phase after phase)
export interface PropGuard extends PropConfig { id: string; accountId: string; base: number; on: boolean; challenge?: boolean }
type Store = { guards: PropGuard[] };
const KEY = "tv:propGuards";
const read = (): Store => { try { const v = JSON.parse(localStorage.getItem(KEY) || "{}"); return Array.isArray(v?.guards) ? v : { guards: [] }; } catch { return { guards: [] }; } };
let store: Store = typeof window === "undefined" ? { guards: [] } : read();
const subs = new Set<() => void>();
const emit = () => subs.forEach(f => f());
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* storage off */ } emit(); };
if (typeof window !== "undefined") window.addEventListener("storage", e => { if (e.key === KEY) { store = read(); emit(); } });

const NONE: Store = { guards: [] };
export const usePropStore = (): Store => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => store, () => NONE);
export const guardsOf = (accountId: string) => store.guards.filter(g => g.accountId === accountId);

const dayKey = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
const setGuards = (guards: PropGuard[]) => { store = { guards }; save(); };

// The guard's own balance / equity: its size plus the account's profit since it was added
export const guardMoney = (g: PropGuard, balance: number, equity: number) => ({ balance: g.size + balance - g.base, equity: g.size + equity - g.base });

export function addGuard(accountId: string, programId: string, phase: number, size: number, now: number, base: number, extra: { custom?: PropProgram; challenge?: boolean } = {}) {
  const g: PropGuard = { id: `pg${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, accountId, base, on: true, programId, phase, size, startedAt: now,
    track: { day: dayKey(now), dayStartBalance: size, dayStartEquity: size, peakEquity: size, eodPeak: size, days: [], status: "active" }, ...extra };
  setGuards([...store.guards, g]);
  return g.id;
}
// (a backtest session made with a challenge: its account's balance is the challenge's size)
export const startChallenge = (accountId: string, programId: string, phase: number, size: number, now: number, balance: number) =>
  addGuard(accountId, programId, phase, size, now, balance);
export const removeGuard = (id: string) => setGuards(store.guards.filter(g => g.id !== id));
export const toggleGuard = (id: string) => setGuards(store.guards.map(g => (g.id === id ? { ...g, on: !g.on } : g)));
// Start it over from the account as it is now
export function restartGuard(id: string, now: number, balance: number) {
  setGuards(store.guards.map(g => (g.id !== id ? g : { ...g, base: balance, startedAt: now,
    track: { day: dayKey(now), dayStartBalance: g.size, dayStartEquity: g.size, peakEquity: g.size, eodPeak: g.size, days: [], status: "active" } })));
}

// The simulator: on to the next phase, on a fresh balance (the account reset to the size by the caller)
export function nextPhase(id: string, now: number, balance: number) {
  setGuards(store.guards.map(g => (g.id !== id ? g : { ...g, phase: g.phase + 1, base: balance, startedAt: now,
    track: { day: dayKey(now), dayStartBalance: g.size, dayStartEquity: g.size, peakEquity: g.size, eodPeak: g.size, days: [], status: "active" } })));
}
export const programOf = (cfg: PropConfig): PropProgram | null => cfg.custom || programById(cfg.programId);

// ---- the limits now
export interface PropView {
  program: PropProgram; phase: PropPhase; size: number; cfg: PropConfig;
  dailyFloor: number | null; maxFloor: number; targetBalance: number | null;
  dailyRoom: number | null; maxRoom: number; days: number; daysLeft: number | null;
}
export function viewOf(cfg: PropConfig, equity: number): PropView | null {
  const program = programOf(cfg);
  const phase = program?.phases[cfg.phase];
  if (!program || !phase) return null;
  const t = cfg.track, init = cfg.size;
  const dayBase = phase.dailyBasis === "day_start_equity" ? t.dayStartEquity : phase.dailyBasis === "day_start_higher" ? Math.max(t.dayStartBalance, t.dayStartEquity) : t.dayStartBalance;
  const dailyFloor = phase.daily != null ? dayBase - init * phase.daily / 100 : null;
  const loss = init * phase.max / 100;
  // (trailing limits stop at the starting balance, as the firms that trail do)
  const maxFloor = phase.maxType === "static" ? init - loss : Math.min(init, (phase.maxType === "trailing" ? t.peakEquity : t.eodPeak) - loss);
  const targetBalance = phase.target != null ? init * (1 + phase.target / 100) : null;
  const daysLeft = phase.maxDays != null ? Math.max(0, phase.maxDays - Math.floor((Date.now() / 1000 - cfg.startedAt) / 86400)) : null;
  return { program, phase, size: init, cfg, dailyFloor, maxFloor, targetBalance,
    dailyRoom: dailyFloor != null ? equity - dailyFloor : null, maxRoom: equity - maxFloor, days: t.days.length, daysLeft };
}

// The account moved (or a new market time): each of its guards that's on — the day rolls, the highs,
// a breach or a pass
export function trackAccount(accountId: string, now: number, accBalance: number, accEquity: number, tradeTimes: number[]) {
  let changed = false;
  const next = store.guards.map(cfg => {
    if (cfg.accountId !== accountId || !cfg.on || cfg.track.status !== "active") return cfg;
    const { balance, equity } = guardMoney(cfg, accBalance, accEquity);
    const t = { ...cfg.track };
    const d = dayKey(now);
    if (d !== t.day) {
      t.eodPeak = Math.max(t.eodPeak, balance);
      t.day = d; t.dayStartBalance = balance; t.dayStartEquity = equity;
    }
    t.peakEquity = Math.max(t.peakEquity, equity);
    const days = new Set(t.days);
    for (const x of tradeTimes) if (x >= cfg.startedAt) days.add(dayKey(x));
    t.days = Array.from(days).sort();
    const v = viewOf({ ...cfg, track: t }, equity);
    if (v) {
      if (v.dailyFloor != null && equity <= v.dailyFloor) { t.status = "failed"; t.reason = `Daily loss limit (${v.phase.daily}%) broken`; t.endedAt = now; }
      else if (equity <= v.maxFloor) { t.status = "failed"; t.reason = `Maximum loss limit (${v.phase.max}%${v.phase.maxType !== "static" ? ", trailing" : ""}) broken`; t.endedAt = now; }
      else if (v.daysLeft === 0) { t.status = "failed"; t.reason = "Time limit reached"; t.endedAt = now; }
      else if (v.targetBalance != null && balance >= v.targetBalance && t.days.length >= v.phase.minDays) { t.status = "passed"; t.reason = `Profit target (${v.phase.target}%) reached in ${t.days.length} trading day${t.days.length === 1 ? "" : "s"}`; t.endedAt = now; }
    }
    if (JSON.stringify(t) === JSON.stringify(cfg.track)) return cfg;
    changed = true;
    return { ...cfg, track: t };
  });
  if (changed) setGuards(next);
}

// Before a trade: the reasons to ask first (a guard that's on has failed, or has under a quarter of a
// limit left), or null
export function propWarning(accountId: string, accBalance: number, accEquity: number): string | null {
  const out: string[] = [];
  for (const g of guardsOf(accountId)) {
    if (!g.on) continue;
    const program = programOf(g);
    const name = program ? `${program.firm} ${program.program}` : "A prop guard";
    if (g.track.status === "failed") { out.push(`${name}: failed (${g.track.reason}).`); continue; }
    const { equity } = guardMoney(g, accBalance, accEquity);
    const v = viewOf(g, equity);
    if (!v) continue;
    const dailyAll = v.phase.daily != null ? v.size * v.phase.daily / 100 : null;
    if (dailyAll != null && v.dailyRoom != null && v.dailyRoom < dailyAll * 0.25) { out.push(`${name}: only ${money(v.dailyRoom)} left before the daily loss limit (${v.phase.daily}%).`); continue; }
    if (v.maxRoom < v.size * v.phase.max / 100 * 0.25) out.push(`${name}: only ${money(v.maxRoom)} left before the maximum loss limit (${v.phase.max}%).`);
  }
  return out.length ? out.join(" ") : null;
}

export const money = (n: number) => `$${n.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;

// ---- asking before a trade (PropWarnDialog answers)
type Ask = { text: string; resolve: (go: boolean) => void };
let ask: Ask | null = null;
const askSubs = new Set<() => void>();
export const usePropAsk = (): Ask | null => useSyncExternalStore(f => { askSubs.add(f); return () => { askSubs.delete(f); }; }, () => ask, () => null);
export function answerProp(go: boolean) { const a = ask; ask = null; askSubs.forEach(f => f()); a?.resolve(go); }
export function guardProp(accountId: string, balance: number, equity: number, go: () => void) {
  const text = propWarning(accountId, balance, equity);
  if (!text) { go(); return; }
  new Promise<boolean>(resolve => { ask = { text, resolve }; askSubs.forEach(f => f()); }).then(ok => { if (ok) go(); });
}
