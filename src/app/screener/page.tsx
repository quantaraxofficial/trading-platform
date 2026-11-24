"use client";

// Screeners (as on TradingView), on our own data (lib/screener):
//  · Screener: every symbol with its figures from its daily candles; presets, filters, column sets
//    (Overview, Performance, Technicals), sorting; a row opens its chart
//  · Pine Screener: a Pine script (built-in, community, or one of yours) run on every symbol of a list
//    at a timeframe; its plots' last values as the columns, filtered with conditions
import React, { useState } from "react";
import SiteNav from "../components/external/SiteNav";
import { Screener, PineScreener, type Mode } from "../components/ScreenerViews";

const card = "rounded-xl border border-purple-800/50 bg-black/40";

export default function ScreenerPage() {
  const [mode, setMode] = useState<Mode>(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("mode") === "pine" ? "pine" : "screener"));
  const [menu, setMenu] = useState(false);
  return (
    <div data-site-page className="min-h-screen bg-gradient-to-br from-black via-purple-950 to-black text-white" style={{ fontFamily: "Inter, sans-serif" }}>
      <SiteNav />
      <main className="max-w-7xl mx-auto px-4 pt-28 pb-10">
        <div className="relative mb-4">
          <button type="button" className="text-2xl font-bold flex items-center gap-2" onClick={() => setMenu(m => !m)} data-testid="screener-mode">
            {mode === "pine" ? "Pine Screener" : "Screener"} <span className="text-base">▾</span>
          </button>
          {menu && (
            <div className={`${card} absolute z-30 mt-2 py-1 w-52 bg-gray-950`}>
              {(["screener", "pine"] as Mode[]).map(m => (
                <button key={m} type="button" className={`block w-full text-left px-4 py-2 text-sm hover:bg-purple-900/40 ${mode === m ? "text-white font-semibold" : "text-purple-200"}`}
                  onClick={() => { setMode(m); setMenu(false); history.replaceState(null, "", m === "pine" ? "?mode=pine" : location.pathname); }}>
                  {m === "pine" ? "Pine Screener" : "Screener"}
                </button>
              ))}
            </div>
          )}
        </div>
        {mode === "pine" ? <PineScreener /> : <Screener />}
      </main>
    </div>
  );
}
