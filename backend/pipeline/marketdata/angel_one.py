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

Read-only on the account: market data only, never an order.
"""
import argparse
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

    while True:
        api, jwt, feed_token = login()
        log.info("logged in; streaming %s", ", ".join(feeds))
        ws = SmartWebSocketV2(jwt, _env("ANGEL_API_KEY"), _env("ANGEL_CLIENT_CODE"), feed_token, max_retry_attempt=5)
        done = threading.Event()

        def on_data(_, msg):
            try:
                sym = by_token.get(str(msg.get("token")))
                px = msg.get("last_traded_price")
                if not sym or not px:
                    return
                price = px / 100.0                                   # (paise)
                t_ms = int(msg.get("exchange_timestamp") or 0)
                if not live_tick(t_ms, int(time.time() * 1000)):
                    return                                           # (pre-open auction, or a stale repeat: a dead candle)
                with lock:
                    feeds[sym].add_tick(t_ms, price, price)
            except Exception as e:
                log.warning("bad tick: %s", e)

        def on_open(_):
            groups = {}
            for tok, sym in by_token.items():
                groups.setdefault(EXCHANGE_TYPE[INDICES[sym][0]], []).append(tok)
            ws.subscribe("tp-indices", 1, [{"exchangeType": k, "tokens": v} for k, v in groups.items()])   # mode 1: last price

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
    token = _env("LIVE_INGEST_TOKEN")
    api, _, _ = login()
    back_to = datetime.strptime(args.back_to, "%Y-%m-%d").replace(tzinfo=IST)
    for sym in args.symbols.split(","):
        sym = sym.strip().upper()
        exch, tok = INDICES[sym]
        feed = Feed(args.url, token, sym)
        end = datetime.now(IST)
        empty = 0
        while end > back_to:
            start = max(back_to, end - timedelta(days=29))
            req = {"exchange": exch, "symboltoken": tok, "interval": "ONE_MINUTE",
                   "fromdate": start.strftime("%Y-%m-%d %H:%M"), "todate": end.strftime("%Y-%m-%d %H:%M")}
            for attempt in range(8):
                try:
                    r = api.getCandleData(req)
                    break
                except Exception as e:                               # (over the rate limit: wait and ask again)
                    if "rate" not in str(e).lower() or attempt == 7:
                        raise
                    log.info("%s: rate limit, waiting %d s", sym, 30 * (attempt + 1))
                    time.sleep(30 * (attempt + 1))
            rows = (r or {}).get("data") or []
            if not rows:
                empty += 1
                if empty >= 6:                                       # (half a year with nothing: history ends)
                    log.info("%s: no candles before %s", sym, end.date())
                    break
            else:
                empty = 0
                bars = []
                for ts, o, h, l, c, *_ in rows:
                    t = int(datetime.fromisoformat(ts).timestamp() * 1000)
                    bars.append([t, float(o), float(h), float(l), float(c), 1])
                for i in range(0, len(bars), 5000):
                    body = {"symbol": sym, "ticks": [], "bar": None, "closed": bars[i:i + 5000], "bar15": None, "closed15": []}
                    feed.s.post(feed.url, json=body, timeout=30).raise_for_status()
                log.info("%s %s .. %s: %d candles", sym, start.date(), end.date(), len(bars))
            end = start - timedelta(minutes=1)
            time.sleep(args.pause)                                   # (SmartAPI's rate limit)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["live", "backfill"])
    ap.add_argument("--url", required=True)
    ap.add_argument("--symbols", default="NIFTY50")
    ap.add_argument("--back-to", default="2015-01-01")
    ap.add_argument("--pause", type=float, default=0.6)
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", stream=sys.stdout)
    (live if args.mode == "live" else backfill)(args)


if __name__ == "__main__":
    main()
