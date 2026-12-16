"""Referral free trials (VelorisCharts): a link /claim/<code> made in admin in someone's name. The page
shows whose link it is; signed in, the visitor claims it once and gets the link's trial (2 months)
of the full plan. People who come to the site directly don't get the premium extras for free."""
from django.db import transaction
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .access import access_of, extend
from .auth import require_session
from .models import ReferralClaim, ReferralLink


def _link(code):
    from django.db.models import Q
    from django.utils import timezone
    return (ReferralLink.objects.filter(code=(code or '').strip().lower(), active=True)
            .filter(Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now())).first())


@api_view(['GET'])
def referral_info(request, code):
    """Whose link it is and how long its trial is (for the claim page, signed out too)"""
    link = _link(code)
    if not link:
        # (an expired or switched-off link says so, and isn't an error: only an unknown code is a 404)
        old = ReferralLink.objects.filter(code=(code or '').strip().lower()).first()
        if old:
            return Response({"valid": False, "expired": True, "name": old.name})
        return Response({"valid": False}, status=status.HTTP_404_NOT_FOUND)
    return Response({"valid": True, "name": link.name, "days": link.trial_days, "site": link.site})


@api_view(['POST'])
def referral_claim(request, uid):
    profile, denied = require_session(request, uid)
    if denied:
        return denied
    link = _link((request.data or {}).get('code'))
    if not link:
        if ReferralLink.objects.filter(code=str((request.data or {}).get('code') or '').strip().lower()).exists():
            return Response({"error": "This trial link has expired."}, status=status.HTTP_410_GONE)
        return Response({"error": "This trial link isn't valid any more."}, status=status.HTTP_404_NOT_FOUND)
    if (profile.site or 'tradepilot') != link.site:
        return Response({"error": "This trial is for another site's accounts."}, status=status.HTTP_403_FORBIDDEN)
    with transaction.atomic():
        if ReferralClaim.objects.select_for_update().filter(profile=profile).exists():
            return Response({"error": "You have already claimed a free trial.", "access": access_of(profile)}, status=status.HTTP_409_CONFLICT)
        sub = extend(profile, days=link.trial_days, note=f"Free trial: referral link {link.code} ({link.name})")
        ReferralClaim.objects.create(link=link, profile=profile, subscription=sub)
    return Response({"ok": True, "access": access_of(profile)})
