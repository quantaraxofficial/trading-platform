"""Cheat-proof trading games: the server works out every player's results itself.

A player's browser sends its trades (side, size, entry and exit price and time); nothing it says
about its profit is believed. Each report is checked against the chart's own bars, the same ones
the player's chart shows (core/market.py, our stored prices):

- every fill price lies inside the bar it happened in (plus a spread's allowance);
- every fill happened between the game's first bar and the bar the player has reached, and a new
  trade can't be placed before the bar they'd already reached (no going back after seeing the future);
- trades already accepted can't change or disappear; a trade can be closed once;
- the position sizes stay within what the balance allows at the account's leverage;
- the bar reached only moves forward.

Then profit, wins, losses, drawdown and the rest are worked out here from the accepted trades, and
open positions are valued at the close of the bar reached.
"""
import time
from collections import OrderedDict

from .market import parse_interval, query_bars, _span

# Symbols whose bars the server keeps (the chart's own feed for them): only these can be played
VERIFIED_SYMBOLS = {"XAUUSD", "XAGUSD", "EURUSD", "GBPUSD", "USDJPY", "USDCHF", "USDCAD", "AUDUSD", "NIFTY50", "BANKNIFTY", "XAUUSD.DUKAS"}
LEVERAGE = {"forex": 50, "commodities": 20, "stocks": 2, "crypto": 10}
METALS = ("XAU", "XAG", "XPT", "XPD")
PRICE_TOLERANCE = 0.0008     # a fill may be this far outside the bar (the simulated spread)
MAX_TRADES = 1000

_bars = OrderedDict()        # (symbol, kind, n, t) -> bar, kept for the next reports


def norm_symbol(symbol):
    return (symbol or "").upper().replace("/", "").split(":")[-1]


def verifiable(symbol, interval):
    return norm_symbol(symbol) in VERIFIED_SYMBOLS and parse_interval(interval) is not None


def leverage_of(symbol):
    s = norm_symbol(symbol)
    if s.startswith(METALS):
        return LEVERAGE["commodities"]
    if s in ("NIFTY50", "BANKNIFTY"):
        return LEVERAGE["stocks"]
    return LEVERAGE["forex"]


def _secs(t):
    """A trade time from the browser (ms) as unix seconds"""
    t = float(t)
    return t / 1000.0 if t > 1e11 else t


def bar_at(symbol, interval, t):
    """The chart's bar holding moment `t` (unix s): [time, o, h, l, c, v], or None (no bar then)"""
    kind, n = parse_interval(interval)
    span = _span(kind, n)
    key = (norm_symbol(symbol), kind, n, int(t))
    if key in _bars:
        _bars.move_to_end(key)
        return _bars[key]
    rows = query_bars(norm_symbol(symbol), kind, n, int(t), None, 1)
    bar = rows[-1] if rows and rows[-1][0] <= t < rows[-1][0] + span else None
    # (bars well in the past don't change; the newest one might still be forming)
    if bar is not None and t < time.time() - 2 * span:
        _bars[key] = bar
        if len(_bars) > 50000:
            _bars.popitem(last=False)
    return bar


class Rejected(Exception):
    """A report that doesn't match the chart: the reason disqualifies the player"""


def _clean_trade(r):
    try:
        side = r.get('side')
        if side not in ('buy', 'sell'):
            raise ValueError
        t = {'id': str(r.get('id') or '')[:40], 'side': side, 'qty': float(r['qty']), 'entry': float(r['entry']),
             'entry_time': _secs(r['entry_time'])}
        if r.get('exit') is not None:
            t['exit'], t['exit_time'] = float(r['exit']), _secs(r['exit_time'])
        if r.get('how') in ('sl', 'tp', 'manual'):
            t['how'] = r['how']
        if not t['id'] or t['qty'] <= 0 or t['entry'] <= 0 or ('exit' in t and t['exit'] <= 0):
            raise ValueError
        return t
    except (KeyError, TypeError, ValueError):
        raise Rejected('A trade the game couldn\'t read')


def _check_price(game, price, t, last_bar, span):
    if t < game.start_time - 1:
        raise Rejected('A trade before the game\'s first bar')
    if t >= last_bar + span + 1:
        raise Rejected('A trade on a bar not reached yet')
    if game.end_time and t >= game.end_time + span:
        raise Rejected('A trade after the game\'s last bar')
    bar = bar_at(game.symbol, game.interval, t)
    if bar is None:
        raise Rejected('A trade at a time the market had no prices')
    lo, hi = bar[3], bar[2]
    tol = max(hi, 1e-9) * PRICE_TOLERANCE
    if not (lo - tol <= price <= hi + tol):
        raise Rejected('A trade price that wasn\'t on the chart then')


def verify(game, member, trades, bar_time):
    """Checks a report's trades and bar against the chart and the trades accepted before.
    Returns (ledger, bar) to keep; raises Rejected with the reason when it doesn't match."""
    kind, n = parse_interval(game.interval)
    span = _span(kind, n)
    prev_bar = member.verified_bar or game.start_time
    if bar_time is None:
        bar_time = prev_bar
    bar_time = int(_secs(bar_time))
    if bar_time < prev_bar:
        raise Rejected('The chart went back to an earlier bar')
    if bar_time < game.start_time:
        raise Rejected('A bar before the game\'s first bar')
    if not isinstance(trades, list) or len(trades) > MAX_TRADES:
        raise Rejected('Too many trades')
    new = [_clean_trade(r) for r in trades if isinstance(r, dict)]
    before = {t['id']: t for t in (member.ledger or [])}
    ids = [t['id'] for t in new]
    if len(set(ids)) != len(ids):
        raise Rejected('The same trade twice')
    if not set(before) <= set(ids):
        raise Rejected('A trade disappeared')
    # (a trade's bar must lie after the last one accepted, less one bar: what's on screen as it's placed)
    earliest = prev_bar - span
    # Closing part of a position splits its trade: the open one gets smaller and a closed piece with
    # the same entry appears. Per entry, the sizes must still add up to what was there before.
    lot = lambda t: (t['side'], round(t['entry'], 8), round(t['entry_time'], 3))
    had, has = {}, {}
    for t in before.values():
        had[lot(t)] = had.get(lot(t), 0) + t['qty']
    for t in new:
        has[lot(t)] = has.get(lot(t), 0) + t['qty']
    for k, q in had.items():
        if abs(has.get(k, 0) - q) > 1e-6:
            raise Rejected('A trade was changed after it was made')
    for t in new:
        old = before.get(t['id'])
        if old:
            same = all(abs(old[k] - t[k]) < 1e-9 for k in ('entry', 'entry_time')) and old['side'] == t['side']
            shrunk = 'exit' not in old and t['qty'] <= old['qty'] + 1e-9
            if not same or not (abs(old['qty'] - t['qty']) < 1e-9 or shrunk):
                raise Rejected('A trade was changed after it was made')
            if 'exit' in old:
                if 'exit' not in t or abs(old['exit'] - t['exit']) > 1e-9 or abs(old['exit_time'] - t['exit_time']) > 1e-6:
                    raise Rejected('A closed trade was changed')
                t['how'] = old.get('how', t.get('how'))
                continue
        elif lot(t) not in had:
            if t['entry_time'] < earliest:
                raise Rejected('A trade placed on a bar already passed')
            _check_price(game, t['entry'], t['entry_time'], bar_time, span)
        if 'exit' in t:
            if t['exit_time'] < t['entry_time'] or t['exit_time'] < earliest:
                raise Rejected('A trade closed on a bar already passed')
            _check_price(game, t['exit'], t['exit_time'], bar_time, span)
        if t.get('how') == 'tp' and 'exit' in t and pnl_of(t) < 0:
            t['how'] = 'manual'   # (a "take-profit" at a loss isn't one)
        if game.max_qty and t['qty'] > game.max_qty + 1e-9:
            raise Rejected(f'Position size {t["qty"]:g} over the game\'s {game.max_qty:g}')
    _check_margin(game, new)
    return new, bar_time


def _check_margin(game, trades):
    """At each entry, the open positions' value can't exceed the balance (with realised profit) × leverage"""
    lev = leverage_of(game.symbol)
    events = sorted(trades, key=lambda t: t['entry_time'])
    for t in events:
        at = t['entry_time']
        realised = sum(pnl_of(x) for x in trades if 'exit' in x and x['exit_time'] <= at)
        open_value = sum(x['qty'] * x['entry'] for x in trades if x['entry_time'] <= at and ('exit' not in x or x['exit_time'] > at))
        if open_value > (game.starting_balance + realised) * lev * 1.02:
            raise Rejected('Positions bigger than the balance allows')


def pnl_of(t, price=None):
    exit_price = t['exit'] if price is None else price
    return (exit_price - t['entry']) * t['qty'] * (1 if t['side'] == 'buy' else -1)


def stats_from(game, ledger, bar_time):
    """The player's numbers, worked out from the accepted trades"""
    closed = sorted([t for t in ledger if 'exit' in t], key=lambda t: t['exit_time'])
    pnls = [pnl_of(t) for t in closed]
    eq = peak = game.starting_balance
    max_dd = 0.0
    for p in pnls:
        eq += p
        peak = max(peak, eq)
        max_dd = max(max_dd, peak - eq)
    open_trades = [t for t in ledger if 'exit' not in t]
    open_pnl = 0.0
    if open_trades and bar_time:
        bar = bar_at(game.symbol, game.interval, bar_time)
        if bar is not None:
            open_pnl = sum(pnl_of(t, bar[4]) for t in open_trades)
    net = sum(pnls)
    wins, losses = [p for p in pnls if p > 0], [p for p in pnls if p < 0]
    return {
        'net': round(net, 4), 'equity': round(game.starting_balance + net + open_pnl, 4), 'open_pnl': round(open_pnl, 4),
        'trades': len(closed), 'wins': len(wins), 'losses': len(losses),
        'gross_win': round(sum(wins), 4), 'gross_loss': round(-sum(losses), 4), 'max_dd': round(max_dd, 4),
        'best': round(max(pnls), 4) if pnls else 0, 'worst': round(min(pnls), 4) if pnls else 0,
        'sl_hits': sum(1 for t in closed if t.get('how') == 'sl'), 'tp_hits': sum(1 for t in closed if t.get('how') == 'tp'),
        'open_positions': len(open_trades), 'bar_time': bar_time,
    }
