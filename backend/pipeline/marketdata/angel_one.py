"""NIFTY 50 (and other NSE indices) from Angel One's SmartAPI, into the same store as the MT5 feed:

  live      the index's ticks over SmartAPI's websocket, posted to the backend's live ingest as the
            collector does (core.market.ingest: 30- and 15-second bars kept; the raw ticks are not
            stored, only TICKS_SYMBOLS' are)
  backfill  its 1-minute candles (SmartAPI's getCandleData, 30 days a request) posted as finished
            bars, newest first, back to --back-to

The account's details come from the environment and are never printed:
  ANGEL_API_KEY       the SmartAPI app's API key (smartapi.angelbroking.com → My apps)
  ANGEL_CLIENT_CODE   the Angel One client ID
  ANGEL_PIN           the account's 4-digit MPIN
  ANGEL_TOTP_SECRET   the TOTP secret shown when enabling TOTP (the QR code's text)
  LIVE_INGEST_TOKEN   the backend's ingest token

  python -m pipeline.marketdata.angel_one live --url https://34-93-138-162.sslip.io
  python -m pipeline.marketdata.angel_one backfill --url … --back-to 2015-01-01

Volume: an index has none of its own (Angel One gives 0), so its bars carry its stocks' traded volume
added up, as TradingView's do: NSE's current list of the index's stocks (archives.nseindia.com), each
stock's day volume from its live quotes (the increase since the last quote goes into the bar being
built), and for the history each stock's 1-minute candles summed minute by minute. It comes to about
2/3 of TradingView's figure (which counts more than these NSE trades), moving with it.

Read-only on the account: market data only, never an order.
"""
import argparse
import csv
import io
import json
import logging
import os
import sys
import threading
import time
from datetime import datetime, timedelta, timezone

import requests

from ..live_collector import Feed

log = logging.getLogger("pipeline.angel")
IST = timezone(timedelta(hours=5, minutes=30))
# Our symbol -> (exchange, SmartAPI token): NSE's index tokens
INDICES = {"NIFTY50": ("NSE", "99926000"), "BANKNIFTY": ("NSE", "99926009"), "FINNIFTY": ("NSE", "99926037")}
EXCHANGE_TYPE = {"NSE": 1}
# NSE's list of each index's stocks
INDEX_LISTS = {"NIFTY50": "ind_nifty50list.csv", "BANKNIFTY": "ind_niftybanklist.csv", "FINNIFTY": "ind_niftyfinancelist.csv"}
NSE_LISTS = "https://archives.nseindia.com/content/indices/"
SCRIP_MASTER = "https://margincalculator.angelbroking.com/OpenAPI_File/files/OpenAPIScripMaster.json"
CACHE = os.path.expanduser(os.environ.get("ANGEL_CACHE", "~/.cache/tp-angel"))
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"


def _cached(name: str, url: str, max_age_s: float = 86400) -> bytes:
    """A public file, fetched at most once a day (kept in CACHE)"""
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, name)
    if not os.path.exists(path) or time.time() - os.path.getmtime(path) > max_age_s:
        r = requests.get(url, headers={"User-Agent": UA}, timeout=120)
        r.raise_for_status()
        with open(path, "wb") as f:
            f.write(r.content)
    with open(path, "rb") as f:
        return f.read()


def constituents(indices) -> dict:
    """index -> [(stock symbol, its SmartAPI token)], from NSE's current lists"""
    master = json.loads(_cached("scripmaster.json", SCRIP_MASTER))
    tok = {m["symbol"][:-3]: m["token"] for m in master if m.get("exch_seg") == "NSE" and str(m.get("symbol", "")).endswith("-EQ")}
    out = {}
    for idx in indices:
        if idx not in INDEX_LISTS:
            continue
        rows = csv.DictReader(io.StringIO(_cached(INDEX_LISTS[idx], NSE_LISTS + INDEX_LISTS[idx]).decode("utf-8", "replace")))
        stocks = [r["Symbol"].strip() for r in rows if r.get("Symbol")]
        missing = [x for x in stocks if x not in tok]
        if missing:
            log.warning("%s: no SmartAPI token for %s (left out of its volume)", idx, ", ".join(missing))
        out[idx] = [(x, tok[x]) for x in stocks if x in tok]
    return out


def candles(api, req: dict) -> list:
    """getCandleData, waiting and asking again while SmartAPI's rate limit refuses or the network fails"""
    for attempt in range(12):
        try:
            return (api.getCandleData(req) or {}).get("data") or []
        except Exception as e:
            transient = "rate" in str(e).lower() or isinstance(e, requests.exceptions.RequestException)
            if not transient or attempt == 11:
                raise
            time.sleep(min(60, 2 * (attempt + 1)))
    return []


STALE_MS = 120_000


def in_session(t_ms: int) -> bool:
    """NSE's cash session hours, 09:15 to 15:30 IST (as TradingView's NSE charts: no pre-open bars,
    nothing after the close). Any day: NSE's special Saturday sessions are real trading"""
    t = datetime.fromtimestamp(t_ms / 1000, IST)
    m = t.hour * 60 + t.minute
    return 9 * 60 + 15 <= m < 15 * 60 + 30


def live_tick(t_ms: int | None, now_ms: int) -> bool:
    """A tick that really traded now: dated by the exchange, in session hours and fresh. A closed day
    (weekend, holiday) only repeats the last price with its old time: a dead candle, dropped as it comes"""
    return bool(t_ms) and in_session(t_ms) and abs(now_ms - t_ms) <= STALE_MS


def _env(k):
    v = os.environ.get(k, "").strip()
    if not v:
        sys.exit(f"{k} is not set")
    return v


def login():
    import pyotp
    from SmartApi import SmartConnect
    api = SmartConnect(api_key=_env("ANGEL_API_KEY"))
    s = api.generateSession(_env("ANGEL_CLIENT_CODE"), _env("ANGEL_PIN"), pyotp.TOTP(_env("ANGEL_TOTP_SECRET")).now())
    if not s or not s.get("status"):
        sys.exit(f"Angel One login failed: {(s or {}).get('message', 'no answer')}")
    return api, s["data"]["jwtToken"], api.getfeedToken()


def live(args):
    from SmartApi.smartWebSocketV2 import SmartWebSocketV2
    token = _env("LIVE_INGEST_TOKEN")
    feeds = {}
    by_token = {}
    for sym in args.symbols.split(","):
        sym = sym.strip().upper()
        if sym not in INDICES:
            sys.exit(f"unknown symbol {sym} (known: {', '.join(INDICES)})")
        feeds[sym] = Feed(args.url, token, sym)
        by_token[INDICES[sym][1]] = sym
    lock = threading.Lock()
    # each stock -> the indices it's in (its traded volume goes into their bars)
    stock_of = {}
    for idx, stocks in constituents(feeds).items():
        for _, tok in stocks:
            stock_of.setdefault(tok, []).append(idx)
    log.info("volume from %d stocks", len(stock_of))

    while True:
        api, jwt, feed_token = login()
        log.info("logged in; streaming %s", ", ".join(feeds))
        ws = SmartWebSocketV2(jwt, _env("ANGEL_API_KEY"), _env("ANGEL_CLIENT_CODE"), feed_token, max_retry_attempt=5)
        done = threading.Event()

        day_vol = {}                                            # stock token -> its day volume so far

        def on_data(_, msg):
            try:
                tk = str(msg.get("token"))
                if tk in stock_of:
                    v = int(msg.get("volume_trade_for_the_day") or 0)
                    t_ms = int(msg.get("exchange_timestamp") or 0)
                    prev = day_vol.get(tk)
                    day_vol[tk] = v
                    # (the first quote only sets where the day stands; a new day starts lower)
                    if prev is not None and v > prev and live_tick(t_ms, int(time.time() * 1000)):
                        with lock:
                            for idx in stock_of[tk]:
                                feeds[idx].add_volume(v - prev)
                    return
                sym = by_token.get(tk)
                px = msg.get("last_traded_price")
                if not sym or not px:
                    return
                price = px / 100.0                                   # (paise)
                t_ms = int(msg.get("exchange_timestamp") or 0)
                if not live_tick(t_ms, int(time.time() * 1000)):
                    return                                           # (pre-open auction, or a stale repeat: a dead candle)
                with lock:
                    feeds[sym].add_tick(t_ms, price, price, count=0)     # (volume: its stocks', above)
            except Exception as e:
                log.warning("bad tick: %s", e)

        def on_open(_):
            groups = {}
            for tok, sym in by_token.items():
                groups.setdefault(EXCHANGE_TYPE[INDICES[sym][0]], []).append(tok)
            ws.subscribe("tp-indices", 1, [{"exchangeType": k, "tokens": v} for k, v in groups.items()])   # mode 1: last price
            if stock_of:
                ws.subscribe("tp-stocks", 2, [{"exchangeType": EXCHANGE_TYPE["NSE"], "tokens": list(stock_of)}])  # mode 2: quote (day volume)

        def on_close(*_):
            done.set()

        ws.on_data, ws.on_open, ws.on_close, ws.on_error = on_data, on_open, on_close, lambda *_: done.set()
        threading.Thread(target=ws.connect, daemon=True).start()
        # (post twice a second; a login lasts the day, so re-login when the socket ends)
        while not done.is_set():
            time.sleep(0.5)
            with lock:
                for f in feeds.values():
                    f.post()
        log.warning("socket closed; logging in again in 15 s")
        try:
            ws.close_connection()
        except Exception:
            pass
        time.sleep(15)


def backfill(args):
    """Each index's 1-minute candles with its stocks' volume added up, newest first, back to --back-to"""
    token = _env("LIVE_INGEST_TOKEN")
    api, _, _ = login()
    back_to = datetime.strptime(args.back_to, "%Y-%m-%d").replace(tzinfo=IST)
    syms = [x.strip().upper() for x in args.symbols.split(",") if x.strip()]
    members = constituents(syms)
    fmt = "%Y-%m-%d %H:%M"
    for sym in syms:
        exch, tok = INDICES[sym]
        feed = Feed(args.url, token, sym)
        end = datetime.now(IST)
        empty = 0
        while end > back_to:
            start = max(back_to, end - timedelta(days=29))
            span = {"interval": "ONE_MINUTE", "fromdate": start.strftime(fmt), "todate": end.strftime(fmt)}
            rows = candles(api, {"exchange": exch, "symboltoken": tok, **span})
            if not rows:
                empty += 1
                if empty >= 6:                                       # (half a year with nothing: history ends)
                    log.info("%s: no candles before %s", sym, end.date())
                    break
            else:
                empty = 0
                vol = {}
                for name, stok in members.get(sym, []):
                    for row in candles(api, {"exchange": "NSE", "symboltoken": stok, **span}):
                        k = int(datetime.fromisoformat(row[0]).timestamp() * 1000)
                        vol[k] = vol.get(k, 0) + int(row[5] or 0)
                    time.sleep(args.pause)
                bars = []
                for ts, o, h, l, c, *_ in rows:
                    t = int(datetime.fromisoformat(ts).timestamp() * 1000)
                    if in_session(t):
                        bars.append([t, float(o), float(h), float(l), float(c), vol.get(t, 0)])
                for i in range(0, len(bars), 5000):
                    body = {"symbol": sym, "ticks": [], "bar": None, "closed": bars[i:i + 5000], "bar15": None, "closed15": []}
                    feed.s.post(feed.url, json=body, timeout=30).raise_for_status()
                log.info("%s %s .. %s: %d candles, volume from %d stocks", sym, start.date(), end.date(), len(bars), len(members.get(sym, [])))
            end = start - timedelta(minutes=1)
            time.sleep(args.pause)


# ---- Option chains: the nearest expiry's strikes around the index, from Angel One's market data
# (getMarketData FULL: last price, volume, open interest, best bid / ask), posted to the site every
# minute in market hours (core/market.py option_chain). OI change is against the day's first reading.
OC_NAMES = {"NIFTY50": "NIFTY", "BANKNIFTY": "BANKNIFTY", "FINNIFTY": "FINNIFTY"}


def _options(master, name):
    """expiry date -> {strike: {"CE": token, "PE": token}} for an index's options (NFO)"""
    out = {}
    for m in master:
        if m.get("exch_seg") != "NFO" or m.get("instrumenttype") != "OPTIDX" or m.get("name") != name:
            continue
        sym = str(m.get("symbol", ""))
        kind = sym[-2:]
        if kind not in ("CE", "PE"):
            continue
        try:
            exp = datetime.strptime(m["expiry"], "%d%b%Y").date()
            strike = float(m["strike"]) / 100.0
        except (KeyError, ValueError):
            continue
        out.setdefault(exp, {}).setdefault(strike, {})[kind] = str(m["token"])
    return out


def _full(api, tokens):
    """getMarketData FULL for NFO tokens, 50 at a time -> token -> quote"""
    res = {}
    for i in range(0, len(tokens), 50):
        for attempt in range(5):
            try:
                r = api.getMarketData("FULL", {"NFO": tokens[i:i + 50]}) or {}
                for q in ((r.get("data") or {}).get("fetched") or []):
                    res[str(q.get("symbolToken"))] = q
                break
            except Exception as e:  # rate limit / network: wait and ask again
                log.warning("option chain quotes: %s", e)
                time.sleep(2 + 2 * attempt)
        time.sleep(0.4)
    return res


def option_chain(args):
    token = _env("LIVE_INGEST_TOKEN")
    base = args.url.rstrip("/").split("/api/users")[0]
    url = base + "/api/users/option-chain/"
    api, _, _ = login()
    syms = [x.strip().upper() for x in args.symbols.split(",") if x.strip()]
    day_oi = {}                      # (day, token) -> the day's first open interest
    master_day = None
    chains = {}
    while True:
        now = datetime.now(IST)
        if master_day != now.date():
            master = json.loads(_cached("scripmaster.json", SCRIP_MASTER))
            chains = {sym: _options(master, OC_NAMES[sym]) for sym in syms if sym in OC_NAMES}
            master_day = now.date()
            del master
        for sym, by_exp in chains.items():
            try:
                # (an expiry day's options are done after the 15:30 close: the next expiry then)
                done = now.hour * 60 + now.minute >= 15 * 60 + 30
                exps = sorted(e for e in by_exp if e > now.date() or (e == now.date() and not done))
                if not exps:
                    continue
                exp = exps[0]
                spot_q = (api.getMarketData("LTP", {INDICES[sym][0]: [INDICES[sym][1]]}) or {}).get("data", {}).get("fetched") or []
                spot = float(spot_q[0]["ltp"]) if spot_q else 0.0
                strikes = sorted(by_exp[exp])
                if spot > 0:
                    near = min(range(len(strikes)), key=lambda k: abs(strikes[k] - spot))
                    strikes = strikes[max(0, near - args.strikes):near + args.strikes + 1]
                toks = [t for k in strikes for t in by_exp[exp][k].values()]
                q = _full(api, toks)

                def side(tok):
                    x = q.get(tok)
                    if not x:
                        return None
                    oi = int(x.get("opnInterest") or 0)
                    first = day_oi.setdefault((now.date(), tok), oi)
                    dep = x.get("depth") or {}
                    bid = ((dep.get("buy") or [{}])[0] or {}).get("price")
                    ask = ((dep.get("sell") or [{}])[0] or {}).get("price")
                    return {"ltp": x.get("ltp"), "chg": x.get("netChange"), "vol": x.get("tradeVolume"), "oi": oi, "oiChg": oi - first, "bid": bid, "ask": ask}
                rows = [{"strike": k, "ce": side(by_exp[exp][k].get("CE", "")), "pe": side(by_exp[exp][k].get("PE", ""))} for k in strikes]
                body = {"symbol": OC_NAMES[sym], "index": sym, "expiry": exp.isoformat(), "expiries": [e.isoformat() for e in exps[:6]],
                        "spot": spot, "t": int(time.time() * 1000), "rows": rows}
                r = requests.post(url, json=body, headers={"X-Ingest-Token": token}, timeout=30)
                log.info("%s %s: %d strikes, spot %.2f -> %s", sym, exp, len(rows), spot, r.status_code)
            except Exception as e:
                log.warning("%s option chain: %s", sym, e)
        hm = now.hour * 60 + now.minute
        time.sleep(60 if 9 * 60 + 10 <= hm <= 15 * 60 + 35 and now.weekday() < 5 else 900)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["live", "backfill", "option-chain"])
    ap.add_argument("--strikes", type=int, default=20, help="option chain: strikes each side of the money")
    ap.add_argument("--url", required=True)
    ap.add_argument("--symbols", default="NIFTY50")
    ap.add_argument("--back-to", default="2015-01-01")
    ap.add_argument("--pause", type=float, default=0.6)
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", stream=sys.stdout)
    {"live": live, "backfill": backfill, "option-chain": option_chain}[args.mode](args)


if __name__ == "__main__":
    main()
