"""Shared settings files (core/shared_settings.py)"""
from django.test import TestCase
from rest_framework.test import APIClient

from .access import extend
from .models import SharedSettings, TraderProfile, UserSession

FILE = {"app": "tradepilot-settings", "version": 1, "exported_at": "2026-11-22T10:00:00Z",
        "account": {"name": "Asha", "email": "asha@example.com"},
        "settings": {"tv:chartSettings": "{\"a\":1}", "tv:widgetLayout": "{}", "tv:floatingPanels": "{}",
                     "tv:alert-notify": "{\"telegram\":\"secret\"}", "tv:watchlists": "[]", "tv:layouts": "[]"},
        "drawing_templates": [{"tool_type": "fib_retracement", "name": "default", "settings": {"lineWidth": 2}}]}


class SharedSettingsTests(TestCase):
    def setUp(self):
        self.c = APIClient()
        for uid, months in (("asha", 1), ("ravi", 1), ("free", 0)):
            p = TraderProfile.objects.create(uid=uid, name=uid.title(), email=f"{uid}@example.com", tier="pro")
            UserSession.objects.create(user=p, session_key=f"sk-{uid}")
            if months:
                extend(p, months=months)

    def url(self, uid, rest=""):
        return f"/api/users/shared-settings/{uid}/{rest}?session_key=sk-{uid}"

    def test_share_find_apply_remove(self):
        r = self.c.post(self.url("asha"), {"name": "Night desk", "description": "dark, floating chats", "data": FILE}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        sid = r.json()["id"]
        stored = SharedSettings.objects.get(id=sid).data
        # private parts never stored: alert delivery, watchlists, chart tabs, the owner's email
        self.assertEqual(set(stored["settings"]), {"tv:chartSettings", "tv:widgetLayout", "tv:floatingPanels"})
        self.assertNotIn("account", stored)
        found = self.c.get(self.url("ravi") + "&q=night").json()
        self.assertEqual([i["name"] for i in found["items"]], ["Night desk"])
        got = self.c.get(self.url("ravi", f"{sid}/")).json()
        self.assertEqual(got["data"]["drawing_templates"][0]["settings"]["lineWidth"], 2)
        self.assertEqual(SharedSettings.objects.get(id=sid).uses, 1)
        self.assertEqual(self.c.delete(self.url("ravi", f"{sid}/")).status_code, 403)
        self.assertEqual(self.c.delete(self.url("asha", f"{sid}/")).status_code, 204)

    def test_not_a_settings_file(self):
        r = self.c.post(self.url("asha"), {"name": "x", "data": {"app": "other"}}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_premium_with_the_extras_only(self):
        r = self.c.get(self.url("free"))
        self.assertEqual((r.status_code, r.json()["error"]), (403, "premium_only"))
