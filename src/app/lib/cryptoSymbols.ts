// The Binance spot pairs whose 1-second bars we store (backend pipeline/marketdata, BINANCE_DEFAULT) and
// chart from our own server (lib/cryptoFeed). No imports, so anything can use it.
export const CRYPTO_PAIRS: { symbol: string; name: string }[] = [
  { symbol: "BTCUSDT", name: "Bitcoin / TetherUS" },
  { symbol: "ETHUSDT", name: "Ethereum / TetherUS" },
  { symbol: "SOLUSDT", name: "Solana / TetherUS" },
  { symbol: "XRPUSDT", name: "XRP / TetherUS" },
  { symbol: "BNBUSDT", name: "BNB / TetherUS" },
  { symbol: "DOGEUSDT", name: "Dogecoin / TetherUS" },
  { symbol: "ADAUSDT", name: "Cardano / TetherUS" },
  { symbol: "TRXUSDT", name: "TRON / TetherUS" },
  { symbol: "LINKUSDT", name: "Chainlink / TetherUS" },
  { symbol: "AVAXUSDT", name: "Avalanche / TetherUS" },
  { symbol: "SUIUSDT", name: "Sui / TetherUS" },
  { symbol: "LTCUSDT", name: "Litecoin / TetherUS" },
  { symbol: "BCHUSDT", name: "Bitcoin Cash / TetherUS" },
  { symbol: "NEARUSDT", name: "NEAR Protocol / TetherUS" },
  { symbol: "PEPEUSDT", name: "Pepe / TetherUS" },
  { symbol: "UNIUSDT", name: "Uniswap / TetherUS" },
  { symbol: "ENAUSDT", name: "Ethena / TetherUS" },
  { symbol: "WLDUSDT", name: "Worldcoin / TetherUS" },
  { symbol: "HYPEUSDT", name: "Hyperliquid / TetherUS" },
  { symbol: "ZECUSDT", name: "Zcash / TetherUS" },
];
export const CRYPTO_SYMBOLS = new Set(CRYPTO_PAIRS.map(p => p.symbol));

// "BTCUSDT", "btcusdt", "BINANCE:BTCUSDT", "BTC/USDT" → "BTCUSDT"
export const cryptoNorm = (symbol: string) => (symbol.split(":").pop() || "").toUpperCase().replace(/\//g, "");
export const isCryptoSymbol = (symbol: string) => !!symbol && CRYPTO_SYMBOLS.has(cryptoNorm(symbol));
