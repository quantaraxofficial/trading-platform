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

    def test_veloris_chart_open_extras_need_a_plan(self):
        self.assertFalse(has_extras(self.vc))   # (direct sign-ups: no premium extras for free)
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


@override_settings(VELORIS_HOSTS=["velorischarts.test"])
class SiteSeparationTests(TestCase):
    """People of one site never meet the other's: search, profiles, follows, collab links, leaderboards"""
    def setUp(self):
        from .models import UserSession
        self.c = APIClient()
        for uid, site in (("tpa", "tradepilot"), ("tpb", "tradepilot"), ("vca", "veloris"), ("vcb", "veloris")):
            p = TraderProfile.objects.create(uid=uid, name=f"Asha {uid}", email=f"{uid}@example.com", site=site, username=uid)
            UserSession.objects.create(user=p, session_key=f"sk-{uid}")
            if True:   # (the community needs the Pro plan or a trial, on both sites)
                from datetime import timedelta
                from django.utils import timezone
                from .models import Subscription
                Subscription.objects.create(profile=p, starts_at=timezone.now(), ends_at=timezone.now() + timedelta(days=30))

    def api(self, uid, rest, method="get", body=None, query=""):
        return getattr(self.c, method)(f"/api/users/social/{uid}/{rest}?session_key=sk-{uid}{query}", body or {}, format="json")

    def test_search_only_own_site(self):
        found = sorted(p["username"] for p in self.api("vca", "search/", query="&q=asha").json()["people"])
        self.assertEqual(found, ["vca", "vcb"])
        found = sorted(p["username"] for p in self.api("tpa", "search/", query="&q=asha").json()["people"])
        self.assertEqual(found, ["tpa", "tpb"])

    def test_other_sites_profile_and_follow_not_found(self):
        self.assertEqual(self.api("vca", "people/tpa/").status_code, 404)
        self.assertEqual(self.api("vca", "people/tpa/follow/", "post").status_code, 404)
        self.assertEqual(self.api("vca", "people/vcb/").status_code, 200)

    def test_same_username_on_each_site(self):
        self.assertEqual(self.api("vca", "me/", "patch", {"username": "tpb"}).status_code, 200)   # TradePilot's tpb doesn't count
        self.assertEqual(self.api("vcb", "me/", "patch", {"username": "tpb"}).status_code, 409)

    def test_collab_link_of_the_other_site(self):
        from .models import CollabMember, CollabRoom
        tp = TraderProfile.objects.get(uid="tpa")
        room = CollabRoom.objects.create(owner=tp, name="Gold", token="tok123", active=True)
        CollabMember.objects.create(room=room, profile=tp, role="owner")
        self.assertEqual(self.c.get("/api/users/collab/preview/tok123/", HTTP_ORIGIN="https://velorischarts.test").status_code, 404)
        self.assertEqual(self.c.get("/api/users/collab/preview/tok123/", HTTP_ORIGIN="https://tradepilot.test").status_code, 200)

    def test_followers_leaderboard_by_site(self):
        from .models import Follow
        P = lambda u: TraderProfile.objects.get(uid=u)
        Follow.objects.create(follower=P("tpb"), following=P("tpa"))
        Follow.objects.create(follower=P("vcb"), following=P("vca"))
        names = lambda origin: [r["username"] for r in self.c.get("/api/users/stats/leaderboard/followers/", HTTP_ORIGIN=origin).json()["rows"]]
        self.assertEqual(names("https://velorischarts.test"), ["vca"])
        self.assertEqual(names("https://tradepilot.test"), ["tpa"])


class SiteAdminTests(TestCase):
    def test_create_a_veloris_account_from_admin(self):
        from django.contrib.auth import get_user_model
        from . import access
        TraderProfile.objects.create(uid="tp-same", name="A", email="same@x.com")   # TradePilot's: no clash
        admin = get_user_model().objects.create_superuser("boss", "b@x.com", "x-pass-123")
        self.client.force_login(admin)
        with patch.object(access, "create_login", return_value="vc-uid") as made:
            r = self.client.post("/admin/core/traderprofile/create-account/", {
                "site": "veloris", "name": "Buyer", "login": "same@x.com", "months": 1, "days": 0, "amount": "", "note": "",
                "phone": "", "plan": "pro", "device_policy": "", "max_devices": 0})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(made.call_args.args[3], "veloris")   # (its sign-in made in VelorisCharts' Firebase project)
        self.assertEqual(TraderProfile.objects.get(uid="vc-uid").site, "veloris")

    def test_site_names(self):
        from .sites import site_name
        self.assertEqual(site_name(TraderProfile(site="veloris")), "VelorisCharts")
        self.assertEqual(site_name(TraderProfile()), "Charts")


@override_settings(ALLOWED_HOSTS=["testserver", "admin.velorischart.com"], VELORIS_ADMIN_HOSTS=["admin.velorischart.com"])
class VelorisAdminTests(TestCase):
    """admin.velorischart.com: the same admin, set up for VelorisCharts"""
    def setUp(self):
        from django.contrib.auth import get_user_model
        self.client.force_login(get_user_model().objects.create_superuser("boss", "b@x.com", "x-pass-123"))
        TraderProfile.objects.create(uid="t1", name="Tara", email="t@x.com")
        TraderProfile.objects.create(uid="v1", name="Vera", email="v@x.com", site="veloris")

    def test_traders_list_shows_veloris_accounts(self):
        r = self.client.get("/admin/core/traderprofile/", HTTP_HOST="admin.velorischart.com", secure=True)
        self.assertEqual(r.status_code, 302)
        self.assertIn("site__exact=veloris", r["Location"])
        r = self.client.get(r["Location"], HTTP_HOST="admin.velorischart.com", secure=True)
        self.assertContains(r, "Vera")
        self.assertNotContains(r, "Tara")
        self.assertContains(r, "VelorisCharts admin")

    def test_tradepilot_admin_unchanged(self):
        r = self.client.get("/admin/core/traderprofile/", secure=True)
        self.assertEqual(r.status_code, 200)
        self.assertContains(r, "Admin")
        self.assertNotContains(r, "TradePilot admin")

    def test_create_account_defaults_to_veloris(self):
        r = self.client.get("/admin/core/traderprofile/create-account/", HTTP_HOST="admin.velorischart.com", secure=True)
        self.assertContains(r, '<option value="veloris" selected>')

    def test_root_opens_the_admin(self):
        self.assertEqual(self.client.get("/", HTTP_HOST="admin.velorischart.com", secure=True)["Location"], "/admin/")
        self.assertEqual(self.client.get("/", secure=True).status_code, 404)

    def test_other_pages_show_veloris_data_only(self):
        from datetime import date
        from core.models import ContactMessage, SiteTime
        tara, vera = TraderProfile.objects.get(uid="t1"), TraderProfile.objects.get(uid="v1")
        SiteTime.objects.create(profile=tara, day=date.today(), seconds=100, active_seconds=50)
        SiteTime.objects.create(profile=vera, day=date.today(), seconds=200, active_seconds=80)
        ContactMessage.objects.create(profile=tara, name="Tara", email="t@x.com", message="from tradepilot")
        ContactMessage.objects.create(profile=vera, name="Vera", email="v@x.com", message="from veloris")
        v = dict(HTTP_HOST="admin.velorischart.com", secure=True)
        r = self.client.get("/admin/core/contactmessage/", **v)
        self.assertContains(r, "Vera")
        self.assertNotContains(r, "Tara")
        r = self.client.get("/admin/core/contactmessage/")   # TradePilot's admin: everything, as before
        self.assertContains(r, "Tara")
        for url in ("/admin/core/siteanalytics/report/", "/admin/core/siteanalytics/live/", "/admin/core/timeonsite/", "/admin/core/tradersource/", "/admin/core/earning/"):
            r = self.client.get(url, **v)
            self.assertIn(r.status_code, (200, 302), url)
            if r.status_code == 200:
                self.assertNotIn(b"Tara", r.content, url)

    def test_joined_filter_orders_traders(self):
        from datetime import timedelta
        from django.utils import timezone
        TraderProfile.objects.create(uid="v2", name="Vanya", email="v2@x.com", site="veloris")
        TraderProfile.objects.filter(uid="v1").update(created_at=timezone.now() - timedelta(days=30))
        v = dict(HTTP_HOST="admin.velorischart.com", secure=True)
        r = self.client.get("/admin/core/traderprofile/?site__exact=veloris&joined=latest", **v).content.decode()
        self.assertLess(r.index("Vanya"), r.index("Vera"))
        r = self.client.get("/admin/core/traderprofile/?site__exact=veloris&joined=oldest", **v).content.decode()
        self.assertLess(r.index("Vera"), r.index("Vanya"))
