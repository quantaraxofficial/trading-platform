// Trading games (backend core/games.py): the API, the game's shape, the player's numbers from the
// replay account, and which game this tab is playing (components/games/GamePlayer plays it,
// components/games/GamesPanel shows it). Premium with the extras.

import { createElement, useSyncExternalStore } from "react";
import { BACKEND_URL, sessionKey } from "@/lib/backend";
import { positionViews, type EngineState } from "@/app/trading/engine";

export type GameStatus = "lobby" | "running" | "finished";
export type GameRole = "owner" | "admin" | "controller" | "editor" | "player" | "spectator";
export type ControllerPerms = { can_start: boolean; can_invite: boolean; can_remove: boolean; can_settings: boolean; can_teams: boolean };
export type GameStats = {
  net?: number; equity?: number; trades?: number; wins?: number; losses?: number; gross_win?: number; gross_loss?: number;
  max_dd?: number; best?: number; worst?: number; sl_hits?: number; tp_hits?: number; bar_time?: number; open_pnl?: number; open_positions?: number;
};
export type LiveRow = { symbol?: string; side?: string; qty?: number; entry?: number; exit?: number; pnl?: number; sl?: number; tp?: number; entry_time?: number; exit_time?: number; how?: string };
export type GameMember = { uid: string; name: string; email: string; role: GameRole; plays: boolean; team: string; perms: ControllerPerms; started: boolean; done: boolean; disqualified: string };
export type GameRow = { uid: string; name: string; team: string; stats: GameStats; score: number; tie: number; ranked: boolean; reason: string; done: boolean; playing: boolean; rank?: number;
  updated_at: string | null; live: { positions?: LiveRow[]; trades?: LiveRow[] } };
export type TeamRow = { team: string; score: number | null; players: number; counted: number; net: number; rank?: number };
export type LobbyPerson = { uid: string; name: string; avatar: string; team: string; here: boolean };
// The waiting zone's players, as much as the organiser shows: names and photos, a count, or nothing
export type GameLobby = { count: number; here_count: number; people?: LobbyPerson[] };
export type Criterion = { id: string; weight: number };
export type PreviewParts = Record<"description" | "prize" | "organiser" | "chart" | "dates" | "time_limit" | "balance" | "scoring" | "limits" | "mode" | "players" | "player_names", boolean>;
export const PREVIEW_PARTS: [keyof PreviewParts, string][] = [
  ["description", "Rules text"], ["prize", "Prize"], ["organiser", "Organiser"], ["chart", "Symbol and timeframe"],
  ["dates", "Start / last bar dates"], ["time_limit", "Time limit"], ["balance", "Starting balance"], ["scoring", "How winners are decided"],
  ["limits", "Trading rules (trades, size, stop-loss)"], ["mode", "Individual / teams"], ["players", "Number of players"], ["player_names", "Players' names"],
];
export const DEFAULT_PREVIEW: PreviewParts = { description: true, prize: true, organiser: true, chart: true, dates: false, time_limit: true, balance: true, scoring: true, limits: true, mode: true, players: true, player_names: false };
// Before joining: only the parts the organiser shows
export type GamePreview = Partial<Game> & { preview: true; token: string; name: string; status: GameStatus; can_join: boolean; join_error: string | null; shown: PreviewParts; players?: number; player_names?: string[] };
// The game chart's look for every player, and the features switched off while playing (set by the organiser)
// theme: "" (each player's own), "light" / "dark", or a site theme's id (lib/siteThemes);
// canvas: parts of the chart set one by one (lib/gameLook LOOK_PARTS)
export type GameLook = { theme: string; up?: string; down?: string; background?: string; grid?: boolean; clean?: boolean; hide_dates?: boolean; canvas?: Record<string, string | number | boolean> };
export type Restrictable = "indicators" | "drawings" | "pine" | "timeframe" | "settings" | "alerts";
export const RESTRICTABLE: [Restrictable, string][] = [
  ["indicators", "Indicators"], ["drawings", "Drawing tools"], ["pine", "Pine Editor"], ["timeframe", "Changing the timeframe"],
  ["settings", "Chart settings"], ["alerts", "Alerts"],
];
// Which indicators / drawing tools may be used: "all" (the listed ones at most n times each) or "only"
// the listed ones (n: at most n times, 0: any number of times)
export type UseRules = { mode: "all" | "only" | "except"; limits: Record<string, number> };
export type GameRestrict = Record<Restrictable, boolean> & { indicator_rules?: UseRules; tool_rules?: UseRules; away_limit?: number; strict?: boolean; replay_live?: boolean; camera?: boolean; camera_ai?: boolean; camera_share?: boolean; camera_record?: boolean; algo_tries?: number; algo_scripts?: number; position_orders?: boolean; risk_options?: number[]; rr?: { min?: number; max?: number }; multi_chart?: boolean; sim?: boolean; role_perms?: Partial<Record<"controller" | "editor" | "spectator", Record<string, boolean>>> };
export const NO_RULES: UseRules = { mode: "all", limits: {} };
// (pointers and the eraser aren't drawings: always there)
export const CURSOR_TOOLS = new Set(["cross", "dot", "arrow_cursor", "demonstration", "magic", "eraser"]);
export type Game = {
  token: string; name: string; description: string; prize: string; preview_parts: PreviewParts;
  look: GameLook; restrict: GameRestrict;
  criteria: Criterion[]; combine: "priority" | "points"; score_kind: string; symbol: string; interval: string; interval_label: string;
  start_time: number; end_time: number | null; duration_minutes: number | null; starting_balance: number;
  mode: "individual" | "team"; team_scoring: "average" | "sum" | "best"; scoring: string; scoring_label: string; tiebreak: string;
  min_trades: number; max_trades: number | null; max_qty: number | null; require_sl: boolean; hide_ranks: boolean; ranks_hidden: boolean;
  late_join: boolean; link_access: "restricted" | "join"; status: GameStatus; owner_name: string; owner_uid: string;
  started_at: string | null; ends_at: string | null; server_now: string;
  members: GameMember[]; member_count: number;
  me: null | { prediction?: { direction: string; target: number | null; at: string } | null; role: GameRole; plays: boolean; team: string; started: boolean; done: boolean; disqualified: string; stats: GameStats;
    perms: { start: boolean; invite: boolean; remove: boolean; settings: boolean; teams: boolean; manage: boolean } };
  leaderboard: GameRow[]; teams: TeamRow[]; teams_list: string[]; team_room?: string | null; players_see_live?: boolean; kind?: "trade" | "predict" | "algo" | "live"; horizon_minutes?: number | null; race?: { metric?: string; target?: number; winners?: number }; charts?: GameChart[]; allowed_intervals?: string[];
  lobby?: GameLobby | null;
};
export type GameListItem = { token: string; name: string; symbol: string; interval_label: string; status: GameStatus; mode: string; role: GameRole; owner_name: string; members: number; scoring_label: string; created_at: string };

// How winners are decided (the same list as the backend's SCORINGS; true: higher wins)
export const SCORINGS: { id: string; label: string; higher: boolean }[] = [
  { id: "net_pnl", label: "Most money made", higher: true },
  { id: "return_pct", label: "Highest return %", higher: true },
  { id: "win_rate", label: "Highest win rate", higher: true },
  { id: "profit_factor", label: "Best profit factor", higher: true },
  { id: "risk_adjusted", label: "Best profit per drawdown", higher: true },
  { id: "fewest_sl", label: "Fewest stop-losses hit", higher: false },
  { id: "most_tp", label: "Most take-profits hit", higher: true },
  { id: "fewest_losses", label: "Fewest losing trades", higher: false },
  { id: "max_drawdown", label: "Smallest drawdown", higher: false },
  { id: "best_trade", label: "Biggest single win", higher: true },
  { id: "most_trades", label: "Most trades", higher: true },
  // (prediction games)
  { id: "right_direction", label: "Right direction", higher: true },
  { id: "closest_price", label: "Closest to the price", higher: false },
];
export const PREDICT_SCORINGS = new Set(["right_direction", "closest_price"]);
// The timeframes an organiser can allow (the game's own and smaller: a bigger one would show prices
// from later in the bar, which the checks refuse)
export const INTERVAL_CHOICES: [string, string, number][] = [
  ["30s", "30s", 30], ["1min", "1m", 60], ["3min", "3m", 180], ["5min", "5m", 300], ["15min", "15m", 900], ["30min", "30m", 1800],
  ["45min", "45m", 2700], ["1h", "1h", 3600], ["2h", "2h", 7200], ["4h", "4h", 14400], ["1day", "1D", 86400],
];
export const intervalSecs = (iv: string): number => {
  const c = INTERVAL_CHOICES.find(x => x[0] === iv);
  if (c) return c[2];
  const m = iv.match(/^(\d+)(s|min|h|day)$/);
  return m ? Number(m[1]) * ({ s: 1, min: 60, h: 3600, day: 86400 } as Record<string, number>)[m[2]] : 0;
};
export const scoringLabel = (id: string) => SCORINGS.find(s => s.id === id)?.label ?? id;

export async function gamesApi<T = any>(uid: string, path: string, init?: { method?: string; body?: any }): Promise<T> {
  const url = `${BACKEND_URL}/api/users/games/${encodeURIComponent(uid)}/${path}${path.includes("?") ? "&" : "?"}session_key=${encodeURIComponent(sessionKey())}`;
  const res = await fetch(url, {
    method: init?.method || "GET",
    headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data?.message || data?.error || `Request failed (${res.status})`), { status: res.status, data });
  return data as T;
}

export function gameLink(token: string): string {
  if (typeof window === "undefined") return "";
  const u = new URL("/chart", window.location.origin);
  u.searchParams.set("game", token);
  return u.toString();
}

// How a score reads (money, %, count…)
export function formatScore(scoring: string, v: number | null | undefined): string {
  if (v == null || !isFinite(v)) return "–";
  const money = (x: number) => `${x < 0 ? "−" : ""}$${Math.abs(x).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  switch (scoring) {
    case "net_pnl": case "best_trade": case "max_drawdown": return money(v);
    case "return_pct": case "win_rate": return `${v.toFixed(2)}%`;
    case "profit_factor": case "risk_adjusted": return v.toFixed(2);
    case "points": return `${v.toFixed(1)} pts`;
    default: return String(Math.round(v));
  }
}

// The player's numbers from the replay account: closed trades since the game began (net, wins,
// losses, drawdown on closed-trade equity, stop-losses and take-profits hit), plus open P&L
export function gameStats(s: EngineState, startBalance: number, barTime: number | null): GameStats {
  const acc = s.accounts.find(a => a.id === s.activeAccountId);
  const book = acc ? s.books[acc.id] : null;
  if (!acc || !book) return { net: 0, equity: startBalance, trades: 0 };
  const closed = book.trades.filter(t => t.exitTime !== undefined).sort((a, b) => (a.exitTime ?? 0) - (b.exitTime ?? 0));
  const roleOf = new Map(book.orders.map(o => [o.id, o.role]));
  const pnls = closed.map(t => t.pnl ?? 0);
  let eq = startBalance, peak = eq, maxDD = 0;
  for (const p of pnls) { eq += p; peak = Math.max(peak, eq); maxDD = Math.max(maxDD, peak - eq); }
  const wins = pnls.filter(p => p > 0), losses = pnls.filter(p => p < 0);
  const openPnl = positionViews(s, acc.id).reduce((a, p) => a + (p.pnl || 0), 0);
  return {
    net: acc.balance - startBalance, equity: acc.balance + openPnl, trades: closed.length, wins: wins.length, losses: losses.length,
    gross_win: wins.reduce((a, b) => a + b, 0), gross_loss: -losses.reduce((a, b) => a + b, 0), max_dd: maxDD,
    best: pnls.length ? Math.max(...pnls) : 0, worst: pnls.length ? Math.min(...pnls) : 0,
    sl_hits: closed.filter(t => t.exitOrderId && roleOf.get(t.exitOrderId) === "sl").length,
    tp_hits: closed.filter(t => t.exitOrderId && roleOf.get(t.exitOrderId) === "tp").length,
    open_pnl: openPnl, open_positions: book.positions.length, ...(barTime ? { bar_time: barTime } : {}),
  };
}

// Every trade of the replay account (open ones too), for the server to check against the chart
// and work the results out from (backend core/game_verify.py): what this browser thinks its profit
// is doesn't count
export function gameLedger(s: EngineState): object[] {
  const acc = s.accounts.find(a => a.id === s.activeAccountId);
  const book = acc ? s.books[acc.id] : null;
  if (!acc || !book) return [];
  const roleOf = new Map(book.orders.map(o => [o.id, o.role]));
  return book.trades.map(t => ({
    id: t.id, symbol: t.symbol, side: t.side, qty: t.qty, entry: t.entryPrice, entry_time: t.entryTime,
    ...(t.exitTime !== undefined ? { exit: t.exitPrice, exit_time: t.exitTime, how: t.exitOrderId ? (roleOf.get(t.exitOrderId) === "sl" ? "sl" : roleOf.get(t.exitOrderId) === "tp" ? "tp" : "manual") : "manual" } : {}),
  }));
}

// What the organiser sees live: the open positions (with their stop-loss and take-profit) and the
// last closed trades (how each closed: stop-loss, take-profit or by hand)
export function gameLive(s: EngineState): { positions: LiveRow[]; trades: LiveRow[] } {
  const acc = s.accounts.find(a => a.id === s.activeAccountId);
  const book = acc ? s.books[acc.id] : null;
  if (!acc || !book) return { positions: [], trades: [] };
  const roleOf = new Map(book.orders.map(o => [o.id, o.role]));
  const positions = positionViews(s, acc.id).slice(0, 10).map(p => ({
    symbol: p.symbol, side: p.side, qty: Math.abs(p.qty), entry: p.avgPrice, pnl: p.pnl,
    sl: p.slOrders[0]?.stopPrice ?? p.slOrders[0]?.limitPrice, tp: p.tpOrders[0]?.limitPrice ?? p.tpOrders[0]?.stopPrice,
  }));
  const trades = book.trades.filter(t => t.exitTime !== undefined).sort((a, b) => (b.exitTime ?? 0) - (a.exitTime ?? 0)).slice(0, 15).map(t => ({
    symbol: t.symbol, side: t.side, qty: t.qty, entry: t.entryPrice, exit: t.exitPrice, pnl: t.pnl, entry_time: t.entryTime, exit_time: t.exitTime,
    how: t.exitOrderId ? (roleOf.get(t.exitOrderId) === "sl" ? "sl" : roleOf.get(t.exitOrderId) === "tp" ? "tp" : "manual") : "manual",
  }));
  return { positions, trades };
}

// The game this tab plays (GamePlayer takes it from here; GamesPanel's Play button sets it)
// A game's charts (the first is the game's own symbol / timeframe); the one a player picked is kept
// per game in this browser
export type GameChart = { n: number; symbol: string; interval: string; interval_label?: string; custom?: boolean; name?: string; live?: boolean; sim?: boolean };
export function gameCharts(g: Game): GameChart[] {
  return g.charts?.length ? g.charts : [{ n: 0, symbol: g.symbol, interval: g.interval, interval_label: g.interval_label, custom: g.symbol.startsWith("GAMEDATA."), live: g.kind === "live", sim: !!g.restrict?.sim }];
}
const CHART_KEY = (token: string) => `tv:gameChart:${token}`;
export function pickedChart(g: Game): GameChart {
  const list = gameCharts(g);
  let n = 0;
  try { n = Number(localStorage.getItem(CHART_KEY(g.token)) || 0); } catch { /* storage off */ }
  return list.find(c => c.n === n) || list[0];
}
export function pickChart(token: string, n: number) { try { localStorage.setItem(CHART_KEY(token), String(n)); } catch { /* storage off */ } }
export const chartLabel = (c: GameChart) => `${c.live ? "📡 " : c.sim ? "⚡ " : ""}${c.custom ? (c.name || "Own candles") : c.symbol} · ${c.interval_label || c.interval}${c.live ? " · live" : c.sim ? " · simulated live" : ""}`;

type PlayState = { token: string | null; game: Game | null; chart?: GameChart | null; phase: "idle" | "loading" | "waiting" | "starting" | "playing" | "over"; error: string | null };
let play: PlayState = { token: null, game: null, phase: "idle", error: null };
const subs = new Set<() => void>();
export const gamePlay = {
  get: () => play,
  set(p: Partial<PlayState>) { play = { ...play, ...p }; subs.forEach(f => f()); },
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
};
export function useGamePlay(): PlayState {
  return useSyncExternalStore(gamePlay.subscribe, gamePlay.get, () => play);
}
export const PLAY_GAME_EVENT = "tv:game-play";
// A time taken, e.g. 4m 05s / 1h 02m / 38s
// A player's public profile from a leaderboard (not while playing this game: another tab is leaving it)
export function PlayerName({ r, token }: { r: { name: string; username?: string | null }; token?: string }) {
  const p = useGamePlay();
  const playing = !!token && p.token === token && (p.phase === "playing" || p.phase === "starting");
  if (!r.username || playing) return r.name as any;
  return createElement("a", { href: `/u/${encodeURIComponent(r.username)}`, target: "_blank", rel: "noopener", "data-name": "game-player-link",
    title: `${r.name}'s profile`, style: { color: "inherit", textDecoration: "underline dotted" }, onClick: (e: any) => e.stopPropagation() }, r.name);
}
export function fmtTook(s: number | null | undefined): string {
  if (s == null) return "–";
  const t = Math.round(s), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
  return h ? `${h}h ${String(m).padStart(2, "0")}m` : m ? `${m}m ${String(sec).padStart(2, "0")}s` : `${sec}s`;
}

// ---- while playing: the features the game switches off (ChartApp and the toolbars check these)
let blocked: Partial<GameRestrict> = {};
let used: { indicators: Record<string, number>; tools: Record<string, number> } = { indicators: {}, tools: {} };
const blockSubs = new Set<() => void>();
const say = (text: string) => { if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("tv:toast", { detail: { text } })); };
// May this one be used once more? (says why not)
function allowed(rules: UseRules | undefined, counts: Record<string, number>, name: string, label: string, what: string): boolean {
  if (!rules) return true;
  const n = rules.limits[name];
  if (rules.mode === "only" && n === undefined) { say(`${label}: not allowed in this game`); return false; }
  if (rules.mode === "except" && n !== undefined) { say(`${label}: not allowed in this game`); return false; }
  if (n && (counts[name] || 0) >= n) { say(`${label}: allowed ${n} time${n === 1 ? "" : "s"} in this game, all used`); return false; }
  void what;
  return true;
}
let replayFrozen = false;
let simLive = false;
const holds = new Set<string>();
export const gameRules = {
  // (a prediction game: the chart stays on its bar)
  freezeReplay(on: boolean) { replayFrozen = on; },
  // (strict mode until full screen, the camera until it's on: each holds the replay for its reason)
  holdReplay(why: string, on: boolean) { if (on) holds.add(why); else holds.delete(why); },
  // (a simulated live game: the organiser's ticks at real speed — no pausing, skipping or speeding up)
  setSim(on: boolean) { simLive = on; },
  sim(): boolean { return simLive; },
  simSays() { say("Simulated live market: it runs at real speed, like the market (no pausing or skipping)"); },
  replayFrozen(): boolean {
    if (replayFrozen) say("The chart stays on this bar until the game ends: make your prediction");
    else if (holds.size) say("The game is paused: see the message on the screen");
    return replayFrozen || holds.size > 0;
  },
  // A timeframe the game allows (the game's own always)
  allowInterval(iv: string, gameInterval: string, allowed: string[] | undefined): boolean {
    if (iv === gameInterval || !allowed || !allowed.length || allowed.includes(iv)) return true;
    say(`That timeframe isn't allowed in this game (${allowed.map(a => INTERVAL_CHOICES.find(c => c[0] === a)?.[1] ?? a).join(", ")})`);
    return false;
  },
  // (a new game: its rules, and nothing used yet)
  set(r: Partial<GameRestrict>) { blocked = { ...r }; used = { indicators: {}, tools: {} }; blockSubs.forEach(f => f()); },
  get: () => blocked,
  subscribe(f: () => void) { blockSubs.add(f); return () => { blockSubs.delete(f); }; },
  // true (and says so) when the feature is off in this game
  blocks(feature: Restrictable): boolean {
    if (!blocked[feature]) return false;
    const label = RESTRICTABLE.find(r => r[0] === feature)?.[1] ?? feature;
    say(`${label}: switched off in this game`);
    return true;
  },
  // An indicator (built-in or Editors' pick, by name) / a drawing tool (by type): allowed, and its uses
  allowIndicator(name: string): boolean {
    if (gameRules.blocks("indicators")) return false;
    return allowed(blocked.indicator_rules, used.indicators, name, name, "indicator");
  },
  usedIndicator(name: string) { if (blocked.indicator_rules) used.indicators[name] = (used.indicators[name] || 0) + 1; },
  allowTool(type: string, label = type.replace(/_/g, " ").replace(/^trendline$/, "trend line").replace(/^./, c => c.toUpperCase())): boolean {
    if (CURSOR_TOOLS.has(type)) return true;
    if (blocked.drawings && gameRules.blocks("drawings")) return false;
    return allowed(blocked.tool_rules, used.tools, type, label, "tool");
  },
  usedTool(type: string) { if (blocked.tool_rules && !CURSOR_TOOLS.has(type)) used.tools[type] = (used.tools[type] || 0) + 1; },
  // How many uses are left (null: no limit)
  left(kind: "indicator" | "tool", name: string): number | null {
    const rules = kind === "indicator" ? blocked.indicator_rules : blocked.tool_rules;
    const n = rules?.limits[name];
    return n ? Math.max(0, n - ((kind === "indicator" ? used.indicators : used.tools)[name] || 0)) : null;
  },
};
export function useGameRules() {
  return useSyncExternalStore(gameRules.subscribe, gameRules.get, () => blocked);
}

// ---- watching a player (the organiser's / a controller's tab: /chart?game=…&watch=<uid>)
let watching = false;
const watchSubs = new Set<() => void>();
export const gameWatch = {
  set(on: boolean) { if (on !== watching) { watching = on; watchSubs.forEach(f => f()); } },
  get: () => watching,
  subscribe(f: () => void) { watchSubs.add(f); return () => { watchSubs.delete(f); }; },
};
export function useGameWatching(): boolean {
  return useSyncExternalStore(gameWatch.subscribe, gameWatch.get, () => false);
}

// The live connection for watching (backend core/game_watch.py)
export function gameSocket(token: string, uid: string): WebSocket {
  const base = BACKEND_URL.startsWith("http") ? BACKEND_URL.replace(/^http/, "ws") : `${location.origin.replace(/^http/, "ws")}${BACKEND_URL}`;
  return new WebSocket(`${base}/ws/game/${encodeURIComponent(token)}/?uid=${encodeURIComponent(uid)}&session_key=${encodeURIComponent(sessionKey())}`);
}
export function watchLink(token: string, uid: string): string {
  const u = new URL("/chart", window.location.origin);
  u.searchParams.set("game", token);
  u.searchParams.set("watch", uid);
  return u.toString();
}

// A team game's own room (a private collab chart: group chat, voice, live cursors and drawings, on
// the game's chart), opened in a new tab; made the first time someone on the team asks
export async function openTeamRoom(uid: string, token: string): Promise<void> {
  const w = window.open("about:blank", "_blank");   // (opened at the click: not a blocked pop-up)
  try {
    const r = await gamesApi<{ token: string }>(uid, `${encodeURIComponent(token)}/team-room/`, { method: "POST", body: {} });
    const url = `/chart?collab=${encodeURIComponent(r.token)}`;
    if (w) w.location.href = url; else window.location.href = url;
  } catch (e) {
    w?.close();
    throw e;
  }
}

// The waiting zone this tab is in (a game not started yet): components/games/GameStage
let lobbyToken: string | null = null;
const lobbySubs = new Set<() => void>();
export const gameLobby = {
  get: () => lobbyToken,
  set: (t: string | null) => { if (t !== lobbyToken) { lobbyToken = t; lobbySubs.forEach(f => f()); } },
  subscribe: (f: () => void) => { lobbySubs.add(f); return () => { lobbySubs.delete(f); }; },
};
export const useGameLobby = () => useSyncExternalStore(gameLobby.subscribe, gameLobby.get, () => null);

// The rules a player plays by, in plain words: shown in the waiting zone and beside the chart while
// playing (GameStage, GamePlayer)
export function playRules(g: Game): string[] {
  const r = g.restrict || ({} as GameRestrict);
  const out: string[] = [];
  if (r.strict) {
    out.push("Strict game: played in full screen. Esc and F11 are locked.");
    out.push("Leaving full screen: 10 seconds to come back, then you're disqualified.");
    out.push("Switching to another tab, window or app disqualifies you at once.");
    out.push("Losing the internet doesn't: the game pauses until you're back online (the organiser sees it).");
  } else if (r.away_limit) out.push(`Leaving the game window (another tab, window or app) disqualifies you ${r.away_limit === 1 ? "the first time" : `after ${r.away_limit} times`}.`);
  else out.push("Leaving the game window is counted, and the organiser sees how often and how long.");
  out.push("Other TradePilot tabs are locked while you play.");
  if (g.kind === "algo") {
    out.push("Algo game: write a strategy script (Pine Script, Python, MQL5 or JavaScript). It runs on the game's bars from the start bar to the last bar and trades by itself.");
    if ((r.algo_scripts || 1) > 1) out.push(`You can run up to ${r.algo_scripts} strategies together; their trades add up in one account.`);
    out.push(`You can submit ${r.algo_tries && r.algo_tries > 1 ? `${r.algo_tries} runs; the last one counts` : "one run"}. Positions still open at the last bar are closed there.`);
    out.push("Every trade is checked against the real prices, and the organiser re-runs your script: a different result disqualifies you.");
  }
  if (r.rr?.min && g.kind !== "algo" && g.kind !== "predict") out.push(`Risk:reward: every trade needs a stop-loss and a take-profit, at 1:${r.rr.min}${r.rr.max && r.rr.max !== r.rr.min ? ` to 1:${r.rr.max}` : ""} (the take-profit's distance over the stop's).`);
  if (r.risk_options?.length && g.kind === "algo") out.push(`Risk limit: no trade may lose more than ${Math.max(...r.risk_options)}% of the balance.`);
  else if (r.risk_options?.length) out.push(`Fixed risk per trade: every trade needs a stop-loss, and the loss there must be ${r.risk_options.map(v => `${v}%`).join(" or ")} of your balance (pick it with 📐 Risk on the game bar; the order ticket sizes to it).`);
  if (r.position_orders && g.kind !== "predict" && g.kind !== "algo") out.push("Drawing a Long or Short Position places that trade (entry, take profit, stop loss), sized by the 📐 Risk % on the game bar; Book moves its levels.");
  if ((g.charts?.length || 0) > 1) out.push(r.multi_chart ? `${g.charts!.length} charts: pick one, switch with the chart list on the game bar, and trade on any of them${g.kind === "live" ? "" : " (in a replay, one at a time: close your positions to switch)"}.` : `${g.charts!.length} charts: pick the one you like; you trade on that one.`);
  if (r.sim) out.push("Simulated live market: the candles form from the organiser's ticks at real speed. It can't be paused, skipped or sped up.");
  if (g.kind === "live") out.push("Live market: you trade the real chart as it moves, in a separate game account; every trade is checked against the market's real prices.");
  else out.push(r.replay_live ? "The candles form like the live market: from the real ticks, at the market's own pace." : "The candles appear bar by bar.");
  if (r.camera) {
    out.push("Camera on for the whole game. Switching it off or covering it: 10 seconds to fix it, then you're disqualified.");
    if (r.camera_ai && g.mode !== "team") out.push("An AI watches the camera: another person, or a phone or other device, in view disqualifies you.");
    out.push("If the camera falls or something unusual happens, it's flagged with a snapshot and the organiser decides; you aren't disqualified for that by itself.");
    if (r.camera_share) out.push("Players see each other's cameras.");
    if (r.camera_record) out.push("Your camera is recorded for the organiser to check later.");
  }
  if (g.race?.metric) out.push(`Race: ${g.scoring_label}. Reaching it ends your game as a winner; the game ends when ${g.race.winners && g.race.winners > 1 ? `${g.race.winners} players have` : "someone has"}. Players getting there at the same moment rank by fewer trades, then by less time taken.`);
  if (g.kind === "predict") out.push("Make one call: up or down (and a price if you like) for what comes next. The real bars decide at the end.");
  out.push(g.duration_minutes ? `${g.duration_minutes} minutes to play.` : "No time limit: the game ends when every player has finished.");
  if (g.min_trades) out.push(`At least ${g.min_trades} trade${g.min_trades > 1 ? "s" : ""} to be ranked.`);
  if (g.max_trades) out.push(`At most ${g.max_trades} trades.`);
  if (g.max_qty) out.push(`Position size up to ${g.max_qty}.`);
  if (g.require_sl) out.push("Every position needs a stop-loss.");
  const off = RESTRICTABLE.filter(([k]) => r[k]).map(([, l]) => l);
  if (off.length) out.push(`Switched off: ${off.join(", ")}.`);
  const rule = (u: UseRules | undefined, what: string) => {
    if (!u) return;
    if (u.mode === "except" && Object.keys(u.limits || {}).length) { out.push(`${what} not allowed: ${Object.keys(u.limits).join(", ")}.`); return; }
    if (u.mode === "only") out.push(`${what} allowed: only ${Object.keys(u.limits || {}).length ? Object.keys(u.limits).join(", ") : "none"}.`);
    const lim = Object.entries(u.limits || {}).filter(([, n]) => typeof n === "number" && n > 0);
    if (lim.length) out.push(`${what} limits: ${lim.map(([k, n]) => `${k} ${n}×`).join(", ")}.`);
  };
  rule(r.indicator_rules, "Indicators"); rule(r.tool_rules, "Drawing tools");
  if (g.allowed_intervals?.length) out.push(`Timeframes you may switch to: ${[g.interval, ...g.allowed_intervals.filter(i => i !== g.interval)].join(", ")}.`);
  out.push("Every trade is checked against the chart's real prices on the server: a trade on a bar already passed, or at a price that wasn't there, disqualifies.");
  return out;
}
