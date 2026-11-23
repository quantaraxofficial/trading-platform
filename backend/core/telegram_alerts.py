"""Alerts to Telegram: a user links their Telegram chat to the site's bot, and alerts that ask for it
are sent there (the site's own messages, never anyone else's chat).

The bot: TELEGRAM_BOT_TOKEN in the server's environment (made with Telegram's @BotFather). Without it
these answer 503 "not set up".

GET    alerts/telegram/<uid>/          -> {"configured", "linked", "bot"}
POST   alerts/telegram/<uid>/          {"action": "link"}  -> {"url"}  (open it, press Start in Telegram)
                                       {"action": "check"} -> {"linked"} (finds the Start with your code)
                                       {"action": "test"}  -> sends a test message
                                       {"action": "send", "text": "..."} -> sends an alert's message
DELETE alerts/telegram/<uid>/          unlinks

The link and chat are kept server-side in the user's settings under "srv:telegram" (not a synced key).
"""
import json
import os
import secrets
import time
import urllib.parse
import urllib.request

from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .auth import require_session
from .models import UserSetting

KEY = "srv:telegram"
API = "https://api.telegram.org/bot{token}/{method}"
MAX_TEXT = 1500
MIN_GAP_S = 2.0          # at most one alert message every 2 s per user
_last_send: dict = {}
_bot_name: dict = {}


def _token():
    return os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()


def _call(method, params=None, timeout=10):
    data = urllib.parse.urlencode(params or {}).encode()
    req = urllib.request.Request(API.format(token=_token(), method=method), data=data)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        out = json.loads(r.read().decode())
    if not out.get("ok"):
        raise RuntimeError(out.get("description") or "Telegram refused the request")
    return out["result"]


def _bot_username():
    t = _token()
    if t not in _bot_name:
        _bot_name[t] = _call("getMe").get("username", "")
    return _bot_name[t]


def _load(me):
    s = UserSetting.objects.filter(owner=me, key=KEY).first()
    try:
        return json.loads(s.value) if s else {}
    except ValueError:
        return {}


def _save(me, data):
    UserSetting.objects.update_or_create(owner=me, key=KEY, defaults={"value": json.dumps(data), "updated_at": int(time.time() * 1000)})


def _send(chat_id, text):
    _call("sendMessage", {"chat_id": chat_id, "text": text[:MAX_TEXT], "disable_web_page_preview": "true"})


@api_view(["GET", "POST", "DELETE"])
def telegram(request, uid):
    me, denied = require_session(request, uid)
    if denied:
        return denied
    if not _token():
        if request.method == "GET":
            return Response({"configured": False, "linked": False, "bot": None})
        return Response({"error": "Telegram alerts aren't set up on this server yet"}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    data = _load(me)
    if request.method == "GET":
        try:
            bot = _bot_username()
        except Exception:
            bot = None
        return Response({"configured": True, "linked": bool(data.get("chat_id")), "bot": bot})
    if request.method == "DELETE":
        _save(me, {})
        return Response({"linked": False})

    action = (request.data or {}).get("action")
    try:
        if action == "link":
            code = secrets.token_urlsafe(12).replace("-", "").replace("_", "")[:16]
            data = {**data, "code": code, "code_at": time.time()}
            _save(me, data)
            return Response({"url": f"https://t.me/{_bot_username()}?start={code}"})
        if action == "check":
            code = data.get("code")
            if not code or time.time() - data.get("code_at", 0) > 3600:
                return Response({"error": "Start the link again"}, status=status.HTTP_400_BAD_REQUEST)
            for u in _call("getUpdates", {"timeout": 0, "allowed_updates": json.dumps(["message"])}):
                msg = u.get("message") or {}
                if (msg.get("text") or "").strip() == f"/start {code}" and (msg.get("chat") or {}).get("type") == "private":
                    data = {"chat_id": msg["chat"]["id"], "name": (msg.get("from") or {}).get("first_name", "")}
                    _save(me, data)
                    _send(data["chat_id"], "TradePilot: your alerts will be sent here.")
                    return Response({"linked": True})
            return Response({"linked": False})
        if action in ("test", "send"):
            chat = data.get("chat_id")
            if not chat:
                return Response({"error": "Link Telegram first"}, status=status.HTTP_400_BAD_REQUEST)
            now = time.time()
            if now - _last_send.get(me.pk, 0) < MIN_GAP_S:
                return Response({"error": "Too many messages"}, status=status.HTTP_429_TOO_MANY_REQUESTS)
            _last_send[me.pk] = now
            text = "TradePilot: a test alert. Your alerts arrive like this." if action == "test" else str((request.data or {}).get("text") or "")[:MAX_TEXT]
            if not text.strip():
                return Response({"error": "No message"}, status=status.HTTP_400_BAD_REQUEST)
            _send(chat, text)
            return Response({"sent": True})
    except Exception as e:   # Telegram unreachable or refusing
        return Response({"error": f"Telegram: {e}"}, status=status.HTTP_502_BAD_GATEWAY)
    return Response({"error": "Unknown action"}, status=status.HTTP_400_BAD_REQUEST)
