"use client";

// Playing a trading game (lib/games.ts, backend core/games.py). "Play" in the Games panel switches
// the chart to the game's symbol and timeframe, then starts bar replay on the game's first bar in a
// fresh account with the game's starting balance — the same for every player. While it runs, the
// account's numbers go to the game every few seconds (and the leaderboard ranks them), a bar at
// the top shows the time left, the P&L and the rank, and the game's rules are watched: the biggest
// order size, a stop-loss on every position, the last bar and the time limit. Leaving the replay,
// or picking another bar, ends the player's game (going back to look at the future isn't allowed).

import TvSelect from "@/app/components/ui/TvSelect";
import { setGameRisk, setGamePositionOrders, sessionRiskPct, setSessionRiskPct } from "@/app/lib/positionOrders";
import GameStrict, { type StrictCounts } from "./GameStrict";
import GameCamera, { CameraGrid } from "./GameCamera";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useReplay } from "../ReplayContext";
import { engine, useEngineState } from "@/app/trading/store";
import { positionViews } from "@/app/trading/engine";
import { freshAccount } from "@/app/analytics/sessions";
import { formatScore, playRules, gameLedger, gameLive, gamePlay, gameStats, gamesApi, PLAY_GAME_EVENT, useGamePlay, type Game, gameCharts, pickedChart, pickChart, chartLabel, type GameChart } from "@/app/lib/games";
import { registerVoiceCommands } from "@/app/lib/voice/registry";
import { applyGameLook, restoreGameLook } from "@/app/lib/gameLook";
import { showGameStage } from "./GameStage";
import { isGameData, registerGameData, registerGameTicks } from "@/app/lib/gameData";
import { gameRules, openTeamRoom } from "@/app/lib/games";

const REPORT_MS = 3000;
const NO_SL_BARS = 3;   // a position may go this many bars without a stop-loss

const toast = (text: string) => window.dispatchEvent(new CustomEvent("tv:toast", { detail: { text } }));

export default function GamePlayer({ symbol, interval, onSymbol, onInterval }: {
  symbol: string; interval: string; onSymbol: (s: string) => void; onInterval: (interval: string, label: string) => void;
}) {
  const { user } = useAuth();
  const uid = user?.uid || null;
  const { mode, replayIndex, getReplayTime, stopReplay, isPlaying, togglePlay } = useReplay();
  const es = useEngineState();
  const play = useGamePlay();
  const { game, phase } = play;
  const live = useRef({ symbol, interval });
  live.current = { symbol, interval };
  const violation = useRef<string | null>(null);
  const noSlSince = useRef<Map<string, number>>(new Map());
  const reporting = useRef(false);
  // Every stop-loss / take-profit level, with the bar it was set on (the server checks them against the chart)
  const stopsRef = useRef<{ t: number; sl: number | null; tp: number | null; c?: string }[]>([]);
  const resumeAt = useRef<number | null>(null);   // switching charts in a replay game: the game's moment
  const ending = useRef(false);
  const beforeSymbol = useRef<string | null>(null);
  // Leaving the game window while playing: how often, for how long, other TradePilot tabs opened
  const awayRef = useRef({ count: 0, seconds: 0, tabs: 0 });
  const awaySince = useRef<number | null>(null);
  const strictRef = useRef<StrictCounts>({ fs_out: 0, offline: 0, offline_seconds: 0 });
  const confirming = useRef(false);   // (the Finish question's own dialog isn't leaving the window)
  const [showRules, setShowRules] = useState(false);
  const [clockSkew, setClockSkew] = useState(0);   // server time − this computer's
  const [now, setNow] = useState(Date.now());
  const skewRef = useRef(0); skewRef.current = clockSkew;
  // The game's current moment (unix s): the replay's bar, or in a live-market game the real time now
  // (the server's clock: the server takes its own anyway)
  const lastReplay = useRef<number | null>(null);   // the replay's moment (kept while on a live chart)
  const nowS = () => Math.floor((Date.now() + skewRef.current) / 1000);
  const onLive = () => { const p = gamePlay.get(); return p.game?.kind === "live" || !!p.chart?.live; };
  const barTime = useCallback((): number | null => {
    if (onLive()) return nowS();
    const t = getReplayTime();
    if (t !== null) lastReplay.current = t;
    return t;
  }, [getReplayTime]);   // eslint-disable-line react-hooks/exhaustive-deps
  // (what the server's replay checks go by: the replay's moment; a live-market game's is the server's clock)
  const reportBar = useCallback((): number | null => (gamePlay.get().game?.kind === "live" ? nowS() : onLive() ? lastReplay.current : barTime()), [barTime]);   // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Play: open the game's chart
  const start = useCallback(async (token: string) => {
    if (!uid) return;
    if (gamePlay.get().phase === "playing") { toast("You're already playing a game"); return; }
    gamePlay.set({ token, phase: "loading", error: null });
    try {
      const g = await gamesApi<Game>(uid, `${encodeURIComponent(token)}/`);
      if (g.status !== "running") throw new Error(g.status === "lobby" ? "The game hasn't started yet" : "This game has finished");
      if (!g.me?.plays) throw new Error("You're not a player in this game");
      if (g.me.done) throw new Error("You've already played this game");
      setClockSkew(new Date(g.server_now).getTime() - Date.now());
      if (mode !== "idle") stopReplay();
      violation.current = null;
      noSlSince.current = new Map();
      stopsRef.current = [];
      ending.current = false;
      // (the chart the player picked, of the game's charts)
      const c = pickedChart(g);
      resumeAt.current = null;
      lastReplay.current = null;
      gamePlay.set({ game: g, chart: c, phase: "waiting" });
      // (the game's own candles: the chart loads them from the game; the market shown before comes back after)
      for (const x of gameCharts(g)) if (isGameData(x.symbol)) { registerGameData(x.symbol, uid, g.token); registerGameTicks(x.symbol, !!x.sim); }
      if (isGameData(c.symbol) && !isGameData(live.current.symbol)) beforeSymbol.current = live.current.symbol;
      if (live.current.symbol !== c.symbol) onSymbol(c.symbol);
      if (live.current.interval !== c.interval) onInterval(c.interval, c.interval_label || c.interval);
    } catch (e: any) {
      gamePlay.set({ phase: "idle", error: e?.message || "Couldn't start the game" });
      toast(e?.message || "Couldn't start the game");
    }
  }, [uid, mode, stopReplay, onSymbol, onInterval]);
  useEffect(() => {
    const on = (e: Event) => { const t = (e as CustomEvent).detail?.token; if (t) start(t); };
    window.addEventListener(PLAY_GAME_EVENT, on);
    return () => window.removeEventListener(PLAY_GAME_EVENT, on);
  }, [start]);

  // Once the chart has the game's bars: replay from its first bar, in a fresh account
  useEffect(() => {
    if (phase !== "waiting" || !game) return;
    const timer = setInterval(() => {
      const w = window as any;
      const c = gamePlay.get().chart || pickedChart(game);
      if (mode === "active" || w.__chartDataKey !== `${c.symbol}|${c.interval}` || !(w.__chartFullData?.length > 0)) return;
      clearInterval(timer);
      // (switching charts: the replay carries on from the game's moment there, in the same account)
      if (resumeAt.current !== null) {
        gamePlay.set({ phase: "starting" });
        window.dispatchEvent(new CustomEvent("tv:replay-start", { detail: { kind: "saved", at: resumeAt.current } }));
        return;
      }
      engine.seedReplaySession({ account: freshAccount(`Game · ${game.name}`, game.starting_balance), book: {} as any });
      if (game.kind === "live" || c.live) { engine.startLiveGameSession(); gamePlay.set({ phase: "playing" }); return; }
      gamePlay.set({ phase: "starting" });
      window.dispatchEvent(new CustomEvent("tv:replay-start", { detail: { kind: "saved", at: game.start_time } }));
    }, 400);
    return () => clearInterval(timer);
  }, [phase, game, mode]);
  useEffect(() => {
    if (phase !== "starting") return;
    if (mode === "active" || engine.inLiveGame()) { gamePlay.set({ phase: "playing" }); engine.keepSession = false; resumeAt.current = null; return; }
    const t = setTimeout(() => {
      engine.seedReplaySession(null);
      gamePlay.set({ phase: "idle", error: "The replay couldn't start at the game's first bar. Try again in a minute." });
      toast("The replay couldn't start at the game's first bar. Try again in a minute.");
    }, 25000);
    return () => clearTimeout(t);
  }, [phase, mode]);

  // The levels as they change (on the bar they're set on)
  useEffect(() => {
    if (phase !== "playing" && phase !== "starting") return;
    const note = () => {
      const g = gamePlay.get().game;
      barTime();
      if (!g || !engine.inReplay()) return;
      // (each chart's position: its changes carry the chart, c, so the server checks each on its own)
      const views = positionViews(engine.getState());
      const charts = gameCharts(g);
      const list = stopsRef.current;
      for (const ch of charts) {
        const p = views.find(v => v.symbol === ch.symbol) || null;
        const sl = p?.slOrders[0] ? (p.slOrders[0].stopPrice ?? p.slOrders[0].limitPrice ?? null) : null;
        const tp = p?.tpOrders[0] ? (p.tpOrders[0].limitPrice ?? p.tpOrders[0].stopPrice ?? null) : null;
        const c = charts.length > 1 ? ch.symbol : undefined;
        let mine: { sl: number | null; tp: number | null } | undefined;
        for (let i = list.length - 1; i >= 0; i--) if ((list[i].c || charts[0].symbol) === ch.symbol) { mine = list[i]; break; }
        if (mine ? mine.sl === sl && mine.tp === tp : sl === null && tp === null) continue;
        // (on that chart's clock: a live chart's the real time, a replay chart's the replay's moment)
        const at = ch.live || g.kind === "live" ? nowS() : lastReplay.current;
        if (at === null) continue;
        list.push({ t: Math.max(at * 1000, (mine as any)?.t ?? 0), sl, tp, ...(c ? { c } : {}) });
      }
    };
    note();
    return engine.subscribe(note);
  }, [phase, barTime]);

  // Long / Short Position drawings place their trade in the game's account while playing (sized at
  // the risk per trade picked on the game bar)
  const tradesOn = phase === "playing" && !!game && game.kind !== "predict" && game.kind !== "algo" && !!game.restrict?.position_orders;
  const riskOpts = (phase === "playing" && game?.restrict?.risk_options) || [];
  useEffect(() => {
    setGamePositionOrders(tradesOn);
    return () => setGamePositionOrders(false);
  }, [tradesOn]);
  const [riskPct, setRiskPct] = useState(() => sessionRiskPct());
  useEffect(() => { setGameRisk(tradesOn || riskOpts.length > 0); return () => setGameRisk(false); }, [tradesOn, riskOpts.length]);
  // (a game with a fixed risk per trade: the pick is one of its values)
  useEffect(() => {
    if (riskOpts.length && !riskOpts.includes(riskPct)) { setSessionRiskPct(riskOpts[0]); setRiskPct(riskOpts[0]); }
  }, [riskOpts.join(","), riskPct]);   // eslint-disable-line react-hooks/exhaustive-deps

  // The game's look and switched-off features while playing; the player's own back after (also a
  // look left over from a game whose tab was closed)
  const playing = phase === "playing" && game ? game.token : null;
  useEffect(() => {
    if (!playing) return;
    const g = gamePlay.get().game;
    if (!g) return;
    applyGameLook(g.look || { theme: "" });
    gameRules.set(g.restrict || {});
    gameRules.freezeReplay(g.kind === "predict");
    gameRules.setSim(!!(gamePlay.get().chart ?? pickedChart(g)).sim);
    gameRules.holdReplay("strict", !!g.restrict?.strict && !document.fullscreenElement);   // (until full screen: GameStrict)
    gameRules.holdReplay("camera", !!g.restrict?.camera);   // (until it's on: GameCamera)
    // (dates hidden: the chart says "Day n" and the time; news marks, which give the date away, go)
    const w = window as any;
    w.__gameHideDates = g.look?.hide_dates ? g.start_time : null;
    document.body.classList.toggle("tv-game-hide-dates", !!g.look?.hide_dates);
    window.dispatchEvent(new Event("resize"));
    // Away from the game window: counted (the organiser sees it; their rule may disqualify)
    awayRef.current = { count: 0, seconds: 0, tabs: 0 };
    strictRef.current = { fs_out: 0, offline: 0, offline_seconds: 0 };
    const strict = !!g.restrict?.strict;
    // (strict: counted only once the player is in full screen, and only if away for more than 2 s —
    // the browser's own popups, like the camera permission, take the focus for a moment)
    let pending: ReturnType<typeof setTimeout> | null = null;
    let armed = !strict;
    const arm = () => { if (document.fullscreenElement) armed = true; };
    document.addEventListener("fullscreenchange", arm);
    const away = () => document.visibilityState === "hidden" || !document.hasFocus();
    const count = () => {
      if (awaySince.current !== null) return;
      awaySince.current = Date.now(); awayRef.current = { ...awayRef.current, count: awayRef.current.count + 1 };
      toast(strict ? "You left the game window: a strict game disqualifies that" : "You left the game window: it's counted");
      if (strict) void report();
    };
    const goAway = () => {
      if (confirming.current || !armed) return;
      if (!strict) { count(); return; }
      if (pending) return;
      pending = setTimeout(() => { pending = null; if (away()) count(); }, 2000);
    };
    const comeBack = () => {
      if (pending) { clearTimeout(pending); pending = null; }
      if (awaySince.current !== null) { awayRef.current = { ...awayRef.current, seconds: awayRef.current.seconds + Math.round((Date.now() - awaySince.current) / 1000) }; awaySince.current = null; void report(); }
    };
    const onVis = () => (document.visibilityState === "hidden" ? goAway() : comeBack());
    window.addEventListener("blur", goAway);
    window.addEventListener("focus", comeBack);
    document.addEventListener("visibilitychange", onVis);
    // Other TradePilot tabs: told a game is on (they lock), and say when one is opened
    let bc: BroadcastChannel | null = null;
    try { bc = new BroadcastChannel("tp-game"); } catch { bc = null; }
    const beat = () => bc?.postMessage({ type: "playing", token: g.token, name: g.name });
    beat();
    const beatTimer = setInterval(beat, 2000);
    if (bc) bc.onmessage = ev => { if (ev.data?.type === "other-tab") { awayRef.current = { ...awayRef.current, tabs: awayRef.current.tabs + 1 }; toast(strict ? "Another TradePilot tab was opened: a strict game disqualifies that" : "Another TradePilot tab was opened: it's locked, and counted"); void report(); } };
    return () => {
      window.removeEventListener("blur", goAway); window.removeEventListener("focus", comeBack); document.removeEventListener("visibilitychange", onVis);
      document.removeEventListener("fullscreenchange", arm); if (pending) clearTimeout(pending);
      clearInterval(beatTimer); bc?.postMessage({ type: "ended" }); bc?.close();
      gameRules.freezeReplay(false); gameRules.setSim(false); gameRules.holdReplay("strict", false); gameRules.holdReplay("camera", false);
      gameRules.set({}); restoreGameLook(); w.__gameHideDates = null; document.body.classList.remove("tv-game-hide-dates"); window.dispatchEvent(new Event("resize")); };
  }, [playing]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (gamePlay.get().phase === "idle") restoreGameLook(); }, []);

  // A simulated live game runs by itself, at real speed (like the market)
  useEffect(() => {
    if (phase !== "playing" || !play.chart?.sim || mode !== "active" || isPlaying) return;
    const t = setTimeout(() => { if (!gameRules.replayFrozen()) togglePlay(); }, 1200);
    return () => clearTimeout(t);
  }, [phase, play.chart, mode, isPlaying, togglePlay]);

  // Another of the game's charts. A live-market game: the chart changes, the trades carry on. A replay
  // game: the replay starts again there at the game's moment, in the same account (with nothing open:
  // a position on a chart not replaying couldn't fill its stop-loss / take-profit)
  const switchChart = useCallback((c: GameChart) => {
    const p = gamePlay.get();
    const g = p.game;
    if (!g || p.phase !== "playing" || p.chart?.n === c.n) return;
    if (!g.restrict?.multi_chart && gameLedger(engine.getState()).length) { toast("This game is played on one chart: you've traded on this one"); return; }
    const live = engine.inLiveGame();
    // (live to live: trades go on everywhere. Anything with a replay: one chart at a time, nothing open —
    // a position on a chart not playing couldn't fill its stop-loss / take-profit)
    if (!(live && c.live) && positionViews(engine.getState()).length) { toast("Close your positions first: with a replay chart, you trade one chart at a time"); return; }
    pickChart(g.token, c.n);
    gameRules.setSim(!!c.sim);
    const show = () => { onSymbol(c.symbol); if (c.interval) onInterval(c.interval, c.interval_label || c.interval); };
    if (live && c.live) { gamePlay.set({ chart: c }); show(); return; }
    if (c.live) {
      // (replay to live: the same account on the real clock)
      barTime();
      engine.keepSession = true;
      gamePlay.set({ chart: c });
      stopReplay();
      engine.setLiveGame(true);
      show();
      setTimeout(() => { engine.keepSession = false; }, 1500);
      return;
    }
    // (to a replay chart: it starts again at the game's moment there)
    resumeAt.current = live ? (lastReplay.current ?? g.start_time) : barTime();
    engine.keepSession = true;
    if (live) engine.setLiveGame(false);
    gamePlay.set({ chart: c, phase: "waiting" });
    if (!live) stopReplay();
    show();
  }, [barTime, stopReplay, onSymbol, onInterval]);

  // ---- reporting
  const report = useCallback(async (done = false) => {
    const p = gamePlay.get();
    if (!uid || !p.game || reporting.current && !done) return;
    if (p.game.kind === "predict") return;   // (a prediction game takes the call, not trades)
    reporting.current = true;
    try {
      // (the trades; the server checks them against the chart and works the results out itself)
      const st = engine.getState();
      const g = await gamesApi<Game>(uid, `${encodeURIComponent(p.game.token)}/play/`, {
        method: "POST", body: { ledger: gameLedger(st), stops: stopsRef.current, bar_time: reportBar(), positions: gameLive(st).positions, done, away: { ...awayRef.current, ...strictRef.current } },
      });
      if (gamePlay.get().game?.token === g.token) gamePlay.set({ game: g });
      if (g.me?.done && gamePlay.get().phase === "playing") {
        const won = g.race?.metric && (g.leaderboard.find(r => r.uid === uid) as any)?.goal_at;
        finish(won ? "🏁 You reached the goal!" : g.status === "finished" ? "The game has ended" : "Your game is over");
      }
    } catch (e: any) {
      // (503: the prices to check against are unavailable for a moment; the next report retries)
      if (e?.status === 409) { if (e.data?.game) gamePlay.set({ game: e.data.game }); finish("The game has ended"); }
    } finally { reporting.current = false; }
  }, [uid, reportBar]);   // eslint-disable-line react-hooks/exhaustive-deps

  // The player's game ends: the last numbers go in, the replay closes, and the panel shows the results
  const finish = useCallback((why: string) => {
    if (ending.current) return;
    ending.current = true;
    const p = gamePlay.get();
    // Open trades close at the current bar's price first, so they count (the server checks the fill)
    if (engine.inReplay()) {
      for (const v of positionViews(engine.getState())) { try { engine.closePosition(v.symbol); } catch { /* counted as it stands */ } }
    }
    // (the result as it stands, for the leaving screen: the server's once the last report is in)
    const est = engine.inReplay() && p.game ? (gameStats(engine.getState(), p.game.starting_balance, null).equity ?? p.game.starting_balance) - p.game.starting_balance : 0;
    void report(true).finally(() => {
      gamePlay.set({ phase: "over" });
      if (engine.inLiveGame()) engine.endReplaySession();
      else if (engine.inReplay()) stopReplay();
      if (beforeSymbol.current) { const b = beforeSymbol.current; beforeSymbol.current = null; setTimeout(() => onSymbol(b), 300); }
      const g = gamePlay.get().game || p.game;
      if (g) showGameStage({ kind: "leave", game: g, why, pnl: g.me?.stats?.net ?? est });
      else toast(`${why}. Your results are in the Games panel.`);
      window.dispatchEvent(new CustomEvent("tv:open-sidebar-panel", { detail: "games" }));
      if (p.token) window.dispatchEvent(new CustomEvent("tv:game-open", { detail: { token: p.token } }));
    });
  }, [report, stopReplay, onSymbol]);

  useEffect(() => {
    if (phase !== "playing") return;
    void report();
    const t = setInterval(() => { void report(); }, REPORT_MS);
    const onHide = () => { if (document.visibilityState === "hidden") void report(); };
    document.addEventListener("visibilitychange", onHide);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onHide); };
  }, [phase, report]);

  // Leaving the replay, or picking another bar, ends it
  useEffect(() => {
    if (phase !== "playing" || engine.inLiveGame() || engine.keepSession) return;
    if (mode === "selecting") finish("You picked another bar, which ends your game");
    else if (mode === "idle") finish("You left the replay, which ends your game");
  }, [mode, phase, finish]);

  // The rules: the last bar, order size, stop-losses
  useEffect(() => {
    if (phase !== "playing" || !game) return;
    const t = reportBar();   // (the replay's moment: a live chart's real time isn't the replay's last bar)
    if (game.end_time && t !== null && t >= game.end_time) { finish(game.kind === "live" ? "The game's time is up" : "The chart reached the game's last bar"); return; }
    const tick = game.kind === "live" ? Math.floor(Date.now() / 60000) : replayIndex;   // (bars of a minute in a live game)
    if (violation.current || !engine.inReplay()) return;
    const views = positionViews(es);
    if (game.max_qty) {
      const big = views.find(p => Math.abs(p.qty) > game.max_qty! + 1e-9);
      if (big) { violation.current = `Position size ${Math.abs(big.qty)} over the game's ${game.max_qty}`; toast(`Disqualified: ${violation.current}`); void report(); return; }
    }
    if (game.require_sl) {
      const seen = new Set<string>();
      for (const p of views) {
        const key = `${p.symbol}|${p.side}`;
        seen.add(key);
        if (p.slOrders.length) { noSlSince.current.delete(key); continue; }
        if (!noSlSince.current.has(key)) { noSlSince.current.set(key, tick); toast("This game needs a stop-loss on every position: add one"); continue; }
        if (tick - noSlSince.current.get(key)! >= NO_SL_BARS) {
          violation.current = "A position without a stop-loss";
          toast(`Disqualified: ${violation.current}`);
          void report();
          return;
        }
      }
      for (const k of Array.from(noSlSince.current.keys())) if (!seen.has(k)) noSlSince.current.delete(k);
    }
  }, [phase, game, es, replayIndex, reportBar, finish, report, now]);

  // The time limit (on the server's clock)
  useEffect(() => {
    if (phase !== "playing") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [phase]);
  const endsAt = game?.ends_at ? new Date(game.ends_at).getTime() : null;
  const left = endsAt ? endsAt - (now + clockSkew) : null;
  useEffect(() => { if (phase === "playing" && left !== null && left <= 0) finish("Time's up"); }, [phase, left, finish]);

  // A prediction game's call
  const [call, setCall] = useState<{ direction: "up" | "down" | null; target: string; busy: boolean }>({ direction: null, target: "", busy: false });
  const sendCall = async () => {
    const g = gamePlay.get().game;
    if (!uid || !g || !call.direction) return;
    setCall(c => ({ ...c, busy: true }));
    try {
      const ng = await gamesApi<Game>(uid, `${encodeURIComponent(g.token)}/predict/`, { method: "POST", body: { direction: call.direction, target: call.target ? Number(call.target) : null } });
      gamePlay.set({ game: ng });
      finish(`Your call is in: ${call.direction === "up" ? "up" : "down"}${call.target ? ` to ${call.target}` : ""}`);
    } catch (e: any) { toast(e?.message || "Couldn't send your call"); setCall(c => ({ ...c, busy: false })); }
  };

  // Voice: "finish my game"
  useEffect(() => {
    if (phase !== "playing") { registerVoiceCommands("game-play", null); return; }
    const g = gamePlay.get().game;
    const rulesCmd = [{ id: "game-show-rules", run: () => setShowRules(true) }];
    const team = g && g.mode === "team" && g.me?.team && uid ? [{ id: "game-team-room", run: () => { void openTeamRoom(uid, g.token).catch(e => toast(e?.message || "Couldn't open the team room")); } }] : [];
    const calls = g?.kind === "predict" ? (["up", "down"] as const).map(d => ({ id: `game-call-${d}`, run: () => setCall(c => ({ ...c, direction: d })) })) : [];
    registerVoiceCommands("game-play", [{ id: "game-finish", run: () => finish("You finished your game"), confirm: () => "End your game now? Your results so far will count." }, ...team, ...calls, ...rulesCmd]);
    return () => registerVoiceCommands("game-play", null);
  }, [phase, finish, uid]);

  if (phase === "idle" || phase === "over" || !game) return null;
  const metrics = engine.inReplay() ? gameStats(es, game.starting_balance, null) : null;
  const pnl = metrics ? (metrics.equity ?? game.starting_balance) - game.starting_balance : 0;
  const mine = game.leaderboard.find(r => r.uid === uid);
  const ranked = game.leaderboard.filter(r => r.ranked).length;
  const fmtLeft = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60; return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`; };
  return (<>
    {phase === "playing" && game.restrict?.strict && <GameStrict counts={strictRef} onChange={() => { void report(); }} frozenByGame={game.kind === "predict"} />}
    {phase === "playing" && game.restrict?.camera && uid && <GameCamera uid={uid} game={game} frozenByGame={game.kind === "predict"} />}
    {phase === "playing" && game.restrict?.camera_share && uid && (
      <div data-name="game-cameras-strip" style={{ position: "fixed", right: 60, bottom: 40, zIndex: 2497, width: 150, maxHeight: "55vh", overflow: "auto", padding: 6, borderRadius: 8, background: "var(--tv-color-pane-bg, #1e222d)", border: "1px solid var(--tv-color-border, #363a45)", color: "var(--tv-color-text, #d1d4dc)" }}>
        <CameraGrid uid={uid} token={game.token} compact />
      </div>
    )}
    {phase === "playing" && showRules && (
      <div data-name="game-rules-panel" role="complementary" aria-label="The game's rules"
        style={{ position: "fixed", top: 90, right: 60, zIndex: 2499, width: 300, maxHeight: "70vh", overflow: "auto", padding: "10px 14px", borderRadius: 8, fontSize: 13, lineHeight: 1.5,
          background: "var(--tv-color-pane-bg, #1e222d)", color: "var(--tv-color-text, #d1d4dc)", border: `1px solid ${game.restrict?.strict ? "rgba(242,54,69,.5)" : "var(--tv-color-border, #363a45)"}`, boxShadow: "0 4px 18px rgba(0,0,0,.3)" }}>
        <div style={{ display: "flex", alignItems: "center" }}><b style={{ flex: 1 }}>{game.restrict?.strict ? "🔒 Strict game: the rules" : "📋 The rules"}</b>
          <button type="button" onClick={() => setShowRules(false)} aria-label="Close the rules" style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", fontSize: 16 }}>×</button></div>
        <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{playRules(game).map((t, i) => <li key={i}>{t}</li>)}</ul>
      </div>
    )}
    <div data-name="game-hud" role="status"
      style={{ position: "fixed", top: 46, left: "50%", transform: "translateX(-50%)", zIndex: 2500, display: "flex", alignItems: "center", gap: 14, padding: "6px 12px", borderRadius: 8,
        background: "var(--tv-color-pane-bg, #1e222d)", color: "var(--tv-color-text, #d1d4dc)", border: "1px solid var(--tv-color-border, #363a45)", boxShadow: "0 4px 18px rgba(0,0,0,.3)", fontSize: 13, whiteSpace: "nowrap" }}>
      <span style={{ fontSize: 16 }} aria-hidden>🏁</span>
      <b style={{ maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis" }}>{game.name}</b>
      {phase !== "playing" ? <span>Opening the game's chart…</span> : <>
        {game.kind === "predict" ? <span data-name="game-call" style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <span>Next {game.horizon_minutes && game.horizon_minutes >= 1440 ? `${Math.round(game.horizon_minutes / 1440)} day${game.horizon_minutes >= 2880 ? "s" : ""}` : game.horizon_minutes && game.horizon_minutes >= 60 ? `${Math.round(game.horizon_minutes / 60)} h` : `${game.horizon_minutes} min`}:</span>
          {(["up", "down"] as const).map(d => (
            <button key={d} type="button" data-name={`game-call-${d}`} onClick={() => setCall(c => ({ ...c, direction: d }))} aria-pressed={call.direction === d}
              style={{ border: `1px solid ${d === "up" ? "#089981" : "#F23645"}`, background: call.direction === d ? (d === "up" ? "#089981" : "#F23645") : "none", color: call.direction === d ? "#fff" : d === "up" ? "#089981" : "#F23645", borderRadius: 6, padding: "2px 10px", cursor: "pointer", fontWeight: 700 }}>
              {d === "up" ? "▲ Up" : "▼ Down"}</button>
          ))}
          <input type="number" step="any" min={0} placeholder="Price (optional)" value={call.target} onChange={e => setCall(c => ({ ...c, target: e.target.value }))} aria-label="Your price for the end"
            style={{ width: 120, background: "var(--tv-color-pane-bg, #131722)", color: "inherit", border: "1px solid var(--tv-color-border, #434651)", borderRadius: 6, padding: "2px 6px" }} />
          <button type="button" data-name="game-call-send" disabled={!call.direction || call.busy} onClick={() => void sendCall()}
            style={{ background: "#2962ff", color: "#fff", border: "none", borderRadius: 6, padding: "3px 10px", cursor: call.direction ? "pointer" : "not-allowed", opacity: call.direction ? 1 : .5 }}>{call.busy ? "Sending…" : "Lock in"}</button>
        </span> : <>
          <span title="Profit / loss, open trades included" style={{ fontWeight: 700, color: pnl >= 0 ? "#089981" : "#F23645", fontVariantNumeric: "tabular-nums" }}>{pnl >= 0 ? "+" : ""}{formatScore("net_pnl", pnl)}</span>
          <span title={game.scoring_label}>{mine?.rank ? `Rank ${mine.rank} of ${ranked}` : game.ranks_hidden ? "Ranks at the end" : mine?.reason || "Unranked"}</span>
        </>}
        {game.race?.metric && <span data-name="game-hud-goal" title={game.scoring_label}>🏎️ Goal {game.race.metric === "net_pnl" || game.race.metric === "best_trade" ? "$" : ""}{game.race.target}{game.race.metric === "return_pct" || game.race.metric === "win_rate" ? "%" : ""} · {game.leaderboard.filter(r => (r as any).goal_at).length}/{game.race.winners ?? 1} there</span>}
        {left !== null && <span title="Time left" style={{ fontVariantNumeric: "tabular-nums", color: left < 60000 ? "#F23645" : undefined }}>⏱ {fmtLeft(left)}</span>}
        {violation.current && <span style={{ color: "#F23645" }}>Disqualified</span>}
        {game.mode === "team" && game.me?.team && uid && <button type="button" data-name="game-hud-team" title="Your team's room: chat, voice, a shared chart"
          onClick={() => { openTeamRoom(uid, game.token).catch(e => toast(e?.message || "Couldn't open the team room")); }}
          style={{ background: "none", border: "1px solid currentColor", borderRadius: 6, color: "inherit", padding: "2px 8px", cursor: "pointer" }}>👥 Team</button>}
        {gameCharts(game).length > 1 && <TvSelect data-name="game-hud-chart" title="The game's charts" value={String(play.chart?.n ?? 0)}
          onChange={e => { const c = gameCharts(game).find(x => x.n === Number(e.target.value)); if (c) switchChart(c); }}
          style={{ background: "transparent", color: "inherit", border: "1px solid currentColor", borderRadius: 6, padding: "1px 2px", maxWidth: 160 }}>
          {gameCharts(game).map(c => <option key={c.n} value={c.n} style={{ color: "#000" }}>{chartLabel(c)}</option>)}
        </TvSelect>}
        {(tradesOn || riskOpts.length > 0) && <label data-name="game-hud-risk" title="Drawing a Long or Short Position places that trade in the game: entry, take profit and stop loss as drawn, sized so the stop loses this much of your balance"
          style={{ display: "flex", alignItems: "center", gap: 4 }}>📐 Risk
          <TvSelect value={String(riskPct)} onChange={e => { const v = Number(e.target.value); setSessionRiskPct(v); setRiskPct(v); }}
            style={{ background: "transparent", color: "inherit", border: "1px solid currentColor", borderRadius: 6, padding: "1px 2px" }}>
            {(riskOpts.length ? riskOpts : [0.25, 0.5, 1, 2, 3, 5, 10]).map(v => <option key={v} value={v} style={{ color: "#000" }}>{v}%</option>)}
          </TvSelect></label>}
        <button type="button" data-name="game-rules-toggle" onClick={() => setShowRules(v => !v)} aria-pressed={showRules} title="The game's rules"
          style={{ background: showRules ? "rgba(41,98,255,.25)" : "none", border: "1px solid currentColor", borderRadius: 6, color: "inherit", padding: "2px 8px", cursor: "pointer" }}>📋 Rules</button>
        <button type="button" data-name="game-finish" onClick={() => { confirming.current = true; const yes = window.confirm("End your game now? Your results so far will count."); setTimeout(() => { confirming.current = false; }, 500); if (yes) finish("You finished your game"); }}
          style={{ background: "none", border: "1px solid currentColor", borderRadius: 6, color: "inherit", padding: "2px 8px", cursor: "pointer" }}>Finish</button>
      </>}
    </div>
  </>);
}
