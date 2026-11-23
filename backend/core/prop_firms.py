"""Prop firms' challenges (core.models.PropProgram), for the backtest sessions' and the Prop guard's
rule simulation. The data: backend/core/data/prop_firms.json, read from each firm's own pages (its
source and the day it was read are kept per program). Reload after editing the file:
    python manage.py shell -c "from core.prop_firms import load_programs; load_programs()"

GET prop-firms/  -> [{id, firm, program, market, sizes, fees, split, phases, notes, source, checked}]  (public)
"""
import json
from pathlib import Path

from rest_framework.decorators import api_view
from rest_framework.response import Response

DATA = Path(__file__).resolve().parent / "data" / "prop_firms.json"


def load_programs(model=None):
    if model is None:
        from .models import PropProgram as model
    items = json.loads(DATA.read_text(encoding="utf8"))
    keys = []
    for p in items:
        keys.append(p["id"])
        model.objects.update_or_create(key=p["id"], defaults={
            "firm": p["firm"], "program": p["program"], "market": p.get("market", "cfd"), "sizes": p.get("sizes") or [],
            "fees": p.get("fees"), "split": p.get("split"), "phases": p.get("phases") or [], "notes": p.get("notes") or [],
            "source": p.get("source", ""), "checked": p.get("checked"),
        })
    model.objects.exclude(key__in=keys).delete()
    return len(keys)


@api_view(["GET"])
def prop_firms(request):
    from .models import PropProgram
    return Response([{
        "id": p.key, "firm": p.firm, "program": p.program, "market": p.market, "sizes": p.sizes, "fees": p.fees, "split": p.split,
        "phases": p.phases, "notes": p.notes, "source": p.source, "checked": p.checked.isoformat() if p.checked else None,
    } for p in PropProgram.objects.all()])
