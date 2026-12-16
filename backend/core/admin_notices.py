"""The admin's notifications: new failed requests (errors), Contact page messages and feedback. A bell
in the admin's header shows how many each admin hasn't seen yet and lists them; on opening the admin
(and when more arrive) they pop up as toasts (core/admin_theme/admin/base_site.html). Clicking one
opens it (and counts it seen); "open all" opens the list of a kind's new ones (and counts them all
seen). What each admin has seen is theirs (models.AdminSeen): a time up to which everything is seen,
and the ones seen one by one after it. Marking the errors all seen deletes them (every error up to then)."""
from datetime import timedelta

from django.http import HttpResponseRedirect, JsonResponse
from django.urls import reverse
from django.utils import timezone
from django.views.decorators.http import require_POST

FIRST_LOOK_BACK = timedelta(days=7)    # an admin's first time: the last week's are new
ITEMS_PER_KIND = 50   # (the bell panel scrolls through them: with 8 there was nothing to scroll to)
MAX_SEEN_IDS = 500


def _kinds():
    from .models import BrokerAlert, ContactMessage, FeedbackMessage, FeedOutage, TradePilotError, VelorisChartsError

    def error_title(o):
        return f"{o.method} {o.path} → {o.status_code or 'no connection'}"

    def error_sub(o):
        who = o.user.name if o.user_id and o.user else "signed out"
        return f"{who} · {o.reason_code}" + (f": {o.reason_message[:80]}" if o.reason_message else "")

    def feed_sub(o):
        last = timezone.localtime(o.last_bar_at).strftime("%d %b %H:%M") if o.last_bar_at else "?"
        back = f" · back at {timezone.localtime(o.resumed_at):%H:%M}" if o.resumed_at else " · still down"
        return f"last bar {last}{back}"

    return {
        "broker": {"model": BrokerAlert, "label": "MT5 accounts refused", "one": "MT5 account refused",
                   "title": lambda o: f"MT5 account {o.login} refused: the demo has probably expired, renew it",
                   "sub": lambda o: (o.message[:80] or "authorization failed") + (f" · fixed {timezone.localtime(o.resolved_at):%d %b %H:%M}" if o.resolved_at else " · still refused"),
                   "related": (), "toast": "{n} — renew the demo account"},
        "feeds": {"model": FeedOutage, "label": "live feeds stopped", "one": "live feed stopped",
                  "title": lambda o: f"{o.symbol}: live feed stopped in market hours", "sub": feed_sub,
                  "related": (), "toast": "{n} — check the data feeds"},
        # (each site's errors in their own section; "errors" keeps the admins' seen state from before)
        "errors": {"model": TradePilotError, "label": "TradePilot errors", "one": "TradePilot error", "title": error_title,
                   "sub": error_sub, "related": ("user",), "toast": "new {n} — check them out"},
        "errors_vc": {"model": VelorisChartsError, "label": "VelorisCharts errors", "one": "VelorisCharts error",
                      "title": error_title, "sub": error_sub, "related": ("user",), "toast": "new {n} — check them out"},
        "contact": {"model": ContactMessage, "label": "contact messages", "one": "contact message",
                    "title": lambda o: f"{o.name} <{o.email}>", "sub": lambda o: o.message[:100], "related": ("profile",),
                    "toast": "new {n} from the Contact page"},
        "feedback": {"model": FeedbackMessage, "label": "feedback messages", "one": "feedback message",
                     "title": lambda o: (o.user.name if o.user_id and o.user else "Signed-out visitor") + (f" · {o.symbol}" if o.symbol else ""),
                     "sub": lambda o: o.message[:100], "related": ("user",), "toast": "new {n} from the site"},
    }


def _seen(user, kind):
    from .models import AdminSeen
    row, _ = AdminSeen.objects.get_or_create(user=user, kind=kind, defaults={"seen_until": timezone.now() - FIRST_LOOK_BACK})
    return row


def _notifiable(kind, qs):
    """Errors worth a notification. Kept in Failed requests but not notified: a user's own network
    going away (live connections that couldn't connect or dropped, requests with no answer — sleep,
    Wi-Fi changes, VPNs), and alert firings (information, not errors)."""
    if not kind.startswith("errors"):
        return qs
    from django.db.models import Q
    return qs.exclude(Q(reason_code__in=("connection_failed", "alert_fired"))
                      | Q(reason_code="request_failed", reason_message__contains=": no answer ("))


def _unseen(user, kind, k):
    row = _seen(user, kind)
    qs = _notifiable(kind, k["model"].objects.filter(created_at__gt=row.seen_until).exclude(pk__in=row.seen_ids or []))
    return row, qs


def _change_url(kind, obj_id):
    model = _kinds()[kind]["model"]
    return reverse(f"admin:{model._meta.app_label}_{model._meta.model_name}_change", args=[obj_id])


def state(user):
    out, total = [], 0
    for kind, k in _kinds().items():
        _, qs = _unseen(user, kind, k)
        n = qs.count()
        total += n
        items = [{"id": o.pk, "title": k["title"](o), "sub": k["sub"](o), "at": int(o.created_at.timestamp() * 1000),
                  "url": reverse("admin_notice_open_item", args=[kind, o.pk])}
                 for o in qs.select_related(*k["related"]).order_by("-created_at")[:ITEMS_PER_KIND]]
        label = k["one"] if n == 1 else k["label"]
        out.append({"kind": kind, "label": k["label"], "count": n, "newest": items[0]["id"] if items else 0, "items": items,
                    "toast": k["toast"].format(n=f"{n} {label}") if n else "",
                    "url": reverse("admin_notice_open_kind", args=[kind])})
    # (a refused MT5 account stays on every admin page until it's fixed, seen or not)
    from .models import BrokerAlert, Maintenance
    alert = ""
    open_ = BrokerAlert.objects.filter(resolved_at__isnull=True).order_by("created_at").first()
    if open_:
        since = timezone.localtime(open_.created_at).strftime("%d %b %H:%M")
        alert = (f"MT5 demo account {open_.login} is refused since {since} (expired?). Renew it at Vantage, then sign in "
                 f"on the MT5 server (VNC) with Save password ticked."
                 + (" Users see the maintenance notice meanwhile." if Maintenance.current().is_on() else ""))
    return {"total": total, "kinds": out, "alert": alert}


def notices_json(request):
    return JsonResponse(state(request.user))


def open_kind(request, kind):
    """The list of a kind's new ones (from the oldest not seen), all of them counted seen"""
    k = _kinds().get(kind)
    if not k:
        return HttpResponseRedirect(reverse("admin:index"))
    row, qs = _unseen(request.user, kind, k)
    oldest = qs.order_by("created_at").values_list("created_at", flat=True).first()
    row.seen_until, row.seen_ids = timezone.now(), []
    row.save(update_fields=["seen_until", "seen_ids"])
    model = k["model"]
    url = reverse(f"admin:{model._meta.app_label}_{model._meta.model_name}_changelist")
    if oldest:
        from urllib.parse import urlencode
        url += "?" + urlencode({"created_at__gte": timezone.localtime(oldest).isoformat(sep=" ", timespec="seconds")})
    return HttpResponseRedirect(url)


def open_item(request, kind, obj_id):
    """One of them: counted seen (contact and feedback also marked read) and opened"""
    k = _kinds().get(kind)
    if not k:
        return HttpResponseRedirect(reverse("admin:index"))
    row = _seen(request.user, kind)
    ids = [i for i in (row.seen_ids or []) if isinstance(i, int)]
    if obj_id not in ids:
        ids = (ids + [obj_id])[-MAX_SEEN_IDS:]
        row.seen_ids = ids
        row.save(update_fields=["seen_ids"])
    if kind in ("contact", "feedback"):
        k["model"].objects.filter(pk=obj_id).update(is_read=True)
    return HttpResponseRedirect(_change_url(kind, obj_id))


@require_POST
def mark_all_seen(request):
    kinds = [request.POST.get("kind")] if request.POST.get("kind") in _kinds() else list(_kinds())
    now = timezone.now()
    for kind in kinds:
        row = _seen(request.user, kind)
        row.seen_until, row.seen_ids = now, []
        row.save(update_fields=["seen_until", "seen_ids"])
        # Errors marked seen are deleted (to free the space): every one up to now, the noise kept out of
        # the notifications too (it's in the same table)
        # (only that site's: each site's section deletes its own)
        if kind.startswith("errors"):
            _kinds()[kind]["model"].objects.filter(created_at__lte=now).delete()
    return JsonResponse(state(request.user))
