"""Algo games (TradingGame.kind 'algo'): each player's strategy script (Pine) runs over the game's bars,
from its first bar to its last, in the player's browser (the site's Pine engine), and the trades it made
come here with the script.

Fair play:
  - the script runs once per try (restrict.algo_tries, 1 by default) and the game's bars are its test:
    players can't tune a script to them first (the game's range isn't theirs to replay before);
  - every trade is checked against the chart here (inside the game's range, at a price the bar had) and
    the results are worked out here, not taken from the browser;
  - the script is kept; the organiser's browser runs it again on the same bars (POST algo-verify/) and
    the board shows whether its trades matched ("verified") or not.
"""
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import game_verify
from .games import _game_and_member, game_json, is_player, perms_of

MAX_CODE = 60_000


def _ledger(game, rows):
    """The script's trades -> the game's ledger, each checked against the chart"""
    if not isinstance(rows, list) or len(rows) > game_verify.MAX_TRADES:
        raise game_verify.Rejected('Too many trades')
    kind, n = game_verify.parse_interval(game.interval)
    span = game_verify._span(kind, n)
    out = []
    for i, r in enumerate(rows):
        if not isinstance(r, dict):
            raise game_verify.Rejected('A trade that isn\'t one')
        t = game_verify._clean_trade({**r, 'id': f"a{i}"})
        if 'exit' not in t:
            raise game_verify.Rejected('A trade still open at the end (the script must close it)')
        if t['exit_time'] < t['entry_time']:
            raise game_verify.Rejected('A trade closed before it opened')
        if game.max_qty and t['qty'] > game.max_qty + 1e-9:
            raise game_verify.Rejected(f'A trade bigger than {game.max_qty:g}')
        for price, at in ((t['entry'], t['entry_time']), (t['exit'], t['exit_time'])):
            game_verify._check_price(game, price, at, game.end_time, span)
        t['how'] = 'algo'
        out.append(t)
    # The organiser's risk per trade: a script's trades carry no stop-loss, so it's what each lost —
    # no more than the largest allowed % of the balance at its entry (realised profit included)
    opts = [o for o in ((game.restrict or {}).get('risk_options') or []) if o > 0]
    if opts:
        top = max(opts)
        for t in out:
            loss = -game_verify.pnl_of(t)
            bal = game.starting_balance + sum(game_verify.pnl_of(x) for x in out if x['exit_time'] <= t['entry_time'])
            if loss > 0 and loss / max(bal, 1e-9) * 100 > top * 1.02:
                raise game_verify.Rejected(f'A trade lost {loss / max(bal, 1e-9) * 100:.2f}% of the balance (the game allows {top:g}% a trade)')
    return out


@api_view(['POST'])
def game_algo(request, uid, token):
    """{code, trades: [{side, qty, entry, entry_time, exit, exit_time}]}: a player's run"""
    me, game, mine, err = _game_and_member(request, uid, token)
    if err:
        return err
    if game.kind != 'algo':
        return Response({'error': "This isn't an algo game"}, status=status.HTTP_400_BAD_REQUEST)
    if not is_player(mine):
        return Response({'error': "You're not playing in this game"}, status=status.HTTP_403_FORBIDDEN)
    if game.status != 'running':
        return Response({'error': "The game isn't running"}, status=status.HTTP_400_BAD_REQUEST)
    algo = (mine.live or {}).get('algo') if isinstance(mine.live, dict) else None
    algo = algo if isinstance(algo, dict) else {}
    tries = int(algo.get('tries') or 0)
    allowed = int((game.restrict or {}).get('algo_tries') or 1)
    if mine.done or tries >= allowed:
        return Response({'error': 'No runs left'}, status=status.HTTP_400_BAD_REQUEST)
    # One strategy, or up to the organiser's number of them (restrict.algo_scripts) trading together
    # in the one account: {scripts: [{code, language}]} (or {code, language})
    raw = request.data.get('scripts')
    if not isinstance(raw, list):
        raw = [{'code': request.data.get('code'), 'language': request.data.get('language')}]
    scripts = [{'code': str(x.get('code') or ''), 'language': str(x.get('language') or 'pine')[:12]} for x in raw if isinstance(x, dict)]
    most = int((game.restrict or {}).get('algo_scripts') or 1)
    if not scripts or any(not x['code'].strip() or len(x['code']) > MAX_CODE for x in scripts):
        return Response({'error': 'Send the strategy script'}, status=status.HTTP_400_BAD_REQUEST)
    if len(scripts) > most:
        return Response({'error': f"This game allows {most} strateg{'y' if most == 1 else 'ies'} per player"}, status=status.HTTP_400_BAD_REQUEST)
    code = scripts[0]['code']
    now = timezone.now()
    try:
        ledger = _ledger(game, request.data.get('trades'))
    except game_verify.Rejected as e:
        mine.disqualified = str(e)[:200]
        ledger = []
    except Exception:   # (the prices couldn't be read just now)
        return Response({'error': "The chart's prices are unavailable for a moment: try again"}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    tries += 1
    mine.ledger, mine.verified_bar = ledger, game.end_time
    mine.stats = game_verify.stats_from(game, ledger, game.end_time)
    mine.started_at = mine.started_at or now
    # (the latest run counts; out of runs: done)
    mine.live = {**(mine.live if isinstance(mine.live, dict) else {}),
                 'algo': {'code': code, 'language': scripts[0]['language'], 'scripts': scripts, 'tries': tries, 'at': int(now.timestamp()), 'verified': None,
                          'claimed': {'trades': len(ledger), 'net': round(sum(game_verify.pnl_of(t) for t in ledger), 2)}},
                 'trades': [{'side': t['side'], 'qty': t['qty'], 'entry': t['entry'], 'exit': t['exit'], 'pnl': round(game_verify.pnl_of(t), 2),
                             'entry_time': t['entry_time'], 'exit_time': t['exit_time'], 'how': 'algo'} for t in ledger[-50:]]}
    mine.done = tries >= allowed or bool(mine.disqualified)
    mine.save()
    # (everyone in it has used their runs: the game is over, whatever late joining allows)
    if game.status == 'running':
        players = [m for m in game.members.all() if is_player(m)]
        if players and all(m.done for m in players):
            game.status, game.finished_at = 'finished', now
            game.save(update_fields=['status', 'finished_at', 'updated_at'])
    return Response(game_json(game, me))


@api_view(['GET', 'POST'])
def game_algo_verify(request, uid, token):
    """The organiser: GET ?member=uid -> that player's script (to run it again); POST {member, trades,
    net} -> whether the run here matched the player's"""
    me, game, mine, err = _game_and_member(request, uid, token)
    if err:
        return err
    if not (perms_of(mine)['manage'] or game.owner_id == me.id):
        return Response({'error': 'Only the organiser checks the scripts'}, status=status.HTTP_403_FORBIDDEN)
    member_uid = request.GET.get('member') if request.method == 'GET' else request.data.get('member')
    target = game.members.filter(profile__uid=str(member_uid or '')).first()
    algo = (target.live or {}).get('algo') if target and isinstance(target.live, dict) else None
    if not algo:
        return Response({'error': 'No script from that player'}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'GET':
        return Response({'code': algo.get('code', ''), 'language': algo.get('language', 'pine'),
                         'scripts': algo.get('scripts') or [{'code': algo.get('code', ''), 'language': algo.get('language', 'pine')}], 'claimed': algo.get('claimed'), 'verified': algo.get('verified')})
    want = algo.get('claimed') or {}
    trades = int(request.data.get('trades') or 0)
    net = float(request.data.get('net') or 0)
    ok = trades == want.get('trades') and abs(net - float(want.get('net') or 0)) <= max(0.01, abs(net) * 1e-6)
    target.live = {**target.live, 'algo': {**algo, 'verified': ok, 'checked': {'trades': trades, 'net': round(net, 2)}}}
    if not ok and not target.disqualified:
        target.disqualified = "The script's trades didn't match when run again"
    target.save(update_fields=['live', 'disqualified', 'updated_at'])
    return Response({'verified': ok})
