"""Analytics: strategy backtests saved from the chart's Strategy Tester, backtest sessions (bar
replays you come back to, with their own account), and your journal for each trade (paper, MT5,
backtest or session). The statistics themselves are worked out in the browser from the
trades (paper trading's own, the linked MT5 account's closed trades — broker_mt5.mt5_history —
and these saved backtests), so the same numbers show wherever the trades come from.
"""
import calendar
import json
from datetime import datetime, timedelta, timezone as dt_timezone

from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .auth import require_session
from .models import BacktestRun, ReplaySession, SavedReplay, SessionRecording, TradeJournal

MAX_TRADES = 20000
TRADE_FIELDS = {   # what's kept of each backtest trade (the report's own names)
    "type": str, "entryTime": float, "entryPrice": float, "exitTime": float, "exitPrice": float, "qty": float,
    "netPnl": float, "commission": float, "favorableExcursion": float, "adverseExcursion": float,
    "entrySignal": str, "exitSignal": str,
}
SOURCES = ("paper", "mt5", "backtest", "session", "account")   # (account: a connected account, core/stats_accounts.py)
TEXT_FIELDS = ("pre_trade", "post_trade", "emotions", "lessons", "rr_notes")
CHECKS = ("followed_plan", "proper_risk", "good_entry", "patient_exit")


def _clean_trade(t):
    if not isinstance(t, dict):
        return None
    out = {}
    for k, kind in TRADE_FIELDS.items():
        v = t.get(k)
        if v is None:
            continue
        try:
            out[k] = str(v)[:60] if kind is str else float(v)
        except (TypeError, ValueError):
            return None
    if out.get("type") not in ("Long", "Short") or "entryTime" not in out or "netPnl" not in out:
        return None
    return out


def published_as(r):
    """'public' / 'private' if the backtest's strategy is published (core/social.py) by its author, else ''"""
    from .models import PublishedScript
    p = PublishedScript.objects.filter(owner_id=r.owner_id, name__iexact=(r.script or '').strip()).only('visibility').first()
    return p.visibility if p else ''


def _run_json(r, with_trades=False):
    d = {"published": published_as(r), "id": r.id, "name": r.name, "script": r.script, "language": r.language, "symbol": r.symbol, "timeframe": r.timeframe,
         "initial_capital": r.initial_capital, "net_profit": r.net_profit, "trade_count": r.trade_count,
         "period_from": r.period_from, "period_to": r.period_to, "notes": r.notes, "on_leaderboard": r.on_leaderboard,
         "created_at": int(r.created_at.timestamp() * 1000)}
    if with_trades:
        d["trades"] = r.trades
    return d


@api_view(['GET', 'POST'])
def backtests(request, uid):
    """GET: your saved backtests (without their trades). POST {name, script, language, symbol,
    timeframe, initial_capital, trades}: saves one (its closed trades)."""
    me, denied = require_session(request, uid)
    if denied:
        return denied
    if request.method == 'GET':
        return Response({"backtests": [_run_json(r) for r in BacktestRun.objects.filter(owner=me)]})
    d = request.data
    raw = d.get('trades')
    if not isinstance(raw, list) or not raw:
        return Response({"error": "This backtest has no closed trades to save"}, status=status.HTTP_400_BAD_REQUEST)
    if len(raw) > MAX_TRADES:
        return Response({"error": f"At most {MAX_TRADES} trades can be saved"}, status=status.HTTP_400_BAD_REQUEST)
    trades = [t for t in (_clean_trade(t) for t in raw) if t]
    if not trades:
        return Response({"error": "The trades aren't readable"}, status=status.HTTP_400_BAD_REQUEST)
    try:
        capital = float(d.get('initial_capital') or 0)
    except (TypeError, ValueError):
        capital = 0.0
    times = [t["entryTime"] for t in trades] + [t["exitTime"] for t in trades if "exitTime" in t]
    ms = lambda v: int(v * 1000) if v < 1e11 else int(v)
    r = BacktestRun.objects.create(
        owner=me, name=str(d.get('name') or d.get('script') or 'Backtest')[:120], script=str(d.get('script') or '')[:120],
        language=str(d.get('language') or 'pine')[:10], symbol=str(d.get('symbol') or '')[:40], timeframe=str(d.get('timeframe') or '')[:20],
        initial_capital=capital, net_profit=round(sum(t["netPnl"] for t in trades), 2), trade_count=len(trades),
        period_from=ms(min(times)), period_to=ms(max(times)), trades=trades,
    )
    return Response({"backtest": _run_json(r)}, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
def backtest(request, uid, bid):
    """GET: one saved backtest with its trades. PATCH {name?, notes?, on_leaderboard?}. DELETE: removes it (and its trades' journals)."""
    me, denied = require_session(request, uid)
    if denied:
        return denied
    r = BacktestRun.objects.filter(owner=me, id=bid).first()
    if not r:
        return Response({"error": "That backtest isn't there any more"}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'DELETE':
        TradeJournal.objects.filter(owner=me, source='backtest', trade_key__startswith=f"{r.id}:").delete()
        r.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    if request.method == 'PATCH':
        if 'name' in request.data:
            r.name = str(request.data.get('name') or r.name)[:120]
        if 'notes' in request.data:
            r.notes = str(request.data.get('notes') or '')[:5000]
        if 'on_leaderboard' in request.data:
            on = bool(request.data.get('on_leaderboard'))
            if on and not published_as(r):
                return Response({"error": "Publish the strategy first (privately or publicly) to put its backtests on the leaderboard"},
                                status=status.HTTP_400_BAD_REQUEST)
            r.on_leaderboard = on
        r.save(update_fields=['name', 'notes', 'on_leaderboard'])
    return Response({"backtest": _run_json(r, with_trades=True)})


def _journal_json(j):
    return {"source": j.source, "trade_key": j.trade_key, "symbol": j.symbol, **{f: getattr(j, f) for f in TEXT_FIELDS},
            "tags": j.tags, "checklist": j.checklist, "rating": j.rating, "updated_at": int(j.updated_at.timestamp() * 1000)}


@api_view(['GET', 'PUT', 'DELETE'])
def journal(request, uid):
    """GET ?source=: your journal entries (of one source, or all). PUT {source, trade_key, symbol?,
    pre_trade?, post_trade?, emotions?, lessons?, rr_notes?, tags?, checklist?, rating?}: saves one
    trade's entry. DELETE ?source=&trade_key=: clears it."""
    me, denied = require_session(request, uid)
    if denied:
        return denied
    if request.method == 'GET':
        qs = TradeJournal.objects.filter(owner=me)
        src = request.query_params.get('source')
        if src:
            qs = qs.filter(source=src)
        return Response({"entries": [_journal_json(j) for j in qs]})
    params = request.query_params if request.method == 'DELETE' else request.data
    source, key = str(params.get('source') or ''), str(params.get('trade_key') or '')[:120]
    if source not in SOURCES or not key:
        return Response({"error": "Which trade?"}, status=status.HTTP_400_BAD_REQUEST)
    if request.method == 'DELETE':
        TradeJournal.objects.filter(owner=me, source=source, trade_key=key).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    d = request.data
    fields = {f: str(d.get(f) or '')[:5000] for f in TEXT_FIELDS if f in d}
    if 'symbol' in d:
        fields['symbol'] = str(d.get('symbol') or '')[:40]
    if 'tags' in d:
        tags = d.get('tags') if isinstance(d.get('tags'), list) else []
        fields['tags'] = list(dict.fromkeys(str(t).strip()[:30] for t in tags if str(t).strip()))[:20]
    if 'checklist' in d:
        c = d.get('checklist') if isinstance(d.get('checklist'), dict) else {}
        fields['checklist'] = {k: c.get(k) is True for k in CHECKS}
    if 'rating' in d:
        try:
            r = int(d.get('rating')) if d.get('rating') not in (None, '') else None
        except (TypeError, ValueError):
            r = None
        fields['rating'] = min(max(r, 1), 10) if r is not None else None
    j, _ = TradeJournal.objects.update_or_create(owner=me, source=source, trade_key=key, defaults=fields)
    return Response({"entry": _journal_json(j)})


# ---------- backtest sessions ----------

MAX_STATE_BYTES = 3_000_000   # a session's account + book


def _session_json(r, full=False):
    trades = [t for t in ((r.book or {}).get("trades") or []) if isinstance(t, dict)]
    closed = [t for t in trades if t.get("exitTime") is not None]
    d = {"id": r.id, "name": r.name, "symbol": r.symbol, "interval": r.interval, "interval_label": r.interval_label,
         "start_time": r.start_time, "current_time": r.current_time, "visible_bars": r.visible_bars,
         "length": {"value": r.length_value, "unit": r.length_unit} if r.length_value else None, "end_time": r.end_time,
         "initial_balance": r.initial_balance, "balance": (r.account or {}).get("balance", r.initial_balance),
         "trade_count": len(closed), "open_count": len(trades) - len(closed),
         "net_pnl": round(sum(float(t.get("pnl") or 0) for t in closed), 2),
         "wins": sum(1 for t in closed if float(t.get("pnl") or 0) > 0),
         "strategy": r.strategy, "description": r.description, "rules": r.rules, "tags": r.tags, "notes": r.notes,
         "status": r.status, "time_spent": r.time_spent, "on_leaderboard": r.on_leaderboard, "positions_as_orders": r.positions_as_orders,
         "created_at": int(r.created_at.timestamp() * 1000), "updated_at": int(r.updated_at.timestamp() * 1000)}
    if full:
        d.update(account=r.account, book=r.book)
    return d


LENGTH_UNITS = {"hours": 3600, "days": 86400, "weeks": 7 * 86400, "months": None, "years": None}
LENGTH_MAX = {"hours": 24 * 365 * 5, "days": 365 * 30, "weeks": 52 * 30, "months": 12 * 30, "years": 30}


def end_of(start, value, unit):
    """The bar `value` hours / days / weeks / months / years after `start` (seconds, UTC; a month
    later is the same day of the month, or its last day when that month is shorter)"""
    if unit == "until":
        return value
    if LENGTH_UNITS[unit]:
        return start + value * LENGTH_UNITS[unit]
    d = datetime.fromtimestamp(start, dt_timezone.utc)
    months = value * (12 if unit == "years" else 1)
    y, m = divmod(d.month - 1 + months, 12)
    y, m = d.year + y, m + 1
    day = min(d.day, calendar.monthrange(y, m)[1])
    return int(d.replace(year=y, month=m, day=day).timestamp())


def _str_list(v, n=30, size=200):
    return [str(x).strip()[:size] for x in v if str(x).strip()][:n] if isinstance(v, list) else []


def _apply(r, d, creating=False):
    """Fills a session from a request (what's in it); returns an error message or None"""
    for f, size in (("name", 120), ("strategy", 120), ("interval_label", 20)):
        if f in d:
            setattr(r, f, str(d.get(f) or '')[:size])
    for f in ("description", "notes"):
        if f in d:
            setattr(r, f, str(d.get(f) or '')[:10000])
    if "rules" in d:
        r.rules = _str_list(d.get("rules"))
    if "positions_as_orders" in d:
        r.positions_as_orders = d.get("positions_as_orders") is True
    if "tags" in d:
        r.tags = _str_list(d.get("tags"), 20, 30)
    if creating or "symbol" in d:
        r.symbol = str(d.get("symbol") or '').strip()[:40]
    if creating or "interval" in d:
        r.interval = str(d.get("interval") or '').strip()[:20]
    if not r.symbol or not r.interval:
        return "Pick the symbol and timeframe"
    try:
        if creating or "start_time" in d:
            r.start_time = int(float(d.get("start_time")))
        if creating or "current_time" in d:
            r.current_time = int(float(d.get("current_time", r.start_time)))
        if "visible_bars" in d:
            r.visible_bars = int(d.get("visible_bars")) if d.get("visible_bars") not in (None, '') else None
        if creating or "initial_balance" in d:
            r.initial_balance = float(d.get("initial_balance") or 10000)
        if "add_time_spent" in d:
            r.time_spent += max(0, min(int(float(d.get("add_time_spent") or 0)), 3600))   # one save's worth at most
    except (TypeError, ValueError):
        return "Some of the session's numbers aren't readable"
    if r.start_time <= 0 or r.current_time <= 0:
        return "Pick the date the session starts from"
    if not (0 < r.initial_balance <= 1e12):
        return "The starting balance must be above 0"
    # The length (optional): {"length": {"value": 3, "unit": "months"}} or null to have none
    if "length" in d:
        ln = d.get("length")
        if ln in (None, '', {}):
            r.length_value, r.length_unit = None, ''
        else:
            unit = str((ln or {}).get("unit") or '') if isinstance(ln, dict) else ''
            try:
                value = int(float((ln or {}).get("value")))
            except (TypeError, ValueError, AttributeError):
                return "The backtest length isn't a number"
            if unit == "until":
                # (an end date: value is that moment, unix seconds)
                if value <= r.start_time:
                    return "The end date must be after the start"
            elif unit not in LENGTH_UNITS:
                return "The backtest length is in hours, days, weeks, months or years, or until an end date"
            elif not (1 <= value <= LENGTH_MAX[unit]):
                return f"The backtest length is 1 to {LENGTH_MAX[unit]} {unit}"
            r.length_value, r.length_unit = value, unit
    r.end_time = end_of(r.start_time, r.length_value, r.length_unit) if r.length_value else None
    if "on_leaderboard" in d:
        r.on_leaderboard = bool(d.get("on_leaderboard"))
    if "status" in d:
        if d.get("status") not in dict(ReplaySession.STATUSES):
            return "Status is active, paused or completed"
        r.status = d.get("status")
    if "drawings" in d:
        if not isinstance(d.get("drawings"), list) or len(json.dumps(d.get("drawings"))) > MAX_STATE_BYTES:
            return "The drawings aren't readable"
        r.drawings = d.get("drawings")
    if "account" in d or "book" in d:
        acc, book = d.get("account"), d.get("book")
        if not isinstance(acc, dict) or not isinstance(book, dict):
            return "The session's account isn't readable"
        if len(json.dumps(acc)) + len(json.dumps(book)) > MAX_STATE_BYTES:
            return "This session has grown too large to save"
        r.account, r.book = acc, book
    return None


@api_view(['GET', 'POST'])
def sessions(request, uid):
    """GET: your backtest sessions (without their accounts). POST {name, symbol, interval,
    interval_label?, start_time, initial_balance, strategy?, description?, rules?, tags?}: a new one."""
    me, denied = require_session(request, uid)
    if denied:
        return denied
    if request.method == 'GET':
        return Response({"sessions": [_session_json(r) for r in ReplaySession.objects.filter(owner=me)]})
    r = ReplaySession(owner=me)
    err = _apply(r, request.data, creating=True)
    if err:
        return Response({"error": err}, status=status.HTTP_400_BAD_REQUEST)
    if not r.name:
        r.name = f"{r.symbol} backtest"
    r.save()
    return Response({"session": _session_json(r, full=True)}, status=status.HTTP_201_CREATED)


@api_view(['GET', 'PATCH', 'DELETE'])
def session(request, uid, sid):
    """GET: one session, with its account. PATCH: saves its progress (current_time, interval,
    visible_bars, account + book, add_time_spent, status) or its details. DELETE: removes it."""
    me, denied = require_session(request, uid)
    if denied:
        return denied
    r = ReplaySession.objects.filter(owner=me, id=sid).first()
    if not r:
        return Response({"error": "That backtest session isn't there any more"}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'DELETE':
        TradeJournal.objects.filter(owner=me, source='session', trade_key__startswith=f"{r.id}:").delete()
        r.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    if request.method == 'PATCH':
        err = _apply(r, request.data)
        if err:
            return Response({"error": err}, status=status.HTTP_400_BAD_REQUEST)
        r.save()
    return Response({"session": _session_json(r, full=True)})


@api_view(['GET', 'PUT'])
def session_drawings(request, uid, sid):
    """A backtest session's own drawings (the chart shows these instead of the symbol's while it
    runs). GET: them. PUT {drawings}: replaces them."""
    me, denied = require_session(request, uid)
    if denied:
        return denied
    r = ReplaySession.objects.filter(owner=me, id=sid).first()
    if not r:
        return Response({"error": "That backtest session isn't there any more"}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'PUT':
        drawings = request.data.get('drawings')
        if not isinstance(drawings, list) or len(json.dumps(drawings)) > MAX_STATE_BYTES:
            return Response({"error": "The drawings aren't readable"}, status=status.HTTP_400_BAD_REQUEST)
        r.drawings = drawings
        r.save(update_fields=['drawings', 'updated_at'])
    return Response({"drawings": r.drawings})


# ---------- bar replay's "Save this replay" ----------

def _replay_json(r):
    return {"symbol": r.symbol, "interval": r.interval, "time": r.time, "savedAt": r.saved_at}


@api_view(['GET', 'PUT', 'DELETE'])
def saved_replays(request, uid):
    """GET: your saved replays (one per symbol). PUT {symbol, interval, time, savedAt?}: saves one
    (an older save than the one kept is ignored, so a late upload never undoes a newer one).
    DELETE ?symbol=: forgets it."""
    me, denied = require_session(request, uid)
    if denied:
        return denied
    if request.method == 'GET':
        return Response({"replays": [_replay_json(r) for r in SavedReplay.objects.filter(owner=me)]})
    if request.method == 'DELETE':
        SavedReplay.objects.filter(owner=me, symbol=str(request.query_params.get('symbol') or '')[:40]).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    d = request.data
    symbol, interval = str(d.get('symbol') or '').strip()[:40], str(d.get('interval') or '').strip()[:20]
    try:
        t = int(float(d.get('time')))
        saved_at = int(float(d.get('savedAt') or 0)) or int(timezone.now().timestamp() * 1000)
    except (TypeError, ValueError):
        return Response({"error": "Which bar?"}, status=status.HTTP_400_BAD_REQUEST)
    if not symbol or not interval or t <= 0:
        return Response({"error": "Which symbol, timeframe and bar?"}, status=status.HTTP_400_BAD_REQUEST)
    r = SavedReplay.objects.filter(owner=me, symbol=symbol).first()
    if r and r.saved_at > saved_at:
        return Response({"replay": _replay_json(r)})
    r, _ = SavedReplay.objects.update_or_create(owner=me, symbol=symbol, defaults={"interval": interval, "time": t, "saved_at": saved_at})
    return Response({"replay": _replay_json(r)})


# ---- Session videos (SessionRecording) ----
MAX_PIECE = 4 * 1024 * 1024          # a piece: about 30 s of video
MAX_VIDEO = 2 * 1024 * 1024 * 1024   # a recording stops growing at 2 GB


def _recording_json(v):
    return {"id": v.id, "size": v.size, "seconds": v.seconds, "mime": v.mime,
            "created_at": int(v.created_at.timestamp()), "updated_at": int(v.updated_at.timestamp())}


@api_view(['GET', 'POST'])
def session_recordings(request, uid, sid):
    """GET: the session's videos. POST {mime}: starts a new one (its pieces follow)."""
    me, denied = require_session(request, uid)
    if denied:
        return denied
    r = ReplaySession.objects.filter(owner=me, id=sid).first()
    if not r:
        return Response({"error": "That backtest session isn't there any more"}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'POST':
        from django.core.files.base import ContentFile
        mime = str(request.data.get("mime") or "video/webm")[:60]
        if not mime.startswith("video/"):
            return Response({"error": "Not a video"}, status=status.HTTP_400_BAD_REQUEST)
        v = SessionRecording(session=r, mime=mime)
        v.file.save(f"session{r.id}_{int(timezone.now().timestamp())}.webm", ContentFile(b""), save=False)
        v.save()
        return Response({"recording": _recording_json(v)}, status=status.HTTP_201_CREATED)
    return Response({"recordings": [_recording_json(v) for v in r.recordings.all()]})


@api_view(['POST'])
def session_recording_piece(request, uid, sid, vid):
    """The next piece of a video (the raw bytes, in order: ?seq=n from 0; ?seconds= recorded so far)"""
    me, denied = require_session(request, uid)
    if denied:
        return denied
    v = SessionRecording.objects.filter(session__owner=me, session_id=sid, id=vid).first()
    if not v:
        return Response({"error": "That video isn't there"}, status=status.HTTP_404_NOT_FOUND)
    try:
        seq = int(request.query_params.get("seq", "-1"))
    except ValueError:
        seq = -1
    if seq != v.pieces:
        # (a piece sent twice is already in; one ahead of the rest can't go in yet)
        return Response({"pieces": v.pieces, "size": v.size}, status=status.HTTP_200_OK if seq < v.pieces else status.HTTP_409_CONFLICT)
    body = request.body
    if not body or len(body) > MAX_PIECE:
        return Response({"error": "A piece is 1 byte to 4 MB"}, status=status.HTTP_400_BAD_REQUEST)
    if v.size + len(body) > MAX_VIDEO:
        return Response({"error": "The video has reached 2 GB"}, status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE)
    with open(v.file.path, "ab") as f:
        f.write(body)
    try:
        v.seconds = max(v.seconds, int(float(request.query_params.get("seconds", "0"))))
    except ValueError:
        pass
    v.size += len(body)
    v.pieces += 1
    v.save(update_fields=["size", "pieces", "seconds", "updated_at"])
    return Response({"pieces": v.pieces, "size": v.size})


@api_view(['GET', 'DELETE'])
def session_recording(request, uid, sid, vid):
    """GET: the video file (a download). DELETE: removes it."""
    me, denied = require_session(request, uid)
    if denied:
        return denied
    v = SessionRecording.objects.filter(session__owner=me, session_id=sid, id=vid).first()
    if not v:
        return Response({"error": "That video isn't there"}, status=status.HTTP_404_NOT_FOUND)
    if request.method == 'DELETE':
        v.file.delete(save=False)
        v.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    return _video_file(v)


def _video_file(v, inline=False):
    from django.http import FileResponse
    name = f"{v.session.name or 'backtest'}-{v.created_at:%Y%m%d-%H%M}.webm".replace("/", "-")
    return FileResponse(open(v.file.path, "rb"), content_type=v.mime, as_attachment=not inline, filename=name)


def staff_recording(request, vid):
    """A session video for staff (the admin's player and its download link): signed in to the admin"""
    from django.http import Http404, HttpResponseForbidden
    if not (request.user.is_authenticated and request.user.is_staff):
        return HttpResponseForbidden("Staff only")
    v = SessionRecording.objects.filter(id=vid).first()
    if not v:
        raise Http404
    return _video_file(v, inline=bool(request.GET.get("inline")))
