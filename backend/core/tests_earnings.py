"""Earnings (core/earnings.py and its admin page)"""
from datetime import datetime, timedelta
from decimal import Decimal

from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone

from . import earnings
from .models import Subscription, TraderProfile


class EarningsTests(TestCase):
    def test_amounts_read(self):
        P = earnings.parse_amount
        self.assertEqual(P("₹1,500 UPI"), (Decimal("1500"), "INR"))
        self.assertEqual(P("1,50,000"), (Decimal("150000"), "INR"))
        self.assertEqual(P("$20"), (Decimal("20"), "USD"))
        self.assertEqual(P("2.5k gpay"), (Decimal("2500.0"), "INR"))
        self.assertEqual(P("1 lakh"), (Decimal("100000"), "INR"))
        self.assertIsNone(P("free"))
        self.assertIsNone(P(""))

    def test_report_and_page(self):
        p = TraderProfile.objects.create(uid="e1", name="Ravi", email="e@test.invalid")
        now = datetime(2026, 11, 12, 15, 0, tzinfo=earnings.IST)
        def pay(amount, when):
            s = Subscription.objects.create(profile=p, starts_at=timezone.now(), ends_at=timezone.now() + timedelta(days=30), months=1, amount=amount)
            Subscription.objects.filter(pk=s.pk).update(created_at=when)
        pay("₹1,500 UPI", datetime(2026, 11, 3, 10, tzinfo=earnings.IST))
        pay("₹999", datetime(2026, 10, 20, tzinfo=earnings.IST))
        pay("$20", datetime(2026, 11, 5, tzinfo=earnings.IST))
        pay("₹500", datetime(2025, 12, 31, tzinfo=earnings.IST))
        pay("paid", datetime(2026, 11, 6, tzinfo=earnings.IST))
        pay("", datetime(2026, 11, 7, tzinfo=earnings.IST))            # (no amount: not money)
        r = earnings.report(now=now)
        cards = {c[0]: c[1] for c in r["cards"]}
        self.assertEqual(cards["This month (Nov)"], {"INR": Decimal("1500"), "USD": Decimal("20")})
        self.assertEqual(cards["Last month (Oct)"], {"INR": Decimal("999")})
        self.assertEqual(cards["This year (2026)"], {"INR": Decimal("2499"), "USD": Decimal("20")})
        self.assertEqual(cards["All time"]["INR"], Decimal("2999"))
        self.assertEqual(len(r["unreadable"]), 1)
        self.client.force_login(User.objects.create_superuser("adm", "adm@test.invalid", "pw"))
        page = self.client.get("/admin/core/earning/")
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, "Month by month")
        self.assertContains(page, "be read (1)")
        self.assertContains(page, "5 Nov, 00:00")                     # (Indian time)
