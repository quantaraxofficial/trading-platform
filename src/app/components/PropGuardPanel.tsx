"use client";

// The right toolbar's Prop guard (lib/propGuard): "Add a prop firm guard" picks a firm, its challenge,
// the phase and the size; the guards added are listed below, each ticked on or off. Every guard that's
// on follows the account's trades (its profit and loss on the guard's own size) under its rules, with
// the daily and maximum loss left, the target and the trading days shown. PropGuardTracker
// follows the active account (live or a backtest session's replay); PropWarnDialog asks before a trade
// near a limit.
import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useEngineState } from "../trading/store";
import { accountMetrics, activeBook } from "../trading/engine";
import {
  addGuard, answerProp, type PropPhase, type PropProgram, guardMoney, guardsOf, money, removeGuard, restartGuard, toggleGuard, trackAccount, usePropAsk, usePropPrograms, usePropStore, viewOf,
  type PropGuard,
} from "../lib/propGuard";
import { useEscapeClose } from "../lib/useEscapeClose";

// The market's time now: the newest quote (a replay's bar time in a backtest session), else the clock
export function marketNow(quotes: Record<string, { time: number }>): number {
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
    if (!store.guards.some(g => g.accountId === id && g.on) || !s.accounts.some(a => a.id === id)) return;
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

export function GuardCard({ g, balance, equity, now }: { g: PropGuard; balance: number; equity: number; now: number }) {
  const [open, setOpen] = useState(false);
  const mny = guardMoney(g, balance, equity);
  const v = viewOf(g, mny.equity);
  if (!v) return null;
  const st = g.track.status;
  const small: React.CSSProperties = { height: 26, padding: "0 8px", borderRadius: 6, border: "1px solid var(--tv-color-border)", background: "transparent", color: "var(--tv-color-text)", fontSize: 12, cursor: "pointer" };
  return (
    <div data-testid="prop-guard-card" style={{ padding: "10px 12px", borderRadius: 8, border: `1px solid ${g.on ? "var(--tv-color-accent, #7c3aed)" : "var(--tv-color-border)"}`, marginBottom: 8, opacity: g.on ? 1 : 0.7 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <input type="checkbox" checked={g.on} onChange={() => toggleGuard(g.id)} aria-label={`Guard on: ${v.program.firm} ${v.program.program}`} style={{ marginTop: 3, width: 16, height: 16, accentColor: "var(--tv-color-accent, #7c3aed)" }} />
        <button type="button" onClick={() => setOpen(o => !o)} style={{ flex: 1, minWidth: 0, textAlign: "left", background: "none", border: 0, padding: 0, color: "inherit", cursor: "pointer" }}>
          <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v.program.firm} · {v.program.program}</div>
          <div style={{ fontSize: 12, color: "var(--tv-color-text-muted)" }}>{v.phase.name} · {money(v.size)}</div>
          <div data-testid="prop-status" style={{ fontSize: 12, marginTop: 4, fontWeight: 600, color: st === "failed" ? "#f23645" : st === "passed" ? "#089981" : "inherit" }}>
            {st === "failed" ? `Failed: ${g.track.reason}` : st === "passed" ? `Passed: ${g.track.reason}` : `In progress · equity ${money(mny.equity)}`}
          </div>
        </button>
      </div>
      {g.on && (
        <div style={{ marginTop: 10 }}>
          {v.phase.daily != null && v.dailyFloor != null && <Meter label={`Daily loss (${v.phase.daily}%)`} used={v.size * v.phase.daily / 100 - (v.dailyRoom || 0)} total={v.size * v.phase.daily / 100} />}
          <Meter label={`Maximum loss (${v.phase.max}%${v.phase.maxType !== "static" ? ", trailing" : ""})`} used={v.size * v.phase.max / 100 - v.maxRoom} total={v.size * v.phase.max / 100} />
          {v.targetBalance != null && <Meter label={`Profit target (${v.phase.target}%)`} used={mny.balance - v.size} total={v.targetBalance - v.size} danger={false} />}
          <div style={{ fontSize: 12, color: "var(--tv-color-text-muted)" }}>Trading days {v.days}{v.phase.minDays ? ` of at least ${v.phase.minDays}` : ""}{v.daysLeft != null ? ` · ${v.daysLeft} days left` : ""}</div>
        </div>
      )}
      {open && (
        <div style={{ marginTop: 8, fontSize: 12, color: "var(--tv-color-text-muted)" }}>
          {v.program.notes.length > 0 && <ul style={{ paddingLeft: 16, margin: "0 0 6px" }}>{v.program.notes.map(n => <li key={n}>{n}</li>)}</ul>}
          Rules from <a href={v.program.source} target="_blank" rel="noreferrer" style={{ color: "var(--tv-color-accent)" }}>{v.program.firm}&apos;s site</a>{v.program.checked ? `, read ${v.program.checked}` : ""}.
        </div>
      )}
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        <button type="button" style={small} onClick={() => restartGuard(g.id, now, balance)}>Start over</button>
        <button type="button" style={small} onClick={() => removeGuard(g.id)}>Remove</button>
      </div>
    </div>
  );
}

// Rules of one's own (the "Custom rules" choice): one phase, kept on the guard
function CustomRules({ onAdd, onCancel, field, label, btn }: { onAdd: (custom: PropProgram, size: number) => void; onCancel: () => void; field: React.CSSProperties; label: React.CSSProperties; btn: React.CSSProperties }) {
  const [size, setSize] = useState("10000");
  const [target, setTarget] = useState("10");
  const [daily, setDaily] = useState("5");
  const [basis, setBasis] = useState<PropPhase["dailyBasis"]>("day_start_balance");
  const [max, setMax] = useState("10");
  const [maxType, setMaxType] = useState<PropPhase["maxType"]>("static");
  const [minDays, setMinDays] = useState("0");
  const n = (v: string) => (v.trim() === "" ? null : Number(v));
  const ok = Number(size) > 0 && Number(max) > 0;
  const add = () => {
    if (!ok) return;
    const ph: PropPhase = { name: "Custom", target: n(target), daily: n(daily), dailyBasis: basis, max: Number(max), maxType, minDays: Number(minDays) || 0, maxDays: null };
    onAdd({ id: "custom", firm: "Custom", program: `My rules (${max}% ${maxType === "static" ? "" : "trailing "}max${ph.daily != null ? `, ${ph.daily}% daily` : ""})`,
      market: "cfd", sizes: [Number(size)], fees: null, split: null, phases: [ph], notes: [], source: "", checked: null }, Number(size));
  };
  const row: React.CSSProperties = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 };
  return (
    <div data-testid="prop-custom-form">
      <label style={label}>Account size (USD)</label>
      <input style={field} value={size} onChange={e => setSize(e.target.value)} inputMode="decimal" />
      <div style={row}>
        <div><label style={label}>Profit target %</label><input style={field} value={target} onChange={e => setTarget(e.target.value)} placeholder="none" inputMode="decimal" /></div>
        <div><label style={label}>Minimum trading days</label><input style={field} value={minDays} onChange={e => setMinDays(e.target.value)} inputMode="numeric" /></div>
      </div>
      <div style={row}>
        <div><label style={label}>Daily loss %</label><input style={field} value={daily} onChange={e => setDaily(e.target.value)} placeholder="none" inputMode="decimal" /></div>
        <div><label style={label}>Measured from</label>
          <select style={field} value={basis} onChange={e => setBasis(e.target.value as PropPhase["dailyBasis"])}>
            <option value="day_start_balance">Day&apos;s starting balance</option>
            <option value="day_start_equity">Day&apos;s starting equity</option>
            <option value="day_start_higher">Higher of the two</option>
          </select></div>
      </div>
      <div style={row}>
        <div><label style={label}>Maximum loss %</label><input style={field} value={max} onChange={e => setMax(e.target.value)} inputMode="decimal" /></div>
        <div><label style={label}>Maximum loss type</label>
          <select style={field} value={maxType} onChange={e => setMaxType(e.target.value as PropPhase["maxType"])}>
            <option value="static">Static (from the start)</option>
            <option value="trailing">Trailing the equity high</option>
            <option value="eod_trailing">Trailing the end-of-day balance</option>
          </select></div>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button type="button" onClick={onCancel} style={{ ...btn, border: "1px solid var(--tv-color-border)", background: "transparent", color: "var(--tv-color-text)" }}>Cancel</button>
        <button type="button" data-testid="prop-custom-add" disabled={!ok} onClick={add} style={{ ...btn, border: 0, background: "var(--tv-color-accent, #7c3aed)", color: "#fff", opacity: ok ? 1 : 0.5 }}>Add guard</button>
      </div>
    </div>
  );
}

function AddGuardForm({ onAdd, onCancel, onAddCustom, startCustom }: { onAdd: (programId: string, phase: number, size: number) => void; onCancel: () => void; onAddCustom: (custom: PropProgram, size: number) => void; startCustom?: boolean }) {
  const programs = usePropPrograms();
  const firms = useMemo(() => Array.from(new Set((programs || []).map(p => p.firm))), [programs]);
  const [firm, setFirm] = useState(startCustom ? "__custom" : "");
  const [programId, setProgramId] = useState("");
  const [phase, setPhase] = useState(0);
  const [size, setSize] = useState(0);
  if (!programs) return <div style={{ color: "var(--tv-color-text-muted)", margin: "10px 0" }}>Loading the prop firms…</div>;
  const custom = firm === "__custom";
  const list = programs.filter(p => p.firm === (firm || firms[0]));
  const prog = list.find(p => p.id === programId) || list[0];
  const sz = prog && prog.sizes.includes(size) ? size : prog?.sizes[Math.min(2, prog.sizes.length - 1)] || 0;
  const ph = prog?.phases[Math.min(phase, (prog?.phases.length || 1) - 1)];
  const field: React.CSSProperties = { width: "100%", height: 32, padding: "0 8px", borderRadius: 6, border: "1px solid var(--tv-color-border)", background: "var(--tv-color-pane-bg)", color: "var(--tv-color-text)", fontSize: 13 };
  const label: React.CSSProperties = { display: "block", fontSize: 12, color: "var(--tv-color-text-muted)", margin: "10px 0 4px" };
  const btn: React.CSSProperties = { flex: 1, height: 34, borderRadius: 8, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap", fontSize: 13 };
  return (
    <div data-testid="prop-add-form" style={{ padding: "4px 12px 12px", borderRadius: 8, border: "1px solid var(--tv-color-border)", marginBottom: 12 }}>
      <label style={label}>Prop firm</label>
      <select aria-label="Prop firm" data-testid="prop-firm" style={field} value={firm || firms[0]} onChange={e => { setFirm(e.target.value); setProgramId(""); setPhase(0); }}>
        {firms.map(f => <option key={f} value={f}>{f}</option>)}
        <option value="__custom">Custom rules (your own drawdown limits)</option>
      </select>
      {custom ? <CustomRules onAdd={onAddCustom} onCancel={onCancel} field={field} label={label} btn={btn} /> : <>
      <label style={label}>Challenge</label>
      <select aria-label="Challenge" style={field} value={prog?.id} onChange={e => { setProgramId(e.target.value); setPhase(0); }}>
        {list.map(p => <option key={p.id} value={p.id}>{p.program}</option>)}
      </select>
      <label style={label}>Phase</label>
      <select aria-label="Phase" style={field} value={prog && ph ? prog.phases.indexOf(ph) : 0} onChange={e => setPhase(Number(e.target.value))}>
        {prog?.phases.map((x, i) => <option key={x.name} value={i}>{x.name}</option>)}
      </select>
      <label style={label}>Account size</label>
      <select aria-label="Account size" style={field} value={sz} onChange={e => setSize(Number(e.target.value))}>
        {prog?.sizes.map(x => <option key={x} value={x}>{money(x)}{prog.fees?.[String(x)] != null ? ` · fee $${prog.fees[String(x)]}` : ""}</option>)}
      </select>
      {ph && (
        <div style={{ fontSize: 13, margin: "12px 0", display: "grid", gap: 4 }}>
          <span>Profit target <b>{pct(ph.target)}</b></span>
          <span>Daily loss <b>{pct(ph.daily)}</b>{ph.daily != null ? ` (${BASIS[ph.dailyBasis] || ph.dailyBasis})` : ""}</span>
          <span>Maximum loss <b>{pct(ph.max)}</b> ({MAXTYPE[ph.maxType] || ph.maxType})</span>
          <span>Minimum trading days <b>{ph.minDays || "none"}</b>{ph.maxDays ? ` · time limit ${ph.maxDays} days` : ""}</span>
          {prog.split != null && <span>Profit split <b>{prog.split}%</b></span>}
        </div>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" onClick={onCancel} style={{ ...btn, border: "1px solid var(--tv-color-border)", background: "transparent", color: "var(--tv-color-text)" }}>Cancel</button>
        <button type="button" data-testid="prop-add" onClick={() => prog && ph && onAdd(prog.id, prog.phases.indexOf(ph), sz)}
          style={{ ...btn, border: 0, background: "var(--tv-color-accent, #7c3aed)", color: "#fff" }}>Add guard</button>
      </div>
      </>}
    </div>
  );
}

export default function PropGuardPanel() {
  const s = useEngineState();
  usePropStore();
  const accountId = s.activeAccountId;
  const m = s.accounts.some(a => a.id === accountId) ? accountMetrics(s) : null;
  const guards = guardsOf(accountId);
  // false, or which form: a firm's rules or your own (custom drawdown rules)
  const [adding, setAdding] = useState<false | "firm" | "custom">(false);
  const now = marketNow(s.quotes);
  const accName = s.accounts.find(a => a.id === accountId)?.name || "this account";
  return (
    <div data-name="prop-guard-panel" style={{ height: "100%", overflowY: "auto", padding: "12px 14px", color: "var(--tv-color-text)", fontSize: 14 }}>
      <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 4 }}>Prop firm rule guard</div>
      <div style={{ fontSize: 12, color: "var(--tv-color-text-muted)", marginBottom: 10 }}>
        Your trades on {accName}, checked against prop firms&apos; challenge rules. Tick several to test the same trades against each.
      </div>
      {adding ? (
        <AddGuardForm startCustom={adding === "custom"} onCancel={() => setAdding(false)} onAdd={(programId, phase, size) => { if (m) addGuard(accountId, programId, phase, size, now, m.balance); setAdding(false); }}
          onAddCustom={(custom, size) => { if (m) addGuard(accountId, "custom", 0, size, now, m.balance, { custom }); setAdding(false); }} />
      ) : (
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          <button type="button" data-testid="prop-add-open" onClick={() => setAdding("firm")}
            style={{ flex: 1, minWidth: 0, height: 36, borderRadius: 8, border: "1px dashed var(--tv-color-accent, #7c3aed)", background: "transparent", color: "var(--tv-color-accent, #7c3aed)", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}>
            + Prop firm guard
          </button>
          {/* (your own drawdown rules: also in the firm list, but easy to miss there) */}
          <button type="button" data-testid="prop-add-custom" onClick={() => setAdding("custom")}
            style={{ flex: 1, minWidth: 0, height: 36, borderRadius: 8, border: "1px dashed var(--tv-color-accent, #7c3aed)", background: "transparent", color: "var(--tv-color-accent, #7c3aed)", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}>
            + Custom DD rules
          </button>
        </div>
      )}
      {!m ? null : guards.length === 0 ? (
        !adding && <div style={{ fontSize: 13, color: "var(--tv-color-text-muted)" }}>No guards on this account yet.</div>
      ) : guards.map(g => <GuardCard key={g.id} g={g} balance={m.balance} equity={m.equity} now={now} />)}
      <div style={{ fontSize: 11, color: "var(--tv-color-text-muted)", marginTop: 8 }}>Firms change their rules: check theirs before you buy. In a backtest session, a challenge can be picked when the session is created.</div>
    </div>
  );
}
