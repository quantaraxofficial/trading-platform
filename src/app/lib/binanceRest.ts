"use client";

// Binance's public market data over REST. Two hosts serve the same data: data-api.binance.vision
// (market data only) and api.binance.com. Some networks refuse one of them (users in India found
// data-api.binance.vision failing in the browser while api.binance.com answered), so the one that
// answered last is tried first and the other is the fallback.

const HOSTS = ["https://api.binance.com", "https://data-api.binance.vision"];
let first = 0;

/** GET /api/v3/<path> (with its query) from whichever host answers */
export async function binanceGet(path: string, init?: RequestInit): Promise<Response> {
  let last: unknown;
  for (let k = 0; k < HOSTS.length; k++) {
    const i = (first + k) % HOSTS.length;
    try {
      const r = await fetch(`${HOSTS[i]}/api/v3/${path}`, { cache: "no-store", ...init });
      first = i;
      return r;
    } catch (e) { last = e; }
  }
  throw last;
}
