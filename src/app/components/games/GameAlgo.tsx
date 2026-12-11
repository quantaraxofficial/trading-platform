"use client";

// Algo games (core/game_algo.py): a player's strategy script (Pine, Python, MQL5 or JavaScript, the
// site's script runner) runs once over the game's bars, from its first to its last, here in the
// browser; the trades it made go to the server, which checks each against the chart and scores them.
// The organiser's browser runs every submitted script again on the same bars to verify it.

import TvSelect from "@/app/components/ui/TvSelect";
import { useEffect, useRef, useState } from "react";
import { registerVoiceCommands } from "@/app/lib/voice/registry";
import { fetchStockData } from "../ChartContainer";
import { gamesApi, type Game } from "@/app/lib/games";
import { appIntervalToPineTf, type Bar } from "@/app/lib/pineScriptEngine";
import { runScriptAsync, asLanguage, type ScriptLanguage } from "@/app/lib/scripting";
import { isGameData, registerGameData } from "@/app/lib/gameData";

const LANGS: [ScriptLanguage, string][] = [["pine", "Pine Script"], ["python", "Python"], ["mql5", "MQL5"], ["javascript", "JavaScript"]];
const box: React.CSSProperties = { width: "100%", boxSizing: "border-box", background: "var(--tv-color-pane-bg, #131722)", color: "inherit", border: "1px solid var(--tv-color-border, #434651)", borderRadius: 6, padding: "6px 8px", fontSize: 12 };
const fmtDate = (s: number) => new Date(s * 1000).toISOString().slice(0, 16).replace("T", " ") + ":00";

// The game's bars up to its last one (with the history before it, for the script's indicators)
async function gameBars(uid: string, g: Game): Promise<Bar[]> {
  if (isGameData(g.symbol)) registerGameData(g.symbol, uid, g.token);
  const rows = await fetchStockData(g.symbol, g.interval, g.end_time ? fmtDate(g.end_time + 1) : undefined);
  return (rows as Bar[]).filter(b => !g.end_time || b.time <= g.end_time).sort((a, b) => a.time - b.time);
}

export type AlgoRun = { trades: { side: "buy" | "sell"; qty: number; entry: number; entry_time: number; exit: number; exit_time: number }[]; net: number; error?: string };
export async function runGameScript(uid: string, g: Game, language: ScriptLanguage, code: string): Promise<AlgoRun> {
  const bars = await gameBars(uid, g);
  if (bars.length < 2) throw new Error("Couldn't load the game's bars");
  const res = await runScriptAsync(language, code, bars, {
    symbol: g.symbol, pineTf: appIntervalToPineTf(g.interval), fetchTimeframe: async () => [],
    initialCapital: g.starting_balance, backtestFrom: g.start_time, backtestTo: g.end_time ?? undefined,
  });
  if (res.errors?.length) throw new Error(res.errors[0].message);
  const rep = res.strategyReport;
  if (!rep) throw new Error("That's not a strategy: it needs strategy() and its orders");
  // (a position still open at the last bar is closed there)
  const all = [...rep.trades, ...(rep.openTrade ? [rep.openTrade] : [])];
  const trades = all.map(t => ({ side: t.type === "Long" ? "buy" as const : "sell" as const, qty: t.qty, entry: t.entryPrice, entry_time: t.entryTime, exit: t.exitPrice, exit_time: t.exitTime }));
  const net = trades.reduce((a, t) => a + (t.exit - t.entry) * t.qty * (t.side === "buy" ? 1 : -1), 0);
  return { trades, net: Math.round(net * 100) / 100 };
}

// Several strategies trading together: each runs on its own; their trades add up in one account
export async function runGameScripts(uid: string, g: Game, scripts: { language: ScriptLanguage; code: string }[]): Promise<AlgoRun> {
  const trades: AlgoRun["trades"] = [];
  for (let i = 0; i < scripts.length; i++) {
    const sc = scripts[i];
    try { trades.push(...(await runGameScript(uid, g, sc.language, sc.code)).trades); }
    catch (e: any) { throw new Error(scripts.length > 1 ? `Strategy ${i + 1}: ${e?.message || "couldn't run"}` : e?.message); }
  }
  trades.sort((a, b) => a.entry_time - b.entry_time);
  const net = trades.reduce((a, t) => a + (t.exit - t.entry) * t.qty * (t.side === "buy" ? 1 : -1), 0);
  return { trades, net: Math.round(net * 100) / 100 };
}

const STARTER = `//@version=5
strategy("My game strategy", overlay = true)
fast = ta.ema(close, 9)
slow = ta.ema(close, 21)
if ta.crossover(fast, slow)
    strategy.entry("Long", strategy.long)
if ta.crossunder(fast, slow)
    strategy.close("Long")
`;

// The player: write / paste the script, run it on the game (uses one of their runs)
export function AlgoSubmit({ uid, g, onDone }: { uid: string; g: Game; onDone: (g: Game) => void }) {
  const algo = (g.leaderboard.find(r => r.uid === uid)?.live as any)?.algo;
  const used = algo?.tries ?? 0, allowed = g.restrict?.algo_tries ?? 1;
  const most = g.restrict?.algo_scripts ?? 1;
  const [scripts, setScripts] = useState<{ language: ScriptLanguage; code: string }[]>([{ language: "pine", code: STARTER }]);
  const edit = (i: number, p: Partial<{ language: ScriptLanguage; code: string }>) => setScripts(l => l.map((x, j) => j === i ? { ...x, ...p } : x));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    if (!window.confirm(`Run your strategy on the game's bars? This uses run ${used + 1} of ${allowed}${used + 1 >= allowed ? " (your last)" : ""}.`)) return;
    setBusy(true); setError(null);
    try {
      const r = await runGameScripts(uid, g, scripts);
      const next = await gamesApi<Game>(uid, `${encodeURIComponent(g.token)}/algo/`, { method: "POST", body: { scripts, trades: r.trades } });
      onDone(next);
    } catch (e: any) { setError(e?.message || "The script couldn't run"); } finally { setBusy(false); }
  };  const runRef = useRef(run); runRef.current = run;
  useEffect(() => {
    registerVoiceCommands("game-algo", [{ id: "game-run-algo", run: () => { void runRef.current(); } }]);
    return () => registerVoiceCommands("game-algo", null);
  }, []);

  if (g.status !== "running") return null;
  return (
    <div data-name="game-algo" style={{ margin: "10px 0", padding: 10, borderRadius: 10, border: "1px solid var(--tv-color-border, #2a2e39)", background: "rgba(41,98,255,.06)" }}>
      <b>🤖 Your strategy</b>
      <div style={{ fontSize: 12, color: "var(--tv-legend-args, #787b86)", margin: "4px 0 8px" }}>
        It runs over the game's bars{g.end_time ? ` (${new Date(g.start_time * 1000).toLocaleString()} to ${new Date(g.end_time * 1000).toLocaleString()})` : ""}; every trade it makes is checked against the chart and scored. Runs used: {used} of {allowed}.
      </div>
      {used >= allowed ? <div style={{ fontSize: 12 }}>✅ Submitted. Your result is on the board.</div> : <>
        {scripts.map((sc, i) => (
          <div key={i} style={{ marginBottom: 8 }} data-name="game-algo-script">
            <div style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 4 }}>
              {most > 1 && <b style={{ fontSize: 12 }}>Strategy {i + 1}</b>}
              <TvSelect style={{ ...box, flex: 1 }} value={sc.language} onChange={e => edit(i, { language: asLanguage(e.target.value) })} aria-label="Language">
                {LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </TvSelect>
              {scripts.length > 1 && <button type="button" onClick={() => setScripts(l => l.filter((_, j) => j !== i))} aria-label={`Remove strategy ${i + 1}`}
                style={{ background: "none", border: "1px solid var(--tv-color-border, #434651)", color: "inherit", borderRadius: 6, padding: "3px 8px", cursor: "pointer" }}>✕</button>}
            </div>
            <textarea style={{ ...box, minHeight: 160, fontFamily: "ui-monospace, Consolas, monospace", resize: "vertical" }} value={sc.code} onChange={e => edit(i, { code: e.target.value })} spellCheck={false} data-name="game-algo-code" aria-label={`Strategy ${i + 1} script`} />
          </div>
        ))}
        {scripts.length < most && <button type="button" data-name="game-algo-add" onClick={() => setScripts(l => [...l, { language: "pine", code: STARTER }])}
          style={{ background: "none", border: "1px dashed var(--tv-color-border, #434651)", color: "inherit", borderRadius: 6, padding: "5px 10px", cursor: "pointer", fontSize: 12 }}>
          + Add a strategy ({scripts.length} of {most})</button>}
        {error && <div style={{ color: "#F23645", fontSize: 12, margin: "6px 0" }}>{error}</div>}
        <button type="button" disabled={busy || scripts.some(x => !x.code.trim())} onClick={() => void run()} data-name="game-algo-run"
          style={{ marginTop: 6, background: "#089981", color: "#fff", border: "none", borderRadius: 6, padding: "7px 14px", cursor: "pointer", fontWeight: 600 }}>{busy ? "Running…" : "▶ Run on the game"}</button>
      </>}
    </div>
  );
}

// The organiser: every player's script run again here on the same bars; the server marks it verified
// or not (and disqualifies a mismatch)
export function AlgoVerify({ uid, g, onDone }: { uid: string; g: Game; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const players = g.leaderboard.filter(r => (r.live as any)?.algo);
  if (!players.length) return null;
  const verifyAll = async () => {
    setBusy(true); setLog([]);
    for (const p of players) {
      try {
        const s = await gamesApi<{ code: string; language?: string; scripts?: { code: string; language?: string }[] }>(uid, `${encodeURIComponent(g.token)}/algo-verify/?member=${encodeURIComponent(p.uid)}`);
        const list = s.scripts?.length ? s.scripts : [{ code: s.code, language: s.language }];
        const r = await runGameScripts(uid, g, list.map(x => ({ code: x.code, language: asLanguage(x.language ?? "pine") })));
        const v = await gamesApi<{ verified: boolean }>(uid, `${encodeURIComponent(g.token)}/algo-verify/`, { method: "POST", body: { member: p.uid, trades: r.trades.length, net: r.net } });
        setLog(l => [...l, `${v.verified ? "✅" : "❌"} ${p.name}: ${r.trades.length} trades, ${r.net >= 0 ? "+" : ""}${r.net}`]);
      } catch (e: any) { setLog(l => [...l, `⚠ ${p.name}: ${e?.message || "couldn't run"}`]); }
    }
    setBusy(false); onDone();
  };
  return (
    <div data-name="game-algo-verify" style={{ margin: "8px 0" }}>
      <button type="button" disabled={busy} onClick={() => void verifyAll()} style={{ background: "none", border: "1px solid var(--tv-color-border, #434651)", color: "inherit", borderRadius: 6, padding: "5px 10px", cursor: "pointer" }}>
        {busy ? "Running the scripts…" : `🔍 Run every script again to verify (${players.length})`}</button>
      {players.map(p => { const v = (p.live as any)?.algo?.verified; return v == null ? null : <div key={p.uid} style={{ fontSize: 12 }}>{v ? "✅" : "❌"} {p.name}: {v ? "verified" : "didn't match"}</div>; })}
      {log.map((t, i) => <div key={i} style={{ fontSize: 12 }}>{t}</div>)}
    </div>
  );
}
