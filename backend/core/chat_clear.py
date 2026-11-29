"""Delete a chat for me: someone clears a conversation on their side only — a private chat, a group
chat or a collab's chat. The messages stay for everyone else; for this person, those sent until then
are no longer shown (new ones are). Kept server-side in the user's settings under "srv:chatCleared"
({key: unix seconds}); keys: "dm:<collab token>:<partner uid>", "group:<group token>", "room:<collab token>".

POST chats/clear/<uid>/  {key}  -> {"cleared": key, "at": seconds}
"""
import json
import re
import time
from datetime import datetime, timezone as dt_tz

from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .auth import require_session
from .models import UserSetting

KEY = "srv:chatCleared"
VALID = re.compile(r"^(dm:[\w-]{1,80}:[\w-]{1,128}|group:[\w-]{1,80}|room:[\w-]{1,80})$")


def _load(profile):
    s = UserSetting.objects.filter(owner=profile, key=KEY).first()
    try:
        return json.loads(s.value) if s else {}
    except ValueError:
        return {}


def cleared_at(profile, key):
    """When this person cleared that chat (an aware datetime), or None"""
    t = _load(profile).get(key)
    return datetime.fromtimestamp(t, tz=dt_tz.utc) if t else None


@api_view(["POST"])
def clear_chat(request, uid):
    me, denied = require_session(request, uid)
    if denied:
        return denied
    key = str((request.data or {}).get("key") or "")
    if not VALID.match(key):
        return Response({"error": "Unknown chat"}, status=status.HTTP_400_BAD_REQUEST)
    data = _load(me)
    now = int(time.time())
    data[key] = now
    UserSetting.objects.update_or_create(owner=me, key=KEY, defaults={"value": json.dumps(data), "updated_at": now * 1000})
    return Response({"cleared": key, "at": now})
