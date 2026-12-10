"use client";

// The Games panel (right toolbar, premium with the extras): your trading games, a new one, and an
// open game — its link, its people (added by email or through the link; players, controllers with
// their own permissions, spectators; teams), its rules, Start / End, Play, and the leaderboard.
// A game's link (/chart?game=<token>) opens it here. Playing is components/games/GamePlayer.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useEscapeClose } from "@/app/lib/useEscapeClose";
import {
  formatScore, gameLink, gamePlay, gamesApi, PLAY_GAME_EVENT, SCORINGS, scoringLabel, useGamePlay,
  type Game, type GameListItem, type GameMember, type GameRole,
} from "@/app/lib/games";

const POLL_MS = 5000;
const S = {
  wrap: { display: "flex", flexDirection: "column", height: "100%", fontSize: 13, color: "var(--tv-color-text, #d1d4dc)" } as React.CSSProperties,
  head: { display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderBottom: "1px solid var(--tv-color-border, #2a2e39)" } as React.CSSProperties,
  body: { flex: 1, overflowY: "auto", padding: 12 } as React.CSSProperties,
  btn: { background: "#2962ff", color: "#fff", border: "none", borderRadius: 6, padding: "6px 12px", cursor: "pointer", fontSize: 13 } as React.CSSProperties,
  btn2: { background: "none", color: "inherit", border: "1px solid var(--tv-color-border, #434651)", borderRadius: 6, padding: "5px 10px", cursor: "pointer", fontSize: 13 } as React.CSSProperties,
  input: { width: "100%", boxSizing: "border-box", background: "var(--tv-color-input-bg, #131722)", color: "inherit", border: "1px solid var(--tv-color-border, #434651)", borderRadius: 6, padding: "6px 8px", fontSize: 13 } as React.CSSProperties,
  label: { display: "block", fontSize: 11, color: "var(--tv-legend-args, #787b86)", margin: "10px 0 4px" } as React.CSSProperties,
  muted: { color: "var(--tv-legend-args, #787b86)", fontSize: 12 } as React.CSSProperties,
  card: { padding: "8px 10px", borderRadius: 8, background: "var(--tv-hover-neutral, rgba(120,123,134,.12))", marginBottom: 8, cursor: "pointer" } as React.CSSProperties,
  err: { color: "#F23645", fontSize: 12, margin: "8px 0" } as React.CSSProperties,
};
const STATUS_TEXT: Record<string, string> = { lobby: "Waiting to start", running: "Running", finished: "Finished" };
const ROLE_TEXT: Record<GameRole, string> = { owner: "Organiser", controller: "Controller", player: "Player", spectator: "Spectator" };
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

  if (!uid) return <div style={S.wrap}><div style={S.body}>Sign in to play or organise trading games.</div></div>;
  if (view === "create") return <CreateGame uid={uid} symbol={symbol} interval={interval} intervalLabel={intervalLabel} onCancel={() => setView("list")} onCreated={openGame} />;
  if (view === "game" && token) return <GameView uid={uid} token={token} onBack={() => {
    setView("list"); setToken(null);
    const u = new URL(window.location.href);
    if (u.searchParams.has("game")) { u.searchParams.delete("game"); window.history.replaceState(null, "", u.toString()); }
  }} />;

  const join = () => {
    const m = joinText.trim().match(/[?&]game=([\w-]+)/) || joinText.trim().match(/^([\w-]{6,32})$/);
    if (!m) { setError("Paste a game's link"); return; }
    setJoinText("");
    openGame(m[1]);
  };
  return (
    <div style={S.wrap} data-name="games-panel">
      <div style={S.head}>
        <b style={{ flex: 1, fontSize: 15 }}>Trading games</b>
        <button type="button" style={S.btn} data-name="game-new" onClick={() => setView("create")}>New game</button>
      </div>
      <div style={S.body}>
        <div style={S.muted}>Everyone trades the same chart from the same bar in bar replay, with the same balance. Winners by money made, stop-losses hit, win rate… alone or in teams.</div>
        <div style={{ display: "flex", gap: 6, margin: "12px 0" }}>
          <input style={S.input} placeholder="Paste a game link to join" value={joinText} onChange={e => setJoinText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") join(); }} />
          <button type="button" style={S.btn2} onClick={join}>Join</button>
        </div>
        {error && <div style={S.err}>{error}</div>}
        {!list ? <div style={S.muted}>Loading…</div> : !list.length ? <div style={S.muted}>No games yet. Make one with New game, or open a link someone shared.</div> : list.map(g => (
          <div key={g.token} style={S.card} data-name="game-item" onClick={() => openGame(g.token)}>
            <div style={{ display: "flex", gap: 6 }}><b style={{ flex: 1 }}>{g.name}</b><span style={{ ...S.muted, color: g.status === "running" ? "#089981" : undefined }}>{STATUS_TEXT[g.status]}</span></div>
            <div style={S.muted}>{g.symbol} · {g.interval_label} · {g.mode === "team" ? "Teams" : "Individual"} · {g.scoring_label}</div>
            <div style={S.muted}>{ROLE_TEXT[g.role]} · {g.members} {g.members === 1 ? "person" : "people"} · by {g.owner_name}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---- the rules (new game, or changing one before it starts)
type Rules = {
  name: string; symbol: string; interval: string; interval_label: string; start: string; end: string; duration: string; balance: string;
  mode: "individual" | "team"; team_scoring: string; scoring: string; tiebreak: string; min_trades: string; max_trades: string; max_qty: string;
  require_sl: boolean; hide_ranks: boolean; late_join: boolean; link_access: "join" | "restricted"; owner_plays: boolean;
};
const rulesBody = (r: Rules) => ({
  name: r.name, symbol: r.symbol, interval: r.interval, interval_label: r.interval_label,
  start_time: fromLocalInput(r.start), end_time: fromLocalInput(r.end), duration_minutes: r.duration ? Number(r.duration) : null,
  starting_balance: Number(r.balance) || 10000, mode: r.mode, team_scoring: r.team_scoring, scoring: r.scoring, tiebreak: r.tiebreak,
  min_trades: Number(r.min_trades) || 0, max_trades: r.max_trades ? Number(r.max_trades) : null, max_qty: r.max_qty ? Number(r.max_qty) : null,
  require_sl: r.require_sl, hide_ranks: r.hide_ranks, late_join: r.late_join, link_access: r.link_access, owner_plays: r.owner_plays,
});

function RulesForm({ r, set, lockChart }: { r: Rules; set: (p: Partial<Rules>) => void; lockChart?: boolean }) {
  const check = (k: "require_sl" | "hide_ranks" | "late_join" | "owner_plays", text: string) => (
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
      <label style={S.label}>Name</label>
      <input style={S.input} value={r.name} maxLength={120} placeholder={`${r.symbol} trading game`} onChange={e => set({ name: e.target.value })} />
      <label style={S.label}>Chart {lockChart ? "" : "(the one open now; change the chart first to use another)"}</label>
      <div style={{ ...S.input, opacity: .8 }} data-name="game-chart">{r.symbol} · {r.interval_label || r.interval}</div>
      <label style={S.label}>Everyone starts on this bar</label>
      <div style={{ display: "flex", gap: 6 }}>
        <input type="datetime-local" style={S.input} value={r.start} onChange={e => set({ start: e.target.value })} data-name="game-start-bar" />
        <button type="button" style={S.btn2} onClick={randomStart} title="A random bar (nobody knows what comes next)">Random</button>
      </div>
      <label style={S.label}>Last bar (optional: the chart stops there)</label>
      <input type="datetime-local" style={S.input} value={r.end} onChange={e => set({ end: e.target.value })} />
      <label style={S.label}>Time to play, in minutes (optional)</label>
      <input type="number" min={1} style={S.input} value={r.duration} placeholder="No time limit" onChange={e => set({ duration: e.target.value })} data-name="game-duration" />
      <label style={S.label}>Starting balance ($)</label>
      <input type="number" min={100} style={S.input} value={r.balance} onChange={e => set({ balance: e.target.value })} />
      <label style={S.label}>Play</label>
      <select style={S.input} value={r.mode} onChange={e => set({ mode: e.target.value as Rules["mode"] })} data-name="game-mode">
        <option value="individual">Individually</option>
        <option value="team">In teams</option>
      </select>
      {r.mode === "team" && <>
        <label style={S.label}>A team's score</label>
        <select style={S.input} value={r.team_scoring} onChange={e => set({ team_scoring: e.target.value })}>
          <option value="average">Its players' average</option>
          <option value="sum">Its players' total</option>
          <option value="best">Its best player's</option>
        </select>
      </>}
      <label style={S.label}>Winner</label>
      <select style={S.input} value={r.scoring} onChange={e => set({ scoring: e.target.value })} data-name="game-scoring">
        {SCORINGS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
      </select>
      <label style={S.label}>If tied</label>
      <select style={S.input} value={r.tiebreak} onChange={e => set({ tiebreak: e.target.value })}>
        {SCORINGS.filter(s => s.id !== r.scoring).map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
      </select>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
        <div><label style={S.label}>Min trades</label><input type="number" min={0} style={S.input} value={r.min_trades} onChange={e => set({ min_trades: e.target.value })} /></div>
        <div><label style={S.label}>Max trades</label><input type="number" min={1} style={S.input} value={r.max_trades} placeholder="Any" onChange={e => set({ max_trades: e.target.value })} /></div>
        <div><label style={S.label}>Max size</label><input type="number" min={0} step="any" style={S.input} value={r.max_qty} placeholder="Any" onChange={e => set({ max_qty: e.target.value })} /></div>
      </div>
      {check("require_sl", "Every position needs a stop-loss")}
      {check("hide_ranks", "Hide the leaderboard until the end")}
      {check("late_join", "Players can start after the game begins")}
      {check("owner_plays", "I play too")}
      <label style={S.label}>The link</label>
      <select style={S.input} value={r.link_access} onChange={e => set({ link_access: e.target.value as Rules["link_access"] })}>
        <option value="join">Anyone with the link joins as a player</option>
        <option value="restricted">Only people I add</option>
      </select>
    </>
  );
}

function CreateGame({ uid, symbol, interval, intervalLabel, onCancel, onCreated }: {
  uid: string; symbol: string; interval: string; intervalLabel: string; onCancel: () => void; onCreated: (token: string) => void;
}) {
  const [r, setR] = useState<Rules>(() => ({
    name: "", symbol, interval, interval_label: intervalLabel, start: toLocalInput(Math.floor(Date.now() / 1000) - 7 * 86400), end: "", duration: "30",
    balance: "10000", mode: "individual", team_scoring: "average", scoring: "net_pnl", tiebreak: "max_drawdown", min_trades: "1", max_trades: "", max_qty: "",
    require_sl: false, hide_ranks: false, late_join: true, link_access: "join", owner_plays: false,
  }));
  // the chart open now (changing it while the form is open changes the game's chart)
  useEffect(() => { setR(p => ({ ...p, symbol, interval, interval_label: intervalLabel })); }, [symbol, interval, intervalLabel]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEscapeClose(onCancel);
  const create = async () => {
    setBusy(true); setError(null);
    try {
      const g = await gamesApi<Game>(uid, "", { method: "POST", body: rulesBody(r) });
      onCreated(g.token);
    } catch (e: any) { setError(e?.message || "Couldn't make the game"); } finally { setBusy(false); }
  };
  return (
    <div style={S.wrap} data-name="game-create">
      <div style={S.head}>
        <button type="button" style={{ ...S.btn2, padding: "2px 8px" }} onClick={onCancel} aria-label="Back">←</button>
        <b style={{ flex: 1, fontSize: 15 }}>New trading game</b>
      </div>
      <div style={S.body}>
        <RulesForm r={r} set={p => setR(prev => ({ ...prev, ...p }))} />
        {error && <div style={S.err}>{error}</div>}
        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button type="button" style={S.btn} disabled={busy} onClick={create} data-name="game-create-submit">{busy ? "Making…" : "Make the game"}</button>
          <button type="button" style={S.btn2} onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}

// ---- an open game
function GameView({ uid, token, onBack }: { uid: string; token: string; onBack: () => void }) {
  const [g, setG] = useState<Game | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"board" | "people" | "rules">("board");
  const [copied, setCopied] = useState(false);
  const play = useGamePlay();

  const load = useCallback(() => {
    gamesApi<Game>(uid, `${encodeURIComponent(token)}/`).then(x => { setG(x); setError(null); }).catch(e => setError(e?.message || "Couldn't open the game"));
  }, [uid, token]);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, POLL_MS);
    return () => clearInterval(t);
  }, [load]);
  // While this tab plays it, the player's reports bring the newest state
  useEffect(() => { if (play.game?.token === token) setG(play.game); }, [play.game, token]);

  const act = async (path: string, init?: { method?: string; body?: any }) => {
    try {
      const r = await gamesApi<any>(uid, `${encodeURIComponent(token)}/${path}`, init);
      if (r?.game) setG(r.game); else if (r?.token) setG(r);
      return r;
    } catch (e: any) { setError(e?.message || "Couldn't do it"); return null; }
  };

  if (!g) return (
    <div style={S.wrap}><div style={S.head}><button type="button" style={{ ...S.btn2, padding: "2px 8px" }} onClick={onBack} aria-label="Back">←</button><b>Trading game</b></div>
      <div style={S.body}>{error ? <div style={S.err} data-name="game-error">{error}</div> : <div style={S.muted}>Opening…</div>}</div></div>
  );
  const me = g.me;
  const perms = me?.perms;
  const playingHere = play.game?.token === g.token && (play.phase === "playing" || play.phase === "starting" || play.phase === "waiting");
  const canPlay = g.status === "running" && !!me?.plays && !me.done && !playingHere;
  const copy = () => { navigator.clipboard?.writeText(gameLink(g.token)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); };
  const rules = [
    `${g.symbol} · ${g.interval_label || g.interval} from ${fmtTime(g.start_time)}${g.end_time ? ` to ${fmtTime(g.end_time)}` : ""}`,
    `$${g.starting_balance.toLocaleString()} each${g.duration_minutes ? ` · ${g.duration_minutes} min to play` : ""}`,
    `Winner: ${g.scoring_label}${g.mode === "team" ? ` (teams, ${g.team_scoring === "sum" ? "total" : g.team_scoring === "best" ? "best player" : "average"})` : ""} · tie: ${scoringLabel(g.tiebreak)}`,
    [g.min_trades ? `at least ${g.min_trades} trade${g.min_trades === 1 ? "" : "s"}` : "", g.max_trades ? `at most ${g.max_trades} trades` : "", g.max_qty ? `size up to ${g.max_qty}` : "", g.require_sl ? "stop-loss required" : ""].filter(Boolean).join(" · "),
  ].filter(Boolean);

  return (
    <div style={S.wrap} data-name="game-view">
      <div style={S.head}>
        <button type="button" style={{ ...S.btn2, padding: "2px 8px" }} onClick={onBack} aria-label="Back">←</button>
        <b style={{ flex: 1, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.name}</b>
        <span data-name="game-status" style={{ ...S.muted, color: g.status === "running" ? "#089981" : undefined }}>{STATUS_TEXT[g.status]}</span>
      </div>
      <div style={S.body}>
        {rules.map((t, i) => <div key={i} style={S.muted}>{t}</div>)}
        <div style={{ ...S.muted, marginTop: 4 }}>Organised by {g.owner_name}{me ? ` · you're ${me.role === "owner" && me.plays ? "the organiser and a player" : ROLE_TEXT[me.role].toLowerCase()}${me.team ? ` in ${me.team}` : ""}` : ""}</div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "12px 0" }}>
          {canPlay && <button type="button" style={{ ...S.btn, background: "#089981" }} data-name="game-play" onClick={() => window.dispatchEvent(new CustomEvent(PLAY_GAME_EVENT, { detail: { token: g.token } }))}>{me?.started ? "Carry on playing" : "Play"}</button>}
          {playingHere && <span style={{ ...S.muted, alignSelf: "center" }}>Playing on this chart</span>}
          {perms?.start && g.status === "lobby" && <button type="button" style={S.btn} data-name="game-start" onClick={() => act("start/", { method: "POST", body: {} })}>Start the game</button>}
          {perms?.start && g.status === "running" && <button type="button" style={{ ...S.btn2, color: "#F23645" }} data-name="game-end" onClick={() => { if (window.confirm("End the game for everyone now?")) act("start/", { method: "POST", body: { action: "end" } }); }}>End the game</button>}
          <button type="button" style={S.btn2} onClick={copy} data-name="game-copy-link">{copied ? "Link copied" : "Copy link"}</button>
        </div>
        {g.status === "lobby" && me?.plays && <div style={S.muted}>When the organiser starts the game, Play opens the chart at the first bar.</div>}
        {me?.disqualified && <div style={S.err}>Disqualified: {me.disqualified}</div>}
        {error && <div style={S.err}>{error}</div>}
        <div style={{ display: "flex", gap: 4, margin: "10px 0", borderBottom: "1px solid var(--tv-color-border, #2a2e39)" }}>
          {(["board", "people", ...(perms?.settings ? ["rules"] as const : [])] as const).map(t => (
            <button key={t} type="button" data-name={`game-tab-${t}`} onClick={() => setTab(t)}
              style={{ background: "none", border: "none", color: "inherit", padding: "6px 8px", cursor: "pointer", borderBottom: tab === t ? "2px solid #2962ff" : "2px solid transparent", fontWeight: tab === t ? 600 : 400 }}>
              {t === "board" ? "Leaderboard" : t === "people" ? `People (${g.member_count})` : "Rules"}
            </button>
          ))}
        </div>
        {tab === "board" && <Leaderboard g={g} uid={uid} />}
        {tab === "people" && <People g={g} uid={uid} act={act} />}
        {tab === "rules" && perms?.settings && <EditRules g={g} act={act} />}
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
            <tr key={t.team} style={{ borderTop: "1px solid var(--tv-color-border, #2a2e39)" }}>
              <td style={{ padding: "5px 4px", width: 24 }}>{t.rank === 1 && g.status === "finished" ? "🏆" : t.rank ?? "–"}</td>
              <td style={{ padding: "5px 4px" }}>{t.team}<div style={S.muted}>{t.counted}/{t.players} ranked</div></td>
              <td style={cell}>{formatScore(g.scoring, t.score)}</td>
            </tr>
          ))}
        </tbody></table>
      </>}
      {!g.leaderboard.length ? <div style={S.muted}>No players yet.</div> : (
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr style={S.muted}><th style={{ textAlign: "left", padding: 4 }}>#</th><th style={{ textAlign: "left", padding: 4 }}>Player</th><th style={{ ...cell, fontWeight: 400 }}>Score</th><th style={{ ...cell, fontWeight: 400 }}>P&amp;L</th><th style={{ ...cell, fontWeight: 400 }}>Trades</th><th style={{ ...cell, fontWeight: 400 }} title="Stop-losses hit">SL</th></tr></thead>
          <tbody>
            {g.leaderboard.map(r => {
              const s = r.stats || {};
              return (
                <tr key={r.uid} data-name="game-row" style={{ borderTop: "1px solid var(--tv-color-border, #2a2e39)", background: r.uid === uid ? "rgba(41,98,255,.12)" : undefined }}>
                  <td style={{ padding: "5px 4px" }}>{r.rank === 1 && g.status === "finished" ? "🏆" : r.rank ?? "–"}</td>
                  <td style={{ padding: "5px 4px" }}>
                    {r.name}{r.team ? <span style={S.muted}> · {r.team}</span> : null}
                    <div style={S.muted}>{r.ranked ? (r.done ? "Finished" : r.playing ? "Playing" : "") : r.reason}</div>
                  </td>
                  <td style={cell}>{r.ranked ? formatScore(g.scoring, r.score) : "–"}</td>
                  <td style={{ ...cell, color: (s.net ?? 0) >= 0 ? "#089981" : "#F23645" }}>{money(s.net)}</td>
                  <td style={cell}>{s.trades ?? 0}{s.trades ? <div style={S.muted}>{Math.round(((s.wins ?? 0) / s.trades) * 100)}% won</div> : null}</td>
                  <td style={cell}>{s.sl_hits ?? 0}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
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
  return (
    <div data-name="game-people">
      {perms?.invite && (
        <div style={{ marginBottom: 12 }}>
          <label style={S.label}>Add people by email</label>
          <input style={S.input} value={emails} placeholder="name@example.com, …" onChange={e => setEmails(e.target.value)} onKeyDown={e => { if (e.key === "Enter") add(); }} data-name="game-add-emails" />
          <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
            <select style={S.input} value={role} onChange={e => setRole(e.target.value as GameRole)} data-name="game-add-role">
              <option value="player">As players</option>
              <option value="spectator">As spectators</option>
              {isOwner && <option value="controller">As controllers (don't play)</option>}
            </select>
            {g.mode === "team" && role === "player" && <input style={S.input} list="game-teams" value={team} placeholder="Team" onChange={e => setTeam(e.target.value)} />}
            <button type="button" style={S.btn} onClick={add} data-name="game-add">Add</button>
          </div>
          {result && <div style={{ ...S.muted, marginTop: 6 }}>{result}</div>}
          <div style={{ ...S.muted, marginTop: 6 }}>{g.link_access === "join" ? "Or share the link: anyone who opens it joins as a player." : "Only people you add can join."}</div>
        </div>
      )}
      <datalist id="game-teams">{teams.map(t => <option key={t} value={t} />)}</datalist>
      {g.members.map(m => {
        const canRole = m.role !== "owner" && (perms?.invite || perms?.remove) && (isOwner || m.role !== "controller");
        return (
          <div key={m.uid} data-name="game-member" style={{ padding: "8px 0", borderTop: "1px solid var(--tv-color-border, #2a2e39)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{m.name}{m.uid === uid ? " (you)" : ""}</div>
                <div style={S.muted}>{m.role === "owner" && m.plays ? "Organiser, playing" : ROLE_TEXT[m.role]}{m.started ? (m.done ? " · finished" : " · playing") : ""}{m.disqualified ? ` · disqualified (${m.disqualified})` : ""}</div>
              </div>
              {canRole ? (
                <select style={{ ...S.input, width: "auto" }} value={m.role} onChange={e => patch(m, { role: e.target.value })} aria-label={`${m.name}'s role`}>
                  <option value="player">Player</option>
                  <option value="spectator">Spectator</option>
                  {isOwner && <option value="controller">Controller</option>}
                </select>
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
                  <label key={k} style={{ display: "flex", gap: 4, alignItems: "center", fontSize: 12, cursor: isOwner ? "pointer" : "default" }}>
                    <input type="checkbox" checked={m.perms[k]} disabled={!isOwner} onChange={e => patch(m, { perms: { [k]: e.target.checked } })} />{text}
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
    duration: g.duration_minutes ? String(g.duration_minutes) : "", balance: String(g.starting_balance), mode: g.mode, team_scoring: g.team_scoring, scoring: g.scoring,
    tiebreak: g.tiebreak, min_trades: String(g.min_trades), max_trades: g.max_trades ? String(g.max_trades) : "", max_qty: g.max_qty ? String(g.max_qty) : "",
    require_sl: g.require_sl, hide_ranks: g.hide_ranks, late_join: g.late_join, link_access: g.link_access, owner_plays: !!(g.me?.role === "owner" && g.me.plays),
  });
  const [r, setR] = useState<Rules>(initial);
  const [saved, setSaved] = useState(false);
  const save = async () => {
    const { symbol: _s, interval: _i, interval_label: _l, ...body } = rulesBody(r);
    if ((await act("", { method: "PATCH", body })) !== null) { setSaved(true); setTimeout(() => setSaved(false), 1500); }
  };
  return (
    <div data-name="game-rules">
      {g.status !== "lobby" && <div style={S.muted}>The game has started: only its name, the link, late joining and hiding the leaderboard can change.</div>}
      <RulesForm r={r} set={p => setR(prev => ({ ...prev, ...p }))} lockChart />
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button type="button" style={S.btn} onClick={save}>{saved ? "Saved" : "Save"}</button>
        <button type="button" style={S.btn2} onClick={() => setR(initial())}>Undo changes</button>
      </div>
    </div>
  );
}
