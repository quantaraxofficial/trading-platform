"""Watching a player's game chart live (ws/game/<token>/): each player's chart sends its state
(the bar it's on, its drawings, open positions and orders, equity) as it changes, and its cursor
as it moves; whoever runs the game (the organiser, a controller) picks a player to watch and gets
their latest state at once, then every change. Players never see each other's charts.

Only for following along: the results come from core/game_verify.py, never from here.
"""
import json
import time
from urllib.parse import unquote

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer

from .access import has_live_replay
from .auth import live_session
from .games import is_player, perms_of
from .models import GameMember, TradingGame, UserSession

MAX_STATE_BYTES = 600_000
LATEST = {}     # (game id, player uid) -> their last state (one process: InMemoryChannelLayer)


def watch_group(game_id, uid):
    return f"game_{game_id}_watch_{uid}"


class GameWatchConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        token = self.scope['url_route']['kwargs']['token']
        qs = dict(p.split('=', 1) for p in self.scope.get('query_string', b'').decode().split('&') if '=' in p)
        uid, key = unquote(qs.get('uid', '')), unquote(qs.get('session_key', ''))
        found = await self._load(token, uid, key)
        if not found:
            await self.close(code=4403)
            return
        self.game_id, self.uid, self.player, self.manager = found
        self.watching = None
        self.last_state_at = 0.0
        await self.accept()

    async def disconnect(self, code):
        if getattr(self, 'watching', None):
            await self.channel_layer.group_discard(watch_group(self.game_id, self.watching), self.channel_name)

    async def receive(self, text_data=None, bytes_data=None):
        if not text_data or len(text_data) > MAX_STATE_BYTES:
            return
        try:
            msg = json.loads(text_data)
        except ValueError:
            return
        if not isinstance(msg, dict):
            return
        kind = msg.get('type')
        if kind == 'state' and self.player:
            # (no more than 5 a second)
            now = time.monotonic()
            if now - self.last_state_at < 0.2:
                return
            self.last_state_at = now
            payload = {'type': 'state', 'uid': self.uid, 'at': time.time(), 'state': msg.get('state')}
            LATEST[(self.game_id, self.uid)] = payload
            await self.channel_layer.group_send(watch_group(self.game_id, self.uid), {'type': 'relay', 'payload': payload})
        elif kind == 'cursor' and self.player:
            payload = {'type': 'cursor', 'uid': self.uid, 'time': msg.get('time'), 'price': msg.get('price')}
            await self.channel_layer.group_send(watch_group(self.game_id, self.uid), {'type': 'relay', 'payload': payload})
        elif kind == 'watch' and self.manager:
            target = str(msg.get('uid') or '')[:64]
            if self.watching:
                await self.channel_layer.group_discard(watch_group(self.game_id, self.watching), self.channel_name)
            self.watching = target or None
            if self.watching:
                await self.channel_layer.group_add(watch_group(self.game_id, self.watching), self.channel_name)
                last = LATEST.get((self.game_id, self.watching))
                await self.send_json(last or {'type': 'state', 'uid': self.watching, 'at': None, 'state': None})

    async def relay(self, event):
        await self.send_json(event['payload'])

    @database_sync_to_async
    def _load(self, token, uid, key):
        if not uid or not key:
            return None
        session = live_session(UserSession.objects.filter(session_key=key, user__uid=uid))
        if not session or not has_live_replay(session.user):
            return None
        game = TradingGame.objects.filter(token=token).first()
        if not game:
            return None
        m = GameMember.objects.filter(game=game, profile=session.user).first()
        if not m:
            return None
        return game.id, uid, is_player(m), perms_of(m)['watch']
