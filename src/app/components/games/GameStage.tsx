"use client";

// The trading game's big moments, animated over the chart:
// - the waiting zone: from Play until the game's chart is ready, the game's details (only the parts
//   the organiser shows in its preview), then 3-2-1-Go and the zone opens onto the chart;
// - leaving: the player's game is over (finished, time's up, left the replay), with their result;
// - the end: the winner or winners (tied first places, or the winning team and its players) with
//   a trophy and confetti, once per game for everyone in it (player, organiser, controller, spectator).
// CSS animations only (nothing runs once they end); calmer with "reduce motion"; Escape or a click
// closes the leaving and winners screens.

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { DEFAULT_PREVIEW, fmtTook, PlayerName, formatScore, gameLobby, gamesApi, PLAY_GAME_EVENT, playRules, useGameLobby, useGamePlay, type Game, type LobbyPerson, type PreviewParts } from "@/app/lib/games";
import { BACKEND_URL } from "@/lib/backend";

export const GAME_STAGE_EVENT = "tv:game-stage";
export type StageEvent =
  | { kind: "leave"; game: Game; why: string; pnl: number }
  | { kind: "winners"; game: Game };
export const showGameStage = (e: StageEvent) => window.dispatchEvent(new CustomEvent(GAME_STAGE_EVENT, { detail: e }));

const SEEN_KEY = (token: string) => `tv:gameWinnersSeen:${token}`;
// The winners, once per game in this browser (from the panel, or after playing it)
export function announceWinnersOnce(g: Game) {
  if (g.status !== "finished") return;
  try { if (localStorage.getItem(SEEN_KEY(g.token))) return; localStorage.setItem(SEEN_KEY(g.token), "1"); } catch { /* still shown */ }
  showGameStage({ kind: "winners", game: g });
}

const CSS = `
@keyframes tvg-fade-in { from { opacity: 0 } to { opacity: 1 } }
@keyframes tvg-rise { from { opacity: 0; transform: translateY(24px) scale(.96) } to { opacity: 1; transform: none } }
@keyframes tvg-open { 0% { opacity: 1; transform: scale(1) } 100% { opacity: 0; transform: scale(1.35) } }
@keyframes tvg-pop { 0% { opacity: 0; transform: scale(2.2) } 35% { opacity: 1; transform: scale(1) } 80% { opacity: 1 } 100% { opacity: 0; transform: scale(.7) } }
@keyframes tvg-pulse { 0%,100% { opacity: .35 } 50% { opacity: 1 } }
@keyframes tvg-spin { to { transform: rotate(360deg) } }
@keyframes tvg-flag { 0%,100% { transform: rotate(-8deg) } 50% { transform: rotate(8deg) } }
@keyframes tvg-bounce { 0% { transform: translateY(-40px) scale(.4); opacity: 0 } 55% { transform: translateY(6px) scale(1.1); opacity: 1 } 75% { transform: translateY(-4px) scale(.97) } 100% { transform: none } }
@keyframes tvg-shine { from { background-position: -200% 0 } to { background-position: 200% 0 } }
@keyframes tvg-confetti { 0% { transform: translate3d(0,-10vh,0) rotate(0) } 100% { transform: translate3d(var(--dx),110vh,0) rotate(var(--r)) } }
@keyframes tvg-leave-out { to { opacity: 0; transform: translateY(-30px) } }
.tvg-veil { position: fixed; inset: 0; z-index: 4000; display: flex; align-items: center; justify-content: center; font-family: inherit; }
.tvg-card { width: min(520px, 92vw); max-height: 86vh; overflow: auto; border-radius: 14px; padding: 22px 24px; color: #e6e9f0;
  background: linear-gradient(160deg, #1b2030 0%, #131722 70%); border: 1px solid rgba(255,255,255,.08); box-shadow: 0 20px 60px rgba(0,0,0,.55); animation: tvg-rise .5s cubic-bezier(.2,.8,.2,1) both; }
.tvg-row { display: flex; gap: 8px; font-size: 13px; padding: 5px 0; border-bottom: 1px solid rgba(255,255,255,.06); animation: tvg-rise .45s both; }
.tvg-row b { min-width: 130px; color: #8f96a8; font-weight: 500; }
.tvg-title { font-size: 22px; font-weight: 700; margin: 0 0 4px; }
.tvg-muted { color: #8f96a8; font-size: 13px; }
.tvg-dots span { display: inline-block; width: 7px; height: 7px; margin: 0 3px; border-radius: 50%; background: #2962ff; animation: tvg-pulse 1s infinite; }
.tvg-dots span:nth-child(2) { animation-delay: .2s } .tvg-dots span:nth-child(3) { animation-delay: .4s }
.tvg-count { position: absolute; font-size: 120px; font-weight: 800; color: #fff; text-shadow: 0 0 40px rgba(41,98,255,.8); animation: tvg-pop .8s ease-out both; pointer-events: none; }
.tvg-trophy { font-size: 72px; line-height: 1; animation: tvg-bounce .9s cubic-bezier(.2,.8,.2,1) both; filter: drop-shadow(0 6px 18px rgba(255,193,7,.45)); }
.tvg-winner { font-size: 26px; font-weight: 800; background: linear-gradient(90deg, #ffd54f, #fff8e1, #ffb300, #ffd54f); background-size: 200% 100%;
  -webkit-background-clip: text; background-clip: text; color: transparent; animation: tvg-shine 3s linear infinite; }
.tvg-confetti i { position: fixed; top: 0; width: 8px; height: 14px; border-radius: 2px; animation: tvg-confetti linear forwards; pointer-events: none; }
.tvg-btn { margin-top: 16px; padding: 8px 18px; border-radius: 8px; border: none; background: #2962ff; color: #fff; font-weight: 600; cursor: pointer; }
@keyframes tvg-join { 0% { opacity: 0; transform: scale(.3) translateY(20px) } 60% { opacity: 1; transform: scale(1.12) } 100% { transform: none } }
@keyframes tvg-go { to { opacity: 0; transform: scale(.4) translateY(-20px) } }
@keyframes tvg-feed { from { opacity: 0; transform: translateX(-16px) } to { opacity: 1; transform: none } }
.tvg-people { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 12px; }
.tvg-person { width: 72px; text-align: center; font-size: 11px; animation: tvg-join .55s cubic-bezier(.2,.8,.2,1) both; }
.tvg-person.away { opacity: .35; animation: none; }
.tvg-person.gone { animation: tvg-go .6s ease-in forwards; }
.tvg-face { width: 48px; height: 48px; margin: 0 auto 4px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: 700; font-size: 18px; color: #fff; overflow: hidden; box-shadow: 0 0 0 2px rgba(255,255,255,.12); }
.tvg-person:not(.away) .tvg-face { box-shadow: 0 0 0 2px #089981, 0 0 14px rgba(8,153,129,.5); }
.tvg-feed div { font-size: 12px; padding: 2px 0; animation: tvg-feed .4s both; }
@media (prefers-reduced-motion: reduce) {
  .tvg-person, .tvg-person.gone, .tvg-feed div { animation-duration: .01s !important; }
  .tvg-card, .tvg-row, .tvg-trophy, .tvg-count { animation-duration: .01s !important; }
  .tvg-confetti, .tvg-winner { animation: none !important; }
}
`;

const fmtDate = (t: number) => new Date(t * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

// The game's details, as the organiser shows them before joining
function details(g: Game): [string, string][] {
  const show: PreviewParts = { ...DEFAULT_PREVIEW, ...(g.preview_parts || {}) };
  const out: [string, string][] = [];
  if (show.organiser) out.push(["Organiser", g.owner_name]);
  if (show.chart) out.push(["Chart", `${g.symbol} · ${g.interval_label || g.interval}`]);
  if (show.dates) out.push(["From", `${fmtDate(g.start_time)}${g.end_time ? ` to ${fmtDate(g.end_time)}` : ""}`]);
  if (show.time_limit && g.duration_minutes) out.push(["Time to play", `${g.duration_minutes} min`]);
  if (show.balance) out.push(["Starting balance", `$${g.starting_balance.toLocaleString()}`]);
  if (show.scoring) out.push(["Winner by", g.scoring_label]);
  if (show.mode) out.push(["Mode", g.mode === "team" ? `Teams${g.me?.team ? ` · you're in ${g.me.team}` : ""}` : "Every player for themselves"]);
  if (show.limits) {
    const l = [g.min_trades ? `at least ${g.min_trades} trade${g.min_trades > 1 ? "s" : ""}` : "", g.max_trades ? `at most ${g.max_trades} trades` : "",
      g.max_qty ? `size up to ${g.max_qty}` : "", g.require_sl ? "a stop-loss on every trade" : ""].filter(Boolean);
    if (l.length) out.push(["Rules", l.join(", ")]);
  }
  if (show.players) out.push(["Players", String(g.leaderboard?.length ?? g.member_count)]);
  if (show.player_names && g.leaderboard?.length) out.push(["Playing", g.leaderboard.map(r => r.name).join(", ")]);
  return out;
}

// The rules, read before the game starts (and beside the chart while playing: GamePlayer)
function RulesBox({ g }: { g: Game }) {
  const rules = playRules(g);
  return (
    <div data-name="game-zone-rules" style={{ marginTop: 14, padding: "10px 12px", borderRadius: 8, background: g.restrict?.strict ? "rgba(242,54,69,.10)" : "rgba(255,255,255,.05)", border: `1px solid ${g.restrict?.strict ? "rgba(242,54,69,.4)" : "rgba(255,255,255,.1)"}`, fontSize: 13, textAlign: "left" }}>
      <b>{g.restrict?.strict ? "🔒 Strict game: the rules" : "📋 The rules"}</b>
      <ul style={{ margin: "6px 0 0", paddingLeft: 18, lineHeight: 1.5 }}>{rules.map((t, i) => <li key={i}>{t}</li>)}</ul>
    </div>
  );
}

function Confetti() {
  const [pieces] = useState(() => Array.from({ length: 48 }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 0.8, dur: 2.4 + Math.random() * 1.8,
    dx: `${(Math.random() - 0.5) * 30}vw`, r: `${(Math.random() - 0.5) * 1080}deg`,
    color: ["#ffd54f", "#2962ff", "#089981", "#f23645", "#ab47bc", "#ffffff"][i % 6],
  })));
  return <div className="tvg-confetti" aria-hidden>{pieces.map((p, i) => (
    <i key={i} style={{ left: `${p.left}vw`, background: p.color, animationDuration: `${p.dur}s`, animationDelay: `${p.delay}s`, ["--dx" as any]: p.dx, ["--r" as any]: p.r }} />
  ))}</div>;
}

export default function GameStage() {
  const { user } = useAuth();
  const play = useGamePlay();
  const [event, setEvent] = useState<StageEvent | null>(null);
  // The waiting zone: shown from Play; "count" once the chart is ready, then "open" as it lifts
  const [zone, setZone] = useState<null | "wait" | "count" | "open">(null);
  const [count, setCount] = useState(3);
  const shownAt = useRef(0);

  // ---- the waiting zone
  const loading = play.phase === "loading" || play.phase === "waiting" || play.phase === "starting";
  useEffect(() => {
    if (loading && zone === null) { setZone("wait"); shownAt.current = Date.now(); }
    if (play.phase === "idle" && zone) setZone(null);   // (it couldn't start)
  }, [loading, play.phase, zone]);
  useEffect(() => {
    if (zone !== "wait" || play.phase !== "playing") return;
    // (long enough to read the details, even when the chart was quick)
    const t = setTimeout(() => { setCount(3); setZone("count"); }, Math.max(0, 2500 - (Date.now() - shownAt.current)));
    return () => clearTimeout(t);
  }, [zone, play.phase]);
  useEffect(() => {
    if (zone !== "count") return;
    const t = setTimeout(() => { if (count > 0) setCount(count - 1); else setZone("open"); }, count > 0 ? 800 : 700);
    return () => clearTimeout(t);
  }, [zone, count]);
  useEffect(() => {
    if (zone !== "open") return;
    const t = setTimeout(() => setZone(null), 650);
    return () => clearTimeout(t);
  }, [zone]);

  // ---- leaving and the winners
  useEffect(() => {
    const on = (e: Event) => setEvent((e as CustomEvent).detail as StageEvent);
    window.addEventListener(GAME_STAGE_EVENT, on);
    return () => window.removeEventListener(GAME_STAGE_EVENT, on);
  }, []);
  useEffect(() => {
    if (!event) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setEvent(null); };
    window.addEventListener("keydown", onKey);
    // (leaving goes by itself; the winners stay until closed)
    const t = event.kind === "leave" ? setTimeout(() => setEvent(cur => (cur === event ? null : cur)), 4200) : null;
    return () => { window.removeEventListener("keydown", onKey); if (t) clearTimeout(t); };
  }, [event]);
  // After playing: the game they played is checked now and then until it ends, for its winners
  const over = play.phase === "over" ? play.token : null;
  useEffect(() => {
    if (!over || !user) return;
    let gone = false;
    const check = () => gamesApi<Game>(user.uid, `${encodeURIComponent(over)}/`).then(g => { if (!gone && g.status === "finished") announceWinnersOnce(g); }).catch(() => {});
    check();
    const t = setInterval(() => { if (document.visibilityState === "visible") check(); }, 15000);
    return () => { gone = true; clearInterval(t); };
  }, [over, user]);

  const lobby = useGameLobby();
  // (the game's own waiting zone is up: the lobby's done; it couldn't start: back to the lobby's end)
  useEffect(() => { if (lobby && zone && play.game && play.token === lobby) gameLobby.set(null); }, [lobby, zone, play.game, play.token]);
  const g = play.game;
  return (
    <>
      <style>{CSS}</style>
      {lobby && user && !(zone && g) && <Lobby uid={user.uid} token={lobby} />}
      {zone && g && (
        <div className="tvg-veil" data-name="game-waiting-zone" role="dialog" aria-label={`${g.name}: getting ready`}
          style={{ background: "radial-gradient(circle at 50% 40%, rgba(41,98,255,.28), rgba(10,12,18,.94) 70%)",
            animation: zone === "open" ? "tvg-open .65s ease-in forwards" : "tvg-fade-in .3s both", pointerEvents: zone === "open" ? "none" : "auto" }}>
          {zone === "count" ? (
            <div key={count} className="tvg-count" data-name="game-countdown">{count > 0 ? count : "Go!"}</div>
          ) : (
            <div className="tvg-card">
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ fontSize: 30, display: "inline-block", animation: "tvg-flag 1.2s ease-in-out infinite", transformOrigin: "bottom left" }} aria-hidden>🏁</span>
                <div>
                  <div className="tvg-title">{g.name}</div>
                  <div className="tvg-muted">The waiting zone</div>
                </div>
              </div>
              {(g.preview_parts?.prize ?? true) && g.prize && <div style={{ margin: "14px 0 4px", padding: "8px 12px", borderRadius: 8, background: "rgba(255,193,7,.12)", color: "#ffca28", animation: "tvg-rise .5s .1s both" }}>🏆 {g.prize}</div>}
              {(g.preview_parts?.description ?? true) && g.description && <div style={{ whiteSpace: "pre-wrap", fontSize: 13, margin: "10px 0", animation: "tvg-rise .5s .15s both" }}>{g.description}</div>}
              <div style={{ marginTop: 8 }}>
                {details(g).map(([k, v], i) => <div key={k} className="tvg-row" style={{ animationDelay: `${0.2 + i * 0.06}s` }}><b>{k}</b><span>{v}</span></div>)}
              </div>
              <RulesBox g={g} />
              <div style={{ marginTop: 16, display: "flex", alignItems: "center", gap: 10 }} className="tvg-muted">
                <span className="tvg-dots" aria-hidden><span /><span /><span /></span>
                {play.phase === "playing" ? "Ready: get set…" : "Opening the game's chart at its first bar…"}
              </div>
            </div>
          )}
        </div>
      )}

      {event?.kind === "leave" && (
        <div className="tvg-veil" data-name="game-leave" role="dialog" aria-label="Your game is over" onClick={() => setEvent(null)}
          style={{ background: "rgba(10,12,18,.72)", animation: "tvg-fade-in .3s both, tvg-leave-out .5s 3.7s forwards" }}>
          <div className="tvg-card" style={{ textAlign: "center" }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 54, display: "inline-block", animation: "tvg-flag .9s ease-in-out 3", transformOrigin: "bottom left" }} aria-hidden>🏁</div>
            <div className="tvg-title" style={{ marginTop: 8 }}>You're out of {event.game.name}</div>
            <div className="tvg-muted">{event.why}</div>
            <div style={{ fontSize: 34, fontWeight: 800, margin: "14px 0 4px", color: event.pnl >= 0 ? "#089981" : "#f23645", animation: "tvg-bounce .7s .2s both" }}>
              {event.game.kind === "predict" ? (event.game.me?.prediction ? `Your call: ${event.game.me.prediction.direction === "up" ? "▲ Up" : "▼ Down"}${event.game.me.prediction.target ? ` to ${event.game.me.prediction.target}` : ""}` : "No call made")
                : `${event.pnl >= 0 ? "+" : ""}${formatScore("net_pnl", event.pnl)}`}
            </div>
            <div className="tvg-muted">{event.game.status === "finished" ? "The results are in." : "The winners are announced when the game ends."}</div>
            <button type="button" className="tvg-btn" onClick={() => setEvent(null)}>OK</button>
          </div>
        </div>
      )}

      {event?.kind === "winners" && <Winners g={event.game} onClose={() => setEvent(null)} />}
    </>
  );
}

function Winners({ g, onClose }: { g: Game; onClose: () => void }) {
  const team = g.mode === "team" && (g.teams?.length ?? 0) > 0;
  const firstTeams = team ? g.teams.filter(t => t.rank === 1) : [];
  const firstPlayers = team ? g.leaderboard.filter(r => firstTeams.some(t => t.team === r.team)) : g.leaderboard.filter(r => r.rank === 1);
  const podium = team ? [] : g.leaderboard.filter(r => r.rank && r.rank <= 3).slice(0, 6);
  const names = team ? firstTeams.map(t => t.team) : firstPlayers.map(r => r.name);
  const many = names.length > 1;
  return (
    <div className="tvg-veil" data-name="game-winners" role="dialog" aria-label={`${g.name}: winners`} onClick={onClose}
      style={{ background: "radial-gradient(circle at 50% 35%, rgba(255,193,7,.22), rgba(10,12,18,.92) 70%)", animation: "tvg-fade-in .4s both" }}>
      {names.length > 0 && <Confetti />}
      <div className="tvg-card" style={{ textAlign: "center" }} onClick={e => e.stopPropagation()}>
        <div className="tvg-trophy" aria-hidden>🏆</div>
        <div className="tvg-muted" style={{ marginTop: 10 }}>{g.name} has ended</div>
        {names.length ? <>
          <div className="tvg-muted" style={{ marginTop: 12, textTransform: "uppercase", letterSpacing: 2, fontSize: 11 }}>{many ? (team ? "The winning teams" : "The winners") : (team ? "The winning team" : "The winner")}</div>
          <div className="tvg-winner" data-name="game-winner-names" style={{ animationDelay: ".3s" }}>{names.join(" & ")}</div>
          {team && <div className="tvg-muted" style={{ marginTop: 4 }}>{firstPlayers.map(r => r.name).join(", ")}</div>}
          {g.prize && <div style={{ marginTop: 10, color: "#ffca28" }}>Prize: {g.prize}</div>}
        </> : <div className="tvg-title" style={{ marginTop: 12 }}>No winner: nobody met the game's rules</div>}
        {podium.length > 0 && (
          <div style={{ marginTop: 16 }}>
            {podium.map((r, i) => (
              <div key={r.uid} className="tvg-row" style={{ justifyContent: "space-between", animationDelay: `${0.5 + i * 0.12}s` }}>
                <span>{r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : "🥉"} {r.name}</span>
                <span style={{ color: "#8f96a8" }}>{formatScore(g.score_kind, r.score)}</span>
              </div>
            ))}
          </div>
        )}
        {g.leaderboard.length > 0 && (
          <div data-name="game-final-board" style={{ marginTop: 16, maxHeight: 240, overflowY: "auto", textAlign: "left" }}>
            <div className="tvg-muted" style={{ textTransform: "uppercase", letterSpacing: 2, fontSize: 11, marginBottom: 4 }}>Leaderboard</div>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead><tr className="tvg-muted" style={{ fontSize: 11 }}><th style={{ textAlign: "left" }}>#</th><th style={{ textAlign: "left" }}>Player</th><th style={{ textAlign: "right" }}>Score</th><th style={{ textAlign: "right" }}>Trades</th><th style={{ textAlign: "right" }}>{g.race?.metric ? "Time to goal" : "Time"}</th></tr></thead>
              <tbody>{g.leaderboard.map(r => (
                <tr key={r.uid} style={{ borderTop: "1px solid rgba(255,255,255,.08)" }}>
                  <td style={{ padding: "3px 4px" }}>{r.rank ?? "–"}</td>
                  <td style={{ padding: "3px 4px" }}><PlayerName r={r as any} token={g.token} />{!r.ranked && r.reason ? <div className="tvg-muted" style={{ fontSize: 11 }}>{r.reason}</div> : null}</td>
                  <td style={{ padding: "3px 4px", textAlign: "right" }}>{r.ranked ? formatScore(g.score_kind, r.score) : "–"}</td>
                  <td style={{ padding: "3px 4px", textAlign: "right" }}>{r.stats?.trades ?? 0}</td>
                  <td style={{ padding: "3px 4px", textAlign: "right" }}>{fmtTook((r as any).took_s)}</td>
                </tr>))}</tbody>
            </table>
          </div>
        )}
        {team && (g.teams?.length ?? 0) > 1 && (
          <div style={{ marginTop: 16 }}>
            {g.teams.slice(0, 5).map((t, i) => (
              <div key={t.team} className="tvg-row" style={{ justifyContent: "space-between", animationDelay: `${0.5 + i * 0.12}s` }}>
                <span>{t.rank === 1 ? "🥇" : t.rank === 2 ? "🥈" : t.rank === 3 ? "🥉" : `#${t.rank ?? "-"}`} {t.team}</span>
                <span style={{ color: "#8f96a8" }}>{t.score == null ? "-" : formatScore(g.score_kind, t.score)}</span>
              </div>
            ))}
          </div>
        )}
        <button type="button" className="tvg-btn" onClick={onClose} data-name="game-winners-close">Close</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the waiting zone before the start

const COLORS = ["#2962ff", "#089981", "#ab47bc", "#ef6c00", "#00838f", "#c2185b", "#5d4037", "#3949ab"];
const colorOf = (uid: string) => COLORS[uid.split("").reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const photo = (src: string) => (src && !src.startsWith("http") && BACKEND_URL.startsWith("http") ? BACKEND_URL + src : src);

function Face({ p }: { p: { uid: string; name: string; avatar?: string } }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="tvg-face" style={{ background: colorOf(p.uid) }}>
      {p.avatar && !broken ? <img src={photo(p.avatar)} alt="" width={48} height={48} style={{ objectFit: "cover" }} onError={() => setBroken(true)} />
        : (p.name || "?").trim().charAt(0).toUpperCase()}
    </div>
  );
}

function Lobby({ uid, token }: { uid: string; token: string }) {
  const [g, setG] = useState<Game | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feed, setFeed] = useState<{ id: number; text: string; join: boolean }[]>([]);
  const [gone, setGone] = useState<LobbyPerson[]>([]);   // just left: shown leaving for a moment
  const prev = useRef<Map<string, LobbyPerson> | null>(null);
  const prevCount = useRef<number | null>(null);
  const feedId = useRef(0);
  const [closing, setClosing] = useState(false);
  const started = useRef(false);   // (the game began: Play once; the waiting zone takes over from here)

  const leave = () => { setClosing(true); setTimeout(() => gameLobby.set(null), 450); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") leave(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    let stop = false;
    const note = (text: string, join: boolean) => setFeed(f => [{ id: ++feedId.current, text, join }, ...f].slice(0, 5));
    const load = () => gamesApi<Game>(uid, `${encodeURIComponent(token)}/?lobby=1`).then(x => {
      if (stop) return;
      if ((x as any).preview || !x.me?.plays) { setError("Only the game's players wait here"); return; }
      setG(x);
      setError(null);
      // The organiser started it: straight into the game (the countdown follows)
      if (x.status === "running") { if (!started.current) { started.current = true; window.dispatchEvent(new CustomEvent(PLAY_GAME_EVENT, { detail: { token: x.token } })); } return; }
      if (x.status === "finished") { setError("This game has ended"); return; }
      // Who came and went since the last look
      const lobby = x.lobby;
      if (lobby?.people) {
        const now = new Map(lobby.people.filter(p => p.here).map(p => [p.uid, p] as [string, LobbyPerson]));
        if (prev.current) {
          now.forEach((p, k) => { if (!prev.current!.has(k)) note(`${k === uid ? "You" : p.name} joined the waiting zone`, true); });
          const left: LobbyPerson[] = [];
          prev.current.forEach((p, k) => { if (!now.has(k)) { left.push(p); note(`${p.name} left`, false); } });
          if (left.length) { setGone(gs => [...gs, ...left]); setTimeout(() => setGone(gs => gs.filter(p => !left.includes(p))), 650); }
        }
        prev.current = now;
      } else if (lobby) {
        if (prevCount.current !== null && lobby.here_count !== prevCount.current) {
          note(lobby.here_count > prevCount.current ? "A player joined the waiting zone" : "A player left", lobby.here_count > prevCount.current);
        }
        prevCount.current = lobby.here_count;
      }
    }).catch(e => { if (!stop) setError(e?.status === 404 ? "This game was deleted" : e?.message || "Couldn't reach the game"); });
    load();
    const t = setInterval(load, 2000);
    return () => { stop = true; clearInterval(t); };
  }, [uid, token]);

  const lobby = g?.lobby;
  const here = lobby?.people?.filter(p => p.here) || [];
  const away = lobby?.people?.filter(p => !p.here) || [];
  return (
    <div className="tvg-veil" data-name="game-lobby" role="dialog" aria-label={g ? `${g.name}: the waiting zone` : "The waiting zone"}
      style={{ background: "radial-gradient(circle at 50% 40%, rgba(41,98,255,.28), rgba(10,12,18,.94) 70%)", animation: closing ? "tvg-leave-out .45s forwards" : "tvg-fade-in .35s both" }}>
      <div className="tvg-card" style={{ width: "min(620px, 94vw)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 30, display: "inline-block", animation: "tvg-flag 1.2s ease-in-out infinite", transformOrigin: "bottom left" }} aria-hidden>🏁</span>
          <div style={{ flex: 1 }}>
            <div className="tvg-title">{g?.name || "…"}</div>
            <div className="tvg-muted">The waiting zone · the game starts when the organiser starts it</div>
          </div>
          <button type="button" onClick={leave} data-name="game-lobby-leave" style={{ background: "none", border: "1px solid rgba(255,255,255,.2)", color: "#e6e9f0", borderRadius: 8, padding: "4px 10px", cursor: "pointer" }}>Leave</button>
        </div>
        {error && <div style={{ color: "#f23645", marginTop: 12 }}>{error}</div>}
        {g && <>
          {(g.preview_parts?.prize ?? true) && g.prize && <div style={{ margin: "14px 0 4px", padding: "8px 12px", borderRadius: 8, background: "rgba(255,193,7,.12)", color: "#ffca28" }}>🏆 {g.prize}</div>}
          {(g.preview_parts?.description ?? true) && g.description && <div style={{ whiteSpace: "pre-wrap", fontSize: 13, margin: "10px 0" }}>{g.description}</div>}
          <div>{details(g).filter(([k]) => k !== "Players" && k !== "Playing").map(([k, v], i) => <div key={k} className="tvg-row" style={{ animationDelay: `${i * 0.05}s` }}><b>{k}</b><span>{v}</span></div>)}</div>
          <RulesBox g={g} />
          {lobby && (
            <div style={{ marginTop: 14 }} data-name="game-lobby-players">
              <div className="tvg-muted"><b style={{ color: "#e6e9f0" }}>{lobby.here_count}</b> of {lobby.count} player{lobby.count === 1 ? "" : "s"} in the waiting zone</div>
              {lobby.people ? (
                <div className="tvg-people">
                  {here.map(p => <div key={p.uid} className="tvg-person" title={p.team ? `${p.name} · ${p.team}` : p.name}><Face p={p} /><div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.uid === uid ? "You" : p.name}</div>{p.team && <div className="tvg-muted" style={{ fontSize: 10 }}>{p.team}</div>}</div>)}
                  {gone.map(p => <div key={`gone-${p.uid}`} className="tvg-person gone"><Face p={p} /><div>{p.name}</div></div>)}
                  {away.map(p => <div key={`away-${p.uid}`} className="tvg-person away" title={`${p.name}: joined the game, not here now`}><Face p={p} /><div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div></div>)}
                </div>
              ) : (
                <div className="tvg-people" aria-hidden>
                  {Array.from({ length: Math.min(lobby.here_count, 40) }, (_, i) => <div key={i} className="tvg-person" style={{ width: 52 }}><div className="tvg-face" style={{ background: COLORS[i % COLORS.length] }}>👤</div></div>)}
                </div>
              )}
            </div>
          )}
          {feed.length > 0 && <div className="tvg-feed" style={{ marginTop: 12 }} aria-live="polite">{feed.map(f => <div key={f.id} style={{ color: f.join ? "#26a69a" : "#8f96a8" }}>{f.join ? "→" : "←"} {f.text}</div>)}</div>}
          <div style={{ marginTop: 16, display: "flex", alignItems: "center", gap: 10 }} className="tvg-muted">
            <span className="tvg-dots" aria-hidden><span /><span /><span /></span> Waiting for the organiser to start…
          </div>
        </>}
      </div>
    </div>
  );
}
