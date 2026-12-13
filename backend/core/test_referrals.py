from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from .access import access_of, has_extras
from .models import ReferralClaim, ReferralLink, TraderProfile, UserSession


class ReferralTrialTests(TestCase):
    def setUp(self):
        self.c = APIClient()
        self.link = ReferralLink.objects.create(code="asha-1", name="Asha")
        self.vc = TraderProfile.objects.create(uid="vc1", name="V", email="v@x.com", site="veloris")
        self.tp = TraderProfile.objects.create(uid="tp1", name="T", email="t@x.com")
        for p in (self.vc, self.tp):
            UserSession.objects.create(user=p, session_key=f"sk-{p.uid}")

    def claim(self, uid, code="asha-1", key=None):
        return self.c.post(f"/api/users/{uid}/referral/claim/?session_key={key or 'sk-' + uid}", {"code": code}, format="json")

    def test_info(self):
        self.assertEqual(self.c.get("/api/users/referral/ASHA-1/").json(), {"valid": True, "name": "Asha", "days": 60, "site": "veloris"})
        self.assertEqual(self.c.get("/api/users/referral/nope/").status_code, 404)

    def test_claim_gives_two_months_of_extras_once(self):
        self.assertFalse(has_extras(self.vc))
        r = self.claim("vc1")
        self.assertEqual(r.status_code, 200)
        self.assertTrue(has_extras(self.vc))
        self.assertTrue(access_of(self.vc)["extras"]["voice"])
        self.assertIn(access_of(self.vc)["days_left"], (60, 61))
        self.assertEqual(self.claim("vc1").status_code, 409)
        self.assertEqual(ReferralClaim.objects.count(), 1)

    def test_needs_sign_in_and_own_site(self):
        self.assertIn(self.claim("vc1", key="wrong").status_code, (401, 403))
        self.assertEqual(self.claim("tp1").status_code, 403)
        self.link.active = False
        self.link.save()
        self.assertEqual(self.claim("vc1").status_code, 404)

    def test_admin_makes_a_code_from_the_name(self):
        self.client.force_login(get_user_model().objects.create_superuser("boss", "b@x.com", "x-pass-123"))
        r = self.client.post("/admin/core/referrallink/add/", {"name": "Ravi Kumar", "code": "", "trial_days": 60, "active": "on", "site": "veloris", "note": "",
                                                              "claims-TOTAL_FORMS": 0, "claims-INITIAL_FORMS": 0})
        self.assertEqual(r.status_code, 302, r.content[:2000])
        self.assertTrue(ReferralLink.objects.get(name="Ravi Kumar").code.startswith("ravi-kumar-"))
        self.assertContains(self.client.get("/admin/core/referrallink/"), "https://velorischart.com/claim/ravi-kumar-")
