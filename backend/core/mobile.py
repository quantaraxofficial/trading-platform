"""The mobile terminal's trading (/m, the MT5-style app; only the accounts with unlimited access).

Each person has a demo account (MobileAccount: 100,000 USD at 1:100). Everything is priced here, on
the server: a market buy fills at the ask and a sell at the bid, a position closes at the bid (buy)
or ask (sell). Stop losses, take profits and pending orders trigger here too.

Two ways to trade, one engine (a Ctx says which):
  - live: the live MT5 bid / ask the collector sends (core.market.LIVE); stops and pending orders
    trigger as each symbol's ticks come in (check_symbol, called by core.market.ingest), whether
    or not the app is open
  - a replay (MobileReplay): trading in the past on gold, from the stored real ticks (ticks_raw),
    with its own balance. The app plays the ticks and tells the server how far it has got
    (advance): every tick in between is walked, so a stop or a pending order fills at the tick that
    reached it. An order is priced at the tick of the replay's moment.

Profit is in the account currency (USD): the price move × the contract size × the lots, converted
from the symbol's quote currency with the live rates. Margin is the position's value in USD / the
leverage.

  GET  /api/users/m/state/<uid>/[?replay=&at=]       the account (or replay), positions, orders
  POST /api/users/m/order/<uid>/                      {symbol, kind: buy|sell|buy_limit|…, volume, price?, sl?, tp?, replay?, at?}
  POST /api/users/m/position/<uid>/<id>/modify/       {sl, tp, replay?, at?}
  POST /api/users/m/position/<uid>/<id>/close/        {replay?, at?}
  POST /api/users/m/order/<uid>/<id>/cancel/          {replay?}
  GET  /api/users/m/history/<uid>/?from=&to=[&replay=] closed positions, orders, deals
  GET  /api/users/m/replay/<uid>/                     the replay sessions
  POST /api/users/m/replay/<uid>/start/               {symbol, time}
  POST /api/users/m/replay/<uid>/<id>/advance/        {to}: the ticks up to `to` played on the server
  POST /api/users/m/replay/<uid>/<id>/end/
"""
import logging
import threading
import time
from datetime import datetime, timezone as dt_tz
from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction
from django.db.models import F
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import market
from .access import access_of
from .auth import require_session
from .models import MobileAccount, MobileDeal, MobileOrder, MobilePosition, MobileReplay

log = logging.getLogger("core.mobile")

PENDING = ("buy_limit", "sell_limit", "buy_stop", "sell_stop")
QUOTE_MAX_AGE = 120        # s: an older price is no price (the market is closed)
MIN_LOT, MAX_LOT = Decimal("0.01"), Decimal("100")
# Replays: gold, from 10 Nov 2026 (the stored ticks start then)
REPLAY_SYMBOLS = {"XAUUSD"}
REPLAY_FROM = datetime(2026, 11, 10, tzinfo=dt_tz.utc).timestamp()
MAX_ADVANCE_TICKS = 200000


# ---------------------------------------------------------------- prices

def quote(symbol):
    """(bid, ask) now, or None (no fresh price)"""
    live = market.LIVE.get(symbol)
    if not live or live.get("bid") is None or market.live_age(symbol) is None or market.live_age(symbol) > QUOTE_MAX_AGE:
        return None
    bid, ask = float(live["bid"]), float(live.get("ask") or live["bid"])
    return (bid, max(ask, bid))


def contract_size(symbol):
    return 100 if symbol.startswith("XAU") else 5000 if symbol.startswith("XAG") else 100000


def usd_per(currency):
    """USD for one unit of `currency` now (None: no rate)"""
    if currency == "USD":
        return 1.0
    q = quote(f"{currency}USD")
    if q:
        return (q[0] + q[1]) / 2
    q = quote(f"USD{currency}")
    if q:
        return 2 / (q[0] + q[1])
    return None


def digits(symbol):
    if symbol.endswith("JPY") or symbol.startswith("XAU"):
        return 3 if symbol.endswith("JPY") else 2
    return 5


def money(x):
    return Decimal(str(x)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def position_profit(p, bid, ask):
    close = bid if p.side == "buy" else ask
    move = (close - p.open_price) * (1 if p.side == "buy" else -1)
    rate = usd_per(p.symbol[3:6]) if len(p.symbol) >= 6 else 1.0
    return move * contract_size(p.symbol) * float(p.volume) * (rate or 0)


def position_margin(p, leverage, q=None):
    price = q[1] if q else p.open_price
    rate = usd_per(p.symbol[3:6]) or 0
    return price * contract_size(p.symbol) * float(p.volume) * rate / max(1, leverage)


# ---------------------------------------------------------------- stored ticks (replays)

def _ch_rows(sql):
    ch = market._ch()
    market._ensure_ticks(ch)
    return ch.query(sql)


def tick_at(symbol, t):
    """(bid, ask) of the last stored tick at or before t (within 6 hours), or None"""
    rows = _ch_rows(f"SELECT bid, ask FROM {market._db()}.ticks_raw FINAL WHERE symbol = '{symbol}' "
                    f"AND ts <= toDateTime64({t:.3f}, 3, 'UTC') AND ts > toDateTime64({t - 6 * 3600:.3f}, 3, 'UTC') ORDER BY ts DESC LIMIT 1")
    if not rows:
        return None
    bid, ask = float(rows[0]["bid"]), float(rows[0]["ask"])
    return (bid, max(ask, bid))


def ticks_between(symbol, frm, to, limit=MAX_ADVANCE_TICKS):
    rows = _ch_rows(f"SELECT toUnixTimestamp64Milli(ts) AS t, bid, ask FROM {market._db()}.ticks_raw FINAL WHERE symbol = '{symbol}' "
                    f"AND ts > toDateTime64({frm:.3f}, 3, 'UTC') AND ts <= toDateTime64({to:.3f}, 3, 'UTC') ORDER BY ts LIMIT {limit}")
    return [(int(r["t"]) / 1000, float(r["bid"]), max(float(r["ask"]), float(r["bid"]))) for r in rows]


# ---------------------------------------------------------------- live or replay

class Ctx:
    """Where a trade happens: the live account, or a replay at its moment (q: the replay symbol's
    (bid, ask) there)"""
    def __init__(self, acc, replay=None, q=None):
        self.acc, self.replay, self.q = acc, replay, q

    def quote(self, symbol):
        if self.replay is not None:
            return self.q if symbol == self.replay.symbol else None
        return quote(symbol)

    def now(self):
        return datetime.fromtimestamp(self.replay.cursor, dt_tz.utc) if self.replay is not None else timezone.now()

    def positions(self):
        return MobilePosition.objects.filter(account=self.acc, replay=self.replay, close_time__isnull=True)

    def orders(self):
        return MobileOrder.objects.filter(account=self.acc, replay=self.replay, status="placed")

    def balance(self):
        return float(self.replay.balance if self.replay is not None else self.acc.balance)

    def book(self, profit):
        owner = self.replay if self.replay is not None else self.acc
        type(owner).objects.filter(pk=owner.pk).update(balance=F("balance") + profit)
        owner.refresh_from_db(fields=["balance"])

    def closed_msg(self):
        return "No price at this moment of the replay." if self.replay is not None else "Market closed: there's no live price for this symbol."


def account_of(profile):
    acc, _ = MobileAccount.objects.get_or_create(profile=profile)
    return acc


def snapshot(ctx):
    """The account (or replay) now: balance, equity, margin, free margin, margin level, positions, orders"""
    acc = ctx.acc
    out_pos, floating, margin = [], 0.0, 0.0
    for p in ctx.positions().order_by("open_time"):
        q = ctx.quote(p.symbol)
        profit = position_profit(p, *q) if q else 0.0
        floating += profit
        margin += position_margin(p, acc.leverage, q)
        out_pos.append({"id": p.id, "symbol": p.symbol, "side": p.side, "volume": float(p.volume), "open_price": p.open_price,
                        "price": (q[0] if p.side == "buy" else q[1]) if q else None, "sl": p.sl, "tp": p.tp,
                        "open_time": int(p.open_time.timestamp()), "profit": round(profit, 2), "digits": digits(p.symbol)})
    orders = [{"id": o.id, "symbol": o.symbol, "kind": o.kind, "volume": float(o.volume), "price": o.price, "sl": o.sl, "tp": o.tp,
               "time": int(o.created_at.timestamp()), "digits": digits(o.symbol)}
              for o in ctx.orders().order_by("created_at")]
    balance = ctx.balance()
    equity = balance + floating
    out = {"balance": round(balance, 2), "equity": round(equity, 2), "profit": round(floating, 2), "margin": round(margin, 2),
           "free_margin": round(equity - margin, 2), "margin_level": round(equity / margin * 100, 2) if margin > 0 else None,
           "currency": acc.currency, "leverage": acc.leverage, "positions": out_pos, "orders": orders}
    if ctx.replay is not None:
        out["replay"] = replay_info(ctx.replay, ctx.q)
    return out


def replay_info(r, q=None):
    return {"id": r.id, "symbol": r.symbol, "start": r.start_time, "cursor": r.cursor, "ended": r.ended,
            "balance": float(r.balance), "bid": q[0] if q else None, "ask": q[1] if q else None}


# ---------------------------------------------------------------- trading

class TradeError(Exception):
    pass


def _check_stops(side, ref, sl, tp):
    """A buy's SL below and TP above the price it'd close at (the bid), a sell's the other way"""
    if sl is not None and ((side == "buy" and sl >= ref) or (side == "sell" and sl <= ref)):
        raise TradeError("Invalid stops: the stop loss is on the wrong side of the price.")
    if tp is not None and ((side == "buy" and tp <= ref) or (side == "sell" and tp >= ref)):
        raise TradeError("Invalid stops: the take profit is on the wrong side of the price.")


def _open(ctx, symbol, side, volume, sl, tp, order=None, reason="client"):
    q = ctx.quote(symbol)
    if not q:
        raise TradeError(ctx.closed_msg())
    bid, ask = q
    price = ask if side == "buy" else bid
    _check_stops(side, bid if side == "buy" else ask, sl, tp)
    now = ctx.now()
    acc = ctx.acc
    pos = MobilePosition(account=acc, replay=ctx.replay, symbol=symbol, side=side, volume=volume, open_price=price, sl=sl, tp=tp, open_time=now)
    # (enough free margin for it, after it)
    if snapshot(ctx)["free_margin"] < position_margin(pos, acc.leverage, q):
        raise TradeError("Not enough money: the free margin doesn't cover this position.")
    pos.save()
    if order is None:
        order = MobileOrder.objects.create(account=acc, replay=ctx.replay, symbol=symbol, kind=side, volume=volume, price=price, sl=sl, tp=tp,
                                           status="filled", created_at=now, done_at=now, position=pos)
    else:
        order.status, order.done_at, order.position = "filled", now, pos
        order.save(update_fields=["status", "done_at", "position"])
    MobileDeal.objects.create(account=acc, replay=ctx.replay, symbol=symbol, side=side, volume=volume, price=price, entry="in", position=pos,
                              order=order, reason=reason, time=now)
    invalidate()
    return pos


def _close(ctx, pos, reason="client"):
    q = ctx.quote(pos.symbol)
    if not q:
        raise TradeError(ctx.closed_msg())
    bid, ask = q
    close = bid if pos.side == "buy" else ask
    profit = money(position_profit(pos, bid, ask))
    now = ctx.now()
    ctx.book(profit)
    pos.close_time, pos.close_price, pos.close_reason, pos.profit = now, close, reason, profit
    pos.save(update_fields=["close_time", "close_price", "close_reason", "profit"])
    out_side = "sell" if pos.side == "buy" else "buy"
    order = MobileOrder.objects.create(account=ctx.acc, replay=ctx.replay, symbol=pos.symbol, kind=out_side, volume=pos.volume, price=close,
                                       status="filled", created_at=now, done_at=now, position=pos)
    MobileDeal.objects.create(account=ctx.acc, replay=ctx.replay, symbol=pos.symbol, side=out_side, volume=pos.volume, price=close, entry="out",
                              profit=profit, position=pos, order=order, reason=reason, time=now)
    invalidate()
    return pos


def _stop_hit(p, bid, ask):
    if p.side == "buy":
        return "sl" if p.sl is not None and bid <= p.sl else "tp" if p.tp is not None and bid >= p.tp else None
    return "sl" if p.sl is not None and ask >= p.sl else "tp" if p.tp is not None and ask <= p.tp else None


def _order_reached(o, bid, ask):
    return (o.kind == "buy_limit" and ask <= o.price) or (o.kind == "buy_stop" and ask >= o.price) \
        or (o.kind == "sell_limit" and bid >= o.price) or (o.kind == "sell_stop" and bid <= o.price)


def _fill_pending(ctx, o):
    try:
        with transaction.atomic():
            return _open(ctx, o.symbol, "buy" if o.kind.startswith("buy") else "sell", o.volume, o.sl, o.tp, order=o, reason="pending")
    except TradeError as e:
        o.status, o.done_at = "cancelled", ctx.now()
        o.save(update_fields=["status", "done_at"])
        log.info("pending order %s cancelled: %s", o.id, e)
        invalidate()
        return None


# ---------------------------------------------------------------- live triggers (from the ticks)

_watch_lock = threading.Lock()
_watched = None          # symbols with live stops or pending orders (None: to be read again)
_last_check = {}


def invalidate():
    global _watched
    _watched = None


def _watched_symbols():
    global _watched
    if _watched is None:
        syms = set(MobilePosition.objects.filter(replay=None, close_time__isnull=True).exclude(sl__isnull=True, tp__isnull=True)
                   .values_list("symbol", flat=True))
        syms |= set(MobileOrder.objects.filter(replay=None, status="placed").values_list("symbol", flat=True))
        _watched = syms
    return _watched


def check_symbol(symbol, bid, ask):
    """A live tick for `symbol`: stops hit close their positions, pending orders reached fill. At
    most every quarter second per symbol; never raises (it's on the collector's path)."""
    try:
        now = time.time()
        if now - _last_check.get(symbol, 0) < 0.25:
            return
        _last_check[symbol] = now
        with _watch_lock:
            if symbol not in _watched_symbols():
                return
        for p in MobilePosition.objects.filter(replay=None, symbol=symbol, close_time__isnull=True).select_related("account"):
            hit = _stop_hit(p, bid, ask)
            if hit:
                with transaction.atomic():
                    _close(Ctx(p.account), p, reason=hit)
        for o in MobileOrder.objects.filter(replay=None, symbol=symbol, status="placed").select_related("account"):
            if _order_reached(o, bid, ask):
                _fill_pending(Ctx(o.account), o)
    except Exception:
        log.exception("mobile: checking %s failed", symbol)


# ---------------------------------------------------------------- replays

def advance(ctx, to):
    """Plays the replay's stored ticks up to `to` (never past now): each one checked against its
    open positions' stops and its pending orders, which fill at the tick that reaches them. The
    replay's moment and price end at the last tick played."""
    r = ctx.replay
    to = min(float(to), time.time())
    if to > r.cursor:
        positions = list(ctx.positions().exclude(sl__isnull=True, tp__isnull=True))
        orders = list(ctx.orders())
        if positions or orders:
            ticks = ticks_between(r.symbol, r.cursor, to)
            for t, bid, ask in ticks:
                r.cursor, ctx.q = t, (bid, ask)
                for p in list(positions):
                    hit = _stop_hit(p, bid, ask)
                    if hit:
                        with transaction.atomic():
                            _close(ctx, p, reason=hit)
                        positions.remove(p)
                for o in list(orders):
                    if _order_reached(o, bid, ask):
                        orders.remove(o)
                        pos = _fill_pending(ctx, o)
                        if pos is not None and (pos.sl is not None or pos.tp is not None):
                            positions.append(pos)
                if not positions and not orders:
                    break
            if len(ticks) >= MAX_ADVANCE_TICKS:
                to = r.cursor
        r.cursor = max(r.cursor, to)
        MobileReplay.objects.filter(pk=r.pk).update(cursor=r.cursor)
    ctx.q = tick_at(r.symbol, r.cursor)
    return ctx


# ---------------------------------------------------------------- the API

def _allowed(request, uid):
    """The person, if this is theirs and their access is unlimited (else a refusal, as a 404)"""
    profile, denied = require_session(request, uid)
    if denied:
        return None, denied
    if not access_of(profile).get("unlimited"):
        return None, Response({"error": "not_found"}, status=status.HTTP_404_NOT_FOUND)
    return profile, None


def _ctx(request, profile):
    """Live, or the replay the request names, played up to its moment (`at`)"""
    acc = account_of(profile)
    src = request.data if request.method == "POST" else request.query_params
    rid = src.get("replay")
    if not rid:
        return Ctx(acc)
    r = MobileReplay.objects.filter(account=acc, pk=rid, ended=False).first()
    if not r:
        raise TradeError("This replay has ended.")
    ctx = Ctx(acc, r)
    at = src.get("at")
    return advance(ctx, float(at) if at not in (None, "") else r.cursor)


def _num(v):
    if v in (None, "", 0, "0"):
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        raise TradeError("Not a number.")
    return f if f > 0 else None


def _volume(v):
    try:
        vol = Decimal(str(v)).quantize(Decimal("0.01"))
    except Exception:
        raise TradeError("Invalid volume.")
    if vol < MIN_LOT or vol > MAX_LOT:
        raise TradeError(f"Invalid volume: from {MIN_LOT} to {MAX_LOT} lots.")
    return vol


def _bad(e):
    return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(["GET"])
def state(request, uid):
    profile, denied = _allowed(request, uid)
    if denied:
        return denied
    try:
        return Response(snapshot(_ctx(request, profile)))
    except TradeError as e:
        return _bad(e)


@api_view(["POST"])
def place(request, uid):
    profile, denied = _allowed(request, uid)
    if denied:
        return denied
    d = request.data
    symbol = str(d.get("symbol") or "").upper().replace("/", "")
    kind = str(d.get("kind") or "")
    try:
        if not market.SYMBOL_RE.match(symbol):
            raise TradeError("Unknown symbol.")
        volume, sl, tp = _volume(d.get("volume")), _num(d.get("sl")), _num(d.get("tp"))
        ctx = _ctx(request, profile)
        with transaction.atomic():
            if kind in ("buy", "sell"):
                pos = _open(ctx, symbol, kind, volume, sl, tp)
                done = {"position": pos.id, "price": pos.open_price}
            elif kind in PENDING:
                price = _num(d.get("price"))
                q = ctx.quote(symbol)
                if not price:
                    raise TradeError("Set the order's price.")
                if not q:
                    raise TradeError(ctx.closed_msg())
                bid, ask = q
                ok = {"buy_limit": price < ask, "buy_stop": price > ask, "sell_limit": price > bid, "sell_stop": price < bid}[kind]
                if not ok:
                    raise TradeError("Invalid price for this order type.")
                _check_stops("buy" if kind.startswith("buy") else "sell", price, sl, tp)
                o = MobileOrder.objects.create(account=ctx.acc, replay=ctx.replay, symbol=symbol, kind=kind, volume=volume, price=price,
                                               sl=sl, tp=tp, status="placed", created_at=ctx.now())
                invalidate()
                done = {"order": o.id, "price": price}
            else:
                raise TradeError("Unknown order type.")
    except TradeError as e:
        return _bad(e)
    return Response({"ok": True, **done, "state": snapshot(ctx)})


@api_view(["POST"])
def modify_position(request, uid, pid):
    profile, denied = _allowed(request, uid)
    if denied:
        return denied
    try:
        ctx = _ctx(request, profile)
        pos = ctx.positions().filter(pk=pid).first()
        if not pos:
            return Response({"error": "No such open position."}, status=status.HTTP_404_NOT_FOUND)
        sl, tp = _num(request.data.get("sl")), _num(request.data.get("tp"))
        q = ctx.quote(pos.symbol)
        if q:
            _check_stops(pos.side, q[0] if pos.side == "buy" else q[1], sl, tp)
    except TradeError as e:
        return _bad(e)
    pos.sl, pos.tp = sl, tp
    pos.save(update_fields=["sl", "tp"])
    invalidate()
    return Response({"ok": True, "state": snapshot(ctx)})


@api_view(["POST"])
def close_position(request, uid, pid):
    profile, denied = _allowed(request, uid)
    if denied:
        return denied
    try:
        ctx = _ctx(request, profile)
        pos = ctx.positions().filter(pk=pid).first()
        if not pos:
            return Response({"error": "No such open position."}, status=status.HTTP_404_NOT_FOUND)
        with transaction.atomic():
            _close(ctx, pos)
    except TradeError as e:
        return _bad(e)
    return Response({"ok": True, "price": pos.close_price, "profit": float(pos.profit), "state": snapshot(ctx)})


@api_view(["POST"])
def cancel_order(request, uid, oid):
    profile, denied = _allowed(request, uid)
    if denied:
        return denied
    try:
        ctx = _ctx(request, profile)
    except TradeError as e:
        return _bad(e)
    o = ctx.orders().filter(pk=oid).first()
    if not o:
        return Response({"error": "No such pending order."}, status=status.HTTP_404_NOT_FOUND)
    o.status, o.done_at = "cancelled", ctx.now()
    o.save(update_fields=["status", "done_at"])
    invalidate()
    return Response({"ok": True, "state": snapshot(ctx)})


@api_view(["GET"])
def history(request, uid):
    profile, denied = _allowed(request, uid)
    if denied:
        return denied
    acc = account_of(profile)
    rid = request.query_params.get("replay")
    replay = MobileReplay.objects.filter(account=acc, pk=rid).first() if rid else None
    now = time.time()
    try:
        frm = float(request.query_params.get("from") or now - 30 * 86400)
        to = float(request.query_params.get("to") or now + 60)
    except ValueError:
        return _bad("from / to are unix seconds")
    f, t = datetime.fromtimestamp(frm, dt_tz.utc), datetime.fromtimestamp(to, dt_tz.utc)
    if replay is not None:
        f, t = datetime.fromtimestamp(0, dt_tz.utc), datetime.fromtimestamp(now + 60, dt_tz.utc)   # (a replay's whole history)
    ts = lambda d: int(d.timestamp()) if d else None
    positions = [{"id": p.id, "symbol": p.symbol, "side": p.side, "volume": float(p.volume), "open_price": p.open_price,
                  "close_price": p.close_price, "open_time": ts(p.open_time), "close_time": ts(p.close_time), "sl": p.sl, "tp": p.tp,
                  "profit": float(p.profit or 0), "reason": p.close_reason, "digits": digits(p.symbol)}
                 for p in MobilePosition.objects.filter(account=acc, replay=replay, close_time__gte=f, close_time__lt=t)]
    orders = [{"id": o.id, "symbol": o.symbol, "kind": o.kind, "volume": float(o.volume), "price": o.price, "sl": o.sl, "tp": o.tp,
               "status": o.status, "time": ts(o.created_at), "done": ts(o.done_at), "digits": digits(o.symbol)}
              for o in MobileOrder.objects.filter(account=acc, replay=replay, created_at__gte=f, created_at__lt=t).exclude(status="placed")]
    deals = [{"id": x.id, "symbol": x.symbol, "side": x.side, "volume": float(x.volume), "price": x.price, "entry": x.entry,
              "profit": float(x.profit), "position": x.position_id, "reason": x.reason, "time": ts(x.time), "digits": digits(x.symbol)}
             for x in MobileDeal.objects.filter(account=acc, replay=replay, time__gte=f, time__lt=t)]
    profit = round(sum(p["profit"] for p in positions), 2)
    owner = replay if replay is not None else acc
    return Response({"positions": positions, "orders": orders, "deals": deals,
                     "summary": {"profit": profit, "deposit": float(owner.deposit), "balance": float(owner.balance), "swap": 0, "commission": 0}})


# ---- replay sessions

@api_view(["GET"])
def replays(request, uid):
    profile, denied = _allowed(request, uid)
    if denied:
        return denied
    acc = account_of(profile)
    return Response({"replays": [replay_info(r) for r in acc.replays.all()[:20]], "symbols": sorted(REPLAY_SYMBOLS), "from": REPLAY_FROM})


@api_view(["POST"])
def replay_start(request, uid):
    profile, denied = _allowed(request, uid)
    if denied:
        return denied
    symbol = str(request.data.get("symbol") or "").upper().replace("/", "")
    try:
        t = float(request.data.get("time"))
    except (TypeError, ValueError):
        return _bad("The replay's start time (unix seconds) is needed.")
    if symbol not in REPLAY_SYMBOLS:
        return _bad(f"Replays are on {', '.join(sorted(REPLAY_SYMBOLS))} for now.")
    if t < REPLAY_FROM or t > time.time() - 60:
        return _bad("Pick a moment from 10 Nov 2026 until a minute ago.")
    # (ticks at it, or within the hour after it: the market's quiet times have none)
    nxt = ticks_between(symbol, t - 1, t + 3600, limit=1)
    if not nxt and tick_at(symbol, t) is None:
        return _bad("There's no tick data at that moment.")
    r = MobileReplay.objects.create(account=account_of(profile), symbol=symbol, start_time=t, cursor=t)
    ctx = advance(Ctx(r.account, r), t)
    return Response({"ok": True, "replay": replay_info(r, ctx.q), "state": snapshot(ctx)})


@api_view(["POST"])
def replay_advance(request, uid, rid):
    profile, denied = _allowed(request, uid)
    if denied:
        return denied
    acc = account_of(profile)
    r = MobileReplay.objects.filter(account=acc, pk=rid, ended=False).first()
    if not r:
        return Response({"error": "This replay has ended."}, status=status.HTTP_404_NOT_FOUND)
    try:
        to = float(request.data.get("to"))
    except (TypeError, ValueError):
        return _bad("`to` (unix seconds) is needed.")
    ctx = advance(Ctx(acc, r), to)
    return Response(snapshot(ctx))


@api_view(["POST"])
def replay_end(request, uid, rid):
    profile, denied = _allowed(request, uid)
    if denied:
        return denied
    MobileReplay.objects.filter(account=account_of(profile), pk=rid).update(ended=True)
    return Response({"ok": True})
