"""The Contact page's form (core/contact.py) and the admin's notifications: the bell's counts, opening
one or a kind (seen), mark all, per admin (core/admin_notices.py)"""
from datetime import timedelta

from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import TestCase
from django.utils import timezone

from .models import AdminSeen, ContactMessage, FailedRequest, FeedbackMessage


class ContactFormTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_saved(self):
        r = self.client.post("/api/users/contact/", {"name": "Asha", "email": "asha@test.invalid", "message": "Do you have a mobile app?"}, content_type="application/json")
        self.assertEqual(r.status_code, 200)
        m = ContactMessage.objects.get()
        self.assertEqual((m.name, m.email, m.is_read), ("Asha", "asha@test.invalid", False))

    def test_checked(self):
        r = self.client.post("/api/users/contact/", {"name": "", "email": "nope", "message": ""}, content_type="application/json")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(set(r.json()["errors"]), {"name", "email", "message"})
        self.assertFalse(ContactMessage.objects.exists())


class AdminNoticesTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser("adm", "adm@test.invalid", "pw")
        self.client.force_login(self.admin)
        FailedRequest.objects.create(path="/api/users/drawings/x/", method="POST", status_code=500, reason_code="server_error")
        FailedRequest.objects.create(path="/api/users/settings/x/", method="GET", status_code=0, reason_code="cloud_sync_failed")
        self.contact = ContactMessage.objects.create(name="Asha", email="asha@test.invalid", message="Hello")
        self.old = FeedbackMessage.objects.create(message="old one")
        FeedbackMessage.objects.filter(pk=self.old.pk).update(created_at=timezone.now() - timedelta(days=30))
        self.feedback = FeedbackMessage.objects.create(message="The alerts panel is slow")

    def state(self):
        return self.client.get("/admin/notices/").json()

    def test_counts(self):
        st = self.state()
        counts = {k["kind"]: k["count"] for k in st["kinds"]}
        self.assertEqual(counts, {"broker": 0, "feeds": 0, "errors": 2, "errors_vc": 0, "contact": 1, "feedback": 1})   # (the month-old one isn't new)
        self.assertEqual(st["total"], 4)
        contact = next(k for k in st["kinds"] if k["kind"] == "contact")
        self.assertEqual(contact["items"][0]["title"], "Asha <asha@test.invalid>")

    def test_open_one_and_a_kind(self):
        r = self.client.get(f"/admin/notices/open/contact/{self.contact.pk}/")
        self.assertRedirects(r, f"/admin/core/contactmessage/{self.contact.pk}/change/", fetch_redirect_response=False)
        self.contact.refresh_from_db()
        self.assertTrue(self.contact.is_read)
        r = self.client.get("/admin/notices/open/errors/")
        self.assertTrue(r["Location"].startswith("/admin/core/tradepiloterror/?created_at__gte="))
        self.assertEqual(self.client.get(r["Location"]).status_code, 200)   # (the list opens with that filter)
        counts = {k["kind"]: k["count"] for k in self.state()["kinds"]}
        self.assertEqual(counts, {"broker": 0, "feeds": 0, "errors": 0, "errors_vc": 0, "contact": 0, "feedback": 1})
        FailedRequest.objects.create(path="/api/users/x/", method="GET", status_code=502, reason_code="bad_gateway")
        self.assertEqual({k["kind"]: k["count"] for k in self.state()["kinds"]}["errors"], 1)

    def test_mark_all_and_per_admin(self):
        self.assertEqual(self.client.post("/admin/notices/seen/").json()["total"], 0)
        other = User.objects.create_superuser("adm2", "adm2@test.invalid", "pw")
        self.client.force_login(other)
        self.assertEqual(self.state()["total"], 2)   # (errors marked seen are deleted, for every admin)
        self.assertEqual(AdminSeen.objects.filter(user=self.admin).count(), 6)

    def test_bell_on_admin_pages_only_for_staff(self):
        html = self.client.get("/admin/").content.decode()
        self.assertIn('data-name="admin-bell"', html)
        self.client.logout()
        self.assertNotIn('data-name="admin-bell"', self.client.get("/admin/login/").content.decode())
        self.assertEqual(self.client.get("/admin/notices/").status_code, 302)   # (to the sign-in)

    def test_each_site_its_own_section(self):
        from .models import FailedRequest
        from django.test import RequestFactory
        rf = RequestFactory()
        self.assertEqual(FailedRequest.site_of(rf.get("/", HTTP_ORIGIN="https://velorischart.com")), "velorischarts")
        self.assertEqual(FailedRequest.site_of(rf.get("/", HTTP_REFERER="https://tradepilot-frontend-x.a.run.app/chart")), "tradepilot")
        self.assertEqual(FailedRequest.site_of(rf.get("/", HTTP_USER_AGENT="okhttp/4.12")), "velorischarts")
        self.assertEqual(FailedRequest.site_of(rf.get("/")), "")
        FailedRequest.objects.create(path="/api/users/x/", method="GET", status_code=500, reason_code="e", site="velorischarts")
        from .admin_notices import state
        counts = {k["kind"]: k["count"] for k in state(self.admin)["kinds"]}
        self.assertEqual((counts["errors"], counts["errors_vc"]), (2, 1))


class FaqVoteTests(TestCase):
    def setUp(self):
        cache.clear()

    def test_vote_kept_and_summed(self):
        from .faq import summary
        from .models import FaqVote
        for helpful in (True, False, False):
            r = self.client.post("/api/users/faq/vote/", {"id": "what-is-tradepilot", "helpful": helpful}, content_type="application/json")
            self.assertEqual(r.status_code, 200)
        self.assertEqual(self.client.post("/api/users/faq/vote/", {"id": "Bad Id!", "helpful": True}, content_type="application/json").status_code, 400)
        self.assertEqual(self.client.post("/api/users/faq/vote/", {"id": "x", "helpful": "yes"}, content_type="application/json").status_code, 400)
        self.assertEqual(FaqVote.objects.count(), 3)
        self.assertEqual(summary(), [("what-is-tradepilot", 1, 2)])
        self.client.force_login(User.objects.create_superuser("adm9", "adm9@test.invalid", "pw"))
        self.assertIn("what-is-tradepilot: 1 helpful, 2 not", self.client.get("/admin/core/faqvote/").content.decode())

