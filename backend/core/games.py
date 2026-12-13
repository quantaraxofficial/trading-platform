"""Trading games: someone sets up a game (a symbol, a timeframe and the bar everyone starts on,
optionally a last bar and a time limit, a starting balance, how winners are decided), shares its
link or adds people, and starts it. Every player then trades the same chart from the same bar in
bar replay with the same balance, and their replay account's numbers come here as they trade
(`play`); the leaderboard ranks them, or their teams, by the game's scoring.

Roles: the owner (may also play), admins (run everything but can't delete the game), editors
(settings, rules, teams), controllers (help run it and don't play; each one's
permissions are set separately), players and spectators.

Premium with the extras (core/urls.py _guard_extras). Every endpoint takes the caller's user id
in the path and needs one of their session keys.
"""
import bisect
import re
import secrets
from datetime import datetime, timedelta

from django.db.models import Q
from django.db.models.signals import pre_delete
from django.dispatch import receiver
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .auth import require_session
from . import game_verify
from .models import CollabMember, CollabMessage, CollabRoom, GameMember, TraderProfile, TradingGame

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
    # (prediction games)
    'right_direction': ('Right direction', True),
    'closest_price': ('Closest to the price', False),
}
PREDICT_SCORINGS = ('right_direction', 'closest_price')
# What a race can be to (the first N players to reach the target win)
RACE_METRICS = ('net_pnl', 'return_pct', 'most_tp', 'best_trade', 'most_trades', 'win_rate', 'profit_factor')
TEAM_SCORINGS = ('average', 'sum', 'best')
# Features the organiser can switch off for the players while they play
RESTRICTABLE = ('indicators', 'drawings', 'pine', 'timeframe', 'settings', 'alerts')
HEX = re.compile(r'^#[0-9a-fA-F]{6}$')


# The parts of the chart an organiser can set one by one (lib/gameLook.ts LOOK_PARTS): colours,
# then switches, numbers and choices
LOOK_COLORS = ('background', 'gridVert', 'gridHorz', 'crosshair', 'text', 'lines', 'watermarkColor',
               'upColor', 'downColor', 'borderUpColor', 'borderDownColor', 'wickUpColor', 'wickDownColor')
LOOK_BOOLS = ('vertGrid', 'horzGrid', 'countdown', 'symbolName', 'symbolValue', 'symbolLine', 'indicatorsName', 'indicatorsValue', 'dayOfWeek')
LOOK_NUMBERS = {'fontSize': (8, 40), 'marginTop': (0, 80), 'marginBottom': (0, 80), 'marginRight': (0, 200)}
LOOK_CHOICES = {'scalesPlacement': ('Auto', 'Stack on the left', 'Stack on the right'), 'timeFormat': ('24-hours', '12-hours')}
COLOR = re.compile(r'^(#[0-9a-fA-F]{3,8}|rgba?\([\d\s.,%]{5,40}\))$')
THEME_ID = re.compile(r'^[a-z0-9-]{1,40}$')


def clean_look(v):
    """The game chart's look: {theme: "" | "light" | "dark" | a site theme's id, up, down,
    background, grid, clean, hide_dates, canvas: {part: value}}"""
    v = v if isinstance(v, dict) else {}
    t = v.get('theme')
    out = {'theme': t if isinstance(t, str) and THEME_ID.match(t) else ''}
    for k in ('up', 'down', 'background'):
        if isinstance(v.get(k), str) and HEX.match(v[k]):
            out[k] = v[k]
    for k in ('grid', 'clean', 'hide_dates'):
        if k in v:
            out[k] = bool(v[k])
    c = v.get('canvas') if isinstance(v.get('canvas'), dict) else {}
    canvas = {}
    for k in LOOK_COLORS:
        if isinstance(c.get(k), str) and COLOR.match(c[k].strip()):
            canvas[k] = c[k].strip()
    for k in LOOK_BOOLS:
        if isinstance(c.get(k), bool):
            canvas[k] = c[k]
    for k, (lo, hi) in LOOK_NUMBERS.items():
        if isinstance(c.get(k), (int, float)) and not isinstance(c.get(k), bool):
            canvas[k] = max(lo, min(hi, c[k]))
    for k, ok in LOOK_CHOICES.items():
        if c.get(k) in ok:
            canvas[k] = c[k]
    if canvas:
        out['canvas'] = canvas
    return out
# The parts of a game its preview can show (the organiser picks; on unless said otherwise). The
# dates are off by default: knowing the period lets someone look up what happened next.
PREVIEW_PARTS = {'description': True, 'prize': True, 'organiser': True, 'chart': True, 'dates': False, 'time_limit': True,
                 'balance': True, 'scoring': True, 'limits': True, 'mode': True, 'players': True, 'player_names': False}
CONTROLLER_PERMS = ('can_start', 'can_invite', 'can_remove', 'can_settings', 'can_teams')
ROLES = ('admin', 'controller', 'editor', 'player', 'spectator')
# Roles only the organiser hands out or takes back (an admin runs everything else)
BOSS_ROLES = ('owner', 'admin')
MAX_ADD = 50
MAX_MEMBERS = 300
GRACE = timedelta(seconds=30)    # reports arriving just after the end still count
STAT_KEYS = ('net', 'equity', 'trades', 'wins', 'losses', 'gross_win', 'gross_loss', 'max_dd', 'best', 'worst',
             'sl_hits', 'tp_hits', 'bar_time', 'open_pnl', 'open_positions')
LOG_FIELDS = {'symbol': str, 'side': str, 'qty': float, 'entry': float, 'exit': float, 'pnl': float, 'sl': float, 'tp': float,
              'entry_time': float, 'exit_time': float, 'how': str}
MAX_LOG, MAX_POSITIONS = 15, 10


def _clean_rows(rows, limit):
    """A player's recent trades / open positions, for the organiser's live view: known fields only"""
    out = []
    for r in (rows if isinstance(rows, list) else [])[:limit]:
        if not isinstance(r, dict):
            continue
        row = {}
        for k, t in LOG_FIELDS.items():
            v = r.get(k)
            if v is None:
                continue
            row[k] = str(v)[:20] if t is str else round(_num(v), 6)
        out.append(row)
    return out


def display_name(p):
    return (p.name or '').strip() or (p.email or '').split('@')[0] or 'Trader'


def perms_of(m):
    """What a member may do in running the game"""
    if m is None:
        return {k: False for k in ('start', 'invite', 'remove', 'settings', 'teams', 'manage', 'watch')}
    # admin: everything the organiser does except deleting the game and handing out admin;
    # controller: what the organiser ticks for each one; editor and viewer: what the game's Roles
    # settings give the role (restrict.role_perms)
    owner = m.role in BOSS_ROLES
    ctl = m.role == 'controller'
    rp = _role_perms_for(m.game, m.role) if m.role in ('editor', 'spectator') else {}
    p = {k: owner or (ctl and getattr(m, f'can_{k}')) or bool(rp.get(k)) for k in ('start', 'invite', 'remove', 'settings', 'teams')}
    p['manage'] = owner or ctl or m.role == 'editor'
    p['watch'] = owner or ctl or bool(rp.get('watch'))   # the live view of the players
    return p


# What the editor and viewer roles may do unless the organiser says otherwise (Rules → Roles)
ROLE_DEFAULTS = {'editor': {'settings': True, 'teams': True, 'watch': True},
                 'spectator': {'watch': False}}
ROLE_KEYS = {'editor': ('start', 'invite', 'remove', 'settings', 'teams', 'watch'), 'spectator': ('watch',),
             'controller': ('start', 'invite', 'remove', 'settings', 'teams')}


def _role_perms_for(game, role):
    return {**ROLE_DEFAULTS.get(role, {}), **(((game.restrict or {}).get('role_perms') or {}).get(role) or {})}


def is_player(m):
    return m is not None and (m.role == 'player' or (m.role == 'owner' and m.plays))


def finish_if_due(game):
    """A running game ends at its time limit (checked whenever it's looked at)"""
    if game.status == 'running' and game.ends_at and timezone.now() >= game.ends_at:
        game.status = 'finished'
        game.finished_at = game.ends_at
        game.save(update_fields=['status', 'finished_at', 'updated_at'])
        game.members.filter(done=False).update(done=True)
        settle_predictions(game)


def settle_predictions(game):
    """A prediction game's calls against the real bars: the price at the last bar shown (start_time)
    and at the end of the horizon; right direction, and how far a target price was off"""
    if game.kind != 'predict' or not game.horizon_minutes:
        return
    kind, n = game_verify.parse_interval(game.interval)
    span = game_verify._span(kind, n)
    try:
        first = game_verify.bar_at(game.symbol, game.interval, game.start_time)
        last = game_verify.bar_at(game.symbol, game.interval, game.start_time + game.horizon_minutes * 60 - span)
    except Exception:
        return
    if not first or not last:
        return
    p0, p1 = float(first[4]), float(last[4])
    move = p1 - p0
    for m in game.members.filter(prediction__isnull=False):
        pr = m.prediction or {}
        up = pr.get('direction') == 'up'
        correct = 1 if (move > 0 and up) or (move < 0 and not up) else 0
        target = pr.get('target')
        m.stats = {**(m.stats or {}), 'trades': 1, 'correct': correct, 'from': p0, 'to': p1, 'move': round(move, 6),
                   'direction': pr.get('direction'), 'target': target,
                   'error': round(abs(float(target) - p1), 6) if isinstance(target, (int, float)) else None}
        m.save(update_fields=['stats', 'updated_at'])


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
    if key == 'right_direction':
        return _num(s.get('correct'))
    if key == 'closest_price':
        return _num(s.get('error'), 1e12) if s.get('error') is not None else 1e12
    return net


def criteria_of(game):
    """What decides the winner, in order, with weights (old games: their scoring and tie-breaker)"""
    out = []
    for c in game.criteria or []:
        if isinstance(c, dict) and c.get('id') in SCORINGS and c['id'] not in [x['id'] for x in out]:
            out.append({'id': c['id'], 'weight': max(0.0, min(_num(c.get('weight'), 1), 100.0)) or 1.0})
    if not out:
        out = [{'id': game.scoring, 'weight': 1.0}]
        if game.tiebreak and game.tiebreak != game.scoring:
            out.append({'id': game.tiebreak, 'weight': 1.0})
    return out


def _points(game, rows, crit):
    """Weighted points (0-100): on each criterion a player gets 100 for the best value among the
    ranked players, 0 for the worst, in proportion between; the total is the weighted average"""
    total_w = sum(c['weight'] for c in crit) or 1
    for r in rows:
        r['points'] = 0.0
    for c in crit:
        hi = SCORINGS[c['id']][1]
        vals = [r['values'][c['id']] for r in rows]
        lo_v, hi_v = min(vals), max(vals)
        for r in rows:
            v = r['values'][c['id']]
            share = 1.0 if hi_v == lo_v else (v - lo_v) / (hi_v - lo_v)
            r['points'] += (share if hi else 1 - share) * 100 * c['weight'] / total_w
    for r in rows:
        r['points'] = round(r['points'], 2)


def _paced(game, mine, now, bar_time):
    """A simulated live game plays at real speed: a player is no further into it than the time since
    they started (a bar or two over, for the page's lag)"""
    if not (game.restrict or {}).get('sim') and not any(isinstance(c, dict) and c.get('sim') for c in (game.charts or [])) or bar_time is None:
        return bar_time
    span = game_verify._span(*game_verify.parse_interval(game.interval))
    since = (now - mine.started_at).total_seconds() if mine.started_at else 0
    return min(game_verify._secs(bar_time), game.start_time + since + 2 * span)


def _took(game, m):
    if not m.started_at:
        return None
    if game.race:
        end = m.goal_at
    elif m.done:
        end = m.updated_at
    else:
        end = game.finished_at if game.status == 'finished' and game.finished_at else timezone.now()
    return round(max((end - m.started_at).total_seconds(), 0), 1) if end else None


RACE_TIE_S = 2   # race: reaching the goal this close together counts as the same moment


def _public_live(live):
    """A player's live data for the board: an algo player's script stays out (only the organiser gets
    it, through algo-verify/)"""
    live = dict(live or {})
    if isinstance(live.get('algo'), dict):
        live['algo'] = {k: v for k, v in live['algo'].items() if k != 'code'}
    return live


def leaderboard(game):
    """Players ranked (and teams, in a team game). Unranked: too few trades, disqualified, or not
    started yet."""
    crit = criteria_of(game)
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
        elif game.kind == 'algo' and not (m.live or {}).get('algo'):
            reason = 'No strategy run yet'
        elif game.kind == 'predict' and not m.prediction:
            reason = 'No prediction yet'
        elif game.kind == 'predict' and game.status != 'finished':
            reason = 'Revealed at the end'
        elif trades < game.min_trades:
            reason = f'Needs {game.min_trades} trade{"s" if game.min_trades != 1 else ""}'
        elif game.race and not m.goal_at:
            reason = 'Goal not reached yet' if game.status != 'finished' else 'Didn\'t reach the goal'
        rows.append({
            'uid': m.profile.uid, 'name': display_name(m.profile), 'team': m.team, 'stats': s,
            'username': m.profile.username or None,   # (their public profile, /u/<username>, when they have one)
            'values': {c['id']: round(metric(game, s, c['id']), 4) for c in crit},
            'ranked': not reason, 'reason': reason, 'done': m.done, 'playing': bool(m.started_at) and not m.done,
            'updated_at': m.updated_at.isoformat() if m.started_at else None,
            'live': _public_live(m.live), 'goal_at': m.goal_at.isoformat() if m.goal_at else None,
            # (how long they took, from their own start: to the goal in a race, else the time they played)
            'took_s': _took(game, m),
        })
    ranked = [r for r in rows if r['ranked']]
    if game.race:
        # (a race: who got there first. Players reaching it at the same moment — within RACE_TIE_S, the
        # reports come every few seconds — rank by fewer trades, then by less time from their own start)
        ranked.sort(key=lambda r: r['goal_at'])
        groups, out = [], []
        for r in ranked:
            at = datetime.fromisoformat(r['goal_at']).timestamp()
            if groups and at - groups[-1][0] <= RACE_TIE_S:
                groups[-1][1].append(r)
            else:
                groups.append((at, [r]))
        for _, g in groups:
            out += sorted(g, key=lambda r: (int(_num(r['stats'].get('trades'))), r['took_s'] if r['took_s'] is not None else 1e12))
        ranked = out
        for r in rows:
            r['score'] = round(metric(game, r['stats'], game.race['metric']), 4)
    elif game.combine == 'points' and len(crit) > 1:
        _points(game, ranked, crit)
        ranked.sort(key=lambda r: -r['points'])
        for r in rows:
            r['score'] = r.get('points', 0.0)
    else:
        ranked.sort(key=lambda r: tuple(-r['values'][c['id']] if SCORINGS[c['id']][1] else r['values'][c['id']] for c in crit))
        for r in rows:
            r['score'] = r['values'][crit[0]['id']]
    for i, r in enumerate(ranked):
        r['rank'] = i + 1
    players = ranked + [r for r in rows if not r['ranked']]
    teams = []
    if game.mode == 'team':
        by_team = {}
        for r in rows:
            by_team.setdefault(r['team'] or 'No team', []).append(r)
        hi = True if game.combine == 'points' and len(crit) > 1 else SCORINGS[crit[0]['id']][1]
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


RACE_UNITS = {'net_pnl': ('$', ''), 'return_pct': ('', '%'), 'win_rate': ('', '%'), 'best_trade': ('$', '')}
RACE_NAMES = {'net_pnl': 'profit', 'return_pct': 'return', 'most_tp': 'take-profits hit', 'best_trade': 'single win',
              'most_trades': 'trades', 'win_rate': 'win rate', 'profit_factor': 'profit factor'}


def scoring_label(game):
    if game.race:
        pre, post = RACE_UNITS.get(game.race['metric'], ('', ''))
        n = game.race.get('winners', 1)
        return f"First {'player' if n == 1 else f'{n} players'} to reach {pre}{game.race['target']:g}{post} {RACE_NAMES.get(game.race['metric'], '')}"
    crit = criteria_of(game)
    names = [SCORINGS[c['id']][0] for c in crit]
    if len(crit) == 1:
        return names[0]
    if game.combine == 'points':
        return 'Points: ' + ', '.join(f"{n} ×{c['weight']:g}" for n, c in zip(names, crit))
    return ' → '.join(names)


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
    # Open positions and recent trades: for whoever runs the game, each player's own, and everyone's
    # to everyone in it when the organiser lets players see each other's progress (not while ranks are hidden)
    if not perms['manage'] and not perms['watch'] and not (game.players_see_live and not hidden):
        for p in players:
            if p['uid'] != (me.uid if me else None):
                p['live'] = {}
    return {
        'token': game.token, 'name': game.name, 'description': game.description, 'prize': game.prize, 'preview_parts': preview_parts(game),
        'look': clean_look(game.look), 'restrict': clean_restrict(game.restrict), 'symbol': game.symbol, 'interval': game.interval, 'interval_label': game.interval_label, 'charts': charts_json(game),
        'start_time': game.start_time, 'end_time': game.end_time, 'duration_minutes': game.duration_minutes,
        'starting_balance': game.starting_balance, 'mode': game.mode, 'team_scoring': game.team_scoring,
        'scoring': game.scoring, 'scoring_label': scoring_label(game), 'tiebreak': game.tiebreak,
        'criteria': criteria_of(game), 'combine': 'points' if game.combine == 'points' and len(criteria_of(game)) > 1 else 'priority',
        'score_kind': 'points' if game.combine == 'points' and len(criteria_of(game)) > 1 else criteria_of(game)[0]['id'],
        'min_trades': game.min_trades, 'max_trades': game.max_trades, 'max_qty': game.max_qty, 'require_sl': game.require_sl,
        'hide_ranks': game.hide_ranks, 'ranks_hidden': hidden, 'players_see_live': game.players_see_live,
        'kind': game.kind, 'horizon_minutes': game.horizon_minutes, 'race': game.race or {}, 'allowed_intervals': game.allowed_intervals or [], 'late_join': game.late_join, 'link_access': game.link_access,
        'status': game.status, 'owner_name': display_name(game.owner), 'owner_uid': game.owner.uid,
        'started_at': game.started_at.isoformat() if game.started_at else None,
        'ends_at': game.ends_at.isoformat() if game.ends_at else None,
        'server_now': timezone.now().isoformat(),
        'members': [member_json(m) for m in game.members.select_related('profile').order_by('joined_at')] if perms['manage'] or not hidden else [],
        'member_count': game.members.count(),
        'me': ({'role': mine.role, 'plays': is_player(mine), 'team': mine.team, 'perms': perms, 'started': bool(mine.started_at),
                'done': mine.done, 'disqualified': mine.disqualified, 'stats': mine.stats, 'prediction': mine.prediction} if mine else None),
        'leaderboard': players, 'teams': teams,
        'teams_list': sorted({m.team for m in game.members.all() if m.team}),
        'lobby': lobby_json(game, perms['manage']),
        # (your team's room, if it has one: only the team's players see it)
        'team_room': (game.team_rooms or {}).get(mine.team) if mine and is_player(mine) and mine.team and game.mode == 'team' else None,
    }


# ---------------------------------------------------------------- a team's own room

def _sync_team_room(game, team, room, opener=None):
    """The room's members are the team's players: added when they join the team, taken out when
    they leave it (the room's owner stays, as the collab needs one)"""
    from .collab import display_name, notify_room
    players = {m.profile_id: m.profile for m in game.members.select_related('profile') if is_player(m) and m.team == team}
    have = {m.profile_id: m for m in room.members.all()}
    for pid, prof in players.items():
        if pid not in have:
            CollabMember.objects.create(room=room, profile=prof, role='editor', can_invite=False, invited_by=opener)
            CollabMessage.objects.create(room=room, kind='system', text=f"{display_name(prof)} joined the team")
    gone = [m for pid, m in have.items() if pid not in players and m.role != 'owner']
    for m in gone:
        m.delete()
    if gone:
        notify_room(room, {"type": "access.changed"})


@api_view(['POST'])
def game_team_room(request, uid, token):
    """POST: your team's room (a private collab chart with its group chat and voice, on the game's
    chart), made the first time someone on the team asks; returns its token."""
    me, game, mine, err = _game_and_member(request, uid, token)
    if err:
        return err
    from .collab import display_name
    if game.mode != 'team' or not is_player(mine) or not mine.team:
        return Response({'error': 'Only players in a team game have a team room'}, status=status.HTTP_403_FORBIDDEN)
    rooms = dict(game.team_rooms or {})
    room = CollabRoom.objects.filter(token=rooms.get(mine.team), active=True).first() if rooms.get(mine.team) else None
    if room is None:
        room = CollabRoom.objects.create(
            token=secrets.token_urlsafe(16)[:22], owner=me, name=f"{game.name} · {mine.team}"[:120],
            symbol=game.symbol, interval=game.interval, link_access='restricted', allow_requests=False)
        CollabMember.objects.create(room=room, profile=me, role='owner', last_seen=timezone.now())
        CollabMessage.objects.create(room=room, kind='system', text=f"{display_name(me)} opened team {mine.team}'s room for {game.name}")
        rooms[mine.team] = room.token
        game.team_rooms = rooms
        game.save(update_fields=['team_rooms'])
    _sync_team_room(game, mine.team, room, me)
    return Response({'token': room.token})


def sync_team_rooms(game):
    """After a team change or someone leaving: each team room's members again"""
    for team, tok in (game.team_rooms or {}).items():
        room = CollabRoom.objects.filter(token=tok, active=True).first()
        if room:
            _sync_team_room(game, team, room)


def delete_game(game):
    game.delete()


@receiver(pre_delete, sender=TradingGame)
def _game_deleted(sender, instance, **kwargs):
    """Everything of a game goes with it (also deleted from Django admin, or with its organiser):
    the members (cascade), the teams' rooms with their chat, files and voice, and the live states
    kept for watching"""
    from .collab import notify_room
    from . import game_watch
    for tok in (instance.team_rooms or {}).values():
        room = CollabRoom.objects.filter(token=tok).first()
        if room:
            try:
                notify_room(room, {"type": "room.ended"})
            except Exception:
                pass
            room.delete()
    for k in [k for k in list(game_watch.LATEST) if k[0] == instance.id]:
        game_watch.LATEST.pop(k, None)
    from . import game_camera
    game_camera.delete_game_files(instance)


def _clean_settings(data, game=None):
    """The rules from a create / edit request; (fields, error)"""
    out = {}
    if 'name' in data:
        out['name'] = str(data.get('name') or '').strip()[:120]
    if 'description' in data:
        out['description'] = str(data.get('description') or '').strip()[:5000]
    if 'prize' in data:
        out['prize'] = str(data.get('prize') or '').strip()[:300]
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
    if 'criteria' in data:
        raw = data.get('criteria') if isinstance(data.get('criteria'), list) else []
        crit = []
        for c in raw:
            cid = c.get('id') if isinstance(c, dict) else c
            if cid not in SCORINGS:
                return None, f'Unknown winner criterion {cid}'
            if cid not in [x['id'] for x in crit]:
                crit.append({'id': cid, 'weight': max(0.1, min(_num(c.get('weight') if isinstance(c, dict) else 1, 1), 100.0))})
        if not crit:
            return None, 'Pick at least one thing that decides the winner'
        out['criteria'] = crit
        out['scoring'] = crit[0]['id']
        out['tiebreak'] = crit[1]['id'] if len(crit) > 1 else crit[0]['id']
    if 'combine' in data:
        out['combine'] = 'points' if data.get('combine') == 'points' else 'priority'
    if 'min_trades' in data:
        out['min_trades'] = max(0, min(int(_num(data.get('min_trades'))), 1000))
    if 'max_trades' in data:
        v = data.get('max_trades')
        out['max_trades'] = max(1, min(int(_num(v)), 10000)) if v not in (None, '', 0, '0') else None
    if 'max_qty' in data:
        v = data.get('max_qty')
        out['max_qty'] = max(0.0, _num(v)) or None if v not in (None, '') else None
    if 'kind' in data:
        out['kind'] = data.get('kind') if data.get('kind') in ('predict', 'algo', 'live') else 'trade'
    if 'race' in data:
        out['race'] = clean_race(data.get('race'))
    if 'horizon_minutes' in data:
        v = data.get('horizon_minutes')
        out['horizon_minutes'] = max(1, min(int(_num(v)), 60 * 24 * 90)) if v not in (None, '', 0, '0') else None
    if 'allowed_intervals' in data:
        v = data.get('allowed_intervals') if isinstance(data.get('allowed_intervals'), list) else []
        out['allowed_intervals'] = [str(x)[:20] for x in v if str(x).strip()][:30]
    for k in ('require_sl', 'hide_ranks', 'late_join', 'players_see_live'):
        if k in data:
            out[k] = bool(data.get(k))
    if 'look' in data:
        out['look'] = clean_look(data.get('look'))
    if 'restrict' in data:
        r = data.get('restrict') if isinstance(data.get('restrict'), dict) else {}
        out['restrict'] = clean_restrict(r)
    if isinstance(data.get('preview_parts'), dict):
        out['preview_parts'] = {k: bool(data['preview_parts'].get(k, d)) for k, d in PREVIEW_PARTS.items()}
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
                         'members': g.members.count(), 'scoring_label': scoring_label(g),
                         'created_at': g.created_at.isoformat()})
        return Response({'games': rows, 'scorings': [{'id': k, 'label': v[0], 'higher': v[1]} for k, v in SCORINGS.items()]})

    fields, err = _clean_settings(request.data)
    if err:
        return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)
    # The organiser's own candles (uploaded or made from a description) instead of a market's
    custom = None
    ticks = None
    if request.data.get('custom_ticks') is not None:
        ticks, err = clean_ticks(request.data.get('custom_ticks'))
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)
        request.data['custom_bars'] = bars_from_ticks(ticks, fields.get('interval') or '1min')
        # (played like the live market, at real speed)
        fields['restrict'] = {**(fields.get('restrict') or {}), 'sim': True, 'replay_live': True}
    if request.data.get('custom_bars') is not None:
        custom, err = clean_custom_bars(request.data.get('custom_bars'), fields.get('interval'))
        if err:
            return Response({'error': err}, status=status.HTTP_400_BAD_REQUEST)
        fields['symbol'] = game_verify.CUSTOM_PREFIX + 'NEW'
        span = game_verify._span(*game_verify.parse_interval(fields['interval']))
        if fields.get('start_time') is not None:
            fields['start_time'] -= fields['start_time'] % span
        if fields.get('start_time') is None or not any(b[0] == fields['start_time'] for b in custom):
            # (the start bar: one of its candles; else a third of the way in)
            fields['start_time'] = custom[len(custom) // 3][0]
        fields['end_time'] = None if fields.get('end_time') is None or fields['end_time'] > custom[-1][0] else fields['end_time']
    if fields.get('kind') == 'live' and request.data.get('custom_bars') is not None:
        return Response({'error': "A live-market game is played on a real market's chart, not your own candles"}, status=status.HTTP_400_BAD_REQUEST)
    if fields.get('kind') == 'algo' and not fields.get('end_time'):
        return Response({'error': 'An algo game needs its last bar: the scripts run from the first bar to it'}, status=status.HTTP_400_BAD_REQUEST)
    if not fields.get('symbol') or not fields.get('interval') or fields.get('start_time') is None:
        return Response({'error': 'A symbol, a timeframe and a start bar are required'}, status=status.HTTP_400_BAD_REQUEST)
    # Only charts whose prices the server keeps: it checks every trade against them
    if not game_verify.verifiable(fields['symbol'], fields['interval']):
        return Response({'error': 'Games can be played on gold, silver, EUR/USD, GBP/USD, USD/JPY, USD/CHF, USD/CAD, AUD/USD, NIFTY 50 and BANK NIFTY '
                                  '(the charts whose prices the site keeps, so every trade can be checked). Open one of them first.'},
                        status=status.HTTP_400_BAD_REQUEST)
    # More charts: real markets or the organiser's own candles; players pick one (or trade several,
    # when the rules allow)
    extra = []
    for c in (request.data.get('charts') or [])[:MAX_CHARTS - 1] if isinstance(request.data.get('charts'), list) else []:
        if not isinstance(c, dict):
            continue
        iv = str(c.get('interval') or fields['interval'])[:20]
        row = {'symbol': str(c.get('symbol') or '')[:40], 'interval': iv, 'interval_label': str(c.get('interval_label') or iv)[:20]}
        # (each chart its own way: live — the real market now, or the organiser's ticks at real speed —
        # or replay from the start bar)
        row['live'] = bool(c.get('live'))
        if fields.get('kind') == 'live' and not row['live']:
            return Response({'error': "A live-market game's first chart is live: put a replay chart first, then add the live ones"}, status=status.HTTP_400_BAD_REQUEST)
        if c.get('custom_ticks') is not None:
            tk, err = clean_ticks(c.get('custom_ticks'))
            if err:
                return Response({'error': f'Chart {len(extra) + 2}: {err}'}, status=status.HTTP_400_BAD_REQUEST)
            c = {**c, 'custom_bars': bars_from_ticks(tk, iv)}
            row['ticks'], row['sim'], row['live'] = tk, True, False   # (played like the live market, at real speed)
        if c.get('custom_bars') is not None:
            if row['live']:
                return Response({'error': f"Chart {len(extra) + 2}: a live chart is a real market's (own data plays live from ticks)"}, status=status.HTTP_400_BAD_REQUEST)
            if fields.get('kind') == 'live':
                return Response({'error': "A live-market game is played on real markets' charts, not your own candles"}, status=status.HTTP_400_BAD_REQUEST)
            bars, err = clean_custom_bars(c.get('custom_bars'), iv)
            if err:
                return Response({'error': f'Chart {len(extra) + 2}: {err}'}, status=status.HTTP_400_BAD_REQUEST)
            row['bars'], row['symbol'], row['name'] = bars, game_verify.CUSTOM_PREFIX + 'NEW', str(c.get('name') or f'Own candles {len(extra) + 2}')[:40]
        elif not game_verify.verifiable(row['symbol'], iv):
            return Response({'error': f"Chart {len(extra) + 2} ({row['symbol']}): games can be played on gold, silver, the major forex pairs, NIFTY 50 and BANK NIFTY"},
                            status=status.HTTP_400_BAD_REQUEST)
        extra.append(row)
    fields['name'] = fields.get('name') or ("My chart game" if custom else f"{fields['symbol']} trading game")
    game = TradingGame.objects.create(token=secrets.token_urlsafe(12)[:16], owner=me, custom_bars=custom, charts=extra, custom_ticks=ticks, **fields)
    if custom or any('bars' in c for c in extra):
        if custom:
            game.symbol = f"{game_verify.CUSTOM_PREFIX}{game.id}"
        for i, c in enumerate(extra):
            if 'bars' in c:
                c['symbol'] = f"{game_verify.CUSTOM_PREFIX}{game.id}.{i + 1}"
        game.save(update_fields=['symbol', 'charts'])
    GameMember.objects.create(game=game, profile=me, role='owner', plays=bool(request.data.get('owner_plays')))
    return Response(game_json(game, me), status=status.HTTP_201_CREATED)


MAX_CUSTOM_BARS = 20000
MAX_TICKS = 300000
TICK_WINDOW_S = 3600


def clean_ticks(rows):
    """The organiser's ticks: [[time, price], ...], time in unix s or ms, in order -> [[ms, price]]"""
    if not isinstance(rows, list) or len(rows) < 20:
        return None, 'At least 20 ticks are needed'
    if len(rows) > MAX_TICKS:
        return None, f'At most {MAX_TICKS:,} ticks'
    out, last = [], None
    for i, r in enumerate(rows):
        try:
            t, p = float(r[0]), float(r[1])
        except (TypeError, ValueError, IndexError):
            return None, f"Tick {i + 1} isn't time, price"
        ms = int(t if t > 1e11 else t * 1000)
        if not (p > 0 and p == p and p != float('inf')):
            return None, f'Tick {i + 1}: the price must be a number above 0'
        if last is not None and ms < last:
            return None, f"Tick {i + 1} is earlier than the one before it (times must go forward)"
        out.append([ms, round(p, 8)])
        last = ms
    return out, None


def bars_from_ticks(ticks, interval):
    """Candles of the game's timeframe from the ticks"""
    span = game_verify._span(*game_verify.parse_interval(interval)) if game_verify.parse_interval(interval) else 60
    bars = []
    for ms, p in ticks:
        t = int(ms // 1000)
        t -= t % span
        if bars and bars[-1][0] == t:
            b = bars[-1]
            b[2], b[3], b[4] = max(b[2], p), min(b[3], p), p
        else:
            bars.append([t, p, p, p, p, 0])
    return bars


@api_view(['GET'])
def game_ticks(request, uid, token):
    """A simulated live game's ticks from ?start (unix s), an hour at a time, in the live-replay feed's
    shape: {ticks: [[ms, price]], to, next}. A player gets them only as far as their bars."""
    me, game, mine, err = _game_and_member(request, uid, token)
    if err:
        return err
    if mine is None and game.owner_id != me.id:
        return Response({'error': "You're not in this game"}, status=status.HTTP_403_FORBIDDEN)
    ticks = game.custom_ticks or []
    try:   # (?chart=n: one of the game's other charts' ticks)
        n = int(request.GET.get('chart') or 0)
    except ValueError:
        n = 0
    if n and n - 1 < len(game.charts or []):
        ticks = game.charts[n - 1].get('ticks') or []
    try:
        start = float(request.GET.get('start') or 0)
        end = float(request.GET.get('end') or 0) or start + TICK_WINDOW_S
    except ValueError:
        return Response({'error': 'start'}, status=status.HTTP_400_BAD_REQUEST)
    end = min(end, start + TICK_WINDOW_S)
    cap = None
    if is_player(mine) and game.status != 'finished' and not mine.done:
        span = game_verify._span(*game_verify.parse_interval(game.interval))
        cap = max(game.start_time, mine.verified_bar or 0) + BARS_AHEAD * span
    upto = min(end, cap) if cap is not None else end
    lo = bisect.bisect_left(ticks, [int(start * 1000)])
    hi = bisect.bisect_left(ticks, [int(upto * 1000)])
    rows = ticks[lo:hi]
    later = ticks[hi][0] / 1000 if hi < len(ticks) else None
    # (stopped at the player's limit: more once they get there)
    nxt = (upto + 1 if cap is not None and upto < end and later is not None else later)
    return Response({'ticks': rows, 'to': upto, 'next': nxt})
MAX_CHARTS = 200   # (no real limit: a safety bound on one request)


def charts_json(game):
    """Every chart of the game, the first one first (the candles themselves come from bars/?chart=n)"""
    first = {'n': 0, 'symbol': game.symbol, 'interval': game.interval, 'interval_label': game.interval_label,
             'custom': game_verify.is_custom(game.symbol), 'live': game.kind == 'live', 'sim': bool((game.restrict or {}).get('sim'))}
    return [first] + [{'n': i + 1, 'symbol': c.get('symbol'), 'interval': c.get('interval'), 'interval_label': c.get('interval_label'),
                       'custom': 'bars' in c, 'name': c.get('name'), 'live': bool(c.get('live')), 'sim': bool(c.get('sim'))}
                      for i, c in enumerate(game.charts or []) if isinstance(c, dict)]


def clean_custom_bars(rows, interval):
    """An organiser's candles: [[time, open, high, low, close, volume?], ...], times in unix seconds on
    the game's timeframe, oldest first. (bars, error)"""
    parsed = game_verify.parse_interval(interval or '')
    if not parsed:
        return None, 'Pick the timeframe of your candles'
    span = game_verify._span(*parsed)
    if not isinstance(rows, list) or len(rows) < 20:
        return None, 'At least 20 candles are needed'
    if len(rows) > MAX_CUSTOM_BARS:
        return None, f'At most {MAX_CUSTOM_BARS:,} candles'
    out, last = [], None
    for i, r in enumerate(rows):
        try:
            t, o, h, l, c = int(float(r[0])), float(r[1]), float(r[2]), float(r[3]), float(r[4])
            v = float(r[5]) if len(r) > 5 and r[5] not in (None, '') else 0.0
        except (TypeError, ValueError, IndexError):
            return None, f'Candle {i + 1} isn\'t time, open, high, low, close'
        if t > 1e11:
            t //= 1000   # (milliseconds)
        if not all(x == x and abs(x) != float('inf') and x > 0 for x in (o, h, l, c)):
            return None, f'Candle {i + 1}: prices must be numbers above 0'
        h, l = max(h, o, c), min(l, o, c)   # (a high below the body is lifted to it)
        t -= t % span                        # (on the timeframe's grid)
        if last is not None and t <= last:
            return None, f'Candle {i + 1} isn\'t after the one before it (times must go forward, one candle per {interval})'
        out.append([t, round(o, 8), round(h, 8), round(l, 8), round(c, 8), round(max(v, 0.0), 4)])
        last = t
    return out, None


CAMERA_SILENT_S = 30   # a camera game's camera quiet this long while the game reports: out
BARS_AHEAD = 300   # candles a player's browser gets past their game's bar


@api_view(['GET'])
def game_bars(request, uid, token):
    """A game's own candles, for the people in it"""
    me, game, mine, err = _game_and_member(request, uid, token)
    if err:
        return err
    if mine is None and game.owner_id != me.id:
        return Response({'error': "You're not in this game"}, status=status.HTTP_403_FORBIDDEN)
    # (?chart=n: one of the game's other charts' own candles)
    try:
        n = int(request.GET.get('chart') or 0)
    except ValueError:
        n = 0
    if n and n - 1 < len(game.charts or []):
        c = game.charts[n - 1]
        game = game_verify.chart_game(game, c.get('symbol'))
        bars = c.get('bars') or []
    else:
        bars = game.custom_bars or []
    # A player gets the candles only a little past where their game is (the server moves that on as
    # their replay does): the future can't be read out of the page. A prediction game's stop at the
    # start bar until the game's over. The organiser and watchers get them all.
    if is_player(mine) and game.status != 'finished' and not mine.done:
        span = game_verify._span(*game_verify.parse_interval(game.interval))
        if game.kind == 'predict':
            until = game.start_time
        elif game.kind == 'algo':   # a script runs over the whole game at once
            until = game.end_time or 0
        else:
            until = max(game.start_time, mine.verified_bar or 0) + BARS_AHEAD * span
        shown = [b for b in bars if b[0] <= until]
        return Response({'symbol': game.symbol, 'interval': game.interval, 'bars': shown, 'complete': len(shown) == len(bars)})
    return Response({'symbol': game.symbol, 'interval': game.interval, 'bars': bars, 'complete': True})


CANDLE_PATTERNS = ["doji", "hammer", "shooting_star", "pin_bar", "bullish_engulfing", "bearish_engulfing", "morning_star", "evening_star",
                   "three_white_soldiers", "three_black_crows", "inside_bar", "double_top", "double_bottom", "head_and_shoulders",
                   "inverse_head_and_shoulders", "ascending_triangle", "descending_triangle", "bull_flag", "bear_flag", "liquidity_sweep",
                   "bearish_liquidity_sweep", "bullish_fvg", "bearish_fvg", "bullish_order_block", "bearish_order_block", "bullish_bos",
                   "bearish_bos", "bullish_choch", "bearish_choch", "range", "breakout", "v_reversal", "support", "resistance"]


@api_view(['POST'])
def game_candles_plan(request, uid):
    """{description, bars?}: the AI turns what the organiser wants the chart to do into a plan of
    stretches (each: how many candles, the trend, which colour is bigger, a pattern after it) that
    the site's candle maker builds (lib/analysis/sketchCandles), and a starting price"""
    me, denied = require_session(request, uid)
    if denied:
        return denied
    from . import voice
    text = str(request.data.get('description') or '').strip()[:1500]
    if len(text) < 3:
        return Response({'error': 'Describe the chart you want'}, status=status.HTTP_400_BAD_REQUEST)
    total = max(60, min(int(_num(request.data.get('bars'), 600)), 5000))
    prompt = (
        "You design a made-up candlestick chart for a trading game from the organiser's description. "
        f"Answer only JSON: {{\"start_price\": number, \"volatility\": \"low\"|\"normal\"|\"high\", \"segments\": [{{\"count\": 5-120, "
        "\"trend\": \"up\"|\"down\"|\"sideways\", \"bigger\": \"green\"|\"red\"|\"equal\", \"pattern\": one of "
        + ", ".join(CANDLE_PATTERNS) + f" or null}}], \"summary\": one short sentence}}. The segments run in order and their counts add up to about {total}. "
        "Follow the description's story (trends, ranges, crashes, patterns, where they happen); fill the rest with plausible market moves. "
        "A price the description names is the start_price; else something realistic for what's described."
    )
    last = None
    for name, url, key, model in voice._providers():
        try:
            plan = voice._parse(voice._complete(url, key, model, [{"role": "system", "content": prompt}, {"role": "user", "content": text}]))
            break
        except voice.ProviderError as e:
            last = e
            continue
    else:
        return Response({'error': 'The AI is busy: try again in a moment' if last else 'The AI isn\'t set up'}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    segs = []
    for sg in (plan.get('segments') if isinstance(plan.get('segments'), list) else [])[:200]:
        if not isinstance(sg, dict):
            continue
        segs.append({'count': max(3, min(int(_num(sg.get('count'), 20)), 200)),
                     'trend': sg.get('trend') if sg.get('trend') in ('up', 'down', 'sideways') else 'sideways',
                     'bigger': sg.get('bigger') if sg.get('bigger') in ('green', 'red', 'equal') else 'equal',
                     'pattern': sg.get('pattern') if sg.get('pattern') in CANDLE_PATTERNS else None})
    if not segs:
        return Response({'error': "The AI didn't make a plan: describe it differently"}, status=status.HTTP_502_BAD_GATEWAY)
    start = _num(plan.get('start_price'), 100.0)
    return Response({'start_price': start if 0 < start < 1e9 else 100.0, 'segments': segs,
                     'volatility': plan.get('volatility') if plan.get('volatility') in ('low', 'normal', 'high') else 'normal',
                     'summary': str(plan.get('summary') or '')[:300]})


def _game_and_member(request, uid, token):
    me, denied = require_session(request, uid)
    if denied:
        return None, None, None, denied
    game = TradingGame.objects.filter(token=token, owner__site=me.site).select_related('owner').first()
    if not game:
        return me, None, None, Response({'error': 'This game was deleted or the link is wrong'}, status=status.HTTP_404_NOT_FOUND)
    return me, game, game.members.filter(profile=me).first(), None


def join_refusal(game):
    """Why someone can't join through the link, or None"""
    if game.link_access != 'join':
        return 'Only people the organiser adds can join this game'
    if game.status == 'finished':
        return 'This game has finished'
    if game.status == 'running' and not game.late_join:
        return 'This game has already started'
    if game.members.count() >= MAX_MEMBERS:
        return 'This game is full'
    return None


LOBBY_HERE_SECONDS = 10


def lobby_json(game, manage):
    """The waiting zone's players, as much as the organiser shows (who runs the game sees all): with
    names and photos, only how many, or nothing"""
    from .posts import avatar_url
    show = preview_parts(game)
    players = [m for m in game.members.select_related('profile').order_by('joined_at') if is_player(m)]
    since = timezone.now() - timedelta(seconds=LOBBY_HERE_SECONDS)
    here = [m for m in players if m.lobby_seen and m.lobby_seen >= since]
    if manage or show['player_names']:
        return {'count': len(players), 'here_count': len(here), 'people': [
            {'uid': m.profile.uid, 'name': display_name(m.profile), 'avatar': avatar_url(m.profile), 'team': m.team,
             'here': m in here} for m in players][:200]}
    if show['players']:
        return {'count': len(players), 'here_count': len(here)}
    return None


MAX_RULE_ITEMS = 300


def _clean_rules(v):
    """Which indicators / drawing tools may be used: {mode: 'all' | 'only' | 'except', limits: {name: n}}. 'except': all but the listed ones; 'all':
    everything, the listed ones at most n times each; 'only': just the listed ones (n: at most n
    times, 0: any number of times)"""
    v = v if isinstance(v, dict) else {}
    limits = {}
    raw = v.get('limits') if isinstance(v.get('limits'), dict) else {}
    for k, n in list(raw.items())[:MAX_RULE_ITEMS]:
        name = str(k).strip()[:120]
        try:
            n = max(0, min(int(n), 1000))
        except (TypeError, ValueError):
            continue
        if name:
            limits[name] = n
    mode = v.get('mode') if v.get('mode') in ('only', 'except') else 'all'   # except: all but the listed ones
    if mode == 'all':
        limits = {k: n for k, n in limits.items() if n > 0}   # (no limit: nothing to keep)
    return {'mode': mode, 'limits': limits}


def clean_race(r):
    """{metric, target, winners} or {} (not a race)"""
    if not isinstance(r, dict) or r.get('metric') not in RACE_METRICS or _num(r.get('target')) <= 0:
        return {}
    return {'metric': r['metric'], 'target': round(_num(r.get('target')), 4), 'winners': max(1, min(int(_num(r.get('winners'), 1)), 100))}


def clean_restrict(r):
    r = r if isinstance(r, dict) else {}
    out = {k: bool(r.get(k)) for k in RESTRICTABLE}
    out['indicator_rules'] = _clean_rules(r.get('indicator_rules'))
    out['tool_rules'] = _clean_rules(r.get('tool_rules'))
    out['away_limit'] = max(0, min(int(_num(r.get('away_limit'))), 100))
    # Strict: played in full screen; leaving the window or full screen disqualifies (losing the
    # internet doesn't: the game pauses until it's back)
    out['strict'] = r.get('strict') is True
    out['replay_live'] = r.get('replay_live') is True
    out['sim'] = r.get('sim') is True   # simulated live: the organiser's ticks at real speed
    rp = r.get('role_perms') if isinstance(r.get('role_perms'), dict) else {}
    out['role_perms'] = {role: {k: bool((rp.get(role) or {}).get(k)) for k in keys if isinstance(rp.get(role), dict) and k in rp[role]}
                         for role, keys in ROLE_KEYS.items() if isinstance(rp.get(role), dict)}
    out['multi_chart'] = r.get('multi_chart') is True   # trades on several of the game's charts (else one)
    out['position_orders'] = r.get('position_orders') is True   # Long / Short Position drawings place orders
    # the risk per trade the organiser makes mandatory: one value or a few to pick from (% of the balance)
    opts = r.get('risk_options') if isinstance(r.get('risk_options'), list) else []
    out['risk_options'] = sorted({round(min(max(_num(v), 0.01), 100), 2) for v in opts[:8] if _num(v) > 0})
    # a risk:reward rule, 1:n with n one number or a range: {min, max}
    rr = r.get('rr') if isinstance(r.get('rr'), dict) else {}
    lo, hi = _num(rr.get('min')), _num(rr.get('max')) or _num(rr.get('min'))
    out['rr'] = {'min': round(min(max(min(lo, hi), 0.1), 50), 2), 'max': round(min(max(lo, hi), 50), 2)} if lo > 0 else {}
    out['algo_scripts'] = max(1, min(int(_num(r.get('algo_scripts'), 1)), 10))   # an algo game: strategies each player may run together
    out['algo_tries'] = max(1, min(int(_num(r.get('algo_tries'), 1)), 20))   # an algo game: runs each player gets   # candles form from the real ticks, like the live market
    # The camera (core/game_camera.py): on for the whole game; the AI watching it (another person or a
    # phone in an individual game disqualifies); players seeing each other's; recorded for the organiser
    for k in ('camera', 'camera_ai', 'camera_share', 'camera_record'):
        out[k] = r.get(k) is True and (k == 'camera' or r.get('camera') is True)
    return out


def preview_parts(game):
    saved = game.preview_parts if isinstance(game.preview_parts, dict) else {}
    return {k: bool(saved.get(k, d)) for k, d in PREVIEW_PARTS.items()}


def preview_json(game):
    """What someone sees before joining: the parts the organiser chose to show (never results)"""
    why = join_refusal(game)
    show = preview_parts(game)
    out = {'preview': True, 'token': game.token, 'name': game.name, 'status': game.status, 'can_join': why is None, 'join_error': why, 'shown': show}
    players = [m for m in game.members.select_related('profile') if is_player(m)]
    parts = {
        'description': {'description': game.description},
        'prize': {'prize': game.prize},
        'organiser': {'owner_name': display_name(game.owner)},
        'chart': {'symbol': game.symbol, 'interval': game.interval, 'interval_label': game.interval_label},
        'dates': {'start_time': game.start_time, 'end_time': game.end_time},
        'time_limit': {'duration_minutes': game.duration_minutes},
        'balance': {'starting_balance': game.starting_balance},
        'scoring': {'scoring_label': scoring_label(game), 'criteria': criteria_of(game),
                    'combine': 'points' if game.combine == 'points' and len(criteria_of(game)) > 1 else 'priority'},
        'limits': {'min_trades': game.min_trades, 'max_trades': game.max_trades, 'max_qty': game.max_qty, 'require_sl': game.require_sl,
                   'hide_ranks': game.hide_ranks, 'late_join': game.late_join,
                   'restrict': clean_restrict(game.restrict)},
        'mode': {'mode': game.mode, 'team_scoring': game.team_scoring, 'kind': game.kind, 'horizon_minutes': game.horizon_minutes},
        'players': {'players': len(players)},
        'player_names': {'player_names': [display_name(m.profile) for m in players][:100]},
    }
    for k, fields in parts.items():
        if show[k]:
            out.update(fields)
    return out


@api_view(['POST'])
def game_join(request, uid, token):
    """Joins a game through its link, as a player (after its preview)"""
    me, game, mine, err = _game_and_member(request, uid, token)
    if err:
        return err
    finish_if_due(game)
    if mine is None:
        why = join_refusal(game)
        if why:
            return Response({'error': why}, status=status.HTTP_403_FORBIDDEN)
        GameMember.objects.get_or_create(game=game, profile=me, defaults={'role': 'player'})
    return Response(game_json(game, me))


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
            # Not in it yet: a preview (its rules, prize, how winners are decided) to decide on
            return Response(preview_json(game))
        # (?lobby=1: a player in the waiting zone, every few seconds)
        if request.GET.get('lobby') == '1' and is_player(mine):
            mine.lobby_seen = timezone.now()
            mine.save(update_fields=['lobby_seen'])
        return Response(game_json(game, me))

    if mine is None:
        return Response({'error': "You're not in this game"}, status=status.HTTP_403_FORBIDDEN)
    if request.method == 'DELETE':
        if mine.role != 'owner':
            return Response({'error': 'Only the organiser can delete the game'}, status=status.HTTP_403_FORBIDDEN)
        delete_game(game)
        return Response(status=status.HTTP_204_NO_CONTENT)

    perms = perms_of(mine)
    if not perms['settings']:
        return Response({'error': "You can't change this game's rules"}, status=status.HTTP_403_FORBIDDEN)
    fields, e = _clean_settings(request.data, game)
    if e:
        return Response({'error': e}, status=status.HTTP_400_BAD_REQUEST)
    # Every setting can change before the start and mid-game (the organiser's call); once the game
    # has finished only how it's shown can
    if game.status == 'finished':
        fields = {k: v for k, v in fields.items() if k in ('name', 'description', 'prize', 'preview_parts', 'hide_ranks', 'players_see_live', 'link_access', 'late_join')}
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
        settle_predictions(game)
        return Response(game_json(game, me))
    if game.status != 'lobby':
        return Response({'error': 'The game has already started'}, status=status.HTTP_400_BAD_REQUEST)
    if not any(is_player(m) for m in game.members.all()):
        return Response({'error': 'Add at least one player first'}, status=status.HTTP_400_BAD_REQUEST)
    game.status, game.started_at = 'running', now
    if game.kind == 'live':
        # A live-market game starts now, on the real chart, and lasts its time
        span = game_verify._span(*game_verify.parse_interval(game.interval))
        t = int(now.timestamp())
        game.start_time = t - t % span
        game.end_time = t + game.duration_minutes * 60 if game.duration_minutes else None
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
    if role == 'admin' and mine.role != 'owner':
        return Response({'error': 'Only the organiser can add admins'}, status=status.HTTP_403_FORBIDDEN)
    if role == 'controller' and mine.role not in BOSS_ROLES:
        return Response({'error': 'Only the organiser or an admin can add controllers'}, status=status.HTTP_403_FORBIDDEN)
    people = request.data.get('people') if isinstance(request.data.get('people'), list) else []
    team = str(request.data.get('team') or '').strip()[:40] if game.mode == 'team' else ''
    added, errors = [], []
    for q in [str(p).strip() for p in people if str(p).strip()][:MAX_ADD]:
        p = TraderProfile.objects.filter(site=me.site).filter(Q(email__iexact=q) | Q(uid=q)).first()
        if not p:
            errors.append({'query': q, 'error': 'No account with that email'})
            continue
        if game.members.count() >= MAX_MEMBERS:
            errors.append({'query': q, 'error': 'The game is full'})
            continue
        extra = {f'can_{k}': v for k, v in _role_perms_for(game, 'controller').items()} if role == 'controller' else {}
        m, created = GameMember.objects.get_or_create(game=game, profile=p, defaults={'role': role, 'team': team, **extra})
        if not created:
            errors.append({'query': q, 'error': 'Already in the game'})
            continue
        added.append(display_name(p))
    return Response({'added': added, 'errors': errors, 'game': game_json(game, me)})


# A game run again: a fresh copy of its settings under a new link, "<first link>.2", ".3"… (the old
# link stays on the finished game, so its players can't join the new one through it). Its admins,
# controllers and editors carry over; players and viewers are added anew.
RERUN_KEEP = ('admin', 'controller', 'editor')
RERUN_SKIP = {'id', 'token', 'owner', 'status', 'started_at', 'ends_at', 'finished_at', 'created_at', 'updated_at', 'team_rooms'}


@api_view(['POST'])
def game_rerun(request, uid, token):
    me, game, mine, err = _game_and_member(request, uid, token)
    if err:
        return err
    if not mine or mine.role not in BOSS_ROLES:
        return Response({'error': 'Only the organiser or an admin can run the game again'}, status=status.HTTP_403_FORBIDDEN)
    if game.status != 'finished':
        return Response({'error': 'End the game first'}, status=status.HTTP_400_BAD_REQUEST)
    import re
    root = re.sub(r'\.\d+$', '', game.token)
    n = 2
    while TradingGame.objects.filter(token=f"{root}.{n}").exists():
        n += 1
    fields = {f.name: getattr(game, f.name) for f in TradingGame._meta.concrete_fields if f.name not in RERUN_SKIP}
    base = re.sub(r' #\d+$', '', game.name)
    fields['name'] = f"{base} #{n}"[:120]
    new = TradingGame.objects.create(token=f"{root}.{n}", owner=game.owner, **fields)
    for m in game.members.all():
        if m.role == 'owner' or m.role in RERUN_KEEP:
            GameMember.objects.create(game=new, profile=m.profile, role=m.role, plays=m.plays if m.role == 'owner' else False,
                                      **{k: getattr(m, k) for k in CONTROLLER_PERMS})
    return Response(game_json(new, me), status=status.HTTP_201_CREATED)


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
        if target.role == 'admin' and target.id != mine.id and mine.role != 'owner':
            return Response({'error': 'Only the organiser can remove an admin'}, status=status.HTTP_403_FORBIDDEN)
        if target.role == 'controller' and target.id != mine.id and mine.role not in BOSS_ROLES:
            return Response({'error': 'Only the organiser or an admin can remove a controller'}, status=status.HTTP_403_FORBIDDEN)
        from . import game_camera
        game_camera.delete_member_files(game, target)
        target.delete()
        sync_team_rooms(game)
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
        if (new == 'admin' or target.role == 'admin') and mine.role != 'owner':
            return Response({'error': 'Only the organiser can make or unmake admins'}, status=status.HTTP_403_FORBIDDEN)
        if (new == 'controller' or target.role == 'controller') and mine.role not in BOSS_ROLES:
            return Response({'error': 'Only the organiser or an admin can make or unmake controllers'}, status=status.HTTP_403_FORBIDDEN)
        if not perms['invite'] and not perms['remove']:
            return Response({'error': "You can't change roles"}, status=status.HTTP_403_FORBIDDEN)
        if game.status != 'lobby' and (new == 'player') != (target.role == 'player') and target.started_at:
            return Response({'error': "Someone who has started playing stays a player"}, status=status.HTTP_400_BAD_REQUEST)
        if new == 'controller' and target.role != 'controller':
            for k, v in _role_perms_for(game, 'controller').items():
                setattr(target, f'can_{k}', bool(v))
                changed.append(f'can_{k}')
        target.role = new
        changed.append('role')
    if isinstance(data.get('perms'), dict):
        if mine.role not in BOSS_ROLES:
            return Response({'error': "Only the organiser or an admin sets controllers' permissions"}, status=status.HTTP_403_FORBIDDEN)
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
        if {'team', 'role'} & set(changed):
            sync_team_rooms(game)
    return Response(game_json(game, me))


@api_view(['POST'])
def game_predict(request, uid, token):
    """A prediction game's call: {direction: up|down, target?: price}. One per player, while it runs;
    it ends their game (the results come at the end, against the real bars)."""
    me, game, mine, err = _game_and_member(request, uid, token)
    if err:
        return err
    finish_if_due(game)
    if game.kind != 'predict':
        return Response({'error': "This game isn't a prediction game"}, status=status.HTTP_400_BAD_REQUEST)
    if not is_player(mine):
        return Response({'error': "You're not a player in this game"}, status=status.HTTP_403_FORBIDDEN)
    if game.status != 'running':
        return Response({'error': "The game isn't running"}, status=status.HTTP_409_CONFLICT)
    if mine.prediction:
        return Response({'error': 'Your prediction is already in'}, status=status.HTTP_400_BAD_REQUEST)
    direction = request.data.get('direction')
    if direction not in ('up', 'down'):
        return Response({'error': 'Up or down?'}, status=status.HTTP_400_BAD_REQUEST)
    t = request.data.get('target')
    target = _num(t, None) if t not in (None, '') else None
    if target is not None and target <= 0:
        return Response({'error': 'The target price must be above 0'}, status=status.HTTP_400_BAD_REQUEST)
    now = timezone.now()
    mine.prediction = {'direction': direction, 'target': target, 'at': now.isoformat()}
    mine.started_at = mine.started_at or now
    mine.done = True
    mine.save(update_fields=['prediction', 'started_at', 'done', 'updated_at'])
    return Response(game_json(game, me))


@api_view(['POST'])
def game_play(request, uid, token):
    """A player's progress: {stats: {...}, done?: bool, violation?: "…"}. The first report marks
    them as started (refused once the game has finished, or if it began and late joining is off)."""
    me, game, mine, err = _game_and_member(request, uid, token)
    if err:
        return err
    finish_if_due(game)
    if game.kind == 'predict':
        return Response({'error': 'A prediction game takes a prediction, not trades'}, status=status.HTTP_400_BAD_REQUEST)
    if game.kind == 'algo':
        return Response({'error': 'An algo game takes a strategy script'}, status=status.HTTP_400_BAD_REQUEST)
    if not is_player(mine):
        return Response({'error': "You're not playing in this game"}, status=status.HTTP_403_FORBIDDEN)
    now = timezone.now()
    if game.status == 'lobby':
        return Response({'error': "The game hasn't started yet"}, status=status.HTTP_400_BAD_REQUEST)
    late = game.status == 'finished' and not (game.finished_at and now <= game.finished_at + GRACE)
    if late or (mine.done and mine.started_at):
        return Response({'error': 'Your game is over', 'game': game_json(game, me)}, status=status.HTTP_409_CONFLICT)
    # The trades are checked against the chart's own bars and the results worked out here; what the
    # browser says about its profit isn't used (core/game_verify.py)
    if not mine.disqualified:
        try:
            # (a live-market game: the moment is the server's clock, not the page's; trades whose bars
            # aren't stored yet wait in 'pending' and are checked on a later report)
            live_game = game.kind == 'live'
            any_live = live_game or any(isinstance(c, dict) and c.get('live') for c in (game.charts or []))
            pending = game_verify.check_pending(game, (mine.live or {}).get('pending')) if any_live else None
            # (a live chart's trades: no earlier than a little before this player's last report)
            seen = (mine.live or {}).get('seen') if isinstance(mine.live, dict) else None
            since = int(seen) - 30 if seen else int((mine.started_at or game.started_at or now).timestamp()) - 30
            ledger, bar, stops = game_verify.verify(game, mine, request.data.get('ledger') or [],
                                                    int(now.timestamp()) if live_game else _paced(game, mine, now, request.data.get('bar_time')),
                                                    request.data.get('stops'), pending, since)
            mine.ledger, mine.verified_bar, mine.stops = ledger, bar, stops
            mine.stats = game_verify.stats_from(game, ledger, bar)
        except game_verify.Rejected as e:
            mine.disqualified = str(e)[:200]
        except Exception:   # the prices couldn't be read just now: this report waits for the next one
            import logging
            logging.getLogger('core.games').exception('game report not checked')
            return Response({'error': 'The prices to check this against are unavailable. Retrying…', 'game': game_json(game, me)},
                            status=status.HTTP_503_SERVICE_UNAVAILABLE)
    closed = [t for t in mine.ledger if 'exit' in t]
    waiting = pending if not mine.disqualified and 'pending' in locals() and pending is not None \
        else (mine.live or {}).get('pending') or []
    mine.live = {'pending': waiting[-500:], 'positions': _clean_rows(request.data.get('positions'), MAX_POSITIONS),
                 'trades': [{'side': t['side'], 'qty': t['qty'], 'entry': t['entry'], 'exit': t['exit'], 'pnl': round(game_verify.pnl_of(t), 2),
                             'entry_time': t['entry_time'], 'exit_time': t['exit_time'], 'how': t.get('how', 'manual')}
                            for t in sorted(closed, key=lambda t: -t['exit_time'])[:MAX_LOG]]}
    # (when this player's browser last reported, every few seconds: the organiser sees a lost connection)
    mine.live['seen'] = int(now.timestamp())
    # Leaving the game window (another tab, app or window), as the browser counted it; only up
    away = request.data.get('away') if isinstance(request.data.get('away'), dict) else {}
    before = (mine.live or {}).get('away') if isinstance(mine.live, dict) else None
    before = before if isinstance(before, dict) else {}
    count = max(int(_num(before.get('count'))), min(int(_num(away.get('count'))), 100000))
    secs = max(int(_num(before.get('seconds'))), min(int(_num(away.get('seconds'))), 10 ** 7))
    tabs = max(int(_num(before.get('tabs'))), min(int(_num(away.get('tabs'))), 100000))
    keep = lambda k, top: max(int(_num(before.get(k))), min(int(_num(away.get(k))), top))
    fs_out, offline, offline_secs = keep('fs_out', 100000), keep('offline', 100000), keep('offline_seconds', 10 ** 7)
    mine.live['away'] = {'count': count, 'seconds': secs, 'tabs': tabs, 'fs_out': fs_out, 'offline': offline, 'offline_seconds': offline_secs}
    limit = int(_num((game.restrict or {}).get('away_limit')))
    if limit and count >= limit and not mine.disqualified:
        mine.disqualified = f'Left the game window {count} time{"s" if count != 1 else ""}'
    # A camera game: the page reports and plays, but its camera stopped sending (switched off in a
    # way the page didn't say): out. (Losing the internet stops both, so it isn't this.)
    cam = mine.camera if isinstance(mine.camera, dict) else {}
    if (game.restrict or {}).get('camera') and not mine.disqualified and mine.started_at and cam.get('seen') \
            and now.timestamp() - cam['seen'] > CAMERA_SILENT_S:
        mine.disqualified, mine.done = 'Camera switched off or blocked', True
    if (game.restrict or {}).get('strict') is True and not mine.disqualified:
        why = ('Left the game window (strict game)' if count else 'Opened another tab of the site (strict game)' if tabs
               else 'Left full screen (strict game)' if fs_out else None)
        if why:
            mine.disqualified, mine.done = why, True
    if not mine.started_at:
        mine.started_at = now
    if game.max_trades and _num(mine.stats.get('trades')) > game.max_trades and not mine.disqualified:
        mine.disqualified = f'More than {game.max_trades} trades'
    # A race: reaching the goal ends their game (and the race, once enough have)
    if game.race and not mine.disqualified and not mine.goal_at and mine.started_at \
            and _num((mine.stats or {}).get('trades')) >= max(1, game.min_trades) \
            and metric(game, mine.stats or {}, game.race['metric']) >= game.race['target']:
        mine.goal_at, mine.done = now, True
    # Past the game's last bar, or they said they're done
    if request.data.get('done') or (game.end_time and (mine.verified_bar or 0) >= game.end_time):
        mine.done = True
    mine.save()
    if game.race and game.status == 'running' and mine.goal_at and \
            game.members.filter(goal_at__isnull=False, disqualified='').count() >= game.race.get('winners', 1):
        game.status, game.finished_at = 'finished', now
        game.save(update_fields=['status', 'finished_at', 'updated_at'])
    # Everyone who started has finished, and nobody's left to start: the game is over
    if game.status == 'running' and not game.late_join:
        players = [m for m in game.members.all() if is_player(m)]
        if players and all(m.done for m in players):
            game.status, game.finished_at = 'finished', now
            game.save(update_fields=['status', 'finished_at', 'updated_at'])
    return Response(game_json(game, me))
