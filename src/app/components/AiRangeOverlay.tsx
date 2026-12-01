"use client";

// AI range's screens (lib/aiRange), as on TradingView: while armed, "Click to set the start and the end
// of the range"; once picked, the menu by the range (three suggestions and "Ask about this range…");
// then the answer card with the AI's answer, the range's figures, its levels and a box for follow-ups.
import React, { useState } from "react";
import { createPortal } from "react-dom";
import { askAboutRange, closeAiRange, disarmAiRange, SUGGESTIONS, useAiRange } from "../lib/aiRange";
import { useEscapeClose } from "../lib/useEscapeClose";

export function AiSparkIcon({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden>
      <path d="M5.5 7v14M22.5 7v14" strokeDasharray="2 2" />
      <path d="M14 8.5c.5 2.6 1.9 4 4.5 4.5-2.6.5-4 1.9-4.5 4.5-.5-2.6-1.9-4-4.5-4.5 2.6-.5 4-1.9 4.5-4.5Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

const fmt = (n: number) => (Math.abs(n) >= 1000 ? n.toLocaleString(undefined, { maximumFractionDigits: 2 }) : n.toLocaleString(undefined, { maximumFractionDigits: n < 10 ? 5 : 3 }));
const when = (t: number) => new Date(t * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const card: React.CSSProperties = {
  background: "var(--st-menu-bg, var(--tv-color-pane-bg, #1e222d))", color: "var(--tv-color-text, #d1d4dc)", border: "1px solid var(--tv-color-border, #2a2e39)",
  borderRadius: 10, boxShadow: "0 8px 28px rgba(0,0,0,.45)", fontSize: 13,
};
const suggestion: React.CSSProperties = {
  display: "flex", alignItems: "center", gap: 8, width: "100%", height: 34, padding: "0 12px", borderRadius: 8, border: 0, cursor: "pointer",
  background: "var(--tv-color-item-hover, #2a2e39)", color: "inherit", fontSize: 13, fontWeight: 600, textAlign: "left", whiteSpace: "nowrap",
};

function AskBox({ placeholder, onAsk }: { placeholder: string; onAsk: (q: string) => void }) {
  const [q, setQ] = useState("");
  const go = () => { if (q.trim()) { onAsk(q); setQ(""); } };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, border: "1px solid var(--tv-color-border, #2a2e39)", borderRadius: 8, padding: "0 4px 0 10px", height: 36 }}>
      <input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { e.stopPropagation(); if (e.key === "Enter") go(); }} placeholder={placeholder} aria-label={placeholder}
        style={{ flex: 1, minWidth: 0, background: "transparent", border: 0, outline: "none", color: "inherit", fontSize: 13 }} />
      <button type="button" aria-label="Ask" onClick={go} disabled={!q.trim()}
        style={{ width: 28, height: 28, borderRadius: 6, border: 0, background: q.trim() ? "var(--tv-color-accent, #7c3aed)" : "transparent", color: q.trim() ? "#fff" : "inherit", cursor: q.trim() ? "pointer" : "default", fontSize: 15 }}>→</button>
    </div>
  );
}

function Menu() {
  const { picked } = useAiRange();
  useEscapeClose(closeAiRange);
  if (!picked) return null;
  const W = 300, left = Math.max(8, Math.min(window.innerWidth - W - 8, picked.x - W - 12)), top = Math.max(60, Math.min(window.innerHeight - 220, picked.y - 60));
  return (
    <div data-testid="ai-range-menu" style={{ ...card, position: "fixed", left, top, width: W, padding: 10, zIndex: 3500, display: "grid", gap: 6 }}>
      {SUGGESTIONS.map(s => (
        <button key={s} type="button" style={suggestion} onClick={() => askAboutRange(s)}><span style={{ color: "var(--tv-color-accent, #7c3aed)" }}>✦</span>{s}</button>
      ))}
      <AskBox placeholder="Ask about this range…" onAsk={askAboutRange} />
    </div>
  );
}

function Answer() {
  const { result: r, busy } = useAiRange();
  if (!r) return null;
  const f = r.facts;
  const biasCol = r.ai?.bias === "bullish" ? "#089981" : r.ai?.bias === "bearish" ? "#f23645" : "var(--tv-color-text-muted, #868993)";
  return (
    <div data-testid="ai-range-answer" style={{ ...card, position: "fixed", right: 70, top: 80, width: 380, maxHeight: "calc(100vh - 140px)", display: "flex", flexDirection: "column", zIndex: 3400 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderBottom: "1px solid var(--tv-color-border, #2a2e39)" }}>
        <span style={{ color: "var(--tv-color-accent, #7c3aed)", display: "inline-flex" }}><AiSparkIcon size={22} /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <b>AI range · {r.symbol}</b>
          <div style={{ fontSize: 11, color: "var(--tv-color-text-muted, #868993)" }}>{when(r.from)} – {when(r.to)}{f ? ` · ${f.bars} candles` : ""}</div>
        </div>
        <button type="button" aria-label="Close" onClick={closeAiRange} style={{ border: 0, background: "none", color: "inherit", fontSize: 18, cursor: "pointer" }}>×</button>
      </div>
      <div style={{ padding: 12, overflowY: "auto", display: "grid", gap: 10 }}>
        <div style={{ fontWeight: 600 }}>{r.question}</div>
        {busy ? <div style={{ color: "var(--tv-color-text-muted)" }}>Reading the range…</div> : <>
          {r.ai?.summary && <p style={{ margin: 0, lineHeight: 1.5 }}>{r.ai.summary}</p>}
          {r.ai?.points?.length ? <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 3 }}>{r.ai.points.map(p => <li key={p}>{p}</li>)}</ul> : null}
          {r.error && <div style={{ color: "#ff9800" }}>{r.error}</div>}
          {r.ai && <div>Ended <b style={{ color: biasCol }}>{r.ai.bias}</b></div>}
          {r.ai?.levels?.length ? (
            <div><div style={{ fontSize: 11, color: "var(--tv-color-text-muted)", marginBottom: 4 }}>LEVELS</div>
              {r.ai.levels.map(l => <div key={l.price + l.label} style={{ display: "flex", gap: 8 }}><b style={{ minWidth: 80 }}>{fmt(l.price)}</b><span>{l.label}</span></div>)}</div>
          ) : null}
        </>}
        {f && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "4px 12px", fontSize: 12, padding: 10, borderRadius: 8, background: "var(--tv-color-item-hover, #2a2e39)" }}>
            <span>Change <b style={{ color: f.change >= 0 ? "#089981" : "#f23645" }}>{f.change >= 0 ? "+" : ""}{f.changePct.toFixed(2)}%</b></span>
            <span>Range <b>{f.rangePct.toFixed(2)}%</b></span>
            <span>High <b>{fmt(f.high)}</b> · {when(f.highTime)}</span>
            <span>Low <b>{fmt(f.low)}</b> · {when(f.lowTime)}</span>
            <span>Up / down candles <b>{f.up} / {f.down}</b></span>
            {f.volumeVsBefore != null && <span>Volume <b>{(f.volumeVsBefore * 100).toFixed(0)}%</b> of before</span>}
          </div>
        )}
        <div style={{ fontSize: 11, color: "var(--tv-color-text-muted)" }}>AI can make mistakes. Not financial advice.</div>
      </div>
      {!busy && f && (
        <div style={{ padding: 10, borderTop: "1px solid var(--tv-color-border, #2a2e39)", display: "grid", gap: 6 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {SUGGESTIONS.filter(s => s !== r.question).map(s => (
              <button key={s} type="button" onClick={() => askAboutRange(s)} style={{ ...suggestion, width: "auto", height: 28, fontSize: 12, fontWeight: 500 }}>{s}</button>
            ))}
          </div>
          <AskBox placeholder="Ask more about this range…" onAsk={askAboutRange} />
        </div>
      )}
    </div>
  );
}

// (as on TradingView, the hint goes with the pointer, just above it)
function Hint() {
  const { armed } = useAiRange();
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  React.useEffect(() => {
    if (!armed) return;
    const mv = (e: PointerEvent) => setAt({ x: e.clientX, y: e.clientY });
    window.addEventListener("pointermove", mv);
    return () => window.removeEventListener("pointermove", mv);
  }, [armed]);
  if (!armed) return null;
  const pos: React.CSSProperties = at ? { left: Math.min(window.innerWidth - 340, at.x - 60), top: Math.max(8, at.y + 24) } : { left: "50%", bottom: 90, transform: "translateX(-50%)" };
  return (
    <div role="status" style={{ position: "fixed", ...pos, pointerEvents: "auto", zIndex: 3500, padding: "8px 14px", borderRadius: 8,
      background: "rgba(30,34,45,.92)", color: "#fff", fontSize: 13, fontWeight: 600, display: "flex", alignItems: "center", gap: 10 }}>
      Click to set the start and the end of the range
      <button type="button" onClick={disarmAiRange} style={{ border: 0, background: "none", color: "#fff", opacity: .7, cursor: "pointer", fontSize: 13 }}>Cancel</button>
    </div>
  );
}

const noSub = () => () => {};
export default function AiRangeOverlay() {
  // (in the browser only: no effect needed to know it — one setting a "mounted" flag was seen never to run)
  const mounted = React.useSyncExternalStore(noSub, () => true, () => false);
  // A click anywhere outside the menu / answer closes the whole AI range (the range, the menu, the answer)
  const { picked, result } = useAiRange();
  React.useEffect(() => {
    if (!picked && !result) return;
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('[data-testid="ai-range-menu"],[data-testid="ai-range-answer"]')) return;
      closeAiRange();
    };
    // (after the click that finished the range)
    const id = window.setTimeout(() => window.addEventListener("pointerdown", down, true), 0);
    return () => { clearTimeout(id); window.removeEventListener("pointerdown", down, true); };
  }, [!!picked || !!result]);
  if (!mounted) return null;
  return createPortal(<><Hint /><Menu /><Answer /></>, document.body);
}
