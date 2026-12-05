// Earnings and dividends for the chart's E / D marks (premium with live replay): stocks only (not
// forex, metals, indices or crypto), from /api/corporate-events, kept for the session per symbol.

import { isVantageSymbol } from "./vantageFeed";
import { isCryptoSymbol } from "./cryptoFeed";

export type CorporateEvents = { earnings: { date: string; time?: string; epsEstimate?: number | null; epsActual?: number | null }[]; dividends: { date: string; amount: number }[]; limited?: boolean };
const cache = new Map<string, Promise<CorporateEvents | null>>();

export const hasCorporateEvents = (symbol: string) => !!symbol && !symbol.includes("/") && !isVantageSymbol(symbol) && !isCryptoSymbol(symbol) && /^[A-Za-z0-9.\-:]+$/.test(symbol);

export function corporateEvents(symbol: string): Promise<CorporateEvents | null> {
  const s = (symbol.split(":").pop() || "").toUpperCase();
  if (!hasCorporateEvents(s)) return Promise.resolve(null);
  let p = cache.get(s);
  if (!p) {
    p = fetch(`/api/corporate-events?symbol=${encodeURIComponent(s)}`).then(r => (r.ok ? r.json() : null)).catch(() => null);
    cache.set(s, p);
  }
  return p;
}

// The chart's markers: each event at the first bar on or after its day (none past the last bar)
export function eventMarkers(ev: CorporateEvents, bars: { time: number }[]) {
  if (!bars.length) return [];
  const at = (day: string) => {
    const t = Date.parse(`${day}T00:00:00Z`) / 1000;
    if (!isFinite(t) || t < bars[0].time - 86400 * 7 || t > bars[bars.length - 1].time) return null;
    let lo = 0, hi = bars.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (bars[m].time < t) lo = m + 1; else hi = m; }
    return bars[lo].time;
  };
  const out: any[] = [];
  for (const e of ev.earnings) {
    const time = at(e.date);
    if (time == null) continue;
    const beat = e.epsActual != null && e.epsEstimate != null ? e.epsActual >= e.epsEstimate : null;
    out.push({ time, position: "belowBar", shape: "circle", color: beat === null ? "#FF9800" : beat ? "#089981" : "#F23645", text: "E",
      id: `earn-${e.date}`, tooltip: `Earnings ${e.date}${e.epsActual != null ? ` · EPS ${e.epsActual}` : ""}${e.epsEstimate != null ? ` (est. ${e.epsEstimate})` : ""}` });
  }
  for (const d of ev.dividends) {
    const time = at(d.date);
    if (time == null) continue;
    out.push({ time, position: "belowBar", shape: "circle", color: "#2962FF", text: "D", id: `div-${d.date}`, tooltip: `Dividend ${d.amount} (ex-date ${d.date})` });
  }
  return out;
}
