"""Trading games: someone sets up a game (a symbol, a timeframe and the bar everyone starts on,
optionally a last bar and a time limit, a starting balance, how winners are decided), shares its
link or adds people, and starts it. Every player then trades the same chart from the same bar in
bar replay with the same balance, and their replay account's numbers come here as they trade
(`play`); the leaderboard ranks them, or their teams, by the game's scoring.

Roles: the owner (may also play), controllers (help run it and don't play; each one's
permissions are set separately), players and spectators.

Premium with the extras (core/urls.py _guard_extras). Every endpoint takes the caller's user id
in the path and needs one of their session keys.
"""
import secrets
from datetime import timedelta

from django.db.models import Q
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .auth import require_session
from .models import GameMember, TraderProfile, TradingGame

# How players are ranked: (label, higher is better)
SCORINGS = {
    'net_pnl': ('Most money made', True),
    'return_pct': ('Highest return %', True),
    'win_rate': ('Highest win rate', True),
    'profit_factor': ('Best profit factor', True),
    'risk_adjusted': ('Best profit per drawdown', True),
    'fewest_sl': ('Fewest stop-losses hit', False),
    'most_tp': ('Most take-profits hit', True),
    'fewest_losses': ('Fewest losing trades', False),
    'max_drawdown': ('Smallest drawdown', False),
    'best_trade': ('Biggest single win', True),
    'most_trades': ('Most trades', True),
}
TEAM_SCORINGS = ('average', 'sum', 'best')
CONTROLLER_PERMS = ('can_start', 'can_invite', 'can_remove', 'can_settings', 'can_teams')
ROLES = ('controller', 'player', 'spectator')
MAX_ADD = 50
MAX_MEMBERS = 300
GRACE = timedelta(seconds=30)    # reports arriving just after the end still count
STAT_KEYS = ('net', 'equity', 'trades', 'wins', 'losses', 'gross_win', 'gross_loss', 'max_dd', 'best', 'worst',
             'sl_hits', 'tp_hits', 'bar_time', 'open_pnl')


def display_name(p):
    return (p.name or '').strip() or (p.email or '').split('@')[0] or 'Trader'


def perms_of(m):
    """What a member may do in running the game"""
    if m is None:
        return {k: False for k in ('start', 'invite', 'remove', 'settings', 'teams', 'manage')}
    owner = m.role == 'owner'
    ctl = m.role == 'controller'
    p = {
        'start': owner or (ctl and m.can_start),
        'invite': owner or (ctl and m.can_invite),
        'remove': owner or (ctl and m.can_remove),
        'settings': owner or (ctl and m.can_settings),
        'teams': owner or (ctl and m.can_teams),
    }
    p['manage'] = owner or ctl
    return p


def is_player(m):
    return m is not None and (m.role == 'player' or (m.role == 'owner' and m.plays))


def finish_if_due(game):
    """A running game ends at its time limit (checked whenever it's looked at)"""
    if game.status == 'running' and game.ends_at and timezone.now() >= game.ends_at:
        game.status = 'finished'
        game.finished_at = game.ends_at
        game.save(update_fields=['status', 'finished_at', 'updated_at'])
        game.members.filter(done=False).update(done=True)


def _num(v, default=0.0):
    try:
        f = float(v)
        return f if f == f and abs(f) != float('inf') else default
    except (TypeError, ValueError):
        return default


def metric(game, s, key=None):
    """The value a player is ranked by, from their reported stats"""
    key = key or game.scoring
    trades, wins = _num(s.get('trades')), _num(s.get('wins'))
    net, gw, gl, dd = _num(s.get('net')), _num(s.get('gross_win')), _num(s.get('gross_loss')), _num(s.get('max_dd'))
    if key == 'net_pnl':
        return net
    if key == 'return_pct':
        return net / game.starting_balance * 100 if game.starting_balance else 0
    if key == 'win_rate':
        return wins / trades * 100 if trades else 0
    if key == 'profit_factor':
        return gw / gl if gl > 0 else (gw if gw > 0 else 0)
    if key == 'risk_adjusted':
        return net / max(dd, 1.0)
    if key == 'fewest_sl':
        return _num(s.get('sl_hits'))
    if key == 'most_tp':
        return _num(s.get('tp_hits'))
    if key == 'fewest_losses':
        return _num(s.get('losses'))
    if key == 'max_drawdown':
        return dd
    if key == 'best_trade':
        return _num(s.get('best'))
    if key == 'most_trades':
        return trades
    return net


def _sort_key(game, value, tie):
    hi = SCORINGS.get(game.scoring, ('', True))[1]
    thi = SCORINGS.get(game.tiebreak, ('', True))[1]
    return (-value if hi else value, -tie if thi else tie)


def leaderboard(game):
    """Players ranked (and teams, in a team game). Unranked: too few trades, disqualified, or not
    started yet."""
    rows = []
    for m in game.members.select_related('profile'):
        if not is_player(m):
            continue
        s = m.stats or {}
        trades = int(_num(s.get('trades')))
        reason = ''
        if m.disqualified:
            reason = m.disqualified
        elif not m.started_at:
            reason = 'Not started'
        elif trades < game.min_trades:
            reason = f'Needs {game.min_trades} trade{"s" if game.min_trades != 1 else ""}'
        rows.append({
            'uid': m.profile.uid, 'name': display_name(m.profile), 'team': m.team, 'stats': s,
            'score': round(metric(game, s), 4), 'tie': round(metric(game, s, game.tiebreak), 4),
            'ranked': not reason, 'reason': reason, 'done': m.done, 'playing': bool(m.started_at) and not m.done,
        })
    ranked = sorted([r for r in rows if r['ranked']], key=lambda r: _sort_key(game, r['score'], r['tie']))
    for i, r in enumerate(ranked):
        r['rank'] = i + 1
    players = ranked + [r for r in rows if not r['ranked']]
    teams = []
    if game.mode == 'team':
        by_team = {}
        for r in rows:
            by_team.setdefault(r['team'] or 'No team', []).append(r)
        hi = SCORINGS.get(game.scoring, ('', True))[1]
        for name, rs in by_team.items():
            counted = [r['score'] for r in rs if r['ranked']]
            if not counted:
                score = None
            elif game.team_scoring == 'sum':
                score = sum(counted)
            elif game.team_scoring == 'best':
                score = max(counted) if hi else min(counted)
            else:
                score = sum(counted) / len(counted)
            teams.append({'team': name, 'score': None if score is None else round(score, 4), 'players': len(rs), 'counted': len(counted),
                          'net': round(sum(_num(r['stats'].get('net')) for r in rs), 2)})
        scored = sorted([t for t in teams if t['score'] is not None], key=lambda t: -t['score'] if hi else t['score'])
        for i, t in enumerate(scored):
            t['rank'] = i + 1
        teams = scored + [t for t in teams if t['score'] is None]
    return players, teams


def member_json(m):
    return {
        'uid': m.profile.uid, 'name': display_name(m.profile), 'email': m.profile.email, 'role': m.role, 'plays': m.plays,
        'team': m.team, 'perms': {k: getattr(m, k) for k in CONTROLLER_PERMS}, 'started': bool(m.started_at), 'done': m.done,
        'disqualified': m.disqualified,
    }


def game_json(game, me):
    finish_if_due(game)
    mine = game.members.filter(profile=me).first() if me else None
    perms = perms_of(mine)
    players, teams = leaderboard(game)
    # Ranks hidden until the end (unless you run the game): you see only yourself
    hidden = game.hide_ranks and game.status != 'finished' and not perms['manage']
    if hidden:
        players = [p for p in players if p['uid'] == (me.uid if me else None)]
        teams = []
    return {
        'token': game.token, 'name': game.name, 'symbol': game.symbol, 'interval': game.interval, 'interval_label': game.interval_label,
        'start_time': game.start_time, 'end_time': game.end_time, 'duration_minutes': game.duration_minutes,
        'starting_balance': game.starting_balance, 'mode': game.mode, 'team_scoring': game.team_scoring,
        'scoring': game.scoring, 'scoring_label': SCORINGS.get(game.scoring, ('',))[0], 'tiebreak': game.tiebreak,
        'min_trades': game.min_trades, 'max_trades': game.max_trades, 'max_qty': game.max_qty, 'require_sl': game.require_sl,
        'hide_ranks': game.hide_ranks, 'ranks_hidden': hidden, 'late_join': game.late_join, 'link_access': game.link_access,
        'status': game.status, 'owner_name': display_name(game.owner), 'owner_uid': game.owner.uid,
        'started_at': game.started_at.isoformat() if game.started_at else None,
        'ends_at': game.ends_at.isoformat() if game.ends_at else None,
        'server_now': timezone.now().isoformat(),
        'members': [member_json(m) for m in game.members.select_related('profile').order_by('joined_at')] if perms['manage'] or not hidden else [],
        'member_count': game.members.count(),
        'me': ({'role': mine.role, 'plays': is_player(mine), 'team': mine.team, 'perms': perms, 'started': bool(mine.started_at),
                'done': mine.done, 'disqualified': mine.disqualified, 'stats': mine.stats} if mine else None),
        'leaderboard': players, 'teams': teams,
        'teams_list': sorted({m.team for m in game.members.all() if m.team}),
    }


def _clean_settings(data, game=None):
    """The rules from a create / edit request; (fields, error)"""
    out = {}
    if 'name' in data:
        out['name'] = str(data.get('name') or '').strip()[:120]
    for k in ('symbol', 'interval', 'interval_label'):
        if k in data:
            out[k] = str(data.get(k) or '').strip()[:40 if k == 'symbol' else 20]
    for k in ('start_time', 'end_time'):
        if k in data:
            v = data.get(k)
            out[k] = int(_num(v)) if v not in (None, '') else None
    if 'duration_minutes' in data:
        v = data.get('duration_minutes')
        out['duration_minutes'] = max(1, min(int(_num(v)), 7 * 24 * 60)) if v not in (None, '', 0, '0') else None
    if 'starting_balance' in data:
        out['starting_balance'] = max(100.0, min(_num(data.get('starting_balance'), 10000), 100_000_000.0))
    if 'mode' in data:
        out['mode'] = 'team' if data.get('mode') == 'team' else 'individual'
    if 'team_scoring' in data:
        out['team_scoring'] = data.get('team_scoring') if data.get('team_scoring') in TEAM_SCORINGS else 'average'
    for k in ('scoring', 'tiebreak'):
        if k in data:
            if data.get(k) not in SCORINGS:
                return None, f'Unknown {k}'
            out[k] = data.get(k)
    if 'min_trades' in data:
        out['min_trades'] = max(0, min(int(_num(data.get('min_trades'))), 1000))
    if 'max_trades' in data:
        v = data.get('max_trades')
        out['max_trades'] = max(1, min(int(_num(v)), 10000)) if v not in (None, '', 0, '0') else None
    if 'max_qty' in data:
        v = data.get('max_qty')
        out['max_qty'] = max(0.0, _num(v)) or None if v not in (None, '') else None
    for k in ('require_sl', 'hide_ranks', 'late_join'):
        if k in data:
            out[k] = bool(data.get(k))
    if 'link_access' in data:
        out['link_access'] = 'restricted' if data.get('link_access') == 'restricted' else 'join'
    st, en = out.get('start_time', game.start_time if game else None), out.get('end_time', game.end_time if game else None)
    if st is not None and en is not None and en <= st:
        return None, 'The last bar must be after the first one'
    if st is not None and st > timezone.now().timestamp() + 86400:
        return None, "The game can't start in the future"
    return out, None


@api_view(['GET', 'POST'])
def games(request, uid):
    """GET: the games this user runs or is in. POST: creates one (the rules; the creator owns it)"""
    me, denied = require_session(request, uid)
    if denied:
        return denied
    if request.method == 'GET':
        rows = []
        for m in GameMember.objects.filter(profile=me).select_related('game', 'game__owner').order_by('-game__created_at')[:100]:
            g = m.game
            finish_if_due(g)
            rows.append({'token': g.token, 'name': g.name, 'symbol': g.symbol, 'interval_label': g.interval_label or g.interval,
                         'status': g.status, 'mode': g.mode, 'role': m.role, 'owner_name': display_name(g.owner),
                         'members': g.members.count(), 'scoring_label': SCORINGS.get(g.scoring, ('',))[0],
                         'created_at': g.created_at.isoformat()})
        return Response({'games': rows, 'scorings': [{'id': k, 'label': v[0], 'higher': v[1]} for k, v in SCORINGS.items()]})

    fields, err = _clean_settings(request.data)
    if err:
        return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)
    if not fields.get('symbol') or not fields.get('interval') or fields.get('start_time') is None:
        return Response({'error': 'A symbol, a timeframe and a start bar are required'}, status=status.HTTP_400_BAD_REQUEST)
    fields['name'] = fields.get('name') or f"{fields['symbol']} trading game"
    game = TradingGame.objects.create(token=secrets.token_urlsafe(12)[:16], owner=me, **fields)
    GameMember.objects.create(game=game, profile=me, role='owner', plays=bool(request.data.get('owner_plays')))
    return Response(game_json(game, me), status=status.HTTP_201_CREATED)


def _game_and_member(request, uid, token):
    me, denied = require_session(request, uid)
    if denied:
        return None, None, None, denied
    game = TradingGame.objects.filter(token=token).select_related('owner').first()
    if not game:
        return me, None, None, Response({'error': 'This game was deleted or the link is wrong'}, status=status.HTTP_404_NOT_FOUND)
    return me, game, game.members.filter(profile=me).first(), None


@api_view(['GET', 'PATCH', 'DELETE'])
def game(request, uid, token):
    """GET: the game, its people and leaderboard. Someone not in it who opens its link joins as a
    player when the link allows it (and the game hasn't finished, or begun without late joining).
    PATCH: the rules (before it starts; the name and hiding ranks at any time). DELETE: the owner deletes it."""
    me, game, mine, err = _game_and_member(request, uid, token)
    if err:
        return err
    finish_if_due(game)
    if request.method == 'GET':
        if mine is None:
            if game.link_access != 'join':
                return Response({'error': 'Only people the organiser adds can join this game', 'name': game.name}, status=status.HTTP_403_FORBIDDEN)
            if game.status == 'finished':
                return Response({'error': 'This game has finished', 'name': game.name}, status=status.HTTP_403_FORBIDDEN)
            if game.status == 'running' and not game.late_join:
                return Response({'error': 'This game has already started', 'name': game.name}, status=status.HTTP_403_FORBIDDEN)
            if game.members.count() >= MAX_MEMBERS:
                return Response({'error': 'This game is full', 'name': game.name}, status=status.HTTP_403_FORBIDDEN)
            GameMember.objects.get_or_create(game=game, profile=me, defaults={'role': 'player'})
        return Response(game_json(game, me))

    if mine is None:
        return Response({'error': "You're not in this game"}, status=status.HTTP_403_FORBIDDEN)
    if request.method == 'DELETE':
        if mine.role != 'owner':
            return Response({'error': 'Only the organiser can delete the game'}, status=status.HTTP_403_FORBIDDEN)
        game.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    perms = perms_of(mine)
    if not perms['settings']:
        return Response({'error': "You can't change this game's rules"}, status=status.HTTP_403_FORBIDDEN)
    fields, e = _clean_settings(request.data, game)
    if e:
        return Response({'error': e}, status=status.HTTP_400_BAD_REQUEST)
    if game.status != 'lobby':
        fields = {k: v for k, v in fields.items() if k in ('name', 'hide_ranks', 'link_access', 'late_join')}
    if 'name' in fields and not fields['name']:
        fields.pop('name')
    for k, v in fields.items():
        setattr(game, k, v)
    if 'owner_plays' in request.data and mine.role == 'owner' and game.status == 'lobby':
        mine.plays = bool(request.data.get('owner_plays'))
        mine.save(update_fields=['plays', 'updated_at'])
    game.save()
    return Response(game_json(game, me))


@api_view(['POST'])
def game_start(request, uid, token):
    """Starts the game (its time limit counts from now), or ends it ({"action": "end"})"""
    me, game, mine, err = _game_and_member(request, uid, token)
    if err:
        return err
    if not perms_of(mine)['start']:
        return Response({'error': "You can't start or end this game"}, status=status.HTTP_403_FORBIDDEN)
    finish_if_due(game)
    now = timezone.now()
    if request.data.get('action') == 'end':
        if game.status != 'running':
            return Response({'error': "The game isn't running"}, status=status.HTTP_400_BAD_REQUEST)
        game.status, game.finished_at = 'finished', now
        game.save()
        game.members.filter(done=False).update(done=True)
        return Response(game_json(game, me))
    if game.status != 'lobby':
        return Response({'error': 'The game has already started'}, status=status.HTTP_400_BAD_REQUEST)
    if not any(is_player(m) for m in game.members.all()):
        return Response({'error': 'Add at least one player first'}, status=status.HTTP_400_BAD_REQUEST)
    game.status, game.started_at = 'running', now
    game.ends_at = now + timedelta(minutes=game.duration_minutes) if game.duration_minutes else None
    game.save()
    return Response(game_json(game, me))


@api_view(['POST'])
def game_members(request, uid, token):
    """Adds people by email: {people: ["a@b.com", …], role: "player" | "controller" | "spectator", team?}"""
    me, game, mine, err = _game_and_member(request, uid, token)
    if err:
        return err
    if not perms_of(mine)['invite']:
        return Response({'error': "You can't add people to this game"}, status=status.HTTP_403_FORBIDDEN)
    role = request.data.get('role') if request.data.get('role') in ROLES else 'player'
    if role == 'controller' and mine.role != 'owner':
        return Response({'error': 'Only the organiser can add controllers'}, status=status.HTTP_403_FORBIDDEN)
    people = request.data.get('people') if isinstance(request.data.get('people'), list) else []
    team = str(request.data.get('team') or '').strip()[:40] if game.mode == 'team' else ''
    added, errors = [], []
    for q in [str(p).strip() for p in people if str(p).strip()][:MAX_ADD]:
        p = TraderProfile.objects.filter(Q(email__iexact=q) | Q(uid=q)).first()
        if not p:
            errors.append({'query': q, 'error': 'No account with that email'})
            continue
        if game.members.count() >= MAX_MEMBERS:
            errors.append({'query': q, 'error': 'The game is full'})
            continue
        m, created = GameMember.objects.get_or_create(game=game, profile=p, defaults={'role': role, 'team': team})
        if not created:
            errors.append({'query': q, 'error': 'Already in the game'})
            continue
        added.append(display_name(p))
    return Response({'added': added, 'errors': errors, 'game': game_json(game, me)})


@api_view(['PATCH', 'DELETE'])
def game_member(request, uid, token, member_uid):
    """PATCH: someone's role, team, or (a controller's) permissions. DELETE: removes them (anyone
    may leave a game themselves; the owner can't)."""
    me, game, mine, err = _game_and_member(request, uid, token)
    if err:
        return err
    target = game.members.filter(profile__uid=member_uid).select_related('profile').first()
    if not mine or not target:
        return Response({'error': 'Not in this game'}, status=status.HTTP_404_NOT_FOUND)
    perms = perms_of(mine)
    if request.method == 'DELETE':
        if target.role == 'owner':
            return Response({'error': "The organiser can't be removed"}, status=status.HTTP_400_BAD_REQUEST)
        if target.id != mine.id and not perms['remove']:
            return Response({'error': "You can't remove people"}, status=status.HTTP_403_FORBIDDEN)
        if target.role == 'controller' and target.id != mine.id and mine.role != 'owner':
            return Response({'error': 'Only the organiser can remove a controller'}, status=status.HTTP_403_FORBIDDEN)
        target.delete()
        return Response(game_json(game, me))

    data = request.data
    changed = []
    if 'team' in data:
        if not perms['teams']:
            return Response({'error': "You can't change teams"}, status=status.HTTP_403_FORBIDDEN)
        target.team = str(data.get('team') or '').strip()[:40]
        changed.append('team')
    if 'role' in data and target.role != 'owner':
        new = data.get('role')
        if new not in ROLES:
            return Response({'error': 'Unknown role'}, status=status.HTTP_400_BAD_REQUEST)
        if (new == 'controller' or target.role == 'controller') and mine.role != 'owner':
            return Response({'error': 'Only the organiser can make or unmake controllers'}, status=status.HTTP_403_FORBIDDEN)
        if not perms['invite'] and not perms['remove']:
            return Response({'error': "You can't change roles"}, status=status.HTTP_403_FORBIDDEN)
        if game.status != 'lobby' and (new == 'player') != (target.role == 'player') and target.started_at:
            return Response({'error': "Someone who has started playing stays a player"}, status=status.HTTP_400_BAD_REQUEST)
        target.role = new
        changed.append('role')
    if isinstance(data.get('perms'), dict):
        if mine.role != 'owner':
            return Response({'error': "Only the organiser sets controllers' permissions"}, status=status.HTTP_403_FORBIDDEN)
        for k in CONTROLLER_PERMS:
            if k in data['perms']:
                setattr(target, k, bool(data['perms'][k]))
                changed.append(k)
    if 'disqualified' in data:
        if not perms['remove']:
            return Response({'error': "You can't disqualify players"}, status=status.HTTP_403_FORBIDDEN)
        target.disqualified = str(data.get('disqualified') or '')[:200]
        changed.append('disqualified')
    if changed:
        target.save(update_fields=list(set(changed)) + ['updated_at'])
    return Response(game_json(game, me))


@api_view(['POST'])
def game_play(request, uid, token):
    """A player's progress: {stats: {...}, done?: bool, violation?: "…"}. The first report marks
    them as started (refused once the game has finished, or if it began and late joining is off)."""
    me, game, mine, err = _game_and_member(request, uid, token)
    if err:
        return err
    finish_if_due(game)
    if not is_player(mine):
        return Response({'error': "You're not playing in this game"}, status=status.HTTP_403_FORBIDDEN)
    now = timezone.now()
    if game.status == 'lobby':
        return Response({'error': "The game hasn't started yet"}, status=status.HTTP_400_BAD_REQUEST)
    late = game.status == 'finished' and not (game.finished_at and now <= game.finished_at + GRACE)
    if late or (mine.done and mine.started_at):
        return Response({'error': 'Your game is over', 'game': game_json(game, me)}, status=status.HTTP_409_CONFLICT)
    s = request.data.get('stats') if isinstance(request.data.get('stats'), dict) else {}
    mine.stats = {k: round(_num(s.get(k)), 4) for k in STAT_KEYS if k in s}
    if not mine.started_at:
        mine.started_at = now
    if game.max_trades and _num(s.get('trades')) > game.max_trades and not mine.disqualified:
        mine.disqualified = f'More than {game.max_trades} trades'
    v = str(request.data.get('violation') or '').strip()[:200]
    if v and not mine.disqualified:
        mine.disqualified = v
    # Past the game's last bar, or they said they're done
    if request.data.get('done') or (game.end_time and _num(s.get('bar_time')) >= game.end_time):
        mine.done = True
    mine.save()
    # Everyone who started has finished, and nobody's left to start: the game is over
    if game.status == 'running' and not game.late_join:
        players = [m for m in game.members.all() if is_player(m)]
        if players and all(m.done for m in players):
            game.status, game.finished_at = 'finished', now
            game.save(update_fields=['status', 'finished_at', 'updated_at'])
    return Response(game_json(game, me))
