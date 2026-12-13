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


NAMES = {'tradepilot': 'TradePilot', 'veloris': 'VelorisCharts'}


def site_name(profile=None, site=None):
    """The name to show someone: their site's (messages, Discord / Telegram posts, labels)"""
    return NAMES.get(site or getattr(profile, 'site', None) or 'tradepilot', 'TradePilot')


def admin_site_of(request):
    """The admin a request is on: VelorisCharts' (its own address, VELORIS_ADMIN_HOSTS) or TradePilot's"""
    host = (request.get_host() or '').split(':')[0].lower()
    return 'veloris' if host in getattr(settings, 'VELORIS_ADMIN_HOSTS', []) else 'tradepilot'


def admin_home(request):
    """admin.velorischart.com/ opens the admin; on any other address there's nothing at /"""
    from django.http import HttpResponseNotFound
    from django.shortcuts import redirect
    return redirect('/' + settings.ADMIN_URL) if admin_site_of(request) == 'veloris' else HttpResponseNotFound()
