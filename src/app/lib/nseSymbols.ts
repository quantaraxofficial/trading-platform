// NSE indices served by our own backend: live from Angel One's SmartAPI (pipeline/marketdata/angel_one.py),
// bars kept in the same store as the MT5 symbols. Their clock is India's: the day opens at 09:15 IST and
// intraday bars count from there (core/market.py, IST_SYMBOLS).

export const NSE_INDICES = [
  { symbol: "NIFTY50", name: "Nifty 50 Index" },
  { symbol: "BANKNIFTY", name: "Nifty Bank Index" },
];
const NSE = new Set(NSE_INDICES.map(s => s.symbol));
export const isNseSymbol = (symbol: string) => NSE.has(symbol.toUpperCase().replace(/[^A-Z0-9]/g, ""));

// Seconds added to UTC for the bar clock: IST (+5:30) less the 09:15 open, so 09:15 IST is the day's 00:00
export const NSE_SHIFT = 19800 - (9 * 3600 + 15 * 60);
// NSE's cash session: Monday to Friday, 09:15 to 15:30 IST (exchange holidays aren't known here)
export function nseMarketOpen(tMs: number): boolean {
  const s = Math.floor(tMs / 1000) + NSE_SHIFT;
  const day = new Date(s * 1000).getUTCDay();
  if (day === 0 || day === 6) return false;
  return s % 86400 < (15 * 60 + 15) * 60;     // 09:15 → 15:30 is the clock's first 6 h 15 min
}
