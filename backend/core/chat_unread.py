"""New messages in your collabs' group chats (private chats and groups have their own counts: dms/ and
groups/), for the toast shown after signing in. Unread: from someone else, after how far you'd read
that chat (chat_read_at; never read: since you joined), after a "Delete chat for me".

GET collab/<uid>/chats/unread/ -> {"collabs": [{token, name, unread, last: {author_name, text}}], "unread": n}
"""
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .auth import require_session
from .chat_clear import cleared_at
from .models import CollabMember


@api_view(["GET"])
def collab_unread(request, uid):
    me, denied = require_session(request, uid)
    if denied:
        return denied
    out = []
    for m in CollabMember.objects.filter(profile=me).select_related("room"):
        since = m.chat_read_at or m.invited_at
        cleared = cleared_at(me, f"room:{m.room.token}")
        if cleared and cleared > since:
            since = cleared
        qs = m.room.messages.filter(recipient__isnull=True, created_at__gt=since).exclude(kind="system").exclude(author=me)
        n = qs.count()
        if n:
            last = qs.select_related("author").order_by("-created_at").first()
            out.append({"token": m.room.token, "name": m.room.name, "unread": n,
                        "last": {"author_name": getattr(last.author, "name", "") or "Someone", "text": (last.text or "")[:120]}})
    out.sort(key=lambda c: -c["unread"])
    return Response({"collabs": out, "unread": sum(c["unread"] for c in out)})
