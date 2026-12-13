"""Watching a player's game chart live (core/game_watch.py)"""
from unittest import mock

from channels.routing import URLRouter
from channels.testing import WebsocketCommunicator
from django.test import TransactionTestCase

from .models import GameMember, TraderProfile, TradingGame, UserSession
from .routing import websocket_urlpatterns


class GameWatchTests(TransactionTestCase):
    def setUp(self):
        self.extras = mock.patch("core.game_watch.has_live_replay", return_value=True)
        self.extras.start()
        self.addCleanup(self.extras.stop)
        ps = {}
        for u in ("own", "ann", "ben", "zed"):
            ps[u] = TraderProfile.objects.create(uid=u, name=u.title(), email=f"{u}@example.com")
            UserSession.objects.create(user=ps[u], session_key=f"sk-{u}")
        g = TradingGame.objects.create(token="tok", owner=ps["own"], name="G", symbol="XAU/USD", interval="15min", start_time=1_700_000_000)
        GameMember.objects.create(game=g, profile=ps["own"], role="owner")
        GameMember.objects.create(game=g, profile=ps["ann"], role="player")
        GameMember.objects.create(game=g, profile=ps["ben"], role="player")

    def ws(self, uid):
        return WebsocketCommunicator(URLRouter(websocket_urlpatterns), f"/ws/game/tok/?uid={uid}&session_key=sk-{uid}")

    async def test_organiser_watches_a_player_and_players_cant(self):
        ann, own, ben = self.ws("ann"), self.ws("own"), self.ws("ben")
        for c in (ann, own, ben):
            ok, _ = await c.connect()
            self.assertTrue(ok)
        await ann.send_json_to({"type": "state", "state": {"bar_time": 5, "drawings": [{"id": "d1"}]}})
        await own.send_json_to({"type": "watch", "uid": "ann"})
        got = await own.receive_json_from()
        self.assertEqual((got["uid"], got["state"]["bar_time"]), ("ann", 5))   # the latest, at once
        await ann.send_json_to({"type": "cursor", "time": 7, "price": 2001.5})
        got = await own.receive_json_from()
        self.assertEqual((got["type"], got["price"]), ("cursor", 2001.5))
        # Another player asking to watch gets nothing
        await ben.send_json_to({"type": "watch", "uid": "ann"})
        self.assertTrue(await ben.receive_nothing(timeout=0.3))
        for c in (ann, own, ben):
            await c.disconnect()

    async def test_outsider_refused(self):
        zed = self.ws("zed")
        ok, _ = await zed.connect()
        self.assertFalse(ok)
