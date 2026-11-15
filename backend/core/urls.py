from django.urls import path
from . import contact, faq, presence, mobile, voice, views, analytics, collab, collab_files, market, turn, econ_calendar, news

urlpatterns = [
    path('sync/', views.sync_user, name='sync_user'),
    path('sign-out/<str:uid>/', views.sign_out, name='sign_out'),
    path('presence/<str:uid>/', presence.ping, name='presence'),
    path('contact/', contact.send, name='contact'),   # the Contact page's form
    path('faq/vote/', faq.vote, name='faq_vote'),   # the Q&A page's "Was this helpful?"
    path('visit/', presence.visit, name='visit'),   # signed-out visitors (Site analytics)
    path('lag/', presence.lag, name='lag'),   # pages that froze in a browser (Site analytics)
    path('calendar/economic/', econ_calendar.economic, name='economic_calendar'),
    path('news/', news.symbol_news, name='symbol_news'),
    # Voice assistant (premium accounts): what's said, answered by an AI (core/voice.py)
    path('voice/ask/<str:uid>/', voice.ask, name='voice_ask'),
    path('user/<str:uid>/', views.get_user_data, name='get_user_data'),
    path('plan/', views.plan, name='plan'),
    path('templates/<str:uid>/', views.manage_templates, name='manage_templates'),
    path('templates/delete/<int:template_id>/', views.delete_template, name='delete_template'),
    path('pinescripts/<str:uid>/', views.manage_pinescripts, name='manage_pinescripts'),
    path('pinescripts/delete/<int:script_id>/', views.delete_pinescript, name='delete_pinescript'),
    path('drawings/<str:uid>/', views.manage_drawings, name='manage_drawings'),
    path('chart_state/<str:uid>/', views.manage_chart_state, name='manage_chart_state'),
    path('settings/<str:uid>/', views.manage_settings, name='manage_settings'),
    path('favorites/<str:uid>/', views.favorite_tools, name='favorite_tools'),
    path('create-order/', views.create_cashfree_order, name='create_cashfree_order'),
    path('telemetry/session/start/<str:uid>/', views.start_backtest_session, name='start_backtest_session'),
    path('telemetry/actions/log/<str:uid>/', views.log_telemetry_actions, name='log_telemetry_actions'),
    path('bot/predict/', views.predict_bot_action, name='predict_bot_action'),
    path('track-failure/', views.track_failure, name='track_failure'),
    path('feedback/', views.submit_feedback, name='submit_feedback'),
    # Live data read endpoints (ClickHouse -> the site)
    path('live/last-prices/', views.get_last_prices, name='live_last_prices'),
    path('live/candles/', market.candles, name='live_candles'),
    path('live/ingest/', market.ingest, name='live_ingest'),
    path('live/ticks/', market.ticks, name='live_ticks'),
    # The mobile terminal (/m, core/mobile.py): its account, orders, positions, history
    path('m/state/<str:uid>/', mobile.state, name='m_state'),
    path('m/order/<str:uid>/', mobile.place, name='m_place'),
    path('m/position/<str:uid>/<int:pid>/modify/', mobile.modify_position, name='m_modify'),
    path('m/position/<str:uid>/<int:pid>/close/', mobile.close_position, name='m_close'),
    path('m/order/<str:uid>/<int:oid>/cancel/', mobile.cancel_order, name='m_cancel'),
    path('m/history/<str:uid>/', mobile.history, name='m_history'),
    path('m/replay/<str:uid>/', mobile.replays, name='m_replays'),
    path('m/replay/<str:uid>/start/', mobile.replay_start, name='m_replay_start'),
    path('m/replay/<str:uid>/<int:rid>/advance/', mobile.replay_advance, name='m_replay_advance'),
    path('m/replay/<str:uid>/<int:rid>/end/', mobile.replay_end, name='m_replay_end'),
    # Analytics (core/analytics.py): saved backtests, backtest sessions, trade journals
    path('analytics/<str:uid>/backtests/', analytics.backtests, name='analytics_backtests'),
    path('analytics/<str:uid>/backtests/<int:bid>/', analytics.backtest, name='analytics_backtest'),
    path('analytics/<str:uid>/journal/', analytics.journal, name='analytics_journal'),
    path('analytics/<str:uid>/sessions/', analytics.sessions, name='analytics_sessions'),
    path('analytics/<str:uid>/replays/', analytics.saved_replays, name='analytics_saved_replays'),
    path('analytics/<str:uid>/sessions/<int:sid>/', analytics.session, name='analytics_session'),
    path('analytics/<str:uid>/sessions/<int:sid>/drawings/', analytics.session_drawings, name='analytics_session_drawings'),
    # Collab charts (the live part is the WebSocket in consumers.py)
    # (before the collab/<uid>/… paths: "preview" would be taken for a uid)
    path('collab/preview/<str:token>/', collab.collab_preview, name='collab_preview'),
    path('collab/<str:uid>/rooms/', collab.collab_rooms, name='collab_rooms'),
    path('collab/<str:uid>/ice/', turn.ice_servers, name='collab_ice'),
    path('collab/<str:uid>/people/', collab.collab_people, name='collab_people'),
    path('collab/<str:uid>/room/<str:token>/', collab.collab_room, name='collab_room'),
    path('collab/<str:uid>/room/<str:token>/invite/', collab.collab_invite, name='collab_invite'),
    path('collab/<str:uid>/room/<str:token>/transfer/', collab.collab_transfer, name='collab_transfer'),
    path('collab/<str:uid>/room/<str:token>/member/<str:member_uid>/', collab.collab_member, name='collab_member'),
    path('collab/<str:uid>/room/<str:token>/members/', collab.collab_members, name='collab_members'),
    path('collab/<str:uid>/room/<str:token>/summary/', collab.collab_room_summary, name='collab_room_summary'),
    path('collab/<str:uid>/room/<str:token>/upload/', collab_files.collab_upload, name='collab_upload'),
    path('collab/<str:uid>/room/<str:token>/file/<int:message_id>/', collab_files.collab_file, name='collab_file'),
    path('collab/<str:uid>/room/<str:token>/request/', collab.collab_request, name='collab_request'),
    path('collab/<str:uid>/room/<str:token>/requests/<str:member_uid>/', collab.collab_request_answer, name='collab_request_answer'),
    path('collab/<str:uid>/room/<str:token>/kicked/<str:member_uid>/', collab.collab_unkick, name='collab_unkick'),
]
