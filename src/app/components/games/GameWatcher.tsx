"use client";

// Watching a trading game's players live (backend core/game_watch.py).
//
// GameStreamer — on a player's chart while they play: sends the bar they're on, their drawings,
// positions and orders and their equity as they change, and their cursor as it moves.
//
// GameWatcher (default) — the organiser's / a controller's tab (/chart?game=<token>&watch=<uid>,
// opened from the Live tab): the game's chart in replay, kept on the player's bar, with the
// player's drawings, their positions and orders as lines and their cursor; a bar at the top to
// switch to another player. Nothing here is saved: the drawings are the player's, shown only.

import TvSelect from "@/app/components/ui/TvSelect";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useReplay } from "../ReplayContext";
import { useDrawing, type BaseDrawing } from "../drawing/core/DrawingContext";
import { engine } from "@/app/trading/store";
import { positionViews } from "@/app/trading/engine";
import { freshAccount } from "@/app/analytics/sessions";
import { chartPane, logicalToTime, timeToLogical } from "@/app/lib/collab/chartGeometry";
import { cleanDrawings } from "@/app/lib/drawingData";
import { applyGameLook, restoreGameLook } from "@/app/lib/gameLook";
import { isGameData, registerGameData } from "@/app/lib/gameData";
import { registerVoiceFunctions } from "@/app/lib/voice/registry";
import { formatScore, gameSocket, gamesApi, gameWatch, useGamePlay, watchLink, type Game } from "@/app/lib/games";

type Line = { kind: "position" | "sl" | "tp" | "limit" | "stop"; side: string; qty: number; price: number };
type WatchState = { bar_time: number | null; drawings: BaseDrawing[]; lines: Line[]; equity: number; pnl: number; open_pnl: number };

// ---------------------------------------------------------------- the player's side

export function GameStreamer() {
  const { user } = useAuth();
  const play = useGamePlay();
  const { drawings } = useDrawing();
  const { replayIndex, getReplayTime } = useReplay();
  const token = play.phase === "playing" && play.game ? play.game.token : null;
  const sockRef = useRef<WebSocket | null>(null);
  const drawingsRef = useRef(drawings);
  drawingsRef.current = drawings;
  const [kick, setKick] = useState(0);

  // The connection while playing (back after a drop)
  useEffect(() => {
    if (!token || !user) return;
    let closed = false, retry: ReturnType<typeof setTimeout> | null = null;
    const open = () => {
      const ws = gameSocket(token, user.uid);
      sockRef.current = ws;
      ws.onopen = () => setKick(k => k + 1);
      ws.onclose = () => { if (sockRef.current === ws) sockRef.current = null; if (!closed) retry = setTimeout(open, 3000); };
    };
    open();
    return () => { closed = true; if (retry) clearTimeout(retry); sockRef.current?.close(); sockRef.current = null; };
  }, [token, user]);

  // The state, a moment after anything changes
  useEffect(() => {
    if (!token) return;
    const g = play.game!;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastJson = "";
    const push = () => {
      timer = null;
      const ws = sockRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || !engine.inReplay()) return;
      const st = engine.getState();
      const acc = st.accounts.find(a => a.id === st.activeAccountId);
      const lines: Line[] = [];
      for (const p of positionViews(st)) {
        lines.push({ kind: "position", side: p.side, qty: p.qty, price: p.avgPrice });
        const sl = p.slOrders[0], tp = p.tpOrders[0];
        if (sl) lines.push({ kind: "sl", side: p.side, qty: p.qty, price: (sl.stopPrice ?? sl.limitPrice)! });
        if (tp) lines.push({ kind: "tp", side: p.side, qty: p.qty, price: (tp.limitPrice ?? tp.stopPrice)! });
      }
      const book = acc ? st.books[acc.id] : null;
      for (const o of book?.orders || []) {
        if (o.status !== "working" || o.role !== "entry") continue;
        const price = o.type === "stop" ? o.stopPrice : o.limitPrice ?? o.stopPrice;
        if (price != null && (o.type === "limit" || o.type === "stop")) lines.push({ kind: o.type, side: o.side, qty: o.qty, price });
      }
      const openPnl = positionViews(st).reduce((a, p) => a + (p.pnl || 0), 0);
      const equity = (acc?.balance ?? g.starting_balance) + openPnl;
      const state: WatchState = { bar_time: getReplayTime(), drawings: drawingsRef.current, lines, equity, pnl: equity - g.starting_balance, open_pnl: openPnl };
      const json = JSON.stringify(state);
      if (json === lastJson) return;
      lastJson = json;
      ws.send(JSON.stringify({ type: "state", state }));
    };
    const schedule = () => { if (!timer) timer = setTimeout(push, 250); };
    schedule();
    const unsub = engine.subscribe(schedule);
    return () => { unsub(); if (timer) clearTimeout(timer); };
  }, [token, drawings, replayIndex, kick, getReplayTime, play.game]);

  // The cursor (at most ~15 a second)
  useEffect(() => {
    if (!token) return;
    let last = 0;
    const onMove = (e: PointerEvent) => {
      const now = Date.now();
      if (now - last < 66) return;
      const ws = sockRef.current, pane = chartPane();
      const chart = (window as any).__chartInstance, series = (window as any).__chartSeries;
      if (!ws || ws.readyState !== WebSocket.OPEN || !pane || !chart || !series) return;
      const x = e.clientX - pane.left, y = e.clientY - pane.top;
      let time: number | null = null, price: number | null = null;
      if (x >= 0 && y >= 0 && x <= pane.width && y <= pane.height) {
        try {
          const logical = chart.timeScale().coordinateToLogical(x);
          time = logical != null ? logicalToTime(logical) : null;
          price = time != null ? series.coordinateToPrice(y) : null;
        } catch { time = null; price = null; }
      }
      last = now;
      ws.send(JSON.stringify({ type: "cursor", time, price }));
    };
    window.addEventListener("pointermove", onMove, { passive: true, capture: true });
    return () => window.removeEventListener("pointermove", onMove, { capture: true } as any);
  }, [token]);

  return null;
}

// ---------------------------------------------------------------- the organiser's side

export default function GameWatcher({ symbol, interval, onSymbol, onInterval }: {
  symbol: string; interval: string; onSymbol: (s: string) => void; onInterval: (interval: string, label: string) => void;
}) {
  const { user } = useAuth();
  const { mode, seekToTime, getReplayTime } = useReplay();
  const { applyRemoteDrawings } = useDrawing();
  const [params] = useState(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search)));
  const token = params?.get("game") || null;
  const [who, setWho] = useState<string | null>(() => params?.get("watch") || null);
  const [game, setGame] = useState<Game | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<"loading" | "waiting" | "starting" | "on">("loading");
  const [state, setState] = useState<WatchState | null>(null);
  const [seenAt, setSeenAt] = useState<number | null>(null);
  const [cursor, setCursor] = useState<{ time: number | null; price: number | null } | null>(null);
  const sockRef = useRef<WebSocket | null>(null);
  const live = useRef({ symbol, interval });
  live.current = { symbol, interval };
  const active = !!token && !!who;

  useEffect(() => { gameWatch.set(active); return () => gameWatch.set(false); }, [active]);

  // The game (and everyone in it, for switching), every few seconds
  useEffect(() => {
    if (!active || !user) return;
    let gone = false;
    const load = () => gamesApi<Game>(user.uid, `${encodeURIComponent(token!)}/`).then(g => {
      if (gone) return;
      if ((g as any).preview || !g.me?.perms.manage) { setError("Only the organiser and controllers can watch players"); return; }
      setGame(g);
    }).catch(e => { if (!gone) setError(e?.message || "Couldn't open the game"); });
    load();
    const t = setInterval(load, 5000);
    return () => { gone = true; clearInterval(t); };
  }, [active, user, token]);

  // The game's chart, then replay from its first bar (a throwaway account: nothing is traded here)
  const gameKey = game ? `${game.symbol}|${game.interval}` : null;
  useEffect(() => {
    if (!game || phase !== "loading") return;
    if (isGameData(game.symbol) && user) registerGameData(game.symbol, user.uid, game.token);
    if (live.current.symbol !== game.symbol) onSymbol(game.symbol);
    if (live.current.interval !== game.interval) onInterval(game.interval, game.interval_label || game.interval);
    setPhase("waiting");
  }, [gameKey, phase]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (phase !== "waiting" || !game) return;
    const timer = setInterval(() => {
      const w = window as any;
      if (w.__chartDataKey !== `${game.symbol}|${game.interval}` || !(w.__chartFullData?.length > 0)) return;
      clearInterval(timer);
      if (mode === "active") { setPhase("on"); return; }
      engine.seedReplaySession({ account: freshAccount("Watching", game.starting_balance), book: {} as any });
      setPhase("starting");
      window.dispatchEvent(new CustomEvent("tv:replay-start", { detail: { kind: "saved", at: state?.bar_time ?? game.start_time } }));
    }, 400);
    return () => clearInterval(timer);
  }, [phase, game, mode, state?.bar_time]);
  useEffect(() => { if (phase === "starting" && mode === "active") setPhase("on"); }, [phase, mode]);

  // The connection: watch the chosen player
  useEffect(() => {
    if (!active || !user || !game) return;
    let closed = false, retry: ReturnType<typeof setTimeout> | null = null;
    const open = () => {
      const ws = gameSocket(token!, user.uid);
      sockRef.current = ws;
      ws.onopen = () => ws.send(JSON.stringify({ type: "watch", uid: who }));
      ws.onmessage = ev => {
        let m: any;
        try { m = JSON.parse(ev.data); } catch { return; }
        if (m.uid !== who) return;
        if (m.type === "state") { setState(m.state || null); setSeenAt(m.at ? m.at * 1000 : null); }
        else if (m.type === "cursor") setCursor({ time: m.time, price: m.price });
      };
      ws.onclose = () => { if (sockRef.current === ws) sockRef.current = null; if (!closed) retry = setTimeout(open, 3000); };
    };
    open();
    return () => { closed = true; if (retry) clearTimeout(retry); sockRef.current?.close(); sockRef.current = null; };
  }, [active, user, !!game, token, who]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setState(null); setCursor(null); setSeenAt(null); }, [who]);

  // Follow the player: their bar and their drawings
  useEffect(() => {
    if (phase !== "on" || !state) return;
    if (state.bar_time != null && getReplayTime() !== state.bar_time) seekToTime(state.bar_time);
    applyRemoteDrawings(() => cleanDrawings<BaseDrawing>(state.drawings), true);
  }, [phase, state, seekToTime, getReplayTime, applyRemoteDrawings]);

  // The game's look on the watching chart too; the organiser's own back after
  const lookKey = game ? JSON.stringify(game.look || {}) : null;
  useEffect(() => {
    if (!active || !game) return;
    applyGameLook(game.look || { theme: "" });
    return () => restoreGameLook();
  }, [active, lookKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Voice: watch another player, stop watching
  useEffect(() => {
    if (!active || !game) { registerVoiceFunctions("game-watch", null); return; }
    const pick = (uid: string) => { setWho(uid); const u = new URL(window.location.href); u.searchParams.set("watch", uid); window.history.replaceState(null, "", u.toString()); };
    registerVoiceFunctions("game-watch", [
      { name: "game_watch_player", signature: "game_watch_player(name) watches another player of this trading game (their chart, drawings and trades live)",
        run: a => {
          const q = String(a.name || "").toLowerCase().trim();
          const rows = game.leaderboard || [];
          const hit = rows.find(r => r.name.toLowerCase() === q) || rows.find(r => r.name.toLowerCase().includes(q));
          if (!hit) return `No player called ${a.name}. Players: ${rows.map(r => r.name).join(", ")}`;
          pick(hit.uid);
          return `Watching ${hit.name}`;
        } },
      { name: "game_watch_close", signature: "game_watch_close() stops watching the trading game's player and goes back to the game",
        run: () => { window.location.href = `/chart?game=${encodeURIComponent(game.token)}`; } },
    ]);
    return () => registerVoiceFunctions("game-watch", null);
  }, [active, game]);

  // Their lines and cursor follow the chart's scrolling and zooming
  const [, redraw] = useState(0);
  useEffect(() => {
    if (phase !== "on") return;
    const t = setInterval(() => redraw(n => n + 1), 250);
    return () => clearInterval(t);
  }, [phase]);

  if (!active) return null;
  const players = (game?.leaderboard || []);
  const me = players.find(p => p.uid === who);
  const name = me?.name || game?.members.find(m => m.uid === who)?.name || "Player";
  const ago = seenAt ? Math.round((Date.now() - seenAt) / 1000) : null;
  const memberDone = !!game?.members.find(m => m.uid === who)?.done || !!me?.done;
  const over = game?.status === "finished" ? "game over" : memberDone ? "finished" : null;
  const pane = phase === "on" ? chartPane() : null;
  const chart = (window as any).__chartInstance, series = (window as any).__chartSeries;
  const color = (k: Line["kind"], side: string) => (k === "sl" ? "#F23645" : k === "tp" ? "#089981" : side === "buy" ? "#2962ff" : "#e91e63");
  const lineLabel = (l: Line) => (l.kind === "position" ? `${l.side === "buy" ? "Long" : "Short"} ${Math.abs(l.qty)}` : l.kind === "sl" ? "Stop-loss" : l.kind === "tp" ? "Take-profit" : `${l.side === "buy" ? "Buy" : "Sell"} ${l.kind} ${l.qty}`);
  let cx: number | null = null, cy: number | null = null;
  if (pane && chart && series && cursor?.time != null && cursor.price != null) {
    try {
      const lg = timeToLogical(cursor.time);
      cx = lg != null ? chart.timeScale().logicalToCoordinate(lg) : null;
      cy = series.priceToCoordinate(cursor.price);
    } catch { cx = null; }
  }
  return (
    <>
      <div data-name="game-watch-bar" role="status"
        style={{ position: "fixed", top: 46, left: "50%", transform: "translateX(-50%)", zIndex: 2500, display: "flex", alignItems: "center", gap: 12, padding: "6px 12px", borderRadius: 8,
          background: "var(--tv-color-pane-bg, #1e222d)", color: "var(--tv-color-text, #d1d4dc)", border: "1px solid var(--tv-color-border, #363a45)", boxShadow: "0 4px 18px rgba(0,0,0,.3)", fontSize: 13, whiteSpace: "nowrap" }}>
        <span aria-hidden>👁</span>
        {error ? <span style={{ color: "#F23645" }}>{error}</span> : <>
          <span>Watching</span>
          <TvSelect value={who || ""} onChange={e => { setWho(e.target.value); const u = new URL(window.location.href); u.searchParams.set("watch", e.target.value); window.history.replaceState(null, "", u.toString()); }}
            aria-label="Player to watch" data-name="game-watch-player"
            style={{ background: "var(--tv-color-pane-bg, #1e222d)", color: "inherit", border: "1px solid var(--tv-color-border, #434651)", borderRadius: 6, padding: "2px 6px" }}>
            {players.map(p => <option key={p.uid} value={p.uid}>{p.name}{p.rank ? ` (#${p.rank})` : ""}</option>)}
            {!players.some(p => p.uid === who) && <option value={who || ""}>{name}</option>}
          </TvSelect>
          {state ? <>
            <span title="P&L, open trades included" style={{ fontWeight: 700, color: state.pnl >= 0 ? "#089981" : "#F23645" }}>{state.pnl >= 0 ? "+" : ""}{formatScore("net_pnl", state.pnl)}</span>
            {state.bar_time != null && <span>{new Date(state.bar_time * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>}
            <span style={{ color: "var(--tv-legend-args, #787b86)" }}>{over ?? (ago != null && ago < 10 ? "live" : ago != null ? `${ago}s ago` : "")}</span>
          </> : <span style={{ color: "var(--tv-legend-args, #787b86)" }}>{phase !== "on" ? "Opening the game's chart…" : "Waiting for them to play…"}</span>}
          <span style={{ color: "var(--tv-legend-args, #787b86)" }}>view only</span>
          <a href={game ? `/chart?game=${encodeURIComponent(game.token)}` : "/chart"} style={{ color: "#2962ff" }}>Close</a>
        </>}
      </div>
      {pane && chart && series && state && (
        <div aria-hidden data-name="game-watch-overlay" style={{ position: "fixed", left: pane.left, top: pane.top, width: pane.width, height: pane.height, pointerEvents: "none", overflow: "hidden", zIndex: 40 }}>
          {state.lines.map((l, i) => {
            let y: number | null = null;
            try { y = series.priceToCoordinate(l.price); } catch { y = null; }
            if (y == null || y < 0 || y > pane.height) return null;
            const c = color(l.kind, l.side);
            return (
              <div key={i} style={{ position: "absolute", left: 0, right: 0, top: y, borderTop: `1px ${l.kind === "position" ? "solid" : "dashed"} ${c}` }}>
                <span style={{ position: "absolute", left: 8, top: -10, height: 18, lineHeight: "18px", padding: "0 6px", borderRadius: 4, background: c, color: "#fff", fontSize: 11, whiteSpace: "nowrap" }}>{name} · {lineLabel(l)} @ {l.price}</span>
              </div>
            );
          })}
          {cx != null && cy != null && cx >= 0 && cy >= 0 && cx <= pane.width && cy <= pane.height && (
            <div style={{ position: "absolute", left: cx, top: cy, transition: "left 60ms linear, top 60ms linear" }}>
              <span style={{ position: "absolute", left: -4, top: -4, width: 8, height: 8, borderRadius: "50%", background: "#ff9800", boxShadow: "0 0 0 2px var(--tv-color-pane-bg)" }} />
              <span style={{ position: "absolute", left: 8, top: 6, height: 18, lineHeight: "18px", padding: "0 6px", borderRadius: 4, background: "#ff9800", color: "#fff", fontSize: 11, whiteSpace: "nowrap" }}>{name}</span>
            </div>
          )}
        </div>
      )}
    </>
  );
}

export { watchLink };
