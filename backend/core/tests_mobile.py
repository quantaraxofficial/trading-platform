"""The mobile terminal's trading engine (core/mobile.py), with prices set by the test"""
from datetime import timedelta
from unittest import mock

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIRequestFactory

from . import market, mobile
from .models import MobileReplay, MobileAccount, MobileDeal, MobileOrder, MobilePosition, Subscription, TraderProfile


def prices(**quotes):
    """market.LIVE for these symbols: {"EURUSD": (bid, ask), …}"""
    return {s: {"bid": b, "ask": a, "t": 0, "rx": 0} for s, (b, a) in quotes.items()}


class MobileEngineTests(TestCase):
    def setUp(self):
        self.p = TraderProfile.objects.create(uid="m-test", name="T", email="m@test.invalid")
        Subscription.objects.create(profile=self.p, starts_at=timezone.now(), ends_at=timezone.now() + timedelta(days=36500))
        self.acc = mobile.account_of(self.p)
        self.live = prices(EURUSD=(1.10000, 1.10010), USDJPY=(150.000, 150.010), EURJPY=(165.000, 165.020), XAUUSD=(4000.00, 4000.20))
        self.patches = [mock.patch.object(market, "LIVE", self.live), mock.patch.object(market, "live_age", return_value=1.0)]
        for x in self.patches:
            x.start()
        mobile.invalidate()

    def tearDown(self):
        for x in self.patches:
            x.stop()

    def test_market_buy_fills_at_ask_and_profit_in_usd(self):
        pos = mobile._open(mobile.Ctx(self.acc), "EURUSD", "buy", mobile.Decimal("1.00"), None, None)
        self.assertAlmostEqual(pos.open_price, 1.10010)
        self.live["EURUSD"].update(bid=1.10110, ask=1.10120)
        s = mobile.snapshot(mobile.Ctx(self.acc))
        self.assertAlmostEqual(s["positions"][0]["profit"], 100.0, places=2)      # 10 pips × 100k × 1 lot
        self.assertAlmostEqual(s["margin"], 1.10120 * 100000 / 100, places=2)

    def test_yen_cross_profit_converted_through_usdjpy(self):
        pos = mobile._open(mobile.Ctx(self.acc), "EURJPY", "sell", mobile.Decimal("0.10"), None, None)
        self.assertAlmostEqual(pos.open_price, 165.000)
        self.live["EURJPY"].update(bid=164.880, ask=164.900)                       # 0.1 JPY in the seller's favour
        profit = mobile.snapshot(mobile.Ctx(self.acc))["positions"][0]["profit"]
        self.assertAlmostEqual(profit, 0.1 * 100000 * 0.1 / 150.005, places=2)

    def test_close_books_profit_and_deals(self):
        pos = mobile._open(mobile.Ctx(self.acc), "XAUUSD", "buy", mobile.Decimal("0.10"), None, None)
        self.live["XAUUSD"].update(bid=4010.20, ask=4010.40)
        mobile._close(mobile.Ctx(self.acc), pos)
        self.acc.refresh_from_db()
        self.assertEqual(self.acc.balance, mobile.Decimal("100100.00"))            # 10.00 × 100 oz × 0.1
        self.assertEqual(MobileDeal.objects.filter(account=self.acc).count(), 2)
        self.assertEqual(mobile.snapshot(mobile.Ctx(self.acc))["positions"], [])

    def test_stop_loss_and_take_profit_trigger_on_ticks(self):
        buy = mobile._open(mobile.Ctx(self.acc), "EURUSD", "buy", mobile.Decimal("0.10"), 1.09900, 1.10200)
        sell = mobile._open(mobile.Ctx(self.acc), "XAUUSD", "sell", mobile.Decimal("0.01"), 4010.00, 3990.00)
        mobile._last_check.clear()
        mobile.check_symbol("EURUSD", 1.09890, 1.09900)                            # bid at the buy's SL
        mobile.check_symbol("XAUUSD", 3989.80, 3990.00)                            # ask at the sell's TP
        buy.refresh_from_db(); sell.refresh_from_db()
        self.assertEqual((buy.close_reason, sell.close_reason), ("sl", "tp"))

    def test_pending_buy_limit_fills_when_reached(self):
        o = MobileOrder.objects.create(account=self.acc, symbol="EURUSD", kind="buy_limit", volume=mobile.Decimal("0.10"),
                                       price=1.09950, status="placed", created_at=timezone.now())
        mobile.invalidate(); mobile._last_check.clear()
        mobile.check_symbol("EURUSD", 1.09990, 1.10000)                            # not yet
        o.refresh_from_db(); self.assertEqual(o.status, "placed")
        self.live["EURUSD"].update(bid=1.09940, ask=1.09950)
        mobile._last_check.clear()
        mobile.check_symbol("EURUSD", 1.09940, 1.09950)
        o.refresh_from_db()
        self.assertEqual(o.status, "filled")
        self.assertEqual(o.position.open_price, 1.09950)

    def test_wrong_side_stops_and_margin_are_refused(self):
        with self.assertRaises(mobile.TradeError):
            mobile._open(mobile.Ctx(self.acc), "EURUSD", "buy", mobile.Decimal("1.00"), 1.10100, None)     # SL above the bid
        with self.assertRaises(mobile.TradeError):
            mobile._open(mobile.Ctx(self.acc), "XAUUSD", "buy", mobile.Decimal("30.00"), None, None)      # 30 lots of gold: 1.2M margin

    def test_api_only_for_unlimited_access(self):
        f = APIRequestFactory()
        with mock.patch.object(mobile, "require_session", return_value=(self.p, None)):
            r = mobile.place(f.post("/x/", {"symbol": "EURUSD", "kind": "buy", "volume": 0.01}, format="json"), self.p.uid)
            self.assertEqual(r.status_code, 200)
            self.assertEqual(len(r.data["state"]["positions"]), 1)
        other = TraderProfile.objects.create(uid="m-free", name="F", email="f@test.invalid")
        Subscription.objects.create(profile=other, starts_at=timezone.now(), ends_at=timezone.now() + timedelta(days=30))
        with mock.patch.object(mobile, "require_session", return_value=(other, None)):
            r = mobile.state(f.get("/x/"), other.uid)
            self.assertEqual(r.status_code, 404)


class MobileReplayTests(TestCase):
    """Trading in the past on gold: the stored ticks (mocked here) price it and trigger its stops"""
    T0 = mobile.REPLAY_FROM + 3600

    def setUp(self):
        self.p = TraderProfile.objects.create(uid="r-test", name="T", email="r@test.invalid")
        Subscription.objects.create(profile=self.p, starts_at=timezone.now(), ends_at=timezone.now() + timedelta(days=36500))
        self.acc = mobile.account_of(self.p)
        # ticks every second from T0: gold rising 0.10 a second, spread 0.20
        self.ticks = [(self.T0 + i, 4000 + i * 0.1, 4000.2 + i * 0.1) for i in range(600)]
        self.patches = [
            mock.patch.object(mobile, "ticks_between", side_effect=lambda s, f, t, limit=mobile.MAX_ADVANCE_TICKS: [x for x in self.ticks if f < x[0] <= t][:limit]),
            mock.patch.object(mobile, "tick_at", side_effect=lambda s, t: next(((b, a) for (x, b, a) in reversed(self.ticks) if x <= t), None)),
            mock.patch.object(market, "LIVE", {}),
            mock.patch.object(mobile, "require_session", return_value=(self.p, None)),
        ]
        for x in self.patches:
            x.start()
        self.f = APIRequestFactory()

    def tearDown(self):
        for x in self.patches:
            x.stop()

    def start(self, t=None):
        r = mobile.replay_start(self.f.post("/x/", {"symbol": "XAUUSD", "time": t or self.T0}, format="json"), self.p.uid)
        self.assertEqual(r.status_code, 200, r.data)
        return r.data["replay"]["id"]

    def test_only_gold_from_nov_10(self):
        r = mobile.replay_start(self.f.post("/x/", {"symbol": "EURUSD", "time": self.T0}, format="json"), self.p.uid)
        self.assertEqual(r.status_code, 400)
        r = mobile.replay_start(self.f.post("/x/", {"symbol": "XAUUSD", "time": mobile.REPLAY_FROM - 86400}, format="json"), self.p.uid)
        self.assertEqual(r.status_code, 400)

    def test_order_priced_at_the_replay_moment_and_kept_apart(self):
        rid = self.start()
        r = mobile.place(self.f.post("/x/", {"symbol": "XAUUSD", "kind": "buy", "volume": 0.1, "replay": rid, "at": self.T0 + 100}, format="json"), self.p.uid)
        self.assertEqual(r.status_code, 200, r.data)
        self.assertAlmostEqual(r.data["price"], 4010.2)                          # the ask 100 s in, not a live price
        live = mobile.state(self.f.get("/x/"), self.p.uid)
        self.assertEqual(live.data["positions"], [])                             # the live account doesn't see it
        s = mobile.state(self.f.get("/x/", {"replay": rid, "at": self.T0 + 200}), self.p.uid).data
        self.assertAlmostEqual(s["positions"][0]["profit"], (4020.0 - 4010.2) * 100 * 0.1, places=2)

    def test_take_profit_fills_at_the_tick_that_reaches_it(self):
        rid = self.start()
        mobile.place(self.f.post("/x/", {"symbol": "XAUUSD", "kind": "buy", "volume": 0.1, "tp": 4015, "replay": rid, "at": self.T0 + 10}, format="json"), self.p.uid)
        s = mobile.replay_advance(self.f.post("/x/", {"to": self.T0 + 500}, format="json"), self.p.uid, rid).data
        self.assertEqual(s["positions"], [])
        pos = MobilePosition.objects.get(replay_id=rid)
        self.assertEqual(pos.close_reason, "tp")
        self.assertAlmostEqual(pos.close_price, 4015.0)                          # tick 150, not the last one
        self.assertEqual(pos.close_time.timestamp(), self.T0 + 150)
        rep = MobileReplay.objects.get(pk=rid)
        self.assertEqual(rep.balance, mobile.Decimal("100000") + mobile.Decimal("138.00"))                 # (4015 − 4001.20) × 100 oz × 0.1
        self.acc.refresh_from_db()
        self.assertEqual(self.acc.balance, mobile.Decimal("100000"))             # the live balance untouched

    def test_pending_order_fills_then_its_stop(self):
        rid = self.start()
        mobile.place(self.f.post("/x/", {"symbol": "XAUUSD", "kind": "sell_limit", "volume": 0.01, "price": 4020, "sl": 4030,
                                         "replay": rid, "at": self.T0}, format="json"), self.p.uid)
        mobile.replay_advance(self.f.post("/x/", {"to": self.T0 + 599}, format="json"), self.p.uid, rid)
        o = MobileOrder.objects.get(replay_id=rid, kind="sell_limit")
        self.assertEqual(o.status, "filled")
        self.assertAlmostEqual(o.position.open_price, 4020.0)
        o.position.refresh_from_db()
        self.assertEqual(o.position.close_reason, "sl")
