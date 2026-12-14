from django.test import TestCase, override_settings
from unittest import mock
import os

from .models import BrokerAlert, Maintenance

TOKEN = "t" * 40


@mock.patch.dict(os.environ, {"LIVE_INGEST_TOKEN": TOKEN})
class BrokerAlertTests(TestCase):
    def post(self, body, token=TOKEN):
        return self.client.post("/api/users/live/broker-status/", body, content_type="application/json", HTTP_X_INGEST_TOKEN=token)

    def test_refused_opens_one_reminder_and_turns_maintenance_on(self):
        self.assertFalse(self.client.get("/api/users/maintenance/").json()["on"])
        self.post({"login": 26576779, "ok": False, "message": "Authorization failed"})
        self.post({"login": 26576779, "ok": False, "message": "Authorization failed"})
        self.assertEqual(BrokerAlert.objects.filter(resolved_at__isnull=True).count(), 1)
        r = self.client.get("/api/users/maintenance/").json()
        self.assertTrue(r["on"]) and self.assertTrue(r["message"])

    def test_signed_in_closes_it(self):
        self.post({"login": 1, "ok": False})
        self.post({"login": 1, "ok": True})
        self.assertFalse(BrokerAlert.objects.filter(resolved_at__isnull=True).exists())
        self.assertFalse(self.client.get("/api/users/maintenance/").json()["on"])

    def test_needs_the_token(self):
        self.assertEqual(self.post({"login": 1, "ok": False}, token="x" * 40).status_code, 403)
        self.assertFalse(BrokerAlert.objects.exists())

    def test_modes(self):
        Maintenance.objects.create(mode="on")
        self.assertTrue(self.client.get("/api/users/maintenance/").json()["on"])
        Maintenance.objects.update(mode="off")
        self.post({"login": 1, "ok": False})
        self.assertFalse(self.client.get("/api/users/maintenance/").json()["on"])
