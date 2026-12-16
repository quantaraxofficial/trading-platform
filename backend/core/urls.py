from django.urls import path
from . import referrals, contact, faq, presence, mobile, voice, views, analytics, collab, collab_files, market, crypto, turn, econ_calendar, news, stats_accounts, posts, optimizer_api, social, chat_groups, chat_presence, github, collab_dms, shared_settings, telegram_alerts, prop_firms, ai_range, chat_clear, chat_unread, games, game_camera, game_algo, game_history, translate, discord_alerts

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
    # AI range: a stretch of the chart analysed (core/ai_range.py)
    path('ai/range/<str:uid>/', ai_range.ai_range, name='ai_range'),
    path('user/<str:uid>/', views.get_user_data, name='get_user_data'),
    path('plan/', views.plan, name='plan'),
    path('referral/<str:code>/', referrals.referral_info, name='referral_info'),
    path('<str:uid>/referral/claim/', referrals.referral_claim, name='referral_claim'),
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
    path('strategy-run/', views.strategy_run, name='strategy_run'),
    path('feedback/', views.submit_feedback, name='submit_feedback'),
    # Live data read endpoints (ClickHouse -> the site)
    path('live/last-prices/', views.get_last_prices, name='live_last_prices'),
    path('crypto/candles/', crypto.candles, name='crypto_candles'),
    path('crypto/book/', crypto.book, name='crypto_book'),
    # Shared settings files (premium with the extras: core/shared_settings.py)
    path('shared-settings/<str:uid>/', shared_settings.shared_list, name='shared_settings'),
    # Prop firms' challenge rules (core/prop_firms.py)
    path('prop-firms/', prop_firms.prop_firms, name='prop_firms'),
    # The site in other languages (core/translate.py)
    path('translate/<str:uid>/', translate.translate, name='translate'),
    # Alerts to Telegram (core/telegram_alerts.py)
    path('alerts/telegram-hook/', telegram_alerts.telegram_hook, name='alerts_telegram_hook'),
    path('alerts/telegram/<str:uid>/', telegram_alerts.telegram, name='alerts_telegram'),
    # Alerts and buy / sell messages to Discord channels by webhook (core/discord_alerts.py, premium)
    path('alerts/discord/<str:uid>/', discord_alerts.discord, name='alerts_discord'),
    path('shared-settings/<str:uid>/<int:sid>/', shared_settings.shared_item, name='shared_settings_item'),
    path('live/candles/', market.candles, name='live_candles'),
    path('live/ingest/', market.ingest, name='live_ingest'),
    path('live/broker-status/', market.broker_status, name='live_broker_status'),
    path('maintenance/', market.maintenance, name='maintenance'),
    path('option-chain/', market.option_chain, name='option_chain'),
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
    # Voice assistant: what the plain command rules don't understand, answered by an AI (core/voice.py)
    path('stats/presets/', stats_accounts.presets, name='stats_presets'),
    path('stats/leaderboard/', stats_accounts.leaderboard, name='stats_leaderboard'),
    path('stats/leaderboard/backtests/', stats_accounts.backtest_leaderboard, name='stats_backtest_leaderboard'),
    path('stats/leaderboard/manual/', stats_accounts.manual_leaderboard, name='stats_manual_leaderboard'),
    path('stats/leaderboard/markets/', stats_accounts.markets, name='stats_leaderboard_markets'),
    path('stats/leaderboard/followers/', stats_accounts.followers_leaderboard, name='stats_followers_leaderboard'),
    path('stats/leaderboard/algos/', stats_accounts.algo_leaderboard, name='stats_algo_leaderboard'),
    # People, profiles, follows, notifications and published scripts (core/social.py)
    path('social/<str:uid>/search/', social.search, name='social_search'),
    path('social/<str:uid>/me/', social.me_settings, name='social_me'),
    # Profile photos, social links and posts (core/posts.py)
    path('social/<str:uid>/me/avatar/', posts.my_avatar, name='social_my_avatar'),
    path('social/avatar/<str:username>/', posts.avatar, name='social_avatar'),
    path('social/<str:uid>/posts/', posts.posts, name='social_posts'),
    path('social/<str:uid>/posts/<int:pid>/', posts.post, name='social_post'),
    path('social/<str:uid>/posts/<int:pid>/media/<int:mid>/', posts.post_media, name='social_post_media'),
    path('social/<str:uid>/posts/<int:pid>/like/', posts.like, name='social_post_like'),
    path('social/<str:uid>/posts/<int:pid>/comments/', posts.comments, name='social_post_comments'),
    path('social/<str:uid>/posts/<int:pid>/comments/<int:cid>/', posts.comment, name='social_post_comment'),
    path('social/<str:uid>/posts/<int:pid>/share/', posts.share_post, name='social_post_share'),
    path('social/<str:uid>/people/<str:username>/share/', posts.share_profile, name='social_profile_share'),
    path('social/<str:uid>/share-targets/', posts.share_targets, name='social_share_targets'),
    path('social/<str:uid>/reels/', posts.reels, name='social_reels'),
    path('social/<str:uid>/posts/<int:pid>/view/', posts.view, name='social_post_view'),
    path('social/<str:uid>/me/stats/', social.me_stats, name='social_me_stats'),
    path('social/<str:uid>/notifications/', social.notifications, name='social_notifications'),
    path('social/<str:uid>/scripts/', social.scripts, name='social_scripts'),
    path('social/<str:uid>/scripts/publish/', social.publish, name='social_publish'),
    path('social/<str:uid>/scripts/<int:sid>/', social.published, name='social_published'),
    path('social/<str:uid>/people/<str:username>/', social.profile, name='social_profile'),
    path('social/<str:uid>/people/<str:username>/follow/', social.follow, name='social_follow'),
    path('social/<str:uid>/people/<str:username>/follows/', social.follow_list, name='social_follow_list'),
    path('social/<str:uid>/people/<str:username>/message/', social.message, name='social_message'),
    path('social/<str:uid>/people/<str:username>/invite/', social.invite, name='social_invite'),
    # The strategy optimizer's runs and results (the testing runs in the browser: src/app/lib/optimizer)
    path('optimizer/<str:uid>/runs/', optimizer_api.runs, name='optimizer_runs'),
    path('optimizer/<str:uid>/runs/<int:rid>/', optimizer_api.run, name='optimizer_run'),
    path('optimizer/<str:uid>/runs/<int:rid>/claim/', optimizer_api.claim, name='optimizer_claim'),
    path('optimizer/<str:uid>/runs/<int:rid>/results/', optimizer_api.results, name='optimizer_results'),
    # Analytics (core/analytics.py): saved backtests and trade journals
    path('analytics/<str:uid>/backtests/', analytics.backtests, name='analytics_backtests'),
    path('analytics/<str:uid>/backtests/<int:bid>/', analytics.backtest, name='analytics_backtest'),
    path('analytics/<str:uid>/journal/', analytics.journal, name='analytics_journal'),
    path('analytics/<str:uid>/sessions/', analytics.sessions, name='analytics_sessions'),
    path('analytics/<str:uid>/replays/', analytics.saved_replays, name='analytics_saved_replays'),
    path('analytics/<str:uid>/sessions/<int:sid>/', analytics.session, name='analytics_session'),
    path('analytics/<str:uid>/sessions/<int:sid>/drawings/', analytics.session_drawings, name='analytics_session_drawings'),
    path('analytics/<str:uid>/sessions/<int:sid>/recordings/', analytics.session_recordings, name='analytics_session_recordings'),
    path('analytics/<str:uid>/sessions/<int:sid>/recordings/<int:vid>/', analytics.session_recording, name='analytics_session_recording'),
    path('analytics/<str:uid>/sessions/<int:sid>/recordings/<int:vid>/piece/', analytics.session_recording_piece, name='analytics_session_recording_piece'),
    path('staff/recordings/<int:vid>/', analytics.staff_recording, name='staff_recording'),
    # GitHub: push / pull scripts (core/github.py)
    path('github/<str:uid>/account/', github.github_account, name='github_account'),
    path('github/<str:uid>/repos/', github.github_repos, name='github_repos'),
    path('github/<str:uid>/branches/', github.github_branches, name='github_branches'),
    path('github/<str:uid>/files/', github.github_files, name='github_files'),
    path('github/<str:uid>/file/', github.github_file, name='github_file'),
    # Trading games (core/games.py)
    path('games/<str:uid>/candles-plan/', games.game_candles_plan, name='game_candles_plan'),
    path('games/<str:uid>/history/', game_history.history, name='game_history'),
    path('games/<str:uid>/history/<str:token>/', game_history.history_game, name='game_history_game'),
    path('games/<str:uid>/', games.games, name='games'),
    path('games/<str:uid>/<str:token>/', games.game, name='game'),
    path('games/<str:uid>/<str:token>/start/', games.game_start, name='game_start'),
    path('games/<str:uid>/<str:token>/rerun/', games.game_rerun, name='game_rerun'),
    path('games/<str:uid>/<str:token>/join/', games.game_join, name='game_join'),
    path('games/<str:uid>/<str:token>/members/', games.game_members, name='game_members'),
    path('games/<str:uid>/<str:token>/members/<str:member_uid>/', games.game_member, name='game_member'),
    path('games/<str:uid>/<str:token>/play/', games.game_play, name='game_play'),
    path('games/<str:uid>/<str:token>/team-room/', games.game_team_room, name='game_team_room'),
    path('games/<str:uid>/<str:token>/cam/', game_camera.game_cam, name='game_cam'),
    path('games/<str:uid>/<str:token>/algo/', game_algo.game_algo, name='game_algo'),
    path('games/<str:uid>/<str:token>/algo-verify/', game_algo.game_algo_verify, name='game_algo_verify'),
    path('games/<str:uid>/<str:token>/cams/', game_camera.game_cams, name='game_cams'),
    path('games/<str:uid>/<str:token>/clip/', game_camera.game_clip, name='game_clip'),
    path('games/<str:uid>/<str:token>/recordings/', game_camera.game_recordings, name='game_recordings'),
    path('games/<str:uid>/<str:token>/predict/', games.game_predict, name='game_predict'),
    path('games/<str:uid>/<str:token>/bars/', games.game_bars, name='game_bars'),
    path('games/<str:uid>/<str:token>/ticks/', games.game_ticks, name='game_ticks'),
    # Collab charts (the live part is the WebSocket in consumers.py)
    # (before the collab/<uid>/… paths: "preview" would be taken for a uid)
    path('collab/preview/<str:token>/', collab.collab_preview, name='collab_preview'),
    path('collab/<str:uid>/rooms/', collab.collab_rooms, name='collab_rooms'),
    path('collab/<str:uid>/ice/', turn.ice_servers, name='collab_ice'),
    path('collab/<str:uid>/people/', collab.collab_people, name='collab_people'),
    # Private chats (the Chats panel)
    path('collab/<str:uid>/dms/', collab_dms.dm_conversations, name='dm_conversations'),
    path('collab/<str:uid>/dms/people/', collab_dms.dm_people, name='dm_people'),
    path('collab/<str:uid>/dms/<str:token>/<str:partner_uid>/', collab_dms.dm_thread, name='dm_thread'),
    # Read receipts, typing, last seen (and the privacy choices for them)
    path('collab/<str:uid>/chat-privacy/', chat_presence.chat_privacy, name='chat_privacy'),
    path('collab/<str:uid>/presence/', chat_presence.presence, name='chat_presence'),
    # Group chats (the Chats panel)
    path('collab/<str:uid>/groups/', chat_groups.groups, name='chat_groups'),
    path('collab/<str:uid>/groups/contacts/', chat_groups.group_contacts, name='chat_group_contacts'),
    path('collab/<str:uid>/groups/<str:token>/', chat_groups.group, name='chat_group'),
    # Delete a chat for me (core/chat_clear.py)
    path('collab/<str:uid>/chats/clear/', chat_clear.clear_chat, name='chat_clear'),
    path('collab/<str:uid>/chats/unread/', chat_unread.collab_unread, name='chat_unread'),
    path('collab/<str:uid>/groups/<str:token>/members/', chat_groups.group_add, name='chat_group_add'),
    path('collab/<str:uid>/groups/<str:token>/members/<str:member_uid>/', chat_groups.group_member, name='chat_group_member'),
    path('collab/<str:uid>/groups/<str:token>/messages/', chat_groups.group_send, name='chat_group_send'),
    path('collab/<str:uid>/groups/<str:token>/upload/', chat_groups.group_upload, name='chat_group_upload'),
    path('collab/<str:uid>/groups/<str:token>/file/<int:message_id>/', chat_groups.group_file, name='chat_group_file'),
    path('collab/<str:uid>/groups/<str:token>/theme-image/', chat_groups.group_theme_image, name='chat_group_theme_image'),
    path('collab/<str:uid>/room/<str:token>/', collab.collab_room, name='collab_room'),
    path('collab/<str:uid>/room/<str:token>/invite/', collab.collab_invite, name='collab_invite'),
    path('collab/<str:uid>/room/<str:token>/transfer/', collab.collab_transfer, name='collab_transfer'),
    path('collab/<str:uid>/room/<str:token>/member/<str:member_uid>/', collab.collab_member, name='collab_member'),
    path('collab/<str:uid>/room/<str:token>/members/', collab.collab_members, name='collab_members'),
    path('collab/<str:uid>/room/<str:token>/summary/', collab.collab_room_summary, name='collab_room_summary'),
    path('collab/<str:uid>/room/<str:token>/theme-image/', collab.collab_theme_image, name='collab_theme_image'),
    path('collab/<str:uid>/room/<str:token>/upload/', collab_files.collab_upload, name='collab_upload'),
    path('collab/<str:uid>/room/<str:token>/message/', collab_files.collab_message, name='collab_message'),
    path('collab/<str:uid>/room/<str:token>/file/<int:message_id>/', collab_files.collab_file, name='collab_file'),
    path('collab/<str:uid>/room/<str:token>/request/', collab.collab_request, name='collab_request'),
    path('collab/<str:uid>/room/<str:token>/requests/<str:member_uid>/', collab.collab_request_answer, name='collab_request_answer'),
    path('collab/<str:uid>/room/<str:token>/kicked/<str:member_uid>/', collab.collab_unkick, name='collab_unkick'),
]


# The merge branch's features: premium accounts with the extras only (core/access.py extras_only)
def _guard_extras():
    from .access import extras_only
    modules = {social, posts, chat_groups, chat_presence, collab_dms, optimizer_api, github, shared_settings, games, translate, collab, collab_files, turn, discord_alerts}
    names = {m.__name__ for m in modules}
    # (free for everyone: your own username, bio and photo — set in the profile setup after sign-up)
    free = {'social_me', 'social_my_avatar'}
    for p in urlpatterns:
        if getattr(p, "name", None) in free:
            continue
        if getattr(p.callback, "__module__", "") in names and "<str:uid>" in str(p.pattern):
            p.callback = extras_only(p.callback)


_guard_extras()
