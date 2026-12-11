"""A trading game's camera (restrict.camera): the player's camera is on for the whole game.

The player's browser (components/games/GameCamera.tsx) watches it: switched off or covered for 10 s
-> disqualified; the AI (an object detector run in the browser) seeing another person, or a phone, in
an individual game -> disqualified (restrict.camera_ai); nobody in view, or the camera moved / fell
-> a flag with a snapshot for the organiser to look at (they decide: they can disqualify from the
players list). Its latest frame (small, about one a second) comes here for the organiser and, if the
organiser lets them (camera_share), the other players. If the organiser records (camera_record), the
video comes in 15-second pieces, kept with the game, for the organiser only.

Files: <COLLAB_FILES_ROOT>/../games/<game id>/<player uid>/ (snapshots, video pieces), deleted with
the game or the player.
"""
import base64
import os
import re
import shutil
import time

from django.conf import settings
from django.http import FileResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .games import _game_and_member, display_name, is_player, perms_of

FRAMES = {}                        # (game id, uid) -> (time, jpeg bytes): the latest frame of each camera
FRAME_MAX = 80 * 1024
SNAP_MAX = 300 * 1024
CLIP_MAX = 4 * 1024 * 1024
MAX_FLAGS = 60
DQ = {
    'off': 'Camera switched off or blocked',
    'blocked': 'Camera switched off or blocked',
    'people': 'Another person on camera (individual game)',
    'phone': 'A phone or other device on camera (individual game)',
}
FLAGS = {'unusual', 'away', 'moved'}


def _root():
    base = getattr(settings, 'COLLAB_FILES_ROOT', None) or os.path.join(settings.BASE_DIR, 'private_uploads', 'collab')
    return os.path.join(os.path.dirname(os.path.normpath(base)), 'games')


def _dir(game, uid, make=False):
    safe = re.sub(r'[^A-Za-z0-9_-]', '', uid)[:64] or 'x'
    d = os.path.join(_root(), str(game.id), safe)
    if make:
        os.makedirs(d, exist_ok=True)
    return d


def delete_game_files(game):
    shutil.rmtree(os.path.join(_root(), str(game.id)), ignore_errors=True)
    for k in [k for k in list(FRAMES) if k[0] == game.id]:
        FRAMES.pop(k, None)


def delete_member_files(game, member):
    shutil.rmtree(_dir(game, member.profile.uid), ignore_errors=True)
    FRAMES.pop((game.id, member.profile.uid), None)


def _jpeg(b64, top):
    """A data: URL or base64 JPEG -> bytes (None if it isn't one or is too big)"""
    if not isinstance(b64, str):
        return None
    b64 = b64.split(',', 1)[-1]
    if len(b64) > top * 4 // 3 + 16:
        return None
    try:
        raw = base64.b64decode(b64, validate=True)
    except Exception:
        return None
    return raw if raw[:3] == b'\xff\xd8\xff' else None


def _cam_game(request, uid, token):
    me, game, mine, err = _game_and_member(request, uid, token)
    if err:
        return None, None, None, err
    if not (game.restrict or {}).get('camera'):
        return None, None, None, Response({'error': "This game doesn't use the camera"}, status=status.HTTP_400_BAD_REQUEST)
    return me, game, mine, None


@api_view(['POST'])
def game_cam(request, uid, token):
    """{frame?: jpeg, event?: {kind, detail?}, snapshot?: jpeg, on?: bool}: a player's camera"""
    me, game, mine, err = _cam_game(request, uid, token)
    if err:
        return err
    if not is_player(mine) or game.status != 'running' or mine.done:
        return Response({'ok': False})
    r = game.restrict or {}
    now = time.time()
    frame = _jpeg(request.data.get('frame'), FRAME_MAX)
    if frame:
        FRAMES[(game.id, me.uid)] = (now, frame)
    cam = mine.camera if isinstance(mine.camera, dict) else {}
    cam['seen'] = int(now)
    cam['on'] = request.data.get('on') is not False
    ev = request.data.get('event') if isinstance(request.data.get('event'), dict) else None
    changed = ['camera']
    if ev and (ev.get('kind') in DQ or ev.get('kind') in FLAGS):
        kind = ev['kind']
        snap = _jpeg(request.data.get('snapshot'), SNAP_MAX)
        name = None
        if snap:
            name = f"snap-{int(now * 1000)}-{kind}.jpg"
            with open(os.path.join(_dir(game, me.uid, make=True), name), 'wb') as f:
                f.write(snap)
        flags = cam.get('flags') if isinstance(cam.get('flags'), list) else []
        flags.append({'kind': kind, 'detail': str(ev.get('detail') or '')[:120], 't': int(now), 'snap': name})
        cam['flags'] = flags[-MAX_FLAGS:]
        # (another person / a phone counts only in an individual game, and only with the AI on)
        if kind in DQ and not mine.disqualified:
            if kind in ('off', 'blocked') or (r.get('camera_ai') and game.mode == 'individual'):
                mine.disqualified, mine.done = DQ[kind], True
                changed += ['disqualified', 'done']
    mine.camera = cam
    mine.save(update_fields=changed)
    return Response({'ok': True, 'disqualified': mine.disqualified})


@api_view(['GET'])
def game_cams(request, uid, token):
    """Everyone's latest camera frame (the organiser; players if the organiser lets them), with the
    camera's flags for the organiser"""
    me, game, mine, err = _cam_game(request, uid, token)
    if err:
        return err
    manage = perms_of(mine)['manage'] or game.owner_id == me.id
    if not manage and not (mine and (game.restrict or {}).get('camera_share')):
        return Response({'error': "The organiser doesn't share the cameras"}, status=status.HTTP_403_FORBIDDEN)
    now = time.time()
    out = []
    for m in game.members.select_related('profile'):
        if not is_player(m):
            continue
        u = m.profile.uid
        f = FRAMES.get((game.id, u))
        row = {'uid': u, 'name': display_name(m.profile), 'team': m.team,
               'frame': ('data:image/jpeg;base64,' + base64.b64encode(f[1]).decode()) if f and now - f[0] < 30 else None,
               'age': round(now - f[0], 1) if f else None}
        if manage:
            cam = m.camera if isinstance(m.camera, dict) else {}
            row.update({'flags': cam.get('flags') or [], 'on': cam.get('on'), 'seen': cam.get('seen'),
                        'disqualified': m.disqualified, 'done': m.done})
        out.append(row)
    return Response({'cameras': out, 'record': bool((game.restrict or {}).get('camera_record'))})


@api_view(['POST'])
def game_clip(request, uid, token):
    """?seq=N, the body a 15-second piece of the camera's video (WebM): kept for the organiser"""
    raw = request.body   # (read before anything parses it)
    me, game, mine, err = _cam_game(request, uid, token)
    if err:
        return err
    if not (game.restrict or {}).get('camera_record') or not is_player(mine):
        return Response({'error': "This game isn't recorded"}, status=status.HTTP_400_BAD_REQUEST)
    if not raw or len(raw) > CLIP_MAX:
        return Response({'error': 'Not a video piece'}, status=status.HTTP_400_BAD_REQUEST)
    try:
        seq = max(0, min(int(request.GET.get('seq', '0')), 99999))
    except ValueError:
        seq = 0
    session = re.sub(r'[^0-9]', '', request.GET.get('session', ''))[:16] or '0'
    with open(os.path.join(_dir(game, me.uid, make=True), f"clip-{session}-{seq:05d}.webm"), 'wb') as f:
        f.write(raw)
    return Response({'ok': True})


@api_view(['GET'])
def game_recordings(request, uid, token):
    """The organiser: ?member=uid -> that player's snapshots and video pieces; &name= -> one file"""
    me, game, mine, err = _game_and_member(request, uid, token)
    if err:
        return err
    if not (perms_of(mine)['manage'] or game.owner_id == me.id):
        return Response({'error': 'Only the organiser can see the recordings'}, status=status.HTTP_403_FORBIDDEN)
    member = str(request.GET.get('member') or '')
    d = _dir(game, member)
    name = request.GET.get('name')
    if name:
        if not re.fullmatch(r'(snap|clip)-[0-9a-z-]+\.(jpg|webm)', name) or not os.path.isfile(os.path.join(d, name)):
            return Response({'error': 'Not found'}, status=status.HTTP_404_NOT_FOUND)
        return FileResponse(open(os.path.join(d, name), 'rb'), content_type='image/jpeg' if name.endswith('.jpg') else 'video/webm')
    files = sorted(os.listdir(d)) if os.path.isdir(d) else []
    return Response({'files': [{'name': f, 'size': os.path.getsize(os.path.join(d, f))} for f in files]})
