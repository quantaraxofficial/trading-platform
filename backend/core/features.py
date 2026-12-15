"""Features an account may be given or not (admin: ticked when the account is made, or later on its
page). Unticked ones are kept in TraderProfile.disabled_features; the site hides or refuses them for
that account (src/lib/access.ts featureOff), whatever the plan."""

FEATURES = [
    ("replay", "Bar replay"),
    ("live_replay", "Replay like the live market"),
    ("voice", "Voice assistant"),
    ("indicators", "Indicators"),
    ("alerts", "Alerts"),
    ("charts", "Multiple charts in a layout"),
    ("seconds", "Seconds charts"),
    ("custom_interval", "Custom intervals"),
    ("pine_editor", "Pine Editor (scripts)"),
    ("strategy_tester", "Strategy Tester"),
    ("optimizer", "Strategy optimizer"),
    ("trading", "Trading panel (paper and broker trading)"),
    ("backtest_sessions", "Backtest sessions"),
    ("analytics", "Analytics and trade journal"),
    ("collab", "Collabs (shared charts, group voice)"),
    ("chats", "Chats"),
    ("screener", "Screeners"),
    ("prop", "Prop firm rule guard and challenge simulator"),
    ("games", "Trading games"),
    ("community", "Community (posts, published scripts)"),
    ("copy_trading", "Copy trading"),
    ("leaderboard", "Leaderboard"),
]
KEYS = [k for k, _ in FEATURES]
LABELS = dict(FEATURES)


def disabled_of(profile):
    return [k for k in (getattr(profile, "disabled_features", None) or []) if k in LABELS]
