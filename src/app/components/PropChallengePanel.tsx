"use client";

// The right toolbar's Prop challenge simulator (premium with the extras): pick a prop firm's challenge
// (its published rules, lib/propGuard) and take it on a demo — an ordinary paper account of the
// challenge's size, in the trading panel like any other (no dashboard of its own). Phase after phase:
// an animation as the demo is made, as each phase is passed (the account starts the next on a fresh
// balance), on reaching funded, and on a breach. Not affiliated with any firm: practice only.
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { engine, useEngineState } from "../trading/store";
import { accountMetrics } from "../trading/engine";
import { addGuard, money, nextPhase, programOf, usePropPrograms, usePropStore, type PropGuard } from "../lib/propGuard";
import { GuardCard, marketNow } from "./PropGuardPanel";

type Anim = { kind: "creating" | "passed" | "funded" | "failed"; title: string; sub: string } | null;
// (the animation showing, wherever the page is: PropChallengeWatcher draws it)
let animNow: Anim = null;
const animSubs = new Set<() => void>();
const setAnim = (a: Anim) => { animNow = a; animSubs.forEach(f => f()); };
const useAnim = () => useSyncExternalStore(f => { animSubs.add(f); return () => { animSubs.delete(f); }; }, () => animNow, () => null);

const STYLE = `
@keyframes tpcPop { 0% { transform: scale(.6); opacity: 0 } 60% { transform: scale(1.06); opacity: 1 } 100% { transform: scale(1) } }
@keyframes tpcFall { 0% { transform: translateY(-20vh) rotate(0) } 100% { transform: translateY(110vh) rotate(720deg) } }
@keyframes tpcSpin { to { transform: rotate(360deg) } }
@keyframes tpcShake { 0%,100% { transform: translateX(0) } 20%,60% { transform: translateX(-10px) } 40%,80% { transform: translateX(10px) } }
@keyframes tpcGlow { 0%,100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--tv-color-accent) 50%, transparent) } 50% { box-shadow: 0 0 40px 12px color-mix(in srgb, var(--tv-color-accent) 35%, transparent) } }
@keyframes tpcStep { from { opacity: 0; transform: translateY(6px) } to { opacity: 1; transform: none } }
`;

function Confetti({ n = 70 }: { n?: number }) {
  const bits = useMemo(() => Array.from({ length: n }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 1.2, dur: 2.2 + Math.random() * 1.8, size: 6 + Math.random() * 6,
    color: ["var(--tv-color-accent)", "#f59e0b", "#10b981", "#ec4899", "#3b82f6", "#facc15"][i % 6],
  })), [n]);
  return <>{bits.map((b, i) => (
    <span key={i} aria-hidden style={{ position: "fixed", top: 0, left: `${b.left}vw`, width: b.size, height: b.size * 0.45, background: b.color, borderRadius: 2,
      animation: `tpcFall ${b.dur}s linear ${b.delay}s forwards`, zIndex: 6001, pointerEvents: "none" }} />
  ))}</>;
}

function Overlay({ anim, onClose }: { anim: NonNullable<Anim>; onClose: () => void }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (anim.kind !== "creating") return;
    const t = [setTimeout(() => setStep(1), 700), setTimeout(() => setStep(2), 1400), setTimeout(() => setStep(3), 2100)];
    return () => t.forEach(clearTimeout);
  }, [anim.kind]);
  const color = anim.kind === "failed" ? "#f23645" : anim.kind === "creating" ? "var(--tv-color-accent)" : "#10b981";
  const icon = anim.kind === "failed" ? "✕" : anim.kind === "funded" ? "🏆" : anim.kind === "passed" ? "✓" : "";
  return createPortal(
    <div role="dialog" aria-label={anim.title} onMouseDown={e => { if (e.target === e.currentTarget && anim.kind !== "creating") onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 6000, background: "rgba(5,2,12,.72)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <style>{STYLE}</style>
      {(anim.kind === "passed" || anim.kind === "funded") && <Confetti n={anim.kind === "funded" ? 140 : 70} />}
      <div style={{ width: 380, maxWidth: "100%", textAlign: "center", padding: "28px 24px", borderRadius: 18, color: "#fff",
        background: "linear-gradient(160deg, #1c1030, #0d0718)", border: `1px solid ${color}66`, animation: `tpcPop .5s ease-out, ${anim.kind === "failed" ? "tpcShake .5s .5s" : "tpcGlow 2.4s ease-in-out infinite"}` }}>
        {anim.kind === "creating" ? (
          <div aria-hidden style={{ width: 64, height: 64, margin: "0 auto 14px", borderRadius: "50%", border: "5px solid color-mix(in srgb, var(--tv-color-accent) 25%, transparent)", borderTopColor: "var(--tv-color-accent-soft)", animation: "tpcSpin .9s linear infinite" }} />
        ) : (
          <div aria-hidden style={{ width: 72, height: 72, margin: "0 auto 14px", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 36, fontWeight: 800,
            background: `${color}22`, color, border: `3px solid ${color}`, animation: "tpcPop .6s .1s ease-out both" }}>{icon}</div>
        )}
        <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 6 }}>{anim.title}</div>
        <div style={{ fontSize: 14, color: "var(--tv-color-accent-soft)", marginBottom: anim.kind === "creating" ? 14 : 18 }}>{anim.sub}</div>
        {anim.kind === "creating" && (
          <div style={{ display: "grid", gap: 6, textAlign: "left", fontSize: 13, maxWidth: 260, margin: "0 auto" }}>
            {["Opening a demo account", "Loading the challenge's rules", "Setting the balance and limits"].map((t, i) => step > i && (
              <div key={t} style={{ animation: "tpcStep .35s ease-out both", color: "var(--tv-color-accent-soft)" }}><span style={{ color: "#10b981", marginRight: 8 }}>✓</span>{t}</div>
            ))}
          </div>
        )}
        {anim.kind !== "creating" && (
          <button type="button" autoFocus onClick={onClose} style={{ height: 38, padding: "0 22px", borderRadius: 10, border: 0, background: color, color: "#fff", fontWeight: 700, cursor: "pointer" }}>
            {anim.kind === "failed" ? "Close" : "Continue"}
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}

const DISCLAIMER = "Practice only. Not affiliated with or endorsed by any prop firm; rules from their public pages (date shown per firm). Results don't transfer to the real firm.";

// Always mounted (ChartApp, premium): a phase passed moves the challenge on (the account reset to a
// fresh balance), and the animations show wherever the page is
export function PropChallengeWatcher() {
  const s = useEngineState();
  const store = usePropStore();
  const anim = useAnim();
  const seen = useRef<Record<string, string>>({});
  const now = marketNow(s.quotes);
  const challenges: PropGuard[] = store.guards.filter(g => g.challenge && s.accounts.some(a => a.id === g.accountId));
  useEffect(() => {
    for (const g of challenges) {
      const key = `${g.phase}:${g.track.status}`;
      if (seen.current[g.id] === key) continue;
      const first = seen.current[g.id] === undefined;
      seen.current[g.id] = key;
      if (first && g.track.status !== "passed") continue;      // (as it was on load: no animation)
      const prog = programOf(g);
      if (!prog) continue;
      const ph = prog.phases[g.phase];
      if (g.track.status === "passed" && g.phase < prog.phases.length - 1) {
        const next = prog.phases[g.phase + 1];
        const funded = g.phase + 1 === prog.phases.length - 1 && next.target == null;
        setAnim({ kind: funded ? "funded" : "passed", title: funded ? "You're funded!" : `${ph.name} passed!`,
          sub: funded ? `${prog.firm}-style ${prog.program}: every phase cleared. The funded stage starts on a fresh ${money(g.size)}.`
            : `${g.track.reason}. ${next.name} starts now on a fresh ${money(g.size)}.` });
        engine.resetAccount(g.accountId, g.size);
        nextPhase(g.id, now, g.size);
      } else if (g.track.status === "failed" && !first) {
        setAnim({ kind: "failed", title: "Challenge failed", sub: `${g.track.reason}. Try again whenever you're ready.` });
      }
    }
  }, [challenges, now]);   // eslint-disable-line react-hooks/exhaustive-deps
  return anim ? <Overlay anim={anim} onClose={() => setAnim(null)} /> : null;
}

export default function PropChallengePanel() {
  const s = useEngineState();
  const programs = usePropPrograms();
  const store = usePropStore();
  const [firm, setFirm] = useState("");
  const [programId, setProgramId] = useState("");
  const [size, setSize] = useState(0);
  const now = marketNow(s.quotes);

  // The challenges taken (their demo accounts still there), newest first
  const challenges: PropGuard[] = store.guards.filter(g => g.challenge && s.accounts.some(a => a.id === g.accountId)).reverse();
  const active = challenges[0];


  const firms = useMemo(() => Array.from(new Set((programs || []).map(p => p.firm))), [programs]);
  const list = (programs || []).filter(p => p.firm === (firm || firms[0]));
  const prog = list.find(p => p.id === programId) || list[0];
  const sz = prog && prog.sizes.includes(size) ? size : prog?.sizes[Math.min(2, (prog?.sizes.length || 1) - 1)] || 0;

  const start = () => {
    if (!prog) return;
    setAnim({ kind: "creating", title: "Creating your demo", sub: `${prog.firm}-style ${prog.program} · ${money(sz)}` });
    setTimeout(() => {
      const id = engine.createAccount(`Challenge · ${prog.firm}-style ${prog.program} · ${money(sz)}`, sz) as unknown as string;
      const st = engine.getState();
      const accId = typeof id === "string" ? id : st.activeAccountId;
      addGuard(accId, prog.id, 0, sz, marketNow(st.quotes), sz, { challenge: true });
      setAnim(null);
    }, 2800);
  };

  const field: React.CSSProperties = { width: "100%", height: 32, padding: "0 8px", borderRadius: 6, border: "1px solid var(--tv-color-border)", background: "var(--tv-color-pane-bg)", color: "var(--tv-color-text)", fontSize: 13 };
  const label: React.CSSProperties = { display: "block", fontSize: 12, color: "var(--tv-color-text-muted)", margin: "10px 0 4px" };
  const m = active && s.accounts.some(a => a.id === active.accountId) ? accountMetrics(s, active.accountId) : null;
  const ph = active ? programOf(active)?.phases[active.phase] : null;
  return (
    <div data-name="prop-challenge-panel" style={{ height: "100%", overflowY: "auto", padding: "12px 14px", color: "var(--tv-color-text)", fontSize: 14 }}>
      <div style={{ fontSize: 16, fontWeight: 600 }}>Prop challenge simulator</div>
      <div style={{ fontSize: 12, color: "var(--tv-color-text-muted)", margin: "4px 0 12px" }}>Take a firm-style challenge on a demo account, phase by phase.</div>

      {active && m && ph && (
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 12, color: "var(--tv-color-text-muted)", marginBottom: 6 }}>Your challenge · {ph.name}{s.activeAccountId !== active.accountId ? " (switch to its account in the trading panel to trade it)" : ""}</div>
          <GuardCard g={active} balance={m.balance} equity={m.equity} now={now} />
        </div>
      )}

      {!programs ? <div style={{ color: "var(--tv-color-text-muted)" }}>Loading the challenges…</div> : (
        <div style={{ padding: "4px 12px 12px", borderRadius: 8, border: "1px solid var(--tv-color-border)" }}>
          <label style={label}>Firm</label>
          <select aria-label="Firm" style={field} value={firm || firms[0]} onChange={e => { setFirm(e.target.value); setProgramId(""); }}>
            {firms.map(f => <option key={f} value={f}>{f}-style</option>)}
          </select>
          <label style={label}>Challenge</label>
          <select aria-label="Challenge" style={field} value={prog?.id} onChange={e => setProgramId(e.target.value)}>
            {list.map(p => <option key={p.id} value={p.id}>{p.program}</option>)}
          </select>
          <label style={label}>Account size</label>
          <select aria-label="Account size" style={field} value={sz} onChange={e => setSize(Number(e.target.value))}>
            {prog?.sizes.map(x => <option key={x} value={x}>{money(x)}</option>)}
          </select>
          {prog && (
            <div style={{ fontSize: 12, margin: "10px 0", color: "var(--tv-color-text-muted)", display: "grid", gap: 3 }}>
              {prog.phases.map((x, i) => (
                <span key={x.name + i}><b style={{ color: "var(--tv-color-text)" }}>{x.name}</b>: {x.target != null ? `target ${x.target}%` : "no target"}{x.daily != null ? ` · daily ${x.daily}%` : ""} · max {x.max}%{x.maxType !== "static" ? " trailing" : ""}{x.minDays ? ` · ${x.minDays}+ days` : ""}</span>
              ))}
            </div>
          )}
          <button type="button" data-testid="prop-challenge-start" onClick={start} disabled={!prog}
            style={{ width: "100%", height: 36, borderRadius: 8, border: 0, background: "var(--tv-color-accent)", color: "var(--tv-color-on-accent)", fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {active ? "Start a new challenge" : "Start the challenge"}
          </button>
        </div>
      )}
      <p style={{ fontSize: 11, color: "var(--tv-color-text-muted)", marginTop: 10 }}>{DISCLAIMER}</p>
    </div>
  );
}
