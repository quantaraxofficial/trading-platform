"""Trading games (core/games.py): creating one, joining by link, adding people, controllers'
permissions, teams, starting, reports, ranking, time limits, premium only"""
import time
from datetime import timedelta
from unittest import mock

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from . import game_verify
from .models import GameMember, TraderProfile, TradingGame, UserSession

START = 1_700_000_000


class GameTests(TestCase):
    def setUp(self):
        self.c = APIClient()
        for u in ("own", "ann", "ben", "cat", "ctl", "zed", "adm", "edi"):
            p = TraderProfile.objects.create(uid=u, name=u.title(), email=f"{u}@example.com")
            UserSession.objects.create(user=p, session_key=f"sk-{u}")
        # The chart's bars: every 15 minutes, 1990-2010, closing at 2005
        def bars(sym, kind, n, end, start, limit):
            first = (start if start is not None else end) - (start if start is not None else end) % 900
            if start is not None and start % 900:
                first += 900
            return [[k, 2000.0, 2010.0, 1990.0, 2005.0, 1] for k in range(first, end - end % 900 + 1, 900)][-limit:]
        bars_patch = mock.patch("core.game_verify.query_bars", side_effect=bars)
        bars_patch.start()
        self.addCleanup(bars_patch.stop)
        game_verify._bars.clear()
        self.extras = mock.patch("core.access.has_extras", return_value=True)
        self.extras.start()
        self.addCleanup(self.extras.stop)

    def api(self, uid, rest="", method="get", body=None):
        return getattr(self.c, method)(f"/api/users/games/{uid}/{rest}{'&' if '?' in rest else '?'}session_key=sk-{uid}", body or {}, format="json")

    def url(self, uid, rest):
        return f"/api/users/games/{uid}/{rest}{'&' if '?' in rest else '?'}session_key=sk-{uid}"

    def make(self, **kw):
        body = {"name": "Gold sprint", "symbol": "XAU/USD", "interval": "15min", "interval_label": "15m", "start_time": START,
                "starting_balance": 10000, "scoring": "net_pnl",
                "description": "No martingale.", "prize": "$100 to the winner", **kw}
        r = self.api("own", method="post", body=body)
        self.assertEqual(r.status_code, 201, r.content)
        return r.json()["token"]

    def join(self, uid, tok):
        return self.api(uid, f"{tok}/join/", "post")

    def ledger(self, net=0, trades=1, sl_hits=0, **_):
        """Closed trades making `net` in total, one bar apart, each inside the fake bars (1990-2010)"""
        rows = []
        per = net / trades if trades else 0
        for i in range(trades):
            qty = abs(per) / 10 or 1
            exit_ = 2010 if per > 0 else 1990 if per < 0 else 2000
            rows.append({"id": f"t{i}", "side": "buy", "qty": qty, "entry": 2000, "entry_time": (START + 900 * i) * 1000,
                         "exit": exit_, "exit_time": (START + 900 * i + 600) * 1000, "how": "sl" if i < sl_hits else "manual"})
        return rows

    def report(self, uid, tok, **kw):
        rows = self.ledger(**kw)
        # a stop-loss at the exit price for the trades closed by one, set as each opens
        stops = []
        for r in rows:
            if r["how"] == "sl":
                stops += [{"t": r["entry_time"], "sl": r["exit"], "tp": None}, {"t": r["exit_time"], "sl": None, "tp": None}]
        return self.api(uid, f"{tok}/play/", "post", {"ledger": rows, "stops": stops, "bar_time": START + 900 * max(len(rows), 1)})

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
        # Scored by drawdown instead (lowest wins); rules can change mid-game too
        self.assertEqual(self.api("own", f"{tok}/", "patch", {"scoring": "max_drawdown"}).json()["scoring"], "max_drawdown")   # rules change mid-game too
        self.api("own", f"{tok}/", "patch", {"scoring": "net_pnl"})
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

    def test_team_room_and_deleting_everything(self):
        from core.models import CollabMember, CollabMessage, CollabRoom, GameMember, TradingGame
        tok = self.make(mode="team")
        for u, team in (("ann", "Bulls"), ("ben", "Bulls"), ("cat", "Bears")):
            self.join(u, tok)
            self.api("own", f"{tok}/members/{u}/", "patch", {"team": team})
        # Only a team's players: the organiser (not playing) has none
        self.assertEqual(self.api("own", f"{tok}/team-room/", "post").status_code, 403)
        room = self.api("ann", f"{tok}/team-room/", "post").json()["token"]
        self.assertEqual(self.api("ben", f"{tok}/team-room/", "post").json()["token"], room)   # the same room
        self.assertEqual(self.api("ben", f"{tok}/").json()["team_room"], room)
        self.assertIsNone(self.api("cat", f"{tok}/").json()["team_room"])                     # not the other team's
        members = lambda: sorted(CollabMember.objects.filter(room__token=room).values_list("profile__uid", flat=True))
        self.assertEqual(members(), ["ann", "ben"])
        r = CollabRoom.objects.get(token=room)
        self.assertEqual((r.symbol, r.link_access), ("XAU/USD", "restricted"))
        # Ben moves to the Bears: out of the Bulls' room
        self.api("own", f"{tok}/members/ben/", "patch", {"team": "Bears"})
        self.assertEqual(members(), ["ann"])
        bears = self.api("cat", f"{tok}/team-room/", "post").json()["token"]
        self.assertNotEqual(bears, room)
        # Deleting the game deletes its members, both rooms and their chat
        self.assertEqual(self.api("own", f"{tok}/", "delete").status_code, 204)
        self.assertFalse(TradingGame.objects.filter(token=tok).exists())
        self.assertFalse(GameMember.objects.exists())
        self.assertFalse(CollabRoom.objects.filter(token__in=[room, bears]).exists())
        self.assertFalse(CollabMessage.objects.exists())

    def test_waiting_zone_players_as_the_organiser_shows(self):
        tok = self.make()
        for u in ("ann", "ben"):
            self.join(u, tok)
        self.api("ann", f"{tok}/?lobby=1")   # Ann is in the waiting zone
        # Names hidden by default: players see how many, the organiser sees everyone
        self.assertEqual(self.api("ben", f"{tok}/").json()["lobby"], {"count": 2, "here_count": 1})
        people = self.api("own", f"{tok}/").json()["lobby"]["people"]
        self.assertEqual([(p["name"], p["here"]) for p in people], [("Ann", True), ("Ben", False)])
        self.api("own", f"{tok}/", "patch", {"preview_parts": {"player_names": True}})
        self.assertEqual(len(self.api("ben", f"{tok}/").json()["lobby"]["people"]), 2)
        self.api("own", f"{tok}/", "patch", {"preview_parts": {"players": False, "player_names": False}})
        self.assertIsNone(self.api("ben", f"{tok}/").json()["lobby"])

    def test_indicator_and_tool_rules(self):
        tok = self.make(restrict={"pine": True, "indicator_rules": {"mode": "only", "limits": {"Volume": 0, "Relative Strength Index": 2, "": 3}},
                                  "tool_rules": {"mode": "all", "limits": {"trendline": 3, "fibonacci": 0, "ray": "x"}}})
        r = self.api("own", f"{tok}/").json()["restrict"]
        self.assertTrue(r["pine"])
        self.assertEqual(r["indicator_rules"], {"mode": "only", "limits": {"Volume": 0, "Relative Strength Index": 2}})
        self.assertEqual(r["tool_rules"], {"mode": "all", "limits": {"trendline": 3}})

    def test_players_see_each_others_progress_when_allowed(self):
        tok = self.make()
        for u in ("ann", "ben"):
            self.join(u, tok)
        self.api("own", f"{tok}/start/", "post")
        T = lambda bars: (START + 900 * bars) * 1000
        self.api("ann", f"{tok}/play/", "post", {"ledger": [{"id": "a", "side": "buy", "qty": 1, "entry": 1995, "entry_time": T(0)}], "bar_time": START + 900,
                                                  "positions": [{"symbol": "XAU/USD", "side": "buy", "qty": 1, "entry": 1995}]})
        ann = lambda viewer: next(r for r in self.api(viewer, f"{tok}/").json()["leaderboard"] if r["uid"] == "ann")["live"]
        self.assertEqual(ann("ben"), {})                       # off: Ben doesn't see Ann's positions
        self.assertTrue(ann("own").get("positions"))           # the organiser always does
        self.api("own", f"{tok}/", "patch", {"players_see_live": True})   # (changeable while it runs)
        self.assertTrue(ann("ben").get("positions"))

    def test_prediction_game(self):
        # The mock chart: every bar 1990-2010, closing at 2005 - so from the first bar to the horizon the price is flat
        tok = self.make(kind="predict", horizon_minutes=60, criteria=[{"id": "right_direction"}, {"id": "closest_price"}],
                        allowed_intervals=["15min", "5min"])
        g = self.api("own", f"{tok}/").json()
        self.assertEqual((g["kind"], g["horizon_minutes"], g["allowed_intervals"]), ("predict", 60, ["15min", "5min"]))
        for u in ("ann", "ben", "cat"):
            self.join(u, tok)
        self.assertEqual(self.api("ann", f"{tok}/predict/", "post", {"direction": "up"}).status_code, 409)   # not started
        self.api("own", f"{tok}/start/", "post")
        self.assertEqual(self.api("ann", f"{tok}/play/", "post", {"ledger": []}).status_code, 400)            # no trades here
        self.assertEqual(self.api("ann", f"{tok}/predict/", "post", {"direction": "sideways"}).status_code, 400)
        self.api("ann", f"{tok}/predict/", "post", {"direction": "up", "target": 2010})
        self.api("ben", f"{tok}/predict/", "post", {"direction": "down", "target": 2004})
        self.assertEqual(self.api("ben", f"{tok}/predict/", "post", {"direction": "up"}).status_code, 400)  # one call each
        board = {r["uid"]: r for r in self.api("own", f"{tok}/").json()["leaderboard"]}
        self.assertEqual((board["ann"]["reason"], board["cat"]["reason"]), ("Revealed at the end", "Not started"))
        # A flat price: neither direction right; Ben's target (2004) is closest to the 2005 close
        self.api("own", f"{tok}/start/", "post", {"action": "end"})
        board = {r["uid"]: r for r in self.api("own", f"{tok}/").json()["leaderboard"]}
        self.assertEqual((board["ben"]["rank"], board["ann"]["rank"]), (1, 2))
        self.assertEqual((board["ben"]["stats"]["error"], board["ann"]["stats"]["error"], board["ann"]["stats"]["correct"]), (1.0, 5.0, 0))

    def test_leaving_the_game_window(self):
        tok = self.make(restrict={"away_limit": 3})
        self.join("ann", tok)
        self.api("own", f"{tok}/start/", "post")
        g = self.api("ann", f"{tok}/play/", "post", {"ledger": [], "bar_time": START, "away": {"count": 2, "seconds": 40, "tabs": 1}}).json()
        self.assertEqual(g["me"]["disqualified"], "")
        live = next(r for r in self.api("own", f"{tok}/").json()["leaderboard"] if r["uid"] == "ann")["live"]
        self.assertEqual(live["away"], {"count": 2, "seconds": 40, "tabs": 1, "fs_out": 0, "offline": 0, "offline_seconds": 0})
        # (a smaller count later doesn't lower it)
        self.api("ann", f"{tok}/play/", "post", {"ledger": [], "bar_time": START, "away": {"count": 0}})
        g = self.api("ann", f"{tok}/play/", "post", {"ledger": [], "bar_time": START, "away": {"count": 3, "seconds": 55}}).json()
        self.assertEqual(g["me"]["disqualified"], "Left the game window 3 times")

    def test_strict_mode(self):
        tok = self.make(restrict={"strict": True})
        for p in ("ann", "ben", "cat"):
            self.join(p, tok)
        self.api("own", f"{tok}/start/", "post")
        # Losing the internet isn't held against anyone
        g = self.api("ann", f"{tok}/play/", "post", {"ledger": [], "bar_time": START, "away": {"offline": 2, "offline_seconds": 90}}).json()
        self.assertEqual(g["me"]["disqualified"], "")
        self.assertFalse(g["me"]["done"])
        # Leaving the window once, or full screen once: out, and their game is over
        g = self.api("ben", f"{tok}/play/", "post", {"ledger": [], "bar_time": START, "away": {"count": 1}}).json()
        self.assertEqual(g["me"]["disqualified"], "Left the game window (strict game)")
        self.assertTrue(g["me"]["done"])
        g = self.api("cat", f"{tok}/play/", "post", {"ledger": [], "bar_time": START, "away": {"fs_out": 1}}).json()
        self.assertEqual(g["me"]["disqualified"], "Left full screen (strict game)")

    def test_camera(self):
        import base64, tempfile
        from django.test import override_settings
        jpg = "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff" + b"x" * 100).decode()
        with tempfile.TemporaryDirectory() as tmp, override_settings(COLLAB_FILES_ROOT=tmp + "/collab"):
            tok = self.make(restrict={"camera": True, "camera_ai": True, "camera_record": True})
            for p in ("ann", "ben", "cat"):
                self.join(p, tok)
            self.api("own", f"{tok}/start/", "post")
            # A frame: the organiser sees it; players don't (not shared)
            self.assertTrue(self.api("ann", f"{tok}/cam/", "post", {"frame": jpg}).json()["ok"])
            cams = self.api("own", f"{tok}/cams/").json()["cameras"]
            self.assertTrue(next(c for c in cams if c["uid"] == "ann")["frame"])
            self.assertEqual(self.api("ben", f"{tok}/cams/").status_code, 403)
            # Something unusual: a flag with its snapshot, not out
            r = self.api("ann", f"{tok}/cam/", "post", {"event": {"kind": "moved", "detail": "The camera moved"}, "snapshot": jpg}).json()
            self.assertEqual(r["disqualified"], "")
            files = self.api("own", f"{tok}/recordings/?member=ann").json()["files"]
            self.assertEqual(len(files), 1)
            fr = self.c.get(self.url("own", f"{tok}/recordings/?member=ann&name={files[0]['name']}"))
            self.assertEqual(fr.status_code, 200)
            fr.close()
            self.assertEqual(self.api("ben", f"{tok}/recordings/?member=ann").status_code, 403)
            # Another person (an individual game, the AI on): out; the camera switched off: out
            self.assertEqual(self.api("ben", f"{tok}/cam/", "post", {"event": {"kind": "people"}}).json()["disqualified"], "Another person on camera (individual game)")
            self.assertEqual(self.api("cat", f"{tok}/cam/", "post", {"event": {"kind": "off"}}).json()["disqualified"], "Camera switched off or blocked")
            # A video piece is kept
            r = self.c.post(self.url("ann", f"{tok}/clip/?seq=0&session=1"), data=b"\x1a\x45\xdf\xa3" + b"v" * 50, content_type="video/webm")
            self.assertEqual(r.status_code, 200, r.content)
            self.assertEqual(len(self.api("own", f"{tok}/recordings/?member=ann").json()["files"]), 2)
            # Deleting the game deletes the files
            self.api("own", f"{tok}/", "delete")
            import os
            self.assertFalse(os.path.exists(os.path.join(tmp, "games")) and os.listdir(os.path.join(tmp, "games")))

    def test_race(self):
        # First 1 player to make $5 wins; no time limit
        tok = self.make(race={"metric": "net_pnl", "target": 5, "winners": 1})
        for p in ("ann", "ben"):
            self.join(p, tok)
        g = self.api("own", f"{tok}/start/", "post").json()
        self.assertIn("First player to reach $5 profit", g["scoring_label"])
        T = lambda i: (START + 900 * i) * 1000
        # ann: bought at bar 0's close, sold at bar 3's: +3 (not there yet)
        self.assertEqual(self.api("ann", f"{tok}/").json()["leaderboard"][0]["reason"], "Not started")
        self.api("ben", f"{tok}/play/", "post", {"ledger": [], "bar_time": START})
        g = self.api("ann", f"{tok}/play/", "post", {"ledger": [{"id": "a", "side": "buy", "qty": 1, "entry": 1995, "entry_time": T(0), "exit": 1998, "exit_time": T(3)}], "bar_time": START + 900 * 4}).json()
        self.assertFalse(g["me"]["done"])
        g = self.api("ann", f"{tok}/play/", "post", {"ledger": [{"id": "a", "side": "buy", "qty": 1, "entry": 1995, "entry_time": T(0), "exit": 1998, "exit_time": T(3)},
                                                                {"id": "b", "side": "buy", "qty": 1, "entry": 2000, "entry_time": T(4), "exit": 2003, "exit_time": T(7)}], "bar_time": START + 900 * 8}).json()
        self.assertTrue(g["me"]["done"])
        self.assertEqual(g["status"], "finished")
        lb = g["leaderboard"]
        self.assertEqual((lb[0]["uid"], lb[0]["rank"]), ("ann", 1))
        self.assertEqual(next(r for r in lb if r["uid"] == "ben")["reason"], "Didn't reach the goal")

    def test_algo_game(self):
        # The scripts run from bar 0 to bar 10; one run each
        r = self.api("own", method="post", body={"name": "Algo", "symbol": "XAU/USD", "interval": "15min", "start_time": START, "kind": "algo"})
        self.assertIn("last bar", r.json()["error"])
        tok = self.make(kind="algo", end_time=START + 900 * 10)
        for p in ("ann", "ben"):
            self.join(p, tok)
        self.api("own", f"{tok}/start/", "post")
        self.assertEqual(self.api("ann", f"{tok}/play/", "post", {"ledger": []}).status_code, 400)
        T = lambda i: (START + 900 * i) * 1000
        g = self.api("ann", f"{tok}/algo/", "post", {"code": "//@version=5\nstrategy('x')", "trades": [
            {"side": "buy", "qty": 1, "entry": 1995, "entry_time": T(1), "exit": 2005, "exit_time": T(3)}]}).json()
        me = next(r for r in g["leaderboard"] if r["uid"] == "ann")
        self.assertEqual((me["stats"]["net"], me["done"]), (10, True))
        self.assertNotIn("code", me["live"]["algo"])
        self.assertEqual(self.api("ann", f"{tok}/algo/", "post", {"code": "x", "trades": []}).json()["error"], "No runs left")
        self.assertIn("1 strategy", self.api("ben", f"{tok}/algo/", "post", {"scripts": [{"code": "a"}, {"code": "b"}], "trades": []}).json()["error"])
        # a price the bar never had, or after the last bar: out
        g = self.api("ben", f"{tok}/algo/", "post", {"code": "x", "trades": [{"side": "buy", "qty": 1, "entry": 1800, "entry_time": T(1), "exit": 2005, "exit_time": T(3)}]}).json()
        self.assertEqual(next(r for r in g["leaderboard"] if r["uid"] == "ben")["reason"], "A trade price that wasn't on the chart then")
        self.assertEqual(g["status"], "finished")
        # the organiser runs ann's script again: same trades -> verified; a player can't
        self.assertEqual(self.api("ann", f"{tok}/algo-verify/?member=ann").status_code, 403)
        self.assertIn("strategy", self.api("own", f"{tok}/algo-verify/?member=ann").json()["code"])
        self.assertTrue(self.api("own", f"{tok}/algo-verify/", "post", {"member": "ann", "trades": 1, "net": 10}).json()["verified"])
        self.assertFalse(self.api("own", f"{tok}/algo-verify/", "post", {"member": "ann", "trades": 2, "net": 30}).json()["verified"])

    def test_live_game(self):
        # Starts now on the real chart; the server's clock is the game's moment
        r = self.api("own", method="post", body={"name": "L", "symbol": "XAU/USD", "interval": "15min", "start_time": START, "kind": "live",
                                                 "custom_bars": [[START, 1, 2, 0.5, 1.5, 1]] * 3})
        self.assertEqual(r.status_code, 400)
        tok = self.make(kind="live", duration_minutes=30)
        self.join("ann", tok)
        g = self.api("own", f"{tok}/start/", "post").json()
        now = int(time.time())
        self.assertLessEqual(abs(g["start_time"] - (now - now % 900)), 900)
        self.assertAlmostEqual(g["end_time"], now + 1800, delta=5)
        # (inside the game: from its first bar, which began at most a bar ago)
        a0 = now - 2   # (after the game began)
        trade = lambda i, entry, ex: {"id": f"l{i}", "side": "buy", "qty": 1, "entry": entry, "entry_time": a0 * 1000, "exit": ex, "exit_time": max(a0, now - 1) * 1000}
        g = self.api("ann", f"{tok}/play/", "post", {"ledger": [trade(0, 2000, 2010)], "bar_time": START}).json()
        me = next(r for r in g["leaderboard"] if r["uid"] == "ann")
        self.assertEqual(me["stats"].get("net"), 10, g.get("error") or me)
        # the newest bar not stored yet: the trade waits, and a made-up price is caught once it's there
        with mock.patch("core.game_verify.query_bars", return_value=[]):
            game_verify._bars.clear()
            self.api("ann", f"{tok}/play/", "post", {"ledger": [trade(0, 2000, 2010), trade(1, 1800, 2010)]})
        m = GameMember.objects.get(game__token=tok, profile__uid="ann")
        self.assertEqual((m.disqualified, len(m.live["pending"])), ("", 2))
        g = self.api("ann", f"{tok}/play/", "post", {"ledger": [trade(0, 2000, 2010), trade(1, 1800, 2010)]}).json()
        self.assertEqual(next(r for r in g["leaderboard"] if r["uid"] == "ann")["reason"], "A trade price that wasn't on the chart then")

    def test_risk_options(self):
        # 1% or 2% of $10,000 a trade: a stop 10 away -> 10 or 20 units
        tok = self.make(restrict={"risk_options": [2, 1, "x", -3]})
        self.assertEqual(self.api("own", f"{tok}/").json()["restrict"]["risk_options"], [1, 2])
        for u in ("ann", "ben", "cat"):
            self.join(u, tok)
        self.api("own", f"{tok}/start/", "post")
        tr = lambda q: [{"id": "a", "side": "buy", "qty": q, "entry": 2000, "entry_time": START * 1000}]
        sl = [{"t": START * 1000, "sl": 1990, "tp": None}]
        reason = lambda u, q, st: next(r for r in self.api(u, f"{tok}/play/", "post", {"ledger": tr(q), "stops": st, "bar_time": START}).json()["leaderboard"] if r["uid"] == u)["reason"]
        self.assertEqual(reason("ann", 20, sl), "")
        self.assertIn("risking 5.00%", reason("ben", 50, sl))
        self.assertIn("without a stop-loss", reason("cat", 10, []))

    def test_charts(self):
        own = [[START + 900 * i, 1000 + i, 1001 + i, 999 + i, 1000.5 + i, 10] for i in range(100)]
        r = self.api("own", method="post", body={"name": "Many", "symbol": "XAU/USD", "interval": "15min", "start_time": START,
                                                 "charts": [{"symbol": "EUR/USD", "interval": "15min"}, {"custom_bars": own, "interval": "15min", "name": "Mine"}, {"symbol": "DOGE", "interval": "15min"}]})
        self.assertIn("Chart 4", r.json()["error"])
        tok = self.make(charts=[{"symbol": "EUR/USD", "interval": "15min"}, {"custom_bars": own, "interval": "15min", "name": "Mine"}])
        g = self.api("own", f"{tok}/").json()
        mine_sym = g["charts"][2]["symbol"]
        self.assertEqual([c["n"] for c in g["charts"]], [0, 1, 2])
        self.assertTrue(mine_sym.endswith(".2"))
        self.assertEqual(len(self.api("own", f"{tok}/bars/?chart=2").json()["bars"]), 100)
        for u in ("ann", "ben", "cat"):
            self.join(u, tok)
        self.api("own", f"{tok}/start/", "post")
        t = lambda i, sym, e, x: {"id": f"t{i}", "side": "buy", "qty": 1, "entry": e, "entry_time": START * 1000, "exit": x, "exit_time": (START + 900) * 1000, "symbol": sym}
        play = lambda u, led: next(r for r in self.api(u, f"{tok}/play/", "post", {"ledger": led, "bar_time": START + 900}).json()["leaderboard"] if r["uid"] == u)
        # own candles at 1000-1001 on bar 0: fine; 2000 isn't on that chart
        self.assertEqual(play("ann", [t(0, mine_sym, 1000.5, 1001.5)])["reason"], "")
        self.assertIn("wasn't on the chart", play("ben", [t(0, mine_sym, 2000, 2005)])["reason"])
        # two charts while the rules allow one
        self.assertIn("more than one chart", play("cat", [t(0, mine_sym, 1000.5, 1001.5), t(1, "XAU/USD", 2000, 2005)])["reason"])

    def test_sim_ticks(self):
        # 2 hours of ticks, one every 10 s, price 100 + minute
        ticks = [[(START + 10 * i) * 1000, 100 + i // 6] for i in range(720)]
        r = self.api("own", method="post", body={"name": "Sim", "interval": "1min", "start_time": START + 600, "custom_ticks": ticks, "symbol": "x"})
        self.assertEqual(r.status_code, 201, r.content)
        g = r.json()
        tok = g["token"]
        self.assertTrue(g["restrict"]["sim"] and g["restrict"]["replay_live"])
        bars = self.api("own", f"{tok}/bars/").json()["bars"]
        self.assertEqual((len(bars), bars[0][1:5]), (121, [100, 100, 100, 100]))   # (START is 20 s into a minute)
        t = self.api("own", f"{tok}/ticks/?start={START}").json()
        self.assertEqual((len(t["ticks"]), t["next"]), (360, START + 3600))
        self.join("ann", tok)
        self.api("own", f"{tok}/start/", "post")
        # just started: a report from 30 minutes in is held to the real time gone by (a trade there: not reached)
        late = (g["start_time"] + 1800) * 1000
        led = [{"id": "a", "side": "buy", "qty": 1, "entry": 130, "entry_time": late, "exit": 130, "exit_time": late}]
        self.api("ann", f"{tok}/play/", "post", {"ledger": [], "bar_time": g["start_time"]})
        me = next(r for r in self.api("ann", f"{tok}/play/", "post", {"ledger": led, "bar_time": late // 1000}).json()["leaderboard"] if r["uid"] == "ann")
        self.assertEqual(me["reason"], "A trade on a bar not reached yet")

    def test_mixed_live_and_replay(self):
        # gold replayed from START, EUR/USD live now, own ticks played at real speed
        ticks = [[(START + 10 * i) * 1000, 50] for i in range(300)]
        tok = self.make(charts=[{"symbol": "EUR/USD", "interval": "15min", "live": True},
                                {"custom_ticks": ticks, "interval": "1min", "name": "Sim"}], restrict={"multi_chart": True})
        g = self.api("own", f"{tok}/").json()
        self.assertEqual([(c["live"], c["sim"]) for c in g["charts"]], [(False, False), (True, False), (False, True)])
        self.assertEqual(len(self.api("own", f"{tok}/ticks/?chart=2&start={START}").json()["ticks"]), 300)
        self.join("ann", tok); self.join("ben", tok)
        self.api("own", f"{tok}/start/", "post")
        now = int(time.time())
        replay = {"id": "r", "side": "buy", "qty": 1, "entry": 2000, "entry_time": START * 1000, "exit": 2005, "exit_time": (START + 900) * 1000, "symbol": "XAU/USD"}
        live = {"id": "l", "side": "buy", "qty": 1, "entry": 2000, "entry_time": (now - 1) * 1000, "exit": 2010, "exit_time": now * 1000, "symbol": "EUR/USD"}
        play = lambda u, led: next(r for r in self.api(u, f"{tok}/play/", "post", {"ledger": led, "bar_time": START + 900}).json()["leaderboard"] if r["uid"] == u)
        me = play("ann", [replay, live])
        self.assertEqual((me["reason"], me["stats"].get("net")), ("", 15))
        # a live trade dated back to an old price: out
        old = {**live, "id": "o", "entry_time": (START + 900) * 1000, "exit_time": (START + 1800) * 1000}
        self.assertIn("already passed", play("ben", [old])["reason"])

    def test_race_ties(self):
        tok = self.make(race={"metric": "net_pnl", "target": 10, "winners": 3}, duration_minutes=None)
        for u in ("ann", "ben", "cat"):
            self.join(u, tok)
        self.api("own", f"{tok}/start/", "post")
        for u, n in (("ann", 3), ("ben", 1), ("cat", 2)):
            self.api(u, f"{tok}/play/", "post", {"ledger": self.ledger(net=30, trades=n), "bar_time": START + 900 * n})
        from django.utils import timezone as tz
        t = tz.now()
        # same moment: fewer trades first; cat and a later ann? ann and cat same trades... set times
        GameMember.objects.filter(game__token=tok, profile__uid__in=["ann", "ben", "cat"]).update(goal_at=t)
        GameMember.objects.filter(game__token=tok, profile__uid="ann").update(goal_at=t - timedelta(seconds=30))
        order = [r["uid"] for r in self.api("own", f"{tok}/").json()["leaderboard"] if r["ranked"]]
        self.assertEqual(order, ["ann", "ben", "cat"])   # ann first by 30 s; ben (1 trade) before cat (2) at the same moment

    def test_admin_editor_roles(self):
        tok = self.make()
        self.join("ann", tok)
        self.assertEqual(self.api("ann", f"{tok}/members/", "post", {"people": ["ben"], "role": "admin"}).status_code, 403)
        add = lambda who, uid, role: self.api(who, f"{tok}/members/", "post", {"people": [uid], "role": role})
        self.assertEqual(add("own", "adm", "admin").status_code, 200)
        self.assertEqual(add("adm", "ctl", "controller").status_code, 200)    # an admin adds controllers
        self.assertEqual(add("adm", "edi", "editor").status_code, 200)
        self.assertEqual(add("adm", "ben", "admin").status_code, 403)         # but not admins
        self.assertEqual(self.api("edi", f"{tok}/", "patch", {"prize": "A mug"}).status_code, 200)   # an editor edits
        self.assertEqual(add("edi", "cat", "player").status_code, 403)        # but doesn't add people
        self.assertEqual(self.api("edi", f"{tok}/start/", "post").status_code, 403)
        self.assertEqual(self.api("adm", f"{tok}/", "delete").status_code, 403)  # only the organiser deletes
        self.assertEqual(self.api("adm", f"{tok}/start/", "post").status_code, 200)
        # every setting can change mid-game
        self.assertEqual(self.api("edi", f"{tok}/", "patch", {"starting_balance": 5000, "restrict": {"risk_options": [1]}}).json()["starting_balance"], 5000)

    def test_rerun_and_remove_midgame(self):
        tok = self.make()
        for u in ("ann", "ben"):
            self.join(u, tok)
        self.api("own", f"{tok}/members/", "post", {"people": ["adm"], "role": "admin"})
        self.api("own", f"{tok}/start/", "post")
        self.assertEqual(self.api("adm", f"{tok}/members/ben/", "delete").status_code, 200)   # an admin removes a player mid-game
        self.assertEqual(self.api("adm", f"{tok}/rerun/", "post").status_code, 400)           # not ended yet
        self.api("own", f"{tok}/start/", "post", {"action": "end"})
        g = self.api("adm", f"{tok}/rerun/", "post").json()
        self.assertEqual((g["token"], g["name"], g["status"]), (f"{tok}.2", "Gold sprint #2", "lobby"))
        self.assertEqual(sorted(m["role"] for m in g["members"]), ["admin", "owner"])         # players come anew
        g3 = self.api("own", f"{tok}.2/rerun/", "post")
        self.assertEqual(g3.status_code, 400)
        self.assertEqual(self.api("own", f"{tok}/rerun/", "post").json()["token"], f"{tok}.3")
        self.assertEqual(self.api("own", f"{tok}/", "patch", {"name": "Renamed"}).json()["name"], "Renamed")   # renamed any time

    def test_role_settings(self):
        tok = self.make(restrict={"role_perms": {"editor": {"start": True, "settings": False}, "spectator": {"watch": True}, "controller": {"invite": True}}})
        self.api("own", f"{tok}/members/", "post", {"people": ["edi"], "role": "editor"})
        self.api("own", f"{tok}/members/", "post", {"people": ["zed"], "role": "spectator"})
        g = self.api("own", f"{tok}/members/", "post", {"people": ["ctl"], "role": "controller"}).json()["game"]
        self.assertTrue(next(m for m in g["members"] if m["uid"] == "ctl")["perms"]["can_invite"])   # controllers start with the role's defaults
        me = lambda u: self.api(u, f"{tok}/").json()["me"]["perms"]
        self.assertEqual((me("edi")["start"], me("edi")["settings"], me("edi")["teams"]), (True, False, True))
        self.assertEqual((me("zed")["watch"], me("zed")["settings"]), (True, False))

    def test_history(self):
        tok = self.make()
        for u in ("ann", "ben"):
            self.join(u, tok)
        self.api("own", f"{tok}/start/", "post")
        self.api("ann", f"{tok}/play/", "post", {"ledger": self.ledger(net=20, trades=1), "bar_time": START + 900})
        self.assertEqual(self.api("ann", "history/").json()["games"], [])   # (not finished yet)
        self.api("own", f"{tok}/start/", "post", {"action": "end"})
        h = self.api("ann", "history/").json()["games"]
        self.assertEqual((h[0]["name"], h[0]["rank"], h[0]["me"]["stats"]["net"]), ("Gold sprint", 1, 20))
        # the organiser deletes the game: its data goes, the record stays
        self.api("own", f"{tok}/", "delete")
        self.assertFalse(TradingGame.objects.filter(token=tok).exists())
        g = self.api("ben", f"history/{tok}/").json()
        self.assertEqual([r["uid"] for r in g["leaderboard"]][:1], ["ann"])
        self.assertFalse(self.api("ann", "history/").json()["games"][0]["live_game"])
        self.assertEqual(self.api("zed", f"history/{tok}/").status_code, 404)

    def test_risk_reward(self):
        tok = self.make(restrict={"rr": {"min": 3, "max": 1.5}})
        self.assertEqual(self.api("own", f"{tok}/").json()["restrict"]["rr"], {"min": 1.5, "max": 3})
        for u in ("ann", "ben", "cat"):
            self.join(u, tok)
        self.api("own", f"{tok}/start/", "post")
        tr = [{"id": "a", "side": "buy", "qty": 1, "entry": 2000, "entry_time": START * 1000}]
        reason = lambda u, tp: next(r for r in self.api(u, f"{tok}/play/", "post", {"ledger": tr, "stops": [{"t": START * 1000, "sl": 1995, "tp": tp}], "bar_time": START}).json()["leaderboard"] if r["uid"] == u)["reason"]
        self.assertEqual(reason("ann", 2010), "")                      # 1:2
        self.assertIn("1:5.00", reason("ben", 2025))
        self.assertIn("without a take-profit", reason("cat", None))

    def test_algo_risk(self):
        tok = self.make(kind="algo", end_time=START + 900 * 10, restrict={"risk_options": [1]})
        self.join("ann", tok); self.join("ben", tok)
        self.api("own", f"{tok}/start/", "post")
        T = lambda i: (START + 900 * i) * 1000
        lose = lambda q: {"code": "x", "trades": [{"side": "buy", "qty": q, "entry": 2005, "entry_time": T(1), "exit": 1995, "exit_time": T(2)}]}
        g = self.api("ann", f"{tok}/algo/", "post", lose(10)).json()   # 100 = 1%
        self.assertEqual(next(r for r in g["leaderboard"] if r["uid"] == "ann")["disqualified"] if "disqualified" in g["leaderboard"][0] else "", "")
        g = self.api("ben", f"{tok}/algo/", "post", lose(30)).json()   # 3%
        self.assertIn("lost 3.00%", next(r for r in g["leaderboard"] if r["uid"] == "ben")["reason"])

    def test_own_candles(self):
        # 100 candles from START, 15 minutes apart: 1000 + i, each 1 above and below
        bars = [[START + 900 * i, 1000 + i, 1001 + i, 999 + i, 1000.5 + i, 10] for i in range(100)]
        r = self.api("own", method="post", body={"name": "Mine", "interval": "15min", "start_time": START + 900 * 50, "custom_bars": bars, "symbol": "ignored"})
        self.assertEqual(r.status_code, 201, r.content)
        g = r.json()
        self.assertTrue(g["symbol"].startswith("GAMEDATA."))
        self.assertEqual(g["start_time"], (START + 900 * 50) - (START + 900 * 50) % 900)
        tok = g["token"]
        self.join("ann", tok)
        # (before it starts: everything; a player in a running game: only up to 300 bars past their bar)
        self.assertEqual(len(self.api("own", f"{tok}/bars/").json()["bars"]), 100)
        self.assertEqual(self.api("zed", f"{tok}/bars/").status_code, 403)
        self.api("own", f"{tok}/start/", "post")
        # Checked against the game's own candles: a buy at 1050.5 on bar 50 is fine, 1200 isn't
        T = lambda i: (START + 900 * i) * 1000
        g = self.api("ann", f"{tok}/play/", "post", {"ledger": [{"id": "a", "side": "buy", "qty": 1, "entry": 1050.5, "entry_time": T(50)}], "bar_time": START + 900 * 51}).json()
        self.assertEqual(g["me"]["disqualified"], "")
        from core import games as games_mod
        games_mod.BARS_AHEAD = 10
        try:
            d = self.api("ann", f"{tok}/bars/").json()
            self.assertEqual((len(d["bars"]), d["complete"]), (62, False))   # up to bar 51 + 10
            self.assertTrue(self.api("own", f"{tok}/bars/").json()["complete"])
        finally:
            games_mod.BARS_AHEAD = 300
        self.join("ben", tok)
        g = self.api("ben", f"{tok}/play/", "post", {"ledger": [{"id": "b", "side": "buy", "qty": 1, "entry": 1200, "entry_time": T(50)}], "bar_time": START + 900 * 51}).json()
        self.assertEqual(g["me"]["disqualified"], "A trade price that wasn't on the chart then")
        # Bad files are refused with the reason
        self.assertEqual(self.api("own", method="post", body={"interval": "15min", "start_time": START, "custom_bars": bars[:5]}).json()["error"], "At least 20 candles are needed")
        back = bars[:30] + [bars[3]]
        self.assertIn("isn't after", self.api("own", method="post", body={"interval": "15min", "start_time": START, "custom_bars": back}).json()["error"])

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
        self.api("ann", f"{tok}/play/", "post", {"bar_time": START + 900,
            "ledger": [{"id": "a", "side": "sell", "qty": 1, "entry": 2005, "entry_time": START * 1000, "exit": 2000, "exit_time": (START + 300) * 1000, "how": "manual"}],
            "stops": [{"t": START * 1000, "sl": None, "tp": 2000}],
            "positions": [{"symbol": "XAU/USD", "side": "buy", "qty": 1, "entry": 2000, "sl": 1990, "evil": "x"}]})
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

    def test_server_works_out_results_and_refuses_cheats(self):
        tok = self.make()
        for u in ("ann", "ben", "cat", "zed"):
            self.join(u, tok)
        self.api("own", f"{tok}/start/", "post")
        T = lambda bars: (START + 900 * bars) * 1000
        buy = {"id": "b1", "side": "buy", "qty": 2, "entry": 1995, "entry_time": T(0)}
        # An open buy, then closed later at 2008: +26; the browser's own claims are ignored
        g = self.api("ann", f"{tok}/play/", "post", {"ledger": [buy], "bar_time": START + 900, "stats": {"net": 99999}}).json()
        self.assertEqual((g["me"]["stats"]["net"], g["me"]["stats"]["open_pnl"]), (0, 20.0))   # open at the bar's close 2005
        g = self.api("ann", f"{tok}/play/", "post", {"ledger": [{**buy, "exit": 2008, "exit_time": T(2)}], "bar_time": START + 1800}).json()
        self.assertEqual((g["me"]["stats"]["net"], g["me"]["stats"]["trades"], g["me"]["disqualified"]), (26.0, 1, ""))
        # A price that wasn't on the chart
        self.api("ben", f"{tok}/play/", "post", {"ledger": [{**buy, "exit": 2500, "exit_time": T(1)}], "bar_time": START + 900})
        # Trading on a bar already passed (after seeing what came next)
        self.api("cat", f"{tok}/play/", "post", {"ledger": [], "bar_time": START + 900 * 10})
        self.api("cat", f"{tok}/play/", "post", {"ledger": [{**buy, "exit": 2008, "exit_time": T(1)}], "bar_time": START + 900 * 10})
        # Changing a closed trade afterwards
        closed = {**buy, "exit": 2001, "exit_time": T(1)}
        self.api("zed", f"{tok}/play/", "post", {"ledger": [closed], "bar_time": START + 900})
        self.api("zed", f"{tok}/play/", "post", {"ledger": [{**closed, "exit": 2009}], "bar_time": START + 900})
        why = {r["uid"]: r["reason"] for r in self.api("own", f"{tok}/").json()["leaderboard"]}
        self.assertEqual(why["ben"], "A trade price that wasn't on the chart then")
        self.assertEqual(why["cat"], "A trade placed on a bar already passed")
        self.assertEqual(why["zed"], "A closed trade was changed")
        self.assertEqual(why["ann"], "")

    def test_smaller_timeframe_and_back_is_not_going_back(self):
        tok = self.make()
        for u in ("ann", "ben"):
            self.join(u, tok)
        self.api("own", f"{tok}/start/", "post")
        # ann on 30s reaches 30 s into a 15m bar, then back on 15m reads the bar's open: fine
        self.api("ann", f"{tok}/play/", "post", {"ledger": [], "bar_time": START + 900 * 2 + 30})
        g = self.api("ann", f"{tok}/play/", "post", {"ledger": [], "bar_time": START + 900 * 2}).json()
        self.assertEqual(g["me"]["disqualified"], "")
        # ben's page reports a whole bar back: his game stays where it was, and a trade placed back there is refused
        self.api("ben", f"{tok}/play/", "post", {"ledger": [], "bar_time": START + 900 * 3})
        g = self.api("ben", f"{tok}/play/", "post", {"ledger": [], "bar_time": START + 900 * 2}).json()
        self.assertEqual(g["me"]["disqualified"], "")
        g = self.api("ben", f"{tok}/play/", "post", {"ledger": [{"id": "b", "side": "buy", "qty": 1, "entry": 2000, "entry_time": (START + 900) * 1000}], "bar_time": START + 900 * 2}).json()
        self.assertEqual(g["me"]["disqualified"], "A trade placed on a bar already passed")

    def test_size_beyond_the_balance_and_unverifiable_charts(self):
        tok = self.make()
        self.join("ann", tok)
        self.api("own", f"{tok}/start/", "post")
        # $10,000 at 20x on gold: about $200,000 of positions; 150 oz at 2000 is $300,000
        big = {"id": "x", "side": "buy", "qty": 150, "entry": 2000, "entry_time": START * 1000}
        g = self.api("ann", f"{tok}/play/", "post", {"ledger": [big], "bar_time": START}).json()
        self.assertEqual(g["me"]["disqualified"], "Positions bigger than the balance allows")
        r = self.api("own", method="post", body={"symbol": "AAPL", "interval": "15min", "start_time": START})
        self.assertEqual(r.status_code, 400)

    def test_closing_part_of_a_position(self):
        tok = self.make()
        self.join("ann", tok)
        self.api("own", f"{tok}/start/", "post")
        T = lambda bars: (START + 900 * bars) * 1000
        lot = {"id": "a", "side": "buy", "qty": 3, "entry": 2000, "entry_time": T(0)}
        self.api("ann", f"{tok}/play/", "post", {"ledger": [lot], "bar_time": START + 900 * 3})
        # 1 of 3 closed at 2010 (+10); 2 left open
        g = self.api("ann", f"{tok}/play/", "post", {"ledger": [{**lot, "qty": 2}, {**lot, "id": "b", "qty": 1, "exit": 2010, "exit_time": T(3)}], "bar_time": START + 900 * 3}).json()
        self.assertEqual((g["me"]["disqualified"], g["me"]["stats"]["net"]), ("", 10.0))
        # Making the rest bigger isn't a split
        g = self.api("ann", f"{tok}/play/", "post", {"ledger": [{**lot, "qty": 5}, {**lot, "id": "b", "qty": 1, "exit": 2010, "exit_time": T(3)}], "bar_time": START + 900 * 3}).json()
        self.assertEqual(g["me"]["disqualified"], "A trade was changed after it was made")

    def test_stop_losses_checked_on_the_chart(self):
        T = lambda bars: (START + 900 * bars) * 1000
        tok = self.make(require_sl=True)
        for u in ("ann", "ben", "cat", "dan"):
            if u == "dan":
                p = TraderProfile.objects.create(uid="dan", name="Dan", email="dan@example.com")
                UserSession.objects.create(user=p, session_key="sk-dan")
            self.join(u, tok)
        self.api("own", f"{tok}/start/", "post")
        buy = {"id": "b", "side": "buy", "qty": 1, "entry": 2000, "entry_time": T(0)}
        # ann: stop-loss 1995 set with the trade; the next bar's low (1990) touches it: closed there = an SL hit
        g = self.api("ann", f"{tok}/play/", "post", {"ledger": [{**buy, "exit": 1995, "exit_time": T(1), "how": "manual"}],
            "stops": [{"t": T(0), "sl": 1995, "tp": None}], "bar_time": START + 900 * 2}).json()
        self.assertEqual((g["me"]["disqualified"], g["me"]["stats"]["sl_hits"]), ("", 1))
        # ben: same stop, but says he held on and closed later at a profit
        self.api("ben", f"{tok}/play/", "post", {"ledger": [{**buy, "exit": 2008, "exit_time": T(3)}],
            "stops": [{"t": T(0), "sl": 1995, "tp": None}], "bar_time": START + 900 * 4})
        # cat: no stop-loss for 3 bars
        self.api("cat", f"{tok}/play/", "post", {"ledger": [buy], "stops": [], "bar_time": START + 900 * 4})
        # dan: tries to move his stop-loss back to before it was hit
        self.api("dan", f"{tok}/play/", "post", {"ledger": [buy], "stops": [{"t": T(0), "sl": 1980, "tp": None}], "bar_time": START + 900 * 2})
        self.api("dan", f"{tok}/play/", "post", {"ledger": [buy], "stops": [{"t": T(0), "sl": 1970, "tp": None}], "bar_time": START + 900 * 2})
        why = {r["uid"]: r["reason"] for r in self.api("own", f"{tok}/").json()["leaderboard"]}
        self.assertEqual(why["ann"], "")
        self.assertEqual(why["ben"], "A stop-loss was hit but the trade stayed open")
        self.assertEqual(why["cat"], "A position without a stop-loss")
        self.assertEqual(why["dan"], "A stop-loss was changed after it was set")

    def test_look_and_restrictions(self):
        tok = self.make(look={"theme": "dark", "up": "#00ff00", "down": "not-a-colour", "clean": True}, restrict={"indicators": True, "pine": True, "nope": True})
        g = self.api("own", f"{tok}/").json()
        self.assertEqual(g["look"], {"theme": "dark", "up": "#00ff00", "clean": True})
        self.assertEqual({k for k, v in g["restrict"].items() if v is True}, {"indicators", "pine"})
        self.assertNotIn("nope", g["restrict"])
