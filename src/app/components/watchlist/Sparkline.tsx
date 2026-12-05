"use client";

// A watchlist row's trend: the last 24 hours as a small line (hourly closes), green when it ends higher
// than it started, red when lower. From our own data (gold, forex, NIFTY and the other streamed symbols:
// lib/vantageFeed; crypto: lib/cryptoFeed); a symbol priced by the outside data plan shows none (its 8
// requests a minute are kept for the chart). Each symbol's line is fetched once in 10 minutes, shared.

import { useEffect, useState } from "react";
import { fetchVantageCandles, isVantageSymbol } from "@/app/lib/vantageFeed";
import { fetchCryptoCandles, isCryptoSymbol } from "@/app/lib/cryptoFeed";

const cache = new Map<string, { at: number; closes: number[] | null; p?: Promise<number[] | null> }>();
const TTL = 10 * 60_000;

function load(sym: string): Promise<number[] | null> {
  const hit = cache.get(sym);
  if (hit && Date.now() - hit.at < TTL) return hit.p ?? Promise.resolve(hit.closes);
  const p = (async () => {
    try {
      const bars = isCryptoSymbol(sym) ? await fetchCryptoCandles(sym, "1h") : isVantageSymbol(sym) ? await fetchVantageCandles(sym, "1h") : null;
      const closes = bars ? bars.slice(-24).map(b => b.close).filter(v => isFinite(v)) : null;
      cache.set(sym, { at: Date.now(), closes: closes && closes.length > 1 ? closes : null });
      return closes && closes.length > 1 ? closes : null;
    } catch { cache.set(sym, { at: Date.now(), closes: null }); return null; }
  })();
  cache.set(sym, { at: Date.now(), closes: null, p });
  return p;
}

export default function Sparkline({ symbol, width = 56, height = 18 }: { symbol: string; width?: number; height?: number }) {
  const [closes, setCloses] = useState<number[] | null>(() => cache.get(symbol)?.closes ?? null);
  const supported = isCryptoSymbol(symbol) || isVantageSymbol(symbol);
  useEffect(() => {
    if (!supported) return;
    let gone = false;
    void load(symbol).then(c => { if (!gone) setCloses(c); });
    return () => { gone = true; };
  }, [symbol, supported]);
  if (!supported || !closes) return <span style={{ display: "inline-block", width }} />;
  const lo = Math.min(...closes), hi = Math.max(...closes), span = hi - lo || 1;
  const pts = closes.map((v, i) => `${((i / (closes.length - 1)) * (width - 2) + 1).toFixed(1)},${(height - 1 - ((v - lo) / span) * (height - 2)).toFixed(1)}`).join(" ");
  const up = closes[closes.length - 1] >= closes[0];
  const col = up ? "var(--tv-color-bull, #089981)" : "var(--tv-color-bear, #f23645)";
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-label={`Last 24 hours: ${up ? "up" : "down"}`} style={{ display: "block", marginLeft: "auto" }}>
      <polyline points={pts} fill="none" stroke={col} strokeWidth="1.2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
