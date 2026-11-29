from django.contrib.auth import get_user_model
from django.test import TestCase
from unittest import mock

from .models import Reseller, TraderProfile
from . import access


class ResellerTests(TestCase):
    def setUp(self):
        U = get_user_model()
        self.admin = U.objects.create_superuser("boss", "b@x.com", "x-pass-123")
        self.ku = U.objects.create_user("keshav", is_staff=True)
        self.r = Reseller.objects.create(user=self.ku, name="Keshav Kashyap", commission_percent=20)

    def create(self, client, email, amount):
        with mock.patch.object(access, "create_login", return_value="uid-" + email.split("@")[0]):
            return client.post("/admin/core/traderprofile/create-account/", {
                "name": "Buyer", "login": email, "months": 1, "days": 0, "amount": amount, "note": "", "phone": "", "plan": "pro",
                "device_policy": "multiple", "max_devices": 2}, secure=True)

    def test_reseller_creates_and_earns(self):
        self.client.force_login(self.ku)
        r = self.create(self.client, "a1@x.com", "₹1,500 UPI")
        self.assertEqual(r.status_code, 200)
        p = TraderProfile.objects.get(email="a1@x.com")
        self.assertEqual((p.referred_by, p.device_policy, p.max_devices), (self.r, "multiple", 2))
        self.assertContains(r, "Accounts you brought")
        self.assertContains(r, "300.00")   # 20% of 1,500
        # nothing else in admin: sent back to Create account
        for url in ["/admin/", "/admin/core/traderprofile/", f"/admin/core/traderprofile/{p.id}/change/", "/admin/auth/user/"]:
            self.assertRedirects(self.client.get(url, secure=True), "/admin/core/traderprofile/create-account/", fetch_redirect_response=False)

    def test_admin_sees_brought_by_and_pages_work(self):
        self.client.force_login(self.ku); self.create(self.client, "a2@x.com", "2000")
        self.client.force_login(self.admin)
        p = TraderProfile.objects.get(email="a2@x.com")
        self.assertEqual(self.client.get(f"/admin/core/traderprofile/{p.id}/change/", secure=True).status_code, 200)
        self.assertContains(self.client.get("/admin/core/traderprofile/", secure=True), "Keshav Kashyap")
        self.assertContains(self.client.get("/admin/core/reseller/", secure=True), "400.00")

    def test_inactive_reseller_refused(self):
        self.r.active = False; self.r.save()
        self.client.force_login(self.ku)
        self.assertEqual(self.client.get("/admin/core/traderprofile/create-account/", secure=True).status_code, 403)
