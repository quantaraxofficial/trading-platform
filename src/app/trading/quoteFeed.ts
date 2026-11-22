// Live prices for paper trading. The data plan has no streaming quotes and
// allows 8 requests a minute (shared with the chart and the watchlist), so
// this polls once a minute, only while the page is visible, and only the
// symbols that matter: the chart's and any symbol with an open position or
// working order (or an active alert), one request every few seconds. Each
// price goes to the engine (fills, P&L), to the chart (live last candle) and
// to the watchlist.
//
// Vantage symbols (XAUUSD) don't poll: they stream tick by tick over our own
// WebSocket (lib/vantageFeed). Both feed the same "tv:live-price" event the
// chart already listens for, so the live last-candle logic is shared.

import { engine, tradingUi } from "./store";
import { rememberFromQuote } from "../utils/symbolInfo";
import { isVantageSymbol, watchVantageSymbols } from "../lib/vantageFeed";
import { isCryptoSymbol, watchCryptoSymbols } from "../lib/cryptoFeed";

const POLL_MS = 60000;
const SPACING_MS = 7000;
const FIRST_POLL_MS = 20000;   // let the chart make its own first requests
const BACKOFF_MS = 3 * 60000;  // after hitting the rate limit

function isForexOpen(): boolean {
  const now = new Date();
  const day = now.getUTCDay();
  const hour = now.getUTCHours();
  if (day === 6) return false;
  if (day === 0 && hour < 22) return false;
  if (day === 5 && hour >= 22) return false;
  return true;
}

// Symbols with an active alert (AlertsContext), so their alerts fire without being on the chart
let alertSymbols: string[] = [];
export function setAlertWatchSymbols(symbols: string[]) { alertSymbols = symbols; }
// …and those of a collab's shared alerts
let collabAlertSymbols: string[] = [];
export function setCollabAlertWatchSymbols(symbols: string[]) { collabAlertSymbols = symbols; }

function symbolsToWatch(): string[] {
  const set = new Set<string>();
  const chart = tradingUi.get().chartSymbol;
  if (chart) set.add(chart);
  const s = engine.getState();
  for (const b of Object.values(s.books)) {
    b.positions.forEach(p => set.add(p.symbol));
    b.orders.forEach(o => { if (o.status === "working") set.add(o.symbol); });
  }
  alertSymbols.forEach(sym => set.add(sym));
  collabAlertSymbols.forEach(sym => set.add(sym));
  return Array.from(set);
}

export function startQuoteFeed(): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let backoffUntil = 0;

  const sleep = (ms: number) => new Promise<void>(res => { timer = setTimeout(res, ms); });

  const fetchOne = async (symbol: string) => {
    try {
      const res = await fetch(`/api/quote?symbol=${encodeURIComponent(symbol)}`);
      const data = await res.json();
      if (!res.ok || data.error) {
        if (res.status === 429 || /limit|credits/i.test(String(data.error || ""))) backoffUntil = Date.now() + BACKOFF_MS;
        return;
      }
      const price = parseFloat(data.close);
      if (!isFinite(price) || price <= 0) return;
      const marketOpen = data.exchange === "Forex" ? isForexOpen() : !!data.is_market_open;
      engine.setQuote(symbol, price, Date.now());
      rememberFromQuote(symbol, data, marketOpen);
      // The raw quote rides along so the watchlist can show it without fetching it again
      window.dispatchEvent(new CustomEvent("tv:live-price", { detail: { symbol, price, time: Date.now(), marketOpen, raw: data } }));
    } catch { /* offline: try again next round */ }
  };

  // The streamed symbols follow the watch list (chart symbol, positions, orders, alerts)
  // (our Binance pairs stream from Binance: lib/cryptoFeed)
  const watchStreams = () => { const s = symbolsToWatch(); watchVantageSymbols(s); watchCryptoSymbols(s); };
  const streams = setInterval(watchStreams, 2000);
  watchStreams();

  const loop = async () => {
    await sleep(FIRST_POLL_MS);
    while (!stopped) {
      if (document.visibilityState === "visible" && Date.now() >= backoffUntil) {
        for (const sym of symbolsToWatch().filter(s => !isVantageSymbol(s) && !isCryptoSymbol(s))) {
          if (stopped || Date.now() < backoffUntil) break;
          await fetchOne(sym);
          await sleep(SPACING_MS);
        }
      }
      await sleep(POLL_MS);
    }
  };
  loop();

  return () => { stopped = true; if (timer) clearTimeout(timer); clearInterval(streams); watchVantageSymbols([]); watchCryptoSymbols([]); };
}
