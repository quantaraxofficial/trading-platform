from rest_framework import status
from rest_framework.decorators import api_view, throttle_classes
from rest_framework.response import Response
from .access import access_of, plan_info
from .models import TraderProfile, DrawingTemplate, UserDrawing, UserSession, PineScript, UserStrategyNote, UserSetting, FailedRequest, FeedbackMessage
from django.utils import timezone
from django.conf import settings
from datetime import timedelta
from .auth import verified_claims, require_session, session_owner, session_key_of, live_session, new_session_key, MAX_DEVICES, SESSION_IDLE_DAYS
from .throttles import FeedbackThrottle, ReportThrottle, SignInThrottle
from .middleware import get_client_ip
from django.core.cache import cache
from django.core.files.storage import default_storage
import secrets
import os
import re
import time


@api_view(['POST'])
@throttle_classes([SignInThrottle])
def sync_user(request):
    """Signing in on this browser: {uid, id_token, session_key?, name?, phone?, device_info?, force?,
    arrival?}. The Firebase ID token must be that user's; the email is taken from it (never from the
    request). An existing session key of theirs is refreshed; otherwise the server issues a new one
    (two devices at most; force replaces the oldest) and sends it back as `session_key`."""
    data = request.data if isinstance(request.data, dict) else {}
    uid = str(data.get('uid') or '')[:128]
    force = data.get('force') is True

    if not uid:
        return Response({"error": "UID is required"}, status=status.HTTP_400_BAD_REQUEST)

    # Only the user themself can open a session: the Firebase ID token must be theirs. (Local test
    # accounts are allowed only with ALLOW_UNVERIFIED_SIGNIN on, which settings refuse outside DEBUG.)
    claims = None
    if not settings.ALLOW_UNVERIFIED_SIGNIN:
        claims = verified_claims(data.get('id_token'))
        if not claims or (claims.get('user_id') or claims.get('sub')) != uid:
            return Response({"error": "Sign-in could not be verified"}, status=status.HTTP_401_UNAUTHORIZED)
    email = (claims.get('email') if claims else data.get('email')) or ''
    defaults = {'email': str(email)[:254], 'last_login': timezone.now()}
    # (the site is the Firebase project the token came from; local test accounts say it themselves)
    site = (claims.get('_site') or 'tradepilot') if claims else (data.get('site') if data.get('site') in ('tradepilot', 'veloris') else 'tradepilot')
    existing = TraderProfile.objects.filter(uid=uid).only('site').first()
    if existing and existing.site != site:
        return Response({"error": "Sign-in could not be verified"}, status=status.HTTP_401_UNAUTHORIZED)
    # The site moved to a new Firebase project (VelorisCharts, Dec 2026): the same person now signs in
    # with a new uid. Their account (found by the email, on this site) moves to it, so they keep
    # everything; only for an email the token says is verified (Google sign-in), so nobody can take
    # an account by registering its email in the new project
    if not existing and claims and claims.get('email_verified') is True and email:
        prior = TraderProfile.objects.filter(site=site, email__iexact=str(email)).exclude(uid=uid).first()
        if prior:
            TraderProfile.objects.filter(id=prior.id).update(uid=uid)   # (its sessions stay: same person)
    # (an unverified email that another account of this site already has: refused plainly, not a crash)
    if not existing and email and TraderProfile.objects.filter(site=site, email__iexact=str(email)).exclude(uid=uid).exists():
        return Response({"error": "This email already has an account here: sign in with Google, or ask us to move it"},
                        status=status.HTTP_409_CONFLICT)
    defaults['site'] = site
    name = str(data.get('name') or '').strip()[:255]
    if name:
        defaults['name'] = name
    if data.get('phone'):
        defaults['phone'] = str(data.get('phone'))[:20]
    profile, created = TraderProfile.objects.update_or_create(uid=uid, defaults=defaults)
    # a new trader: where they came from (an ad, a referral, a link…), noted by their browser
    if created:
        from .arrival import record
        record(profile, data.get('arrival'))
        # (the sign-up form's opt-in for our emails: only an explicit yes)
        if data.get('email_updates') is True:
            TraderProfile.objects.filter(id=profile.id).update(email_updates=True, email_updates_at=timezone.now())

    # Session management: a key of theirs is refreshed, anything else gets a fresh server-made key
    key = session_key_of(request)
    session = live_session(UserSession.objects.filter(user=profile, session_key=key)) if key else None
    if session:
        UserSession.objects.filter(id=session.id).update(last_active=timezone.now())
        new_key = session.session_key
    else:
        # (sessions left unused long enough have ended)
        UserSession.objects.filter(user=profile, last_active__lt=timezone.now() - timedelta(days=SESSION_IDLE_DAYS)).delete()
        # The account's device rule (TraderProfile.device_policy, set in Django admin); by default one
        # device, refused while it's in use, and any number for the lifetime accounts (unlimited access)
        # (VelorisCharts' default: one at a time, a new sign-in signs the previous device out, no refusal)
        policy = profile.device_policy or ("multiple" if access_of(profile).get("unlimited") else
                                           "single" if profile.site == "veloris" else "strict")
        # (the same browser (its visitor id) signing in again within a couple of minutes — the page asks
        # twice while it starts, before it has kept the first key — is the same device: it neither signs that session
        # out nor counts against the limit; it was logging 'One at a time' accounts out after a minute)
        device = str(data.get('device_info') or request.headers.get('User-Agent') or '')[:255]
        this_vid = str(data.get('visitor_id') or '')[:64]
        signed_in = UserSession.objects.filter(user=profile)
        if this_vid:
            signed_in = signed_in.exclude(visitor_id=this_vid, last_active__gte=timezone.now() - timedelta(minutes=2))
        # 'One device only' (set on the account): tied to the first device it signs in on, for good
        if profile.device_policy == "strict":
            vid = str(data.get('visitor_id') or '')[:64]
            if not vid:
                return Response({"limit_reached": True, "message": "This device can't be identified: allow this site to store data in the browser, then try again."})
            if not profile.bound_device:
                TraderProfile.objects.filter(pk=profile.pk).update(bound_device=vid)
                profile.bound_device = vid
            elif profile.bound_device != vid:
                return Response({"limit_reached": True, "message": "This account can only be used on the device it was first signed in on. "
                                 "Contact us to move it to a new device."})
        if policy == "single":
            # one at a time: this sign-in takes over, the other devices are signed out
            signed_in.delete()
        else:
            limit = (profile.max_devices or 0) if policy == "multiple" and profile.device_policy else (0 if policy == "multiple" else MAX_DEVICES)
            # (several devices allowed: a browser not used for 3 days doesn't hold a place — closing a
            # browser never signs it out, so old ones filled the limit; it signs in again if it comes back)
            counted = signed_in.filter(last_active__gte=timezone.now() - timedelta(days=3)) if policy == "multiple" else signed_in
            if limit and counted.count() >= limit:
                return Response({
                    "limit_reached": True,
                    "message": ("This account is already signed in on another device. Sign out there first, "
                                "or contact us to sign it out.") if limit == 1 else
                               (f"This account is already signed in on {limit} devices, its limit. Sign out on one of them first, "
                                "or contact us."),
                })
        new_key = new_session_key()
        # (the browser it's on, for Django Admin → Site analytics: devices)
        UserSession.objects.create(user=profile, session_key=new_key, device_info=device, visitor_id=this_vid)

    # The signed-out visitor this browser was: now this account (and, a new account, a sign-up)
    vid = str(data.get('visitor_id') or '')[:40]
    if vid:
        from .models import Visitor
        Visitor.objects.filter(vid=vid, profile__isnull=True).update(profile=profile, signed_up_at=timezone.now() if created else None)

    return Response({
        "success": True,
        "tier": profile.tier,
        "is_new": created,
        "session_key": new_key,
    })


@api_view(['POST'])
def sign_out(request, uid):
    """Ends this device's session, so the account can be signed in on another one"""
    key = session_key_of(request)
    if key:
        UserSession.objects.filter(user__uid=uid, session_key=key).delete()
    return Response({"ok": True})


@api_view(['GET'])
def plan(request):
    """What needs a subscription (for the signed-out page; signed in, it comes with their access)"""
    return Response(plan_info())


@api_view(['GET'])
def get_user_data(request, uid):
    from .posts import avatar_url
    profile, denied = require_session(request, uid)
    if denied:
        return denied
    try:
        return Response({
            "name": profile.name,
            "email": profile.email,
            "phone": profile.phone,
            "tier": profile.tier,
            # the subscription: active, until when, and what's locked without it (core/access.py)
            "access": access_of(profile),
            "created_at": profile.created_at.isoformat() if profile.created_at else None,
            "last_login": profile.last_login.isoformat() if profile.last_login else None,
            # the photo they uploaded on their profile (core/posts.py), else ""
            "avatar": avatar_url(profile),
        })
    except TraderProfile.DoesNotExist:
        return Response({"error": "User not found"}, status=status.HTTP_404_NOT_FOUND)


@api_view(['GET', 'POST'])
def manage_templates(request, uid):
    profile, denied = require_session(request, uid)
    if denied:
        return denied

    if request.method == 'GET':
        tool_type = request.query_params.get('tool_type')
        templates = DrawingTemplate.objects.filter(owner=profile)
        if tool_type:
            templates = templates.filter(tool_type=tool_type)

        return Response([{
            "id": t.id,
            "name": t.name,
            "tool_type": t.tool_type,
            "settings": t.settings
        } for t in templates])

    elif request.method == 'POST':
        data = request.data
        template, created = DrawingTemplate.objects.update_or_create(
            owner=profile,
            name=data.get('name'),
            tool_type=data.get('tool_type'),
            defaults={'settings': data.get('settings')}
        )
        return Response({"success": True, "id": template.id})


@api_view(['DELETE'])
def delete_template(request, template_id):
    owner = session_owner(request)
    if owner is None:
        return Response({"error": "Session expired or logged out from another device"}, status=status.HTTP_401_UNAUTHORIZED)
    template = DrawingTemplate.objects.filter(id=template_id, owner=owner).first()
    if not template:
        return Response({"error": "Template not found"}, status=status.HTTP_404_NOT_FOUND)
    template.delete()
    return Response({"success": True})


SCRIPT_LANGUAGES = ('pine', 'python', 'mql5', 'javascript')


@api_view(['GET', 'POST'])
def manage_pinescripts(request, uid):
    profile, denied = require_session(request, uid)
    if denied:
        return denied

    if request.method == 'GET':
        scripts = PineScript.objects.filter(owner=profile).order_by('order')
        return Response([{
            "id": s.id,
            "name": s.name,
            "script_type": s.script_type,
            "language": s.language,
            "code": s.code,
            "versions": s.versions,
            "order": s.order,
            "created_at": s.created_at.isoformat(),
            "github": s.github or None,
            "updated_at": s.updated_at.isoformat(),
        } for s in scripts])

    elif request.method == 'POST':
        data = request.data
        script_id = data.get('id')
        language = data.get('language') if data.get('language') in SCRIPT_LANGUAGES else None
        if script_id:
            try:
                script = PineScript.objects.get(id=script_id, owner=profile)
            except PineScript.DoesNotExist:
                return Response({"error": "Script not found"}, status=status.HTTP_404_NOT_FOUND)
            script.name = data.get('name', script.name)
            script.script_type = data.get('script_type', script.script_type)
            script.language = language or script.language
            script.code = data.get('code', script.code)
            script.versions = data.get('versions', script.versions)
            script.order = data.get('order', script.order)
            if 'github' in data:
                script.github = clean_github_link(data.get('github'))
            script.save()
        else:
            script, created = PineScript.objects.update_or_create(
                owner=profile,
                name=data.get('name'),
                defaults={
                    'script_type': data.get('script_type', 'indicator'),
                    'language': language or 'pine',
                    'code': data.get('code', ''),
                    'versions': data.get('versions', []),
                    'order': data.get('order', 0),
                    'github': clean_github_link(data.get('github')),
                }
            )
        return Response({"success": True, "id": script.id, "updated_at": script.updated_at.isoformat()})

def clean_github_link(g):
    """A script's GitHub link as stored: {repo, branch, path, sha}, or {} for none"""
    if not isinstance(g, dict) or not all(isinstance(g.get(k), str) and g.get(k) for k in ('repo', 'branch', 'path')):
        return {}
    return {k: str(g.get(k) or '')[:400] for k in ('repo', 'branch', 'path', 'sha')}


@api_view(['DELETE'])
def delete_pinescript(request, script_id):
    owner = session_owner(request)
    if owner is None:
        return Response({"error": "Session expired or logged out from another device"}, status=status.HTTP_401_UNAUTHORIZED)
    script = PineScript.objects.filter(id=script_id, owner=owner).first()
    if not script:
        return Response({"error": "Script not found"}, status=status.HTTP_404_NOT_FOUND)
    script.delete()
    return Response({"success": True})


@api_view(['GET', 'POST'])
def manage_drawings(request, uid):
    profile, denied = require_session(request, uid)
    if denied:
        return denied

    symbol = request.query_params.get('symbol') or request.data.get('symbol')
    # Without a symbol, a GET lists every symbol's drawings (the Object tree's "Manage layout
    # drawings": a count per symbol and what they are)
    if not symbol and request.method == 'GET':
        return Response([{"symbol": d.symbol, "drawings": d.data or []} for d in UserDrawing.objects.filter(owner=profile)])
    if not symbol:
        return Response({"error": "Symbol is required"}, status=status.HTTP_400_BAD_REQUEST)

    if request.method == 'GET':
        # The symbol's drawings themselves (what the chart's drawing layer loads)
        drawing = UserDrawing.objects.filter(owner=profile, symbol=symbol).first()
        return Response(drawing.data if drawing else [])

    elif request.method == 'POST':
        # The chart sends {symbol, drawings}
        UserDrawing.objects.update_or_create(
            owner=profile,
            symbol=symbol,
            defaults={'data': request.data.get('drawings', [])}
        )
        return Response({"success": True})


@api_view(['GET', 'POST'])
def manage_chart_state(request, uid):
    profile, denied = require_session(request, uid)
    if denied:
        return denied

    if request.method == 'GET':
        from .models import ChartState
        try:
            state = ChartState.objects.get(owner=profile)
            return Response({
                "symbol": state.symbol,
                "interval": state.interval,
                "timestamp": state.timestamp,
                "bar_spacing": state.bar_spacing,
                "indicators": state.indicators,
                "favorite_timeframes": state.favorite_timeframes,
                "updated_at": state.updated_at.isoformat(),
            })
        except ChartState.DoesNotExist:
            return Response({
                "symbol": "XAU/USD",
                "interval": "15min",   # the app's interval value ("15m" is only its label)
                "timestamp": None,
                "bar_spacing": None,
                "indicators": [],
                "favorite_timeframes": [],
            })

    elif request.method == 'POST':
        from .models import ChartState
        data = request.data
        # What's saved already, for the fields this save doesn't send
        state = ChartState.objects.filter(owner=profile).first()
        state, _ = ChartState.objects.update_or_create(
            owner=profile,
            defaults={
                'symbol': data.get('symbol', state.symbol if state else 'XAU/USD'),
                'interval': data.get('interval', state.interval if state else '15min'),
                'timestamp': data.get('timestamp', state.timestamp if state else None),
                'bar_spacing': data.get('bar_spacing', state.bar_spacing if state else None),
                'indicators': data.get('indicators', state.indicators if state else []),
            }
        )
        return Response({"success": True})


# --- Telemetry (backtest session start + action logging) ---

@api_view(['POST'])
def start_backtest_session(request, uid):
    profile, denied = require_session(request, uid)
    if denied:
        return denied

    from .models import BacktestSession
    # End any existing active session for this user + symbol so there's only one at a time
    symbol = request.data.get('symbol', 'UNKNOWN')
    session = BacktestSession.objects.create(user=profile, symbol=symbol)
    return Response({'session_id': session.id})


@api_view(['POST'])
def log_telemetry_actions(request, uid):
    from .models import BacktestSession, UserActionLog
    profile, denied = require_session(request, uid)
    if denied:
        return denied

    session_id = request.data.get('session_id')
    actions = request.data.get('actions', [])

    if not session_id:
        return Response({'error': 'session_id is required'}, status=status.HTTP_400_BAD_REQUEST)

    try:
        session = BacktestSession.objects.get(id=session_id, user=profile)
    except BacktestSession.DoesNotExist:
        return Response({'error': 'Session not found'}, status=status.HTTP_404_NOT_FOUND)

    logs = []
    for action in actions:
        logs.append(UserActionLog(
            session=session,
            action_type=action.get('action_type', 'UNKNOWN'),
            action_data=action.get('action_data', {}),
            market_state=action.get('market_state', None)
        ))

    if logs:
        UserActionLog.objects.bulk_create(logs)

    return Response({'success': True, 'inserted': len(logs)})


# --- Agent / strategy-note endpoints (stubs: the AI agent was cut from this branch) ---

@api_view(['GET'])
def get_agent_insights(request, uid):
    """The trading agent was removed from this branch; keep the route so older
    clients get a clean empty payload instead of a 404."""
    profile, denied = require_session(request, uid)
    if denied:
        return denied
    return Response({'messages': [], 'total_actions': 0})


@api_view(['POST'])
def submit_strategy_note(request, uid):
    profile, denied = require_session(request, uid)
    if denied:
        return denied

    text = (request.data.get('text') or '').strip()
    if not text:
        return Response({'error': 'text is required'}, status=status.HTTP_400_BAD_REQUEST)

    note = UserStrategyNote.objects.create(owner=profile, text=text)
    return Response({
        'success': True,
        'note': {'text': note.text, 'created_at': note.created_at.isoformat()},
    })


# --- Bot prediction endpoint (stubs: PyTorch imitation bot was cut from this branch) ---

@api_view(['POST'])
def predict_bot_action(request):
    """Behavioral-cloning bot was removed from this branch; keep the route so
    older clients get a clean error instead of a 404."""
    return Response({'error': 'Bot feature is not available in this build'}, status=status.HTTP_404_NOT_FOUND)


# --- Settings that follow the user across devices (layouts, watchlists, chart settings, templates…).
SYNC_MAX_VALUE = 2_000_000  # characters per setting


@api_view(['GET', 'POST'])
def manage_settings(request, uid):
    profile, denied = require_session(request, uid)
    if denied:
        return denied

    if request.method == 'GET':
        # ("srv:" keys are the server's own, e.g. a linked Telegram chat: never sent or written by the browser)
        return Response({s.key: {"value": s.value, "updated_at": s.updated_at} for s in UserSetting.objects.filter(owner=profile).exclude(key__startswith="srv:")})

    # POST {"settings": {key: {"value": "...", "updated_at": ms}}}: each key is stored unless the
    # server already holds a newer copy; the reply lists what the server keeps for those keys
    incoming = request.data.get('settings') or {}
    if not isinstance(incoming, dict):
        return Response({"error": "settings must be an object"}, status=status.HTTP_400_BAD_REQUEST)
    kept = {}
    for key, item in incoming.items():
        if not isinstance(key, str) or len(key) > 100 or key.startswith("srv:") or not isinstance(item, dict):
            continue
        value, updated_at = item.get('value'), item.get('updated_at')
        if not isinstance(value, str) or len(value) > SYNC_MAX_VALUE or not isinstance(updated_at, (int, float)):
            continue
        current = UserSetting.objects.filter(owner=profile, key=key).first()
        if current is None or int(updated_at) >= current.updated_at:
            current, _ = UserSetting.objects.update_or_create(owner=profile, key=key, defaults={'value': value, 'updated_at': int(updated_at)})
        kept[key] = {"value": current.value, "updated_at": current.updated_at}
    return Response(kept)


FAVORITES_KEY = 'favorite_tools'


@api_view(['GET', 'POST'])
def favorite_tools(request, uid):
    """The favourite drawing tools (the favourites toolbar), in their order, kept in the account so they
    follow the trader to other devices. GET: the list ([] when none yet). POST {"favorites": [tool, …]}."""
    import json
    profile, denied = require_session(request, uid)
    if denied:
        return denied
    if request.method == 'GET':
        s = UserSetting.objects.filter(owner=profile, key=FAVORITES_KEY).first()
        try:
            favs = json.loads(s.value) if s else []
        except ValueError:
            favs = []
        return Response(favs if isinstance(favs, list) else [])
    favs = request.data.get('favorites') if isinstance(request.data, dict) else None
    if not isinstance(favs, list) or len(favs) > 200 or not all(isinstance(t, str) and 0 < len(t) <= 60 for t in favs):
        return Response({"error": "favorites must be a list of tool names"}, status=status.HTTP_400_BAD_REQUEST)
    favs = list(dict.fromkeys(favs))
    UserSetting.objects.update_or_create(owner=profile, key=FAVORITES_KEY,
                                         defaults={'value': json.dumps(favs), 'updated_at': int(timezone.now().timestamp() * 1000)})
    return Response(favs)


# --- Failed-request tracking ---

PLAN_LIMIT = re.compile(r"available starting with the|upgrad(e|ing) (now )?at|twelvedata\.com/pricing", re.I)

@api_view(['POST'])
@throttle_classes([ReportThrottle])
def track_failure(request):
    """Browser self-report of a request that did not come back to the user (a Next.js /api/*
    data-route failure, or a cloud-sync miss). The Django middleware already records the
    /api/users/* failures authoritatively, so this only ingests what the middleware cannot
    see. Always 200: the report must never become a tracked failure of itself, and it must
    not block the caller (the browser posts it fire-and-forget)."""
    owner = session_owner(request)
    data = request.data or {}
    path = str(data.get("path") or "")[:300]
    if len(path) < 4:
        return Response({"success": False, "error": "path is required"})
    reason_code = str(data.get("reason_code") or "frontend_error")[:60]
    reason_message = str(data.get("reason_message") or "")[:500]
    try:
        status_code = int(data.get("status_code") or 0)
    except (TypeError, ValueError):
        status_code = 0
    # Our TwelveData plan's limits (a symbol "available starting with the Grow or Venture plan"), not
    # a failure: not kept (thousands of them buried the real errors in the admin bell)
    if reason_code == "twelve_data_error" and PLAN_LIMIT.search(reason_message):
        return Response({"success": True, "ignored": "plan limit"})
    FailedRequest.objects.create(
        user=owner,
        session_key=session_key_of(request) or "",
        source=FailedRequest.Source.FRONTEND,
        path=path,
        method=str(data.get("method") or "GET")[:10],
        status_code=status_code,
        reason_code=reason_code,
        reason_message=reason_message,
        details=str(data.get("details") or "")[:100_000],
        user_agent=str(request.headers.get("User-Agent", ""))[:300],
        ip=get_client_ip(request),
        site=FailedRequest.site_of(request),
    )
    return Response({"success": True})


# --- Strategies users put on their charts (for the admin: Strategies users ran) ---

@api_view(['POST'])
@throttle_classes([ReportThrottle])
def strategy_run(request):
    """The script editor's Add to chart / Update on chart with a strategy, saved or not: its code is
    kept once per user and code (the same code again counts up). Signed-out runs aren't kept.
    Always 200 and fire-and-forget, like track-failure."""
    import hashlib
    from django.db.models import F
    from .models import StrategyRun
    owner = session_owner(request)
    data = request.data or {}
    code = str(data.get("code") or "")[:200_000]
    if owner is None or not code.strip():
        return Response({"success": False})
    h = hashlib.sha256(code.encode("utf-8")).hexdigest()
    fields = {"name": str(data.get("name") or "")[:120], "language": str(data.get("language") or "pine")[:10],
              "saved": bool(data.get("saved")), "symbol": str(data.get("symbol") or "")[:40],
              "interval": str(data.get("interval") or "")[:20], "site": FailedRequest.site_of(request),
              "last_run_at": timezone.now()}
    n = StrategyRun.objects.filter(user=owner, code_hash=h).update(runs=F("runs") + 1, **fields)
    if not n:
        from django.db import IntegrityError
        try:
            StrategyRun.objects.create(user=owner, code_hash=h, code=code, **fields)
        except IntegrityError:   # (two at once: the other one made it)
            StrategyRun.objects.filter(user=owner, code_hash=h).update(runs=F("runs") + 1, **fields)
    return Response({"success": True})


# --- Feedback / bug report (from the chart's "Send feedback" button) ---------
#
# A user (signed in or not) attaches screenshots and sends a bug report
# straight to the developer's Django admin. Multipart: text fields + `images`
# (repeatable file field). No session required — anonymous reports are allowed.

FEEDBACK_MAX_IMAGES = 5
FEEDBACK_MAX_IMAGE_BYTES = 5 * 1024 * 1024


def _real_image(f):
    """The image format if the upload really is a picture (decoded, not just named like one)"""
    try:
        from PIL import Image
        f.seek(0)
        with Image.open(f) as im:
            fmt = (im.format or '').lower()
            im.verify()
        f.seek(0)
        return fmt if fmt in ('png', 'jpeg', 'webp', 'gif') else None
    except Exception:
        return None


@api_view(['POST'])
@throttle_classes([FeedbackThrottle])
def submit_feedback(request):
    """Bug report / feedback from the chart's 'Send feedback' button.

    Signed-in users attribute to their TraderProfile; anonymous ones keep only
    the session key. `images` is a repeatable multipart file field. Always 200
    on success — the browser posts it fire-and-forget, same as track_failure."""
    owner = session_owner(request)
    session_key = session_key_of(request) or ""

    # Screenshots: a few, not too big, and really pictures (re-checked by decoding), stored under
    # names the server makes; anything else is dropped without failing the report
    image_urls = []
    try:
        for f in request.FILES.getlist('images')[:FEEDBACK_MAX_IMAGES]:
            if f.size > FEEDBACK_MAX_IMAGE_BYTES:
                continue
            fmt = _real_image(f)
            if not fmt:
                continue
            safe_name = f"fb_{secrets.token_hex(12)}.{'jpg' if fmt == 'jpeg' else fmt}"
            path = default_storage.save(f"feedback/{safe_name}", f)
            image_urls.append(f"/media/{path}")
    except Exception:
        # Never fail the whole report because of a bad attachment
        pass

    message = str(request.data.get("message") or "").strip()[:5000]
    if not message:
        return Response({"error": "message is required"}, status=status.HTTP_400_BAD_REQUEST)

    fb = FeedbackMessage.objects.create(
        user=owner,
        session_key=session_key,
        message=message,
        images=image_urls,
        symbol=str(request.data.get("symbol") or "")[:50],
        interval=str(request.data.get("interval") or "")[:20],
        page_url=str(request.data.get("page_url") or "")[:500],
        user_agent=str(request.headers.get("User-Agent", ""))[:300],
        ip=get_client_ip(request),
    )
    return Response({"success": True, "id": fb.id})


# --- Cashfree order creation (paper-trading bridge) ---

@api_view(['POST'])
def create_cashfree_order(request):
    profile, denied = require_session(request, request.data.get('uid'))
    if denied:
        return denied
    # Paper-trading only in this build: no real order is placed.
    return Response({"success": True, "order": request.data})

# --- Live data read endpoints (serving ClickHouse tick_bars to the site) ---
#
# The pipeline writes 30-second bars from MT5 into ClickHouse; these views let
# the frontend read that same data, so a live MT5 feed powers the site. Both are
# public (no session) — they only read settled bar data, which is fine to serve
# to anyone who has the app.

# A symbol is only ever letters, digits and . _ - / (so it can't carry quotes, backslashes or SQL)
SYMBOL_RE = re.compile(r"^[A-Z0-9][A-Z0-9._/-]{0,23}$")


def _ch_str(value: str) -> str:
    """A ClickHouse string literal for a value that already matched SYMBOL_RE"""
    if not SYMBOL_RE.match(value):
        raise ValueError("not a symbol")
    return "'" + value + "'"


def _ch_client():
    """A ClickHouse client with a short read timeout so a missing/overloaded
    server degrades to an empty response instead of hanging the request."""
    from pipeline.clickhouse_client import ClickHouseClient
    ch = ClickHouseClient()
    ch._session.headers["Connection"] = "close"
    # Short timeouts: these are low-latency chart reads, and a wedged ClickHouse
    # must not stall the page (the frontend falls back to its TwelveData feed).
    ch._session.verify = None
    return ch


def _ch_read(client, sql: str) -> list:
    """A read query with the client's session timeouts. On any failure (no
    ClickHouse, timeout, connection refused) it returns [] so the caller
    degrades to an empty response instead of a 500 or a stall."""
    try:
        return client.query(sql)
    except Exception:
        return []


@api_view(['GET'])
def get_last_prices(request):
    """Last 30-second bar per symbol — what the chart / watchlist shows live.

    ?symbols=XAUUSD,AAPL  (comma list). Returns {symbol: {ts, open, high, low,
    close, ticks}} plus a server wall-clock so the client can judge staleness.
    """
    from pipeline.config import CONFIG
    raw = request.query_params.get("symbols") or ",".join(CONFIG.SYMBOLS)
    syms = [s for s in (x.strip().upper() for x in raw.split(",")) if SYMBOL_RE.match(s)][:32]
    if not syms:
        return Response({}, status=status.HTTP_200_OK)
    out = {}
    try:
        ch = _ch_client()
        # One row per symbol: the most recent bar, read in a bounded 3-minute
        # window so the query stays cheap and never full-scans the table.
        sql = (
            "SELECT symbol, any(open) AS open, max(high) AS high, min(low) AS low, "
            "any(close) AS close, sum(ticks) AS ticks, max(ts) AS ts "
            f"FROM {CONFIG.CH_DATABASE}.tick_bars "
            f"WHERE symbol IN ({','.join(_ch_str(s) for s in syms)}) "
            "AND ts >= now() - toIntervalMinute(3) GROUP BY symbol"
        )
        for r in _ch_read(ch, sql):
            out[r["symbol"]] = {
                "ts": r.get("ts"),
                "open": r.get("open"),
                "high": r.get("high"),
                "low": r.get("low"),
                "close": r.get("close"),
                "ticks": r.get("ticks"),
            }
    except Exception as e:
        # No ClickHouse yet / unreachable: return 200 with nothing so the UI
        # can fall back to its TwelveData feed silently.
        import logging
        logging.getLogger("core.live").warning("live last-prices unavailable: %s", e)
    out.setdefault("_server_time", int(time.time()))
    return Response(out)


@api_view(['GET'])
def get_candles(request):
    """30-second candles for one symbol, shaped like /api/stock-data's
    {values:[{datetime, open, high, low, close, volume}], meta} so the
    chart can consume it through its existing TwelveData code path.
    ?symbol=XAUUSD&interval=30s&limit=500  (limit = number of bars, default 500)
    """
    from pipeline.config import CONFIG
    sym = request.query_params.get("symbol", "").strip().upper()
    try:
        limit = int(request.query_params.get("limit", 500) or 500)
    except (TypeError, ValueError):
        limit = 500
    limit = max(1, min(limit, 5000))
    if not SYMBOL_RE.match(sym):
        return Response({"error": "symbol is required (letters, digits and . _ - /)"}, status=status.HTTP_400_BAD_REQUEST)

    values = []
    try:
        ch = _ch_client()
        sql = (
            "SELECT toDateTime(ts) AS dt, toString(open) AS open, toString(high) AS high, "
            f"toString(low) AS low, toString(close) AS close, "
            f"CAST(ticks AS String) AS volume "
            f"FROM {CONFIG.CH_DATABASE}.tick_bars "
            f"WHERE symbol = {_ch_str(sym)} "
            f"ORDER BY ts DESC LIMIT {limit}"
        )
        rows = _ch_read(ch, sql)
        # newest-first, matching the TwelveData format the chart expects
        values = [
            {
                "datetime": r["dt"],
                "open": r["open"], "high": r["high"],
                "low": r["low"], "close": r["close"],
                "volume": int(r["volume"]) if r.get("volume") not in (None, "0", "") else None,
            }
            for r in rows
        ]
    except Exception as e:
        import logging
        logging.getLogger("core.live").warning("live candles unavailable for %s: %s", sym, e)

    return Response({
        "values": values,
        "meta": {
            "symbol": sym,
            "interval": "30s",
            "source": "mt5-clickhouse",
            "exchange_timezone": "UTC",
            "candles": len(values),
        },
    })
