"""Past trading games (the account page's Trading games tab): a snapshot of each finished game — what
it was and its final leaderboard — kept for good in GameRecord. It's saved when the game ends and
kept up to date after (a disqualification on review changes it); the game's own data (trades,
candles, ticks, camera files, rooms) goes only when the organiser deletes the game, and the snapshot
stays then too.

GET /api/users/games/<uid>/history/        the games this person was in: name, date, their place and numbers
GET /api/users/games/<uid>/history/<token>/ one game's snapshot (people who were in it)
"""
from django.db.models.signals import post_save, pre_delete
from django.dispatch import receiver
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .auth import require_session
from .models import GameMember, GameRecord, GameRecordEntry, TradingGame

ROW_KEYS = ('uid', 'name', 'username', 'team', 'rank', 'ranked', 'reason', 'score', 'took_s', 'done', 'goal_at', 'values')
STAT_KEYS = ('net', 'equity', 'trades', 'wins', 'losses', 'win_rate', 'best', 'worst', 'max_drawdown', 'profit_factor', 'sl_hits', 'tp_hits')


def snapshot(game):
    """The finished game's record, made or brought up to date"""
    from .games import leaderboard, scoring_label, charts_json, display_name, is_player
    if game.status != 'finished':
        return None
    players, teams = leaderboard(game)
    rows = []
    for r in players:
        row = {k: r.get(k) for k in ROW_KEYS}
        row['stats'] = {k: (r.get('stats') or {}).get(k) for k in STAT_KEYS if (r.get('stats') or {}).get(k) is not None}
        rows.append(row)
    info = {
        'kind': game.kind, 'mode': game.mode, 'scoring_label': scoring_label(game), 'score_kind': None,
        'charts': [{k: c.get(k) for k in ('symbol', 'interval_label', 'interval', 'custom', 'name', 'live', 'sim')} for c in charts_json(game)],
        'starting_balance': game.starting_balance, 'prize': game.prize, 'description': game.description,
        'duration_minutes': game.duration_minutes, 'start_time': game.start_time, 'end_time': game.end_time,
        'race': game.race or {}, 'players': sum(1 for m in game.members.all() if is_player(m)),
    }
    try:
        from .games import game_json
        info['score_kind'] = game_json(game, game.owner).get('score_kind')
    except Exception:
        pass
    rec, _ = GameRecord.objects.update_or_create(token=game.token, defaults={
        'name': game.name, 'owner_name': display_name(game.owner), 'finished_at': game.finished_at,
        'started_at': game.started_at, 'info': info, 'leaderboard': rows, 'teams': teams})
    ranks = {r['uid']: r.get('rank') for r in rows}
    keep = []
    for m in game.members.select_related('profile'):
        e, _ = GameRecordEntry.objects.update_or_create(record=rec, profile=m.profile, defaults={
            'role': m.role, 'plays': is_player(m), 'rank': ranks.get(m.profile.uid)})
        keep.append(e.id)
    GameRecordEntry.objects.filter(record=rec).exclude(id__in=keep).delete() if keep else None
    return rec


def _safe_snapshot(game):
    try:
        snapshot(game)
    except Exception:   # (a record that couldn't be written now is written at the next change)
        import logging
        logging.getLogger('core.games').exception('game record not saved')


@receiver(post_save, sender=TradingGame)
def _game_saved(sender, instance, **kwargs):
    if instance.status == 'finished':
        _safe_snapshot(instance)


@receiver(post_save, sender=GameMember)
def _member_saved(sender, instance, **kwargs):
    # (after the end: a review's disqualification, an algo script verified)
    game = instance.game
    if game.status == 'finished':
        _safe_snapshot(game)


@receiver(pre_delete, sender=TradingGame)
def _game_deleting(sender, instance, **kwargs):
    # (the organiser deletes the game: its record is brought up to date first, and stays)
    if instance.status == 'finished':
        _safe_snapshot(instance)


@api_view(['GET'])
def history(request, uid):
    me, denied = require_session(request, uid)
    if denied:
        return denied
    out = []
    for e in GameRecordEntry.objects.filter(profile=me).select_related('record').order_by('-record__finished_at')[:500]:
        rec = e.record
        mine = next((r for r in rec.leaderboard if r.get('uid') == me.uid), None)
        out.append({'token': rec.token, 'name': rec.name, 'owner_name': rec.owner_name, 'finished_at': rec.finished_at,
                    'role': e.role, 'plays': e.plays, 'rank': e.rank, 'players': (rec.info or {}).get('players'),
                    'kind': (rec.info or {}).get('kind'), 'scoring_label': (rec.info or {}).get('scoring_label'),
                    'score_kind': (rec.info or {}).get('score_kind'), 'charts': (rec.info or {}).get('charts'),
                    'me': mine, 'live_game': TradingGame.objects.filter(token=rec.token).exists()})
    return Response({'games': out})


@api_view(['GET'])
def history_game(request, uid, token):
    me, denied = require_session(request, uid)
    if denied:
        return denied
    rec = GameRecord.objects.filter(token=token).first()
    if not rec or not rec.entries.filter(profile=me).exists():
        return Response({'error': "No such game in your past games"}, status=status.HTTP_404_NOT_FOUND)
    return Response({'token': rec.token, 'name': rec.name, 'owner_name': rec.owner_name, 'finished_at': rec.finished_at,
                     'started_at': rec.started_at, 'info': rec.info, 'leaderboard': rec.leaderboard, 'teams': rec.teams})
