"use client";

// The Games panel (right toolbar, premium with the extras): your trading games, a new one, and an
// open game — its link, its people (added by email or through the link; players, controllers with
// their own permissions, spectators; teams), its rules, Start / End, Play, and the leaderboard.
// A game's link (/chart?game=<token>) opens it here. Playing is components/games/GamePlayer.

import TvSelect from "@/app/components/ui/TvSelect";
import { LOOK_PARTS, lookFromMyChart } from "@/app/lib/gameLook";
import { SITE_THEMES } from "@/app/lib/siteThemes";
import { readCandleFile } from "@/app/lib/gameData";
import { AlgoSubmit, AlgoVerify } from "./GameAlgo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { announceWinnersOnce, showGameStage } from "./GameStage";
import { registerVoiceCommands, registerVoiceFunctions } from "@/app/lib/voice/registry";
import { DRAWING_TOOLS } from "../drawing/toolCatalog";
import { PINE_INDICATOR_NAMES } from "../pine/usePineIndicators";
import { COMMUNITY_SCRIPTS } from "@/app/lib/communityScripts";
import { useAuth } from "@/context/AuthContext";
import { useEscapeClose } from "@/app/lib/useEscapeClose";
import { isVantageSymbol, vantageInterval } from "@/app/lib/vantageFeed";
import CustomCandles, { type CustomData } from "./CustomCandles";
import { CameraGrid, CameraReview } from "./GameCamera";
import {
  DEFAULT_PREVIEW, RESTRICTABLE, INTERVAL_CHOICES, intervalSecs, PREDICT_SCORINGS, CURSOR_TOOLS, NO_RULES, type GameRestrict, type UseRules, watchLink, openTeamRoom, fmtTook, PlayerName, gameCharts, pickedChart, pickChart, chartLabel, gameLobby, formatScore, gameLink, gamePlay, gamesApi, PLAY_GAME_EVENT, PREVIEW_PARTS, SCORINGS, scoringLabel, useGamePlay,
  type Criterion, type GameLook, type Restrictable, type Game, type GameListItem, type GameMember, type GamePreview, type GameRole, type PreviewParts,
} from "@/app/lib/games";

const POLL_MS = 5000;
const S = {
  // The settings dialogs' look (Fib retracement and the rest): their colours, 34 px fields with a
  // purple focus ring, a solid Ok-style button and an outlined Cancel-style one
  wrap: { display: "flex", flexDirection: "column", height: "100%", fontSize: 13, color: "var(--tv-sub-text, #d1d4dc)", background: "var(--tv-sub-bg, #1e222d)" } as React.CSSProperties,
  head: { display: "flex", alignItems: "center", gap: 8, padding: "12px 16px", borderBottom: "1px solid var(--tv-sub-border, #434651)", fontSize: 16, fontWeight: 600 } as React.CSSProperties,
  body: { flex: 1, overflowY: "auto", padding: "12px 16px" } as React.CSSProperties,
  btn: { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 4, boxSizing: "border-box", lineHeight: 1, background: "var(--tv-sub-text, #d1d4dc)", color: "var(--tv-sub-bg, #1e222d)", border: "none", borderRadius: 4, padding: "0 16px", height: 34, cursor: "pointer", fontSize: 14, fontWeight: 500 } as React.CSSProperties,
  btn2: { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 4, boxSizing: "border-box", lineHeight: 1, background: "var(--tv-sub-bg, #1e222d)", color: "var(--tv-sub-text, #d1d4dc)", border: "1px solid var(--tv-sub-text, #d1d4dc)", borderRadius: 4, padding: "0 12px", height: 34, cursor: "pointer", fontSize: 14, fontWeight: 500 } as React.CSSProperties,
  input: { width: "100%", boxSizing: "border-box", minHeight: 34, background: "var(--tv-sub-bg, #1e222d)", color: "var(--tv-sub-text, #d1d4dc)", border: "1px solid var(--tv-sub-border, #434651)", borderRadius: 6, padding: "6px 12px", fontSize: 14 } as React.CSSProperties,
  label: { display: "block", fontSize: 13, color: "var(--tv-sub-text, #d1d4dc)", margin: "14px 0 6px" } as React.CSSProperties,
  muted: { color: "var(--tv-color-text-muted, #787b86)", fontSize: 12 } as React.CSSProperties,
  card: { padding: "8px 10px", borderRadius: 6, background: "var(--tv-sub-hover, #2a2e39)", marginBottom: 8, cursor: "pointer" } as React.CSSProperties,
  err: { color: "#F23645", fontSize: 12, margin: "8px 0" } as React.CSSProperties,
};
// The panel's look: hover / focus states, section headings, pills, the header (inline styles can't)
const GAMES_CSS = `
.tpg { --tpg-accent: #7c3aed; }
.tpg button { transition: filter .15s, background .15s, border-color .15s, transform .1s; }
.tpg button:hover:not(:disabled) { filter: brightness(1.08); }
.tpg button:active:not(:disabled) { transform: translateY(1px); }
.tpg button:disabled { opacity: .5; cursor: not-allowed; }
.tpg input:not([type=checkbox]):not([type=range]):not([type=file]):focus, .tpg select:focus, .tpg textarea:focus { outline: none; border-color: var(--tpg-accent) !important; }
.tpg input[type=checkbox] { appearance: none; -webkit-appearance: none; flex-shrink: 0; width: 18px; height: 18px; margin: 0; border-radius: 3px; border: 1px solid var(--tv-sub-muted, #5d606b); background: var(--tv-sub-bg, #1e222d) center / 12px no-repeat; cursor: pointer; vertical-align: middle; }
.tpg input[type=checkbox]:checked { border-color: transparent; background-color: var(--tv-sub-text, #d1d4dc); background-image: var(--tpg-tick); }
.tpg input[type=checkbox]:disabled { opacity: .5; cursor: default; }
.tpg input[type=range] { accent-color: var(--tv-sub-text, #d1d4dc); }
.tpg { --tpg-tick: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%231e222d' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='20 6 9 17 4 12'/%3E%3C/svg%3E"); }
:root:not([data-theme="dark"]) .tpg { --tpg-tick: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23ffffff' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='20 6 9 17 4 12'/%3E%3C/svg%3E"); }
.tpg-hero { margin: 0 0 12px; padding: 14px; border-radius: 6px; background: var(--tv-sub-hover, #2a2e39); color: var(--tv-sub-text, #d1d4dc) !important; border: 1px solid var(--tv-sub-border, #434651); }
.tpg-hero h3 { margin: 0 0 4px; font-size: 16px; }
.tpg-hero p { margin: 0; font-size: 12px; opacity: .9; line-height: 1.45; }
.tpg-card { position: relative; padding: 10px 12px 10px 14px; border-radius: 6px; margin-bottom: 8px; cursor: pointer; border: 1px solid var(--tv-sub-border, #434651); background: var(--tv-sub-bg, #1e222d); transition: border-color .15s, transform .15s, box-shadow .15s; overflow: hidden; }
.tpg-card::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--tpg-bar, #787b86); }
.tpg-card:hover { background: var(--tv-sub-hover, #2a2e39); }
.tpg-pill { display: inline-flex; align-items: center; gap: 4px; padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; white-space: nowrap; }
.tpg-pill.running { background: rgba(8,153,129,.16); color: #089981; }
.tpg-pill.running::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: #089981; animation: tpg-pulse 1.4s infinite; }
.tpg-pill.lobby { background: rgba(255,152,0,.16); color: #ff9800; }
.tpg-pill.finished { background: rgba(120,123,134,.18); color: #9598a1; }
@keyframes tpg-pulse { 50% { opacity: .3; } }
.tpg-chip { padding: 3px 10px; border-radius: 999px; font-size: 12px; cursor: pointer; color: inherit; background: transparent; border: 1px solid var(--tv-sub-border, #434651); }
.tpg-chip[aria-pressed=true] { background: var(--tv-sub-text, #d1d4dc); border-color: transparent; color: var(--tv-sub-bg, #1e222d); font-weight: 600; }
.tpg-tag { display: inline-block; padding: 0 6px; border-radius: 4px; font-size: 11px; background: rgba(120,123,134,.16); margin-right: 4px; }
.tpg-sec { display: flex; align-items: center; gap: 8px; margin: 18px 0 2px; padding-top: 12px; border-top: 1px solid var(--tv-sub-border, #434651); font-size: 12px; font-weight: 700; letter-spacing: .02em; text-transform: uppercase; color: var(--tv-color-text, #d1d4dc); }
.tpg-sec span.i { width: 22px; height: 22px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; background: var(--tv-sub-hover, #2a2e39); font-size: 12px; }
.tpg-sec:first-child { border-top: none; margin-top: 4px; padding-top: 0; }
.tpg-tabs { display: flex; gap: 2px; margin: 12px 0; padding: 3px; border-radius: 9px; background: rgba(120,123,134,.12); }
.tpg-tabs button { flex: 1; border: none; background: none; color: inherit; padding: 6px 4px; border-radius: 7px; cursor: pointer; font-size: 12px; }
.tpg-tabs button[aria-selected=true] { background: var(--tv-color-pane-bg, #1e222d); box-shadow: 0 1px 4px rgba(0,0,0,.25); font-weight: 600; color: var(--tpg-accent); }
.tpg-facts { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin: 8px 0; }
.tpg-facts div { padding: 6px 8px; border-radius: 8px; background: rgba(120,123,134,.1); font-size: 12px; }
.tpg-facts b { display: block; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; color: var(--tv-legend-args, #787b86); font-weight: 600; margin-bottom: 1px; }
`;
const Sec = ({ icon, title }: { icon: string; title: string }) => <div className="tpg-sec"><span className="i" aria-hidden>{icon}</span>{title}</div>;
const STATUS_ICON: Record<string, string> = { lobby: "⏳", running: "🔴", finished: "🏁" };
const STATUS_TEXT: Record<string, string> = { lobby: "Waiting to start", running: "Running", finished: "Finished" };
const ROLE_TEXT: Record<GameRole, string> = { owner: "Organiser", admin: "Admin", controller: "Controller", editor: "Editor", player: "Player", spectator: "Viewer" };
// The people roles as coloured chips (the collab list's colours), which also filter the People list
const ROLE_CHIPS: { key: "admin" | "controller" | "editor" | "player" | "spectator"; label: string; color: string; hint: string }[] = [
  { key: "admin", label: "Admin", color: "#f5a000", hint: "Runs the whole game with the organiser (only the organiser deletes it or makes admins)" },
  { key: "controller", label: "Controller", color: "#9c27b0", hint: "Helps run the game: what each may do is ticked one by one" },
  { key: "editor", label: "Editor", color: "#7c3aed", hint: "Edits the game's settings, rules and teams" },
  { key: "player", label: "Player", color: "#2962ff", hint: "Plays the game" },
  { key: "spectator", label: "Viewer", color: "#787b86", hint: "Watches the game" },
];
const chipOf = (m: GameMember) => (m.role === "owner" ? "admin" : m.role);
const PERM_TEXT: [keyof GameMember["perms"], string][] = [
  ["can_start", "Start / end"], ["can_invite", "Add people"], ["can_remove", "Remove / disqualify"], ["can_settings", "Change rules"], ["can_teams", "Teams"],
];

function toLocalInput(sec: number) {
  const d = new Date(sec * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
const fromLocalInput = (v: string) => (v ? Math.floor(new Date(v).getTime() / 1000) : null);
const fmtTime = (sec: number) => new Date(sec * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

export default function GamesPanel({ symbol, interval, intervalLabel }: { symbol: string; interval: string; intervalLabel: string }) {
  const { user } = useAuth();
  const uid = user?.uid || null;
  const [view, setView] = useState<"list" | "create" | "game">("list");
  const [token, setToken] = useState<string | null>(null);
  const [list, setList] = useState<GameListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joinText, setJoinText] = useState("");
  const [filter, setFilter] = useState<"all" | "running" | "lobby" | "finished">("all");

  // (voice: "make a new game")
  useEffect(() => {
    const on = () => setView("create");
    window.addEventListener("tv:game-new", on);
    return () => window.removeEventListener("tv:game-new", on);
  }, []);
  const loadList = useCallback(() => {
    if (!uid) return;
    gamesApi<{ games: GameListItem[] }>(uid, "").then(r => setList(r.games)).catch(e => setError(e?.message || "Couldn't load your games"));
  }, [uid]);
  useEffect(() => { if (view === "list") loadList(); }, [view, loadList]);

  const openGame = useCallback((t: string) => { setToken(t); setView("game"); setError(null); }, []);
  // A game's link (?game=…), and "show this game" from the player
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("game");
    const justPlayed = gamePlay.get();
    if (justPlayed.phase === "over" && justPlayed.token) openGame(justPlayed.token);
    else if (t) openGame(t);
    const on = (e: Event) => { const tk = (e as CustomEvent).detail?.token; if (tk) openGame(tk); };
    window.addEventListener("tv:game-open", on);
    return () => window.removeEventListener("tv:game-open", on);
  }, [openGame]);

  if (!uid) return <div className="tpg" style={S.wrap}><div style={S.body}>Sign in to play or organise trading games.</div></div>;
  if (view === "create") return <CreateGame uid={uid} symbol={symbol} interval={interval} intervalLabel={intervalLabel} onCancel={() => setView("list")} onCreated={openGame} />;
  if (view === "game" && token) return <GameView uid={uid} token={token} onBack={() => {
    setView("list"); setToken(null);
    const u = new URL(window.location.href);
    if (u.searchParams.has("game")) { u.searchParams.delete("game"); window.history.replaceState(null, "", u.toString()); }
  }} />;

  const join = () => {
    const m = joinText.trim().match(/[?&]game=([\w.-]+)/) || joinText.trim().match(/^([\w.-]{6,40})$/);
    if (!m) { setError("Paste a game's link"); return; }
    setJoinText("");
    openGame(m[1]);
  };
  const shown = (list || []).filter(g => filter === "all" || g.status === filter);
  const count = (st: string) => (list || []).filter(g => g.status === st).length;
  return (
    <div className="tpg" style={S.wrap} data-name="games-panel">
      <style>{GAMES_CSS}</style>
      <div style={S.head}>
        <span style={{ fontSize: 18 }} aria-hidden>🏆</span>
        <b style={{ flex: 1, fontSize: 15 }}>Trading games</b>
        <button type="button" style={{ ...S.btn, fontWeight: 600 }} data-name="game-new" onClick={() => setView("create")}>＋ New game</button>
      </div>
      <div style={S.body}>
        <div className="tpg-hero">
          <h3>Compete on the same chart</h3>
          <p>Everyone trades the same bars in replay with the same balance. Races, predictions, teams, your own candles, strict and camera games.</p>
        </div>
        <div style={{ display: "flex", gap: 6, margin: "0 0 12px" }}>
          <input style={S.input} placeholder="🔗 Paste a game link to join" value={joinText} onChange={e => setJoinText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") join(); }} />
          <button type="button" style={S.btn2} onClick={join}>Join</button>
        </div>
        {error && <div style={S.err}>{error}</div>}
        {!!list?.length && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }} data-name="game-filter">
          {([["all", `All ${list.length}`], ["running", `Live ${count("running")}`], ["lobby", `Waiting ${count("lobby")}`], ["finished", `Finished ${count("finished")}`]] as const).map(([k, l]) => (
            <button key={k} type="button" className="tpg-chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>
          ))}
        </div>}
        {!list ? <div style={S.muted}>Loading…</div> : !list.length ? (
          <div style={{ textAlign: "center", padding: "24px 8px", ...S.muted }}>
            <div style={{ fontSize: 34 }}>🎮</div>
            <div style={{ margin: "6px 0 10px" }}>No games yet. Make one, or open a link someone shared.</div>
            <button type="button" style={S.btn} onClick={() => setView("create")}>Make your first game</button>
          </div>
        ) : !shown.length ? <div style={S.muted}>Nothing here.</div> : shown.map(g => (
          <div key={g.token} className="tpg-card" data-name="game-item" onClick={() => openGame(g.token)}
            style={{ ["--tpg-bar" as any]: g.status === "running" ? "#089981" : g.status === "lobby" ? "#ff9800" : "#787b86" }}>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ fontSize: 16 }} aria-hidden>{STATUS_ICON[g.status]}</span>
              <b style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.name}</b>
              <span className={`tpg-pill ${g.status}`}>{STATUS_TEXT[g.status]}</span>
            </div>
            <div style={{ margin: "6px 0 4px" }}>
              <span className="tpg-tag">{g.symbol.startsWith("GAMEDATA.") ? "Own candles" : g.symbol}</span>
              <span className="tpg-tag">{g.interval_label}</span>
              <span className="tpg-tag">{g.mode === "team" ? "👥 Teams" : "👤 Solo"}</span>
            </div>
            <div style={{ ...S.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>🎯 {g.scoring_label}</div>
            <div style={{ ...S.muted, marginTop: 2 }}>{ROLE_TEXT[g.role]} · {g.members} {g.members === 1 ? "person" : "people"} · by {g.owner_name}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---- the rules (new game, or changing one before it starts)
type Rules = {
  name: string; symbol: string; interval: string; interval_label: string; start: string; end: string; duration: string; balance: string;
  description: string; prize: string; criteria: Criterion[]; combine: "priority" | "points"; preview_parts: PreviewParts;
  look: GameLook; restrict: GameRestrict;
  mode: "individual" | "team"; team_scoring: string; min_trades: string; max_trades: string; max_qty: string;
  require_sl: boolean; hide_ranks: boolean; players_see_live: boolean; late_join: boolean; link_access: "join" | "restricted"; owner_plays: boolean;
  kind: "trade" | "predict" | "algo" | "live"; horizon: string; allowed_intervals: string[];
  race_on: boolean; race_metric: string; race_target: string; race_winners: string;
};
const rulesBody = (r: Rules) => ({
  name: r.name, symbol: r.symbol, interval: r.interval, interval_label: r.interval_label,
  start_time: r.kind === "live" ? Math.floor(Date.now() / 1000) : fromLocalInput(r.start), end_time: fromLocalInput(r.end), duration_minutes: r.duration ? Number(r.duration) : null,
  starting_balance: Number(r.balance) || 10000, mode: r.mode, team_scoring: r.team_scoring,
  criteria: r.criteria, combine: r.combine, description: r.description, prize: r.prize, preview_parts: r.preview_parts,
  look: r.look, restrict: r.restrict,
  min_trades: Number(r.min_trades) || 0, max_trades: r.max_trades ? Number(r.max_trades) : null, max_qty: r.max_qty ? Number(r.max_qty) : null,
  require_sl: r.require_sl, hide_ranks: r.hide_ranks, players_see_live: r.players_see_live, late_join: r.late_join, link_access: r.link_access, owner_plays: r.owner_plays,
  kind: r.kind, horizon_minutes: r.kind === "predict" ? Number(r.horizon) || 60 : null, allowed_intervals: r.allowed_intervals,
  race: (r.kind === "trade" || r.kind === "live") && r.race_on && Number(r.race_target) > 0 ? { metric: r.race_metric, target: Number(r.race_target), winners: Math.max(1, Number(r.race_winners) || 1) } : {},
});

function RulesForm({ r, set, lockChart, custom }: { r: Rules; set: (p: Partial<Rules>) => void; lockChart?: boolean; custom?: boolean }) {
  const check = (k: "require_sl" | "hide_ranks" | "players_see_live" | "late_join" | "owner_plays", text: string) => (
    <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, cursor: "pointer" }}>
      <input type="checkbox" checked={r[k]} onChange={e => set({ [k]: e.target.checked })} />{text}
    </label>
  );
  const randomStart = () => {
    // somewhere in the last two years, on a weekday morning
    const d = new Date(Date.now() - (14 + Math.random() * 700) * 86400000);
    if (d.getDay() === 0) d.setDate(d.getDate() + 1);
    if (d.getDay() === 6) d.setDate(d.getDate() + 2);
    d.setHours(9, 0, 0, 0);
    set({ start: toLocalInput(d.getTime() / 1000) });
  };
  return (
    <>
      <Sec icon="🏷️" title="The basics" />
      <label style={S.label}>Name</label>
      <input style={S.input} value={r.name} maxLength={120} placeholder={`${r.symbol} trading game`} onChange={e => set({ name: e.target.value })} />
      <label style={S.label}>Rules, in your words (players see them before joining)</label>
      <textarea style={{ ...S.input, minHeight: 70, resize: "vertical", fontFamily: "inherit" }} maxLength={5000} value={r.description}
        placeholder="e.g. No martingale. Trade the London session only. Be fair." onChange={e => set({ description: e.target.value })} data-name="game-description" />
      <label style={S.label}>Prize (optional)</label>
      <input style={S.input} maxLength={300} value={r.prize} placeholder="e.g. A month of premium for the winner" onChange={e => set({ prize: e.target.value })} data-name="game-prize" />
      <Sec icon="🎮" title="Game type" />
      <label style={S.label}>Game type</label>
      <TvSelect style={S.input} value={r.kind} data-name="game-kind" onChange={e => {
        const kind = e.target.value as Rules["kind"];
        set({ kind, criteria: kind === "predict" ? [{ id: "right_direction", weight: 1 }, { id: "closest_price", weight: 1 }] : [{ id: "net_pnl", weight: 1 }],
          min_trades: kind === "predict" ? "0" : r.min_trades });
      }}>
        <option value="trade">Trading: trade the bars as they form</option>
        <option value="predict">Prediction: see the chart up to a bar, call what comes next</option>
        <option value="live">Live market: trade the real market as it moves, from when you start the game</option>
        <option value="algo">Algo: players write a strategy script; it trades the bars by itself</option>
      </TvSelect>
      {r.kind === "algo" && <>
        <label style={S.label}>Runs each player may submit (the last one counts)</label>
        <TvSelect style={S.input} value={String(r.restrict.algo_tries || 1)} data-name="game-algo-tries" onChange={e => set({ restrict: { ...r.restrict, algo_tries: Number(e.target.value) } })}>
          {[1, 2, 3, 5, 10, 20].map(n => <option key={n} value={n}>{n}</option>)}
        </TvSelect>
        <label style={S.label}>Strategies each player may run together (their trades add up in one account)</label>
        <TvSelect style={S.input} value={String(r.restrict.algo_scripts || 1)} data-name="game-algo-scripts" onChange={e => set({ restrict: { ...r.restrict, algo_scripts: Number(e.target.value) } })}>
          {[1, 2, 3, 4, 5, 6, 8, 10].map(n => <option key={n} value={n}>{n}</option>)}
        </TvSelect>
        <RiskRules r={r} set={set} algo />
        <div style={S.muted}>Players write a strategy in Pine Script, Python, MQL5 or JavaScript. It runs on the game's bars from the start bar to the last bar; every trade is checked against the real prices, and you can re-run each script to confirm its result.</div>
      </>}
      {r.kind === "predict" && <>
        <label style={S.label}>Predict how far ahead (minutes of chart time)</label>
        <TvSelect style={S.input} value={r.horizon} onChange={e => set({ horizon: e.target.value })} data-name="game-horizon">
          {[["15", "15 minutes"], ["30", "30 minutes"], ["60", "1 hour"], ["120", "2 hours"], ["240", "4 hours"], ["480", "8 hours"], ["1440", "1 day"], ["4320", "3 days"], ["10080", "1 week"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </TvSelect>
        <div style={S.muted}>Players see the chart up to the start bar and call up or down (and, if they like, the price). The real bars decide at the end.</div>
      </>}
      <Sec icon="📈" title="Chart and time" />
      {!custom && <>
      <label style={S.label}>Chart {lockChart ? "" : "(the one open now; change the chart first to use another)"}</label>
      <div style={{ ...S.input, opacity: .8 }} data-name="game-chart">{r.symbol} · {r.interval_label || r.interval}</div>
      {r.kind === "live" ? <div style={S.muted} data-name="game-live-note">Live market: everyone trades the real chart as it moves, from the moment you start the game until its time is up (or, with no time limit, until every player has finished). Every trade is checked against the market's real prices.</div> : <>
      <label style={S.label}>{r.kind === "predict" ? "The chart is shown up to this bar" : "Everyone starts on this bar"}</label>
      <div style={{ display: "flex", gap: 6 }}>
        <input type="datetime-local" style={S.input} value={r.start} onChange={e => set({ start: e.target.value })} data-name="game-start-bar" />
        <button type="button" style={S.btn2} onClick={randomStart} title="A random bar (nobody knows what comes next)">Random</button>
      </div>
      </>}
      {r.kind === "algo" && <>
        <label style={S.label}>Last bar (needed: the script trades up to here)</label>
        <input type="datetime-local" style={S.input} value={r.end} onChange={e => set({ end: e.target.value })} data-name="game-end-bar" />
      </>}
      {r.kind === "trade" && <>
        <label style={S.label}>Last bar (optional: the chart stops there, e.g. a 9:00-16:00 session)</label>
        <input type="datetime-local" style={S.input} value={r.end} onChange={e => set({ end: e.target.value })} />
      </>}
      </>}
      <label style={S.label}>{r.kind === "predict" ? "Time to make the call, in minutes (optional)" : "Time to play, in minutes (optional)"}</label>
      <input type="number" min={1} style={S.input} value={r.duration} placeholder="No time limit" onChange={e => set({ duration: e.target.value })} data-name="game-duration" />
      {!r.duration && <div style={S.muted}>No time limit: the game ends when every player has finished.</div>}
      {(r.kind === "trade" || r.kind === "live") && <>
        <label style={S.label}>Starting balance ($)</label>
        <input type="number" min={100} style={S.input} value={r.balance} onChange={e => set({ balance: e.target.value })} />
      </>}
      <Sec icon="🏆" title="Players and winners" />
      <label style={S.label}>Play</label>
      <TvSelect style={S.input} value={r.mode} onChange={e => set({ mode: e.target.value as Rules["mode"] })} data-name="game-mode">
        <option value="individual">Individually</option>
        <option value="team">In teams</option>
      </TvSelect>
      {r.mode === "team" && <>
        <label style={S.label}>A team's score</label>
        <TvSelect style={S.input} value={r.team_scoring} onChange={e => set({ team_scoring: e.target.value })}>
          <option value="average">Its players' average</option>
          <option value="sum">Its players' total</option>
          <option value="best">Its best player's</option>
        </TvSelect>
      </>}
      {(r.kind === "trade" || r.kind === "live") && <div data-name="game-race" style={{ marginTop: 10 }}>
        <label style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer" }}>
          <input type="checkbox" checked={r.race_on} onChange={e => set({ race_on: e.target.checked, ...(e.target.checked ? { duration: "" } : {}) })} />
          <b>Race to a goal</b><span style={S.muted}>(the first players to reach it win)</span>
        </label>
        {r.race_on && <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1fr", gap: 6, marginTop: 6 }}>
          <TvSelect style={S.input} value={r.race_metric} onChange={e => set({ race_metric: e.target.value })} aria-label="The goal">
            {[["net_pnl", "Profit ($)"], ["return_pct", "Return (%)"], ["best_trade", "One trade's win ($)"], ["most_tp", "Take-profits hit"], ["most_trades", "Trades"], ["win_rate", "Win rate (%)"], ["profit_factor", "Profit factor"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </TvSelect>
          <input style={S.input} type="number" min={0} step="any" value={r.race_target} onChange={e => set({ race_target: e.target.value })} aria-label="Target" placeholder="Target" />
          <input style={S.input} type="number" min={1} max={100} value={r.race_winners} onChange={e => set({ race_winners: e.target.value })} aria-label="How many winners" title="How many winners" />
          <div style={{ ...S.muted, gridColumn: "1 / -1" }}>First {Number(r.race_winners) > 1 ? `${r.race_winners} players` : "player"} to reach it win{Number(r.race_winners) > 1 ? "" : "s"}; the game ends then. Leave the time limit empty for no time limit.</div>
        </div>}
      </div>}
      {!((r.kind === "trade" || r.kind === "live") && r.race_on) && <CriteriaEditor r={r} set={set} />}
      {(r.kind === "trade" || r.kind === "live") && <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
        <div><label style={S.label}>Min trades</label><input type="number" min={0} style={S.input} value={r.min_trades} onChange={e => set({ min_trades: e.target.value })} /></div>
        <div><label style={S.label}>Max trades</label><input type="number" min={1} style={S.input} value={r.max_trades} placeholder="Any" onChange={e => set({ max_trades: e.target.value })} /></div>
        <div><label style={S.label}>Max size</label><input type="number" min={0} step="any" style={S.input} value={r.max_qty} placeholder="Any" onChange={e => set({ max_qty: e.target.value })} /></div>
      </div>}
      {(r.kind === "trade" || r.kind === "live") && check("require_sl", "Every position needs a stop-loss")}
      {(r.kind === "trade" || r.kind === "live") && <RiskRules r={r} set={set} />}
      {check("hide_ranks", "Hide the leaderboard until the end")}
      {check("players_see_live", "Players see each other's progress live (positions, trades, P&L)")}
      {check("late_join", "Players can start after the game begins")}
      {check("owner_plays", "I play too")}
      <GameLookForm r={r} set={set} />
      {(r.kind === "trade" || r.kind === "live") && <>
        <label style={S.label}>Timeframes players may switch to (none ticked: any up to the game's)</label>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 10px" }} data-name="game-intervals">
          {INTERVAL_CHOICES.filter(c => c[2] <= intervalSecs(r.interval)).map(([iv, l]) => (
            <label key={iv} style={{ display: "flex", gap: 4, alignItems: "center", fontSize: 12, cursor: "pointer" }}>
              <input type="checkbox" checked={r.allowed_intervals.includes(iv) || iv === r.interval} disabled={iv === r.interval}
                onChange={e => set({ allowed_intervals: e.target.checked ? [...r.allowed_intervals, iv] : r.allowed_intervals.filter(x => x !== iv) })} />{l}
            </label>
          ))}
        </div>
      </>}
      <Sec icon="🛡️" title="Fair play" />
      <label style={S.label}>Leaving the game window (another tab, app or window)</label>
      <TvSelect style={S.input} value={String(r.restrict.away_limit ?? 0)} data-name="game-away" onChange={e => set({ restrict: { ...r.restrict, away_limit: Number(e.target.value) } })}>
        <option value="0">Tracked: you see how often and how long</option>
        <option value="1">Disqualified the first time</option>
        <option value="3">Disqualified after 3 times</option>
        <option value="5">Disqualified after 5 times</option>
      </TvSelect>
      <div style={S.muted}>Other TradePilot tabs are locked while a game is played. Other websites can't be seen by any site, so leaving the window is what's tracked.</div>
      <label style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 8, cursor: "pointer" }} data-name="game-strict">
        <input type="checkbox" checked={!!r.restrict.strict} onChange={e => set({ restrict: { ...r.restrict, strict: e.target.checked } })} style={{ marginTop: 3 }} />
        <span><b>Strict mode</b><div style={S.muted}>Played in full screen with Esc and F11 locked. Leaving full screen (10 s to come back), the window or the tab disqualifies. Losing the internet doesn't: the game pauses and you see it here.</div></span>
      </label>
      <Sec icon="📷" title="Camera" />
      <label style={S.label}>Camera</label>
      <div data-name="game-camera-settings" style={{ display: "grid", gap: 4 }}>
        {([["camera", "Camera on for the whole game (switched off or covered: disqualified after 10 s)"],
           ["camera_ai", "AI watches it: another person, or a phone / other device, disqualifies (individual games); a fallen camera or nobody in view is flagged for you"],
           ["camera_share", "Players see each other's cameras"],
           ["camera_record", "Record the cameras for you to check later (players are told)"]] as const).map(([k, l]) => (
          <label key={k} style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: "pointer" }}>
            <input type="checkbox" checked={!!r.restrict[k]} style={{ marginTop: 1 }}
              onChange={e => set({ restrict: { ...r.restrict, [k]: e.target.checked,
                // these need the camera: ticking one switches it on; switching it off clears them
                ...(k !== "camera" && e.target.checked ? { camera: true } : {}),
                ...(k === "camera" && !e.target.checked ? { camera_ai: false, camera_share: false, camera_record: false } : {}) } })} />
            <span style={{ fontSize: 12 }}>{l}</span>
          </label>
        ))}
      </div>
      <Sec icon="👥" title="Roles" />
      <RoleSettings r={r} set={set} />
      <Sec icon="🧰" title="Tools players can use" />
      <label style={S.label}>Switched off while playing</label>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 8px" }} data-name="game-restrict">
        {RESTRICTABLE.map(([k, text]) => (
          <label key={k} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, cursor: "pointer" }}>
            <input type="checkbox" checked={!!r.restrict[k]} onChange={e => set({ restrict: { ...r.restrict, [k]: e.target.checked } })} />{text}
          </label>
        ))}
      </div>
      <UseRulesEditor title="Indicators players can use" what="indicator" rules={r.restrict.indicator_rules || NO_RULES} options={INDICATOR_OPTIONS}
        off={!!r.restrict.indicators} onChange={v => set({ restrict: { ...r.restrict, indicator_rules: v } })} />
      <UseRulesEditor title="Drawing tools players can use" what="tool" rules={r.restrict.tool_rules || NO_RULES} options={TOOL_OPTIONS}
        off={!!r.restrict.drawings} onChange={v => set({ restrict: { ...r.restrict, tool_rules: v } })} />
      <div style={S.muted}>Pine Editor off also stops published scripts being added. Limits count each time it's added or drawn during the game.</div>
      <Sec icon="🔗" title="Joining" />
      <label style={S.label}>The link</label>
      <TvSelect style={S.input} value={r.link_access} onChange={e => set({ link_access: e.target.value as Rules["link_access"] })}>
        <option value="join">Anyone with the link can join as a player</option>
        <option value="restricted">Only people I add</option>
      </TvSelect>
      <label style={S.label}>Before joining, people see</label>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 8px" }} data-name="game-preview-parts">
        {PREVIEW_PARTS.map(([k, text]) => (
          <label key={k} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, cursor: "pointer" }}>
            <input type="checkbox" checked={r.preview_parts[k]} onChange={e => set({ preview_parts: { ...r.preview_parts, [k]: e.target.checked } })} />{text}
          </label>
        ))}
      </div>
      <div style={{ ...S.muted, marginTop: 4 }}>The game's name is always shown. Showing the dates lets people look up what happened next.</div>
    </>
  );
}

// What each helper role may do across the game (Admin: everything but deleting the game; Player:
// plays). Controllers start with these and can be changed one by one in People.
const ROLE_PERM_TEXT: [string, string][] = [["start", "Start and end the game"], ["invite", "Add people"], ["remove", "Remove and disqualify players"],
  ["settings", "Change the settings and rules"], ["teams", "Change teams"], ["watch", "See every player's positions and trades live"]];
const ROLE_PERM_DEFAULTS: Record<string, Record<string, boolean>> = { controller: {}, editor: { settings: true, teams: true, watch: true }, spectator: { watch: false } };
function RoleSettings({ r, set }: { r: Rules; set: (p: Partial<Rules>) => void }) {
  const rp = r.restrict.role_perms || {};
  const get = (role: string, k: string) => { const v = (rp as any)[role]?.[k]; return v === undefined ? !!ROLE_PERM_DEFAULTS[role][k] : !!v; };
  const put = (role: string, k: string, v: boolean) => set({ restrict: { ...r.restrict, role_perms: { ...rp, [role]: { ...((rp as any)[role] || {}), [k]: v } } } });
  const rows: [string, string, string, string[]][] = [
    ["admin", "Admin", "#f5a000", []], ["controller", "Controller", "#9c27b0", ["start", "invite", "remove", "settings", "teams"]],
    ["editor", "Editor", "#7c3aed", ["start", "invite", "remove", "settings", "teams", "watch"]], ["spectator", "Viewer", "#787b86", ["watch"]],
  ];
  return (
    <div data-name="game-role-settings" style={{ display: "grid", gap: 10 }}>
      {rows.map(([role, name, color, keys]) => (
        <div key={role} style={{ border: "1px solid var(--tv-sub-border, #434651)", borderRadius: 6, padding: "8px 10px" }} data-name={`game-role-${role}`}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}><span style={{ width: 8, height: 8, borderRadius: 4, background: color }} />{name}</div>
          {role === "admin"
            ? <div style={{ ...S.muted, marginTop: 4 }}>Everything the organiser can do, except deleting the game and making admins.</div>
            : <div style={{ display: "grid", gap: 4, marginTop: 6 }}>
                {ROLE_PERM_TEXT.filter(([k]) => keys.includes(k)).map(([k, text]) => (
                  <label key={k} style={{ display: "flex", gap: 8, alignItems: "center", cursor: "pointer", fontSize: 12 }}>
                    <input type="checkbox" checked={get(role, k)} onChange={e => put(role, k, e.target.checked)} />{text}
                  </label>
                ))}
                {role === "controller" && <div style={S.muted}>New controllers start with these; each one can be changed in People.</div>}
              </div>}
        </div>
      ))}
      <div style={S.muted}>Players play the game. Add people in a role from the People tab.</div>
    </div>
  );
}

// Each part of the game's chart set one by one (Settings → Canvas, Scales, Status line): unset
// parts follow the theme above, or each player's own
function LookParts({ look, put }: { look: GameLook; put: (p: Partial<GameLook>) => void }) {
  const [open, setOpen] = useState(!!look.canvas && Object.keys(look.canvas).length > 0);
  const canvas = look.canvas || {};
  const setPart = (k: string, v: string | number | boolean | undefined) => {
    const next = { ...canvas };
    if (v === undefined) delete next[k]; else next[k] = v;
    put({ canvas: next });
  };
  const hex = (v: unknown) => (typeof v === "string" && /^#[0-9a-f]{6}/i.test(v) ? v.slice(0, 7) : "#888888");
  const groups = Array.from(new Set(LOOK_PARTS.map(p => p.group)));
  const n = Object.keys(canvas).length;
  return (
    <div data-name="game-look-parts" style={{ marginTop: 8 }}>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button type="button" style={S.btn2} onClick={() => setOpen(o => !o)} data-name="game-look-customise">{open ? "▾" : "▸"} Customise each part{n ? ` (${n} set)` : ""}</button>
        <button type="button" style={S.btn2} title="Every part below from your own chart settings now" onClick={() => { put({ canvas: lookFromMyChart() }); setOpen(true); }} data-name="game-look-copy">Copy my chart</button>
        {n > 0 && <button type="button" style={S.btn2} onClick={() => put({ canvas: {} })}>Reset all</button>}
      </div>
      {open && groups.map(gr => (
        <div key={gr} style={{ marginTop: 10 }}>
          <div style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".04em", color: "var(--tv-color-text-muted, #787b86)", marginBottom: 4 }}>{gr}</div>
          {LOOK_PARTS.filter(p => p.group === gr).map(p => {
            const v = canvas[p.key];
            const set = v !== undefined;
            return (
              <div key={p.key} style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 34 }} data-name={`game-look-${p.key}`}>
                <span style={{ flex: 1, color: set ? "inherit" : "var(--tv-color-text-muted, #787b86)" }}>{p.label}</span>
                {p.kind === "color" && <input type="color" value={hex(v)} onChange={e => setPart(p.key, e.target.value)} aria-label={p.label}
                  style={{ width: 34, height: 28, padding: 2, border: "1px solid var(--tv-sub-border, #434651)", borderRadius: 4, background: "none", cursor: "pointer" }} />}
                {p.kind === "bool" && <TvSelect style={{ ...S.input, width: 110 }} value={set ? (v ? "on" : "off") : ""} onChange={e => setPart(p.key, e.target.value === "" ? undefined : e.target.value === "on")} aria-label={p.label}>
                  <option value="">Player's own</option><option value="on">On</option><option value="off">Off</option></TvSelect>}
                {p.kind === "number" && <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <input type="number" min={p.min} max={p.max} style={{ ...S.input, width: 74 }} value={set ? String(v) : ""} placeholder="Own" aria-label={p.label}
                    onChange={e => setPart(p.key, e.target.value === "" ? undefined : Math.max(p.min ?? 0, Math.min(p.max ?? 999, Number(e.target.value))))} />
                  {p.unit && <span style={S.muted}>{p.unit}</span>}</span>}
                {p.kind === "choice" && <TvSelect style={{ ...S.input, width: 160 }} value={set ? String(v) : ""} onChange={e => setPart(p.key, e.target.value || undefined)} aria-label={p.label}>
                  <option value="">Player's own</option>{p.choices!.map(c => <option key={c} value={c}>{c}</option>)}</TvSelect>}
                <button type="button" title="Back to the theme / each player's own" aria-label={`Reset ${p.label}`} disabled={!set} onClick={() => setPart(p.key, undefined)}
                  style={{ ...S.btn2, width: 28, padding: 0, visibility: set ? "visible" : "hidden" }}>✕</button>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// The game chart's look for every player while they play (their own comes back after)
function GameLookForm({ r, set }: { r: Rules; set: (p: Partial<Rules>) => void }) {
  const look = r.look;
  const put = (p: Partial<GameLook>) => set({ look: { ...look, ...p } });
  const color = (k: "up" | "down" | "background", text: string, dflt: string) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 2, fontSize: 11, color: "var(--tv-legend-args, #787b86)" }}>
      {text}
      <span style={{ display: "flex", gap: 4, alignItems: "center" }}>
        <input type="color" value={look[k] || dflt} onChange={e => put({ [k]: e.target.value })} style={{ width: 34, height: 24, padding: 0, border: "none", background: "none" }} aria-label={text} />
        {look[k] && <button type="button" onClick={() => put({ [k]: undefined })} style={{ ...S.btn2, padding: "0 5px", fontSize: 11 }} title="Each player's own">✕</button>}
      </span>
    </label>
  );
  return (
    <div data-name="game-look">
      <label style={S.label}>The game chart's look (for every player while they play)</label>
      <TvSelect style={S.input} value={look.theme} onChange={e => put({ theme: e.target.value })} data-name="game-look-theme">
        <option value="">Each player's own theme</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
        {SITE_THEMES.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
      </TvSelect>
      <LookParts look={look} put={put} />
      <div style={{ display: "flex", gap: 14, marginTop: 6 }}>
        {color("up", "Up candles", "#089981")}
        {color("down", "Down candles", "#f23645")}
        {color("background", "Background", look.theme === "dark" ? "#131722" : "#ffffff")}
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6, cursor: "pointer" }}>
        <input type="checkbox" checked={look.grid !== false} onChange={e => put({ grid: e.target.checked })} />Grid lines
      </label>
      <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6, cursor: "pointer" }}>
        <input type="checkbox" checked={!!look.clean} onChange={e => put({ clean: e.target.checked })} />Clean layout (side panels hidden while playing)
      </label>
      <label style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6, cursor: "pointer" }} title="The chart shows Day 1, Day 2… and the time of day: nobody can look up what happened next">
        <input type="checkbox" data-name="game-hide-dates" checked={!!look.hide_dates} onChange={e => put({ hide_dates: e.target.checked })} />Hide the dates (year, month, day) on the chart
      </label>
    </div>
  );
}

// What decides the winner: one or more criteria, in order (the first decides, the next break ties)
// or as weighted points
function CriteriaEditor({ r, set }: { r: Rules; set: (p: Partial<Rules>) => void }) {
  const crit = r.criteria;
  const fits = SCORINGS.filter(s => (r.kind === "predict") === PREDICT_SCORINGS.has(s.id));
  const unused = fits.filter(s => !crit.some(c => c.id === s.id));
  const put = (list: Criterion[]) => set({ criteria: list });
  const move = (i: number, d: number) => { const l = [...crit]; const [x] = l.splice(i, 1); l.splice(i + d, 0, x); put(l); };
  return (
    <div data-name="game-criteria">
      <label style={S.label}>The winner is decided by</label>
      {crit.map((c, i) => (
        <div key={c.id} style={{ display: "flex", gap: 4, alignItems: "center", marginBottom: 4 }}>
          <span style={{ ...S.muted, width: 16 }}>{i + 1}.</span>
          <TvSelect style={S.input} value={c.id} aria-label={`Criterion ${i + 1}`} onChange={e => put(crit.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)))}>
            {fits.filter(s => s.id === c.id || !crit.some(x => x.id === s.id)).map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </TvSelect>
          {r.combine === "points" && crit.length > 1 && (
            <input type="number" min={0.1} step={0.5} style={{ ...S.input, width: 58 }} value={c.weight} title="Weight" aria-label="Weight"
              onChange={e => put(crit.map((x, j) => (j === i ? { ...x, weight: Number(e.target.value) || 1 } : x)))} />
          )}
          <button type="button" style={{ ...S.btn2, padding: "3px 6px" }} disabled={i === 0} onClick={() => move(i, -1)} aria-label="Up">↑</button>
          <button type="button" style={{ ...S.btn2, padding: "3px 6px" }} disabled={crit.length < 2} onClick={() => put(crit.filter((_, j) => j !== i))} aria-label="Remove">✕</button>
        </div>
      ))}
      {unused.length > 0 && (
        <TvSelect style={S.input} value="" data-name="game-criteria-add" onChange={e => { if (e.target.value) put([...crit, { id: e.target.value, weight: 1 }]); }}>
          <option value="">+ Add another…</option>
          {unused.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
        </TvSelect>
      )}
      {crit.length > 1 && <>
        <label style={S.label}>Combined</label>
        <TvSelect style={S.input} value={r.combine} onChange={e => set({ combine: e.target.value as Rules["combine"] })} data-name="game-combine">
          <option value="priority">In this order: the first decides, the next ones break ties</option>
          <option value="points">As points: each gives 0-100 points (best player 100), weighted</option>
        </TvSelect>
      </>}
    </div>
  );
}

function CreateGame({ uid, symbol, interval, intervalLabel, onCancel, onCreated }: {
  uid: string; symbol: string; interval: string; intervalLabel: string; onCancel: () => void; onCreated: (token: string) => void;
}) {
  const [r, setR] = useState<Rules>(() => ({
    name: "", symbol, interval, interval_label: intervalLabel, start: toLocalInput(Math.floor(Date.now() / 1000) - 7 * 86400), end: "", duration: "30",
    balance: "10000", mode: "individual", team_scoring: "average", min_trades: "1", max_trades: "", max_qty: "",
    description: "", prize: "", criteria: [{ id: "net_pnl", weight: 1 }, { id: "max_drawdown", weight: 1 }], combine: "priority", preview_parts: { ...DEFAULT_PREVIEW },
    look: { theme: "" }, restrict: { indicators: false, drawings: false, pine: false, timeframe: false, settings: false, alerts: false },
    require_sl: false, hide_ranks: false, players_see_live: false, late_join: true, link_access: "join", owner_plays: false,
    kind: "trade", horizon: "60", allowed_intervals: [], race_on: false, race_metric: "net_pnl", race_target: "500", race_winners: "1",
  }));
  const [template, setTemplate] = useState<string | null>(null);
  // the chart open now (changing it while the form is open changes the game's chart)
  useEffect(() => { setR(p => ({ ...p, symbol, interval, interval_label: intervalLabel })); }, [symbol, interval, intervalLabel]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<"market" | "own">("market");
  const [custom, setCustom] = useState<CustomData | null>(null);
  const [extra, setExtra] = useState<ExtraChart[]>([]);
  const own = source === "own";
  useEffect(() => {
    registerVoiceCommands("game-create-source", [{ id: "game-use-own-candles", run: () => setSource("own") }, { id: "game-use-real-market", run: () => setSource("market") },
      { id: "game-make-live", run: () => setR(p => ({ ...p, kind: "live", duration: p.duration || "30" })) },
      { id: "game-make-algo", run: () => setR(p => ({ ...p, kind: "algo", race_on: false, restrict: { ...p.restrict, algo_tries: p.restrict.algo_tries || 3 } })) }]);
    registerVoiceFunctions("game-create-race", [{
      name: "game_race",
      signature: "game_race(target, winners?, metric?: net_pnl|return_pct|best_trade|most_tp|most_trades|win_rate|profit_factor) makes the new game a race with no time limit: the first `winners` players to reach the target win",
      run: a => {
        const metric = ["net_pnl", "return_pct", "best_trade", "most_tp", "most_trades", "win_rate", "profit_factor"].includes(String(a.metric)) ? String(a.metric) : "net_pnl";
        setR(p => ({ ...p, kind: "trade", race_on: true, duration: "", race_metric: metric, race_target: String(Number(a.target) || 500), race_winners: String(Math.max(1, Number(a.winners) || 1)) }));
        return `A race to ${a.target}: the first ${Math.max(1, Number(a.winners) || 1)} to get there win`;
      },
    }]);
    return () => { registerVoiceCommands("game-create-source", null); registerVoiceFunctions("game-create-race", null); };
  }, []);
  const ok = own ? !!custom : isVantageSymbol(symbol) && !!vantageInterval(interval);
  useEscapeClose(onCancel);
  const create = async () => {
    setBusy(true); setError(null);
    try {
      const label = own && custom ? (INTERVAL_CHOICES.find(c => c[0] === custom.interval)?.[1] ?? custom.interval) : "";
      const body = own && custom
        ? { ...rulesBody(r), symbol: "GAMEDATA.NEW", interval: custom.interval, interval_label: label, start_time: custom.rows[custom.startIndex][0], end_time: r.kind === "algo" ? custom.rows[custom.rows.length - 1][0] : null,
            ...(custom.ticks ? { custom_ticks: custom.ticks } : { custom_bars: custom.rows }) }
        : rulesBody(r);
      if (extra.length) (body as any).charts = extra;
      const g = await gamesApi<Game>(uid, "", { method: "POST", body });
      onCreated(g.token);
    } catch (e: any) { setError(e?.message || "Couldn't make the game"); } finally { setBusy(false); }
  };
  return (
    <div className="tpg" style={S.wrap} data-name="game-create">
      <style>{GAMES_CSS}</style>
      <div style={S.head}>
        <button type="button" style={{ ...S.btn2, padding: "2px 8px" }} onClick={onCancel} aria-label="Back">←</button>
        <b style={{ flex: 1, fontSize: 15 }}>New trading game</b>
      </div>
      <div style={S.body}>
        {/* (only charts whose prices the site keeps: the server checks every trade against them) */}
        <label style={{ ...S.label, marginTop: 0 }}>Chart data</label>
        <div style={{ display: "flex", gap: 6 }} data-name="game-source">
          {([["market", "📈 A real market"], ["own", "🎨 My own candles"]] as const).map(([k, t]) => (
            <button key={k} type="button" onClick={() => setSource(k)} aria-pressed={source === k} data-name={`game-source-${k}`}
              style={{ flex: 1, padding: "6px 0", borderRadius: 6, cursor: "pointer", fontSize: 12,
                background: source === k ? "var(--tv-sub-text, #d1d4dc)" : "transparent", color: source === k ? "var(--tv-sub-bg, #1e222d)" : "inherit", border: `1px solid ${source === k ? "transparent" : "var(--tv-sub-border, #434651)"}` }}>{t}</button>
          ))}
        </div>
        {own && <CustomCandles uid={uid} interval={interval} value={custom} onChange={setCustom} />}
        <MoreCharts extra={extra} setExtra={setExtra} r={r} set={p => setR(prev => ({ ...prev, ...p }))} live={r.kind === "live"} />
        {!own && !ok && <div style={{ ...S.err, marginTop: 0 }} data-name="game-chart-unsupported">Games are played on charts whose prices the site keeps, so every trade can be checked: gold, silver, EUR/USD, GBP/USD, USD/JPY, USD/CHF, USD/CAD, AUD/USD, NIFTY 50, BANK NIFTY. Open one of them (any timeframe) to make a game.</div>}
        <div data-name="game-templates">
          <label style={{ ...S.label, marginTop: 0 }}>Start from a game type (then change anything)</label>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            {GAME_TEMPLATES.map(t => (
              <button key={t.id} type="button" data-name={`game-template-${t.id}`} title={t.blurb}
                onClick={() => { setTemplate(t.id); setR(prev => ({ ...prev, ...t.apply(prev) })); }}
                style={{ textAlign: "left", padding: "6px 8px", borderRadius: 6, cursor: "pointer", fontSize: 12,
                  background: template === t.id ? "var(--tv-sub-text, #d1d4dc)" : "transparent", color: template === t.id ? "var(--tv-sub-bg, #1e222d)" : "inherit", border: `1px solid ${template === t.id ? "transparent" : "var(--tv-sub-border, #434651)"}` }}>
                <div style={{ fontWeight: 600 }}>{t.icon} {t.title}</div>
                <div style={{ ...S.muted, fontSize: 11 }}>{t.blurb}</div>
              </button>
            ))}
          </div>
        </div>
        <RulesForm r={r} set={p => setR(prev => ({ ...prev, ...p }))} custom={own} />
        {error && <div style={S.err}>{error}</div>}
        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button type="button" style={{ ...S.btn, opacity: ok ? 1 : .5 }} disabled={busy || !ok} onClick={create} data-name="game-create-submit">{busy ? "Making…" : "Make the game"}</button>
          <button type="button" style={S.btn2} onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

// ---- an open game
function GameView({ uid, token, onBack }: { uid: string; token: string; onBack: () => void }) {
  const [g, setG] = useState<Game | null>(null);
  const [preview, setPreview] = useState<GamePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"board" | "live" | "people" | "rules">("board");
  const [copied, setCopied] = useState(false);
  const play = useGamePlay();

  const load = useCallback(() => {
    gamesApi<Game | GamePreview>(uid, `${encodeURIComponent(token)}/`).then(x => {
      if ((x as GamePreview).preview) { setPreview(x as GamePreview); setG(null); } else { setG(x as Game); setPreview(null); }
      setError(null);
    }).catch(e => setError(e?.message || "Couldn't open the game"));
  }, [uid, token]);
  useEffect(() => {
    load();
    // (the Live tab refreshes faster: players report every 3 seconds)
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, tab === "live" ? 2000 : POLL_MS);
    return () => clearInterval(t);
  }, [load, tab]);
  // The end: the winners, once (for everyone in the game)
  useEffect(() => { if (g && !(g as any).preview && (g as Game).me && g.status === "finished") announceWinnersOnce(g as Game); }, [g]);
  // Voice: "enter the waiting zone" (a game not started yet, for its players)
  useEffect(() => {
    if (!g || (g as any).preview || g.status !== "lobby" || !(g as Game).me?.plays) return;
    const t = g.token;
    registerVoiceCommands("game-lobby", [{ id: "game-enter-waiting-zone", run: () => { gameLobby.set(t); } }]);
    return () => registerVoiceCommands("game-lobby", null);
  }, [g]);
  // Voice: "show the winners" (a finished game open in the panel)
  useEffect(() => {
    if (!g || (g as any).preview || g.status !== "finished") return;
    const game = g as Game;
    registerVoiceCommands("game-view", [{ id: "game-show-winners", run: () => { showGameStage({ kind: "winners", game }); } }]);
    return () => registerVoiceCommands("game-view", null);
  }, [g]);
  // While this tab plays it, the player's reports bring the newest state
  useEffect(() => { if (play.game?.token === token) setG(play.game); }, [play.game, token]);
  // Voice: "run this game again" (the button asks first)
  const canRerun = g?.status === "finished" && (g?.me?.role === "owner" || g?.me?.role === "admin");
  useEffect(() => {
    if (!canRerun) return;
    registerVoiceCommands("game-rerun", [{ id: "game-run-again", run: () => (document.querySelector('[data-name="game-rerun"]') as HTMLButtonElement | null)?.click() }]);
    return () => registerVoiceCommands("game-rerun", null);
  }, [canRerun]);

  const act = async (path: string, init?: { method?: string; body?: any }) => {
    try {
      const r = await gamesApi<any>(uid, `${encodeURIComponent(token)}/${path}`, init);
      if (r?.game) setG(r.game); else if (r?.token) setG(r);
      return r;
    } catch (e: any) { setError(e?.message || "Couldn't do it"); return null; }
  };

  if (!g && preview) return <Preview p={preview} onBack={onBack} error={error} onJoin={async () => {
    try { setG(await gamesApi<Game>(uid, `${encodeURIComponent(token)}/join/`, { method: "POST", body: {} })); setPreview(null); }
    catch (e: any) { setError(e?.message || "Couldn't join"); }
  }} />;
  if (!g) return (
    <div className="tpg" style={S.wrap}><div style={S.head}><button type="button" style={{ ...S.btn2, padding: "2px 8px" }} onClick={onBack} aria-label="Back">←</button><b>Trading game</b></div>
      <div style={S.body}>{error ? <div style={S.err} data-name="game-error">{error}</div> : <div style={S.muted}>Opening…</div>}</div></div>
  );
  const me = g.me;
  const perms = me?.perms;
  const playingHere = play.game?.token === g.token && (play.phase === "playing" || play.phase === "starting" || play.phase === "waiting");
  const isAlgo = g.kind === "algo";
  const canPlay = !isAlgo && g.status === "running" && !!me?.plays && !me.done && !playingHere;
  const copy = () => { navigator.clipboard?.writeText(gameLink(g.token)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); };
  const rules = [
    `${g.symbol} · ${g.interval_label || g.interval} from ${fmtTime(g.start_time)}${g.end_time ? ` to ${fmtTime(g.end_time)}` : ""}`,
    `$${g.starting_balance.toLocaleString()} each${g.duration_minutes ? ` · ${g.duration_minutes} min to play` : ""}`,
    `Winner: ${g.scoring_label}${g.mode === "team" ? ` (teams, ${g.team_scoring === "sum" ? "total" : g.team_scoring === "best" ? "best player" : "average"})` : ""}`,
    [g.min_trades ? `at least ${g.min_trades} trade${g.min_trades === 1 ? "" : "s"}` : "", g.max_trades ? `at most ${g.max_trades} trades` : "", g.max_qty ? `size up to ${g.max_qty}` : "", g.require_sl ? "stop-loss required" : ""].filter(Boolean).join(" · "),
  ].filter(Boolean);

  return (
    <div className="tpg" style={S.wrap} data-name="game-view">
      <style>{GAMES_CSS}</style>
      <div style={S.head}>
        <button type="button" style={{ ...S.btn2, padding: "2px 8px" }} onClick={onBack} aria-label="Back">←</button>
        <b style={{ flex: 1, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.name}</b>
        <span data-name="game-status" className={`tpg-pill ${g.status}`}>{STATUS_TEXT[g.status]}</span>
      </div>
      <div style={S.body}>
        {g.prize && <div data-name="game-prize-show" style={{ margin: "0 0 8px", padding: "6px 10px", borderRadius: 6, background: "rgba(255,193,7,.12)", color: "#ffb300" }}>🏆 {g.prize}</div>}
        {g.description && <div style={{ whiteSpace: "pre-wrap", margin: "0 0 8px" }}>{g.description}</div>}
        <div className="tpg-facts" data-name="game-facts">
          <div><b>Chart{gameCharts(g).length > 1 ? "s" : ""}</b>{gameCharts(g).map(chartLabel).join(", ")}{g.restrict?.multi_chart ? " (trade several)" : ""}{g.restrict?.sim ? " · ⚡ simulated live" : ""}</div>
          <div><b>Balance</b>${g.starting_balance.toLocaleString()}</div>
          <div><b>Time</b>{g.duration_minutes ? `${g.duration_minutes} min` : "No limit"}</div>
          <div><b>Mode</b>{g.kind === "live" ? "📡 Live market · " : g.kind === "algo" ? "🤖 Algo · " : ""}{g.mode === "team" ? "Teams" : "Solo"}{g.restrict?.strict ? " · 🔒 strict" : ""}{g.restrict?.camera ? " · 📷" : ""}</div>
          <div style={{ gridColumn: "1 / -1" }}><b>Winner</b>{g.scoring_label}</div>
        </div>
        {rules.slice(3).map((t, i) => <div key={i} style={S.muted}>{t}</div>)}
        <div style={{ ...S.muted, marginTop: 4 }}>Organised by {g.owner_name}{me ? ` · you're ${me.role === "owner" && me.plays ? "the organiser and a player" : ROLE_TEXT[me.role].toLowerCase()}${me.team ? ` in ${me.team}` : ""}` : ""}</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "12px 0" }}>
          {canPlay && gameCharts(g).length > 1 && <TvSelect style={{ ...S.input, width: "auto", margin: 0 }} data-name="game-pick-chart" aria-label="Your chart"
            defaultValue={String(pickedChart(g).n)} onChange={e => pickChart(g.token, Number(e.target.value))}>
            {gameCharts(g).map(c => <option key={c.n} value={c.n}>{chartLabel(c)}</option>)}
          </TvSelect>}
          {canPlay && <button type="button" style={{ ...S.btn, background: "#089981" }} data-name="game-play" onClick={() => window.dispatchEvent(new CustomEvent(PLAY_GAME_EVENT, { detail: { token: g.token } }))}>{me?.started ? "Carry on playing" : "Play"}</button>}
          {playingHere && <span style={{ ...S.muted, alignSelf: "center" }}>Playing on this chart</span>}
          {perms?.start && g.status === "lobby" && <button type="button" style={S.btn} data-name="game-start" onClick={() => act("start/", { method: "POST", body: {} })}>Start the game</button>}
          {perms?.start && g.status === "running" && <button type="button" style={{ ...S.btn2, color: "#F23645" }} data-name="game-end" onClick={() => { if (window.confirm("End the game for everyone now?")) act("start/", { method: "POST", body: { action: "end" } }); }}>End the game</button>}
          {g.mode === "team" && me?.plays && me.team && <button type="button" style={S.btn2} data-name="game-team-room" title="Your team's private room: group chat, voice and a shared chart with everyone's cursor and drawings live"
            onClick={() => { openTeamRoom(uid, g.token).catch(e => window.alert(e?.message || "Couldn't open the team room")); }}>👥 Team room{g.team_room ? "" : " (open)"}</button>}
          <button type="button" style={S.btn2} onClick={copy} data-name="game-copy-link">{copied ? "Link copied" : "Copy link"}</button>
        </div>
        {g.status === "lobby" && me?.plays && <>
          <button type="button" style={{ ...S.btn, background: "#089981", marginBottom: 6 }} data-name="game-enter-lobby" onClick={() => gameLobby.set(g.token)}>Enter the waiting zone</button>
          <div style={S.muted}>Wait there with the other players: the game opens by itself when the organiser starts it.</div>
        </>}
        {g.status === "finished" && <button type="button" style={{ ...S.btn2, marginBottom: 8 }} data-name="game-show-winners" onClick={() => showGameStage({ kind: "winners", game: g })}>🏆 Show the winners</button>}
        {me?.disqualified && <div style={S.err}>Disqualified: {me.disqualified}</div>}
        {isAlgo && g.status === "running" && me?.plays && !me.done && !me.disqualified && <AlgoSubmit uid={uid} g={g} onDone={ng => ng && setG(ng)} />}
        {isAlgo && perms?.manage && g.status !== "lobby" && <AlgoVerify uid={uid} g={g} onDone={() => { act(""); }} />}
        {error && <div style={S.err}>{error}</div>}
        <div className="tpg-tabs" role="tablist">
          {(["board", ...(perms?.manage || (perms as any)?.watch || (g.players_see_live && !g.ranks_hidden) ? ["live"] as const : []), "people", ...(perms?.settings ? ["rules"] as const : [])] as const).map(t => (
            <button key={t} type="button" role="tab" aria-selected={tab === t} data-name={`game-tab-${t}`} onClick={() => setTab(t)}>
              {t === "board" ? "🏆 Board" : t === "live" ? "🔴 Live" : t === "people" ? `👥 ${g.member_count}` : "⚙️ Rules"}
            </button>
          ))}
        </div>
        {tab === "board" && <Leaderboard g={g} uid={uid} />}
        {tab === "live" && (perms?.manage || (perms as any)?.watch || (g.players_see_live && !g.ranks_hidden)) && <LiveView g={g} uid={uid} />}
        {tab === "people" && <People g={g} uid={uid} act={act} />}
        {tab === "rules" && perms?.settings && <EditRules g={g} act={act} />}
        {g.status === "finished" && (me?.role === "owner" || me?.role === "admin") && (
          <button type="button" style={{ ...S.btn, marginTop: 18, marginRight: 8 }} data-name="game-rerun"
            title="A fresh copy of this game's settings under a new link: its admins, controllers and editors stay, players are added anew"
            onClick={async () => {
              if (!window.confirm(`Run "${g.name}" again with new players? It gets a new link; the old link keeps showing this finished game.`)) return;
              const r = await gamesApi<any>(uid, `${encodeURIComponent(token)}/rerun/`, { method: "POST", body: {} }).catch((e: any) => { setError(e?.message || "Couldn't run it again"); return null; });
              if (r?.token) window.dispatchEvent(new CustomEvent("tv:game-open", { detail: { token: r.token } }));
            }}>↻ Run it again</button>
        )}
        {me?.role === "owner" && (
          <button type="button" style={{ ...S.btn2, color: "#F23645", marginTop: 18 }} onClick={async () => {
            if (!window.confirm(`Delete "${g.name}" and its results for everyone? This can't be undone.`)) return;
            if ((await act("", { method: "DELETE" })) !== null) onBack();
          }}>Delete the game</button>
        )}
        {me && me.role !== "owner" && g.status !== "running" && (
          <button type="button" style={{ ...S.btn2, marginTop: 18 }} onClick={async () => { if ((await act(`members/${encodeURIComponent(uid)}/`, { method: "DELETE" })) !== null) onBack(); }}>Leave the game</button>
        )}
      </div>
    </div>
  );
}

function Leaderboard({ g, uid }: { g: Game; uid: string }) {
  const cell: React.CSSProperties = { padding: "5px 4px", textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };
  const money = (v?: number) => formatScore("net_pnl", v ?? 0);
  return (
    <div data-name="game-leaderboard">
      {g.ranks_hidden && <div style={{ ...S.muted, marginBottom: 8 }}>The leaderboard shows at the end. Here are your own numbers.</div>}
      {g.mode === "team" && g.teams.length > 0 && <>
        <div style={{ fontWeight: 600, margin: "4px 0" }}>Teams</div>
        <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: 12 }}><tbody>
          {g.teams.map(t => (
            <tr key={t.team} style={{ borderTop: "1px solid var(--tv-sub-border, #434651)" }}>
              <td style={{ padding: "5px 4px", width: 24 }}>{t.rank === 1 && g.status === "finished" ? "🏆" : t.rank ?? "–"}</td>
              <td style={{ padding: "5px 4px" }}>{t.team}<div style={S.muted}>{t.counted}/{t.players} ranked</div></td>
              <td style={cell}>{formatScore(g.score_kind, t.score)}</td>
            </tr>
          ))}
        </tbody></table>
      </>}
      {!g.leaderboard.length ? <div style={S.muted}>No players yet.</div> : (
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr style={S.muted}><th style={{ textAlign: "left", padding: 4 }}>#</th><th style={{ textAlign: "left", padding: 4 }}>Player</th><th style={{ ...cell, fontWeight: 400 }}>Score</th><th style={{ ...cell, fontWeight: 400 }}>P&amp;L</th><th style={{ ...cell, fontWeight: 400 }}>Trades</th><th style={{ ...cell, fontWeight: 400 }} title="Stop-losses hit">SL</th><th style={{ ...cell, fontWeight: 400 }} title={g.race?.metric ? "Time to reach the goal, from their start" : "Time played"}>Time</th></tr></thead>
          <tbody>
            {g.leaderboard.map(r => {
              const s = r.stats || {};
              return (
                <tr key={r.uid} data-name="game-row" style={{ borderTop: "1px solid var(--tv-sub-border, #434651)", background: r.uid === uid ? "var(--tv-sub-hover, #2a2e39)" : undefined }}>
                  <td style={{ padding: "5px 4px" }}>{r.rank === 1 && g.status === "finished" ? "🏆" : r.rank ?? "–"}</td>
                  <td style={{ padding: "5px 4px" }}>
                    <PlayerName r={r as any} token={g.token} />{r.team ? <span style={S.muted}> · {r.team}</span> : null}
                    <div style={S.muted}>{r.ranked ? (r.done ? "Finished" : r.playing ? "Playing" : "") : r.reason}</div>
                  </td>
                  <td style={cell}>{r.ranked ? formatScore(g.score_kind, r.score) : "–"}</td>
                  <td style={{ ...cell, color: (s.net ?? 0) >= 0 ? "#089981" : "#F23645" }}>{money(s.net)}</td>
                  <td style={cell}>{s.trades ?? 0}{s.trades ? <div style={S.muted}>{Math.round(((s.wins ?? 0) / s.trades) * 100)}% won</div> : null}</td>
                  <td style={cell}>{s.sl_hits ?? 0}</td>
                  <td style={cell} data-name="game-row-time">{fmtTook((r as any).took_s)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---- before joining: what the organiser lets people see
function Preview({ p, onBack, onJoin, error }: { p: GamePreview; onBack: () => void; onJoin: () => void; error: string | null }) {
  const [busy, setBusy] = useState(false);
  const lines: string[] = [];
  if (p.symbol) lines.push(`Chart: ${p.symbol} · ${p.interval_label || p.interval}`);
  if (p.start_time) lines.push(`From ${fmtTime(p.start_time)}${p.end_time ? ` to ${fmtTime(p.end_time)}` : ""}`);
  if (p.shown?.time_limit) lines.push(p.duration_minutes ? `${p.duration_minutes} minutes to play` : "No time limit");
  if (p.starting_balance) lines.push(`Starting balance $${p.starting_balance.toLocaleString()}`);
  if (p.mode) lines.push(p.mode === "team" ? `In teams (a team scores by its players' ${p.team_scoring === "sum" ? "total" : p.team_scoring === "best" ? "best" : "average"})` : "Individual");
  if (p.shown?.limits) {
    const l = [p.min_trades ? `at least ${p.min_trades} trade${p.min_trades === 1 ? "" : "s"}` : "", p.max_trades ? `at most ${p.max_trades} trades` : "", p.max_qty ? `size up to ${p.max_qty}` : "", p.require_sl ? "a stop-loss on every position" : "", p.hide_ranks ? "leaderboard shown at the end" : ""].filter(Boolean);
    if (l.length) lines.push(`Rules: ${l.join(", ")}`);
  }
  return (
    <div className="tpg" style={S.wrap} data-name="game-preview">
      <style>{GAMES_CSS}</style>
      <div style={S.head}>
        <button type="button" style={{ ...S.btn2, padding: "2px 8px" }} onClick={onBack} aria-label="Back">←</button>
        <b style={{ flex: 1, fontSize: 15 }}>{p.name}</b>
        <span style={{ ...S.muted, color: p.status === "running" ? "#089981" : undefined }}>{STATUS_TEXT[p.status]}</span>
      </div>
      <div style={S.body}>
        {p.owner_name && <div style={S.muted}>Organised by {p.owner_name}</div>}
        {p.prize && <div style={{ margin: "10px 0", padding: "8px 10px", borderRadius: 6, background: "rgba(255,193,7,.12)", color: "#ffb300" }}>🏆 Prize: {p.prize}</div>}
        {p.description && <div style={{ whiteSpace: "pre-wrap", margin: "10px 0" }}>{p.description}</div>}
        {p.scoring_label && <div style={{ margin: "10px 0" }}><b>Winner:</b> {p.scoring_label}{p.combine === "points" ? " (weighted points)" : (p.criteria?.length ?? 0) > 1 ? " (in this order)" : ""}</div>}
        {lines.map((t, i) => <div key={i} style={{ margin: "3px 0" }}>{t}</div>)}
        {p.players != null && <div style={{ ...S.muted, marginTop: 8 }}>{p.players} player{p.players === 1 ? "" : "s"} so far{p.player_names?.length ? `: ${p.player_names.join(", ")}` : ""}</div>}
        {error && <div style={S.err}>{error}</div>}
        {p.can_join
          ? <button type="button" style={{ ...S.btn, marginTop: 14 }} disabled={busy} data-name="game-join" onClick={async () => { setBusy(true); await onJoin(); setBusy(false); }}>{busy ? "Joining…" : "Join as a player"}</button>
          : <div style={{ ...S.err, marginTop: 14 }}>{p.join_error}</div>}
      </div>
    </div>
  );
}

// A player's connection, for the organiser: their browser reports every 3 s, so no report for a while
// means the internet (or the page) went; and how often / how long it was gone
function Connection({ live, done }: { live: any; done: boolean }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 2000); return () => clearInterval(t); }, []);
  if (!live?.seen) return null;
  const gone = Math.round(Date.now() / 1000 - live.seen);
  const a = live.away || {};
  return (
    <div data-name="game-live-connection" style={{ fontSize: 12 }}>
      {!done && (gone > 12
        ? <span style={{ color: "#F23645" }}>📡 No connection for {gone >= 120 ? `${Math.round(gone / 60)} min` : `${gone}s`}</span>
        : <span style={{ color: "#089981" }}>● Online</span>)}
      {a.offline > 0 && <span style={{ color: "#f7a600" }}> · lost the internet {a.offline}× ({a.offline_seconds || 0}s)</span>}
      {a.fs_out > 0 && <span style={{ color: "#F23645" }}> · left full screen</span>}
    </div>
  );
}

// ---- the organiser's live view: every player as they trade
function LiveView({ g, uid }: { g: Game; uid: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const [review, setReview] = useState<string | null>(null);
  const players = g.leaderboard;
  const now = Date.now() + (new Date(g.server_now).getTime() - Date.now());
  const span = (g.end_time ?? 0) - g.start_time;
  const num = (v?: number, d = 2) => (v == null ? "–" : v.toLocaleString(undefined, { maximumFractionDigits: d }));
  const money = (v?: number) => formatScore("net_pnl", v ?? 0);
  const pnlColor = (v?: number) => ((v ?? 0) >= 0 ? "#089981" : "#F23645");
  if (!players.length) return <div style={S.muted}>No players yet.</div>;
  const playing = players.filter(p => p.playing).length, done = players.filter(p => p.done).length;
  return (
    <div data-name="game-live">
      {g.restrict?.camera && (g.me?.perms.manage || g.restrict.camera_share) && <div style={{ marginBottom: 10 }}><b style={{ fontSize: 12 }}>📷 Cameras</b><CameraGrid uid={uid} token={g.token} manage={!!g.me?.perms.manage} /></div>}
      <div style={{ ...S.muted, marginBottom: 8 }}>{playing} playing · {done} finished · {players.length - playing - done} not started. Updates every few seconds.</div>
      {players.map(p => {
        const s = p.stats || {};
        const seen = p.updated_at ? now - new Date(p.updated_at).getTime() : null;
        const online = p.playing && seen !== null && seen < 15000;
        const pct = s.bar_time && span > 0 ? Math.max(0, Math.min(100, ((s.bar_time - g.start_time) / span) * 100)) : null;
        const pos = p.live?.positions || [], trades = p.live?.trades || [];
        return (
          <div key={p.uid} data-name="game-live-player" style={{ ...S.card, cursor: "default" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span title={online ? "Trading now" : p.done ? "Finished" : p.playing ? "Not seen for a while" : "Not started"}
                style={{ width: 8, height: 8, borderRadius: 4, flex: "none", background: online ? "#089981" : p.done ? "#787b86" : p.playing ? "#ff9800" : "transparent", border: "1px solid #787b86" }} />
              <b style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.rank ? `${p.rank}. ` : ""}{p.name}{p.team ? <span style={S.muted}> · {p.team}</span> : null}</b>
              <span style={{ fontWeight: 700, color: pnlColor((s.equity ?? g.starting_balance) - g.starting_balance), fontVariantNumeric: "tabular-nums" }}>{money((s.equity ?? g.starting_balance) - g.starting_balance)}</span>
            </div>
            <div style={S.muted}>
              {!p.updated_at ? "Not started" : <>
                Equity {money(s.equity)} · open {money(s.open_pnl)} · closed {money(s.net)}<br />
                {s.trades ?? 0} trades{s.trades ? ` (${Math.round(((s.wins ?? 0) / s.trades) * 100)}% won)` : ""} · SL hit {s.sl_hits ?? 0} · TP hit {s.tp_hits ?? 0} · drawdown {money(s.max_dd)}<br />
                {s.bar_time ? `Chart at ${fmtTime(s.bar_time)}` : ""}{seen !== null && !p.done ? ` · ${seen < 5000 ? "just now" : `${Math.round(seen / 1000)}s ago`}` : ""}{p.done ? " · finished" : ""}{!p.ranked && p.reason !== "Not started" ? ` · ${p.reason}` : ""}
              </>}
              {g.me?.perms.manage && <Connection live={p.live as any} done={!!(p as any).done || g.status === "finished"} />}
              {g.me?.perms.manage && g.restrict?.camera && <div>
                <button type="button" data-name="game-camera-review-open" onClick={() => setReview(v => (v === p.uid ? null : p.uid))} style={{ background: "none", border: "none", color: "#2962ff", cursor: "pointer", padding: 0, fontSize: 12 }}>📷 {review === p.uid ? "Hide" : "Camera flags, snapshots and recording"}</button>
                {review === p.uid && <CameraReview uid={uid} token={g.token} member={p.uid} />}
              </div>}
              {g.me?.perms.manage && (p.live as any)?.away && ((p.live as any).away.count > 0 || (p.live as any).away.tabs > 0) && (
                <div data-name="game-live-away" style={{ color: "#f7a600" }}>⚠ Left the game window {(p.live as any).away.count}× ({(p.live as any).away.seconds}s){(p.live as any).away.tabs ? ` · opened ${(p.live as any).away.tabs} other TradePilot tab${(p.live as any).away.tabs > 1 ? "s" : ""}` : ""}</div>
              )}
            </div>
            {pct !== null && (
              <div title={`${pct.toFixed(0)}% of the game's chart played`} style={{ height: 4, borderRadius: 2, background: "rgba(120,123,134,.25)", marginTop: 6 }}>
                <div style={{ width: `${pct}%`, height: "100%", borderRadius: 2, background: "#2962ff" }} />
              </div>
            )}
            {p.playing && g.me?.perms.manage && (
              <a href={watchLink(g.token, p.uid)} target="_blank" rel="noopener" data-name="game-watch"
                style={{ ...S.btn, display: "inline-block", padding: "2px 10px", fontSize: 12, marginTop: 6, marginRight: 6, textDecoration: "none" }}>👁 Watch their chart</a>
            )}
            {(pos.length > 0 || trades.length > 0) && (
              <button type="button" style={{ ...S.btn2, padding: "2px 8px", fontSize: 12, marginTop: 6 }} onClick={() => setOpen(open === p.uid ? null : p.uid)}>
                {open === p.uid ? "Hide" : `${pos.length} open · ${trades.length} recent trades`}
              </button>
            )}
            {open === p.uid && (
              <div style={{ marginTop: 6, fontSize: 12 }}>
                {pos.length > 0 && <>
                  <div style={{ fontWeight: 600, margin: "4px 0" }}>Open positions</div>
                  {pos.map((x, i) => (
                    <div key={i} style={{ display: "flex", gap: 6, padding: "2px 0" }}>
                      <span style={{ color: x.side === "buy" ? "#2962ff" : "#F23645", width: 32 }}>{x.side === "buy" ? "Long" : "Short"}</span>
                      <span style={{ flex: 1 }}>{num(x.qty)} @ {num(x.entry, 5)}<span style={S.muted}> SL {x.sl != null ? num(x.sl, 5) : "none"} · TP {x.tp != null ? num(x.tp, 5) : "none"}</span></span>
                      <span style={{ color: pnlColor(x.pnl) }}>{money(x.pnl)}</span>
                    </div>
                  ))}
                </>}
                {trades.length > 0 && <>
                  <div style={{ fontWeight: 600, margin: "6px 0 4px" }}>Recent trades</div>
                  {trades.map((x, i) => (
                    <div key={i} style={{ display: "flex", gap: 6, padding: "2px 0" }}>
                      <span style={{ color: x.side === "buy" ? "#2962ff" : "#F23645", width: 32 }}>{x.side === "buy" ? "Long" : "Short"}</span>
                      <span style={{ flex: 1 }}>{num(x.entry, 5)} → {num(x.exit, 5)}<span style={S.muted}> {x.how === "sl" ? "stop-loss" : x.how === "tp" ? "take-profit" : "closed"}</span></span>
                      <span style={{ color: pnlColor(x.pnl) }}>{money(x.pnl)}</span>
                    </div>
                  ))}
                </>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function People({ g, uid, act }: { g: Game; uid: string; act: (path: string, init?: { method?: string; body?: any }) => Promise<any> }) {
  const perms = g.me?.perms;
  const isOwner = g.me?.role === "owner";
  const [emails, setEmails] = useState("");
  const [role, setRole] = useState<GameRole>("player");
  const [team, setTeam] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const add = async () => {
    const people = emails.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
    if (!people.length) return;
    const r = await act("members/", { method: "POST", body: { people, role, team } });
    if (!r) return;
    setEmails("");
    setResult([r.added.length ? `Added ${r.added.join(", ")}` : "", ...r.errors.map((e: any) => `${e.query}: ${e.error}`)].filter(Boolean).join(". "));
  };
  const patch = (m: GameMember, body: any) => act(`members/${encodeURIComponent(m.uid)}/`, { method: "PATCH", body });
  const teams = useMemo(() => Array.from(new Set([...g.teams_list, "Team A", "Team B"])), [g.teams_list]);
  const boss = g.me?.role === "owner" || g.me?.role === "admin";
  const [only, setOnly] = useState<string | null>(null);
  const roleOptions = (verb: boolean) => [
    ["player", verb ? "As players" : "Player"], ["spectator", verb ? "As viewers" : "Viewer"], ["editor", verb ? "As editors (don't play)" : "Editor"],
    ...(boss ? [["controller", verb ? "As controllers (don't play)" : "Controller"]] : []), ...(isOwner ? [["admin", verb ? "As admins (don't play)" : "Admin"]] : []),
  ].map(([v, t]) => <option key={v} value={v}>{t}</option>);
  // Voice: "make Ann an admin", "add ben@x.com as an editor" (a big change, so the assistant asks first)
  const live = useRef({ g, add: act, patch });
  live.current = { g, add: act, patch };
  useEffect(() => {
    const ROLE_WORDS: Record<string, GameRole> = { admin: "admin", controller: "controller", editor: "editor", player: "player", viewer: "spectator", spectator: "spectator" };
    registerVoiceFunctions("game-people", [{
      name: "game_set_role",
      signature: "game_set_role(person, role) gives someone in the open trading game a role, or adds them by email: role is admin, controller, editor, player or viewer",
      confirm: a => `Make ${a.person} ${a.role === "admin" ? "an admin" : `a ${a.role}`} in this game?`,
      run: async a => {
        const role = ROLE_WORDS[String(a.role || "").toLowerCase()];
        const who = String(a.person || "").trim();
        if (!role) throw new Error("Which role: admin, controller, editor, player or viewer?");
        if (!who) throw new Error("Who should get the role?");
        const { g: cur, add: post, patch: set } = live.current;
        const m = cur.members.find((x: GameMember) => x.email.toLowerCase() === who.toLowerCase() || x.name.toLowerCase().includes(who.toLowerCase()));
        if (m) { if ((await set(m, { role })) === null) throw new Error("That role change wasn't allowed"); return `${m.name} is now ${ROLE_TEXT[role].toLowerCase()}`; }
        if (!who.includes("@")) throw new Error(`No one called ${who} is in this game. What's their email?`);
        const r = await post("members/", { method: "POST", body: { people: [who], role } });
        if (!r) throw new Error("Couldn't add them");
        return r.added.length ? `Added ${r.added[0]} as ${ROLE_TEXT[role].toLowerCase()}` : (r.errors[0]?.error || "Couldn't add them");
      },
    }]);
    return () => registerVoiceFunctions("game-people", null);
  }, []);
  return (
    <div data-name="game-people">
      {perms?.invite && (
        <div style={{ marginBottom: 12 }}>
          <label style={S.label}>Add people by email</label>
          <input style={S.input} value={emails} placeholder="name@example.com, …" onChange={e => setEmails(e.target.value)} onKeyDown={e => { if (e.key === "Enter") add(); }} data-name="game-add-emails" />
          <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
            <TvSelect style={S.input} value={role} onChange={e => setRole(e.target.value as GameRole)} data-name="game-add-role">
              {roleOptions(true)}
            </TvSelect>
            {g.mode === "team" && role === "player" && <input style={S.input} list="game-teams" value={team} placeholder="Team" onChange={e => setTeam(e.target.value)} />}
            <button type="button" style={S.btn} onClick={add} data-name="game-add">Add</button>
          </div>
          {result && <div style={{ ...S.muted, marginTop: 6 }}>{result}</div>}
          <div style={{ ...S.muted, marginTop: 6 }}>{g.link_access === "join" ? "Or share the link: anyone who opens it joins as a player." : "Only people you add can join."}</div>
        </div>
      )}
      <datalist id="game-teams">{teams.map(t => <option key={t} value={t} />)}</datalist>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "4px 0 8px" }} data-name="game-role-chips">
        {[{ key: null as string | null, label: "All", color: "", hint: "Everyone" }, ...ROLE_CHIPS].map(c => {
          const n = c.key ? g.members.filter(m => chipOf(m) === c.key).length : g.members.length;
          const on = only === c.key;
          return (
            <button key={c.label} type="button" title={c.hint} onClick={() => setOnly(c.key)} data-name={`game-role-chip-${c.key || "all"}`}
              style={{ display: "flex", alignItems: "center", gap: 5, padding: "3px 10px", borderRadius: 14, fontSize: 12, cursor: "pointer",
                border: `1px solid ${on ? "transparent" : "var(--tv-sub-border, #434651)"}`, background: on ? "var(--tv-color-text, #d1d4dc)" : "transparent",
                color: on ? "var(--tv-color-bg, #131722)" : n ? "inherit" : "#787b86" }}>
              {c.color && <span style={{ width: 8, height: 8, borderRadius: 4, background: c.color, opacity: n ? 1 : 0.4 }} />}{c.label}{c.key && n ? ` ${n}` : ""}
            </button>
          );
        })}
      </div>
      {g.members.filter(m => !only || chipOf(m) === only).map(m => {
        const chip = ROLE_CHIPS.find(c => c.key === chipOf(m));
        const canRole = m.role !== "owner" && (perms?.invite || perms?.remove) && (isOwner || (m.role !== "admin" && (boss || m.role !== "controller")));
        return (
          <div key={m.uid} data-name="game-member" style={{ padding: "8px 0", borderTop: "1px solid var(--tv-sub-border, #434651)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{m.name}{m.uid === uid ? " (you)" : ""}</div>
                <div style={S.muted}>{chip && <span style={{ display: "inline-block", width: 7, height: 7, borderRadius: 4, background: chip.color, marginRight: 5 }} />}{m.role === "owner" && m.plays ? "Organiser, playing" : ROLE_TEXT[m.role]}{m.started ? (m.done ? " · finished" : " · playing") : ""}{m.disqualified ? ` · disqualified (${m.disqualified})` : ""}</div>
              </div>
              {canRole ? (
                <TvSelect style={{ ...S.input, width: "auto" }} value={m.role} onChange={e => patch(m, { role: e.target.value })} aria-label={`${m.name}'s role`}>
                  {roleOptions(false)}
                </TvSelect>
              ) : null}
              {m.role !== "owner" && perms?.remove && (
                <button type="button" style={{ ...S.btn2, padding: "3px 7px" }} title="Remove" aria-label={`Remove ${m.name}`} onClick={() => { if (window.confirm(`Remove ${m.name} from the game?`)) act(`members/${encodeURIComponent(m.uid)}/`, { method: "DELETE" }); }}>✕</button>
              )}
            </div>
            {g.mode === "team" && (m.role === "player" || (m.role === "owner" && m.plays)) && (
              perms?.teams
                ? <input style={{ ...S.input, marginTop: 6 }} list="game-teams" defaultValue={m.team} placeholder="Team" aria-label={`${m.name}'s team`}
                    onBlur={e => { if (e.target.value !== m.team) patch(m, { team: e.target.value }); }} onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
                : m.team ? <div style={S.muted}>Team: {m.team}</div> : null
            )}
            {m.role === "controller" && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", marginTop: 6 }} data-name="game-controller-perms">
                {PERM_TEXT.map(([k, text]) => (
                  <label key={k} style={{ display: "flex", gap: 4, alignItems: "center", fontSize: 12, cursor: boss ? "pointer" : "default" }}>
                    <input type="checkbox" checked={m.perms[k]} disabled={!boss} onChange={e => patch(m, { perms: { [k]: e.target.checked } })} />{text}
                  </label>
                ))}
              </div>
            )}
            {perms?.remove && m.role === "player" && m.started && (
              <button type="button" style={{ ...S.btn2, padding: "2px 8px", fontSize: 12, marginTop: 6 }}
                onClick={() => { const why = m.disqualified ? "" : window.prompt(`Why is ${m.name} disqualified?`, "Broke the rules"); if (why !== null) patch(m, { disqualified: why }); }}>
                {m.disqualified ? "Undo disqualification" : "Disqualify"}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function EditRules({ g, act }: { g: Game; act: (path: string, init?: { method?: string; body?: any }) => Promise<any> }) {
  const initial = (): Rules => ({
    name: g.name, symbol: g.symbol, interval: g.interval, interval_label: g.interval_label, start: toLocalInput(g.start_time), end: g.end_time ? toLocalInput(g.end_time) : "",
    duration: g.duration_minutes ? String(g.duration_minutes) : "", balance: String(g.starting_balance), mode: g.mode, team_scoring: g.team_scoring,
    description: g.description, prize: g.prize, criteria: g.criteria, combine: g.combine, preview_parts: { ...DEFAULT_PREVIEW, ...g.preview_parts },
    look: g.look || { theme: "" }, restrict: g.restrict, min_trades: String(g.min_trades), max_trades: g.max_trades ? String(g.max_trades) : "", max_qty: g.max_qty ? String(g.max_qty) : "",
    kind: g.kind || "trade", horizon: String(g.horizon_minutes || 60), allowed_intervals: g.allowed_intervals || [],
    race_on: !!g.race?.metric, race_metric: g.race?.metric || "net_pnl", race_target: String(g.race?.target ?? 500), race_winners: String(g.race?.winners ?? 1),
    require_sl: g.require_sl, hide_ranks: g.hide_ranks, players_see_live: !!g.players_see_live, late_join: g.late_join, link_access: g.link_access, owner_plays: !!(g.me?.role === "owner" && g.me.plays),
  });
  const [r, setR] = useState<Rules>(initial);
  const [saved, setSaved] = useState(false);
  const save = async () => {
    const { symbol: _s, interval: _i, interval_label: _l, ...body } = rulesBody(r);
    if ((await act("", { method: "PATCH", body })) !== null) { setSaved(true); setTimeout(() => setSaved(false), 1500); }
  };
  return (
    <div data-name="game-rules">
      {g.status === "running" && <div style={S.muted}>The game is running: every change applies at once, to every player.</div>}
      {g.status === "finished" && <div style={S.muted}>The game has finished: only its name, rules text, prize, what the preview shows, the link and hiding the leaderboard can change.</div>}
      <RulesForm r={r} set={p => setR(prev => ({ ...prev, ...p }))} lockChart />
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button type="button" style={S.btn} onClick={save}>{saved ? "Saved" : "Save"}</button>
        <button type="button" style={S.btn2} onClick={() => setR(initial())}>Undo changes</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- which indicators / tools, how many times

const INDICATOR_OPTIONS: [string, string][] = Array.from(new Set(["Moving Average Exponential", "FXN - Asian Session Range", "Volume", ...PINE_INDICATOR_NAMES]))
  .map(n => [n, n] as [string, string])
  .concat(COMMUNITY_SCRIPTS.filter(c => c.kind === "indicator").map(c => [c.name, `${c.name} (Editors' pick)`] as [string, string]));
const TOOL_OPTIONS: [string, string][] = DRAWING_TOOLS.filter(t => !CURSOR_TOOLS.has(t.type)).map(t => [t.type, t.label] as [string, string]);

function UseRulesEditor({ title, what, rules, options, off, onChange }: {
  title: string; what: "indicator" | "tool"; rules: UseRules; options: [string, string][]; off: boolean; onChange: (r: UseRules) => void;
}) {
  const [q, setQ] = useState("");
  const label = (k: string) => options.find(o => o[0] === k)?.[1] ?? k;
  const listed = Object.entries(rules.limits);
  const matches = q.trim() ? options.filter(([k, l]) => !(k in rules.limits) && l.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : [];
  const setLimit = (k: string, n: number) => onChange({ ...rules, limits: { ...rules.limits, [k]: Math.max(0, Math.min(1000, Math.floor(n) || 0)) } });
  const drop = (k: string) => { const l = { ...rules.limits }; delete l[k]; onChange({ ...rules, limits: l }); };
  if (off) return <div style={{ ...S.muted, marginTop: 8 }}>{title}: none ({what === "indicator" ? "indicators" : "drawing tools"} are switched off above)</div>;
  return (
    <div data-name={`game-${what}-rules`} style={{ marginTop: 6 }}>
      <label style={S.label}>{title}</label>
      <TvSelect style={S.input} value={rules.mode} onChange={e => { const mode = e.target.value as UseRules["mode"]; onChange({ mode, limits: mode === "except" ? Object.fromEntries(Object.keys(rules.limits).map(k => [k, 0])) : rules.limits }); }} aria-label={title}>
        <option value="all">All of them{listed.length ? " (with the limits below)" : ""}</option>
        <option value="only">Only the ones below</option>
        <option value="except">All except the ones below</option>
      </TvSelect>
      {listed.map(([k, n]) => (
        <div key={k} style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 4, fontSize: 12 }}>
          <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={label(k)}>{label(k)}</span>
          {rules.mode === "except" ? <span style={{ ...S.muted, color: "#F23645" }}>not allowed</span> : <><input type="number" min={rules.mode === "only" ? 0 : 1} max={1000} value={n || ""} placeholder={rules.mode === "only" ? "any" : "times"}
            onChange={e => setLimit(k, Number(e.target.value))} style={{ ...S.input, width: 70 }} aria-label={`${label(k)}: how many times`}
            title={rules.mode === "only" ? "How many times it may be used (empty: any number)" : "How many times it may be used"} />
          <span style={S.muted}>{n ? "times" : rules.mode === "only" ? "any" : ""}</span></>}
          <button type="button" onClick={() => drop(k)} aria-label={`Remove ${label(k)}`} style={{ ...S.btn2, padding: "2px 6px" }}>✕</button>
        </div>
      ))}
      <div style={{ position: "relative", marginTop: 4 }}>
        <input style={S.input} value={q} onChange={e => setQ(e.target.value)} placeholder={rules.mode === "except" ? `Add a ${what === "indicator" ? "banned indicator" : "banned tool"}…` : rules.mode === "only" ? `Add an allowed ${what}…` : `Limit ${what === "indicator" ? "an indicator" : "a tool"} to n times…`}
          onKeyDown={e => { if (e.key === "Enter" && matches[0]) { e.preventDefault(); setLimit(matches[0][0], rules.mode === "all" ? 1 : 0); setQ(""); } }} />
        {matches.length > 0 && (
          <div style={{ position: "absolute", left: 0, right: 0, top: "100%", zIndex: 5, background: "var(--tv-color-pane-bg, #1e222d)", border: "1px solid var(--tv-sub-border, #434651)", borderRadius: 6, maxHeight: 200, overflow: "auto" }}>
            {matches.map(([k, l]) => <button key={k} type="button" onClick={() => { setLimit(k, rules.mode === "all" ? 1 : 0); setQ(""); }}
              style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", color: "inherit", padding: "5px 8px", fontSize: 12, cursor: "pointer" }}>{l}</button>)}
          </div>
        )}
      </div>
      {rules.mode === "only" && !listed.length && <div style={{ ...S.muted, color: "#f7a600" }}>None listed yet: no {what === "indicator" ? "indicator" : "drawing tool"} can be used.</div>}
    </div>
  );
}

// ---------------------------------------------------------------- game types to start from

const weekdayAt = (hour: number, daysBack = 14 + Math.random() * 700) => {
  const d = new Date(Date.now() - daysBack * 86400000);
  if (d.getDay() === 0) d.setDate(d.getDate() + 1);
  if (d.getDay() === 6) d.setDate(d.getDate() + 2);
  d.setHours(hour, 0, 0, 0);
  return d;
};
const NO_RESTRICT: GameRestrict = { indicators: false, drawings: false, pine: false, timeframe: false, settings: false, alerts: false };
type Template = { id: string; icon: string; title: string; blurb: string; apply: (r: Rules) => Partial<Rules> };
const base = (r: Rules): Partial<Rules> => ({ race_on: false, kind: "trade", end: "", min_trades: "1", max_trades: "", max_qty: "", require_sl: false, mode: "individual", combine: "priority", restrict: { ...NO_RESTRICT, away_limit: r.restrict.away_limit } });
export const GAME_TEMPLATES: Template[] = [
  { id: "live", icon: "📡", title: "Live market", blurb: "Trade the real market as it moves, for 30 minutes from the start",
    apply: r => ({ ...base(r), kind: "live", name: r.name || "Live market showdown", duration: "30", criteria: [{ id: "net_pnl", weight: 1 }, { id: "max_drawdown", weight: 1 }] }) },
  { id: "algo", icon: "🤖", title: "Algo battle", blurb: "Players write a strategy script; the best result over the same bars wins",
    apply: r => { const d = weekdayAt(9); d.setDate(d.getDate() - 7); const e = new Date(d); e.setDate(e.getDate() + 5); return { ...base(r), kind: "algo", name: r.name || "Algo battle", start: toLocalInput(d.getTime() / 1000), end: toLocalInput(e.getTime() / 1000), duration: "60", min_trades: "1", restrict: { ...base(r).restrict!, algo_tries: 3 }, criteria: [{ id: "net_pnl", weight: 1 }, { id: "max_drawdown", weight: 1 }] }; } },
  { id: "goal", icon: "🏎️", title: "First to the goal", blurb: "No time limit: the first players to reach a profit target win",
    apply: r => ({ ...base(r), name: r.name || "First to $500", duration: "", race_on: true, race_metric: "net_pnl", race_target: "500", race_winners: "3", criteria: [{ id: "net_pnl", weight: 1 }] }) },
  { id: "race", icon: "💰", title: "Profit race", blurb: "Most money made wins; smallest drawdown breaks ties",
    apply: r => ({ ...base(r), name: r.name || "Profit race", duration: "30", criteria: [{ id: "net_pnl", weight: 1 }, { id: "max_drawdown", weight: 1 }] }) },
  { id: "session", icon: "🕘", title: "Session sprint", blurb: "One trading session, 9:00 to 16:00, bar by bar",
    apply: r => { const d = weekdayAt(9); const e = new Date(d); e.setHours(16); return { ...base(r), name: r.name || "Session sprint", start: toLocalInput(d.getTime() / 1000), end: toLocalInput(e.getTime() / 1000), duration: "45", criteria: [{ id: "net_pnl", weight: 1 }] }; } },
  { id: "risk", icon: "🛡️", title: "Risk master", blurb: "Stop-loss on every trade; fewest stops hit and smallest drawdown win",
    apply: r => ({ ...base(r), name: r.name || "Risk master", require_sl: true, min_trades: "3", duration: "30", combine: "points",
      criteria: [{ id: "risk_adjusted", weight: 2 }, { id: "fewest_sl", weight: 1 }, { id: "max_drawdown", weight: 1 }] }) },
  { id: "sniper", icon: "🎯", title: "Sniper", blurb: "At most 3 trades: the biggest single win takes it",
    apply: r => ({ ...base(r), name: r.name || "Sniper", max_trades: "3", duration: "30", criteria: [{ id: "best_trade", weight: 1 }, { id: "net_pnl", weight: 1 }] }) },
  { id: "scalper", icon: "⚡", title: "Scalper", blurb: "Short and busy: at least 10 trades, profit and win rate as points",
    apply: r => ({ ...base(r), name: r.name || "Scalper", min_trades: "10", duration: "15", combine: "points", criteria: [{ id: "net_pnl", weight: 2 }, { id: "win_rate", weight: 1 }] }) },
  { id: "winrate", icon: "📈", title: "Win-rate challenge", blurb: "At least 5 trades; highest win rate, then profit factor",
    apply: r => ({ ...base(r), name: r.name || "Win-rate challenge", min_trades: "5", duration: "30", criteria: [{ id: "win_rate", weight: 1 }, { id: "profit_factor", weight: 1 }] }) },
  { id: "naked", icon: "🕯️", title: "Price action only", blurb: "No indicators, no Pine: candles and drawings only",
    apply: r => ({ ...base(r), name: r.name || "Price action only", duration: "30", restrict: { ...NO_RESTRICT, indicators: true, pine: true, away_limit: r.restrict.away_limit }, criteria: [{ id: "net_pnl", weight: 1 }] }) },
  { id: "blind", icon: "🙈", title: "Blind chart", blurb: "A random bar with the dates hidden: nobody can look up what came next",
    apply: r => ({ ...base(r), name: r.name || "Blind chart", start: toLocalInput(weekdayAt(9).getTime() / 1000), duration: "30", look: { ...r.look, hide_dates: true },
      preview_parts: { ...r.preview_parts, dates: false }, criteria: [{ id: "net_pnl", weight: 1 }] }) },
  { id: "team", icon: "👥", title: "Team battle", blurb: "Teams, scored on their players' average profit; each team gets its room",
    apply: r => ({ ...base(r), name: r.name || "Team battle", mode: "team", team_scoring: "average", duration: "30", criteria: [{ id: "net_pnl", weight: 1 }] }) },
  { id: "predict1h", icon: "🔮", title: "Call the next hour", blurb: "See the chart up to a bar; call up or down (and the price) for the next hour",
    apply: r => ({ ...base(r), kind: "predict", horizon: "60", min_trades: "0", name: r.name || "Call the next hour", start: toLocalInput(weekdayAt(10).getTime() / 1000), duration: "10",
      look: { ...r.look, hide_dates: true }, criteria: [{ id: "right_direction", weight: 1 }, { id: "closest_price", weight: 1 }] }) },
  { id: "predict1d", icon: "📅", title: "Call tomorrow", blurb: "Up or down over the next day, and the closest price",
    apply: r => ({ ...base(r), kind: "predict", horizon: "1440", min_trades: "0", name: r.name || "Call tomorrow", start: toLocalInput(weekdayAt(16).getTime() / 1000), duration: "15",
      look: { ...r.look, hide_dates: true }, criteria: [{ id: "right_direction", weight: 1 }, { id: "closest_price", weight: 1 }] }) },
];


const RISK_CHOICES = [0.25, 0.5, 1, 2, 3, 5];
// Optional trading rules: Long / Short Position drawings place orders; a mandatory risk per trade
// (one value, or a few the players pick from) — the server checks every trade's stop-loss against it
function RiskRules({ r, set, algo }: { r: Rules; set: (p: Partial<Rules>) => void; algo?: boolean }) {
  const opts = r.restrict.risk_options || [];
  const on = opts.length > 0;
  const toggle = (v: number) => {
    const next = opts.includes(v) ? opts.filter(x => x !== v) : [...opts, v].sort((a, b) => a - b);
    set({ restrict: { ...r.restrict, risk_options: next } });
  };
  return (<div data-name="game-risk-rules" style={{ marginTop: 6 }}>
    {!algo && <label style={{ display: "flex", gap: 6, alignItems: "center", margin: "4px 0" }}>
      <input type="checkbox" checked={!!r.restrict.position_orders} data-name="game-position-orders"
        onChange={e => set({ restrict: { ...r.restrict, position_orders: e.target.checked } })} />
      Long / Short Position drawings place orders
    </label>}
    <label style={{ display: "flex", gap: 6, alignItems: "center", margin: "4px 0" }}>
      <input type="checkbox" checked={on} data-name="game-risk-on"
        onChange={e => set({ restrict: { ...r.restrict, risk_options: e.target.checked ? [1] : [] } })} />
      {algo ? "Risk limit per trade (no trade may lose more than this)" : "Fixed risk per trade (needs a stop-loss on every trade)"}
    </label>
    {!algo && <RrRule r={r} set={set} />}
    {on && <>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginLeft: 22 }}>
        {Array.from(new Set([...RISK_CHOICES, ...opts])).sort((a, b) => a - b).map(v => (
          <button key={v} type="button" aria-pressed={opts.includes(v)} onClick={() => toggle(v)} data-name={`game-risk-${v}`}
            style={{ padding: "2px 8px", borderRadius: 12, cursor: "pointer", color: opts.includes(v) ? "var(--tv-sub-bg, #1e222d)" : "inherit", background: opts.includes(v) ? "var(--tv-sub-text, #d1d4dc)" : "transparent",
              border: `1px solid ${opts.includes(v) ? "transparent" : "var(--tv-sub-border, #434651)"}` }}>{v}%</button>
        ))}
        <input type="number" min={0.01} max={100} step={0.05} placeholder="Other %" style={{ ...S.input, width: 80, margin: 0 }}
          onKeyDown={e => { const v = Number((e.target as HTMLInputElement).value); if (e.key === "Enter" && v > 0 && v <= 100) { e.preventDefault(); if (!opts.includes(v)) toggle(v); (e.target as HTMLInputElement).value = ""; } }} />
      </div>
      <div style={{ ...S.muted, marginLeft: 22 }}>{algo ? `No trade a script makes may lose more than ${Math.max(...opts)}% of the balance (checked by the server).` : opts.length > 1 ? `Players pick ${opts.map(v => `${v}%`).join(", ")} for each trade` : `Every trade risks ${opts[0]}% of the balance`}: the loss at its stop-loss must be that share of the balance (checked by the server).</div>
    </>}
  </div>);
}

// Optional: every trade's risk:reward 1:n, n one number or a range (the server checks each trade's
// take-profit and stop-loss from its fill)
function RrRule({ r, set }: { r: Rules; set: (p: Partial<Rules>) => void }) {
  const rr = r.restrict.rr || {};
  const on = !!rr.min;
  const put = (p: { min?: number; max?: number }) => set({ restrict: { ...r.restrict, rr: { ...rr, ...p } } });
  return (<div data-name="game-rr-rule">
    <label style={{ display: "flex", gap: 6, alignItems: "center", margin: "4px 0" }}>
      <input type="checkbox" checked={on} data-name="game-rr-on" onChange={e => set({ restrict: { ...r.restrict, rr: e.target.checked ? { min: 2, max: 2 } : {} } })} />
      Risk:reward rule (needs a stop-loss and a take-profit on every trade)
    </label>
    {on && <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: 22, flexWrap: "wrap" }}>
      1 :<input type="number" min={0.1} max={50} step={0.1} value={rr.min ?? ""} style={{ ...S.input, width: 70, margin: 0 }} data-name="game-rr-min" aria-label="Reward from"
        onChange={e => { const v = Number(e.target.value); put({ min: v, max: rr.max && rr.max >= v ? rr.max : v }); }} />
      to 1 :<input type="number" min={0.1} max={50} step={0.1} value={rr.max ?? ""} style={{ ...S.input, width: 70, margin: 0 }} data-name="game-rr-max" aria-label="Reward up to"
        onChange={e => put({ max: Number(e.target.value) })} />
      <span style={S.muted}>{rr.max && rr.max !== rr.min ? `Any trade from 1:${rr.min} to 1:${rr.max}` : `Every trade at 1:${rr.min}`} (same number twice: exactly that)</span>
    </div>}
  </div>);
}

// More charts for the game: real markets (the ones the site keeps prices for) or own candles from a
// file. Players pick one; with "trade on several" they can switch and trade on each.
type ExtraChart = { symbol: string; interval: string; interval_label: string; custom_bars?: number[][]; custom_ticks?: [number, number][]; name?: string; live?: boolean };
const GAME_MARKETS = ["XAU/USD", "XAG/USD", "EUR/USD", "GBP/USD", "USD/JPY", "USD/CHF", "USD/CAD", "AUD/USD"];
function MoreCharts({ extra, setExtra, r, set, live }: { extra: ExtraChart[]; setExtra: (f: (l: ExtraChart[]) => ExtraChart[]) => void; r: Rules; set: (p: Partial<Rules>) => void; live: boolean }) {
  const [sym, setSym] = useState(GAME_MARKETS[1]);
  const [iv, setIv] = useState("15min");
  const [liveMode, setLiveMode] = useState(false);
  const addTicks = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    try {
      const text = await f.text();
      const ticks: [number, number][] = [];
      for (const line of text.split(/\r?\n/)) {
        const c = line.split(/[,;\t]/).map(x => x.trim().replace(/^"|"$/g, ""));
        if (c.length < 2) continue;
        let t = Number(c[0]);
        if (!isFinite(t)) { const d = Date.parse(c[0].replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(c[0]) ? "" : "Z")); if (!isFinite(d)) continue; t = d; } else if (t < 1e11) t *= 1000;
        const p = Number(c[1]);
        if (p > 0) ticks.push([Math.round(t), p]);
      }
      ticks.sort((a, b) => a[0] - b[0]);
      if (ticks.length < 20) throw new Error("At least 20 ticks are needed (time, price on each row)");
      setExtra(l => [...l, { symbol: "", interval: iv, interval_label: label(iv), custom_ticks: ticks.slice(0, 300000), name: f.name.replace(/\.[^.]+$/, "").slice(0, 40) }]);
    } catch (e: any) { setErr(e?.message || "Couldn't read the ticks"); }
  };
  const [err, setErr] = useState<string | null>(null);
  const label = (v: string) => INTERVAL_CHOICES.find(c => c[0] === v)?.[1] ?? v;
  const addFile = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    try {
      const { rows } = await readCandleFile(f);
      if (rows.length < 20) throw new Error("At least 20 candles are needed");
      const gaps = rows.slice(1, 200).map((x, i) => x[0] - rows[i][0]).filter(g => g > 0).sort((a, b) => a - b);
      const gap = gaps[Math.floor(gaps.length / 2)] || 900;
      const best = INTERVAL_CHOICES.reduce((a, c) => (Math.abs(c[2] - gap) < Math.abs(a[2] - gap) ? c : a));
      setExtra(l => [...l, { symbol: "", interval: best[0], interval_label: best[1], custom_bars: rows.slice(-20000), name: f.name.replace(/\.[^.]+$/, "").slice(0, 40) }]);
    } catch (e: any) { setErr(e?.message || "Couldn't read the file"); }
  };
  return (<div data-name="game-more-charts" style={{ marginTop: 8 }}>
    <label style={S.label}>More charts (optional): players pick the one they like</label>
    {extra.map((c, i) => (
      <div key={i} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, margin: "2px 0" }}>
        <span style={{ flex: 1 }}>{i + 2}. {c.custom_ticks ? `⚡ ${c.name || "Own ticks"} (simulated live)` : c.custom_bars ? `🎨 ${c.name || "Own candles"} (replay)` : `${c.live ? "📡 " : ""}${c.symbol} (${c.live ? "live" : "replay"})`} · {c.interval_label}</span>
        <button type="button" style={{ ...S.btn2, padding: "1px 8px" }} aria-label="Remove the chart" onClick={() => setExtra(l => l.filter((_, j) => j !== i))}>✕</button>
      </div>))}
    {<div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
      <TvSelect style={{ ...S.input, width: 110, margin: 0 }} value={sym} onChange={e => setSym(e.target.value)} aria-label="Market">{GAME_MARKETS.map(m => <option key={m}>{m}</option>)}</TvSelect>
      <TvSelect style={{ ...S.input, width: 90, margin: 0 }} value={iv} onChange={e => setIv(e.target.value)} aria-label="Timeframe">{INTERVAL_CHOICES.filter(c => c[2] >= 60).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</TvSelect>
      {!live && <TvSelect style={{ ...S.input, width: 90, margin: 0 }} value={liveMode ? "live" : "replay"} onChange={e => setLiveMode(e.target.value === "live")} aria-label="Replay or live" data-name="game-chart-mode">
        <option value="replay">Replay</option><option value="live">Live</option></TvSelect>}
      <button type="button" style={S.btn2} data-name="game-add-market" onClick={() => setExtra(l => [...l, { symbol: sym, interval: iv, interval_label: label(iv), live: live || liveMode }])}>＋ Market</button>
      {!live && <label style={{ ...S.btn2, cursor: "pointer" }} data-name="game-add-ticks">＋ Own ticks<input type="file" accept=".csv,.txt" style={{ display: "none" }} onChange={e => { void addTicks(e.target.files?.[0]); e.target.value = ""; }} /></label>}
      {!live && <label style={{ ...S.btn2, cursor: "pointer" }} data-name="game-add-own">＋ Own candles<input type="file" accept=".csv,.txt,.xlsx" style={{ display: "none" }} onChange={e => { void addFile(e.target.files?.[0]); e.target.value = ""; }} /></label>}
    </div>}
    {err && <div style={S.err}>{err}</div>}
    {extra.length > 0 && <div style={S.muted}>Replay charts start on the game's start bar and share its moment; live charts trade the real market now; own ticks play at real speed.</div>}
    {extra.length > 0 && <label style={{ display: "flex", gap: 6, alignItems: "center", margin: "6px 0" }}>
      <input type="checkbox" checked={!!r.restrict.multi_chart} data-name="game-multi-chart" onChange={e => set({ restrict: { ...r.restrict, multi_chart: e.target.checked } })} />
      Players may trade on several of the charts (else each trades on the one they pick)
    </label>}
  </div>);
}
