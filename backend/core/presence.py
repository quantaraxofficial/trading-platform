"""Who's on the site right now: the app pings every minute while it's open in a visible tab
(POST /api/users/presence/<uid>/ {where: "/chart"}); someone seen in the last ACTIVE_WINDOW is
active now (Django Admin: Trader profiles, the "Active now" filter and the count above the list)."""
from datetime import timedelta

from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .auth import require_session
from zoneinfo import ZoneInfo

from django.db.models import F

from .models import SiteTime, TraderProfile

IST = ZoneInfo("Asia/Kolkata")

ACTIVE_WINDOW = timedelta(minutes=2)


def active_now():
    return TraderProfile.objects.filter(last_seen__gte=timezone.now() - ACTIVE_WINDOW).order_by("-last_seen")


@api_view(["POST"])
def ping(request, uid):
    profile, denied = require_session(request, uid)
    if denied:
        return denied
    data = request.data if isinstance(request.data, dict) else {}
    now = timezone.now()
    # the features used since the last ping (Django Admin: the trader's "Features used" pie)
    from .feature_use import record
    record(profile, data.get("features"), now)
    if data.get("only_features"):
        return Response({"ok": True})   # (the tab was hidden: not presence)
    where = str(data.get("where") or "")[:40]
    # (.update: no other field's auto timestamps touched)
    TraderProfile.objects.filter(pk=profile.pk).update(last_seen=now, last_where=where)
    count_time(profile, profile.last_seen, now, active=bool(data.get("active") or data.get("features")))
    # who's on the site, per 5 minutes (Django Admin → Site analytics)
    from .traffic import note_presence
    note_presence(profile, now, where)
    return Response({"ok": True})


# Pings come every minute while the site is open in a visible tab: the time since the previous one is
# time on the site (at most MAX_GAP: a longer gap means it was closed or hidden in between)
MAX_GAP = 150


def count_time(profile, previous, now, active=False):
    if not previous:
        return
    gap = (now - previous).total_seconds()
    if not 0 < gap <= MAX_GAP:
        return
    day = now.astimezone(IST).date()
    row, _ = SiteTime.objects.get_or_create(profile=profile, day=day)
    add = int(round(gap))
    # (active: they did something on the page since the ping before; otherwise it was only open)
    SiteTime.objects.filter(pk=row.pk).update(seconds=F("seconds") + add, **({"active_seconds": F("active_seconds") + add} if active else {}))


# ---- signed-out visitors (Django Admin → Site analytics: visitors and how many sign up)

import re as _re
from urllib.parse import urlparse

_VID = _re.compile(r"^[A-Za-z0-9_-]{8,40}$")


@api_view(["POST"])
def visit(request):
    """POST {vid, where, ref?}: a signed-out browser has the site open (once a minute while a tab is
    visible). vid is a random id the browser keeps; ref the page it came from (only the other site's
    name is kept). Nothing else about the visitor is stored."""
    data = request.data if isinstance(request.data, dict) else {}
    vid = str(data.get("vid") or "")
    if not _VID.match(vid):
        return Response({"ok": False}, status=400)
    where = str(data.get("where") or "/")[:80]
    host = ""
    ref = str(data.get("ref") or "")[:500]
    if ref.startswith(("http://", "https://")):
        host = (urlparse(ref).hostname or "")[:120]
        if host.startswith("www."):
            host = host[4:]
        if host and host == (request.get_host() or "").split(":")[0]:
            host = ""   # (its own pages aren't where it came from)
    from .traffic import note_visit
    note_visit(vid, where, host, request.headers.get("User-Agent") or "", timezone.now())
    return Response({"ok": True})


@api_view(["POST"])
def lag(request):
    """POST {vid?, uid?, session_key?, where, worst_ms, total_ms, count}: this browser's page froze
    (didn't respond) for a second or more in the last minute, as the page itself measured it. Signed
    in: with their session; otherwise the visitor's random id. Kept for Site analytics (slow or down)"""
    from .auth import session_owner
    from .models import ClientLag
    from .traffic import note_client_lag
    data = request.data if isinstance(request.data, dict) else {}
    try:
        worst = int(float(data.get("worst_ms") or 0))
        total = int(float(data.get("total_ms") or 0))
        count = int(data.get("count") or 0)
    except (TypeError, ValueError):
        return Response({"ok": False}, status=400)
    if not (1000 <= worst <= 600000) or count < 1:
        return Response({"ok": False}, status=400)
    vid = str(data.get("vid") or "")
    ClientLag.objects.create(at=timezone.now(), profile=session_owner(request), vid=vid if _VID.match(vid) else "",
                             where=str(data.get("where") or "")[:80], worst_ms=worst, total_ms=min(max(total, worst), 3600000),
                             count=min(count, 1000), device=(request.headers.get("User-Agent") or "")[:255])
    note_client_lag(worst)
    return Response({"ok": True})

