from django.db import models

class TraderProfile(models.Model):
    uid = models.CharField(max_length=128, unique=True)
    name = models.CharField(max_length=255)
    email = models.EmailField(unique=True)
    phone = models.CharField(max_length=20, blank=True, null=True)
    # (with a subscription, every tier has premium; 'basic' has it without the voice assistant and the
    # replay like the live market: core/access.py's extras)
    tier = models.CharField(max_length=20, default='free', choices=[('free', 'Free'), ('pro', 'Pro'), ('basic', 'Premium without voice & live replay')])
    created_at = models.DateTimeField(auto_now_add=True)
    last_login = models.DateTimeField(auto_now=True)
    # The site open in a visible tab: pinged every minute (core/presence.py); active now = the last 2 minutes
    last_seen = models.DateTimeField(null=True, blank=True, db_index=True)
    last_where = models.CharField(max_length=40, blank=True, default='')
    # Student categories they're in ("Batch A"…), set in Django admin (core/categories_admin.py)
    categories = models.ManyToManyField('TraderCategory', blank=True, related_name='traders')

    def __str__(self):
        return f"{self.name} ({self.email})"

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

class PineScript(models.Model):
    owner = models.ForeignKey(TraderProfile, on_delete=models.CASCADE, related_name='pine_scripts')
    name = models.CharField(max_length=100)
    script_type = models.CharField(max_length=20, default='indicator')
    code = models.TextField(blank=True)
    versions = models.JSONField(default=list, blank=True) # [{code, savedAt}]
    order = models.IntegerField(default=0)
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
    user_agent = models.CharField(max_length=300, blank=True)
    ip = models.GenericIPAddressField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["created_at"]),
                   models.Index(fields=["status_code"]),
                   models.Index(fields=["source", "created_at"])]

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
    kind = models.CharField(max_length=10, choices=[('text', 'Text'), ('system', 'System'), ('file', 'File')], default='text')
    text = models.TextField(blank=True)
    # A shared file: {path (in the private collab-files folder), name, size, type, image, width, height}
    attachment = models.JSONField(null=True, blank=True)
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
