"""Replying to a Contact page message from the admin: the answer goes to the person's Chats, as a
one-to-one chat with the site's Support account ("VelorisCharts Support" / "TradePilot Support"),
and they get a notification. They can answer in the same chat; the whole conversation shows on the
message's page in the admin. Only for someone with an account on the site (signed in when they
wrote, or an account with that email)."""
import secrets

from django.utils import timezone

from .models import ChatGroup, ChatGroupMember, ChatGroupMessage, ContactMessage, TraderProfile

NAMES = {"veloris": "VelorisCharts Support", "tradepilot": "TradePilot Support"}


def recipient_of(msg: ContactMessage):
    if msg.profile_id:
        return msg.profile
    qs = TraderProfile.objects.filter(email__iexact=msg.email).exclude(uid__startswith="support-")
    return qs.filter(site="veloris").first() or qs.first()


def support_account(site: str) -> TraderProfile:
    p, _ = TraderProfile.objects.get_or_create(
        uid=f"support-{site}",
        defaults={"site": site, "name": NAMES.get(site, "Support"), "email": f"support-{site}@support.invalid"})
    return p


def conversation(person: TraderProfile):
    """The person's chat with Support (made the first time)"""
    support = support_account(person.site)
    key = "|".join(sorted([support.uid, person.uid]))
    g = ChatGroup.objects.filter(direct_key=key).first()
    if not g:
        g = ChatGroup.objects.create(token=secrets.token_urlsafe(12)[:16], name=f"{support.name} & {person.name}"[:80],
                                     created_by=support, direct_key=key)
    ChatGroupMember.objects.get_or_create(group=g, profile=support, defaults={"role": "admin", "last_read_at": timezone.now()})
    ChatGroupMember.objects.get_or_create(group=g, profile=person, defaults={"role": "admin"})
    return support, g


def reply(msg: ContactMessage, text: str):
    """Sends `text` to whoever wrote `msg`. -> (ok, explanation)"""
    text = (text or "").strip()
    if not text:
        return False, "Write a reply first."
    person = recipient_of(msg)
    if not person:
        return False, f"{msg.email} has no account on the site, so there's no Chats to reply in: answer by email instead."
    support, g = conversation(person)
    ChatGroupMessage.objects.create(group=g, author=support, kind="text", text=text[:4000])
    ChatGroup.objects.filter(id=g.id).update(updated_at=timezone.now())
    from .social import notify
    notify(person, support, "support_reply", f"{support.name} replied to your message: {text[:200]}", chat=g.token)
    ContactMessage.objects.filter(id=msg.id).update(is_read=True)
    return True, f"Sent to {person.name}'s Chats, with a notification."


def thread(msg: ContactMessage):
    """The conversation with Support so far, oldest first: [(who, text, at)]"""
    person = recipient_of(msg)
    if not person:
        return []
    key = "|".join(sorted([f"support-{person.site}", person.uid]))
    g = ChatGroup.objects.filter(direct_key=key).first()
    if not g:
        return []
    return [((m.author.name if m.author_id else "—"), m.text, m.created_at)
            for m in g.messages.select_related("author").order_by("created_at")[:200]]
