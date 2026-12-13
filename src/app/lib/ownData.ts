// VelorisCharts shows only markets from our own data (MT5 / Vantage forex and metals, NSE indices,
// Dukascopy gold, Binance crypto): symbols that only TwelveData has (stocks, funds…) are left out
import { isVantageSymbol } from "./vantageFeed";
import { isCryptoSymbol } from "./cryptoSymbols";
import { NSE_INDICES } from "./nseSymbols";

export const OWN_DATA_ONLY = true;
const norm = (s: string) => s.toUpperCase().replace(/\//g, "");
export const isOwnSymbol = (s: string) =>
  isVantageSymbol(s) || isCryptoSymbol(s) || NSE_INDICES.some(i => norm(i.symbol) === norm(s)) || norm(s) === "XAUUSD.DUKAS";
