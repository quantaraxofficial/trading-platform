from datetime import datetime, timedelta, timezone as tz

from django.contrib.auth.models import User
from django.test import TestCase

from . import admin_notices
from .feed_watch import check, market_open
from .models import FeedOutage


class FeedWatchTests(TestCase):
    def test_hours(self):
        wed = datetime(2026, 12, 2, 12, 0, tzinfo=tz.utc)
        sat = datetime(2026, 12, 5, 12, 0, tzinfo=tz.utc)
        self.assertTrue(market_open("XAUUSD", wed))
        self.assertFalse(market_open("XAUUSD", sat))
        self.assertFalse(market_open("XAUUSD", wed.replace(hour=21, minute=30)))
        self.assertFalse(market_open("XAUUSD", wed.replace(hour=22, minute=30)))   # (winter break)
        self.assertTrue(market_open("XAUUSD", wed.replace(hour=23, minute=15)))
        self.assertFalse(market_open("USDINR", wed.replace(hour=1, minute=0)))   # (rupee hours)
        self.assertTrue(market_open("USDINR", wed.replace(hour=3, minute=0)))
        self.assertTrue(market_open("BTCUSDT", sat))
        self.assertFalse(market_open("NIFTY", wed))
        self.assertTrue(market_open("NIFTY", wed.replace(hour=5)))
        self.assertFalse(market_open("NIFTY50", wed.replace(hour=12)))

    def test_outage_opens_notifies_and_closes(self):
        now = datetime(2026, 12, 2, 12, 0, tzinfo=tz.utc)
        check(now, {"XAUUSD": now - timedelta(minutes=10), "EURUSD": now - timedelta(seconds=30)})
        check(now + timedelta(minutes=1), {"XAUUSD": now - timedelta(minutes=10)})
        self.assertEqual(list(FeedOutage.objects.values_list("symbol", flat=True)), ["XAUUSD"])
        admin = User.objects.create_superuser("a", "a@x.test", "p")
        st = admin_notices.state(admin)
        feeds = [k for k in st["kinds"] if k["kind"] == "feeds"][0]
        self.assertEqual(feeds["count"], 1)
        check(now + timedelta(minutes=2), {"XAUUSD": now + timedelta(minutes=2)})
        self.assertIsNotNone(FeedOutage.objects.get().resumed_at)

    def test_weekend_gap_is_not_an_outage(self):
        sat = datetime(2026, 12, 5, 12, 0, tzinfo=tz.utc)
        check(sat, {"XAUUSD": sat - timedelta(hours=15)})
        mon = datetime(2026, 12, 7, 9, 0, tzinfo=tz.utc)
        check(mon, {"XAUUSD": datetime(2026, 12, 4, 20, 54, tzinfo=tz.utc)})  # closed Fri, not back Mon: stopped
        self.assertEqual(FeedOutage.objects.count(), 1)
