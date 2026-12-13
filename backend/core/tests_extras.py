"""The merge branch's features (social, posts, group chats, private messages, optimizer, GitHub) are for
premium accounts with the extras (voice and live replay): core/access.py extras_only"""
from django.test import TestCase
from rest_framework.test import APIClient

from .access import extend
from .models import TraderProfile, UserSession


class ExtrasOnlyTests(TestCase):
    def setUp(self):
        self.c = APIClient()

    def account(self, uid, months=0, tier="free"):
        p = TraderProfile.objects.create(uid=uid, name=uid, email=f"{uid}@example.com", tier=tier)
        UserSession.objects.create(user=p, session_key=f"sk-{uid}")
        if months:
            extend(p, months=months)
        return p

    def get(self, uid, path):
        return self.c.get(f"/api/users/{path.format(uid=uid)}?session_key=sk-{uid}")

    def test_only_premium_with_extras(self):
        self.account("free")
        self.account("basic", months=1, tier="basic")      # premium without voice & live replay
        self.account("pro", months=1, tier="pro")
        for path in ("social/{uid}/notifications/", "collab/{uid}/groups/", "collab/{uid}/dms/", "optimizer/{uid}/runs/"):
            for uid in ("free", "basic"):
                r = self.get(uid, path)
                self.assertEqual((r.status_code, r.json().get("error")), (403, "premium_only"), (uid, path))
            self.assertEqual(self.get("pro", path).status_code, 200, path)

    def test_own_profile_is_free(self):
        # (username, bio and photo: the profile setup after sign-up, for every account)
        self.account("free")
        r = self.get("free", "social/{uid}/me/")
        self.assertEqual(r.status_code, 200)
        r = self.c.patch("/api/users/social/free/me/?session_key=sk-free", {"username": "free_trader", "bio": "hi"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(TraderProfile.objects.get(uid="free").username, "free_trader")
        r = self.c.delete("/api/users/social/free/me/avatar/?session_key=sk-free")
        self.assertNotEqual(r.status_code, 403)

    def test_the_rest_of_the_site_is_unchanged(self):
        self.account("free")
        self.assertEqual(self.get("free", "settings/{uid}/").status_code, 200)
        self.assertEqual(self.c.get("/api/users/stats/leaderboard/backtests/").status_code, 200)

    def test_mt5_account_connecting_is_not_there(self):
        self.account("pro", months=1, tier="pro")
        for path in ("broker/{uid}/mt5/", "copy/{uid}/", "stats/{uid}/accounts/"):
            self.assertEqual(self.get("pro", path).status_code, 404, path)
