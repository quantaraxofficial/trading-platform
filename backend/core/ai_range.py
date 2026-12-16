"""AI range (TradingView's "AI range" tool): the trader picks a stretch of the chart (two clicks, or by
voice: "analyse from Monday 9am to now"); the site measures it (the move, the high and low and when,
volatility, the structure) and the AI writes what happened in it from those figures and its candles.

POST ai/range/<uid>/  {symbol, interval, from, to, question, facts: {...}, bars: [[t, o, h, l, c, v?], ...] (at most 240),
                       events: [the economic calendar's events in the range], earlier: [{question, answer}] (follow-ups)}
  -> {"summary", "points": [..], "bias": "bullish|bearish|neutral", "levels": [{"price", "label"}], "provider"}
The AI is the voice assistant's (core/voice: Groq, then Gemini). It only describes the candles it's
given; it never invents prices or news.
"""
import json
import logging
import time

from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .auth import require_session
from .voice import ProviderError, _complete, _parse, _providers

MAX_BARS = 240
MIN_GAP_S = 4.0
_last: dict = {}

PROMPT = """You are a trading analyst inside a charting site. The trader selected a range of candles on their chart
and asks a question about it. You get their question, the site's measured facts, the candles (time UTC, open, high, low,
close, volume), the economic calendar's events inside the range (the only news you know: if there are none, say the
calendar shows none and the move came from the market itself; never invent news, headlines or reasons), and earlier
questions about this range. Write ONLY from these: never invent prices, never give financial advice or tell them to buy or sell.
"Explain this price move": what happened and how (legs, pace, where it turned). "Find events behind this move": tie the
calendar's events to the candles at their times (a spike at the release, a trend after it), or say none. "Analyze
technicals in this area": structure (highs / lows, breaks), support / resistance, momentum, volume, patterns.
Answer in JSON: {"summary": "the answer, 3-6 sentences",
"points": ["4-7 short bullet facts with prices and times from the data"],
"bias": "bullish" | "bearish" | "neutral" (how the range ended, not a prediction),
"levels": [{"price": number, "label": "short why (e.g. range high, rejection, breakout level)"}] (2-5 levels taken from the candles)}
Prices with the symbol's own decimals. Times as given (UTC)."""


def _num(v):
    try:
        f = float(v)
        return f if f == f and abs(f) < 1e12 else None
    except (TypeError, ValueError):
        return None


@api_view(["POST"])
def ai_range(request, uid):
    me, denied = require_session(request, uid)
    if denied:
        return denied
    now = time.time()
    if now - _last.get(me.pk, 0) < MIN_GAP_S:
        return Response({"error": "One range at a time: try again in a few seconds"}, status=status.HTTP_429_TOO_MANY_REQUESTS)
    _last[me.pk] = now
    body = request.data or {}
    bars = []
    for b in (body.get("bars") or [])[:MAX_BARS]:
        if isinstance(b, (list, tuple)) and len(b) >= 5:
            row = [_num(x) for x in b[:6]]
            if all(x is not None for x in row[:5]):
                bars.append(row)
    if len(bars) < 3:
        return Response({"error": "Pick a range with at least 3 candles"}, status=status.HTTP_400_BAD_REQUEST)
    facts = body.get("facts") if isinstance(body.get("facts"), dict) else {}
    events = [e for e in (body.get("events") or [])[:30] if isinstance(e, dict)]
    earlier = [{"question": str(e.get("question", ""))[:200], "answer": str(e.get("answer", ""))[:800]} for e in (body.get("earlier") or [])[:3] if isinstance(e, dict)]
    ctx = {"question": str(body.get("question") or "Explain this price move")[:300], "events": events, "earlier": earlier,
           "symbol": str(body.get("symbol") or "")[:30], "interval": str(body.get("interval") or "")[:12],
           "from_utc": str(body.get("from_utc") or "")[:25], "to_utc": str(body.get("to_utc") or "")[:25],
           "facts": {str(k)[:40]: v for k, v in list(facts.items())[:40]}, "candles": bars}
    providers = _providers()
    if not providers:
        return Response({"error": "The AI isn't set up on this server"}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
    messages = [{"role": "system", "content": PROMPT}, {"role": "user", "content": json.dumps(ctx, separators=(",", ":"))}]
    busy = False
    why = []
    for name, url, key, model in providers:
        try:
            out = _parse(_complete(url, key, model, messages))
        except ProviderError as e:
            busy = busy or e.busy
            why.append(f"{name}: {e}")
            continue
        levels = []
        for lv in (out.get("levels") or [])[:6]:
            p = _num(lv.get("price")) if isinstance(lv, dict) else None
            if p is not None:
                levels.append({"price": p, "label": str(lv.get("label") or "")[:60]})
        bias = str(out.get("bias") or "neutral").lower()
        return Response({
            "summary": str(out.get("summary") or out.get("reply") or "")[:1200],
            "points": [str(x)[:200] for x in (out.get("points") or []) if x][:8],
            "bias": bias if bias in ("bullish", "bearish", "neutral") else "neutral",
            "levels": levels, "provider": name,
        })
    logging.getLogger("core.ai_range").warning("AI range failed: %s", "; ".join(why))
    return Response({"error": "The AI is busy: try again in a minute" if busy else "The AI couldn't answer just now",
                     "failure_details": "; ".join(why)}, status=status.HTTP_503_SERVICE_UNAVAILABLE)
