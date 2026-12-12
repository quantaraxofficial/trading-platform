"""The site in other languages (the account menu's Language): the browser sends the interface's English
strings, we answer with their translation. Google Cloud Translation does the translating, signed in as
the server's own Google service account (no key to keep); every string is kept (TranslationCache), so
each is paid for once and later visitors get it from the database.

Premium with the extras (urls.py), a signed-in session, at most 200 strings of 500 characters a call,
and at most 200,000 new characters a day per account (cached strings are free)."""
import hashlib
import json
import time
import urllib.request

from django.core.cache import cache
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .auth import require_session
from .models import TranslationCache

LANGS = {"de", "fr", "es", "it", "pl", "tr", "ru", "pt", "id", "ms", "th", "vi", "ja", "ko", "zh-CN", "zh-TW", "ar", "he", "hi"}
MAX_ITEMS, MAX_LEN, DAILY_CHARS = 200, 500, 200_000
_token = {"value": "", "until": 0.0}


def _access_token():
    if _token["until"] > time.time() + 60:
        return _token["value"]
    req = urllib.request.Request("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
                                 headers={"Metadata-Flavor": "Google"})
    with urllib.request.urlopen(req, timeout=5) as r:
        d = json.loads(r.read().decode())
    _token.update(value=d["access_token"], until=time.time() + int(d.get("expires_in", 300)))
    return _token["value"]


def _google(texts, lang):
    body = json.dumps({"q": texts, "target": lang, "source": "en", "format": "text"}).encode()
    req = urllib.request.Request("https://translation.googleapis.com/language/translate/v2", data=body,
                                 headers={"Authorization": f"Bearer {_access_token()}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as r:
        d = json.loads(r.read().decode())
    return [t["translatedText"] for t in d["data"]["translations"]]


def _h(s):
    return hashlib.sha1(s.encode()).hexdigest()


@api_view(["POST"])
def translate(request, uid):
    me, denied = require_session(request, uid)
    if denied:
        return denied
    lang = str(request.data.get("lang") or "")
    if lang not in LANGS:
        return Response({"error": "Unknown language"}, status=status.HTTP_400_BAD_REQUEST)
    texts = [str(t)[:MAX_LEN] for t in (request.data.get("texts") or [])[:MAX_ITEMS] if isinstance(t, str) and t.strip()]
    if not texts:
        return Response({"translations": {}})
    have = {c.src_hash: c.out for c in TranslationCache.objects.filter(lang=lang, src_hash__in=[_h(t) for t in texts])}
    out = {t: have[_h(t)] for t in texts if _h(t) in have}
    missing = list(dict.fromkeys(t for t in texts if t not in out))
    if missing:
        key = f"tr-chars:{me.pk}:{time.strftime('%Y%m%d')}"
        used = cache.get(key, 0)
        n = sum(len(t) for t in missing)
        if used + n > DAILY_CHARS:
            return Response({"translations": out, "error": "Today's translation limit is reached: the rest stays in English until tomorrow"})
        cache.set(key, used + n, 86400)
        try:
            done = []
            for i in range(0, len(missing), 100):
                done += _google(missing[i:i + 100], lang)
        except Exception as e:   # Google unreachable: the page stays in English for now
            return Response({"translations": out, "error": f"Translation unavailable: {type(e).__name__}"}, status=status.HTTP_502_BAD_GATEWAY)
        for src, tr in zip(missing, done):
            out[src] = tr
            TranslationCache.objects.get_or_create(lang=lang, src_hash=_h(src), defaults={"src": src, "out": tr})
    return Response({"translations": out})
