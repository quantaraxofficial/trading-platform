from django.conf import settings as dj_settings
from django.db import models
from django.utils import timezone

class TraderProfile(models.Model):
    uid = models.CharField(max_length=128, unique=True)
    # Which site the account belongs to (the Firebase project it signs in with): accounts are separate
    # per site, the same email can have one on each
    site = models.CharField(max_length=12, default='tradepilot', db_index=True,
                            choices=[('tradepilot', 'TradePilot'), ('veloris', 'VelorisCharts')])
    name = models.CharField(max_length=255)
    email = models.EmailField()
    phone = models.CharField(max_length=20, blank=True, null=True)
    # (with a subscription, every tier has premium; 'basic' has it without the voice assistant and the
    # replay like the live market: core/access.py's extras)
    tier = models.CharField(max_length=20, default='free', choices=[('free', 'Free'), ('pro', 'Pro'), ('basic', 'Premium without voice & live replay')])
    # How many devices may be signed in (views.sync_user): '' the site's default (one device, refused
    # while it's in use; any number for the lifetime accounts); 'multiple' up to max_devices (0: no
    # limit); 'single' one at a time (signing in elsewhere signs the other device out); 'strict' one
    # device only (another is refused until it signs out)
    # Emails from us (sponsors, promotions, help and updates): only when they ticked it at sign-up
    # (or later), with when they agreed
    email_updates = models.BooleanField(default=False, verbose_name='Emails from us')
    email_updates_at = models.DateTimeField(null=True, blank=True, verbose_name='Agreed to emails at')
    # Features switched off for this account in admin (core/features.py keys): hidden / refused on the site
    disabled_features = models.JSONField(default=list, blank=True, verbose_name='Features switched off')
    device_policy = models.CharField(max_length=10, blank=True, default='', verbose_name='Device login', choices=[
        ('', "Site default"), ('multiple', "Multiple devices (up to the number below)"),
        ('single', "One at a time (a new sign-in signs the other device out)"), ('strict', "One device only (tied to the first device it signs in on)")])
    max_devices = models.PositiveSmallIntegerField(default=0, verbose_name='Up to how many devices',
        help_text="With 'Multiple devices': how many may be signed in at once (0: no limit)")
    # 'strict': the browser the account is tied to (its visitor id, lib/visitor tp_vid), set at its first
    # sign-in; any other device is refused, even after signing out there. Cleared in admin to move it.
    bound_device = models.CharField(max_length=64, blank=True, default='', verbose_name='Bound device',
        help_text="With 'One device only': the device it's tied to. Clear it to let the next device that signs in take its place.")
    # Who brought this account (a reseller, see Reseller): set when a reseller creates it in admin
    referred_by = models.ForeignKey('Reseller', null=True, blank=True, on_delete=models.SET_NULL, related_name='accounts',
                                    verbose_name='Brought by')
    created_at = models.DateTimeField(auto_now_add=True)
    last_login = models.DateTimeField(auto_now=True)
    # The site open in a visible tab: pinged every minute (core/presence.py); active now = the last 2 minutes
    last_seen = models.DateTimeField(null=True, blank=True, db_index=True)
    last_where = models.CharField(max_length=40, blank=True, default='')
    # Student categories they're in ("Batch A"…), set in Django admin (core/categories_admin.py)
    categories = models.ManyToManyField('TraderCategory', blank=True, related_name='traders')
    # The public profile (core/social.py): how people find you (@username), a bio, what it shows
    # (each off until you turn it on) and who may message you or invite you to a collab
    username = models.CharField(max_length=30, null=True, blank=True)
    bio = models.CharField(max_length=300, blank=True)
    show_trading_stats = models.BooleanField(default=False)
    show_backtests = models.BooleanField(default=False)
    show_sessions = models.BooleanField(default=False)
    allow_messages = models.CharField(max_length=10, default='everyone')   # everyone / following / nobody
    allow_invites = models.CharField(max_length=10, default='everyone')
    stats_snapshot = models.JSONField(null=True, blank=True)   # the trading stats you chose to show
    stats_updated_at = models.DateTimeField(null=True, blank=True)
    # Their photo (core/posts.py: re-encoded, kept outside the public media folder, served to everyone)
    # and links to their other social media ([{kind, url}]: instagram, x, youtube…)
    avatar = models.CharField(max_length=200, blank=True)
    avatar_version = models.IntegerField(default=0)
    links = models.JSONField(default=list, blank=True)
    # Where they came from, kept at sign-up (core/arrival.py): the kind (ad, referral, social, search,
    # email, campaign link, another website, direct; empty: signed up before this was kept), the source
    # (instagram, google, a referral code…), the campaign, and what the browser noted
    source_kind = models.CharField('came from', max_length=12, blank=True, default='', db_index=True, choices=[
        ('ad', 'Ad'), ('referral', 'Referral'), ('social', 'Social media'), ('search', 'Search'), ('email', 'Email'),
        ('link', 'Campaign link'), ('website', 'Another website'), ('direct', 'Direct')])
    source = models.CharField(max_length=80, blank=True, default='')
    campaign = models.CharField(max_length=120, blank=True, default='')
    arrival = models.JSONField(null=True, blank=True)

    def __str__(self):
        return f"{self.name} ({self.email})"

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['site', 'email'], name='trader_email_per_site'),
            models.UniqueConstraint(fields=['site', 'username'], name='trader_username_per_site'),
        ]

class DrawingTemplate(models.Model):
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='templates')
    name = models.CharField(max_length=100)
    tool_type = models.CharField(max_length=50) # e.g., 'line', 'rectangle'
    settings = models.JSONField() # Store all visual settings as JSON
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('owner', 'name', 'tool_type')

    def __str__(self):
        return f"{self.name} ({self.tool_type}) - {self.owner.name}"

class UserDrawing(models.Model):
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='drawings')
    symbol = models.CharField(max_length=20)
    data = models.JSONField() # Store the list of drawings for this symbol
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('owner', 'symbol')

    def __str__(self):
        return f"{self.symbol} - {self.owner.name}"

class GitHubLink(models.Model):
    """A user's connected GitHub account, for pushing and pulling scripts. The token (a personal
    access token the user created) is encrypted (core/github.py) and never sent to the browser."""
    owner = models.OneToOneField(TraderProfile, on_delete=models.CASCADE, related_name='github')
    login = models.CharField(max_length=100)
    avatar_url = models.CharField(max_length=300, blank=True)
    token = models.TextField()
    created_at = models.DateTimeField()

    def __str__(self):
        return f"{self.owner.name} as {self.login}"


class PineScript(models.Model):
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='pine_scripts')
    name = models.CharField(max_length=100)
    script_type = models.CharField(max_length=20, default='indicator')
    # The language the script is written in: Pine Script, Python or MQL5
    language = models.CharField(max_length=10, default='pine', choices=[('pine', 'Pine Script'), ('python', 'Python'), ('mql5', 'MQL5'), ('javascript', 'JavaScript / TypeScript')])
    code = models.TextField(blank=True)
    versions = models.JSONField(default=list, blank=True) # [{code, savedAt}]
    order = models.IntegerField(default=0)
    # The GitHub file it's linked to, for one-click push / pull: {repo, branch, path, sha}
    github = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('owner', 'name')

    def __str__(self):
        return f"{self.name} ({self.script_type}) - {self.owner.name}"

class UserSession(models.Model):
    user = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='sessions')
    session_key = models.CharField(max_length=255, unique=True)
    device_info = models.CharField(max_length=255, blank=True)
    # the browser's own random id (lib/visitor tp_vid): the same browser signing in again is the same device
    visitor_id = models.CharField(max_length=64, blank=True, default='')
    last_active = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.user.name} - {self.session_key}"

class ChartState(models.Model):
    owner = models.OneToOneField(TraderProfile, on_delete=models.CASCADE, related_name='chart_state')
    symbol = models.CharField(max_length=20, default='XAU/USD')
    interval = models.CharField(max_length=20, default='15m')
    timestamp = models.BigIntegerField(null=True, blank=True)
    bar_spacing = models.FloatField(null=True, blank=True)
    indicators = models.JSONField(default=list, blank=True)
    favorite_timeframes = models.JSONField(default=list, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f'{self.owner.name} Chart State'

class BacktestSession(models.Model):
    user = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='backtest_sessions')
    symbol = models.CharField(max_length=20)
    start_time = models.DateTimeField(auto_now_add=True)
    end_time = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        # (an early telemetry table nothing writes to now: the backtest sessions are ReplaySession)
        verbose_name = "old telemetry session (unused)"
        verbose_name_plural = "old telemetry sessions (unused)"

    def __str__(self):
        return f"{self.user.name} - {self.symbol} ({self.start_time})"

class UserStrategyNote(models.Model):
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='strategy_notes')
    text = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.owner.name} strategy note ({self.created_at})"

class UserActionLog(models.Model):
    session = models.ForeignKey(BacktestSession, on_delete=models.CASCADE, related_name='actions')
    timestamp = models.DateTimeField(auto_now_add=True)
    action_type = models.CharField(max_length=50) # 'TIMEFRAME_CHANGE', 'TOOL_SELECTED', 'DRAWING_ADDED', 'TRADE_EXECUTED'
    action_data = models.JSONField() # Payload of the action (e.g. timeframe, shape coordinates)
    market_state = models.JSONField(null=True, blank=True) # Optional: current OHLCV or technical state snapshot

    def __str__(self):
        return f"{self.action_type} at {self.timestamp}"

class FailedRequest(models.Model):
    """A single user request that did NOT come back to the user successfully.

    Captured two ways: a Django after-response middleware records every failed
    /api/users/* call (source='backend'), and a browser self-report endpoint records
    failures the middleware never sees — Next.js /api/* data-route errors and cloud-sync
    misses (source='frontend'). Only failures are stored; successes are dropped on the way.
    """
    class Source(models.TextChoices):
        BACKEND = "backend", "Backend (Django)"
        FRONTEND = "frontend", "Frontend (browser)"

    user = models.ForeignKey(TraderProfile, on_delete=models.SET_NULL,
                             null=True, blank=True, related_name='failed_requests')
    session_key = models.CharField(max_length=255, blank=True)
    source = models.CharField(max_length=10, choices=Source.choices, default=Source.BACKEND)
    path = models.CharField(max_length=300)            # /api/users/drawings/<uid>/ or /api/stock-data
    method = models.CharField(max_length=10)
    status_code = models.PositiveIntegerField(default=0)
    reason_code = models.CharField(max_length=60, default="")    # stable code, e.g. session_expired
    reason_message = models.CharField(max_length=500, blank=True)  # the human-readable "why"
    details = models.TextField(blank=True)                         # longer text: a failed Pine script's whole code
    user_agent = models.CharField(max_length=300, blank=True)
    ip = models.GenericIPAddressField(null=True, blank=True)
    # Which site it came from (both share this backend): from the browser's Origin / Referer,
    # the Android app by its user agent; "" when nothing says (records from before this was kept)
    class Site(models.TextChoices):
        TRADEPILOT = "tradepilot", "TradePilot"
        VELORISCHARTS = "veloris", "VelorisCharts"   # (the value TraderProfile.site and the VelorisCharts admin use)
    site = models.CharField(max_length=20, choices=Site.choices, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["created_at"]),
                   models.Index(fields=["status_code"]),
                   models.Index(fields=["source", "created_at"]),
                   models.Index(fields=["site", "created_at"])]

    @staticmethod
    def site_of(request):
        from urllib.parse import urlsplit
        for h in ("Origin", "Referer"):
            host = (urlsplit(str(request.headers.get(h, ""))).hostname or "").lower()
            if host:
                return "veloris" if "velorischart" in host else "tradepilot"
        ua = str(request.headers.get("User-Agent", ""))
        if "okhttp" in ua or "Dalvik" in ua:   # the VelorisCharts Android app's own requests
            return "veloris"
        return ""


class _SiteErrors(models.Manager):
    def __init__(self, site):
        super().__init__()
        self.site = site

    def get_queryset(self):
        qs = super().get_queryset()
        # (TradePilot's list also takes the ones no site was known for)
        return qs.filter(site="veloris") if self.site == "veloris" else qs.exclude(site="veloris")


class TradePilotError(FailedRequest):
    objects = _SiteErrors("tradepilot")

    class Meta:
        proxy = True
        verbose_name, verbose_name_plural = "TradePilot error", "TradePilot errors"


class VelorisChartsError(FailedRequest):
    objects = _SiteErrors("veloris")

    class Meta:
        proxy = True
        verbose_name, verbose_name_plural = "VelorisCharts error", "VelorisCharts errors"

    def __str__(self):
        return f"{self.source} {self.method} {self.path} -> {self.status_code} ({self.reason_code})"

class FeedbackMessage(models.Model):
    """A user's bug report or feedback message, viewable in the Django admin.

    Accepts text, an attached image (PNG/JPG screenshot), and the chart context
    at the time of submission (symbol, interval, page URL). No session or login
    required — anonymous users can submit too (session_key may be empty).
    """
    user = models.ForeignKey(TraderProfile, on_delete=models.SET_NULL,
                             null=True, blank=True, related_name='feedback')
    session_key = models.CharField(max_length=255, blank=True)
    message   = models.TextField()
    images    = models.JSONField(default=list, blank=True)  # ["/media/feedback/...", ...] uploaded files
    symbol    = models.CharField(max_length=50, blank=True)
    interval  = models.CharField(max_length=20, blank=True)
    page_url  = models.CharField(max_length=500, blank=True)
    user_agent= models.CharField(max_length=300, blank=True)
    ip        = models.GenericIPAddressField(null=True, blank=True)
    created_at= models.DateTimeField(auto_now_add=True)
    is_read   = models.BooleanField(default=False)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["created_at"]),
                   models.Index(fields=["is_read", "created_at"])]

    def __str__(self):
        who = self.user.name if self.user else f"(anonymous {self.session_key[:8]})"
        return f"{who} — {self.message[:50]}"


class UserSetting(models.Model):
    """One synced app setting of a user (a saved layout list, watchlists, chart settings…), so they
    follow the user across devices. `value` is the JSON text the browser keeps for that key;
    `updated_at` is the browser's own change time (ms), the newer copy wins."""
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='settings')
    key = models.CharField(max_length=100)
    value = models.TextField()
    updated_at = models.BigIntegerField(default=0)

    class Meta:
        unique_together = ('owner', 'key')

    def __str__(self):
        return f"{self.owner.name}: {self.key}"


class CollabRoom(models.Model):
    """A chart several people work on together: everyone in it sees the same symbol, interval,
    indicators and drawings live, plus a group chat and voice. Opened through its link
    (`?collab=<token>`); `link_access` says what someone who wasn't invited gets from the link."""
    LINK_ACCESS = [('restricted', 'Only people added'), ('view', 'Anyone with the link can view'), ('edit', 'Anyone with the link can edit')]
    # What's shared: the whole chart, or only a Pine script being edited together
    KINDS = [('chart', 'Chart'), ('pine', 'Pine script')]
    token = models.CharField(max_length=32, unique=True)
    kind = models.CharField(max_length=10, choices=KINDS, default='chart')
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='owned_collabs')
    name = models.CharField(max_length=120)
    link_access = models.CharField(max_length=10, choices=LINK_ACCESS, default='edit')
    symbol = models.CharField(max_length=40)
    interval = models.CharField(max_length=20)
    indicators = models.JSONField(default=list, blank=True)
    drawings = models.JSONField(default=dict, blank=True)   # symbol -> that symbol's drawings
    # The Pine script on the shared chart ({code, scriptName, overrides, colors, capital}) and the
    # alerts shared with everyone in the collab
    pine = models.JSONField(null=True, blank=True)
    alerts = models.JSONField(default=list, blank=True)
    # The Pine Editor's code, edited live by everyone allowed to (a Yjs document, base64)
    pine_doc = models.TextField(blank=True, default='')
    # Someone opening the link without access may ask the owner to let them in
    allow_requests = models.BooleanField(default=True)
    # Off: nobody but the owner can use their mic (each member's can_voice applies when on)
    allow_voice = models.BooleanField(default=True)
    # The group chat's look, set by the admin or a controller (core/collab.py clean_chat_theme):
    # colours, and a background photo (a data URL, served on its own)
    chat_theme = models.JSONField(null=True, blank=True)
    # Kicked out: can't come back through the link or ask to, until added again
    kicked = models.ManyToManyField(TraderProfile, blank=True, related_name='+')
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.name} ({self.owner.name})"


class CollabMember(models.Model):
    """Someone with access to a collab chart. `last_seen` stays empty until they first open it, so
    an invite they haven't opened yet can be shown to them."""
    ROLES = [('owner', 'Owner'), ('editor', 'Can edit'), ('viewer', 'Can view')]
    room = models.ForeignKey(CollabRoom, on_delete=models.CASCADE, related_name='members')
    profile = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='collabs')
    role = models.CharField(max_length=10, choices=ROLES, default='editor')
    # What else the owner lets them do (the owner can do everything)
    can_replay = models.BooleanField(default=True)    # drive the replay everyone follows
    can_invite = models.BooleanField(default=False)   # add people
    can_voice = models.BooleanField(default=True)     # talk in the voice call
    can_alert = models.BooleanField(default=True)     # create alerts shared with the collab
    can_pine = models.BooleanField(default=True)      # edit the Pine Editor's code live
    invited_by = models.ForeignKey(TraderProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    invited_at = models.DateTimeField(auto_now_add=True)
    last_seen = models.DateTimeField(null=True, blank=True)
    # How far they've read the collab's group chat (for "Seen by")
    chat_read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        unique_together = ('room', 'profile')

    def __str__(self):
        return f"{self.profile.name} in {self.room.name} ({self.role})"


class CollabJoinRequest(models.Model):
    """Someone without access who opened a collab's link and asked to be let in. The owner (or
    anyone allowed to add people) approves it, which adds them, or declines it."""
    STATUSES = [('pending', 'Waiting'), ('declined', 'Declined')]
    room = models.ForeignKey(CollabRoom, on_delete=models.CASCADE, related_name='join_requests')
    profile = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='+')
    status = models.CharField(max_length=10, choices=STATUSES, default='pending')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('room', 'profile')
        ordering = ['created_at']

    def __str__(self):
        return f"{self.profile.name} asks to join {self.room.name} ({self.status})"


class CollabMessage(models.Model):
    """A group-chat message in a collab chart (text, or a shared image / document with an optional
    caption), or a notice such as "Asha joined"."""
    room = models.ForeignKey(CollabRoom, on_delete=models.CASCADE, related_name='messages')
    author = models.ForeignKey(TraderProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    # ('signal': a copy channel's signal posted here, its card in `attachment`, see copy_share.py;
    #  'share': a post or profile shared here, its card in `attachment`, see posts.py)
    kind = models.CharField(max_length=10, choices=[('text', 'Text'), ('system', 'System'), ('file', 'File'), ('signal', 'Signal'), ('share', 'Share')], default='text')
    text = models.TextField(blank=True)
    # A shared file: {path (in the private collab-files folder), name, size, type, image, width, height}
    attachment = models.JSONField(null=True, blank=True)
    # A private message to one person in the collab (only they and the author see it); empty: the group
    recipient = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, null=True, blank=True, related_name='+')
    read_at = models.DateTimeField(null=True, blank=True)   # when the recipient of a private one read it
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']

    def __str__(self):
        return f"{self.room.name}: {self.text[:40]}"


class Subscription(models.Model):
    """A paid period of access (core/access.py), entered in Django admin when someone pays: from,
    to, how many months / days, what they paid, a note. Someone's access runs to the latest end."""
    profile = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='subscriptions')
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    months = models.IntegerField(default=0)
    days = models.IntegerField(default=0)
    amount = models.CharField(max_length=40, blank=True)   # what they paid, as you note it (e.g. "₹1,500 UPI")
    note = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-ends_at']

    def __str__(self):
        return f"{self.profile.name}: until {self.ends_at:%d %b %Y}"


class LockedFeature(models.Model):
    """A part of the site only someone with an active subscription may use (when `locked` is on).
    The site checks these keys: seconds, custom_interval, indicators, alerts, charts, replay, collab.
    With a free limit, people without a subscription may still have that many (3 indicators…)."""
    key = models.CharField(max_length=40, unique=True)
    label = models.CharField(max_length=100)
    locked = models.BooleanField(default=True)
    free_limit = models.PositiveIntegerField(null=True, blank=True, help_text="Without a subscription: up to this many (blank: none at all)")
    description = models.CharField(max_length=300, blank=True)

    def __str__(self):
        return f"{self.label} ({'locked' if self.locked else 'open'} without a subscription)"


class PlanSettings(models.Model):
    """One row: what someone whose subscription ended is told (how to renew)"""
    renew_message = models.TextField(default="Your subscription has ended. Contact us to renew it.")

    class Meta:
        verbose_name = "Plan settings"
        verbose_name_plural = "Plan settings"

    def __str__(self):
        return "Plan settings"
class ChatGroup(models.Model):
    """A group chat made in the Chats panel: people from your collabs (or groups) talking together,
    apart from any collab. Its admins name it, choose who's in it and set its theme."""
    token = models.CharField(max_length=32, unique=True)
    name = models.CharField(max_length=80)
    created_by = models.ForeignKey(TraderProfile, on_delete=models.SET_NULL, null=True, related_name='+')
    # Its look (same shape as a collab's chat_theme: colours, font, a background photo)
    theme = models.JSONField(null=True, blank=True)
    # A one-to-one chat started from someone's profile: the two uids, sorted ("a|b")
    direct_key = models.CharField(max_length=260, unique=True, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return self.name


class ChatGroupMember(models.Model):
    ROLES = [('admin', 'Admin'), ('member', 'Member')]
    group = models.ForeignKey(ChatGroup, on_delete=models.CASCADE, related_name='members')
    profile = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='chat_groups')
    role = models.CharField(max_length=10, choices=ROLES, default='member')
    joined_at = models.DateTimeField(auto_now_add=True)
    last_read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        unique_together = ('group', 'profile')
        ordering = ['joined_at']


class ChatGroupMessage(models.Model):
    """A message in a group chat: text, a shared picture / document (attachment, as in collab
    chats), or a notice such as "Asha added Ravi"."""
    group = models.ForeignKey(ChatGroup, on_delete=models.CASCADE, related_name='messages')
    author = models.ForeignKey(TraderProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name='+')
    kind = models.CharField(max_length=10, choices=[('text', 'Text'), ('system', 'System'), ('file', 'File'), ('signal', 'Signal'), ('share', 'Share')], default='text')
    text = models.TextField(blank=True)
    attachment = models.JSONField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']


class ChatPresence(models.Model):
    """Someone's presence in chats: when they were last on the site, what they're typing in (a
    conversation's key, for a few seconds), and their privacy choices: whether others see their
    read receipts, that they're typing, and their last seen / online. Read receipts and last seen
    work both ways: turned off, you don't see other people's either."""
    profile = models.OneToOneField(TraderProfile, on_delete=models.CASCADE, related_name='presence')
    last_seen = models.DateTimeField(null=True, blank=True)
    typing_key = models.CharField(max_length=120, blank=True, default='')
    typing_at = models.DateTimeField(null=True, blank=True)
    read_receipts = models.BooleanField(default=True)
    show_typing = models.BooleanField(default=True)
    show_last_seen = models.BooleanField(default=True)


class BrokerAccount(models.Model):
    """A broker account linked to the site to trade on (core/broker_mt5.py): for MetaTrader 5 the
    account number, its server and its password (encrypted; never sent to the browser), and
    what the broker said about it when it was last reached."""
    PLATFORMS = [('mt5', 'MetaTrader 5')]
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='broker_accounts')
    platform = models.CharField(max_length=10, choices=PLATFORMS, default='mt5')
    login = models.BigIntegerField()
    server = models.CharField(max_length=100)
    password = models.TextField()
    name = models.CharField(max_length=100, blank=True)
    company = models.CharField(max_length=100, blank=True)
    currency = models.CharField(max_length=10, blank=True)
    leverage = models.IntegerField(default=0)
    mode = models.CharField(max_length=10, default='real')   # demo / contest / real
    created_at = models.DateTimeField(auto_now_add=True)
    last_connected_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        unique_together = ('owner', 'platform')

    def __str__(self):
        return f"{self.owner.name}: {self.get_platform_display()} {self.login} @ {self.server}"


class AlgoStrategy(models.Model):
    """A chart strategy (Pine / Python / MQL5) that trades your linked MT5 account
    (core/broker_algo.py): its identity on the chart (script, symbol, timeframe), the lots it
    trades, whether it's on, and the strategy position it last acted on — so the same signal is
    never traded twice, however many times the chart reports it."""
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='algo_strategies')
    key = models.CharField(max_length=200)   # "<script>|<symbol>|<timeframe>"
    name = models.CharField(max_length=100)
    symbol = models.CharField(max_length=40)
    timeframe = models.CharField(max_length=20)
    lots = models.FloatField(default=0.01)
    enabled = models.BooleanField(default=False)
    real_confirmed = models.BooleanField(default=False)   # "I understand this trades real money"
    last_key = models.CharField(max_length=80, blank=True)   # "long@<entry time>", "short@…" or "flat"
    failed_key = models.CharField(max_length=80, blank=True)
    failed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('owner', 'key')

    def __str__(self):
        return f"{self.owner.name}: {self.name} on {self.symbol} {self.timeframe}"


class BacktestRun(models.Model):
    """A strategy backtest saved from the chart's Strategy Tester for Analytics (core/analytics.py):
    the script, symbol and timeframe it ran on, its capital, and its list of trades as the report had it"""
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='backtest_runs')
    name = models.CharField(max_length=120)
    script = models.CharField(max_length=120, blank=True)
    language = models.CharField(max_length=10, default='pine')
    symbol = models.CharField(max_length=40)
    timeframe = models.CharField(max_length=20, blank=True)
    initial_capital = models.FloatField(default=0)
    net_profit = models.FloatField(default=0)
    trade_count = models.IntegerField(default=0)
    period_from = models.BigIntegerField(null=True, blank=True)   # ms
    period_to = models.BigIntegerField(null=True, blank=True)
    trades = models.JSONField(default=list)
    notes = models.TextField(blank=True)
    # shown on the leaderboard's Backtests tab (core/stats_accounts.backtest_leaderboard)
    on_leaderboard = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']


class ReplaySession(models.Model):
    """A backtest session (core/analytics.py): bar replay on one symbol you come back to — where it
    is (the bar, timeframe and zoom), its own trading account as it stands (balance, positions,
    orders, trades), its own drawings, what you're testing (strategy, rules, tags, notes), how long you've spent on it,
    and whether it's active, paused or completed"""
    STATUSES = [('active', 'Active'), ('paused', 'Paused'), ('completed', 'Completed')]
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='replay_sessions')
    name = models.CharField(max_length=120)
    symbol = models.CharField(max_length=40)
    interval = models.CharField(max_length=20)            # the chart's interval ("15min", "1day"…)
    interval_label = models.CharField(max_length=20, blank=True)
    start_time = models.BigIntegerField()                 # the bar it started from (seconds)
    current_time = models.BigIntegerField()               # the bar it's on now (seconds)
    visible_bars = models.IntegerField(null=True, blank=True)   # the zoom: bars across the chart
    # How much market time it's meant to cover (optional): e.g. 3 months; end_time is the bar
    # that is (start + length, calendar months / years), so what's left = end_time - current_time
    length_value = models.IntegerField(null=True, blank=True)
    length_unit = models.CharField(max_length=10, blank=True)   # hours, days, weeks, months, years
    end_time = models.BigIntegerField(null=True, blank=True)
    initial_balance = models.FloatField(default=10000)
    account = models.JSONField(null=True, blank=True)     # the replay account (paper engine's Account)
    book = models.JSONField(null=True, blank=True)        # its positions, orders, trades… (engine's Book)
    drawings = models.JSONField(default=list)             # its own chart drawings (not the symbol's)
    strategy = models.CharField(max_length=120, blank=True)
    description = models.TextField(blank=True)
    rules = models.JSONField(default=list)
    tags = models.JSONField(default=list)
    notes = models.TextField(blank=True)
    status = models.CharField(max_length=10, choices=STATUSES, default='active')
    time_spent = models.IntegerField(default=0)           # seconds spent replaying it
    # shown on the leaderboard's Manual backtests tab (core/stats_accounts.manual_leaderboard)
    on_leaderboard = models.BooleanField(default=False)
    # Long / Short Position drawings place orders in its account (the site's lib/positionOrders)
    positions_as_orders = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at']
        # (the Analytics page's backtest sessions)
        verbose_name = "backtest session"
        verbose_name_plural = "backtest sessions"

    def __str__(self):
        return f"{self.name or self.symbol} ({self.owner.name or self.owner.email})"


class SessionRecording(models.Model):
    """A video of a backtest session being traded (the site records the chart while the session runs,
    when the user asked for it on creating the session): one per run, sent in pieces as it records
    (a WebM file). The user downloads it from the session's card; staff watch it in the admin."""
    session = models.ForeignKey(ReplaySession, on_delete=models.CASCADE, related_name='recordings')
    file = models.FileField(upload_to='backtest_videos/')
    mime = models.CharField(max_length=60, default='video/webm')
    size = models.BigIntegerField(default=0)
    seconds = models.IntegerField(default=0)              # how long it records
    pieces = models.IntegerField(default=0)               # pieces received (in order)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.session.name} · {self.created_at:%d %b %Y %H:%M}"


class SavedReplay(models.Model):
    """Bar replay's "Save this replay" (when leaving one): per symbol, the bar it was on and the
    timeframe, so it can be continued later from the replay's starting-point menu"""
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='saved_replays')
    symbol = models.CharField(max_length=40)
    interval = models.CharField(max_length=20)
    time = models.BigIntegerField()             # the bar (seconds)
    saved_at = models.BigIntegerField()         # when it was saved (ms)

    class Meta:
        unique_together = ('owner', 'symbol')

    def __str__(self):
        return f"{self.symbol} {self.interval} ({self.owner.name or self.owner.email})"


class TradeJournal(models.Model):
    """Your journal for one trade (paper, MT5 or a saved backtest's): what you planned and saw,
    how it went, emotions, lessons, R:R notes, tags, the execution checklist and your 1–10 rating"""
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='trade_journals')
    source = models.CharField(max_length=20)       # paper / mt5 / backtest
    trade_key = models.CharField(max_length=120)   # the trade's id within its source
    symbol = models.CharField(max_length=40, blank=True)
    pre_trade = models.TextField(blank=True)
    post_trade = models.TextField(blank=True)
    emotions = models.TextField(blank=True)
    lessons = models.TextField(blank=True)
    rr_notes = models.TextField(blank=True)
    tags = models.JSONField(default=list)
    checklist = models.JSONField(default=dict)     # {followed_plan, proper_risk, good_entry, patient_exit}: bool
    rating = models.IntegerField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('owner', 'source', 'trade_key')


# ---------------------------------------------------------------- the mobile terminal (/m)
# A demo trading account per person for the mobile terminal (core/mobile.py): its positions (kept
# when closed, for History), pending orders and deals. Fills are at the live MT5 bid / ask on the
# server; SL, TP and pending orders trigger there as the ticks come in.

class MobileAccount(models.Model):
    profile = models.OneToOneField(TraderProfile, on_delete=models.CASCADE, related_name='mobile_account')
    balance = models.DecimalField(max_digits=16, decimal_places=2, default=100000)
    deposit = models.DecimalField(max_digits=16, decimal_places=2, default=100000)
    currency = models.CharField(max_length=8, default='USD')
    leverage = models.IntegerField(default=100)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.profile.name}: {self.balance} {self.currency}"


class MobileReplay(models.Model):
    """A replay session of the mobile terminal: trading in the past, on one symbol, from the stored
    ticks (core/mobile.py). Its own balance; its positions / orders / deals carry it (live ones don't).
    `cursor`: the replay's moment (unix s), as far as the server has played its ticks."""
    account = models.ForeignKey(MobileAccount, on_delete=models.CASCADE, related_name='replays')
    symbol = models.CharField(max_length=20)
    start_time = models.FloatField()
    cursor = models.FloatField()
    balance = models.DecimalField(max_digits=16, decimal_places=2, default=100000)
    deposit = models.DecimalField(max_digits=16, decimal_places=2, default=100000)
    created_at = models.DateTimeField(auto_now_add=True)
    ended = models.BooleanField(default=False)

    class Meta:
        ordering = ['-created_at']


class MobilePosition(models.Model):
    account = models.ForeignKey(MobileAccount, on_delete=models.CASCADE, related_name='positions')
    replay = models.ForeignKey(MobileReplay, on_delete=models.CASCADE, null=True, blank=True, related_name='positions')
    symbol = models.CharField(max_length=20)
    side = models.CharField(max_length=4, choices=[('buy', 'Buy'), ('sell', 'Sell')])
    volume = models.DecimalField(max_digits=10, decimal_places=2)
    open_price = models.FloatField()
    sl = models.FloatField(null=True, blank=True)
    tp = models.FloatField(null=True, blank=True)
    open_time = models.DateTimeField()
    # closed: when, at what price, why (client / sl / tp), the profit
    close_time = models.DateTimeField(null=True, blank=True)
    close_price = models.FloatField(null=True, blank=True)
    close_reason = models.CharField(max_length=10, blank=True)
    profit = models.DecimalField(max_digits=16, decimal_places=2, null=True, blank=True)

    class Meta:
        ordering = ['-open_time']
        indexes = [models.Index(fields=['account', 'close_time']), models.Index(fields=['symbol', 'close_time'])]


class MobileOrder(models.Model):
    KINDS = [('buy_limit', 'Buy Limit'), ('sell_limit', 'Sell Limit'), ('buy_stop', 'Buy Stop'), ('sell_stop', 'Sell Stop'), ('buy', 'Buy'), ('sell', 'Sell')]
    account = models.ForeignKey(MobileAccount, on_delete=models.CASCADE, related_name='orders')
    replay = models.ForeignKey(MobileReplay, on_delete=models.CASCADE, null=True, blank=True, related_name='orders')
    symbol = models.CharField(max_length=20)
    kind = models.CharField(max_length=12, choices=KINDS)
    volume = models.DecimalField(max_digits=10, decimal_places=2)
    price = models.FloatField()
    sl = models.FloatField(null=True, blank=True)
    tp = models.FloatField(null=True, blank=True)
    # placed (pending) → filled / cancelled; a market order is filled at once
    status = models.CharField(max_length=10, default='placed')
    created_at = models.DateTimeField()
    done_at = models.DateTimeField(null=True, blank=True)
    position = models.ForeignKey(MobilePosition, on_delete=models.SET_NULL, null=True, blank=True, related_name='orders')

    class Meta:
        ordering = ['-created_at']
        indexes = [models.Index(fields=['account', 'status']), models.Index(fields=['symbol', 'status'])]


class MobileDeal(models.Model):
    account = models.ForeignKey(MobileAccount, on_delete=models.CASCADE, related_name='deals')
    replay = models.ForeignKey(MobileReplay, on_delete=models.CASCADE, null=True, blank=True, related_name='deals')
    symbol = models.CharField(max_length=20)
    side = models.CharField(max_length=4)
    volume = models.DecimalField(max_digits=10, decimal_places=2)
    price = models.FloatField()
    entry = models.CharField(max_length=4)        # in / out
    profit = models.DecimalField(max_digits=16, decimal_places=2, default=0)
    position = models.ForeignKey(MobilePosition, on_delete=models.SET_NULL, null=True, blank=True, related_name='deals')
    order = models.ForeignKey(MobileOrder, on_delete=models.SET_NULL, null=True, blank=True, related_name='deals')
    reason = models.CharField(max_length=10, blank=True)
    time = models.DateTimeField()

    class Meta:
        ordering = ['-time']


class Earning(Subscription):
    """The subscriptions seen as money (Django Admin → Earnings: this month, this year, month by month;
    core/earnings.py reads the amount out of each one's text)"""
    class Meta:
        proxy = True
        verbose_name = "Earnings"
        verbose_name_plural = "Earnings"


class Follow(models.Model):
    """Following someone: you're told when they publish a new indicator or strategy"""
    follower = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='following_set')
    following = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='followers_set')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('follower', 'following')


class PublishedScript(models.Model):
    """An indicator or strategy published from the Pine editor (core/social.py): public — anyone
    finds it in Indicators and on its author's profile — or private — only its author and the
    people they invite. Republishing the same editor script makes a new version."""
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='published_scripts')
    source_key = models.CharField(max_length=120)          # the editor script it comes from
    name = models.CharField(max_length=100)
    kind = models.CharField(max_length=10, default='indicator')   # indicator / strategy
    language = models.CharField(max_length=10, default='pine')
    description = models.TextField(blank=True)
    code = models.TextField()
    visibility = models.CharField(max_length=10, default='public')   # public / private
    invited = models.ManyToManyField(TraderProfile, blank=True, related_name='shared_scripts')
    # Who may read its code: everyone who can use it ('open'), only its author ('hidden'), or the
    # author and code_viewers ('allowed'). Everyone else gets `compiled` instead — the parsed program
    # with comments and the author's names gone (lib/pineScriptEngine compilePineForSharing) — and
    # their chart runs that. Pine Script only (MQL5 compiles to JavaScript, Python runs as itself).
    code_access = models.CharField(max_length=10, default='open')
    code_viewers = models.ManyToManyField(TraderProfile, blank=True, related_name='code_shared_scripts')
    compiled = models.JSONField(null=True, blank=True)
    version = models.IntegerField(default=1)
    uses = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('owner', 'source_key')


class Notification(models.Model):
    """Something to tell someone: a person they follow published a script, someone followed them,
    shared a private script with them, or invited them to a collab"""
    recipient = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='notifications')
    actor = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, null=True, blank=True, related_name='+')
    kind = models.CharField(max_length=20)
    text = models.CharField(max_length=300)
    data = models.JSONField(default=dict)
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-id']


class CopyChannel(models.Model):
    """A trade-copying channel (core/copier.py): a provider's signals — from their own MT5 account
    (mirrored) or sent from the site — are placed straight on every subscriber's broker account,
    sized by risk % of the subscriber's own equity."""
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='copy_channels')
    name = models.CharField(max_length=100)
    description = models.TextField(blank=True)
    code = models.CharField(max_length=12, unique=True)        # what subscribers join with
    default_risk = models.FloatField(default=1.0)               # % of equity per trade, when a signal doesn't say
    max_slippage = models.FloatField(default=25.0)              # % of the stop distance a copy may be late by
    mirror_mt5 = models.BooleanField(default=False)             # copy the owner's own MT5 trades
    mirror_since = models.DateTimeField(null=True, blank=True)  # positions opened before this aren't copied
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)


class CopySubscription(models.Model):
    """Someone following a channel: whether their broker account copies it automatically, and their
    own limits — risk per trade, open trades, a daily loss limit, the symbols they take"""
    channel = models.ForeignKey(CopyChannel, on_delete=models.CASCADE, related_name='subscriptions')
    subscriber = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='copy_subscriptions')
    auto_copy = models.BooleanField(default=False)
    risk_mode = models.CharField(max_length=10, default='signal')   # 'signal': the signal's risk %; 'fixed': risk_percent
    risk_percent = models.FloatField(default=1.0)
    max_risk = models.FloatField(default=2.0)                   # never more than this % per trade
    no_sl_lots = models.FloatField(default=0)                   # lots for a signal without a stop loss (0: skip it)
    max_open = models.IntegerField(default=5)
    daily_loss_limit = models.FloatField(default=5.0)           # % of balance; 0: none
    symbols = models.JSONField(default=list)                    # [] = all
    real_confirmed = models.BooleanField(default=False)
    terminal_status = models.CharField(max_length=20, default='off')   # off / starting / connected / error
    terminal_error = models.CharField(max_length=300, blank=True)
    terminal_seen = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('channel', 'subscriber')


class CopySignal(models.Model):
    """One instruction from the provider: open (symbol, side, entry, SL, TP, risk %), modify (new
    SL / TP) or close (all or a fraction) of the position the provider calls `ref`"""
    KINDS = [('open', 'Open'), ('modify', 'Modify'), ('close', 'Close')]
    channel = models.ForeignKey(CopyChannel, on_delete=models.CASCADE, related_name='signals')
    kind = models.CharField(max_length=10, choices=KINDS)
    ref = models.CharField(max_length=40)                       # the provider's position (MT5 ticket, or a site id)
    source = models.CharField(max_length=10, default='site')    # site / mt5
    symbol = models.CharField(max_length=40, blank=True)
    side = models.CharField(max_length=4, blank=True)           # buy / sell
    entry = models.FloatField(null=True, blank=True)
    sl = models.FloatField(null=True, blank=True)
    tp = models.FloatField(null=True, blank=True)
    risk_percent = models.FloatField(null=True, blank=True)
    fraction = models.FloatField(default=1.0)                   # close: how much of the position
    volume = models.FloatField(null=True, blank=True)           # the provider's lots (MT5 mirror), for partial closes
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['id']


class CopyExecution(models.Model):
    """What a signal did on one subscriber's broker account"""
    signal = models.ForeignKey(CopySignal, on_delete=models.CASCADE, related_name='executions')
    subscription = models.ForeignKey(CopySubscription, on_delete=models.CASCADE, related_name='executions')
    status = models.CharField(max_length=10)                    # filled / modified / closed / skipped / failed
    ticket = models.BigIntegerField(null=True, blank=True)      # the subscriber's position
    symbol = models.CharField(max_length=40, blank=True)
    volume = models.FloatField(null=True, blank=True)
    price = models.FloatField(null=True, blank=True)
    sl = models.FloatField(null=True, blank=True)
    tp = models.FloatField(null=True, blank=True)
    message = models.CharField(max_length=300, blank=True)
    latency_ms = models.IntegerField(null=True, blank=True)     # from the signal to the broker's answer
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-id']
        unique_together = ('signal', 'subscription')


class CopyConnection(models.Model):
    """Where a copy channel's signals are posted as well (core/copy_share.py): a Telegram channel or
    group (through the owner's bot), a Discord channel (its webhook), WhatsApp numbers (the owner's
    WhatsApp Cloud API number), or one of the owner's chats here: a group, a personal chat or a
    collab. The tokens are kept encrypted and never sent back to the browser."""
    KINDS = [('telegram', 'Telegram'), ('discord', 'Discord'), ('whatsapp', 'WhatsApp'), ('group', 'Group chat'), ('collab', 'Collab chat')]
    channel = models.ForeignKey(CopyChannel, on_delete=models.CASCADE, related_name='connections')
    kind = models.CharField(max_length=10, choices=KINDS)
    label = models.CharField(max_length=200, blank=True)        # what it is, as the platform names it
    target = models.CharField(max_length=260, blank=True)       # Telegram chat id / WhatsApp number id / a chat's token
    secret = models.TextField(blank=True)                       # encrypted: bot token / webhook URL / access token
    options = models.JSONField(default=dict, blank=True)        # WhatsApp: recipients, template, language
    post_open = models.BooleanField(default=True)
    post_modify = models.BooleanField(default=True)
    post_close = models.BooleanField(default=True)
    enabled = models.BooleanField(default=True)
    last_at = models.DateTimeField(null=True, blank=True)
    last_ok = models.BooleanField(null=True)
    last_error = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['id']


class CopyPost(models.Model):
    """One signal posted to one connection: its id there (to reply to the trade's first post on
    Telegram), or why it failed"""
    connection = models.ForeignKey(CopyConnection, on_delete=models.CASCADE, related_name='posts')
    signal = models.ForeignKey(CopySignal, on_delete=models.CASCADE, related_name='posts')
    ok = models.BooleanField(default=False)
    external_id = models.CharField(max_length=100, blank=True)
    error = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('connection', 'signal')


class CopierHeartbeat(models.Model):
    """The copier service (manage.py run_copier) saying it's alive, and how many terminals it runs"""
    host = models.CharField(max_length=100, unique=True)
    seen = models.DateTimeField()
    terminals = models.IntegerField(default=0)
    connected = models.IntegerField(default=0)


class AlgoLog(models.Model):
    """What an auto-traded strategy did on the broker: switched on/off, opened, closed, skipped, failed"""
    strategy = models.ForeignKey(AlgoStrategy, on_delete=models.CASCADE, related_name='log')
    at = models.DateTimeField(auto_now_add=True)
    action = models.CharField(max_length=20)
    message = models.CharField(max_length=300)
    ok = models.BooleanField(default=True)

    class Meta:
        ordering = ['-at', '-id']


class OptimizerRun(models.Model):
    """A strategy optimization (core/optimizer_api.py): every combination of the settings chosen to
    vary (symbols, chart timeframes, input values), each backtested in the owner's browser over the
    chosen period, with its results kept here. It's paused, closed and continued from `cursor` (the
    next combination); one window runs it at a time (`runner`, kept alive by `heartbeat_at`)."""
    STATUSES = [('ready', 'Ready'), ('running', 'Running'), ('paused', 'Paused'), ('done', 'Done')]
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='optimizer_runs')
    script_key = models.CharField(max_length=120)                # the saved script's id (or its name, unsaved)
    script_name = models.CharField(max_length=200)
    language = models.CharField(max_length=10, default='pine')
    code = models.TextField()                                    # the version being optimized
    name = models.CharField(max_length=120, blank=True)
    config = models.JSONField(default=dict)                      # what's varied, the period, capital, search, pace
    ranking = models.JSONField(default=dict)                     # sort by / filters (only how results are shown)
    total = models.IntegerField(default=0)                       # combinations to test
    cursor = models.IntegerField(default=0)                      # how many are done (the next one's position)
    status = models.CharField(max_length=10, choices=STATUSES, default='ready')
    runner = models.CharField(max_length=40, blank=True)
    heartbeat_at = models.DateTimeField(null=True, blank=True)
    elapsed_ms = models.BigIntegerField(default=0)               # time spent running, all sessions together
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at']


class OptimizerResult(models.Model):
    """One combination's backtest: its settings and its metrics (or why it couldn't run)"""
    run = models.ForeignKey(OptimizerRun, on_delete=models.CASCADE, related_name='results')
    index = models.BigIntegerField()                             # the combination's number in the run's space
    params = models.JSONField(default=dict)                      # {symbol, interval, inputs: {name: value}}
    metrics = models.JSONField(null=True, blank=True)
    error = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('run', 'index')


class VoiceRequest(models.Model):
    """Something a trader asked the voice assistant that it can't do yet (about trading or the site,
    not off-topic): what they said and the task, kept so it can be taught later (Django Admin →
    Voice requests to train)"""
    STATUSES = [('new', 'To do'), ('trained', 'Trained'), ('ignored', 'Ignored')]
    profile = models.ForeignKey(TraderProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name='voice_requests')
    said = models.TextField()
    task = models.CharField(max_length=300)
    reply = models.CharField(max_length=600, blank=True)
    status = models.CharField(max_length=10, choices=STATUSES, default='new', db_index=True)
    note = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-created_at']
        verbose_name = "Voice request to train"
        verbose_name_plural = "Voice requests to train"

    def __str__(self):
        return self.task



class SiteTime(models.Model):
    """How long someone had the site open in a visible tab, per day (Indian time): each presence ping
    (core/presence.py) adds the time since their previous one"""
    profile = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='site_time')
    day = models.DateField(db_index=True)
    seconds = models.PositiveIntegerField(default=0)
    # of which they were using it (a click, a key, a scroll, the mouse moving, a feature used since the
    # ping before); the rest it was only open in front of them
    active_seconds = models.PositiveIntegerField(default=0)

    class Meta:
        unique_together = ('profile', 'day')
        ordering = ['-day']

    def __str__(self):
        return f"{self.profile.name}: {self.seconds // 60} min on {self.day}"


class FeatureUse(models.Model):
    """How often someone used a feature, per day (Indian time): the site counts one use per feature a
    minute at most (src/app/lib/featureUse.ts) and sends them with the presence ping. Shown on a trader
    profile's page (a pie) and in Site analytics (core/feature_use.py)"""
    profile = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='feature_uses')
    feature = models.CharField(max_length=30)
    day = models.DateField(db_index=True)
    count = models.PositiveIntegerField(default=0)

    class Meta:
        unique_together = ('profile', 'feature', 'day')
        ordering = ['-day']
        verbose_name = "feature use"

    def __str__(self):
        return f"{self.profile.name}: {self.feature} ×{self.count} on {self.day}"


class TimeOnSite(SiteTime):
    """The site time seen in Django Admin: today, this week, month, year, per trader (core/sitetime.py)"""
    class Meta:
        proxy = True
        verbose_name = "Time on site"
        verbose_name_plural = "Time on site"


class TraderSource(TraderProfile):
    """Where traders came from, seen in Django Admin (core/arrival.py)"""
    class Meta:
        proxy = True
        verbose_name = "Where traders came from"
        verbose_name_plural = "Where traders came from"


class TraderCategory(models.Model):
    """A group of students ("Batch A", "Weekend class"…), made and filled in Django admin"""
    name = models.CharField(max_length=80, unique=True)
    note = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "Student category"
        verbose_name_plural = "Student categories"

    def __str__(self):
        return self.name


class StatsAccount(models.Model):
    """A trading account connected to read its stats (core/stats_accounts.py), read only: an MT5
    account (number, server, its investor password, encrypted) or a cTrader one (signed in with
    cTrader: its account id and tokens, encrypted). Any broker or prop firm; several per trader.
    Its closed trades are kept (refreshed on demand); its live state is read when shown. Optional
    prop-firm rules (core/prop_rules.py); shown live or not, and on the leaderboard or not."""
    PLATFORMS = [('mt5', 'MetaTrader 5'), ('ctrader', 'cTrader')]
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='stats_accounts')
    platform = models.CharField(max_length=10, choices=PLATFORMS)
    label = models.CharField(max_length=100, blank=True)
    login = models.BigIntegerField(default=0)
    server = models.CharField(max_length=100, blank=True)          # MT5's server
    password = models.TextField(blank=True)                         # MT5 (encrypted)
    ctid_account_id = models.BigIntegerField(null=True, blank=True)  # cTrader's account id
    is_live = models.BooleanField(default=False)                    # cTrader's live servers (else demo)
    access_token = models.TextField(blank=True)                     # cTrader (encrypted)
    refresh_token = models.TextField(blank=True)
    token_expires_at = models.DateTimeField(null=True, blank=True)
    broker = models.CharField(max_length=100, blank=True)
    currency = models.CharField(max_length=10, blank=True)
    mode = models.CharField(max_length=10, blank=True)               # demo / real / contest
    show_live = models.BooleanField(default=True)
    on_leaderboard = models.BooleanField(default=False)
    # prop-firm rules: a preset (core/prop_rules.PRESETS) or "custom"; empty: none
    firm = models.CharField(max_length=40, blank=True)
    phase = models.CharField(max_length=20, blank=True)
    account_size = models.FloatField(null=True, blank=True)
    profit_target_pct = models.FloatField(null=True, blank=True)
    daily_loss_pct = models.FloatField(null=True, blank=True)
    max_loss_pct = models.FloatField(null=True, blank=True)
    max_loss_trailing = models.BooleanField(default=False)
    min_trading_days = models.IntegerField(default=0)
    # the history read last
    trades = models.JSONField(default=list, blank=True)
    initial_balance = models.FloatField(null=True, blank=True)
    balance = models.FloatField(null=True, blank=True)
    synced_at = models.DateTimeField(null=True, blank=True)
    last_error = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']

    def __str__(self):
        return f"{self.owner.name}: {self.get_platform_display()} {self.login}"


class Post(models.Model):
    """A post on someone's profile (core/posts.py): photos and / or videos with a caption, public
    (everyone, and found by everyone's search) or for their followers only"""
    VISIBILITY = [('public', 'Public'), ('followers', 'Followers only')]
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='posts')
    caption = models.TextField(blank=True)
    visibility = models.CharField(max_length=10, choices=VISIBILITY, default='public', db_index=True)
    tags = models.CharField(max_length=600, blank=True)   # its #hashtags, " gold xauusd " (for search)
    # Its settings: who may comment (everyone who can see it, the author's followers, nobody) and
    # whether it may be shared (a link, or into the site's chats)
    COMMENTS = [('everyone', 'Everyone'), ('followers', 'Followers'), ('off', 'Off')]
    comments = models.CharField(max_length=10, choices=COMMENTS, default='everyone')
    allow_sharing = models.BooleanField(default=True)
    shares = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.owner.name}: {self.caption[:40]}"


class PostMedia(models.Model):
    """One photo or video of a post, in order (the file in core/posts.storage())"""
    post = models.ForeignKey(Post, on_delete=models.CASCADE, related_name='media')
    kind = models.CharField(max_length=5)          # image / video
    path = models.CharField(max_length=300)
    mime = models.CharField(max_length=40)
    width = models.IntegerField(null=True, blank=True)
    height = models.IntegerField(null=True, blank=True)
    size = models.BigIntegerField(default=0)
    order = models.IntegerField(default=0)

    class Meta:
        ordering = ['order']


class PostLike(models.Model):
    post = models.ForeignKey(Post, on_delete=models.CASCADE, related_name='likes')
    profile = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('post', 'profile')


class PostComment(models.Model):
    post = models.ForeignKey(Post, on_delete=models.CASCADE, related_name='comments_set')
    author = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='+')
    text = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at']


class PostView(models.Model):
    """Someone watched a reel (or opened a post): counted once per person"""
    post = models.ForeignKey(Post, on_delete=models.CASCADE, related_name='views_set')
    profile = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('post', 'profile')

class TrafficSlot(models.Model):
    """Who had the site open, per 5 minutes (core/traffic.py, from the presence pings): the number of
    rows in a slot is how many people were on the site at once then (Django Admin → Site analytics)"""
    slot = models.DateTimeField(db_index=True)       # the 5 minutes' start (UTC)
    profile = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='traffic_slots')
    where = models.CharField(max_length=40, blank=True, default='')   # the page they were on

    class Meta:
        unique_together = ('slot', 'profile')

    def __str__(self):
        return f"{self.profile.name} at {self.slot:%Y-%m-%d %H:%M}"


class ServerMinute(models.Model):
    """The server, minute by minute (core/traffic.py): requests served, errors, response times, open
    live connections, the machine's load and memory (Django Admin → Site analytics)"""
    minute = models.DateTimeField(unique=True)
    requests = models.PositiveIntegerField(default=0)
    errors = models.PositiveIntegerField(default=0)             # answered with a 5xx
    avg_ms = models.FloatField(default=0)
    max_ms = models.FloatField(default=0)
    ws_collab = models.PositiveIntegerField(default=0)          # collab sockets open at the minute's end
    ws_ticks = models.PositiveIntegerField(default=0)           # live price sockets open
    load_pct = models.FloatField(null=True, blank=True)         # 1-minute load average ÷ CPU cores, %
    mem_pct = models.FloatField(null=True, blank=True)          # the machine's memory in use, %
    # (the sampler, every 10 s: the minute's busiest moment, and a freeze of the server itself)
    peak_load = models.FloatField(null=True, blank=True)        # the CPUs' busiest 10 s of the minute, %
    peak_mem = models.FloatField(null=True, blank=True)
    stall_ms = models.FloatField(default=0)                     # the server didn't run for this long
    # who was on the site then (open in the last 2 minutes): what the load came with
    users = models.PositiveIntegerField(null=True, blank=True)
    visitors = models.PositiveIntegerField(null=True, blank=True)
    # browsers whose page froze in the minute (their own reports: ClientLag)
    lag_reports = models.PositiveIntegerField(default=0)
    lag_max_ms = models.FloatField(default=0)


    class Meta:
        ordering = ['-minute']


class Visitor(models.Model):
    """A browser that opened the site while signed out (core/traffic.py: the visit ping): a random id
    the browser keeps (no IP, nothing personal), where it first landed and the site it came from;
    when it signs up, the account it became (Django Admin → Site analytics: visitors)"""
    vid = models.CharField(max_length=40, unique=True)
    first_seen = models.DateTimeField(auto_now_add=True, db_index=True)
    last_seen = models.DateTimeField(db_index=True)
    first_path = models.CharField(max_length=80, blank=True, default='')
    referrer = models.CharField(max_length=120, blank=True, default='')   # the other site's name only
    device = models.CharField(max_length=255, blank=True, default='')     # the browser (user agent)
    profile = models.ForeignKey(TraderProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name='visitors')
    signed_up_at = models.DateTimeField(null=True, blank=True)   # it made a new account (not just signed in)

    def __str__(self):
        return f"visitor {self.vid[:8]} ({self.first_seen:%Y-%m-%d})"


class VisitorSlot(models.Model):
    """A signed-out visitor on the site, per 5 minutes (as TrafficSlot for signed-in people)"""
    slot = models.DateTimeField(db_index=True)
    visitor = models.ForeignKey(Visitor, on_delete=models.CASCADE, related_name='slots')
    where = models.CharField(max_length=40, blank=True, default='')

    class Meta:
        unique_together = ('slot', 'visitor')


class EndpointMinute(models.Model):
    """One API endpoint's requests in a minute (core/traffic.py): how many, their time, the slow ones
    (over a second) and the errors (Django Admin → Site analytics: slowest endpoints)"""
    minute = models.DateTimeField(db_index=True)
    route = models.CharField(max_length=160)      # the URL pattern ("api/users/user/<str:uid>/")
    method = models.CharField(max_length=8)
    count = models.PositiveIntegerField(default=0)
    total_ms = models.FloatField(default=0)
    max_ms = models.FloatField(default=0)
    slow = models.PositiveIntegerField(default=0)
    errors = models.PositiveIntegerField(default=0)

    class Meta:
        unique_together = ('minute', 'route', 'method')


class ClientLag(models.Model):
    """A browser's page that froze (didn't respond) for a second or more, as it reported it
    (core/presence.py lag): when, where, for how long, on what device, and whose (signed in) or which
    visitor's (Django Admin → Site analytics: slow or down)"""
    at = models.DateTimeField(db_index=True)
    profile = models.ForeignKey(TraderProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name='lags')
    vid = models.CharField(max_length=40, blank=True, default='')
    where = models.CharField(max_length=80, blank=True, default='')
    worst_ms = models.PositiveIntegerField(default=0)    # its longest freeze in the report
    total_ms = models.PositiveIntegerField(default=0)    # all its freezes together
    count = models.PositiveIntegerField(default=0)       # how many
    device = models.CharField(max_length=255, blank=True, default='')

    class Meta:
        ordering = ['-at']


class SiteAnalytics(ServerMinute):
    """Django Admin → Site analytics: the live dashboard (core/site_analytics.py)"""
    class Meta:
        proxy = True
        verbose_name = "Site analytics"
        verbose_name_plural = "Site analytics"


class ContactMessage(models.Model):
    """A message from the Contact page's form (core/contact.py): who (and their profile when signed in),
    what they wrote, when; is_read once handled"""
    name = models.CharField(max_length=120)
    email = models.EmailField(max_length=254)
    message = models.TextField()
    profile = models.ForeignKey(TraderProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name='contact_messages')
    ip = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    is_read = models.BooleanField(default=False)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.name} <{self.email}>: {self.message[:50]}"


class AdminSeen(models.Model):
    """What an admin has seen of a kind of notification (core/admin_notices.py): everything up to
    seen_until, and the ones seen one by one after it (their ids)"""
    user = models.ForeignKey('auth.User', on_delete=models.CASCADE, related_name='tp_seen')
    kind = models.CharField(max_length=20)
    seen_until = models.DateTimeField()
    seen_ids = models.JSONField(default=list, blank=True)

    class Meta:
        unique_together = ('user', 'kind')


class FaqVote(models.Model):
    """A "Was this helpful?" answer on the Q&A page (core/faq.py): which question (its id on the page),
    yes or no, who (when signed in), when"""
    question = models.CharField(max_length=80, db_index=True)
    helpful = models.BooleanField()
    profile = models.ForeignKey(TraderProfile, on_delete=models.SET_NULL, null=True, blank=True, related_name='faq_votes')
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-created_at']
        verbose_name = "FAQ vote"

    def __str__(self):
        return f"{self.question}: {'helpful' if self.helpful else 'not helpful'}"


class SharedSettings(models.Model):
    """A settings file someone published on their account (core/shared_settings.py): their chart look,
    site theme, layout, floating panels, templates… (lib/settingsTransfer's file, without private parts),
    for other premium accounts to find and apply"""
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='shared_settings')
    name = models.CharField(max_length=80)
    description = models.CharField(max_length=300, blank=True)
    data = models.JSONField()
    size = models.IntegerField(default=0)
    uses = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at']

    def __str__(self):
        return f"{self.owner.name}: {self.name}"


class PropProgram(models.Model):
    """A prop firm's challenge as published on its own site (backend/core/data/prop_firms.json, read
    from the firm's pages): sizes, fees and each phase's rules (profit target, daily and maximum loss,
    how they're measured, minimum / maximum days). Backtest sessions and the Prop guard simulate it.
    `checked` is the day the firm's page was read; `source` the page."""
    key = models.CharField(max_length=120, unique=True)
    firm = models.CharField(max_length=80)
    program = models.CharField(max_length=120)
    market = models.CharField(max_length=20, default="cfd")
    sizes = models.JSONField(default=list)
    fees = models.JSONField(null=True, blank=True)
    split = models.FloatField(null=True, blank=True)
    phases = models.JSONField(default=list)
    notes = models.JSONField(default=list, blank=True)
    source = models.URLField(max_length=300, blank=True)
    checked = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ["firm", "program"]

    def __str__(self):
        return f"{self.firm} · {self.program}"


class Reseller(models.Model):
    """Someone who sells accounts: their admin login may only create accounts (admin → Create account),
    each account they create is marked as brought by them, and they earn a commission on what those
    accounts paid (the subscriptions' amounts, read as on the Earnings page)."""
    user = models.OneToOneField(dj_settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='reseller')
    name = models.CharField(max_length=120)
    commission_percent = models.DecimalField(max_digits=5, decimal_places=2, default=20)
    active = models.BooleanField(default=True, help_text="Off: their login can't create accounts any more")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name']

    def __str__(self):
        return self.name


class FeedOutage(models.Model):
    """A symbol's live feed stopped while its market was open (core/feed_watch.py): when its last bar
    was, when it was noticed, and when bars came back (empty while it's still down). Shown in the
    admin's notifications bell."""
    symbol = models.CharField(max_length=32, db_index=True)
    last_bar_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    resumed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.symbol} stopped {self.created_at:%Y-%m-%d %H:%M}"


class TradingGame(models.Model):
    """A trading game (core/games.py): everyone playing gets the same chart from the same bar in
    bar replay, with the same starting balance, and is ranked by the game's scoring (net profit,
    return, win rate, fewest stop-losses hit…). Individual or in teams; opened through its link
    (`?game=<token>`). Players report their replay account's numbers as they trade."""
    MODES = [('individual', 'Individual'), ('team', 'Teams')]
    STATUSES = [('lobby', 'Waiting to start'), ('running', 'Running'), ('finished', 'Finished')]
    LINK_ACCESS = [('restricted', 'Only people added'), ('join', 'Anyone with the link can join as a player')]
    token = models.CharField(max_length=32, unique=True)
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='owned_games')
    name = models.CharField(max_length=120)
    symbol = models.CharField(max_length=40)
    interval = models.CharField(max_length=20)
    interval_label = models.CharField(max_length=20, blank=True, default='')
    start_time = models.BigIntegerField()                       # the bar everyone starts on (chart time, unix s)
    end_time = models.BigIntegerField(null=True, blank=True)    # optional: the chart stops here (unix s)
    duration_minutes = models.PositiveIntegerField(null=True, blank=True)   # optional: real time to play
    starting_balance = models.FloatField(default=10000)
    mode = models.CharField(max_length=12, choices=MODES, default='individual')
    team_scoring = models.CharField(max_length=10, default='average')   # average | sum | best
    scoring = models.CharField(max_length=20, default='net_pnl')
    tiebreak = models.CharField(max_length=20, default='max_drawdown')
    # Any number of things deciding the winner: [{"id": "net_pnl", "weight": 1}, …]; `combine` says how:
    # "priority" (the first decides, the next ones break ties) or "points" (weighted 0-100 points each)
    criteria = models.JSONField(default=list, blank=True)
    combine = models.CharField(max_length=10, default='priority')
    # Written by the organiser, shown before anyone joins: the rules in their own words, and the prize
    description = models.TextField(blank=True, default='')
    prize = models.CharField(max_length=300, blank=True, default='')
    # What the preview (before joining) shows, chosen by the organiser (core/games.py PREVIEW_PARTS)
    preview_parts = models.JSONField(default=dict, blank=True)
    # The game chart's look for every player (theme, candle colours, background, grid, a clean layout)
    # and the features switched off while playing (core/games.py LOOK_KEYS, RESTRICTABLE)
    look = models.JSONField(default=dict, blank=True)
    restrict = models.JSONField(default=dict, blank=True)
    # Each team's own collab room (chat, voice, a shared chart): team name -> CollabRoom token
    team_rooms = models.JSONField(default=dict, blank=True)
    min_trades = models.PositiveIntegerField(default=0)        # fewer: not ranked
    max_trades = models.PositiveIntegerField(null=True, blank=True)
    max_qty = models.FloatField(null=True, blank=True)          # biggest order size allowed
    require_sl = models.BooleanField(default=False)             # every position needs a stop-loss
    hide_ranks = models.BooleanField(default=False)             # leaderboard hidden until the end
    players_see_live = models.BooleanField(default=False)       # players see each other's positions / trades / P&L live
    # The kind of game: trading the bars as they form, or predicting where the price goes next (from the
    # chart up to start_time, over horizon_minutes) - scored at the end against the real bars
    # ('algo': each player's strategy script runs once over the game's bars: core/game_algo.py)
    # ('live': traded on the real market as it moves, from when the organiser starts it)
    KINDS = [('trade', 'Trading'), ('predict', 'Prediction'), ('algo', 'Algo'), ('live', 'Live market')]
    kind = models.CharField(max_length=10, choices=KINDS, default='trade')
    horizon_minutes = models.PositiveIntegerField(null=True, blank=True)
    # The timeframes players may switch to (the game's and smaller); empty: any of those
    allowed_intervals = models.JSONField(default=list, blank=True)
    # The game's own candles instead of a market's ([time, open, high, low, close, volume] at its
    # timeframe; uploaded from a CSV / Excel file, or made from a description): symbol GAMEDATA.<id>
    custom_bars = models.JSONField(null=True, blank=True)
    # the game's other charts, besides symbol / interval: [{symbol, interval, interval_label, bars?}]
    # (bars: the organiser's own candles, symbol GAMEDATA.<id>.<n>)
    charts = models.JSONField(default=list, blank=True)
    # a simulated live game: the organiser's ticks [[ms, price], ...]; its candles (custom_bars) are made
    # from them and the replay plays them at real speed
    custom_ticks = models.JSONField(null=True, blank=True)
    race = models.JSONField(default=dict, blank=True)     # a race: {metric, target, winners}: the first N to reach it win
    late_join = models.BooleanField(default=True)               # players may start after it began
    link_access = models.CharField(max_length=12, choices=LINK_ACCESS, default='join')
    status = models.CharField(max_length=10, choices=STATUSES, default='lobby')
    started_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.name} ({self.status})"


class GameMember(models.Model):
    """Someone in a trading game: its owner, a controller (helps run it, doesn't play; what each
    controller may do is set one by one), a player, or a spectator. `stats` are the player's replay
    account's numbers, as last reported."""
    ROLES = [('owner', 'Owner'), ('admin', 'Admin'), ('controller', 'Controller'), ('editor', 'Editor'), ('player', 'Player'), ('spectator', 'Viewer')]
    game = models.ForeignKey(TradingGame, on_delete=models.CASCADE, related_name='members')
    profile = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='games')
    role = models.CharField(max_length=12, choices=ROLES, default='player')
    plays = models.BooleanField(default=False)    # the owner may play in their own game
    team = models.CharField(max_length=40, blank=True, default='')
    # A controller's permissions
    can_start = models.BooleanField(default=False)     # start and end the game
    can_invite = models.BooleanField(default=False)    # add people
    can_remove = models.BooleanField(default=False)    # remove people
    can_settings = models.BooleanField(default=False)  # change the rules before it starts
    can_teams = models.BooleanField(default=False)     # put players into teams
    stats = models.JSONField(default=dict, blank=True)
    live = models.JSONField(default=dict, blank=True)    # open positions and recent trades (for the organiser)
    # Every trade, as checked by the server against the chart's own bars (core/game_verify.py), and
    # the bar the player had reached at the last accepted report (unix s)
    ledger = models.JSONField(default=list, blank=True)
    verified_bar = models.BigIntegerField(null=True, blank=True)
    stops = models.JSONField(default=list, blank=True)    # every stop-loss / take-profit level set, with its bar
    started_at = models.DateTimeField(null=True, blank=True)    # when they began playing
    done = models.BooleanField(default=False)                   # finished (or left the replay)
    # A prediction game's call: {direction: up|down, target: price|None, at: iso}
    prediction = models.JSONField(null=True, blank=True)
    lobby_seen = models.DateTimeField(null=True, blank=True)   # last seen in the waiting zone (there now: seen moments ago)
    camera = models.JSONField(default=dict, blank=True)    # a camera game: on, its flags (core/game_camera.py)
    goal_at = models.DateTimeField(null=True, blank=True)   # a race: when they reached the goal
    disqualified = models.CharField(max_length=200, blank=True, default='')
    joined_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('game', 'profile')

    def __str__(self):
        return f"{self.profile.name} in {self.game.name} ({self.role})"


class GameRecord(models.Model):
    """A finished trading game, kept for good (core/game_history.py): what it was and its final
    leaderboard. The game itself (trades, candles, ticks, camera files, rooms) is deleted a while
    after it ends; this stays, for the players' past games on their account page."""
    token = models.CharField(max_length=16, unique=True)
    name = models.CharField(max_length=120)
    owner_name = models.CharField(max_length=150, blank=True, default='')
    finished_at = models.DateTimeField(null=True, blank=True, db_index=True)
    started_at = models.DateTimeField(null=True, blank=True)
    info = models.JSONField(default=dict, blank=True)          # kind, charts, scoring, mode, prize, balance, rules
    leaderboard = models.JSONField(default=list, blank=True)   # the players' final rows
    teams = models.JSONField(default=list, blank=True)
    compacted = models.BooleanField(default=False)             # the game's own data is gone
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.name} ({self.finished_at:%Y-%m-%d})" if self.finished_at else self.name


class GameRecordEntry(models.Model):
    """Who was in a finished game (to find a person's past games), with their place"""
    record = models.ForeignKey(GameRecord, on_delete=models.CASCADE, related_name='entries')
    profile = models.ForeignKey('TraderProfile', on_delete=models.CASCADE, related_name='game_records')
    role = models.CharField(max_length=12, default='player')
    plays = models.BooleanField(default=True)
    rank = models.IntegerField(null=True, blank=True)

    class Meta:
        unique_together = ('record', 'profile')


class TranslationCache(models.Model):
    """One interface string machine-translated (core/translate.py), kept so each is paid for once"""
    lang = models.CharField(max_length=10)
    src_hash = models.CharField(max_length=40)   # sha1 of the English text
    src = models.TextField()
    out = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("lang", "src_hash")


class ReferralLink(models.Model):
    """A free-trial link made in admin in someone's name (VelorisCharts): whoever opens it, signs in
    and claims it gets `trial_days` of the full plan, once per account (core/referrals.py)"""
    code = models.SlugField(max_length=40, unique=True)
    name = models.CharField(max_length=120, help_text="Whose link this is (the person sharing it)")
    site = models.CharField(max_length=20, default='veloris')
    trial_days = models.IntegerField(default=60)
    active = models.BooleanField(default=True)
    expires_at = models.DateTimeField(null=True, blank=True, help_text="After this the link can't be claimed any more (empty: never expires)")
    note = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.name} ({self.code})"


class ReferralClaim(models.Model):
    """A free trial claimed through a referral link: one per account"""
    link = models.ForeignKey(ReferralLink, on_delete=models.PROTECT, related_name='claims')
    profile = models.OneToOneField(TraderProfile, on_delete=models.CASCADE, related_name='referral_claim')
    subscription = models.ForeignKey(Subscription, on_delete=models.SET_NULL, null=True, blank=True)
    claimed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-claimed_at']

    def __str__(self):
        return f"{self.profile} via {self.link.code}"


class BrokerAlert(models.Model):
    """The MT5 collector's broker account was refused at sign-in (a Vantage demo account expires
    after a while): a reminder in the admin until the collector signs in again (resolved_at). While
    one is open, the site shows the maintenance notice (Maintenance, mode automatic)."""
    login = models.BigIntegerField()
    message = models.CharField(max_length=200, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']
        verbose_name = "MT5 account refused"
        verbose_name_plural = "MT5 accounts refused"

    def __str__(self):
        return f"MT5 {self.login} refused {self.created_at:%Y-%m-%d %H:%M}"


class Maintenance(models.Model):
    """The notice the site shows its users while the main price feed is being fixed (one row)"""
    MODES = [('auto', 'Automatic: while the MT5 account is refused'), ('on', 'On'), ('off', 'Off')]
    mode = models.CharField(max_length=8, choices=MODES, default='auto')
    message = models.TextField(default="Quick maintenance on our main price feed. Charts keep working on backup "
                                       "prices, which can differ slightly from your broker's. Thanks for your patience.")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = verbose_name_plural = "Maintenance notice"

    def __str__(self):
        return f"Maintenance notice ({self.get_mode_display()})"

    @classmethod
    def current(cls):
        return cls.objects.first() or cls()

    def is_on(self):
        return self.mode == 'on' or (self.mode == 'auto' and BrokerAlert.objects.filter(resolved_at__isnull=True).exists())


class StrategyRun(models.Model):
    """A strategy a user put on their chart (Add to chart / Update on chart in the script editor),
    saved or not: its code as it ran, once per different code (running the same code again counts up)"""
    user = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='strategy_runs')
    site = models.CharField(max_length=20, choices=FailedRequest.Site.choices, blank=True, default="")
    name = models.CharField(max_length=120, blank=True)
    language = models.CharField(max_length=10, default='pine')
    code = models.TextField()
    code_hash = models.CharField(max_length=64)
    saved = models.BooleanField(default=False)   # whether it was a saved script when it ran
    symbol = models.CharField(max_length=40, blank=True)
    interval = models.CharField(max_length=20, blank=True)
    runs = models.PositiveIntegerField(default=1)
    first_run_at = models.DateTimeField(auto_now_add=True)
    last_run_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-last_run_at"]
        constraints = [models.UniqueConstraint(fields=["user", "code_hash"], name="strategyrun_user_code")]
        indexes = [models.Index(fields=["site", "last_run_at"])]
        verbose_name = "Strategy users ran"
        verbose_name_plural = "Strategies users ran"

    def __str__(self):
        return f"{self.name or 'Untitled'} ({self.user})"

