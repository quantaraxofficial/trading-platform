"""Default symbol lists and each Dukascopy instrument's price scale.

Binance: the 20 most-traded USDT pairs (24-hour volume, November 2026) that are crypto. Stablecoins
(RLUSD, U, RWUSD…) and Binance's tokenized stocks (SOXLB, CRCLB, MSTRB…) are left out. Override
with --symbols.

Dukascopy: its tick files store prices as whole numbers; the real price is that number divided by
the instrument's scale (100000 for most currency pairs = 5 decimals; 1000 for yen pairs, metals, oil
and indices). Each was checked against the instrument's real price level; an instrument not listed
here needs --scale.
"""

BINANCE_DEFAULT = [
    "BTCUSDT", "ETHUSDT", "SOLUSDT", "XRPUSDT", "BNBUSDT", "DOGEUSDT", "ZECUSDT", "NEARUSDT", "HYPEUSDT", "UNIUSDT",
    "SUIUSDT", "ENAUSDT", "TRXUSDT", "PEPEUSDT", "ADAUSDT", "LINKUSDT", "AVAXUSDT", "LTCUSDT", "BCHUSDT", "WLDUSDT",
]

# Dukascopy code -> (scale, what it is)
DUKASCOPY = {
    # currency pairs
    "EURUSD": (100000, "Euro / US Dollar"),
    "GBPUSD": (100000, "British Pound / US Dollar"),
    "USDJPY": (1000, "US Dollar / Japanese Yen"),
    "USDCHF": (100000, "US Dollar / Swiss Franc"),
    "USDCAD": (100000, "US Dollar / Canadian Dollar"),
    "AUDUSD": (100000, "Australian Dollar / US Dollar"),
    "NZDUSD": (100000, "New Zealand Dollar / US Dollar"),
    "EURGBP": (100000, "Euro / British Pound"),
    "EURJPY": (1000, "Euro / Japanese Yen"),
    "GBPJPY": (1000, "British Pound / Japanese Yen"),
    # metals and energy
    "XAUUSD": (1000, "Gold / US Dollar"),
    "XAGUSD": (1000, "Silver / US Dollar"),
    "LIGHTCMDUSD": (1000, "WTI Light Sweet Crude Oil"),
    "BRENTCMDUSD": (1000, "Brent Crude Oil"),
    # index CFDs
    "USA500IDXUSD": (1000, "US 500 (S&P 500)"),
    "USATECHIDXUSD": (1000, "US Tech 100 (Nasdaq 100)"),
    "USA30IDXUSD": (1000, "US 30 (Dow Jones)"),
    "DEUIDXEUR": (1000, "Germany 40 (DAX)"),
    "GBRIDXGBP": (1000, "UK 100 (FTSE 100)"),
    "JPNIDXJPY": (1000, "Japan 225 (Nikkei)"),
    "HKGIDXHKD": (1000, "Hong Kong 50 (Hang Seng)"),
}

# What each default instrument's price should roughly be (for the --check sanity test of a scale):
# (low, high) for 2025-26
DUKASCOPY_RANGE = {
    "EURUSD": (0.8, 1.5), "GBPUSD": (1.0, 1.7), "USDJPY": (100, 200), "USDCHF": (0.6, 1.2), "USDCAD": (1.1, 1.7),
    "AUDUSD": (0.5, 0.9), "NZDUSD": (0.4, 0.8), "EURGBP": (0.7, 1.0), "EURJPY": (120, 220), "GBPJPY": (140, 260),
    "XAUUSD": (1500, 6000), "XAGUSD": (15, 120), "LIGHTCMDUSD": (30, 150), "BRENTCMDUSD": (30, 150),
    "USA500IDXUSD": (3000, 9000), "USATECHIDXUSD": (10000, 35000), "USA30IDXUSD": (25000, 60000),
    "DEUIDXEUR": (12000, 35000), "GBRIDXGBP": (6000, 13000), "JPNIDXJPY": (25000, 70000), "HKGIDXHKD": (14000, 40000),
}
