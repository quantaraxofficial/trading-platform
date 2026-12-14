"""Live prices when the MT5 collector is down (e.g. its demo account expired): Vantage first (the
collector, tp-mt5-collector), then Deriv's public feed, then TradingView's (OANDA's prices) as the last
resort. Runs beside the collector on the MT5 VM and only posts while the collector isn't running
steadily, into the same live ingest (pipeline.live_collector.Feed: 30- and 15-second bars; raw ticks
stored only for TICKS_SYMBOLS, as for the collector).

Deriv: wss://api.derivws.com/trading/v1/options/ws/public, `ticks` subscriptions (no account).
TradingView: its public quote socket (~m~ framed, the unauthorised token) — against TradingView's
terms for this use; kept as the last resort by the site owner's decision.

  LIVE_INGEST_TOKEN=… python -m pipeline.marketdata.fallback_feed --url https://34-93-138-162.sslip.io
"""
import argparse
import json
import logging
import os
import re
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone

import websocket

from ..live_collector import STATUS_FILE, Feed

log = logging.getLogger("pipeline.fallback")
SYMBOLS = ["XAUUSD", "XAGUSD", "EURUSD", "GBPUSD", "USDJPY", "USDCHF", "USDCAD", "AUDUSD", "NZDUSD",
           "EURJPY", "GBPJPY", "EURGBP", "AUDJPY", "EURAUD", "USDMXN", "USDINR"]
DERIV_WS = "wss://api.derivws.com/trading/v1/options/ws/public"
TV_WS = "wss://data.tradingview.com/socket.io/websocket"
COLLECTOR = "tp-mt5-collector"
STEADY_S = 90          # the collector counts as healthy once it has been running this long
CHECK_S = 15


def collector_healthy() -> bool:
    try:
        out = subprocess.run(["systemctl", "show", COLLECTOR, "-p", "ActiveState", "-p", "SubState", "-p", "ActiveEnterTimestampMonotonic"],
                             capture_output=True, text=True, timeout=10).stdout
        kv = dict(line.split("=", 1) for line in out.strip().splitlines() if "=" in line)
        if kv.get("ActiveState") != "active" or kv.get("SubState") != "running":
            return False
        entered = int(kv.get("ActiveEnterTimestampMonotonic", "0")) / 1e6
        if time.monotonic() - entered < STEADY_S:
            return False
    except Exception:
        return False
    return collector_connected()


STATUS_STALE_S = 180   # the collector writes its status every minute; older than this: it's stuck


def collector_connected(now: float | None = None, path: str = STATUS_FILE) -> bool:
    """The process runs: is its terminal also connected to the broker (its status file, written each
    minute)? Down when it says not connected, or it hasn't been written for STATUS_STALE_S. No file
    at all (a collector from before the file): judged by the process alone, as before."""
    import json
    try:
        with open(path) as f:
            st = json.load(f)
    except FileNotFoundError:
        return True
    except (OSError, ValueError):
        return False
    now = time.time() if now is None else now
    return bool(st.get("connected")) and now - float(st.get("t", 0)) <= STATUS_STALE_S


class Source:
    """One upstream: streams ticks into the feeds until stopped or it fails"""
    name = ""

    def __init__(self, feeds, lock):
        self.feeds, self.lock = feeds, lock
        self.stop = threading.Event()
        self.last_tick = 0.0
        self.last_by_sym: dict[str, float] = {}   # each symbol's last tick (time.time())
        self.rejected: set[str] = set()            # symbols this source doesn't carry
        self.started = time.time()
        self.ws = None

    def tick(self, sym, price, t_ms=None):
        if sym in self.feeds and price and price > 0:
            with self.lock:
                self.feeds[sym].add_tick(int(t_ms or time.time() * 1000), float(price), float(price))
            self.last_tick = self.last_by_sym[sym] = time.time()

    def missing(self, quiet_s: float = 300) -> set[str]:
        """The symbols to get elsewhere: refused by this source, or silent for quiet_s while others tick
        (a market that's simply closed is silent for all of them, so nothing is moved then)"""
        now = time.time()
        if now - self.last_tick > 60 or now - self.started < quiet_s:
            return set(self.rejected)
        return set(self.rejected) | {s for s in self.feeds if now - self.last_by_sym.get(s, self.started) > quiet_s}

    def close(self):
        self.stop.set()
        try:
            if self.ws:
                self.ws.close()
        except Exception:
            pass


class Deriv(Source):
    name = "deriv"

    def run(self):
        self.ws = websocket.create_connection(DERIV_WS, timeout=30)
        for s in self.feeds:
            self.ws.send(json.dumps({"ticks": f"frx{s}", "subscribe": 1}))
        self.ws.settimeout(60)
        while not self.stop.is_set():
            raw = self.ws.recv()
            try:
                m = json.loads(raw)
            except ValueError:
                continue          # (a keep-alive or an empty frame)
            if m.get("error"):
                req = str(m.get("echo_req", {}).get("ticks") or "")
                log.info("deriv: %s %s", req, m["error"].get("message"))
                if req.startswith("frx") and "invalid symbol" in str(m["error"].get("message", "")).lower():
                    self.rejected.add(req[3:])
                continue
            t = m.get("tick")
            if t and t.get("symbol", "").startswith("frx"):
                self.tick(t["symbol"][3:], t.get("quote"), int(t.get("epoch", time.time())) * 1000)


class TradingView(Source):
    name = "tradingview"
    # (OANDA's prices; USDINR isn't at OANDA: FX_IDC's is the nearest to the broker's)
    TV = {**{s: f"OANDA:{s}" for s in SYMBOLS}, "USDINR": "FX_IDC:USDINR"}

    @staticmethod
    def frame(obj):
        p = json.dumps(obj, separators=(",", ":"))
        return f"~m~{len(p)}~m~{p}"

    def run(self):
        self.ws = websocket.create_connection(TV_WS, timeout=30, header=["Origin: https://www.tradingview.com"])
        qs = "qs_tpfallback"
        self.ws.send(self.frame({"m": "set_auth_token", "p": ["unauthorized_user_token"]}))
        self.ws.send(self.frame({"m": "quote_create_session", "p": [qs]}))
        self.ws.send(self.frame({"m": "quote_set_fields", "p": [qs, "lp", "bid", "ask"]}))
        self.ws.send(self.frame({"m": "quote_add_symbols", "p": [qs] + [self.TV[s] for s in self.feeds]}))
        back = {v: k for k, v in self.TV.items()}
        self.ws.settimeout(60)
        while not self.stop.is_set():
            raw = self.ws.recv()
            for part in re.split(r"~m~\d+~m~", raw):
                if not part:
                    continue
                if part.startswith("~h~"):
                    self.ws.send(f"~m~{len(part)}~m~{part}")      # (the heartbeat, echoed)
                    continue
                try:
                    m = json.loads(part)
                except ValueError:
                    continue
                if m.get("m") == "qsd":
                    d = (m.get("p") or [None, {}])[1] or {}
                    sym = back.get(d.get("n"))
                    v = d.get("v") or {}
                    px = v.get("bid") or v.get("lp")
                    if sym and px:
                        self.tick(sym, px)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True)
    ap.add_argument("--symbols", default=",".join(SYMBOLS))
    args = ap.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s", stream=sys.stdout)
    token = os.environ.get("LIVE_INGEST_TOKEN", "")
    if not token:
        sys.exit("LIVE_INGEST_TOKEN is not set")
    lock = threading.Lock()
    feeds = {s: Feed(args.url, token, s) for s in args.symbols.split(",") if s}
    current: Source | None = None
    thread = None
    order = [Deriv, TradingView]
    helper: Source | None = None
    helper_syms: set[str] = set()
    hthread = None
    idx = 0
    last_check = 0.0
    while True:
        now = time.time()
        if now - last_check >= CHECK_S:
            last_check = now
            healthy = collector_healthy()
            if healthy and current:
                log.info("collector healthy again: %s stops", current.name)
                current.close(); current = None; idx = 0
                if helper:
                    helper.close(); helper = None
                helper_syms = set()
            elif not healthy and (current is None or (thread and not thread.is_alive())):
                if current and thread and not thread.is_alive():
                    idx = min(idx + 1, len(order) - 1)          # that source failed: the next one
                src = order[idx](feeds, lock)
                log.info("collector down: live prices from %s", src.name)

                def runner(s=src):
                    try:
                        s.run()
                    except Exception as e:
                        log.warning("%s failed: %s", s.name, e)
                current, thread = src, threading.Thread(target=runner, daemon=True)
                thread.start()
            # Beside Deriv: TradingView for the symbols Deriv doesn't carry (USDINR) or has gone quiet on
            want = current.missing() if isinstance(current, Deriv) and thread and thread.is_alive() else set()
            if want != helper_syms:
                if helper:
                    helper.close(); helper = None
                helper_syms = want
                if want:
                    helper = TradingView({s: feeds[s] for s in want}, lock)
                    log.info("tradingview beside deriv for: %s", ", ".join(sorted(want)))

                    def hrunner(s=helper):
                        try:
                            s.run()
                        except Exception as e:
                            log.warning("tradingview (beside deriv) failed: %s", e)
                    hthread = threading.Thread(target=hrunner, daemon=True)
                    hthread.start()
            elif helper and not hthread.is_alive():
                helper_syms = set()      # (it failed: started again on the next check)
        if current:
            with lock:
                for f in feeds.values():
                    f.post()
        time.sleep(0.5)


if __name__ == "__main__":
    main()
