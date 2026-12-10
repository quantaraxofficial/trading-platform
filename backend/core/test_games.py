"""Trading games (core/games.py): creating one, joining by link, adding people, controllers'
permissions, teams, starting, reports, ranking, time limits, premium only"""
from datetime import timedelta
from unittest import mock

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from .models import GameMember, TraderProfile, TradingGame, UserSession

START = 1_700_000_000


class GameTests(TestCase):
    def setUp(self):
        self.c = APIClient()
        for u in ("own", "ann", "ben", "cat", "ctl", "zed"):
            p = TraderProfile.objects.create(uid=u, name=u.title(), email=f"{u}@example.com")
            UserSession.objects.create(user=p, session_key=f"sk-{u}")
        self.extras = mock.patch("core.access.has_extras", return_value=True)
        self.extras.start()
        self.addCleanup(self.extras.stop)

    def api(self, uid, rest="", method="get", body=None):
        return getattr(self.c, method)(f"/api/users/games/{uid}/{rest}?session_key=sk-{uid}", body or {}, format="json")

    def make(self, **kw):
        body = {"name": "Gold sprint", "symbol": "XAU/USD", "interval": "15min", "interval_label": "15m", "start_time": START,
                "starting_balance": 10000, "scoring": "net_pnl",
                "description": "No martingale.", "prize": "$100 to the winner", **kw}
        r = self.api("own", method="post", body=body)
        self.assertEqual(r.status_code, 201, r.content)
        return r.json()["token"]

    def join(self, uid, tok):
        return self.api(uid, f"{tok}/join/", "post")

    def report(self, uid, tok, **stats):
        return self.api(uid, f"{tok}/play/", "post", {"stats": {"trades": 1, "wins": 1, **stats}})

    def test_link_join_start_report_and_rank(self):
        tok = self.make()
        # The link shows a preview first (the rules, the prize), then Join
        pv = self.api("ann", f"{tok}/").json()
        self.assertEqual((pv["preview"], pv["can_join"], pv["prize"], pv["description"]), (True, True, "$100 to the winner", "No martingale."))
        self.assertNotIn("leaderboard", pv)
        self.assertEqual(pv["symbol"], "XAU/USD")
        self.assertNotIn("start_time", pv)   # the dates are hidden unless the organiser shows them
        # The organiser hides the chart and the prize, shows the dates
        self.api("own", f"{tok}/", "patch", {"preview_parts": {"chart": False, "prize": False, "dates": True}})
        pv = self.api("ann", f"{tok}/").json()
        self.assertNotIn("symbol", pv); self.assertNotIn("prize", pv)
        self.assertEqual(pv["start_time"], START)
        self.assertEqual(self.join("ann", tok).json()["me"]["role"], "player")
        self.join("ben", tok)
        # Not started: no reports
        self.assertEqual(self.report("ann", tok, net=10).status_code, 400)
        self.assertEqual(self.api("ann", f"{tok}/start/", "post").status_code, 403)
        self.assertEqual(self.api("own", f"{tok}/start/", "post").json()["status"], "running")
        self.report("ann", tok, net=250, max_dd=50)
        g = self.report("ben", tok, net=400, max_dd=300).json()
        self.assertEqual([(r["uid"], r.get("rank")) for r in g["leaderboard"]], [("ben", 1), ("ann", 2)])
        # Scored by drawdown instead (lowest wins); rules can't change once running
        self.assertEqual(self.api("own", f"{tok}/", "patch", {"scoring": "max_drawdown"}).json()["scoring"], "net_pnl")
        g = self.api("own", f"{tok}/start/", "post", {"action": "end"}).json()
        self.assertEqual(g["status"], "finished")
        self.assertEqual(self.report("ann", tok, net=9999).status_code, 409)

    def test_restricted_link_manual_add_and_controller_perms(self):
        tok = self.make(link_access="restricted")
        pv = self.api("zed", f"{tok}/").json()
        self.assertEqual((pv["can_join"], pv["join_error"]), (False, "Only people the organiser adds can join this game"))
        self.assertEqual(self.join("zed", tok).status_code, 403)
        r = self.api("own", f"{tok}/members/", "post", {"people": ["ann@example.com", "nobody@x.com"], "role": "player"}).json()
        self.assertEqual((r["added"], len(r["errors"])), (["Ann"], 1))
        self.api("own", f"{tok}/members/", "post", {"people": ["ctl@example.com"], "role": "controller"})
        # A controller without permissions can't add or start
        self.assertEqual(self.api("ctl", f"{tok}/members/", "post", {"people": ["ben@example.com"]}).status_code, 403)
        self.api("own", f"{tok}/members/ctl/", "patch", {"perms": {"can_invite": True, "can_start": True}})
        self.assertEqual(self.api("ctl", f"{tok}/members/", "post", {"people": ["ben@example.com"]}).json()["added"], ["Ben"])
        self.assertEqual(self.api("ctl", f"{tok}/members/", "post", {"people": ["cat@example.com"], "role": "controller"}).status_code, 403)
        self.assertEqual(self.api("ctl", f"{tok}/", "patch", {"min_trades": 3}).status_code, 403)
        self.assertEqual(self.api("ctl", f"{tok}/start/", "post").json()["status"], "running")
        # Controllers don't play
        self.assertEqual(self.report("ctl", tok, net=1).status_code, 403)

    def test_teams_scored_by_average(self):
        tok = self.make(mode="team", team_scoring="average")
        for u, team in (("ann", "Bulls"), ("ben", "Bulls"), ("cat", "Bears")):
            self.join(u, tok)
            self.api("own", f"{tok}/members/{u}/", "patch", {"team": team})
        self.api("own", f"{tok}/start/", "post")
        self.report("ann", tok, net=100); self.report("ben", tok, net=300); self.report("cat", tok, net=250)
        teams = self.api("own", f"{tok}/").json()["teams"]
        self.assertEqual([(t["team"], t["score"], t["rank"]) for t in teams], [("Bears", 250.0, 1), ("Bulls", 200.0, 2)])

    def test_time_limit_min_trades_hidden_ranks_and_max_trades(self):
        tok = self.make(duration_minutes=10, min_trades=2, hide_ranks=True, max_trades=5)
        self.join("ann", tok); self.join("ben", tok)
        self.api("own", f"{tok}/start/", "post")
        self.report("ann", tok, net=50, trades=1)
        self.report("ben", tok, net=20, trades=6)
        ann = self.api("ann", f"{tok}/").json()
        self.assertEqual([r["uid"] for r in ann["leaderboard"]], ["ann"])   # only yourself while hidden
        self.assertIn("Needs 2", ann["leaderboard"][0]["reason"])
        own = self.api("own", f"{tok}/").json()
        self.assertIn("More than 5", {r["uid"]: r["reason"] for r in own["leaderboard"]}["ben"])
        TradingGame.objects.filter(token=tok).update(ends_at=timezone.now() - timedelta(seconds=1))
        g = self.api("ann", f"{tok}/").json()
        self.assertEqual((g["status"], len(g["leaderboard"])), ("finished", 2))

    def test_premium_only(self):
        self.extras.stop()
        with mock.patch("core.access.has_extras", return_value=False):
            self.assertEqual(self.api("own", method="post", body={"symbol": "X", "interval": "1", "start_time": START}).status_code, 403)
        self.extras.start()

    def test_organiser_sees_live_positions_and_trades(self):
        tok = self.make()
        self.join("ann", tok); self.join("ben", tok)
        self.api("own", f"{tok}/start/", "post")
        self.api("ann", f"{tok}/play/", "post", {"stats": {"trades": 1, "net": 5, "bar_time": START + 900},
            "positions": [{"symbol": "XAU/USD", "side": "buy", "qty": 1, "entry": 2000, "sl": 1990, "evil": "x"}],
            "trades": [{"symbol": "XAU/USD", "side": "sell", "pnl": 5, "how": "tp"}]})
        own = {r["uid"]: r for r in self.api("own", f"{tok}/").json()["leaderboard"]}
        self.assertEqual(own["ann"]["live"]["positions"], [{"symbol": "XAU/USD", "side": "buy", "qty": 1.0, "entry": 2000.0, "sl": 1990.0}])
        self.assertEqual(own["ann"]["live"]["trades"][0]["how"], "tp")
        self.assertIsNotNone(own["ann"]["updated_at"])
        # Another player doesn't see them
        ben = {r["uid"]: r for r in self.api("ben", f"{tok}/").json()["leaderboard"]}
        self.assertEqual(ben["ann"]["live"], {})

    def test_many_criteria_in_order_and_as_points(self):
        crit = [{"id": "fewest_sl"}, {"id": "net_pnl"}]
        tok = self.make(criteria=crit, combine="priority")
        for u in ("ann", "ben", "cat"):
            self.join(u, tok)
        self.api("own", f"{tok}/start/", "post")
        self.report("ann", tok, net=100, sl_hits=1, win_rate=0)
        self.report("ben", tok, net=50, sl_hits=0)
        self.report("cat", tok, net=300, sl_hits=0)
        g = self.api("own", f"{tok}/").json()
        self.assertEqual([r["uid"] for r in g["leaderboard"]], ["cat", "ben", "ann"])   # fewest SL, then money
        self.assertEqual(g["scoring_label"], "Fewest stop-losses hit → Most money made")
        # As weighted points: money counts 3x, fewest SL 1x
        TradingGame.objects.filter(token=tok).update(combine="points", criteria=[{"id": "fewest_sl", "weight": 1}, {"id": "net_pnl", "weight": 3}])
        g = self.api("own", f"{tok}/").json()
        rows = {r["uid"]: r["score"] for r in g["leaderboard"]}
        self.assertEqual(rows["cat"], 100.0)                      # best on both
        self.assertAlmostEqual(rows["ann"], 3 * 20 / 4, places=1)  # worst SL (0), money 50/250 = 20%
        self.assertEqual(g["score_kind"], "points")
        # Unknown criteria are refused; at least one is needed
        self.assertEqual(self.api("own", method="post", body={"symbol": "X", "interval": "1", "start_time": START, "criteria": ["nope"]}).status_code, 400)
        self.assertEqual(self.api("own", method="post", body={"symbol": "X", "interval": "1", "start_time": START, "criteria": []}).status_code, 400)
