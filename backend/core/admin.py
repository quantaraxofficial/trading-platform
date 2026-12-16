from django import forms
from django.contrib import admin, messages
from django.db import transaction
from django.shortcuts import redirect
from django.template.response import TemplateResponse
from django.urls import path
from django.utils import timezone
import json
from decimal import Decimal
from django.utils.html import format_html, format_html_join
from .models import TraderProfile, BacktestSession, UserActionLog, FailedRequest, StrategyRun, TradePilotError, VelorisChartsError, FeedbackMessage, CollabRoom, CollabMember, CollabMessage, CollabJoinRequest
from .models import LockedFeature, PlanSettings, Subscription, Earning, Reseller
from .models import BacktestRun, TradeJournal, ReplaySession, SavedReplay, SessionRecording
from . import access
from .models import GitHubLink, Follow, PublishedScript, Notification, TraderSource

@admin.register(FeedbackMessage)
class FeedbackMessageAdmin(admin.ModelAdmin):
    """Bug reports / feedback the users send from the chart's Send-feedback button.
    New reports land here; `is_read` lets you tick off the ones you've handled."""
    list_display = ("created_at", "user", "message_snippet", "symbol", "interval", "image_count", "is_read")
    list_filter = ("is_read", "created_at", "symbol")
    search_fields = ("message", "user__name", "user__email", "session_key", "page_url")
    date_hierarchy = "created_at"
    ordering = ("-created_at",)
    actions = ["mark_read", "mark_unread"]
    readonly_fields = ("created_at", "user", "session_key", "message", "images_full",
                      "symbol", "interval", "page_url", "user_agent", "ip")

    @admin.display(description="Message")
    def message_snippet(self, obj):
        return (obj.message or "")[:80]

    @admin.display(description="Images")
    def image_count(self, obj):
        return len(obj.images or [])

    @admin.display(description="Images")
    def images_full(self, obj):
        if not obj.images:
            return "—"
        urls = "".join(
            f'<a href="{url}" target="_blank" style="display:block;margin:4px 0">'
            f'<img src="{url}" style="max-width:220px;max-height:140px;border:1px solid #ccc;border-radius:4px"></a>'
            for url in obj.images
        )
        return format_html("<div>{}</div>", urls)

    @admin.action(description="Mark selected as read")
    def mark_read(self, request, queryset):
        queryset.update(is_read=True)

    @admin.action(description="Mark selected as unread")
    def mark_unread(self, request, queryset):
        queryset.update(is_read=False)

    def has_add_permission(self, request):
        return False   # records come from the app, not the admin
    def has_change_permission(self, request, obj=None):
        # only the admin checkbox (is_read) is editable; content is readonly
        return True
    def get_readonly_fields(self, request, obj=None):
        # everything except the read flag
        return [f for f in self.readonly_fields if f != "is_read"]


@admin.register(FailedRequest)
class FailedRequestAdmin(admin.ModelAdmin):
    """Why a user's request did not come back: who, which endpoint, status, and the reason."""
    list_display = ("created_at", "site", "user", "source", "path", "symbol", "method", "status_code", "reason_code", "ip")
    list_filter = ("site", "source", "status_code", "reason_code", "user")
    date_hierarchy = "created_at"  # day/week/month drill-down (change_list block; the default admin index template doesn't render list_filter)
    search_fields = ("path", "reason_message", "user__name", "user__email", "session_key")
    readonly_fields = ("created_at", "site", "user", "session_key", "source", "path", "symbol",
                       "method", "status_code", "reason_code", "reason_message", "details_code",
                       "user_agent", "ip")
    exclude = ("details",)
    ordering = ("-created_at",)

    @admin.display(description="Details (a failed Pine script's whole code: copy it to try it on TradingView)")
    def details_code(self, obj):
        if not obj.details:
            return "-"
        return format_html(
            '<div><button type="button" class="button" onclick="navigator.clipboard.writeText(this.parentNode.querySelector(\'pre\').innerText);this.textContent=\'Copied\'">Copy</button>'
            '<pre style="max-height:420px;overflow:auto;white-space:pre;margin-top:6px;padding:8px;border:1px solid var(--hairline-color,#ddd);border-radius:4px">{}</pre></div>', obj.details)

    @admin.display(description="Symbol")
    def symbol(self, obj):
        """Which symbol it was for: a ?symbol= in the path, or the reason's "SYMBOL: …" / "for SYMBOL"
        (quote and candle errors name it); "-" when it doesn't say"""
        import re
        from urllib.parse import parse_qs, urlsplit
        q = parse_qs(urlsplit(obj.path or "").query).get("symbol")
        if q and q[0].strip():
            return q[0]
        msg = obj.reason_message or ""
        m = re.match(r"^\s*([A-Za-z0-9._/:!-]{1,30})\s*:\s", msg) or re.search(r"\bfor ([A-Z0-9._/:!-]{2,30})\b", msg)
        if m:
            return m.group(1)
        return "(empty)" if re.match(r"^\s*:\s", msg) else "-"

    def has_add_permission(self, request):
        return False   # records are system-generated, not hand-entered
    def has_change_permission(self, request, obj=None):
        return False   # read-only detail view


# Each site's errors in a list of its own (both sites share this backend); "Failed requests" has them all
@admin.register(TradePilotError)
class TradePilotErrorAdmin(FailedRequestAdmin):
    list_display = tuple(f for f in FailedRequestAdmin.list_display if f != "site")
    list_filter = tuple(f for f in FailedRequestAdmin.list_filter if f != "site")


@admin.register(VelorisChartsError)
class VelorisChartsErrorAdmin(TradePilotErrorAdmin):
    pass

@admin.register(StrategyRun)
class StrategyRunAdmin(admin.ModelAdmin):
    """Every strategy users put on a chart, saved or not (one row per different code)"""
    list_display = ("last_run_at", "site", "user", "name", "language", "saved", "symbol", "interval", "runs")
    list_filter = ("site", "saved", "language", "user")
    date_hierarchy = "last_run_at"
    search_fields = ("name", "code", "user__name", "user__email", "symbol")
    readonly_fields = ("last_run_at", "first_run_at", "site", "user", "name", "language", "saved", "symbol",
                       "interval", "runs", "code_view")
    exclude = ("code", "code_hash")

    @admin.display(description="Code")
    def code_view(self, obj):
        return format_html(
            '<div><button type="button" class="button" onclick="navigator.clipboard.writeText(this.parentNode.querySelector(\'pre\').innerText);this.textContent=\'Copied\'">Copy</button>'
            '<pre style="max-height:600px;overflow:auto;white-space:pre;margin-top:6px;padding:8px;border:1px solid var(--hairline-color,#ddd);border-radius:4px">{}</pre></div>', obj.code)

    def has_add_permission(self, request):
        return False
    def has_change_permission(self, request, obj=None):
        return False

class SubscriptionInline(admin.TabularInline):
    """Their payments: every paid period (6 months, then 1 month…), each editable — dates, length,
    amount, note; add one with "Add another" (shown at the top of a trader's page)"""
    model = Subscription
    extra = 0
    verbose_name = "payment"
    verbose_name_plural = "Payments (every subscription they paid for — edit any of them)"
    fields = ('starts_at', 'ends_at', 'months', 'days', 'amount', 'note', 'created_at')
    readonly_fields = ('created_at',)


class AccessFilter(admin.SimpleListFilter):
    title = 'subscription'
    parameter_name = 'access'

    def lookups(self, request, model_admin):
        return [('active', 'Active'), ('ending', 'Ends within 7 days'), ('ended', 'Ended'), ('never', 'Never subscribed')]

    def queryset(self, request, qs):
        from django.db.models import Max
        now = timezone.now()
        qs = qs.annotate(_until=Max('subscriptions__ends_at'))
        if self.value() == 'active':
            return qs.filter(_until__gt=now)
        if self.value() == 'ending':
            return qs.filter(_until__gt=now, _until__lte=now + timezone.timedelta(days=7))
        if self.value() == 'ended':
            return qs.filter(_until__lte=now)
        if self.value() == 'never':
            return qs.filter(_until__isnull=True)
        return qs


class JoinedOrderFilter(admin.SimpleListFilter):
    """The latest people to join first, or the oldest accounts first"""
    title = 'joined'
    parameter_name = 'joined'

    def lookups(self, request, model_admin):
        return [('latest', 'Latest joined first'), ('oldest', 'Oldest first')]

    def queryset(self, request, queryset):
        if self.value() == 'latest':
            return queryset.order_by('-created_at')
        if self.value() == 'oldest':
            return queryset.order_by('created_at')
        return queryset


class ActiveNowFilter(admin.SimpleListFilter):
    """Who has the site open right now (core/presence.py)"""
    title = 'activity'
    parameter_name = 'online'

    def lookups(self, request, model_admin):
        return [('now', 'Active now'), ('today', 'Seen in the last 24 hours')]

    def queryset(self, request, qs):
        from .presence import ACTIVE_WINDOW
        now = timezone.now()
        if self.value() == 'now':
            return qs.filter(last_seen__gte=now - ACTIVE_WINDOW)
        if self.value() == 'today':
            return qs.filter(last_seen__gte=now - timezone.timedelta(days=1))
        return qs


from .features import FEATURES, KEYS as FEATURE_KEYS


class TraderProfileForm(forms.ModelForm):
    """An account's page: the features they can use as ticks (stored as the ones switched off)"""
    features = forms.MultipleChoiceField(choices=FEATURES, required=False, widget=forms.CheckboxSelectMultiple,
                                         label="Features they can use", help_text="Unticked: hidden / refused for this account")

    class Meta:
        model = TraderProfile
        exclude = ['disabled_features']

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        off = set(getattr(self.instance, 'disabled_features', None) or [])
        self.fields['features'].initial = [k for k in FEATURE_KEYS if k not in off]

    def save(self, commit=True):
        self.instance.disabled_features = [k for k in FEATURE_KEYS if k not in (self.cleaned_data.get('features') or [])]
        return super().save(commit)


class CreateAccountForm(forms.Form):
    site = forms.ChoiceField(choices=list(TraderProfile._meta.get_field('site').choices) + [('both', 'Both sites (the same sign-in on each)')], initial='tradepilot', required=False,
                             help_text="Which site the account is for. Both sites: the same email / user ID and password work on TradePilot and on VelorisCharts")
    name = forms.CharField(max_length=255)
    login = forms.CharField(max_length=254, label="Email or user ID",
                            help_text="An email, or a user ID (3–32 letters, digits, . - _) they sign in with instead")
    months = forms.TypedChoiceField(choices=[(1, '1 month'), (3, '3 months'), (6, '6 months'), (12, '12 months'), (-1, 'Unlimited'), (0, 'Days only (below)')], coerce=int, initial=1)
    days = forms.IntegerField(min_value=0, max_value=3650, initial=0, required=False, help_text="Extra days (added to the months)")
    amount = forms.CharField(max_length=40, required=False, help_text="What they paid, for your records (e.g. ₹1,500 UPI)")
    note = forms.CharField(max_length=300, required=False)
    phone = forms.CharField(max_length=20, required=False)
    plan = forms.ChoiceField(choices=[('pro', 'Premium (everything)'), ('basic', 'Premium without voice & live replay')], initial='pro',
                             help_text="Without voice & live replay: no voice assistant and no replay like the live market")
    # Device login (TraderProfile.device_policy / max_devices), as on an account's own page
    device_policy = forms.ChoiceField(choices=TraderProfile._meta.get_field('device_policy').choices, required=False, initial='',
                                      label="Device login", help_text="How many devices may be signed in")
    max_devices = forms.IntegerField(min_value=0, max_value=50, initial=0, required=False, label="Up to how many devices",
                                     help_text="With 'Multiple devices': how many at once (0: no limit)")

    features = forms.MultipleChoiceField(choices=FEATURES, initial=FEATURE_KEYS, required=False, widget=forms.CheckboxSelectMultiple,
                                         label="Features they can use", help_text="Untick what this account shouldn't have (it's hidden for them); change it later on their page")
    referred_by = forms.ModelChoiceField(queryset=Reseller.objects.filter(active=True), required=False, label="Brought by",
                                         help_text="A reseller who brought them (their commission counts this account)")

    def clean_login(self):
        v = self.cleaned_data['login']
        try:
            email = access.sign_in_email(v)
        except ValueError as e:
            raise forms.ValidationError(str(e))
        if '@' in v:
            forms.EmailField().clean(email)
        return email

    def clean(self):
        d = super().clean()
        if not (d.get('months') or d.get('days')):
            raise forms.ValidationError("Give at least some months or days")
        return d


def _extend_action(months):
    def action(modeladmin, request, queryset):
        for p in queryset:
            access.extend(p, months=months, note=f"Extended {months} month{'s' if months > 1 else ''} from admin")
        modeladmin.message_user(request, f"Extended {queryset.count()} account(s) by {months} month{'s' if months > 1 else ''}", messages.SUCCESS)
    action.__name__ = f"extend_{months}"
    action.short_description = f"Extend subscription by {months} month{'s' if months > 1 else ''}"
    return action


def _extend_days_action(days):
    def action(modeladmin, request, queryset):
        for p in queryset:
            access.extend(p, days=days, note=f"Extended {days} days from admin")
        modeladmin.message_user(request, f"Extended {queryset.count()} account(s) by {days} days", messages.SUCCESS)
    action.__name__ = f"extend_{days}d"
    action.short_description = f"Extend subscription by {days} days"
    return action


from .categories_admin import TraderCategoriesMixin  # noqa: E402  (student categories)



# ---- Resellers: a login that may only create accounts, with a commission on what those accounts paid
def reseller_of(user):
    try:
        return user.reseller if user.is_authenticated else None
    except Reseller.DoesNotExist:
        return None


def reseller_summary(r):
    """The accounts a reseller brought, what each paid (its subscriptions' amounts) and the commission"""
    from decimal import Decimal
    from .earnings import parse_amount
    rate = Decimal(r.commission_percent) / 100
    rows, total = [], Decimal(0)
    for p in r.accounts.prefetch_related('subscriptions').order_by('-created_at'):
        paid = sum(((parse_amount(s.amount) or (Decimal(0), ""))[0] for s in p.subscriptions.all()), Decimal(0))
        until = max((s.ends_at for s in p.subscriptions.all()), default=None)
        rows.append({"name": p.name, "email": p.email, "created": p.created_at, "until": until, "paid": paid, "commission": paid * rate})
        total += paid
    return {"mine": rows, "mine_total": total, "mine_commission": total * rate}


@admin.register(Reseller)
class ResellerAdmin(admin.ModelAdmin):
    """Resellers: who they are, their commission, how many accounts they brought, what those paid and
    the commission due. Their login: Users → their user (staff, no permissions); they set its password"""
    list_display = ('name', 'user', 'commission_percent', 'active', 'accounts_count', 'paid_total', 'commission_total')
    readonly_fields = ('accounts_count', 'paid_total', 'commission_total', 'created_at')
    fields = ('name', 'user', 'commission_percent', 'active', 'accounts_count', 'paid_total', 'commission_total', 'created_at')

    @admin.display(description="Accounts brought")
    def accounts_count(self, obj):
        return obj.accounts.count() if obj.pk else 0

    @admin.display(description="They paid")
    def paid_total(self, obj):
        return f"{reseller_summary(obj)['mine_total']:.2f}" if obj.pk else "—"

    @admin.display(description="Commission")
    def commission_total(self, obj):
        return f"{reseller_summary(obj)['mine_commission']:.2f}" if obj.pk else "—"


@admin.register(TraderProfile)
class TraderProfileAdmin(TraderCategoriesMixin, admin.ModelAdmin):
    form = TraderProfileForm
    list_display = ('name', 'site', 'online', 'sign_in', 'phone', 'access_status', 'access_until_col', 'paid_col', 'tier', 'came_from', 'referred_by', 'categories_col', 'created_at', 'last_login', 'presence_dot')
    list_filter = ('site', JoinedOrderFilter, 'email_updates', ActiveNowFilter, AccessFilter, 'tier', 'source_kind', 'referred_by', ('referral_claim__link', admin.RelatedOnlyFieldListFilter), 'categories', 'created_at')
    filter_horizontal = ('categories',)
    readonly_fields = ('site', 'payment', 'extend_access', 'arrival_details',)

    def get_ordering(self, request):
        # (the "joined" filter: the list's own sort would undo the filter's)
        j = request.GET.get('joined')
        if j in ('latest', 'oldest') and not request.GET.get('o'):
            return ['-created_at' if j == 'latest' else 'created_at']
        return super().get_ordering(request)

    # What they paid: the amounts entered on their subscriptions (on creating the account, or added later)
    def get_fields(self, request, obj=None):
        fields = [f for f in super().get_fields(request, obj) if f != 'payment']
        at = fields.index('name') + 1 if 'name' in fields else 0
        return fields[:at] + ['payment'] + fields[at:]

    @staticmethod
    def _paid(obj):
        from .earnings import parse_amount
        subs = list(obj.subscriptions.order_by('starts_at'))
        total, cur = Decimal(0), ""
        for s in subs:
            got = parse_amount(s.amount) if s.amount else None
            if got:
                total += got[0]
                cur = cur or got[1]
        return subs, total, cur

    @admin.display(description='Payment')
    def payment(self, obj):
        if not obj or not obj.pk:
            return '—'
        subs, total, cur = self._paid(obj)
        rows = [(f"{s.starts_at:%d %b %Y}", s.amount or 'no amount entered', s.note or '') for s in subs]
        if not rows:
            return 'No payment recorded'
        amt = lambda v: f"{cur} {v:,.2f}".rstrip('0').rstrip('.').strip()
        # earned through them, all time: what they paid; less their reseller's commission when one brought them
        r = getattr(obj, 'referred_by', None)
        if r and total:
            fee = total * Decimal(r.commission_percent) / 100
            head = format_html('<div style="font-size:15px;margin-bottom:4px">Earned through them (all time): <b>{}</b> · {}% commission to {}: {} · <b>net {}</b></div>',
                               amt(total), r.commission_percent, r.name, amt(fee), amt(total - fee))
        else:
            head = format_html('<div style="font-size:15px;margin-bottom:4px">Earned through them (all time): <b>{}</b></div>', amt(total) if total else '0')
        return format_html('{}{}', head, format_html_join('', '<div>{} · <b>{}</b> <span style="opacity:.7">{}</span></div>', rows))

    @admin.display(description='Paid')
    def paid_col(self, obj):
        _subs, total, cur = self._paid(obj)
        return f"{cur} {total:,.0f}".strip() if total else '—'

    # On a trader's page: buttons that add time to their subscription (after what's left, or from today)
    EXTEND_CHOICES = (('7d', 7, 0, '+7 days'), ('1m', 0, 1, '+1 month'), ('3m', 0, 3, '+3 months'), ('6m', 0, 6, '+6 months'), ('12m', 0, 12, '+1 year'))

    @admin.display(description='Extend subscription')
    def extend_access(self, obj):
        if not obj or not obj.pk:
            return 'Save the trader first.'
        until = access.access_until(obj)
        left = f"Access until {until:%d %b %Y}" if until and until > timezone.now() else "No active subscription (extending starts today)"
        from django.urls import reverse
        buttons = format_html_join(' ', '<a class="button" style="margin:2px 4px 2px 0" href="{}">{}</a>',
            ((reverse('admin:core_traderprofile_extend', args=[obj.pk, key]), label) for key, _d, _m, label in self.EXTEND_CHOICES))
        return format_html('<div style="margin-bottom:6px">{}</div>{}', left, buttons)


    def extend_view(self, request, pk, key):
        from django.shortcuts import get_object_or_404, redirect
        if not self.has_change_permission(request):
            from django.core.exceptions import PermissionDenied
            raise PermissionDenied
        obj = get_object_or_404(TraderProfile, pk=pk)
        choice = next((c for c in self.EXTEND_CHOICES if c[0] == key), None)
        if choice:
            _k, days, months, label = choice
            sub = access.extend(obj, months=months, days=days, note=f"Extended {label.lstrip('+')} from admin")
            self.message_user(request, f"{obj.name}: extended {label.lstrip('+')}, access until {sub.ends_at:%d %b %Y}.", messages.SUCCESS)
        return redirect('admin:core_traderprofile_change', pk)

    @admin.display(description='Came from', ordering='source_kind')
    def came_from(self, obj):
        # where they came from, kept at sign-up (core/arrival.py)
        from .arrival import label
        return label(obj) or '—'

    @admin.display(description='Arrival details')
    def arrival_details(self, obj):
        # what their browser noted on the first visit (the link's utm_ fields, a referral code, the site before)
        names = {'utm_source': 'Source', 'utm_medium': 'Medium', 'utm_campaign': 'Campaign', 'utm_term': 'Term',
                 'utm_content': 'Content', 'ref': 'Referral code', 'gclid': 'Google ad click', 'fbclid': 'Facebook click',
                 'referrer': 'From the site', 'landing': 'Landed on', 'at': 'First visit'}
        a = obj.arrival or {}
        if not a:
            return 'Not recorded (signed up before this was kept)' if not obj.source_kind else '—'
        return format_html_join('', '<div><span class="tp-muted">{}:</span> {}</div>',
                                ((names.get(k, k), 'yes' if v is True else v) for k, v in a.items()))

    @admin.display(description='')
    def presence_dot(self, obj):
        # a glowing green dot while they're on the site (the last 2 minutes), red otherwise
        from .presence import ACTIVE_WINDOW
        on = bool(obj.last_seen and timezone.now() - obj.last_seen <= ACTIVE_WINDOW)
        return format_html('<span class="tp-dot {}" title="{}"></span>', 'on' if on else 'off', 'Active now' if on else 'Not on the site')

    @admin.display(description='Online', ordering='-last_seen')
    def online(self, obj):
        from .presence import ACTIVE_WINDOW
        if not obj.last_seen:
            return '—'
        ago = timezone.now() - obj.last_seen
        if ago <= ACTIVE_WINDOW:
            return format_html('<b style="color:#1a7f37">● Active now</b>{}', f' · {obj.last_where}' if obj.last_where else '')
        mins = int(ago.total_seconds() // 60)
        return f'{mins} min ago' if mins < 60 else f'{mins // 60} h ago' if mins < 1440 else f'{mins // 1440} d ago'

    @admin.action(description="Release the bound device (One device only: the next device that signs in takes its place)")
    def release_device(self, request, queryset):
        from .models import UserSession
        n = queryset.exclude(bound_device='').update(bound_device='')
        UserSession.objects.filter(user__in=queryset).delete()
        self.message_user(request, f"Released the bound device of {n} account(s) and signed them out.", messages.SUCCESS)

    @admin.action(description="Sign out all devices (they can then sign in on a new one)")
    def sign_out_devices(self, request, queryset):
        from .models import UserSession
        n, _ = UserSession.objects.filter(user__in=queryset).delete()
        self.message_user(request, f"Signed out {n} device(s) of {queryset.count()} account(s).", messages.SUCCESS)

    def changelist_view(self, request, extra_context=None):
        # VelorisCharts' admin address: its own accounts unless another site is picked
        from .sites import admin_site_of
        if admin_site_of(request) == 'veloris' and not any(k.startswith('site') for k in request.GET):
            from django.http import HttpResponseRedirect
            q = request.GET.copy(); q['site__exact'] = 'veloris'
            return HttpResponseRedirect(f"{request.path}?{q.urlencode()}")
        # how many are on the site right now, and who, above the list
        from .presence import active_now
        people = list(active_now().filter(site=admin_site_of(request))[:50])
        if people:
            names = ', '.join(f'{p.name} ({p.last_where or "site"})' for p in people)
            self.message_user(request, f'Active now: {len(people)} — {names}', messages.INFO)
        else:
            self.message_user(request, 'Active now: 0', messages.INFO)
        return super().changelist_view(request, extra_context)
    search_fields = ('name', 'email', 'phone', 'uid')
    ordering = ('-created_at',)
    inlines = [SubscriptionInline]
    actions = [_extend_days_action(7), _extend_action(1), _extend_action(3), _extend_action(6), _extend_action(12), 'end_access', 'send_reset', 'sign_out_devices', 'release_device', 'give_other_site']

    @admin.display(description='Subscription')
    def access_status(self, obj):
        a = access.access_of(obj)
        if a['unlimited']:
            return format_html('<b style="color:#1e8e3e">{}</b>', 'Active · unlimited')
        if a['active']:
            color = '#b26a00' if a['days_left'] <= 7 else '#1e8e3e'
            return format_html('<b style="color:{}">Active · {} day{} left</b>', color, a['days_left'], '' if a['days_left'] == 1 else 's')
        return format_html('<span style="color:#c5221f">{}</span>', 'Ended' if a['until'] else 'None')

    @admin.display(description='Email / user ID', ordering='email')
    def sign_in(self, obj):
        uid = access.user_id_of(obj.email)
        return format_html('<b>{}</b> <span style="color:#888">(user ID)</span>', uid) if uid else obj.email

    @admin.display(description='Until')
    def access_until_col(self, obj):
        u = access.access_until(obj)
        return u.strftime('%d %b %Y') if u else '—'

    @admin.action(description="End subscription now")
    def end_access(self, request, queryset):
        for p in queryset:
            access.end_now(p)
        self.message_user(request, f"Ended access for {queryset.count()} account(s)", messages.WARNING)

    @admin.action(description="Send a password reset email")
    @admin.action(description="Give them a sign-in on the other site too (TradePilot ⇄ VelorisCharts)")
    def give_other_site(self, request, queryset):
        """The same email / user ID on the other site, with a new password (theirs can't be read back) shown
        here to pass on, and the same access until the same date"""
        from django.utils import timezone
        for p in queryset:
            other = 'veloris' if p.site == 'tradepilot' else 'tradepilot'
            if TraderProfile.objects.filter(site=other, email__iexact=p.email).exists():
                self.message_user(request, f"{p.name}: already has a {other} account", messages.WARNING)
                continue
            password = access.new_password()
            try:
                uid = access.create_login(p.email, password, p.name, other)
            except Exception as e:  # noqa: BLE001
                self.message_user(request, f"{p.name}: couldn't create the sign-in: {e}", messages.ERROR)
                continue
            twin = TraderProfile.objects.create(uid=uid, site=other, name=p.name, email=p.email, phone=p.phone, tier=p.tier,
                                                device_policy=p.device_policy, max_devices=p.max_devices,
                                                disabled_features=list(p.disabled_features or []))
            until = access.access_until(p)
            if until and until > timezone.now():
                access.extend(twin, days=max(1, (until - timezone.now()).days + 1), note=f"Same access as their {p.site} account")
            login = access.user_id_of(p.email) or p.email
            self.message_user(request, f"{p.name} on {'VelorisCharts' if other == 'veloris' else 'TradePilot'}: sign in with {login} / password {password}", messages.SUCCESS)

    def send_reset(self, request, queryset):
        sent = 0
        for p in queryset:
            if access.user_id_of(p.email):
                self.message_user(request, f"{p.name}: signs in with a user ID, so there's no email to send to (create a new password for them in Firebase)", messages.WARNING)
                continue
            try:
                access.send_password_reset(p.email, p.site)
                sent += 1
            except access.FirebaseError as e:
                self.message_user(request, f"{p.email}: {e}", messages.ERROR)
        if sent:
            self.message_user(request, f"Sent {sent} password reset email(s)", messages.SUCCESS)

    def change_view(self, request, object_id, form_url='', extra_context=None):
        # under the form: their backtest sessions, saved replays, failed requests, and what they use
        # (pies), from core/feature_use.py (templates/admin/core/traderprofile/change_form.html)
        from .feature_use import trader_activity
        obj = self.get_object(request, object_id)
        if obj is not None:
            from .sitetime import parse_day
            extra_context = {**(extra_context or {}), "activity": trader_activity(obj, _india, _duration, parse_day(request.GET.get("day")))}
        return super().change_view(request, object_id, form_url, extra_context)

    # (one get_urls for both: a second definition replaced the first, and the account page broke on the
    # missing extend route)
    def get_urls(self):
        return [path('create-account/', self.admin_site.admin_view(self.create_account), name='core_traderprofile_create_account'),
                path('<int:pk>/extend/<str:key>/', self.admin_site.admin_view(self.extend_view), name='core_traderprofile_extend')] + super().get_urls()

    def create_account(self, request):
        """After a payment: the buyer's sign-in (email, generated password) and their subscription.
        Admins, and resellers (their login can do only this: each account they make is theirs, and
        the page lists the accounts they brought with their commission)"""
        reseller = reseller_of(request.user)
        if not request.user.is_superuser and not (reseller and reseller.active):
            from django.core.exceptions import PermissionDenied
            raise PermissionDenied
        ctx = {**self.admin_site.each_context(request), "title": "Create account", "opts": self.model._meta}
        from .sites import admin_site_of
        form = CreateAccountForm(request.POST or None, initial={'site': admin_site_of(request)})
        if reseller and not request.user.is_superuser:
            form.fields.pop('referred_by', None)
            ctx.update(reseller=reseller, **reseller_summary(reseller))
        if request.method == 'POST' and form.is_valid():
            d = form.cleaned_data
            email = d['login']
            user_id = access.user_id_of(email)
            site = d.get('site') or 'tradepilot'
            sites = ['tradepilot', 'veloris'] if site == 'both' else [site]
            site = sites[0]
            if any(TraderProfile.objects.filter(site=s_, email__iexact=email).exists() for s_ in sites):
                ctx.update(form=form, error=f"An account with this {'user ID' if user_id else 'email'} already exists here: open it and extend its subscription instead")
                return TemplateResponse(request, "admin/core/create_account.html", ctx)
            password = access.new_password()
            uids = {}
            for s_ in sites:
                try:
                    uids[s_] = access.create_login(email, password, d['name'], s_)
                except (access.FirebaseError, Exception) as e:
                    ctx.update(form=form, error=f"Couldn't create the sign-in{' on ' + s_ if len(sites) > 1 else ''}: {e}"
                               + (" (the other site's sign-in was made: open it there)" if uids else ""))
                    return TemplateResponse(request, "admin/core/create_account.html", ctx)
            uid = uids[site]
            for s_ in sites[1:]:
                twin = TraderProfile.objects.create(uid=uids[s_], site=s_, name=d['name'], email=email, phone=d.get('phone') or '', tier=d.get('plan') or 'pro',
                                                    device_policy=d.get('device_policy') or '', max_devices=d.get('max_devices') or 0,
                                                    disabled_features=[k for k in FEATURE_KEYS if k not in (d.get('features') or [])])
                if d['months'] == -1:
                    access.extend(twin, days=access.UNLIMITED_DAYS, amount='', note='Unlimited, created from admin (both sites)')
                else:
                    access.extend(twin, months=d['months'], days=d.get('days') or 0, amount='', note='Created from admin (both sites)')
            with transaction.atomic():
                p = TraderProfile.objects.create(uid=uid, site=site, name=d['name'], email=email, phone=d.get('phone') or '', tier=d.get('plan') or 'pro',
                                               referred_by=(reseller if reseller and not request.user.is_superuser else d.get('referred_by')),
                                               device_policy=d.get('device_policy') or '', max_devices=d.get('max_devices') or 0,
                                               disabled_features=[k for k in FEATURE_KEYS if k not in (d.get('features') or [])])
                if d['months'] == -1:
                    sub = access.extend(p, days=access.UNLIMITED_DAYS, amount=d.get('amount') or '', note=d.get('note') or 'Unlimited, created from admin')
                else:
                    sub = access.extend(p, months=d['months'], days=d.get('days') or 0, amount=d.get('amount') or '', note=d.get('note') or 'Created from admin')
            if reseller and not request.user.is_superuser:
                ctx.update(reseller_summary(reseller))
            ctx["created"] = {"name": p.name, "email": email, "user_id": user_id, "unlimited": d['months'] == -1, "password": password, "until": sub.ends_at, "profile_id": p.id}
            return TemplateResponse(request, "admin/core/create_account.html", ctx)
        ctx["form"] = form
        return TemplateResponse(request, "admin/core/create_account.html", ctx)


@admin.register(LockedFeature)
class LockedFeatureAdmin(admin.ModelAdmin):
    """What needs an active subscription (switch `locked` off to open a feature to everyone)"""
    list_display = ('label', 'key', 'locked', 'free_limit', 'description')
    list_editable = ('locked', 'free_limit')


@admin.register(PlanSettings)
class PlanSettingsAdmin(admin.ModelAdmin):
    list_display = ('__str__', 'renew_message')

    def has_add_permission(self, request):
        return not PlanSettings.objects.exists()

    def has_delete_permission(self, request, obj=None):
        return False

@admin.register(BacktestSession)
class BacktestSessionAdmin(admin.ModelAdmin):
    list_display = ('user', 'symbol', 'start_time', 'end_time', 'is_active')
    list_filter = ('is_active', 'start_time')
    search_fields = ('user__name', 'symbol')

@admin.register(UserActionLog)
class UserActionLogAdmin(admin.ModelAdmin):
    list_display = ('session', 'action_type', 'timestamp')
    list_filter = ('action_type', 'timestamp')
    search_fields = ('session__user__name', 'action_type')


class CollabMemberInline(admin.TabularInline):
    model = CollabMember
    fk_name = "room"
    extra = 0
    fields = ("profile", "role", "can_replay", "can_invite", "can_voice", "can_alert", "can_pine", "invited_by", "invited_at", "last_seen")
    readonly_fields = ("invited_at", "last_seen")
    raw_id_fields = ("profile", "invited_by")


@admin.register(CollabRoom)
class CollabRoomAdmin(admin.ModelAdmin):
    """Collab charts: who owns them, who's in them, and their link access."""
    list_display = ("name", "owner", "symbol", "interval", "link_access", "allow_requests", "allow_voice", "active", "updated_at")
    list_filter = ("active", "link_access", "allow_requests", "allow_voice")
    raw_id_fields = ("owner", "kicked")
    search_fields = ("name", "token", "owner__name", "owner__email")
    readonly_fields = ("token", "created_at", "updated_at")
    exclude = ("pine_doc",)
    inlines = [CollabMemberInline]


@admin.register(CollabMember)
class CollabMemberAdmin(admin.ModelAdmin):
    """Who is in which collab chart and what each may do; changes reach people who are online
    right away."""
    list_display = ("profile", "room", "role", "can_replay", "can_invite", "can_voice", "can_alert", "can_pine", "last_seen")
    list_editable = ("role", "can_replay", "can_invite", "can_voice", "can_alert", "can_pine")
    list_filter = ("role", "room")
    search_fields = ("profile__name", "profile__email", "room__name")
    raw_id_fields = ("profile", "invited_by", "room")


@admin.register(CollabJoinRequest)
class CollabJoinRequestAdmin(admin.ModelAdmin):
    """People who opened a collab's link without access and asked to be let in"""
    list_display = ("profile", "room", "status", "created_at")
    list_filter = ("status",)
    search_fields = ("profile__name", "profile__email", "room__name")
    raw_id_fields = ("profile", "room")


@admin.register(CollabMessage)
class CollabMessageAdmin(admin.ModelAdmin):
    list_display = ("created_at", "room", "author", "kind", "text")
    list_filter = ("kind",)
    search_fields = ("text", "room__name", "author__name")


@admin.register(BacktestRun)
class BacktestRunAdmin(admin.ModelAdmin):
    list_display = ("owner", "name", "symbol", "timeframe", "trade_count", "net_profit", "created_at")
    search_fields = ("owner__name", "name", "symbol")
    exclude = ("trades",)


@admin.register(TradeJournal)
class TradeJournalAdmin(admin.ModelAdmin):
    list_display = ("owner", "source", "trade_key", "symbol", "rating", "updated_at")
    list_filter = ("source",)


class _UnixTimesForm(forms.ModelForm):
    """Unix-time number fields edited as dates and times in India (the admin's time zone), and
    second counts as h:mm:ss; saved back as the same numbers. UNIX: {field: 1 (seconds) or 1000
    (milliseconds)}; SECONDS: duration fields"""
    UNIX: dict = {}
    SECONDS: tuple = ()

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        from datetime import datetime, timedelta, timezone as dt_timezone
        from django.contrib.admin.widgets import AdminSplitDateTime
        for name, scale in self.UNIX.items():
            if name not in self.fields:
                continue
            old = self.fields[name]
            self.fields[name] = forms.SplitDateTimeField(label=old.label, required=old.required, widget=AdminSplitDateTime,
                                                         help_text="India time")
            v = self.initial.get(name)
            if isinstance(v, (int, float)) and v:
                self.initial[name] = timezone.localtime(datetime.fromtimestamp(v / scale, tz=dt_timezone.utc))
        for name in self.SECONDS:
            if name not in self.fields:
                continue
            old = self.fields[name]
            self.fields[name] = forms.DurationField(label=old.label, required=old.required, help_text="hours:minutes:seconds")
            v = self.initial.get(name)
            if isinstance(v, (int, float)):
                self.initial[name] = timedelta(seconds=int(v))

    def clean(self):
        data = super().clean()
        for name, scale in self.UNIX.items():
            v = data.get(name)
            if v is not None and hasattr(v, "timestamp"):
                data[name] = int(round(v.timestamp() * scale))
        for name in self.SECONDS:
            v = data.get(name)
            if v is not None and hasattr(v, "total_seconds"):
                data[name] = int(v.total_seconds())
        return data


class ReplaySessionForm(_UnixTimesForm):
    UNIX = {"start_time": 1, "current_time": 1, "end_time": 1}
    SECONDS = ("time_spent",)
    LISTS = ("rules", "tags")   # (empty is fine: saved as [])

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        for name in self.LISTS:
            if name in self.fields:
                self.fields[name].required = False

    def clean(self):
        data = super().clean()
        for name in self.LISTS:
            if name in self.fields and not data.get(name):
                data[name] = []
        return data

    class Meta:
        model = ReplaySession
        exclude = ("account", "book")


class SavedReplayForm(_UnixTimesForm):
    UNIX = {"time": 1, "saved_at": 1000}

    class Meta:
        model = SavedReplay
        fields = "__all__"


def _india(unix_s):
    """A unix time (seconds) as a date and time in India (the admin's time zone)"""
    if not unix_s:
        return "—"
    from datetime import datetime, timezone as dt_timezone
    return timezone.localtime(datetime.fromtimestamp(unix_s, tz=dt_timezone.utc)).strftime("%d %b %Y, %H:%M")


def _duration(seconds):
    """Seconds as 3 h 50 min, 6 min or 40 s"""
    seconds = int(seconds or 0)
    h, m = seconds // 3600, (seconds % 3600) // 60
    if h:
        return f"{h} h {m} min"
    return f"{m} min" if m else f"{seconds} s"


def _session_stats(obj):
    """A backtest session's results from its account's trades (closed ones)"""
    book = obj.book if isinstance(obj.book, dict) else {}
    trades = [t for t in (book.get("trades") or []) if isinstance(t, dict) and t.get("exitTime") is not None]
    pnls = [float(t.get("pnl") or 0) for t in trades]
    wins = [p for p in pnls if p > 0]
    losses = [p for p in pnls if p < 0]
    eq = peak = float(obj.initial_balance or 0)
    max_dd = 0.0
    for p in pnls:
        eq += p
        peak = max(peak, eq)
        max_dd = max(max_dd, peak - eq)
    acc = obj.account if isinstance(obj.account, dict) else {}
    return {
        "trades": len(trades), "wins": len(wins), "losses": len(losses),
        "win_rate": (100.0 * len(wins) / len(trades)) if trades else 0.0,
        "net": sum(pnls), "gross_profit": sum(wins), "gross_loss": -sum(losses),
        "profit_factor": (sum(wins) / -sum(losses)) if losses else None,
        "avg_win": (sum(wins) / len(wins)) if wins else 0.0, "avg_loss": (sum(losses) / len(losses)) if losses else 0.0,
        "max_dd": max_dd, "balance": acc.get("balance"), "risk_pct": acc.get("riskPct"),
        "open_positions": len(book.get("positions") or []), "working_orders": len([o for o in (book.get("orders") or []) if isinstance(o, dict) and o.get("status") == "working"]),
    }


class SessionRecordingInline(admin.TabularInline):
    """The session's videos: watch in place, or download"""
    model = SessionRecording
    extra = 0
    can_delete = True
    fields = ("created_at", "length", "megabytes", "player")
    readonly_fields = ("created_at", "length", "megabytes", "player")

    def has_add_permission(self, request, obj=None):
        return False

    @admin.display(description="Length")
    def length(self, v):
        return _duration(v.seconds)

    @admin.display(description="Size")
    def megabytes(self, v):
        return f"{v.size / 1048576:.1f} MB"

    @admin.display(description="Video")
    def player(self, v):
        if not v.size:
            return "—"
        url = f"/api/users/staff/recordings/{v.id}/"
        return format_html('<video src="{}?inline=1" controls preload="none" style="max-width:420px;max-height:240px"></video><br><a href="{}">Download</a>', url, url)


@admin.register(ReplaySession)
class ReplaySessionAdmin(admin.ModelAdmin):
    form = ReplaySessionForm
    list_display = ("owner", "name", "symbol", "interval", "status", "spent", "at_bar", "trades_n", "net_pnl", "win_rate", "videos", "updated_at")
    list_filter = ("status",)
    search_fields = ("owner__name", "name", "symbol")
    exclude = ("account", "book")
    readonly_fields = ("analytics", "trades_table", "account_data", "book_data")
    inlines = [SessionRecordingInline]

    @admin.display(description="Trades")
    def trades_n(self, obj):
        return _session_stats(obj)["trades"]

    @admin.display(description="Net P&L")
    def net_pnl(self, obj):
        return f"{_session_stats(obj)['net']:,.2f}"

    @admin.display(description="Win rate")
    def win_rate(self, obj):
        st = _session_stats(obj)
        return f"{st['win_rate']:.0f}%" if st["trades"] else "—"

    @admin.display(description="Videos")
    def videos(self, obj):
        return obj.recordings.count()

    @admin.display(description="Analytics")
    def analytics(self, obj):
        st = _session_stats(obj)
        pf = "—" if st["profit_factor"] is None else f"{st['profit_factor']:.2f}"
        rows = [("Closed trades", st["trades"]), ("Wins / losses", f"{st['wins']} / {st['losses']}"), ("Win rate", f"{st['win_rate']:.1f}%"),
                ("Net P&L", f"{st['net']:,.2f}"), ("Gross profit / loss", f"{st['gross_profit']:,.2f} / {st['gross_loss']:,.2f}"), ("Profit factor", pf),
                ("Average win / loss", f"{st['avg_win']:,.2f} / {st['avg_loss']:,.2f}"), ("Max drawdown (closed trades)", f"{st['max_dd']:,.2f}"),
                ("Starting balance", f"{obj.initial_balance:,.2f}"), ("Balance now", st["balance"] if st["balance"] is not None else "—"),
                ("Risk per trade", f"{st['risk_pct']}%" if st["risk_pct"] else "—"), ("Open positions / working orders", f"{st['open_positions']} / {st['working_orders']}"),
                ("Time spent", _duration(obj.time_spent))]
        return format_html_join("", "<div><b>{}</b>: {}</div>", rows)

    @admin.display(description="Trades")
    def trades_table(self, obj):
        book = obj.book if isinstance(obj.book, dict) else {}
        trades = [t for t in (book.get("trades") or []) if isinstance(t, dict)]
        if not trades:
            return "—"
        rows = [(t.get("symbol", ""), t.get("side", ""), t.get("qty", ""), _india(int((t.get("entryTime") or 0) / (1000 if (t.get("entryTime") or 0) > 1e11 else 1))), t.get("entryPrice", ""),
                 _india(int((t.get("exitTime") or 0) / (1000 if (t.get("exitTime") or 0) > 1e11 else 1))) if t.get("exitTime") else "open", t.get("exitPrice", "—"),
                 f"{float(t.get('pnl') or 0):,.2f}") for t in trades[-500:]]
        head = "<table><tr><th>Symbol</th><th>Side</th><th>Qty</th><th>Entry</th><th>Entry price</th><th>Exit</th><th>Exit price</th><th>P&amp;L</th></tr>"
        return format_html(head + "{}</table>", format_html_join("", "<tr><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td></tr>", rows))

    @admin.display(description="Account (all its data)")
    def account_data(self, obj):
        return format_html("<pre style='max-height:300px;overflow:auto'>{}</pre>", json.dumps(obj.account, indent=1, default=str)[:200000])

    @admin.display(description="Positions, orders, trades, activity (all its data)")
    def book_data(self, obj):
        return format_html("<pre style='max-height:400px;overflow:auto'>{}</pre>", json.dumps(obj.book, indent=1, default=str)[:500000])

    @admin.display(description="Time spent", ordering="time_spent")
    def spent(self, obj):
        return _duration(obj.time_spent)

    @admin.display(description="Started at (bar)", ordering="start_time")
    def started_at_bar(self, obj):
        return _india(obj.start_time)

    @admin.display(description="Now at (bar)", ordering="current_time")
    def at_bar(self, obj):
        return _india(obj.current_time)


@admin.register(SavedReplay)
class SavedReplayAdmin(admin.ModelAdmin):
    form = SavedReplayForm
    list_display = ("owner", "symbol", "interval", "bar_time", "saved")
    search_fields = ("owner__name", "symbol")

    @admin.display(description="Replay at (bar)", ordering="time")
    def bar_time(self, obj):
        return _india(obj.time)

    @admin.display(description="Saved at", ordering="saved_at")
    def saved(self, obj):
        return _india((obj.saved_at or 0) / 1000)


@admin.register(Earning)
class EarningAdmin(admin.ModelAdmin):
    """What we've earned: today, this month, last month, this year, all time, and a year month by
    month (core/earnings.py), from the subscriptions' amounts. Read only: payments are entered on
    the trader's profile (Subscriptions) or with Create account."""

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def changelist_view(self, request, extra_context=None):
        from . import earnings
        try:
            year = int(request.GET.get("year") or 0) or None
        except ValueError:
            year = None
        ctx = {**self.admin_site.each_context(request), "title": "Earnings", "opts": self.model._meta, **earnings.report(year)}
        return TemplateResponse(request, "admin/core/earnings.html", ctx)



from .models import VoiceRequest


@admin.register(VoiceRequest)
class VoiceRequestAdmin(admin.ModelAdmin):
    """What traders asked the voice assistant that it can't do yet: teach it, then mark it Trained"""
    list_display = ('created_at', 'task', 'said', 'profile', 'status')
    list_filter = ('status', 'created_at')
    list_editable = ('status',)
    search_fields = ('task', 'said', 'profile__name', 'profile__email')
    readonly_fields = ('profile', 'said', 'task', 'reply', 'created_at')
    fields = ('task', 'said', 'reply', 'profile', 'created_at', 'status', 'note')
    actions = ('mark_trained', 'mark_ignored')

    def has_add_permission(self, request):
        return False

    @admin.action(description="Mark as trained")
    def mark_trained(self, request, queryset):
        queryset.update(status='trained')

    @admin.action(description="Mark as ignored")
    def mark_ignored(self, request, queryset):
        queryset.update(status='ignored')



from .models import TimeOnSite


@admin.register(TimeOnSite)
class TimeOnSiteAdmin(admin.ModelAdmin):
    """How long traders had the site open: today, this week, month, year, all time; per trader and the
    last 30 days (core/sitetime.py). Read only."""

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def changelist_view(self, request, extra_context=None):
        from django.template.response import TemplateResponse
        from . import sitetime
        ctx = {**self.admin_site.each_context(request), "title": "Time on site", "opts": self.model._meta,
               **sitetime.report(request.GET.get("sort") or ("picked" if request.GET.get("day") else "today"), picked=sitetime.parse_day(request.GET.get("day")))}
        return TemplateResponse(request, "admin/core/time_on_site.html", ctx)


@admin.register(TraderSource)
class TraderSourceAdmin(admin.ModelAdmin):
    """Where traders came from: sign-ups by kind (ad, referral, social…) and by source and campaign,
    the last 30 days / this month / this year / all time, and the latest sign-ups (core/arrival.py). Read only."""

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def changelist_view(self, request, extra_context=None):
        from django.template.response import TemplateResponse
        from . import arrival
        ctx = {**self.admin_site.each_context(request), "title": "Where traders came from", "opts": self.model._meta, **arrival.report()}
        return TemplateResponse(request, "admin/core/trader_source.html", ctx)


# The admin is TradePilot's (its look: core/admin_theme)
admin.site.site_title = "Admin"
admin.site.site_header = "Admin"


# On VelorisCharts' admin address the same admin is called VelorisCharts admin
def _each_context(request, _orig=admin.site.each_context):
    from .sites import admin_site_of
    ctx = _orig(request)
    if admin_site_of(request) == 'veloris':
        ctx.update(site_title="VelorisCharts admin", site_header="VelorisCharts admin")
    return ctx


admin.site.each_context = _each_context


from .models import SiteAnalytics


@admin.register(SiteAnalytics)
class SiteAnalyticsAdmin(admin.ModelAdmin):
    """Site analytics: traffic (when people are on the site, how many at once), the server (requests,
    response times, load, memory, live connections), people (active, new, returning, retention, time
    on site), what they use, their devices, and insights drawn from it; live, the page refreshing
    itself (core/site_analytics.py)"""

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def has_view_permission(self, request, obj=None):
        return request.user.is_active and request.user.is_staff

    def get_urls(self):
        return [
            path("live/", self.admin_site.admin_view(self.live_json), name="core_siteanalytics_live"),
            path("report/", self.admin_site.admin_view(self.report_json), name="core_siteanalytics_report"),
            path("store/", self.admin_site.admin_view(self.store_json), name="core_siteanalytics_store"),
        ] + super().get_urls()

    def live_json(self, request):
        from django.http import JsonResponse
        from . import site_analytics
        return JsonResponse(site_analytics.live())

    def report_json(self, request):
        from django.http import JsonResponse
        from . import site_analytics
        try:
            days = int(request.GET.get("days") or 30)
        except ValueError:
            days = 30
        return JsonResponse(site_analytics.report(days))

    def store_json(self, request):
        from django.http import JsonResponse
        from . import store_health
        return JsonResponse(store_health.report())

    def changelist_view(self, request, extra_context=None):
        ctx = {**self.admin_site.each_context(request), "title": "Site analytics", "opts": self.model._meta}
        return TemplateResponse(request, "admin/core/site_analytics.html", ctx)


# ---- No raw unix times anywhere: machine-written JSON shown readable ------------------------------
# These fields are written by the site (a chart's drawings, a collab's alerts, logs, snapshots…);
# here they're shown read-only, laid out, with every time in them (a key like time / at / ts /
# created_at… holding unix seconds or milliseconds) as a date and time in India
import json as _json
import re as _re

_TIME_KEY = _re.compile(r"(^|_)(time|t|at|ts|stamp|until|since|seen|expires?|date|updated|created|opened|closed|start|end)$", _re.I)
READABLE_JSON = {"drawings", "alerts", "action_data", "market_state", "stats_snapshot", "data", "arrival", "attachment"}


def _readable_value(v, key=""):
    if isinstance(v, dict):
        return {k: _readable_value(x, str(k)) for k, x in v.items()}
    if isinstance(v, list):
        return [_readable_value(x, key) for x in v]
    if isinstance(v, (int, float)) and not isinstance(v, bool) and key and _TIME_KEY.search(key):
        if 1e9 <= v < 1e10:
            return _india(v) + " IST"
        if 1e12 <= v < 1e13:
            return _india(v / 1000) + " IST"
    return v


def _json_block(value):
    if value in (None, "", [], {}):
        return "—"
    text = _json.dumps(_readable_value(value), indent=2, ensure_ascii=False, default=str)
    return format_html('<pre style="white-space:pre-wrap;max-height:420px;overflow:auto;margin:0;font-size:12px">{}</pre>', text)


def _readable_json_fields(site):
    for model, model_admin in list(site._registry.items()):
        if model._meta.app_label != "core":
            continue
        excluded = set(model_admin.exclude or ())
        names = [f.name for f in model._meta.fields
                 if f.get_internal_type() == "JSONField" and f.name in READABLE_JSON and f.name not in excluded]
        if not names:
            continue
        shown = []
        for name in names:
            def show(obj, _name=name):
                return _json_block(getattr(obj, _name, None))
            show.short_description = model._meta.get_field(name).verbose_name
            shown.append(show)
        model_admin.exclude = tuple(excluded) + tuple(names)
        model_admin.readonly_fields = tuple(model_admin.readonly_fields or ()) + tuple(shown)


_readable_json_fields(admin.site)


# ---- the Contact page's messages (core/contact.py)
from .models import ContactMessage  # noqa: E402


@admin.register(ContactMessage)
class ContactMessageAdmin(admin.ModelAdmin):
    """Messages sent from the site's Contact page; tick is_read once handled"""
    list_display = ("created_at", "name", "email", "message_snippet", "profile", "is_read")
    list_filter = ("is_read", "created_at")
    search_fields = ("name", "email", "message", "profile__name")
    date_hierarchy = "created_at"
    ordering = ("-created_at",)
    actions = ["mark_read", "mark_unread"]
    readonly_fields = ("created_at", "name", "email", "message", "profile", "ip", "user_agent")

    @admin.display(description="Message")
    def message_snippet(self, obj):
        return (obj.message or "")[:80]

    @admin.action(description="Mark selected as read")
    def mark_read(self, request, queryset):
        queryset.update(is_read=True)

    @admin.action(description="Mark selected as unread")
    def mark_unread(self, request, queryset):
        queryset.update(is_read=False)

    def has_add_permission(self, request):
        return False

    # Reply: the answer goes to their Chats (a chat with the site's Support account) with a
    # notification (core/support_reply.py); the conversation shows on the message's page
    change_form_template = "admin/core/contactmessage/change_form.html"

    def get_urls(self):
        from django.urls import path
        return [path("<int:pk>/reply/", self.admin_site.admin_view(self.reply_view), name="core_contactmessage_reply")] + super().get_urls()

    def reply_view(self, request, pk):
        from django.contrib import messages as dj_messages
        from django.shortcuts import get_object_or_404, redirect
        from .support_reply import reply
        if request.method != "POST" or not self.has_change_permission(request):
            return redirect("admin:core_contactmessage_change", pk)
        msg = get_object_or_404(ContactMessage, pk=pk)
        ok, note = reply(msg, request.POST.get("reply", ""))
        (dj_messages.success if ok else dj_messages.error)(request, note)
        return redirect("admin:core_contactmessage_change", pk)

    def change_view(self, request, object_id, form_url="", extra_context=None):
        from .support_reply import recipient_of, thread
        msg = ContactMessage.objects.filter(pk=object_id).first()
        extra = dict(extra_context or {})
        if msg:
            person = recipient_of(msg)
            extra.update(support_thread=thread(msg), support_person=person)
        return super().change_view(request, object_id, form_url, extra_context=extra)


# ---- the Q&A page's "Was this helpful?" (core/faq.py)
from .models import FaqVote  # noqa: E402


@admin.register(FaqVote)
class FaqVoteAdmin(admin.ModelAdmin):
    """Each vote; above the list, each question's helpful / not helpful, the least helpful first"""
    list_display = ("created_at", "question", "helpful", "profile")
    list_filter = ("helpful", "question", "created_at")
    date_hierarchy = "created_at"

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def changelist_view(self, request, extra_context=None):
        from .faq import summary
        rows = summary(10)
        if rows:
            text = "; ".join(f"{q}: {yes} helpful, {no} not" for q, yes, no in rows)
            self.message_user(request, f"Least helpful first — {text}", messages.INFO)
        return super().changelist_view(request, extra_context)


# ---------------------------------------------------------------- the merge branch's (premium) parts
@admin.register(GitHubLink)
class GitHubLinkAdmin(admin.ModelAdmin):
    """Connected GitHub accounts (the token is encrypted and not shown)"""
    list_display = ("owner", "login", "created_at")
    search_fields = ("owner__name", "owner__email", "login")
    exclude = ("token",)
    readonly_fields = ("owner", "login", "avatar_url", "created_at")


@admin.register(Follow)
class FollowAdmin(admin.ModelAdmin):
    list_display = ("follower", "following", "created_at")


@admin.register(PublishedScript)
class PublishedScriptAdmin(admin.ModelAdmin):
    list_display = ("name", "owner", "kind", "language", "visibility", "version", "uses", "updated_at")
    list_filter = ("kind", "visibility", "language")
    search_fields = ("name", "owner__name", "owner__username")


@admin.register(Notification)
class NotificationAdmin(admin.ModelAdmin):
    list_display = ("recipient", "kind", "text", "read_at", "created_at")
    list_filter = ("kind",)


from .models import FeedOutage  # noqa: E402


@admin.register(FeedOutage)
class FeedOutageAdmin(admin.ModelAdmin):
    """Live feeds that stopped in their market hours (core/feed_watch.py)"""
    list_display = ("symbol", "last_bar_at", "created_at", "resumed_at")
    list_filter = ("symbol", ("resumed_at", admin.EmptyFieldListFilter))
    date_hierarchy = "created_at"
    readonly_fields = ("symbol", "last_bar_at", "created_at", "resumed_at")


from .models import GameMember, TradingGame


class GameMemberInline(admin.TabularInline):
    model = GameMember
    extra = 0
    fields = ("profile", "role", "plays", "team", "can_start", "can_invite", "can_remove", "can_settings", "can_teams", "done", "disqualified", "stats")
    raw_id_fields = ("profile",)


@admin.register(TradingGame)
class TradingGameAdmin(admin.ModelAdmin):
    """Trading games (core/games.py)"""
    list_display = ("name", "owner", "symbol", "interval", "mode", "scoring", "status", "created_at")
    list_filter = ("status", "mode", "scoring")
    search_fields = ("name", "token", "owner__email", "owner__name")
    raw_id_fields = ("owner",)
    inlines = [GameMemberInline]


# ---------------------------------------------------------------- referral free trials (core/referrals.py)
from .models import ReferralLink, ReferralClaim

SITE_URLS = {'veloris': 'https://velorischart.com', 'tradepilot': 'https://34-93-138-162.sslip.io'}


def _future_expiry(form):
    """An expiry set (or changed) to a time already past is refused: the link would be dead from the
    start (harsh-free was saved with 2026 for 2027). An old one left as it was is fine."""
    v = form.cleaned_data.get('expires_at')
    if v is not None and ('expires_at' in form.changed_data or not form.instance.pk):
        from django.utils import timezone
        if v <= timezone.now():
            raise forms.ValidationError(f"This date has already passed ({timezone.localtime(v):%d %b %Y}): the link would be expired from the start. Check the year.")
    return v


class ReferralLinkExpiryForm(forms.ModelForm):
    """The list's editable expiry, with the same check"""
    def clean_expires_at(self):
        return _future_expiry(self)


class ReferralLinkForm(forms.ModelForm):
    def clean_expires_at(self):
        return _future_expiry(self)

    class Meta:
        model = ReferralLink
        fields = ['name', 'code', 'trial_days', 'active', 'expires_at', 'site', 'note']
        widgets = {'site': forms.Select(choices=[('veloris', 'VelorisCharts'), ('tradepilot', 'TradePilot')])}

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields['code'].required = False
        self.fields['code'].help_text = "The end of the link (letters, digits, dashes). Left empty: made from the name"

    def clean(self):
        data = super().clean()
        if not data.get('code') and data.get('name'):
            import secrets
            from django.utils.text import slugify
            data['code'] = f"{slugify(data['name'])[:28] or 'trial'}-{secrets.token_hex(3)}"
        if data.get('code'):
            data['code'] = data['code'].lower()
        return data


class ReferralClaimInline(admin.TabularInline):
    model = ReferralClaim
    extra = 0
    can_delete = False
    fields = ['profile', 'claimed_at', 'subscription']
    readonly_fields = fields

    def has_add_permission(self, request, obj=None):
        return False


@admin.register(ReferralLink)
class ReferralLinkAdmin(admin.ModelAdmin):
    form = ReferralLinkForm
    list_display = ['name', 'link', 'trial_days', 'claims_count', 'active', 'expires_at', 'site', 'created_at']
    list_editable = ['expires_at']
    list_filter = ['active', 'site']
    search_fields = ['name', 'code', 'note']
    readonly_fields = ['link', 'claims_count', 'created_at']
    inlines = [ReferralClaimInline]

    def get_changeform_initial_data(self, request):
        from .sites import admin_site_of
        return {'site': admin_site_of(request), 'trial_days': 60}

    def get_changelist_form(self, request, **kwargs):
        kwargs.setdefault('form', ReferralLinkExpiryForm)
        return super().get_changelist_form(request, **kwargs)

    def get_queryset(self, request):
        from django.db.models import Count
        return super().get_queryset(request).annotate(n_claims=Count('claims'))

    @admin.display(description='Claims', ordering='n_claims')
    def claims_count(self, obj):
        return getattr(obj, 'n_claims', None) if hasattr(obj, 'n_claims') else obj.claims.count()

    @admin.display(description='Link')
    def link(self, obj):
        if not obj.code:
            return '-'
        url = f"{SITE_URLS.get(obj.site, SITE_URLS['veloris'])}/claim/{obj.code}"
        return format_html('<a href="{}" target="_blank">{}</a>', url, url)


@admin.register(ReferralClaim)
class ReferralClaimAdmin(admin.ModelAdmin):
    list_display = ['profile', 'link', 'claimed_at', 'subscription']
    list_filter = ['link']
    search_fields = ['profile__name', 'profile__email', 'link__name', 'link__code']
    readonly_fields = ['link', 'profile', 'subscription', 'claimed_at']


from .models import BrokerAlert, Maintenance  # noqa: E402


@admin.register(BrokerAlert)
class BrokerAlertAdmin(admin.ModelAdmin):
    """The MT5 collector's account refused (demo expired): renew it at Vantage, sign in on the MT5
    server (VNC), and the reminder closes itself when the collector signs in again"""
    list_display = ("login", "message", "created_at", "resolved_at")
    list_filter = (("resolved_at", admin.EmptyFieldListFilter),)
    readonly_fields = ("login", "message", "created_at", "resolved_at")


@admin.register(Maintenance)
class MaintenanceAdmin(admin.ModelAdmin):
    """The notice users see while the main price feed is fixed: automatic (while the MT5 account is
    refused), on or off"""
    list_display = ("__str__", "mode", "updated_at")

    def has_add_permission(self, request):
        return not Maintenance.objects.exists()


# VelorisCharts' admin lists VelorisCharts' records only (core/sites.py scope); the Traders list keeps
# its own site filter (all sites can still be picked there)
def _scope_lists():
    from .sites import scope
    for model, ma in admin.site._registry.items():
        if model is TraderProfile:
            continue
        def get_queryset(request, _orig=ma.get_queryset):
            return scope(_orig(request))
        ma.get_queryset = get_queryset


_scope_lists()
