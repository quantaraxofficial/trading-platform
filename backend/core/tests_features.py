from django.contrib.auth import get_user_model
from unittest import mock

from django.test import TestCase

from core import access
from core.features import KEYS
from core.models import TraderProfile


class AccountFeaturesTests(TestCase):
    def setUp(self):
        self.client.force_login(get_user_model().objects.create_superuser("boss", "b@x.com", "x-pass-123"))

    @mock.patch('core.access.create_login', return_value='feat-uid')
    def test_create_account_with_some_features_off(self, _login):
        on = [k for k in KEYS if k not in ("voice", "games", "pine_editor")]
        r = self.client.post("/admin/core/traderprofile/create-account/", {
            "site": "tradepilot", "name": "Feat Test", "login": "feat@x.com", "months": 1, "days": 0, "plan": "pro",
            "features": on, "max_devices": 0})
        self.assertIn(r.status_code, (200, 302))
        p = TraderProfile.objects.get(email="feat@x.com")
        self.assertEqual(sorted(p.disabled_features), ["games", "pine_editor", "voice"])
        a = access.access_of(p)
        self.assertEqual(set(a["disabled"]), {"games", "pine_editor", "voice"})
        self.assertFalse(a["extras"]["voice"])
        self.assertTrue(a["extras"]["live_replay"])
        self.assertTrue(access.is_locked(p, "games"))

    def test_account_page_ticks(self):
        p = TraderProfile.objects.create(uid="f1", name="F", email="f@x.com", disabled_features=["collab"])
        r = self.client.get(f"/admin/core/traderprofile/{p.pk}/change/")
        self.assertContains(r, 'name="features"')
        self.assertNotContains(r, 'value="collab" checked')
