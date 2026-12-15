"""One backend, two sites with separate accounts (TraderProfile.site: 'tradepilot' or 'veloris').
People only meet people of their own site: search, profiles, follows, posts, scripts, collabs, chats,
games, copy channels and the leaderboard all stay within it.

site_of(request, me): the site asking — the signed-in account's, else the page's (its Origin / Referer
host: VELORIS_HOSTS are VelorisCharts', every other host TradePilot's)."""
from urllib.parse import urlparse

from django.conf import settings

SITES = ('tradepilot', 'veloris')


def site_of(request=None, me=None):
    if me is not None and getattr(me, 'site', None) in SITES:
        return me.site
    if request is not None:
        hosts = getattr(settings, 'VELORIS_HOSTS', [])
        for h in (request.headers.get('Origin'), request.headers.get('Referer')):
            host = urlparse(h).hostname if h else None
            if host:
                return 'veloris' if host in hosts else 'tradepilot'
        if (request.get_host().split(':')[0]) in hosts:
            return 'veloris'
    return 'tradepilot'


def same_site(a, b):
    """Two accounts of the same site (either missing: no)"""
    return bool(a and b and getattr(a, 'site', 'tradepilot') == getattr(b, 'site', 'tradepilot'))


NAMES = {'tradepilot': 'Charts', 'veloris': 'VelorisCharts'}   # (TradePilot's site is brandless)


def site_name(profile=None, site=None):
    """The name to show someone: their site's (messages, Discord / Telegram posts, labels)"""
    return NAMES.get(site or getattr(profile, 'site', None) or 'tradepilot', 'Charts')


def admin_site_of(request):
    """The admin a request is on: VelorisCharts' (its own address, VELORIS_ADMIN_HOSTS) or TradePilot's"""
    host = (request.get_host() or '').split(':')[0].lower()
    return 'veloris' if host in getattr(settings, 'VELORIS_ADMIN_HOSTS', []) else 'tradepilot'


def admin_home(request):
    """admin.velorischart.com/ opens the admin; on any other address there's nothing at /"""
    from django.http import HttpResponseNotFound
    from django.shortcuts import redirect
    return redirect('/' + settings.ADMIN_URL) if admin_site_of(request) == 'veloris' else HttpResponseNotFound()


# ---- VelorisCharts' admin shows VelorisCharts' data only (lists and reports): set for the request by
# AdminSiteMiddleware; scoped(Model) is Model.objects limited to that site (a model with no link to an
# account, such as the server's own minutes, is shared and stays whole)
import contextvars

ADMIN_SITE = contextvars.ContextVar('admin_site', default=None)
_PREFERRED = ('profile', 'owner', 'user', 'author', 'recipient', 'subscriber', 'follower', 'created_by')
_paths: dict = {}


def site_path(model):
    """The lookup to an object's site ('site', 'owner__site'…) or None"""
    if model in _paths:
        return _paths[model]
    from .models import TraderProfile
    names = {f.name for f in model._meta.get_fields()}
    path = None
    if 'site' in names and model._meta.get_field('site').concrete:
        path = 'site'
    else:
        fks = [f.name for f in model._meta.get_fields() if f.concrete and f.is_relation and f.related_model is TraderProfile]
        fks.sort(key=lambda n: _PREFERRED.index(n) if n in _PREFERRED else 99)
        if fks:
            path = f'{fks[0]}__site'
    _paths[model] = path
    return path


def scope(qs, site=None):
    """A queryset limited to the admin's site (VelorisCharts' admin); rows with no account (a contact
    message sent signed out) stay"""
    from django.db.models import Q
    site = site or ADMIN_SITE.get()
    path = site_path(qs.model) if site else None
    if not path:
        return qs
    if path == 'site':
        return qs.filter(site=site)
    fk = path[:-len('__site')]
    return qs.filter(Q(**{path: site}) | Q(**{f'{fk}__isnull': True})) if qs.model._meta.get_field(fk).null else qs.filter(**{path: site})


def scoped(model):
    return scope(model.objects.all())


class AdminSiteMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        on = request.path.startswith('/' + getattr(settings, 'ADMIN_URL', 'admin/').lstrip('/')) and admin_site_of(request) == 'veloris'
        token = ADMIN_SITE.set('veloris' if on else None)
        try:
            return self.get_response(request)
        finally:
            ADMIN_SITE.reset(token)
