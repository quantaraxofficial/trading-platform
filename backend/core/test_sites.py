"""One backend, two sites with separate accounts (TraderProfile.site): VelorisCharts' accounts get every
Pro feature but live replay; TradePilot's keep their plans; the same email may have one of each"""
from unittest.mock import patch

from django.db import IntegrityError, transaction
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .access import access_of, has_extras, has_live_replay, is_locked
from .models import LockedFeature, TraderProfile


class SiteAccessTests(TestCase):
    def setUp(self):
        LockedFeature.objects.update_or_create(key="collab", defaults={"label": "Collab", "locked": True})
        self.tp = TraderProfile.objects.create(uid="tp1", name="A", email="same@example.com")
        self.vc = TraderProfile.objects.create(uid="vc1", name="A", email="same@example.com", site="veloris")

    def test_tradepilot_unchanged(self):
        self.assertFalse(has_extras(self.tp))
        self.assertTrue(is_locked(self.tp, "collab"))

    def test_veloris_everything_but_live_replay(self):
        self.assertTrue(has_extras(self.vc))
        self.assertFalse(is_locked(self.vc, "collab"))
        self.assertFalse(has_live_replay(self.vc))
        self.assertEqual(access_of(self.vc)["locked"], [])

    def test_email_unique_per_site(self):
        with transaction.atomic(), self.assertRaises(IntegrityError):
            TraderProfile.objects.create(uid="vc2", name="B", email="same@example.com", site="veloris")


@override_settings(ALLOW_UNVERIFIED_SIGNIN=False)
class SiteSignInTests(TestCase):
    def test_site_from_token_project(self):
        c = APIClient()
        with patch("core.views.verified_claims", return_value={"user_id": "vcx", "email": "x@example.com", "_site": "veloris"}):
            r = c.post("/api/users/sync/", {"uid": "vcx", "id_token": "t"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(TraderProfile.objects.get(uid="vcx").site, "veloris")

    def test_uid_cannot_switch_site(self):
        TraderProfile.objects.create(uid="tpx", name="A", email="y@example.com")
        c = APIClient()
        with patch("core.views.verified_claims", return_value={"user_id": "tpx", "email": "y@example.com", "_site": "veloris"}):
            r = c.post("/api/users/sync/", {"uid": "tpx", "id_token": "t"}, format="json")
        self.assertEqual(r.status_code, 401)
