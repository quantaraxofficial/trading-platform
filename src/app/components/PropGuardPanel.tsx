"use client";

// The right toolbar's Prop guard (lib/propGuard): pick a prop firm, its challenge, the phase and the
// account size; a paper account of that size is made and traded under those rules, with the daily and
// maximum loss left, the profit target and the trading days shown as it trades. PropGuardTracker
// follows the active account (live or a backtest session's replay); PropWarnDialog asks before a trade
// near a limit.
import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { engine, useEngineState } from "../trading/store";
import { accountMetrics, activeBook } from "../trading/engine";
import {
  answerProp, money, startChallenge, stopChallenge, trackAccount, usePropAsk, usePropPrograms, usePropStore, viewOf,
} from "../lib/propGuard";
import { useEscapeClose } from "../lib/useEscapeClose";

// The market's time now: the newest quote (a replay's bar time in a backtest session), else the clock
function marketNow(quotes: Record<string, { time: number }>): number {
  let t = 0;
  for (const q of Object.values(quotes)) if (q.time > t) t = q.time;
  if (t > 1e12) t = Math.floor(t / 1000);
  return t > 0 ? t : Math.floor(Date.now() / 1000);
}

// Always mounted: keeps the active account's challenge up to date as it trades
export function PropGuardTracker() {
  const s = useEngineState();
  const store = usePropStore();
  usePropPrograms();
  useEffect(() => {
    const id = s.activeAccountId;
    if (!store[id] || !s.accounts.some(a => a.id === id)) return;
    const m = accountMetrics(s);
    const times = activeBook(s).trades.map(t => (t.entryTime > 1e12 ? Math.floor(t.entryTime / 1000) : t.entryTime));
    trackAccount(id, marketNow(s.quotes), m.balance, m.equity, times);
  }, [s, store]);
  return null;
}

export function PropWarnDialog() {
  const ask = usePropAsk();
  return ask ? <Warn text={ask.text} /> : null;
}
function Warn({ text }: { text: string }) {
  useEscapeClose(() => answerProp(false));
  const btn: React.CSSProperties = { height: 36, padding: "0 16px", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer", border: "1px solid var(--tv-color-border, #2a2e39)" };
  return createPortal(
    <div onMouseDown={e => { if (e.target === e.currentTarget) answerProp(false); }}
      style={{ position: "fixed", inset: 0, zIndex: 5000, background: "rgba(0,0,0,.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="alertdialog" aria-label="Prop firm rules" data-testid="prop-warn-dialog"
        style={{ width: 400, maxWidth: "100%", background: "var(--st-menu-bg, var(--tv-color-pane-bg, #1e222d))", color: "var(--tv-color-text, #d1d4dc)", borderRadius: 10, padding: 20, fontSize: 14, boxShadow: "0 8px 32px rgba(0,0,0,.45)" }}>
        <b style={{ fontSize: 17, display: "block", marginBottom: 8 }}>Prop firm rules</b>
        <p style={{ margin: "0 0 16px", color: "var(--tv-color-text-muted, #868993)" }}>{text} Place the trade anyway?</p>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" autoFocus onClick={() => answerProp(false)} style={{ ...btn, background: "var(--tv-color-accent, #7c3aed)", color: "#fff", borderColor: "transparent" }}>Don&apos;t trade</button>
          <button type="button" onClick={() => answerProp(true)} style={{ ...btn, background: "transparent", color: "inherit" }}>Trade anyway</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const pct = (n: number | null) => (n == null ? "—" : `${n}%`);
const BASIS: Record<string, string> = {
  day_start_balance: "from the day's starting balance", day_start_equity: "from the day's starting equity", day_start_higher: "from the day's starting balance or equity, whichever is higher",
};
const MAXTYPE: Record<string, string> = { static: "static, from the starting balance", trailing: "trailing the equity high", eod_trailing: "trailing the end-of-day balance high" };

function Meter({ label, used, total, danger }: { label: string; used: number; total: number; danger?: boolean }) {
  const p = total > 0 ? Math.max(0, Math.min(1, used / total)) : 0;
  const col = danger || p > 0.75 ? "#f23645" : p > 0.5 ? "#ff9800" : "var(--tv-color-accent, #7c3aed)";
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 4 }}><span>{label}</span><span style={{ color: "var(--tv-color-text-muted)" }}>{money(Math.max(0, used))} / {money(total)}</span></div>
      <div style={{ height: 6, borderRadius: 3, background: "var(--tv-color-border, #2a2e39)", overflow: "hidden" }}><div style={{ width: `${p * 100}%`, height: "100%", background: col }} /></div>
    </div>
  );
}

export default function PropGuardPanel() {
  const s = useEngineState();
  const programs = usePropPrograms();
  const store = usePropStore();
  const accountId = s.activeAccountId;
  const cfg = store[accountId] || null;
  const m = s.accounts.some(a => a.id === accountId) ? accountMetrics(s) : null;
  const firms = useMemo(() => Array.from(new Set((programs || []).map(p => p.firm))), [programs]);
  const [firm, setFirm] = useState("");
  const [programId, setProgramId] = useState("");
  const [phase, setPhase] = useState(0);
  const [size, setSize] = useState(0);
  const list = (programs || []).filter(p => p.firm === (firm || firms[0]));
  const prog = list.find(p => p.id === programId) || list[0];
  const sz = prog && prog.sizes.includes(size) ? size : prog?.sizes[Math.min(2, prog.sizes.length - 1)] || 0;
  const ph = prog?.phases[Math.min(phase, (prog?.phases.length || 1) - 1)];

  const field: React.CSSProperties = { width: "100%", height: 32, padding: "0 8px", borderRadius: 6, border: "1px solid var(--tv-color-border)", background: "var(--tv-color-pane-bg)", color: "var(--tv-color-text)", fontSize: 13 };
  const label: React.CSSProperties = { display: "block", fontSize: 12, color: "var(--tv-color-text-muted)", margin: "10px 0 4px" };
  const start = () => {
    if (!prog || !ph) return;
    const name = `${prog.firm} ${prog.program} · ${ph.name} · ${money(sz)}`;
    engine.createAccount(name, sz);
    const st = engine.getState();
    startChallenge(st.activeAccountId, prog.id, prog.phases.indexOf(ph), sz, marketNow(st.quotes), sz, sz);
  };

  const v = cfg && m ? viewOf(cfg, m.equity) : null;
  return (
    <div data-name="prop-guard-panel" style={{ height: "100%", overflowY: "auto", padding: "12px 14px", color: "var(--tv-color-text)", fontSize: 14 }}>
      <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Prop firm rule guard</div>
      <div style={{ fontSize: 12, color: "var(--tv-color-text-muted)", marginBottom: 8 }}>Trade a paper account (or a backtest session) under a prop firm&apos;s challenge rules.</div>

      {cfg && v && m ? (
        <div>
          <div style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid var(--tv-color-border)", marginBottom: 12 }}>
            <div style={{ fontWeight: 600 }}>{v.program.firm} · {v.program.program}</div>
            <div style={{ fontSize: 12, color: "var(--tv-color-text-muted)" }}>{v.phase.name} · {money(v.size)}</div>
            <div data-testid="prop-status" style={{ marginTop: 8, fontWeight: 600, color: cfg.track.status === "failed" ? "#f23645" : cfg.track.status === "passed" ? "#089981" : "inherit" }}>
              {cfg.track.status === "failed" ? `Failed: ${cfg.track.reason}` : cfg.track.status === "passed" ? `Passed: ${cfg.track.reason}` : "In progress"}
            </div>
          </div>
          {v.phase.daily != null && v.dailyFloor != null && <Meter label={`Daily loss (${v.phase.daily}%)`} used={v.size * v.phase.daily / 100 - (v.dailyRoom || 0)} total={v.size * v.phase.daily / 100} />}
          <Meter label={`Maximum loss (${v.phase.max}%${v.phase.maxType !== "static" ? ", trailing" : ""})`} used={v.size * v.phase.max / 100 - v.maxRoom} total={v.size * v.phase.max / 100} />
          {v.targetBalance != null && <Meter label={`Profit target (${v.phase.target}%)`} used={m.balance - v.size} total={v.targetBalance - v.size} danger={false} />}
          <div style={{ fontSize: 13, display: "grid", gap: 4, margin: "6px 0 12px" }}>
            <span>Balance {money(m.balance)} · equity {money(m.equity)}</span>
            <span>Trading days {v.days}{v.phase.minDays ? ` of at least ${v.phase.minDays}` : ""}{v.daysLeft != null ? ` · ${v.daysLeft} days left` : ""}</span>
            {v.dailyFloor != null && <span>Today&apos;s floor {money(v.dailyFloor)} · overall floor {money(v.maxFloor)}</span>}
          </div>
          {v.program.notes.length > 0 && <ul style={{ fontSize: 12, color: "var(--tv-color-text-muted)", paddingLeft: 16, margin: "0 0 10px" }}>{v.program.notes.map(n => <li key={n}>{n}</li>)}</ul>}
          <div style={{ fontSize: 11, color: "var(--tv-color-text-muted)", marginBottom: 10 }}>
            Rules from <a href={v.program.source} target="_blank" rel="noreferrer" style={{ color: "var(--tv-color-accent)" }}>{v.program.firm}&apos;s site</a>{v.program.checked ? `, read ${v.program.checked}` : ""}. Firms change their rules: check theirs before you buy.
          </div>
          <button type="button" onClick={() => stopChallenge(accountId)} style={{ ...field, cursor: "pointer", width: "auto", padding: "0 12px" }}>Stop the guard on this account</button>
        </div>
      ) : !programs ? (
        <div style={{ color: "var(--tv-color-text-muted)" }}>Loading the prop firms…</div>
      ) : (
        <div>
          <label style={label}>Prop firm</label>
          <select aria-label="Prop firm" data-testid="prop-firm" style={field} value={firm || firms[0]} onChange={e => { setFirm(e.target.value); setProgramId(""); setPhase(0); }}>
            {firms.map(f => <option key={f} value={f}>{f}</option>)}
          </select>
          <label style={label}>Challenge</label>
          <select aria-label="Challenge" style={field} value={prog?.id} onChange={e => { setProgramId(e.target.value); setPhase(0); }}>
            {list.map(p => <option key={p.id} value={p.id}>{p.program}</option>)}
          </select>
          <label style={label}>Phase</label>
          <select aria-label="Phase" style={field} value={prog ? prog.phases.indexOf(ph!) : 0} onChange={e => setPhase(Number(e.target.value))}>
            {prog?.phases.map((x, i) => <option key={x.name} value={i}>{x.name}</option>)}
          </select>
          <label style={label}>Account size</label>
          <select aria-label="Account size" style={field} value={sz} onChange={e => setSize(Number(e.target.value))}>
            {prog?.sizes.map(x => <option key={x} value={x}>{money(x)}{prog.fees?.[String(x)] != null ? ` · fee $${prog.fees[String(x)]}` : ""}</option>)}
          </select>
          {ph && (
            <div style={{ fontSize: 13, margin: "12px 0", padding: "10px 12px", borderRadius: 8, border: "1px solid var(--tv-color-border)", display: "grid", gap: 4 }}>
              <span>Profit target <b>{pct(ph.target)}</b></span>
              <span>Daily loss <b>{pct(ph.daily)}</b>{ph.daily != null ? ` (${BASIS[ph.dailyBasis] || ph.dailyBasis})` : ""}</span>
              <span>Maximum loss <b>{pct(ph.max)}</b> ({MAXTYPE[ph.maxType] || ph.maxType})</span>
              <span>Minimum trading days <b>{ph.minDays || "none"}</b>{ph.maxDays ? ` · time limit ${ph.maxDays} days` : ""}</span>
              {prog.split != null && <span>Profit split <b>{prog.split}%</b></span>}
            </div>
          )}
          <button type="button" data-testid="prop-start" onClick={start}
            title={`Opens a new ${money(sz)} paper account under these rules`} style={{ width: "100%", height: 36, borderRadius: 8, border: 0, background: "var(--tv-color-accent, #7c3aed)", color: "#fff", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", padding: "0 10px" }}>
            Start · {money(sz)} account
          </button>
          <div style={{ fontSize: 11, color: "var(--tv-color-text-muted)", marginTop: 8 }}>In a backtest session, pick the challenge when you create the session.</div>
        </div>
      )}
    </div>
  );
}
