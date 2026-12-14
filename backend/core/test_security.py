"""Security hardening: sign-in (verified email, server-issued session keys, idle expiry), injection
into the live-data queries, feedback uploads, request limits and forged client IPs."""
import io
from datetime import timedelta
from unittest import mock

from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import RequestFactory, TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from .middleware import get_client_ip
from .models import FeedbackMessage, TraderProfile, UserSession


def png_bytes():
    from PIL import Image
    buf = io.BytesIO()
    Image.new("RGB", (4, 4), (200, 10, 10)).save(buf, "PNG")
    return buf.getvalue()


class SignInTests(TestCase):
    def setUp(self):
        cache.clear()
        self.c = APIClient()

    def sync(self, body, claims):
        with mock.patch("core.views.verified_claims", return_value=claims):
            return self.c.post("/api/users/sync/", {"id_token": "x", **body}, format="json")

    def test_new_firebase_project_keeps_the_account(self):
        # VelorisCharts moved to a new Firebase project: the same Google account signs in with a new
        # uid; its profile (same site, same verified email) moves to it, with its data and sessions
        old = TraderProfile.objects.create(uid="old-uid", site="veloris", name="Q", email="q@example.com", tier="pro")
        UserSession.objects.create(user=old, session_key="k-old")
        r = self.sync({"uid": "new-uid", "session_key": "k-old"},
                      {"user_id": "new-uid", "email": "Q@example.com", "email_verified": True, "_site": "veloris"})
        self.assertEqual(r.status_code, 200)
        p = TraderProfile.objects.get(id=old.id)
        self.assertEqual((p.uid, p.tier), ("new-uid", "pro"))
        self.assertEqual(TraderProfile.objects.filter(site="veloris").count(), 1)
        self.assertEqual(r.json()["session_key"], "k-old")      # (the same browser keeps its session)
        self.assertEqual(self.c.get("/api/users/user/new-uid/?session_key=k-old").status_code, 200)

    def test_veloris_new_device_signs_the_old_one_out(self):
        p = TraderProfile.objects.create(uid="v1", site="veloris", name="V", email="v@example.com")
        UserSession.objects.create(user=p, session_key="k-first", visitor_id="dev-a")
        r = self.sync({"uid": "v1", "visitor_id": "dev-b"}, {"user_id": "v1", "email": "v@example.com", "_site": "veloris"})
        self.assertEqual(r.status_code, 200)
        self.assertNotIn("limit_reached", r.json())
        self.assertEqual(list(UserSession.objects.filter(user=p).values_list("session_key", flat=True)), [r.json()["session_key"]])

    def test_unverified_email_does_not_take_an_account(self):
        TraderProfile.objects.create(uid="owner", site="veloris", name="Q", email="q@example.com")
        r = self.sync({"uid": "intruder"}, {"user_id": "intruder", "email": "q@example.com", "email_verified": False, "_site": "veloris"})
        self.assertNotEqual(r.status_code, 200)
        self.assertTrue(TraderProfile.objects.filter(uid="owner").exists())
        self.assertFalse(TraderProfile.objects.filter(uid="intruder").exists())

    def test_other_site_account_is_not_moved(self):
        TraderProfile.objects.create(uid="tp-uid", site="tradepilot", name="Q", email="q@example.com")
        r = self.sync({"uid": "vc-uid"}, {"user_id": "vc-uid", "email": "q@example.com", "email_verified": True, "_site": "veloris"})
        self.assertEqual(r.status_code, 200)
        self.assertTrue(TraderProfile.objects.filter(uid="tp-uid", site="tradepilot").exists())
        self.assertTrue(TraderProfile.objects.filter(uid="vc-uid", site="veloris").exists())

    def test_email_comes_from_the_token_and_keys_from_the_server(self):
        r = self.sync({"uid": "u1", "email": "boss@bank.example", "name": "Asha", "session_key": "chosen-by-browser"},
                      {"user_id": "u1", "email": "asha@example.com"})
        self.assertEqual(r.status_code, 200)
        p = TraderProfile.objects.get(uid="u1")
        self.assertEqual(p.email, "asha@example.com")       # not the email the request claimed
        key = r.json()["session_key"]
        self.assertGreaterEqual(len(key), 40)
        self.assertNotEqual(key, "chosen-by-browser")
        self.assertFalse(UserSession.objects.filter(session_key="chosen-by-browser").exists())
        # Signing in again with that key keeps it
        r2 = self.sync({"uid": "u1", "session_key": key}, {"user_id": "u1", "email": "asha@example.com"})
        self.assertEqual(r2.json()["session_key"], key)
        self.assertEqual(UserSession.objects.filter(user=p).count(), 1)

    def test_one_device_per_account(self):
        claims = {"user_id": "u1", "email": "a@example.com"}
        k1 = self.sync({"uid": "u1"}, claims).json()["session_key"]
        # a second device is refused, even asking to take over
        self.assertTrue(self.sync({"uid": "u1"}, claims).json()["limit_reached"])
        self.assertTrue(self.sync({"uid": "u1", "force": True}, claims).json()["limit_reached"])
        self.assertEqual(list(UserSession.objects.filter(user__uid="u1").values_list("session_key", flat=True)), [k1])
        # the first device signing in again keeps its key
        self.assertEqual(self.sync({"uid": "u1", "session_key": k1}, claims).json()["session_key"], k1)
        # signed out there, another device may sign in
        self.c.post(f"/api/users/sign-out/u1/", {"session_key": k1}, format="json")
        k2 = self.sync({"uid": "u1"}, claims).json()["session_key"]
        self.assertNotEqual(k2, k1)
        # an unused session (past the idle days) doesn't block a new device
        UserSession.objects.filter(session_key=k2).update(last_active=timezone.now() - timedelta(days=31))
        self.assertIn("session_key", self.sync({"uid": "u1"}, claims).json())

    def test_same_browser_signing_in_twice_is_one_device(self):
        # the page signs in twice while it starts, before keeping the first key: the same browser
        # (visitor id) is the same device — 'One at a time' doesn't sign it out, one device isn't refused
        claims = {"user_id": "u1", "email": "a@example.com"}
        self.sync({"uid": "u1", "visitor_id": "vA"}, claims)
        TraderProfile.objects.filter(uid="u1").update(device_policy="single")
        k1 = self.sync({"uid": "u1", "visitor_id": "vA"}, claims).json()["session_key"]
        k2 = self.sync({"uid": "u1", "visitor_id": "vA"}, claims).json()["session_key"]
        keys = set(UserSession.objects.filter(user__uid="u1").values_list("session_key", flat=True))
        self.assertTrue({k1, k2} <= keys)
        # another browser (same user agent, another visitor id) still takes over
        self.sync({"uid": "u1", "visitor_id": "vB"}, claims)
        self.assertFalse(UserSession.objects.filter(session_key__in=[k1, k2]).exists())
        # one device: the same browser again isn't refused, another one is
        TraderProfile.objects.filter(uid="u1").update(device_policy="")
        UserSession.objects.filter(user__uid="u1").delete()
        self.sync({"uid": "u1", "visitor_id": "vA"}, claims)
        self.assertIn("session_key", self.sync({"uid": "u1", "visitor_id": "vA"}, claims).json())
        self.assertTrue(self.sync({"uid": "u1", "visitor_id": "vC"}, claims).json()["limit_reached"])

    def test_lifetime_accounts_have_no_device_limit(self):
        from datetime import timedelta as td
        from core.models import Subscription, TraderProfile
        claims = {"user_id": "life", "email": "life@example.com"}
        self.sync({"uid": "life"}, claims)
        p = TraderProfile.objects.get(uid="life")
        Subscription.objects.create(profile=p, starts_at=timezone.now(), ends_at=timezone.now() + td(days=36500))
        keys = [self.sync({"uid": "life"}, claims).json().get("session_key") for _ in range(3)]
        self.assertTrue(all(keys))
        self.assertEqual(UserSession.objects.filter(user=p).count(), 4)

    def test_idle_session_ends_and_unknown_users_look_the_same(self):
        p = TraderProfile.objects.create(uid="u2", name="B", email="b@example.com")
        s = UserSession.objects.create(user=p, session_key="k" * 43)
        self.assertEqual(self.c.get(f"/api/users/user/u2/?session_key={'k' * 43}").status_code, 200)
        UserSession.objects.filter(id=s.id).update(last_active=timezone.now() - timedelta(days=31))
        self.assertEqual(self.c.get(f"/api/users/user/u2/?session_key={'k' * 43}").status_code, 401)
        self.assertFalse(UserSession.objects.filter(id=s.id).exists())
        # A user that doesn't exist answers exactly like a wrong key (no probing for accounts)
        r = self.c.get("/api/users/user/nobody/?session_key=whatever")
        self.assertEqual((r.status_code, r.json()), (401, {"error": "Session expired or logged out from another device"}))

    def test_token_issuer_is_checked(self):
        import base64, json
        from .auth import verified_claims
        tok = lambda aud: "h." + base64.urlsafe_b64encode(json.dumps({"aud": aud}).encode()).decode().rstrip("=") + ".s"
        fake = {"user_id": "u1", "iss": "https://securetoken.google.com/someone-elses-project", "aud": "quantarax"}
        with mock.patch("google.oauth2.id_token.verify_firebase_token", return_value=fake):
            self.assertIsNone(verified_claims(tok("quantarax")))
        good = {**fake, "iss": "https://securetoken.google.com/quantarax"}
        with mock.patch("google.oauth2.id_token.verify_firebase_token", return_value=good):
            c = verified_claims(tok("quantarax"))
            self.assertEqual((c["user_id"], c["_site"]), ("u1", "tradepilot"))
        # VelorisCharts' project: its own site; a project of neither site is refused
        vc = {"user_id": "u2", "iss": "https://securetoken.google.com/velorischarts", "aud": "velorischarts"}
        with mock.patch("google.oauth2.id_token.verify_firebase_token", return_value=vc):
            self.assertEqual(verified_claims(tok("velorischarts"))["_site"], "veloris")
            self.assertIsNone(verified_claims(tok("someone-elses-project")))

    @override_settings(REST_FRAMEWORK={"DEFAULT_THROTTLE_CLASSES": ["core.throttles.ApiThrottle"],
                                       "DEFAULT_THROTTLE_RATES": {"api": "1000/min", "signin": "3/min", "report": "100/min", "feedback": "10/hour", "upload": "10/hour"}})
    def test_sign_in_is_rate_limited(self):
        from rest_framework.settings import api_settings
        api_settings.reload()
        try:
            from .throttles import SignInThrottle
            SignInThrottle.THROTTLE_RATES = api_settings.DEFAULT_THROTTLE_RATES
            codes = [self.c.post("/api/users/sync/", {"uid": "u9", "id_token": "bad"}, format="json").status_code for _ in range(5)]
        finally:
            api_settings.reload()
            SignInThrottle.THROTTLE_RATES = api_settings.DEFAULT_THROTTLE_RATES
        self.assertEqual(codes, [401, 401, 401, 429, 429])


class LiveDataInjectionTests(TestCase):
    def setUp(self):
        cache.clear()
        self.c = APIClient()

    def test_candles_refuse_anything_but_a_symbol(self):
        # (candles come from core.market since the live Vantage feed)
        ch = mock.Mock()
        ch._session.post.return_value.text = '{"data": []}'
        with mock.patch("core.market._ch", return_value=ch), mock.patch("core.market._db", return_value="ticks"):
            for evil in ["XAUUSD' OR 1=1 --", "x\\' UNION SELECT", 'A"B', "AAPL;DROP TABLE x", "a" * 40]:
                r = self.c.get("/api/users/live/candles/", {"symbol": evil, "interval": "1min"})
                self.assertEqual(r.status_code, 400, evil)
            for evil in ["1min' OR 1=1", "7x", "20s"]:
                r = self.c.get("/api/users/live/candles/", {"symbol": "XAUUSD", "interval": evil})
                self.assertEqual(r.status_code, 400, evil)
            self.assertEqual(ch._session.post.call_count, 0)
            self.assertEqual(self.c.get("/api/users/live/candles/", {"symbol": "xau/usd", "interval": "1min", "limit": "abc"}).status_code, 200)
            sql = ch._session.post.call_args[1]["data"].decode()
            self.assertIn("WHERE symbol = 'XAUUSD'", sql)
            self.assertIn("LIMIT 5000", sql)

    def test_last_prices_drop_bad_symbols(self):
        with mock.patch("core.views._ch_read", return_value=[]) as read, mock.patch("core.views._ch_client"):
            self.c.get("/api/users/live/last-prices/", {"symbols": "XAUUSD,EVIL' OR '1'='1,EURUSD"})
            sql = read.call_args[0][1]
        self.assertIn("IN ('XAUUSD','EURUSD')", sql)
        self.assertNotIn("EVIL", sql)


class FeedbackUploadTests(TestCase):
    def setUp(self):
        cache.clear()
        self.c = APIClient()

    def test_only_real_pictures_are_kept(self):
        files = [SimpleUploadedFile("shot.png", png_bytes(), content_type="image/png"),
                 SimpleUploadedFile("evil.png", b"<script>alert(1)</script>", content_type="image/png"),
                 SimpleUploadedFile("page.html", b"<html></html>", content_type="text/html")]
        with mock.patch("core.views.default_storage.save", side_effect=lambda name, f: name) as save:
            r = self.c.post("/api/users/feedback/", {"message": "bug", "images": files}, format="multipart")
        self.assertEqual(r.status_code, 200)
        fb = FeedbackMessage.objects.get(id=r.json()["id"])
        self.assertEqual(len(fb.images), 1)
        self.assertRegex(fb.images[0], r"^/media/feedback/fb_[0-9a-f]{24}\.png$")
        self.assertEqual(save.call_count, 1)

    def test_at_most_five_and_not_too_big(self):
        files = [SimpleUploadedFile(f"s{i}.png", png_bytes(), content_type="image/png") for i in range(8)]
        big = SimpleUploadedFile("big.png", png_bytes() + b"\0" * (6 * 1024 * 1024), content_type="image/png")
        with mock.patch("core.views.default_storage.save", side_effect=lambda name, f: name):
            r = self.c.post("/api/users/feedback/", {"message": "bug", "images": [big] + files}, format="multipart")
        self.assertEqual(len(FeedbackMessage.objects.get(id=r.json()["id"]).images), 4)   # 5 looked at, the big one dropped


class ClientIpTests(TestCase):
    def test_forwarded_for_only_behind_a_trusted_proxy(self):
        rf = RequestFactory()
        req = rf.get("/", HTTP_X_FORWARDED_FOR="6.6.6.6, 10.0.0.9", REMOTE_ADDR="10.0.0.1")
        with override_settings(TRUSTED_PROXY_COUNT=0):
            self.assertEqual(get_client_ip(req), "10.0.0.1")     # a forged header is ignored
        with override_settings(TRUSTED_PROXY_COUNT=1):
            self.assertEqual(get_client_ip(req), "10.0.0.9")     # the hop the proxy added


class AdminCookieTests(TestCase):
    """Someone signed in to Django admin on the same site: the app's own saves still work (the API
    signs people in with its session keys, never Django's cookie, so no CSRF check applies)"""
    def test_saves_work_with_an_admin_session_cookie(self):
        from django.contrib.auth.models import User
        c = APIClient(enforce_csrf_checks=True)
        c.force_login(User.objects.create_superuser("boss", "boss@example.com", "pw-for-test-only"))
        p = TraderProfile.objects.create(uid="u7", name="T", email="t7@example.com")
        UserSession.objects.create(user=p, session_key="s" * 43)
        r = c.post(f"/api/users/chart_state/u7/?session_key={'s' * 43}", {"symbol": "XAUUSD", "interval": "1min", "bar_spacing": 12.5}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        r = c.post(f"/api/users/collab/u7/rooms/?session_key={'s' * 43}", {"name": "Test", "symbol": "XAUUSD", "interval": "1min"}, format="json")
        self.assertIn(r.status_code, (200, 201), r.content)


class TurnCredentialTests(TestCase):
    """The voice call's TURN credentials: only for the signed-in user, valid a day, coturn's REST form"""
    def test_ice_servers(self):
        import base64, hashlib, hmac, os
        c = APIClient()
        p = TraderProfile.objects.create(uid="u8", name="T", email="t8@example.com")
        UserSession.objects.create(user=p, session_key="v" * 43)
        self.assertEqual(c.get("/api/users/collab/u8/ice/?session_key=wrong").status_code, 401)
        with mock.patch.dict(os.environ, {"TURN_SECRET": "", "TURN_HOST": ""}):
            d = c.get(f"/api/users/collab/u8/ice/?session_key={'v' * 43}").json()
            self.assertEqual(len(d["iceServers"]), 1)   # STUN only
        with mock.patch.dict(os.environ, {"TURN_SECRET": "s3cret", "TURN_HOST": "203.0.113.5"}):
            d = c.get(f"/api/users/collab/u8/ice/?session_key={'v' * 43}").json()
        turn = d["iceServers"][1]
        self.assertIn("turn:203.0.113.5:3478?transport=udp", turn["urls"])
        expires, who = turn["username"].split(":")
        self.assertEqual(who, "u8")
        self.assertAlmostEqual(int(expires), int(timezone.now().timestamp()) + 86400, delta=5)
        want = base64.b64encode(hmac.new(b"s3cret", turn["username"].encode(), hashlib.sha1).digest()).decode()
        self.assertEqual(turn["credential"], want)
