"""Alerts and buy / sell messages to Discord (premium with the extras): the user makes a webhook for a
channel of theirs in Discord (Channel settings -> Integrations -> Webhooks -> Copy URL) and pastes it
here; alerts and / or buy / sell messages are posted there as coloured cards. No bot: a webhook can
only post into the one channel it was made for.

GET    alerts/discord/<uid>/   -> {"alerts": channel name | null, "trades": channel name | null}
POST   alerts/discord/<uid>/   {"action": "set", "dest": "alerts"|"trades", "url"}  (checked, a first card posted)
                               {"action": "clear", "dest"}
                               {"action": "test", "dest"?}
                               {"action": "send", "dest"?, "symbol", "title", "text", "price"?, "side"?}

The webhook links are secrets (anyone with one can post in that channel): kept server-side in the
user's settings under "srv:discord" (settings sync never reads or writes srv: keys), encrypted, and
never sent back to the browser.
"""
import base64
import hashlib
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .auth import require_session
from .models import UserSetting
from .sites import site_name

KEY = "srv:discord"
DESTS = ("alerts", "trades")
URL_RE = re.compile(r"^https://(?:(?:canary|ptb)\.)?discord(?:app)?\.com/api(?:/v\d+)?/webhooks/(\d{5,25})/([\w-]{20,120})/?$")
MAX_TEXT = 1500
MIN_GAP_S = 2.0          # at most one message every 2 s per user and channel
UA = "DiscordBot (https://34-93-138-162.sslip.io, 1.0)"   # (Discord refuses Python's default agent)
COLOURS = {"buy": 0x089981, "sell": 0xF23645, "alert": 0x2962FF, "ok": 0x089981}
_last_send: dict = {}


class DiscordError(Exception):
    def __init__(self, msg, code=None):
        super().__init__(msg)
        self.code = code


def _fernet():
    key = hashlib.sha256(("discord-webhooks:" + settings.SECRET_KEY).encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def _enc(url):
    return _fernet().encrypt(url.encode()).decode()


def _dec(token):
    try:
        return _fernet().decrypt(token.encode()).decode()
    except (InvalidToken, AttributeError, ValueError):
        return None


def _http(method, url, body=None, timeout=10):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={"User-Agent": UA, **({"Content-Type": "application/json"} if data else {})})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        try:
            d = json.loads(e.read() or b"{}")
        except ValueError:
            d = {}
        raise DiscordError(d.get("message") or f"HTTP {e.code}", e.code)


def _load(me):
    s = UserSetting.objects.filter(owner=me, key=KEY).first()
    try:
        return json.loads(s.value) if s else {}
    except ValueError:
        return {}


def _save(me, data):
    UserSetting.objects.update_or_create(owner=me, key=KEY, defaults={"value": json.dumps(data), "updated_at": int(time.time() * 1000)})


def _site(request):
    import os
    # (the page that asked: TradePilot's or VelorisCharts' own address, for links back to the chart)
    origin = (request.headers.get("Origin") or "").rstrip("/")
    if origin.startswith("https://") or origin.startswith("http://localhost"):
        return origin
    return os.environ.get("SITE_URL", "").rstrip("/") or request.build_absolute_uri("/").rstrip("/")


def _post(url, embed, name="TradePilot"):
    # wait=true: Discord answers with the message (and errors come back now, not silently)
    _http("POST", url + ("&" if "?" in url else "?") + "wait=true",
          {"username": name, "embeds": [embed], "allowed_mentions": {"parse": []}})


def _status(data):
    return {d: (data.get(d) or {}).get("name") for d in DESTS}


@api_view(["GET", "POST"])
def discord(request, uid):
    me, denied = require_session(request, uid)
    if denied:
        return denied
    data = _load(me)
    if request.method == "GET":
        return Response(_status(data))
    body = request.data or {}
    action = body.get("action")
    dest = body.get("dest") if body.get("dest") in DESTS else "alerts"
    try:
        if action == "set":
            url = str(body.get("url") or "").strip()
            m = URL_RE.match(url)
            if not m:
                return Response({"error": "Paste the webhook's link from Discord (it starts https://discord.com/api/webhooks/)", "code": "bad_url"}, status=status.HTTP_400_BAD_REQUEST)
            url = f"https://discord.com/api/webhooks/{m.group(1)}/{m.group(2)}"
            try:
                info = _http("GET", url)
            except DiscordError:
                return Response({"error": "Discord doesn't know this webhook: copy its link again (it may have been deleted)", "code": "no_webhook"}, status=status.HTTP_400_BAD_REQUEST)
            # the channel's own name isn't in a webhook's info without a bot: the webhook's name, and its server's
            guild = (info.get("guild") or {}).get("name") if isinstance(info.get("guild"), dict) else None
            label = f"{info.get('name') or 'Webhook'}" + (f" ({guild})" if guild else "")
            what = "Alerts" if dest == "alerts" else "Buy and sell messages"
            _post(url, {"title": f"✅ {site_name(me)}", "description": f"{what} will be posted here.", "color": COLOURS["ok"]}, site_name(me))
            _save(me, {**data, dest: {"url": _enc(url), "name": label}})
            return Response(_status({**data, dest: {"name": label}}))
        if action == "clear":
            _save(me, {k: v for k, v in data.items() if k != dest})
            return Response(_status({k: v for k, v in data.items() if k != dest}))
        if action in ("test", "send"):
            entry = data.get(dest) or (data.get("alerts") if dest == "trades" else None)
            url = _dec(entry["url"]) if entry else None
            if not url:
                return Response({"error": "Add a Discord webhook first", "code": "not_set"}, status=status.HTTP_400_BAD_REQUEST)
            now = time.time()
            k = (me.pk, url)
            if now - _last_send.get(k, 0) < MIN_GAP_S:
                return Response({"error": "Too many messages"}, status=status.HTTP_429_TOO_MANY_REQUESTS)
            _last_send[k] = now
            site = _site(request)
            if action == "test":
                _post(url, {"title": f"🔔 {site_name(me)}", "description": "A test message. Your alerts and trades arrive like this.", "url": site + "/chart", "color": COLOURS["alert"]}, site_name(me))
            else:
                sym = str(body.get("symbol") or "")[:30]
                side = body.get("side") if body.get("side") in ("buy", "sell") else None
                embed = {
                    "title": str(body.get("title") or f"Alert on {sym}")[:200],
                    "description": str(body.get("text") or "")[:MAX_TEXT],
                    "color": COLOURS[side] if side else COLOURS["alert"],
                    "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                    "footer": {"text": site_name(me)},
                }
                if sym:
                    embed["url"] = f"{site}/chart?symbol={urllib.parse.quote(sym)}"
                price = body.get("price")
                if isinstance(price, (int, float)) and dest == "alerts":
                    embed["fields"] = [{"name": "Price", "value": f"{price:g}", "inline": True}]
                _post(url, embed, site_name(me))
            return Response({"sent": True})
    except DiscordError as e:
        if e.code in (401, 403, 404):
            return Response({"error": "Discord says this webhook is gone (deleted in Discord): add it again", "code": "gone"}, status=status.HTTP_409_CONFLICT)
        if e.code == 429:
            return Response({"error": "Discord asks to slow down: try again in a moment"}, status=status.HTTP_429_TOO_MANY_REQUESTS)
        return Response({"error": f"Discord: {e}"}, status=status.HTTP_502_BAD_GATEWAY)
    except Exception as e:   # Discord unreachable
        return Response({"error": f"Discord: {e}"}, status=status.HTTP_502_BAD_GATEWAY)
    return Response({"error": "Unknown action"}, status=status.HTTP_400_BAD_REQUEST)
