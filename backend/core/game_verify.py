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

Stop-losses and take-profits: the browser sends every level it set, with the bar (`stops`, only ever
added to, never back-dated). Going through the chart bar by bar, a position whose stop-loss (or
take-profit) was touched must have closed there, at that price (or the bar's open, when the price
jumped past it). Whether each trade closed by its stop-loss, its take-profit or by hand is worked
out here from that, not taken from the browser; and "a stop-loss on every position" is checked
from the levels too.

Then profit, wins, losses, drawdown and the rest are worked out here from the accepted trades, and
open positions are valued at the close of the bar reached.
"""
import copy
import time
from collections import OrderedDict

from .market import parse_interval, query_bars, _span

# Symbols whose bars the server keeps (the chart's own feed for them): only these can be played
VERIFIED_SYMBOLS = {"XAUUSD", "XAGUSD", "EURUSD", "GBPUSD", "USDJPY", "USDCHF", "USDCAD", "AUDUSD", "NIFTY50", "BANKNIFTY", "XAUUSD.DUKAS"}
LEVERAGE = {"forex": 50, "commodities": 20, "stocks": 2, "crypto": 10}
METALS = ("XAU", "XAG", "XPT", "XPD")
PRICE_TOLERANCE = 0.0008     # a fill may be this far outside the bar (the simulated spread)
MAX_TRADES = 1000
MAX_STOPS = 5000
NO_SL_BARS = 3               # "stop-loss required": a position may go this many bars without one

_bars = OrderedDict()        # (symbol, kind, n, t) -> bar, kept for the next reports


def norm_symbol(symbol):
    if is_custom(symbol):
        return (symbol or "").upper()
    return (symbol or "").upper().replace("/", "").split(":")[-1]


CUSTOM_PREFIX = "GAMEDATA."   # a game's own candles (uploaded, or made from a description): GAMEDATA.<game id>


def is_custom(symbol):
    return (symbol or "").upper().startswith(CUSTOM_PREFIX)


def verifiable(symbol, interval):
    return (norm_symbol(symbol) in VERIFIED_SYMBOLS or is_custom(symbol)) and parse_interval(interval) is not None


def _query(sym, kind, n, end, start, limit):
    """The bars to check against: the market's, or a game's own candles (at the game's timeframe)"""
    if is_custom(sym):
        from .models import TradingGame
        parts = sym.split(".")
        try:
            gid, n = int(parts[1]), int(parts[2]) if len(parts) > 2 else 0
        except (IndexError, ValueError):
            return []
        if n:   # (one of the game's other charts: its own candles)
            charts = TradingGame.objects.filter(id=gid).values_list('charts', flat=True).first() or []
            bars = (charts[n - 1].get('bars') if n - 1 < len(charts) and isinstance(charts[n - 1], dict) else None) or []
        else:
            bars = TradingGame.objects.filter(id=gid).values_list('custom_bars', flat=True).first() or []
        rows = [b for b in bars if b[0] <= end and (start is None or b[0] >= start)]
        return rows[-limit:]
    return query_bars(sym, kind, n, end, start, limit)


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
    rows = _query(norm_symbol(symbol), kind, n, int(t), None, 1)
    bar = rows[-1] if rows and rows[-1][0] <= t < rows[-1][0] + span else None
    # (bars well in the past don't change; the newest one might still be forming)
    if bar is not None and t < time.time() - 2 * span:
        _bars[key] = bar
        if len(_bars) > 50000:
            _bars.popitem(last=False)
    return bar


_ranges = OrderedDict()      # (symbol, kind, n, a, b) -> bars between


def bars_between(symbol, interval, a, b):
    """The chart's bars from the one holding `a` to the one holding `b` (unix s)"""
    kind, n = parse_interval(interval)
    key = (norm_symbol(symbol), kind, n, int(a), int(b))
    if key in _ranges:
        _ranges.move_to_end(key)
        return _ranges[key]
    span = _span(kind, n)
    rows = _query(norm_symbol(symbol), kind, n, int(b), int(a) - span + 1, 5000)
    rows = [r for r in rows if r[0] + span > a and r[0] <= b]
    if b < time.time() - 2 * span:
        _ranges[key] = rows
        if len(_ranges) > 2000:
            _ranges.popitem(last=False)
    return rows


def chart_game(game, symbol=None):
    """The game as seen on one of its charts (symbol and timeframe swapped in): the checks below read
    game.symbol / game.interval. No symbol: the first chart."""
    if not symbol or norm_symbol(symbol) == norm_symbol(game.symbol):
        return game
    for c in (game.charts or []):
        if isinstance(c, dict) and norm_symbol(c.get('symbol')) == norm_symbol(symbol):
            g = copy.copy(game)
            g.symbol, g.interval = c['symbol'], c.get('interval') or game.interval
            g._live = bool(c.get('live'))
            return g
    raise Rejected('A trade on a chart that isn\'t in the game')


def is_live(g):
    """A chart traded on the real market as it moves (a live-market game's, or a live chart of a
    game mixing live and replay charts)"""
    v = getattr(g, '_live', None)
    return v if v is not None else g.kind == 'live'


def _for_chart(stops, symbol, game):
    """The stop-loss / take-profit changes of one chart's position (each change says its chart)"""
    first = norm_symbol(game.symbol)
    return [e for e in stops if norm_symbol(e.get('c') or first) == norm_symbol(symbol or first)]


class Rejected(Exception):
    """A report that doesn't match the chart: the reason disqualifies the player"""


def _clean_trade(r):
    try:
        side = r.get('side')
        if side not in ('buy', 'sell'):
            raise ValueError
        t = {'id': str(r.get('id') or '')[:40], 'side': side, 'qty': float(r['qty']), 'entry': float(r['entry']),
             'entry_time': _secs(r['entry_time'])}
        if r.get('symbol'):
            t['symbol'] = str(r['symbol'])[:40]
        if r.get('exit') is not None:
            t['exit'], t['exit_time'] = float(r['exit']), _secs(r['exit_time'])
        if not t['id'] or t['qty'] <= 0 or t['entry'] <= 0 or ('exit' in t and t['exit'] <= 0):
            raise ValueError
        return t
    except (KeyError, TypeError, ValueError):
        raise Rejected('A trade the game couldn\'t read')


LIVE_WAIT_S = 600   # a live-market game: how long a trade's bar may take to reach the price store


def _check_price(game, price, t, last_bar, span, pending=None):
    if t < game.start_time - 1:
        raise Rejected('A trade before the game\'s first bar')
    if t >= last_bar + span + 1:
        raise Rejected('A trade on a bar not reached yet')
    # (the last bar is the replay's: a live chart in a game that mixes them runs on the real clock)
    if game.end_time and t >= game.end_time + span and not (is_live(game) and game.kind != 'live'):
        raise Rejected('A trade after the game\'s last bar')
    bar = bar_at(game.symbol, game.interval, t)
    if bar is None and pending is not None and is_live(game) and t > time.time() - LIVE_WAIT_S:
        # (a live-market game: the bar the trade was on isn't stored yet; checked once it is)
        pending.append([float(price), float(t)] + ([game.symbol] if game.symbol else []))
        return
    if bar is None:
        raise Rejected('A trade at a time the market had no prices')
    lo, hi = bar[3], bar[2]
    tol = max(hi, 1e-9) * PRICE_TOLERANCE
    if not (lo - tol <= price <= hi + tol):
        raise Rejected('A trade price that wasn\'t on the chart then')


def _clean_stops(rows):
    out = []
    if not isinstance(rows, list) or len(rows) > MAX_STOPS:
        raise Rejected('Too many stop-loss changes')
    for r in rows:
        try:
            e = {'t': _secs(r['t'])}
            if r.get('c'):
                e['c'] = str(r['c'])[:40]
            for k in ('sl', 'tp'):
                v = r.get(k)
                e[k] = float(v) if v is not None else None
                if e[k] is not None and e[k] <= 0:
                    raise ValueError
            out.append(e)
        except (KeyError, TypeError, ValueError):
            raise Rejected('A stop-loss the game couldn\'t read')
    return out


def _same_stop(a, b):
    return abs(a['t'] - b['t']) < 1e-6 and all(
        (a[k] is None and b[k] is None) or (a[k] is not None and b[k] is not None and abs(a[k] - b[k]) < 1e-9) for k in ('sl', 'tp'))


def _chart_span(game, t):
    g = chart_game(game, t.get('symbol'))
    return _span(*parse_interval(g.interval))


def check_pending(game, pending):
    """A live-market game's trades whose bars weren't stored yet: checked again; the ones still
    waiting come back"""
    span = _span(*parse_interval(game.interval))
    left = []
    for row in pending or []:
        price, t = row[0], row[1]
        g = chart_game(game, row[2] if len(row) > 2 else None)
        _check_price(g, price, t, int(time.time()), _span(*parse_interval(g.interval)), left)
        if len(left) and len(row) > 2 and len(left[-1]) == 2:
            left[-1].append(row[2])
    return left


def verify(game, member, trades, bar_time, stops=None, pending=None, live_since=None):
    """Checks a report's trades, stop-losses / take-profits and bar against the chart and what was
    accepted before. Returns (ledger, bar, stops) to keep; raises Rejected with the reason when it
    doesn't match."""
    kind, n = parse_interval(game.interval)
    span = _span(kind, n)
    prev_bar = member.verified_bar or game.start_time
    if bar_time is None:
        bar_time = prev_bar
    bar_time = int(_secs(bar_time))
    # (a smaller timeframe shows times inside the game's bar; back on the game's timeframe the same
    # moment reads as the bar's open, which isn't going back: within one game bar is fine)
    # (an earlier bar reported, e.g. before the page's replay is in place, or looking back: the game
    # stays where it was. Harmless: a trade on a bar already passed is still refused below)
    if bar_time < prev_bar:
        bar_time = prev_bar
    if bar_time < game.start_time:
        raise Rejected('A bar before the game\'s first bar')
    if not isinstance(trades, list) or len(trades) > MAX_TRADES:
        raise Rejected('Too many trades')
    new = [_clean_trade(r) for r in trades if isinstance(r, dict)]
    # A live chart's trades go by the real clock (the server's), the replay's by the game's moment:
    # (its last moment, its earliest allowed time)
    now_s = int(time.time())
    live_from = live_since if live_since is not None else now_s - 120

    def clock(symbol):
        cg = chart_game(game, symbol)
        return (now_s, live_from) if is_live(cg) else (bar_time, earliest)
    # (a game with several charts: one of them, unless the organiser lets players trade several)
    if game.charts and not (game.restrict or {}).get('multi_chart'):
        if len({norm_symbol(t.get('symbol') or game.symbol) for t in new}) > 1:
            raise Rejected('Trades on more than one chart (the game allows one)')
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
                t['how'] = old.get('how', 'manual')
                t['stops_ok'] = old.get('stops_ok', False)
                continue
        elif lot(t) not in had:
            last, first = clock(t.get('symbol'))
            if t['entry_time'] < first:
                raise Rejected('A trade placed on a bar already passed')
            _check_price(chart_game(game, t.get('symbol')), t['entry'], t['entry_time'], last, _chart_span(game, t), pending)
        if 'exit' in t:
            last, first = clock(t.get('symbol'))
            if t['exit_time'] < t['entry_time'] or t['exit_time'] < first:
                raise Rejected('A trade closed on a bar already passed')
            _check_price(chart_game(game, t.get('symbol')), t['exit'], t['exit_time'], last, _chart_span(game, t), pending)
        if game.max_qty and t['qty'] > game.max_qty + 1e-9:
            raise Rejected(f'Position size {t["qty"]:g} over the game\'s {game.max_qty:g}')
    _check_margin(game, new)
    # The stop-loss / take-profit levels: only ever added to, never back-dated
    new_stops = _clean_stops(stops or [])
    old_stops = member.stops or []
    if len(new_stops) < len(old_stops) or not all(_same_stop(a, b) for a, b in zip(old_stops, new_stops)):
        raise Rejected('A stop-loss was changed after it was set')
    # (in order on each chart: a live chart's on the real clock, a replay chart's on the game's moment)
    last_by = {}
    for e in old_stops:
        last_by[norm_symbol(e.get('c') or game.symbol)] = e['t']
    for e in new_stops[len(old_stops):]:
        key = norm_symbol(e.get('c') or game.symbol)
        last, first = clock(e.get('c'))
        cspan = _span(*parse_interval(chart_game(game, e.get('c')).interval))
        if e['t'] < first or e['t'] >= last + cspan + 1 or (key in last_by and e['t'] < last_by[key]):
            raise Rejected('A stop-loss set on a bar already passed')
        last_by[key] = e['t']
    _check_risk(game, new, {(round(t['entry'], 8), round(t['entry_time'], 3)) for t in before.values()}, new_stops, span)
    for t in new:
        if not t.get('stops_ok'):
            _check_stops(chart_game(game, t.get('symbol')), t, _for_chart(new_stops, t.get('symbol'), game), clock(t.get('symbol'))[0], _chart_span(game, t))
    return new, bar_time, new_stops


def _levels_before(stops, t):
    """The stop-loss / take-profit in force at a bar starting at `t` (set before it)"""
    cur = {'sl': None, 'tp': None}
    for e in stops:
        if e['t'] < t:
            cur = e
        else:
            break
    return cur


def _crossed(side, level, bar, kind):
    """Did the bar touch the level (clearly: by more than the spread's allowance)?"""
    if level is None:
        return False
    tol = level * PRICE_TOLERANCE
    long_ = side == 'buy'
    if kind == 'sl':
        return bar[3] < level - tol if long_ else bar[2] > level + tol
    return bar[2] > level + tol if long_ else bar[3] < level - tol


def _filled_at(level, price, bar, side, kind):
    """An exit at the level, or at the bar's open when the price jumped past it"""
    if level is None:
        return False
    tol = level * PRICE_TOLERANCE
    if abs(price - level) <= tol:
        return True
    o = bar[1]
    beyond = (o < level if side == 'buy' else o > level) if kind == 'sl' else (o > level if side == 'buy' else o < level)
    return beyond and abs(price - o) <= max(o, 1e-9) * PRICE_TOLERANCE


def _check_stops(game, t, stops, bar_time, span):
    """Goes through the trade's bars: a touched stop-loss / take-profit must have closed it there.
    Sets how it closed (sl / tp / manual), and checks that every position has a stop-loss (when required)"""
    closed = 'exit' in t
    end = t['exit_time'] if closed else bar_time
    bars = bars_between(game.symbol, game.interval, t['entry_time'], end)
    exit_bar = None
    if closed:
        hold = [b for b in bars if b[0] <= t['exit_time'] < b[0] + span]
        exit_bar = hold[0] if hold else None
    for b in bars:
        if b[0] <= t['entry_time']:
            continue     # (the bar it opened on: the order of prices inside it isn't known)
        if not closed and b[0] + span > bar_time:
            continue     # (the bar on screen now: its prices are still being played)
        lv = _levels_before(stops, b[0])
        if exit_bar is not None and b[0] == exit_bar[0]:
            break
        for kind, name in (('sl', 'stop-loss'), ('tp', 'take-profit')):
            if _crossed(t['side'], lv[kind], b, kind):
                raise Rejected(f'A {name} was hit but the trade stayed open')
    if closed:
        how = 'manual'
        if exit_bar is not None:
            before = _levels_before(stops, exit_bar[0])
            inside = [e for e in stops if exit_bar[0] <= e['t'] < exit_bar[0] + span]
            for kind in ('sl', 'tp'):
                levels = [before[kind]] + [e[kind] for e in inside]
                if any(_filled_at(lv, t['exit'], exit_bar, t['side'], kind) for lv in levels):
                    how = kind
                    break
            if how == 'manual':
                for kind, name in (('sl', 'stop-loss'), ('tp', 'take-profit')):
                    if exit_bar[0] > t['entry_time'] and _crossed(t['side'], before[kind], exit_bar, kind):
                        raise Rejected(f'Closed by hand after its {name} was hit')
        t['how'] = how
    if game.require_sl:
        _check_has_sl(t, stops, end, span)
    if closed:
        t['stops_ok'] = True


def _check_has_sl(t, stops, end, span):
    """No stretch of NO_SL_BARS bars without a stop-loss while the trade was open"""
    lv = _levels_before(stops, t['entry_time'] + 1e-6)
    gap_from = None if lv['sl'] is not None else t['entry_time']
    for e in stops:
        if e['t'] <= t['entry_time']:
            continue
        if e['t'] > end:
            break
        if e['sl'] is None and gap_from is None:
            gap_from = e['t']
        elif e['sl'] is not None and gap_from is not None:
            if e['t'] - gap_from >= NO_SL_BARS * span:
                raise Rejected('A position without a stop-loss')
            gap_from = None
    if gap_from is not None and end - gap_from >= NO_SL_BARS * span:
        raise Rejected('A position without a stop-loss')


def _check_risk(game, trades, old_ids, stops, span):
    """The organiser's mandatory risk per trade: each new trade has a stop-loss (within its first bar),
    and what it loses there is one of the allowed % of the balance at the time (realised profit
    included). The size is rounded down to the symbol's step, so a little under counts, and the fill
    can slip, so up to 10% over does."""
    opts = [o for o in ((game.restrict or {}).get('risk_options') or []) if o > 0]
    rr = (game.restrict or {}).get('rr') or {}
    if not opts and not rr:
        return
    for t in trades:
        if (round(t['entry'], 8), round(t['entry_time'], 3)) in old_ids:   # (accepted before, or a piece of one partly closed)
            continue
        lv = _levels_before(_for_chart(stops, t.get('symbol'), game), t['entry_time'] + _chart_span(game, t))
        sl, tp = lv['sl'], lv['tp']
        if sl is None:
            raise Rejected('A trade without a stop-loss (the game sets the risk per trade)' if opts else 'A trade without a stop-loss (the game sets the risk:reward)')
        if rr:
            # (the take profit's distance over the stop's, from the fill; a little either side for slippage)
            want = f"1:{rr['min']:g}" + (f" to 1:{rr['max']:g}" if rr['max'] != rr['min'] else '')
            if tp is None:
                raise Rejected(f'A trade without a take-profit (the game sets the risk:reward, {want})')
            ratio = abs(tp - t['entry']) / max(abs(t['entry'] - sl), 1e-12)
            if not rr['min'] * 0.9 <= ratio <= rr['max'] * 1.1:
                raise Rejected(f'A trade at 1:{ratio:.2f} risk:reward (the game allows {want})')
        if not opts:
            continue
        bal = game.starting_balance + sum(pnl_of(x) for x in trades if 'exit' in x and x['exit_time'] <= t['entry_time'])
        risk = abs(t['entry'] - sl) * t['qty'] / max(bal, 1e-9) * 100
        # (a little over for the fill's slippage from the price the size was worked out at)
        if not any(o * 0.75 <= risk <= o * 1.1 for o in opts):
            allowed = ' or '.join(f'{o:g}%' for o in opts)
            raise Rejected(f'A trade risking {risk:.2f}% of the balance (the game allows {allowed})')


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
        for t in open_trades:
            try:
                g = chart_game(game, t.get('symbol'))
            except Rejected:
                continue
            bar = bar_at(g.symbol, g.interval, int(time.time()) if is_live(g) else bar_time)
            if bar is not None:
                open_pnl += pnl_of(t, bar[4])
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
