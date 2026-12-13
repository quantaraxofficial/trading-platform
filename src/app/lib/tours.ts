// Guided tours: a short walk through a feature, pointing at it on the page. Each tour is shown once to
// each person (signed in, the seen list follows their account: "tv:toursSeen" is cloud-synced), at
// most one per visit, the oldest unseen first, on its own page (the chart, the home page). It only
// counts as seen once it was actually shown (a tour whose targets aren't on the page waits).
// components/FeatureTour (in the root layout) shows them; a step with a `path` on another page goes
// there and the tour carries on. Tours with auto: false only start on request (the Help menu, the
// voice assistant's "guide me through the site").
//
// EVERY NEW FEATURE GETS A TOUR: add it at the end of TOURS with a new id (never reuse one: people
// who saw the old tour would miss the new one). Point steps at stable selectors (data-name /
// aria-label); a step whose target isn't on the page is skipped. A feature TradingView doesn't have
// also gets a step in "site-guide".

import { hasExtras } from "@/lib/access";

export interface TourStep {
  target: string;                   // a CSS selector
  title: string;
  body: string;
  path?: string;                    // the page it's on (e.g. "/analytics"), when the tour crosses pages
  before?: () => void;              // e.g. open the dialog the target is in
  whenVisible?: boolean;            // wait until the user scrolls the target into view (no jump down the page)
}

export type TourPage = "chart" | "home";

export interface Tour {
  id: string;
  title: string;                    // for the Help menu's tours
  label?: string;                   // the card's small heading ("New here" when not given)
  page: TourPage;                   // where it's shown by itself
  auto?: boolean;                   // false: only on request
  signedIn?: boolean;               // only for signed-in people (e.g. their account menu)
  premium?: boolean;                // only for premium accounts with the extras (lib/access hasExtras)
  steps: TourStep[];
  after?: () => void;               // put the page back (close what the steps opened)
}

const openSettings = (tab: string) => () => window.dispatchEvent(new CustomEvent("tv:open-chart-settings", { detail: { tab } }));
const closeSettings = () => window.dispatchEvent(new CustomEvent("tv:close-chart-settings"));
const openAccountMenu = () => window.dispatchEvent(new CustomEvent("tv:open-account-menu"));

const COLLAB: TourStep = {
  target: '[data-name="right-toolbar-collab"]',
  title: "Collab: trade together, live",
  body: "Share your chart with friends or students. Everyone sees the same chart, drawings and replay as they happen, with a group chat and voice. Invite people as editors or viewers.",
  before: closeSettings,
};
const BACKTEST_SESSIONS: TourStep = {
  target: '[data-name="right-toolbar-backtest_sessions"]',
  title: "Backtest sessions",
  body: "Practise a strategy on past candles with its own account. A session remembers where you were, your trades and drawings, so you can stop and carry on later, and see how you did on the Analytics page.",
  before: closeSettings,
};
const BACKGROUND_IMAGE: TourStep = {
  target: '[data-name="bg-image-choose"]',
  title: "A background image",
  body: "Chart settings → Canvas: tick Background image and choose a picture to put behind your candles.",
  before: openSettings("canvas"),
};
const SETTINGS_DOWNLOAD: TourStep = {
  target: '[data-name="settings-download"]',
  title: "Download your settings",
  body: "Saves all your chart settings to a file: keep a copy, or move them to another account.",
};
const SETTINGS_IMPORT: TourStep = {
  target: '[data-name="settings-import"]',
  title: "Import settings",
  body: "Load a settings file you downloaded (or a friend shared) and your chart takes its look at once.",
};

export const TOURS: Tour[] = [
  {
    id: "discord-alerts",
    title: "Discord",
    label: "New",
    page: "chart",
    premium: true,
    steps: [{
      target: '[data-name="discord-settings"]',
      title: "Alerts and trades on Discord",
      body: "Paste a Discord channel's webhook link (Edit Channel → Integrations → Webhooks) and your alerts post there. Tick Buy and sell messages to post each order with its entry, stop loss and take profit, in the same channel or another.",
    }],
  },
  {
    id: "tool-settings",
    title: "Tool settings",
    label: "New",
    page: "chart",
    premium: true,
    steps: [{
      target: '[data-name="tool-settings"]',
      title: "Tool settings",
      body: "Every drawing tool's starting style in one place, and styles for the cursors TradingView doesn't have: the Cross and Dot's size and colour, a big arrow or a hand, and the Demonstration spot with its Alt + drag highlighter.",
    }],
  },
  {
    id: "welcome-collab-backtests-settings",
    title: "Collab, backtest sessions and your settings",
    page: "chart",
    steps: [COLLAB, BACKTEST_SESSIONS, BACKGROUND_IMAGE, SETTINGS_DOWNLOAD, SETTINGS_IMPORT],
    after: closeSettings,
  },
  {
    id: "home-profile-analytics",
    title: "Your profile and analytics",
    page: "home",
    signedIn: true,
    steps: [
      {
        target: '[data-name="account-menu-profile"]',
        title: "Your profile",
        body: "Your trading at a glance: the equity curve, profit factor and metrics of every paper account, your backtesting, the badges you've earned, your account and your saved settings.",
        before: openAccountMenu,
      },
      {
        target: '[data-name="account-menu-analytics"]',
        title: "Analytics",
        body: "Your performance in depth: your results at a glance, and each trade scored, analysed and journaled.",
        before: openAccountMenu,
      },
      {
        target: '[data-name="account-menu-backtests"]',
        title: "Backtesting analytics",
        body: "How your backtests went: every backtest session and saved strategy backtest with its trades and results, so you can see what works before you trade it.",
        before: openAccountMenu,
      },
    ],
    after: () => window.dispatchEvent(new CustomEvent("tv:close-account-menu")),
  },
  {
    id: "home-faq",
    title: "Questions & answers",
    page: "home",
    steps: [
      {
        target: '[data-name="site-footer"] a[href="/faq"]',
        whenVisible: true,
        title: "Questions & answers",
        body: "Down in the footer: answers about the chart, replay and backtesting, collab, the voice assistant and your account. Search them, and if something isn't there, ask us from the same page.",
      },
    ],
  },
  {
    id: "session-position-orders",
    title: "Position drawings as orders",
    page: "chart",
    steps: [
      {
        target: '[data-testid="bt-session-position-orders"]',
        title: "Draw your trades",
        body: "Turn this on and a Long or Short Position you draw places that order in this backtest session: entry, take profit and stop loss from the drawing. Move the drawing and the order moves with it.",
      },
    ],
  },
  // Editors' picks: open-source community scripts in the Indicators dialog
  {
    id: "editors-picks",
    title: "Editors' picks: community scripts",
    page: "chart",
    steps: [
      {
        target: '[data-name="indicators-editors-picks"], [data-source="editors"]',
        title: "Editors' picks",
        body: "Open-source scripts from TradingView's community, by their authors: volume profiles, dashboards, even Chess and Pong. Click one to add it to your chart; the author's name opens the original.",
        before: () => window.dispatchEvent(new CustomEvent("tv:open-indicators")),
      },
    ],
    after: () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
  },
  // Everything VelorisCharts adds to a TradingView-style chart, across its pages (on request only)
  {
    id: "site-guide",
    title: "Everything VelorisCharts adds",
    label: "VelorisCharts tour",
    page: "chart",
    auto: false,
    steps: [
      {
        path: "/chart",
        target: '[data-name="right-toolbar-voice"]',
        title: "The voice assistant",
        body: "Talk to your chart in any of 27 languages: open symbols, mark order blocks and FVGs, find setups, get the bias, ask what a market did, copy a theme or drawings from a screenshot, or draw made-up candles on a sketch board to explain a pattern.",
        before: closeSettings,
      },
      { ...COLLAB, path: "/chart" },
      { ...BACKTEST_SESSIONS, path: "/chart" },
      { ...BACKGROUND_IMAGE, path: "/chart" },
      { ...SETTINGS_DOWNLOAD, path: "/chart" },
      { ...SETTINGS_IMPORT, path: "/chart" },
      {
        path: "/chart",
        target: 'button[aria-label="Send feedback"]',
        title: "Send feedback",
        body: "Tell the team what's missing or slow, with a picture of your chart if you like. It goes straight to us.",
        before: closeSettings,
      },
      {
        path: "/analytics",
        target: '[data-nav="performance"]',
        title: "Analytics: performance",
        body: "Your results at a glance for each paper account: profit, win rate, profit factor, drawdown, by day, symbol and session.",
      },
      {
        path: "/analytics",
        target: '[data-nav="trades"]',
        title: "Trade analysis and journal",
        body: "Each trade scored and analysed, with a journal to note why you took it, how you felt and what you learned.",
      },
      {
        path: "/analytics",
        target: '[data-nav="backtests"]',
        title: "Backtesting analytics",
        body: "Every backtest session and saved strategy backtest with its trades and results, side by side.",
      },
      {
        path: "/profile",
        target: '[data-name="profile-kpis"]',
        title: "Your profile",
        body: "Your trading in numbers, across every paper account, with the equity curve and your backtesting below.",
      },
      {
        path: "/profile?tab=achievements",
        target: '[data-name="profile-achievements"]',
        title: "Achievements",
        body: "Badges you earn from your trading, backtesting and journal. That's the tour: ask the voice assistant any time for more.",
      },
    ],
    after: closeSettings,
  },
  // Floating panels and Redesign (premium with the extras)
  {
    id: "premium-floating-redesign",
    title: "Float any panel, redesign the layout",
    label: "Premium",
    page: "chart",
    signedIn: true,
    premium: true,
    steps: [
      { target: '[data-name="right-toolbar-watchlist"], [data-name^="right-toolbar-"]', title: "Pop a panel out",
        body: "Double-click any of these icons and its panel floats (the Pine Editor's header too): drag it anywhere, resize it from any edge or corner, double-click its title to put it back." },
      { target: '[data-name="redesign-layout"]', title: "Redesign",
        body: "Move the toolbars and panels anywhere and keep the layout; save it as a template in Settings → Layout." },
    ],
  },
  // AI range (everyone)
  {
    id: "ai-range",
    title: "Ask the AI about any part of the chart",
    page: "chart",
    steps: [
      { target: '[aria-label="AI range"]', title: "AI range",
        body: "Click it, then the start and the end of a range on the chart, and pick a question: explain the move, the events behind it, or its technicals, or ask your own. Voice: \"explain the move from Monday 9am to now\"." },
    ],
  },
  // News guard (everyone)
  {
    id: "news-guard",
    title: "No trading on news",
    page: "chart",
    steps: [
      { target: '[data-name="news-guard"]', title: "News guard",
        body: "Turn it on and Buy / Sell warns you within 15 minutes of high-impact news on that symbol's currencies (you can still trade anyway). Voice: \"don't let me trade during high impact news\"." },
    ],
  },
  // Prop firm rule guard (everyone)
  {
    id: "prop-guard",
    title: "Simulate a prop firm challenge",
    page: "chart",
    signedIn: true,
    premium: true,
    steps: [
      { target: '[data-name="right-toolbar-prop_guard"]', title: "Prop firm rule guard",
        body: "Pick a prop firm, its challenge, the phase and the size: you trade a paper account under its daily loss, maximum loss and target, and get asked before a trade near a limit. Backtest sessions can use a challenge too." },
    ],
  },
  // Resizing panels, bars and the chart, and the layout lock (premium with the extras)
  {
    id: "premium-resize-lock",
    title: "Resize everything, then lock it",
    label: "Premium",
    page: "chart",
    signedIn: true,
    premium: true,
    steps: [
      { target: '[data-name="panel-resizer-right"]', title: "Stretch the panels",
        body: "Drag the inner edge of the side panel, the drawing toolbar, the top bar or the bottom panel; the chart makes room. Double-click an edge for the default size." },
      { target: '[data-name="layout-lock"]', title: "Lock the layout",
        body: "Click the padlock and nothing can be resized until you click it again. Voice: \"lock the layout\"." },
    ],
  },
  // Chats and notifications (premium with the extras)
  {
    id: "premium-chats-notifications",
    title: "Chats and notifications",
    label: "Premium",
    page: "chart",
    signedIn: true,
    premium: true,
    steps: [
      { target: '[data-name="right-toolbar-chats"]', title: "Chats",
        body: "Private messages with people from your collabs, and group chats you make, with pictures and files." },
      { target: '[data-name="right-toolbar-notifications"]', title: "Notifications",
        body: "New scripts from people you follow, new followers, shared scripts and collab invites." },
    ],
  },
  // Shared settings and the site themes (premium with the extras)
  {
    id: "premium-shared-settings-themes",
    title: "Share your settings, pick a theme",
    label: "Premium",
    page: "chart",
    signedIn: true,
    premium: true,
    steps: [
      { target: '[data-name="settings-shared"]', title: "Shared settings",
        body: "Share your chart look, theme, layout and floating panels on your account, or apply another trader's. Your watchlists and alerts are never shared, and you can restore your own.",
        before: openSettings("symbol") },
      { target: '[role="radiogroup"][aria-label="Site theme"]', title: "Site themes",
        body: "Colours for the whole site, including Blossom and Orchid.",
        before: openSettings("canvas") },
    ],
    after: closeSettings,
  },
  // NSE option chain (premium with live replay)
  {
    id: "premium-option-chain",
    title: "NSE option chain",
    label: "Premium",
    page: "chart",
    signedIn: true,
    premium: true,
    steps: [
      { target: '[data-name="option-chain-button"]', title: "Option chain",
        body: "On a NIFTY 50, BANKNIFTY or FINNIFTY chart: the nearest expiry's calls and puts around the index — open interest and its change, volume, prices — with the put/call ratio and max pain, refreshed every minute. Or say \"open the option chain\"." },
    ],
  },
  // Page components removed / brought back (premium with live replay)
  {
    id: "premium-page-components",
    title: "Remove any part of the page",
    label: "Premium",
    page: "chart",
    signedIn: true,
    premium: true,
    steps: [
      { target: '[data-name="settings-page-components"]', title: "Page components",
        body: "Untick a component to remove it from the page (the chart takes its room), tick it to bring it back. In Redesign each one has a red ✕ too. Or say \"remove the top bar\".",
        before: openSettings("canvas") },
    ],
    after: closeSettings,
  },
  // Order flow tools for crypto (premium with live replay)
  {
    id: "premium-order-flow",
    title: "Order flow tools on crypto charts",
    label: "Premium",
    page: "chart",
    signedIn: true,
    premium: true,
    steps: [
      { target: '[data-name="order-flow-button"]', title: "Order flow",
        body: "On a crypto chart, open Order flow for Delta, Cumulative delta, Speed of tape, Big trades and Icebergs from Binance's real trades, and a panel with cluster statistics, the smart tape and DOM / market pressure. Or say \"show big trades\"." },
    ],
  },
  // Weekend candles (premium with live replay)
  {
    id: "premium-weekend-candles",
    title: "Weekend candles in their own colours",
    label: "Premium",
    page: "chart",
    signedIn: true,
    premium: true,
    steps: [
      { target: '[data-name="settings-weekend-candles"]', title: "Weekend candles",
        body: "Tick Weekend to colour Saturday's and Sunday's candles in their own up and down colours, so crypto's weekend trading stands out. Or say \"colour weekend candles\".",
        before: openSettings("symbol") },
    ],
    after: closeSettings,
  },
  // Earnings and dividend marks (premium with live replay)
  {
    id: "premium-event-marks",
    title: "Earnings and dividends on the chart",
    label: "Premium",
    page: "chart",
    signedIn: true,
    premium: true,
    steps: [
      { target: '[data-name="settings-event-marks"]', title: "Earnings and dividends",
        body: "A stock's chart shows E under the bar of each earnings report (green when it beat the estimate, red when it missed) and D on each ex-dividend day; hover one for the numbers. Turn them off here, or say \"hide earnings\".",
        before: openSettings("symbol") },
    ],
    after: closeSettings,
  },
  // Flow Radar (premium with live replay)
  {
    id: "premium-flow-radar",
    title: "Flow Radar",
    label: "Premium",
    page: "chart",
    signedIn: true,
    premium: true,
    steps: [
      { target: '[data-name="open-flow-radar"]', title: "Flow Radar",
        body: "Scans gold, forex, indices and crypto for price near a live order block or fair value gap, closest first. Show opens the market with its zones marked; Alerts tells you when one comes within a quarter ATR. Or say \"flow radar on the 4 hour\"." },
    ],
  },
  // JavaScript / TypeScript indicators (premium with live replay)
  {
    id: "premium-js-indicators",
    title: "JavaScript and TypeScript indicators",
    label: "Premium",
    page: "chart",
    signedIn: true,
    premium: true,
    steps: [
      { target: '[data-name="pine-language"]', title: "Write indicators in JavaScript",
        body: "Pick JavaScript / TypeScript here to write an indicator in JS or TS: the bars are arrays, ta.* works on whole series, plot() draws them, with completion as you type. Or say \"new JavaScript indicator\".",
        before: () => window.dispatchEvent(new CustomEvent("tv:open-pine-editor")) },
    ],
  },
  // Chart tabs (premium with live replay)
  {
    id: "premium-chart-tabs",
    title: "Chart tabs",
    label: "Premium",
    page: "chart",
    signedIn: true,
    premium: true,
    steps: [
      { target: '[data-name="chart-tabs"]', title: "Chart tabs",
        body: "Keep several charts as tabs: + opens a new tab, a click switches the chart to that tab's symbol and timeframe, ✕ or a middle click closes it. Ctrl+Alt+← / → move between tabs, or say \"new tab\", \"next tab\", \"tab 2\"." },
    ],
  },
  // Risk limits and kill switch (premium with live replay)
  {
    id: "premium-risk-limits",
    title: "Risk limits and kill switch",
    label: "Premium",
    page: "chart",
    signedIn: true,
    premium: true,
    steps: [
      { target: '[data-name="open-risk-limits"]', title: "Risk limits",
        body: "Set a daily loss limit, a maximum number of open positions and a maximum order size for paper trading. The kill switch closes everything and stops trading until tomorrow. Or say \"kill switch\" or \"daily loss limit 500\"." },
    ],
  },
  // Community strategies and crypto (everyone)
  {
    id: "community-strategies-crypto",
    title: "Community strategies and crypto",
    page: "chart",
    steps: [
      { target: '[data-source="editors"]', title: "Community strategies",
        body: "Editors' picks now has open-source strategies too: pick Strategies at the top and run one in the Strategy Tester. Each shows its author and links to the original.",
        before: () => window.dispatchEvent(new CustomEvent("tv:open-indicators")) },
    ],
    after: () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })),
  },
  {
    id: "pine-point-picking",
    title: "Scripts that ask for points",
    page: "chart",
    steps: [
      { target: '[data-tour="pine-point-pick"]', title: "Click the points on the chart",
        body: "This script needs points from you, such as a harmonic pattern's X, A, B, C and D. Click each one on the chart as asked; the script then runs on them. Cancel (or Escape) takes it off. To pick them again later: its settings → Defaults → Reset points, or say \"reset the points\"." },
    ],
  },
  {
    id: "toolbar-buttons-move",
    title: "Move the toolbar buttons",
    page: "chart",
    premium: true,
    steps: [
      { target: '[data-reorder="left"]', title: "Put the buttons where you want them",
        body: "In Redesign layout (Settings → Layout → Redesign…, or the top bar's layout button) the buttons of the left and right toolbars, the top bar and the bottom bar get a dashed outline: drag one along its bar to move it. Done keeps the order, Cancel puts it back, Reset returns every bar to its own order. Or say \"move the toolbar buttons\" / \"reset the toolbar buttons\"." },
    ],
  },
  {
    id: "trading-games",
    title: "Trading games",
    page: "chart",
    premium: true,
    steps: [
      { target: '[data-name="games-panel"]', title: "Organise a trading game",
        body: "New game sets the chart (the one open now), the bar everyone starts on, an optional last bar and time limit, the starting balance, and how the winner is decided: money made, return, win rate, fewest stop-losses hit, smallest drawdown and more. Play alone or in teams.",
        before: () => window.dispatchEvent(new CustomEvent("tv:open-sidebar-panel", { detail: "games" })) },
      { target: '[data-name="games-panel"]', title: "Invite, start, play",
        body: "Share the game's link or add people by email, as players, spectators, or controllers who help run it (each with their own permissions). Start the game, and every player's Play opens the same chart at the same bar in bar replay. The leaderboard ranks everyone as they trade. Or say \"open trading games\" / \"make a new trading game\"." },
    ],
  },
  {
    id: "game-live",
    title: "Live-market games",
    page: "chart",
    premium: true,
    steps: [
      { target: '[data-name="game-live-note"]', title: "Trade the real market",
        body: "A live-market game is played on the real chart as it moves, from the moment you start it until its time is up. Players trade in a separate game account, and every trade is checked against the market's real prices. Or say \"make it a live market game\"." },
    ],
  },
  {
    id: "game-algo",
    title: "Algo games",
    page: "chart",
    premium: true,
    steps: [
      { target: '[data-name="game-algo"]', title: "Write your strategy",
        body: "In an algo game your script trades for you. Write a strategy in Pine Script, Python, MQL5 or JavaScript (a starter is filled in), then Run and submit: it runs on the game's bars and your result goes on the board. Or say \"run my strategy\"." },
    ],
  },
  {
    id: "game-team-room",
    title: "Your team's room",
    page: "chart",
    premium: true,
    steps: [
      { target: '[data-name="game-team-room"]', title: "Your team's room",
        body: "In a team game, Team room opens a private room for your team only: a group chat, voice, and a shared chart where everyone sees each other's cursor and drawings live. Or say \"open the team room\" while playing." },
    ],
  },
  {
    id: "game-own-candles",
    title: "A game on your own candles",
    page: "chart",
    premium: true,
    steps: [
      { target: '[data-name="game-source"]', title: "Your own chart",
        body: "Play a game on candles you make: upload a CSV or Excel file, paste a chart screenshot, describe the chart to the AI, or draw its path on a blank canvas. Then pick the candle play starts on. Or say \"use my own candles\" and describe it." },
    ],
  },
  {
    id: "news-countdown-setting",
    title: "The news countdown",
    page: "chart",
    steps: [
      { target: '[data-tour="news-countdown-setting"]', title: "Turn the news timer off",
        body: "The timer to the next economic news on the time scale can be switched off here (the news marks stay). Or say \"turn the news countdown off\"." },
    ],
  },
];

export const SEEN_KEY = "tv:toursSeen";

export function seenTours(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) || "[]");
    return Array.isArray(v) ? v.filter(x => typeof x === "string") : [];
  } catch { return []; }
}

export function markTourSeen(id: string) {
  const seen = seenTours();
  if (seen.includes(id)) return;
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen, id])); } catch { /* storage off */ }
}

export const nextTour = (page: TourPage, signedIn: boolean): Tour | null => {
  const seen = new Set(seenTours());
  return TOURS.find(t => t.page === page && t.auto !== false && (signedIn || !t.signedIn) && (!t.premium || hasExtras()) && !seen.has(t.id)) || null;
};

// The Help menu's tours, the voice assistant's "guide me through the site": start one
export function startTour(id: string) {
  window.dispatchEvent(new CustomEvent("tv:start-tour", { detail: { id } }));
}
