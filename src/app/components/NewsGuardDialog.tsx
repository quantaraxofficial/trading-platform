"use client";

// The news guard's warning (lib/newsGuard): high-impact news on the symbol's currencies right now.
// "Don't trade" (or Escape) cancels the order; "Trade anyway" places it.
import React from "react";
import { createPortal } from "react-dom";
import { answerNews, useNewsAsk, newsGuard } from "../lib/newsGuard";
import { useEscapeClose } from "../lib/useEscapeClose";

const fmt = (t: number) => new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const ago = (t: number) => {
  const m = Math.round((t * 1000 - Date.now()) / 60000);
  return m === 0 ? "now" : m > 0 ? `in ${m} min` : `${-m} min ago`;
};

function Dialog() {
  const ask = useNewsAsk()!;
  useEscapeClose(() => answerNews(false));
  const btn: React.CSSProperties = { height: 36, padding: "0 16px", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer", border: "1px solid var(--tv-color-border, #2a2e39)" };
  return createPortal(
    <div onMouseDown={e => { if (e.target === e.currentTarget) answerNews(false); }}
      style={{ position: "fixed", inset: 0, zIndex: 5000, background: "rgba(0,0,0,.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="alertdialog" aria-label="High-impact news" data-testid="news-guard-dialog"
        style={{ width: 420, maxWidth: "100%", background: "var(--st-menu-bg, var(--tv-color-pane-bg, #1e222d))", color: "var(--tv-color-text, #d1d4dc)", borderRadius: 10, boxShadow: "0 8px 32px rgba(0,0,0,.45)", padding: 20, fontSize: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
          <span aria-hidden style={{ width: 32, height: 32, borderRadius: "50%", background: "rgba(242,54,69,.15)", color: "#f23645", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 18, fontWeight: 700 }}>!</span>
          <b style={{ fontSize: 17 }}>High-impact news on {ask.symbol}</b>
        </div>
        <p style={{ margin: "0 0 12px", color: "var(--tv-color-text-muted, #868993)" }}>
          You asked not to trade within {newsGuard.get().minutes} minutes of high-impact news. {ask.side === "buy" ? "Buy" : "Sell"} anyway?
        </p>
        <ul style={{ listStyle: "none", margin: "0 0 16px", padding: 0, display: "grid", gap: 6 }}>
          {ask.events.slice(0, 4).map(e => (
            <li key={e.id} style={{ display: "flex", gap: 8, alignItems: "center", padding: "6px 8px", borderRadius: 6, background: "rgba(242,54,69,.08)" }}>
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#f23645", flex: "none" }} />
              <b style={{ flex: "none" }}>{e.currency}</b>
              <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.title}</span>
              <span style={{ flex: "none", color: "var(--tv-color-text-muted, #868993)" }}>{fmt(e.time)} · {ago(e.time)}</span>
            </li>
          ))}
        </ul>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" autoFocus onClick={() => answerNews(false)} data-testid="news-guard-cancel"
            style={{ ...btn, background: "var(--tv-color-accent)", color: "var(--tv-color-on-accent)", borderColor: "transparent" }}>Don&apos;t trade</button>
          <button type="button" onClick={() => answerNews(true)} data-testid="news-guard-anyway"
            style={{ ...btn, background: "transparent", color: "inherit" }}>Trade anyway</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default function NewsGuardDialog() {
  const ask = useNewsAsk();
  return ask ? <Dialog /> : null;
}
