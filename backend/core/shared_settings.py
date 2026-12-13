"""Shared settings files (premium accounts with the extras): someone publishes their settings file
(the site's Settings → Share on my account) and other premium accounts find and apply it.

GET    shared-settings/<uid>/?q=        -> {"items": [...], "mine": [...]}  (newest first, without the data)
POST   shared-settings/<uid>/           {name, description?, data} -> the item
GET    shared-settings/<uid>/<id>/      -> the item with its data (counts a use)
DELETE shared-settings/<uid>/<id>/      (your own)
"""
import json

from django.db.models import F, Q
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .auth import require_session
from .models import SharedSettings

MAX_BYTES = 8_000_000
MAX_PER_OWNER = 20
APP = "tradepilot-settings"
# Never shared, whatever the browser sends: how alerts reach someone (webhooks, messengers), their
# replays, watchlists and chart tabs, the tours they've seen
PRIVATE_KEYS = {"tv:alert-notify", "tv:savedReplays", "tv:watchlists", "tv:layouts", "tv:toursSeen"}


def _item(s, data=False):
    out = {"id": s.id, "name": s.name, "description": s.description, "size": s.size, "uses": s.uses,
           "owner": {"name": s.owner.name or "A trader", "username": getattr(s.owner, "username", None)},
           "created_at": s.created_at.isoformat(), "updated_at": s.updated_at.isoformat()}
    if data:
        out["data"] = s.data
    return out


def clean(data):
    """The settings file as shared: its settings (strings, no private keys) and drawing templates; the
    owner's account details left out"""
    if not isinstance(data, dict) or data.get("app") != APP or not isinstance(data.get("settings"), dict):
        raise ValueError("Not a VelorisCharts settings file")
    settings = {k: v for k, v in data["settings"].items() if isinstance(k, str) and isinstance(v, str) and k not in PRIVATE_KEYS}
    tpl = [t for t in (data.get("drawing_templates") or []) if isinstance(t, dict) and isinstance(t.get("tool_type"), str)
           and isinstance(t.get("name"), str) and isinstance(t.get("settings"), dict)]
    return {"app": APP, "version": data.get("version") or 1, "exported_at": str(data.get("exported_at") or "")[:40],
            "settings": settings, "drawing_templates": tpl}


@api_view(["GET", "POST"])
def shared_list(request, uid):
    me, denied = require_session(request, uid)
    if denied:
        return denied
    if request.method == "GET":
        qs = SharedSettings.objects.select_related("owner")
        q = (request.query_params.get("q") or "").strip()[:60]
        found = qs.filter(Q(name__icontains=q) | Q(description__icontains=q) | Q(owner__name__icontains=q)) if q else qs
        return Response({"items": [_item(s) for s in found.exclude(owner=me)[:100]],
                         "mine": [_item(s) for s in qs.filter(owner=me)]})
    d = request.data if isinstance(request.data, dict) else {}
    name = str(d.get("name") or "").strip()[:80]
    if not name:
        return Response({"error": "Give it a name"}, status=status.HTTP_400_BAD_REQUEST)
    try:
        data = clean(d.get("data"))
    except ValueError as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    size = len(json.dumps(data))
    if size > MAX_BYTES:
        return Response({"error": "The settings file is too big to share (over 8 MB: a large background picture?)"}, status=status.HTTP_400_BAD_REQUEST)
    if SharedSettings.objects.filter(owner=me).count() >= MAX_PER_OWNER:
        return Response({"error": f"You can share up to {MAX_PER_OWNER}; remove one first"}, status=status.HTTP_400_BAD_REQUEST)
    s = SharedSettings.objects.create(owner=me, name=name, description=str(d.get("description") or "").strip()[:300], data=data, size=size)
    return Response(_item(s), status=status.HTTP_201_CREATED)


@api_view(["GET", "DELETE"])
def shared_item(request, uid, sid):
    me, denied = require_session(request, uid)
    if denied:
        return denied
    s = SharedSettings.objects.select_related("owner").filter(id=sid).first()
    if not s:
        return Response({"error": "Not found"}, status=status.HTTP_404_NOT_FOUND)
    if request.method == "DELETE":
        if s.owner_id != me.id:
            return Response({"error": "Only its owner can remove it"}, status=status.HTTP_403_FORBIDDEN)
        s.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    if s.owner_id != me.id:
        SharedSettings.objects.filter(id=s.id).update(uses=F("uses") + 1)
    return Response(_item(s, data=True))
