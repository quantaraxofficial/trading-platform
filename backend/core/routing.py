from django.urls import path

from .consumers import CollabConsumer, TicksConsumer
from .game_watch import GameWatchConsumer

websocket_urlpatterns = [
    path('ws/collab/<str:token>/', CollabConsumer.as_asgi()),
    path('ws/ticks/<str:symbol>/', TicksConsumer.as_asgi()),
    path('ws/game/<str:token>/', GameWatchConsumer.as_asgi()),
]
