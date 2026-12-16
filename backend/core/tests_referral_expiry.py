from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from .admin import ReferralLinkForm
from .models import ReferralLink


class ReferralExpiryTests(TestCase):
    def form(self, when, instance=None):
        return ReferralLinkForm(data={"name": "H", "code": "h-free", "trial_days": 60, "active": True, "site": "veloris",
                                      "expires_at": timezone.localtime(when).strftime("%Y-%m-%d %H:%M:%S"), "note": ""},
                                instance=instance)

    def test_past_expiry_refused(self):
        self.assertFalse(self.form(timezone.now() - timedelta(days=300)).is_valid())
        self.assertTrue(self.form(timezone.now() + timedelta(days=60)).is_valid())

    def test_expired_link_says_so(self):
        ReferralLink.objects.create(code="old", name="Old", expires_at=timezone.now() - timedelta(days=1))
        r = self.client.get("/api/users/referral/old/")
        self.assertEqual((r.status_code, r.json().get("expired")), (200, True))
        self.assertEqual(self.client.get("/api/users/referral/nope/").status_code, 404)
