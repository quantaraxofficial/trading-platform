"use client";
// The premium prompt: what a click on an extras button shows someone without the plan (lib/premiumPrompt)
import React, { useEffect, useState } from "react";
import { PREMIUM_PROMPT_EVENT } from "../lib/premiumPrompt";
import { useEscapeClose } from "../lib/useEscapeClose";
import { VcBadge } from "./VcLogo";

export default function PremiumPrompt() {
  const [feature, setFeature] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setFeature((e as CustomEvent).detail?.feature || "This feature");
    window.addEventListener(PREMIUM_PROMPT_EVENT, on);
    return () => window.removeEventListener(PREMIUM_PROMPT_EVENT, on);
  }, []);
  const close = () => setFeature(null);
  useEscapeClose(close, !!feature);
  if (!feature) return null;
  const btn: React.CSSProperties = { height: 36, padding: "0 16px", borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: "pointer", textDecoration: "none", display: "inline-flex", alignItems: "center" };
  return (
    <div data-name="premium-prompt" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}
      style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div role="dialog" aria-label="Premium feature" style={{ width: 380, maxWidth: "92vw", background: "var(--tv-color-pane-bg, #1e222d)", color: "var(--tv-color-text, #d1d4dc)", border: "1px solid var(--tv-color-border, #434651)", borderRadius: 12, padding: 24, boxShadow: "0 12px 40px rgba(0,0,0,0.5)", position: "relative" }}>
        <button type="button" aria-label="Close" onClick={close} style={{ position: "absolute", top: 10, right: 12, background: "none", border: "none", color: "inherit", fontSize: 20, cursor: "pointer" }}>×</button>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
          <VcBadge size={32} round />
          <div style={{ fontSize: 17, fontWeight: 700 }}>Premium feature</div>
        </div>
        <p style={{ margin: "0 0 8px", fontSize: 14, lineHeight: 1.55 }}><b>{feature}</b> comes with VelorisCharts Premium.</p>
        <p style={{ margin: "0 0 20px", fontSize: 13, lineHeight: 1.55, opacity: 0.75 }}>
          Premium adds the voice assistant, live-market replay, collabs and chats, prop-firm tools, trading games, Flow Radar and more.
          Got a free-trial link from someone? Open it to claim 2 months free.
        </p>
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end" }}>
          <button type="button" onClick={close} style={{ ...btn, background: "none", border: "1px solid var(--tv-color-border, #5d606b)", color: "inherit" }}>Not now</button>
          <a href="/contact?topic=plans" target="_blank" rel="noreferrer" onClick={close} style={{ ...btn, background: "var(--tv-color-accent, #fff)", color: "var(--tv-color-on-accent, #131722)", border: "none" }}>Get Premium</a>
        </div>
      </div>
    </div>
  );
}
