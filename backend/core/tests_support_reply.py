from django.contrib.auth.models import User
from django.test import TestCase

from .models import ChatGroup, ChatGroupMessage, ContactMessage, Notification, TraderProfile
from .support_reply import reply


class SupportReplyTests(TestCase):
    def setUp(self):
        self.p = TraderProfile.objects.create(uid="u1", site="veloris", name="Asha", email="asha@x.com")
        self.admin = User.objects.create_superuser("boss", "b@x.com", "pw-for-tests-only")

    def test_reply_goes_to_chats_with_a_notification(self):
        m = ContactMessage.objects.create(name="Asha", email="asha@x.com", message="Help", profile=self.p)
        ok, _ = reply(m, "Hello Asha")
        self.assertTrue(ok)
        g = ChatGroup.objects.get(direct_key="support-veloris|u1")
        self.assertEqual(list(g.messages.values_list("text", flat=True)), ["Hello Asha"])
        self.assertEqual(set(g.members.values_list("profile__uid", flat=True)), {"u1", "support-veloris"})
        n = Notification.objects.get(recipient=self.p)
        self.assertEqual(n.kind, "support_reply")
        reply(m, "Second")   # same conversation
        self.assertEqual(ChatGroup.objects.filter(direct_key__startswith="support-").count(), 1)
        self.assertTrue(ContactMessage.objects.get(id=m.id).is_read)

    def test_found_by_email_when_signed_out(self):
        m = ContactMessage.objects.create(name="Asha", email="ASHA@x.com", message="Help")
        self.assertTrue(reply(m, "Hi")[0])

    def test_no_account(self):
        m = ContactMessage.objects.create(name="Z", email="z@x.com", message="Help")
        ok, note = reply(m, "Hi")
        self.assertFalse(ok)
        self.assertFalse(ChatGroupMessage.objects.exists())

    def test_admin_page_and_reply_url(self):
        m = ContactMessage.objects.create(name="Asha", email="asha@x.com", message="Help", profile=self.p)
        self.client.force_login(self.admin)
        r = self.client.get(f"/admin/core/contactmessage/{m.id}/change/", secure=True)
        self.assertContains(r, "Reply in their Chats")
        r = self.client.post(f"/admin/core/contactmessage/{m.id}/reply/", {"reply": "From admin"}, secure=True)
        self.assertEqual(r.status_code, 302)
        self.assertTrue(ChatGroupMessage.objects.filter(text="From admin").exists())
        r = self.client.get(f"/admin/core/contactmessage/{m.id}/change/", secure=True)
        self.assertContains(r, "From admin")
