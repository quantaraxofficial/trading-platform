"""Alerts to Telegram: a user links their Telegram chat to the site's bot, and alerts that ask for it
are sent there (the site's own messages, never anyone else's chat).

The bot: TELEGRAM_BOT_TOKEN in the server's environment (made once with Telegram's @BotFather).
Without it these answer "not set up".

Telegram calls us (a webhook, registered on the first status request): pressing Start in the bot with
the link's code links the chat at once; the bot also answers /alerts (the alerts the site last sent
us), /mute 1h (or 30m, 2d; /unmute), /stop (unlinks) and /help.

GET    alerts/telegram/<uid>/          -> {"configured", "linked", "bot", "muted_until", "blocked"}
POST   alerts/telegram/<uid>/          {"action": "link"}   -> {"url"} (open it, press Start)
                                       {"action": "test"}   -> a test message
                                       {"action": "send", "symbol", "title", "text", "price"?} -> an alert
                                       {"action": "alerts", "alerts": [{symbol, condition, value, status}]}
DELETE alerts/telegram/<uid>/          unlinks
POST   alerts/telegram-hook/           Telegram's updates (checked with the secret header)

Kept server-side in the user's settings under "srv:telegram" (settings sync never reads or writes srv: keys).
"""
import hashlib
import html
import json
import os
import re
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request

from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .auth import require_session
from .models import UserSetting
from .sites import site_name

KEY = "srv:telegram"
API = "https://api.telegram.org/bot{token}/{method}"
MAX_TEXT = 1500
MIN_GAP_S = 2.0          # at most one alert message every 2 s per user
CODE_TTL_S = 24 * 3600
_last_send: dict = {}
_bot_name: dict = {}
_hooked: dict = {}


class TelegramError(Exception):
    def __init__(self, msg, code=None):
        super().__init__(msg)
        self.code = code


def _token():
    return os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()


def _secret():
    # (the webhook's secret header: derived from the token, so nothing more to configure)
    return hashlib.sha256(("tp-hook:" + _token()).encode()).hexdigest()[:48]


def _call(method, params=None, timeout=10):
    data = json.dumps(params or {}).encode()
    req = urllib.request.Request(API.format(token=_token(), method=method), data=data, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            out = json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        try:
            out = json.loads(e.read().decode())
        except ValueError:
            raise TelegramError(f"HTTP {e.code}", e.code)
    if not out.get("ok"):
        raise TelegramError(out.get("description") or "Telegram refused the request", out.get("error_code"))
    return out["result"]


def _bot_username():
    t = _token()
    if t not in _bot_name:
        _bot_name[t] = _call("getMe").get("username", "")
    return _bot_name[t]


def _site(request):
    # (the page that asked: TradePilot's or VelorisCharts' own address, for links back to the chart)
    origin = (request.headers.get("Origin") or "").rstrip("/")
    if origin.startswith("https://") or origin.startswith("http://localhost"):
        return origin
    return os.environ.get("SITE_URL", "").rstrip("/") or request.build_absolute_uri("/").rstrip("/")


def _ensure_hook(request):
    """Registers our webhook with Telegram once per process (and the bot's command menu)"""
    t = _token()
    if _hooked.get(t):
        return
    url = _site(request) + "/api/users/alerts/telegram-hook/"
    _call("setWebhook", {"url": url, "secret_token": _secret(), "allowed_updates": ["message"], "drop_pending_updates": False})
    _call("setMyCommands", {"commands": [
        {"command": "alerts", "description": "Your alerts"},
        {"command": "mute", "description": "Pause alerts: /mute 1h"},
        {"command": "unmute", "description": "Alerts on again"},
        {"command": "stop", "description": "Unlink this chat"},
        {"command": "help", "description": "What I can do"},
    ]})
    _hooked[t] = True


def _load(me):
    s = UserSetting.objects.filter(owner=me, key=KEY).first()
    try:
        return json.loads(s.value) if s else {}
    except ValueError:
        return {}


def _save(me, data):
    UserSetting.objects.update_or_create(owner=me, key=KEY, defaults={"value": json.dumps(data), "updated_at": int(time.time() * 1000)})


def _send(chat_id, text, button=None):
    params = {"chat_id": chat_id, "text": text[:4000], "parse_mode": "HTML", "disable_web_page_preview": True}
    if button:
        params["reply_markup"] = {"inline_keyboard": [[{"text": button[0], "url": button[1]}]]}
    _call("sendMessage", params)


def _status(data):
    return {"linked": bool(data.get("chat_id")), "muted_until": data.get("muted_until") if (data.get("muted_until") or 0) > time.time() else None,
            "blocked": bool(data.get("blocked")),
            "trades_chat": data.get("trades_title") or None}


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
            _ensure_hook(request)
            bot = _bot_username()
        except Exception:
            bot = None
        return Response({"configured": True, "bot": bot, **_status(data)})
    if request.method == "DELETE":
        chat = data.get("chat_id")
        _save(me, {"alerts": data.get("alerts", [])})
        if chat:
            try:
                _send(chat, f"{site_name(me)}: this chat is unlinked. Link it again from the site's Telegram button.")
            except Exception:
                pass
        return Response({"linked": False})

    body = request.data or {}
    action = body.get("action")
    try:
        if action == "link":
            _ensure_hook(request)
            code = secrets.token_hex(8)
            _save(me, {**data, "code": code, "code_at": time.time()})
            return Response({"url": f"https://t.me/{_bot_username()}?start={code}"})
        if action == "alerts":
            # (what /alerts shows: a short summary the site sends when the alerts change)
            items = [{k: str(a.get(k, ""))[:40] for k in ("symbol", "condition", "value", "status")} for a in (body.get("alerts") or [])[:100] if isinstance(a, dict)]
            _save(me, {**data, "alerts": items})
            return Response({"ok": True})
        if action == "trades_target":
            # Where buy / sell messages go: a channel or group of the user's (the site's bot added there as
            # an admin that can post), or "" for their own linked chat. Checked by posting a first message.
            target = str(body.get("target") or "").strip()
            if not target:
                _save(me, {k: v for k, v in data.items() if k not in ("trades_chat", "trades_title")})
                return Response({"trades_chat": None})
            if target.startswith("https://t.me/"):
                target = "@" + target[len("https://t.me/"):].strip("/")
            if not re.match(r"^(@[A-Za-z][\w]{3,}|-?\d{5,})$", target):
                return Response({"error": "Give the channel's @name (or its numeric id)", "code": "bad_target"}, status=status.HTTP_400_BAD_REQUEST)
            try:
                info = _call("getChat", {"chat_id": target})
                me_bot = _call("getMe")
                member = _call("getChatMember", {"chat_id": info["id"], "user_id": me_bot["id"]})
            except TelegramError:
                return Response({"error": f"Telegram can't find {target} for @{_bot_username()}: add the bot to it first (as an admin of a channel)", "code": "no_access"}, status=status.HTTP_400_BAD_REQUEST)
            if info.get("type") == "channel" and not (member.get("status") == "creator" or member.get("can_post_messages")):
                return Response({"error": f"Make @{_bot_username()} an admin of {target} that can post messages", "code": "not_admin"}, status=status.HTTP_400_BAD_REQUEST)
            if member.get("status") in ("left", "kicked"):
                return Response({"error": f"Add @{_bot_username()} to {target} first", "code": "no_access"}, status=status.HTTP_400_BAD_REQUEST)
            title = info.get("title") or target
            _send(info["id"], f"✅ <b>{site_name(me)}</b>\nBuy and sell messages will be posted here.")
            _save(me, {**data, "trades_chat": info["id"], "trades_title": title})
            return Response({"trades_chat": title})
        if action in ("test", "send"):
            trades = action == "send" and body.get("dest") == "trades"
            chat = (data.get("trades_chat") if trades else None) or data.get("chat_id")
            if not chat:
                return Response({"error": "Link Telegram first", "code": "not_linked"}, status=status.HTTP_400_BAD_REQUEST)
            if action == "send" and (data.get("muted_until") or 0) > time.time():
                return Response({"sent": False, "muted": True})
            now = time.time()
            if now - _last_send.get(me.pk, 0) < MIN_GAP_S:
                return Response({"error": "Too many messages"}, status=status.HTTP_429_TOO_MANY_REQUESTS)
            _last_send[me.pk] = now
            site = _site(request)
            if action == "test":
                _send(chat, "🔔 <b>TradePilot</b>\nA test alert. Your alerts arrive like this.", ("Open TradePilot", site + "/chart"))
            else:
                sym = str(body.get("symbol") or "")[:30]
                title = html.escape(str(body.get("title") or f"Alert on {sym}")[:120])
                text = html.escape(str(body.get("text") or "")[:MAX_TEXT])
                price = body.get("price")
                lines = [f"🔔 <b>{title}</b>", text]
                if isinstance(price, (int, float)):
                    lines.append(f"Price: <b>{price:g}</b>")
                _send(chat, "\n".join(x for x in lines if x), ("Open chart", f"{site}/chart?symbol={urllib.parse.quote(sym)}") if sym else None)
            if data.get("blocked"):
                _save(me, {**data, "blocked": False})
            return Response({"sent": True})
    except TelegramError as e:
        # The bot blocked or the chat gone: say so, so the site offers to link again
        if e.code in (400, 403) and action == "send" and body.get("dest") == "trades" and data.get("trades_chat"):
            return Response({"error": f"Telegram can't post to {data.get('trades_title')}: check @{_bot_username()} is still an admin there", "code": "trades_blocked"}, status=status.HTTP_409_CONFLICT)
        if e.code in (400, 403) and action in ("test", "send"):
            _save(me, {**data, "blocked": True})
            return Response({"error": "Telegram can't reach your chat (the bot was blocked or the chat deleted): link it again", "code": "blocked"}, status=status.HTTP_409_CONFLICT)
        return Response({"error": f"Telegram: {e}"}, status=status.HTTP_502_BAD_GATEWAY)
    except Exception as e:   # Telegram unreachable
        return Response({"error": f"Telegram: {e}"}, status=status.HTTP_502_BAD_GATEWAY)
    return Response({"error": "Unknown action"}, status=status.HTTP_400_BAD_REQUEST)


# ---- Telegram's side: the bot's messages

def _owner_of_chat(chat_id):
    for s in UserSetting.objects.filter(key=KEY, value__contains=f'"chat_id": {int(chat_id)}').select_related("owner"):
        try:
            if json.loads(s.value).get("chat_id") == chat_id:
                return s.owner, json.loads(s.value)
        except ValueError:
            continue
    return None, None


HELP = ("<b>Your alerts</b>\n"
        "/alerts — your alerts\n/mute 1h — pause alerts (30m, 2h, 1d…)\n/unmute — alerts on again\n/stop — unlink this chat")


def _handle(msg):
    chat = msg.get("chat") or {}
    if chat.get("type") != "private":
        return
    chat_id = chat.get("id")
    text = (msg.get("text") or "").strip()
    m = re.match(r"^/start(?:@\w+)?\s+([0-9a-f]{16})$", text)
    if m:
        code = m.group(1)
        s = UserSetting.objects.filter(key=KEY, value__contains=f'"code": "{code}"').select_related("owner").first()
        data = json.loads(s.value) if s else {}
        if not s or data.get("code") != code or time.time() - data.get("code_at", 0) > CODE_TTL_S:
            _send(chat_id, "That link has expired. Open the site's Telegram button and press Link Telegram again.")
            return
        # (one TradePilot account per chat: a chat linked elsewhere moves here)
        old, old_data = _owner_of_chat(chat_id)
        if old and old.pk != s.owner.pk:
            _save(old, {"alerts": old_data.get("alerts", [])})
        _save(s.owner, {"chat_id": chat_id, "name": (msg.get("from") or {}).get("first_name", ""), "alerts": data.get("alerts", []), "linked_at": time.time()})
        _send(chat_id, f"✅ <b>Linked.</b> Your {site_name(s.owner)} alerts will arrive here.\n\n" + HELP)
        return
    owner, data = _owner_of_chat(chat_id)
    if text.startswith("/start") or not owner:
        _send(chat_id, "Hi! To get your alerts here, open the site, click the Telegram button on the left toolbar and press <b>Link Telegram</b>." if not owner else HELP)
        return
    cmd = text.split()[0].split("@")[0].lower() if text else ""
    if cmd == "/alerts":
        items = data.get("alerts") or []
        if not items:
            _send(chat_id, "No alerts yet. Make one on the chart (Alt + A).")
            return
        lines = [f"• <b>{html.escape(a['symbol'])}</b> {html.escape(a['condition'])} {html.escape(a['value'])}" + (f" <i>({html.escape(a['status'])})</i>" if a.get("status") and a["status"] != "active" else "") for a in items[:40]]
        _send(chat_id, f"<b>Your alerts</b> ({len(items)})\n" + "\n".join(lines))
    elif cmd == "/mute":
        arg = text.split()[1] if len(text.split()) > 1 else "1h"
        mm = re.match(r"^(\d+)\s*([mhd])$", arg.lower())
        if not mm:
            _send(chat_id, "Say how long, e.g. /mute 30m, /mute 2h or /mute 1d.")
            return
        secs = int(mm.group(1)) * {"m": 60, "h": 3600, "d": 86400}[mm.group(2)]
        secs = min(secs, 30 * 86400)
        _save(owner, {**data, "muted_until": time.time() + secs})
        _send(chat_id, f"🔕 Alerts paused for {mm.group(1)}{mm.group(2)}. /unmute to turn them on again.")
    elif cmd == "/unmute":
        _save(owner, {**data, "muted_until": None})
        _send(chat_id, "🔔 Alerts are on again.")
    elif cmd == "/stop":
        _save(owner, {"alerts": data.get("alerts", [])})
        _send(chat_id, "Unlinked. You won't get alerts here any more. Link again from the site's Telegram button.")
    else:
        _send(chat_id, HELP)


@api_view(["POST"])
def telegram_hook(request):
    if not _token() or request.headers.get("X-Telegram-Bot-Api-Secret-Token") != _secret():
        return Response(status=status.HTTP_403_FORBIDDEN)
    msg = (request.data or {}).get("message")
    if isinstance(msg, dict):
        try:
            _handle(msg)
        except Exception:
            pass   # (always 200: Telegram would otherwise resend the same update)
    return Response({"ok": True})
