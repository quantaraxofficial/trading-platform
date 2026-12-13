"use client";

// Screeners (as on TradingView), on our own data (lib/screener):
//  · Screener: every symbol with its figures from its daily candles; presets, filters, column sets
//    (Overview, Performance, Technicals), sorting; a row opens its chart
//  · Pine Screener: a Pine script (built-in, community, or one of yours) run on every symbol of a list
//    at a timeframe; its plots' last values as the columns, filtered with conditions
import React, { useEffect, useRef, useState } from "react";
import SiteNav from "../components/external/SiteNav";
import { Screener, PineScreener, type Mode } from "../components/ScreenerViews";

// The page as TradingView's: full width on a plain background; "Screener ▾" switches to the Pine Screener
export default function ScreenerPage() {
  const [mode, setMode] = useState<Mode>("screener");
  // (?mode=pine read once mounted: the server's page and the first render stay the same)
  useEffect(() => { if (new URLSearchParams(window.location.search).get("mode") === "pine") setMode("pine"); }, []);
  const [menu, setMenu] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!menu) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setMenu(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(false); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [menu]);
  const pick = (m: Mode) => { setMode(m); setMenu(false); history.replaceState(null, "", m === "pine" ? "?mode=pine" : location.pathname); };
  const caret = <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="m5 7.5 4 4 4-4" /></svg>;
  const switcher = (
    <span ref={ref} style={{ position: "relative", display: "block", marginBottom: mode === "pine" ? 16 : 6 }}>
      <button type="button" className={mode === "pine" ? "scr-title" : "scr-label"} onClick={() => setMenu(m => !m)} data-testid="screener-mode">
        {mode === "pine" ? "Pine Screener" : "Screener"}{caret}
      </button>
      {menu && (
        <div className="scr-pop">
          {(["screener", "pine"] as Mode[]).map(m => (
            <button key={m} type="button" className={`item${mode === m ? " on" : ""}`} onClick={() => pick(m)}>{m === "pine" ? "Pine Screener" : "Screener"}{mode === m && <span>✓</span>}</button>
          ))}
        </div>
      )}
    </span>
  );
  return (
    <div data-site-page style={{ minHeight: "100vh", background: "#0f0f0f", color: "#dbdbdb" }}>
      <SiteNav plain />
      <main style={{ padding: "96px 20px 40px" }}>
        {mode === "pine" ? <PineScreener modeSwitch={switcher} /> : <Screener modeSwitch={switcher} />}
      </main>
    </div>
  );
}
