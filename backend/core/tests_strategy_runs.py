from django.test import TestCase
from rest_framework.test import APIClient

from .models import StrategyRun, TraderProfile, UserSession


class StrategyRunTests(TestCase):
    def test_kept_once_per_code(self):
        from .auth import new_session_key
        p = TraderProfile.objects.create(uid="u1", name="u1", email="u1@test.invalid")
        c = APIClient()
        r = c.post("/api/users/strategy-run/", {"code": "strategy('x')"}, format="json")
        self.assertEqual(StrategyRun.objects.count(), 0)   # signed out: not kept
        key = new_session_key()
        UserSession.objects.create(user=p, session_key=key)
        for _ in range(2):
            c.post(f"/api/users/strategy-run/?session_key={key}", {"code": "strategy('x')", "name": "X", "saved": False},
                   format="json", HTTP_ORIGIN="https://velorischart.com")
        c.post(f"/api/users/strategy-run/?session_key={key}", {"code": "strategy('y')"}, format="json")
        self.assertEqual(StrategyRun.objects.count(), 2)
        x = StrategyRun.objects.get(name="X")
        self.assertEqual((x.runs, x.site, x.saved), (2, "veloris", False))
