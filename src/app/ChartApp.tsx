"use client";

import { SHOW_EXTRAS_TEASERS, askPremium } from "./lib/premiumPrompt";
import PremiumPrompt from "@/app/components/PremiumPrompt";
import { VcSpinner } from "@/app/components/VcLogo";
import { OWN_DATA_ONLY, isOwnSymbol } from "@/app/lib/ownData";
import { trackFeature } from "@/app/lib/featureUse";
import { useState, useEffect, useRef, useLayoutEffect, Suspense } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { Info, Search, Clock3, RotateCcw, ListPlus, Download, Copy, Link2, Maximize, SunMoon, Globe, ArrowUpCircle, ArrowDownCircle, CloudUpload, Folder, Keyboard, MessageCircle } from "lucide-react";
import styles from "./page.module.css";
import { installDialogFit } from "./lib/fitDialogs";
import TopBar from "./components/TopBar";
import LeftToolbar from "./components/LeftToolbar";
import RightSidebar from "./components/RightSidebar";
import RightToolbar from "./components/RightToolbar";
import ScrollArrows from "./components/ScrollArrows";
import { useFitHeader } from "./lib/fitHeader";
import OrderTicket from "./trading/OrderTicket";
import TradingDialogs from "./trading/TradingDialogs";
import TradingNotifications from "./trading/TradingNotifications";
import AlertToasts from "./components/alerts/AlertToasts";
import { isPineIndicator } from "./components/pine/usePineIndicators";
import { requestTrade, tradingUi, useTradingUi, closeDock } from "./trading/store";
import DockedTradingPanel from "./trading/DockedTradingPanel";
import { useTicketPrefs } from "./trading/settings";
import BottomPanel from "./components/BottomPanel";
import AlertsSidebar from "./components/AlertsSidebar";
import CreateAlertModal from "./components/CreateAlertModal";
import ChangeIntervalModal from "./components/ChangeIntervalModal";
import { parseInterval, intervalShort, intervalSeconds, isIntervalAvailable, SECTIONS } from "./lib/intervals";
import { featureLimit, intervalFeature, intervalLocked, requireFeature, requireInterval, requireRoom, useAccess, useExtra } from "@/lib/access";
import ObjectTreePanel from "./components/objectTree/ObjectTreePanel";
import FavoritesToolbar from "./components/FavoritesToolbar";
import PineEditorPanel from "./components/PineEditorPanel";
import { pineDock, openPine, defaultPineWidth } from "./components/pine/pineStore";
import { isTypingTarget } from "./lib/isTypingTarget";
import dynamic from "next/dynamic";
const ChartContainer = dynamic(() => import('./components/ChartContainer'), { ssr: false });
import { DrawingProvider } from "./components/drawing/core/DrawingContext";
import { ReplayProvider, useReplay } from "./components/ReplayContext";
import { useAuth } from "@/context/AuthContext";
import { useChartSnapshot } from "./components/SnapshotController";
import QuickSearchDialog, { QuickAction } from "./components/QuickSearchDialog";
import FeedbackPanel from "./components/FeedbackPanel";
import { CLASSIC_ID } from "./lib/siteThemes";
import { TVAlertIcon, TVReplayIcon, TVGoToDateIcon, TVPineIcon, TVSettingsIcon, TVIndicatorsIcon } from "./components/icons/TVIcons";
import type { IndicatorTemplate } from "./utils/indicatorTemplates";
import { resolveScriptCode } from "./lib/scriptTemplates";
import MobileMenuDrawer, { MobilePanel, MobilePanelSheet } from "./components/MobileMenuDrawer";
import KeyboardShortcutsDialog from "./components/KeyboardShortcutsDialog";
import ExitHitFx from "./trading/ExitHitFx";
import ReplayResultsCard from "./trading/ReplayResultsCard";
import RiskLimitsDialog from "./trading/RiskLimitsDialog";
import ChartTabs from "./components/ChartTabs";
import FlowRadar from "./components/FlowRadar";
import ReplayLeaveDialog from "./components/ReplayLeaveDialog";
import BacktestSessionBar from "./components/BacktestSessionBar";
import BacktestSessionsPanel from "./components/BacktestSessionsPanel";
import GamesPanel from "./components/games/GamesPanel";
import GamePlayer from "./components/games/GamePlayer";
import GameStage from "./components/games/GameStage";
import GameWatcher, { GameStreamer } from "./components/games/GameWatcher";
import { gamePlay, gameRules, useGamePlay } from "./lib/games";
import EconomicCalendarPanel from "./components/EconomicCalendarPanel";
import { chartSettings } from "./lib/chartSettings";
import { usePremiumExtras, hasExtras } from "@/lib/access";
import { setIntervalSymbol } from "./lib/intervals";
import { ourCrypto } from "./lib/cryptoSymbols";
import { useFloating, floatPanel, dockPanel, isFloating, bringToFront, FLOAT_EVENT } from "./lib/floatingPanels";
import FloatingPanel from "./components/FloatingPanel";
import FloatHandles, { floatBox } from "./components/FloatHandles";
import ChartEdges from "./components/ChartEdges";
import { installFeatureShortcuts } from "./lib/appShortcuts";
import { installShortcutRemapper } from "./lib/shortcuts";
import { raisePanel, usePanelZ } from "./lib/panelStack";
import NewsGuardDialog from "./components/NewsGuardDialog";
import AiRangeOverlay from "./components/AiRangeOverlay";
import ScreenerDock, { setScreenerDock } from "./components/ScreenerDock";
import PropGuardPanel, { PropGuardTracker, PropWarnDialog } from "./components/PropGuardPanel";
import PropChallengePanel, { PropChallengeWatcher } from "./components/PropChallengePanel";
import PanelResizer, { usePanelWidths, setPanelWidth, useLayoutLocked } from "./components/PanelResizer";
import { calendarDock, defaultCalendarWidth, openCalendar } from "./lib/economicCalendar";
import VoicePanel from "./components/VoicePanel";
import VoiceBridge from "./components/VoiceBridge";
import { registerVoiceCommands, registerVoiceFunctions, setVoiceContext, VoiceQuestion } from "./lib/voice/registry";
import { fetchEconomicEvents, periodRange, PERIODS, calendarTimezone, symbolCurrencies, fmtTime as fmtEventTime, fmtIn, type Period } from "./lib/economicCalendar";
import { DATE_RANGES } from "./components/BottomPanel";
import { saveReplay, setSavedReplayUser } from "./lib/savedReplay";
import { ADD_SCRIPT_EVENT, getScript } from "./community/social";
import { layoutStore, layouts, ensureLayout, readSharedLayout, newLayout } from "./lib/layoutStore";
import { LAYOUTS, LAYOUT_ROWS } from "./lib/chartLayouts";
import { setLayoutSync } from "./lib/layoutSync";
import SecondaryChart from "./components/SecondaryChart";
import LayoutEditor from "./components/layout/LayoutEditor";
import { installBarReorder, setBarReorderEditing, resetBarOrders, reapplyBarOrders as resetBarOrdersView } from "./lib/barReorder";
import { chartArea, defaultRects, fitRects, MIN_CUSTOM_WIDTH, WIDGETS, widgetLayout, widgetLayoutTemplates, setWidgetRemoved, type Rect, type WidgetId } from "./lib/widgetLayout";
import { watchlists, listSymbols, sameSymbol } from "./components/watchlist/store";
import { backendFetch, sessionKey, BACKEND_URL } from "@/lib/backend";
import CollabController from "./components/collab/CollabController";
import CollabDialog from "./components/collab/CollabDialog";
import CollabPanel from "./components/collab/CollabPanel";
import ChatsPanel, { type OpenChat } from "./components/collab/ChatsPanel";
import NotificationsPanel from "./community/NotificationsPanel";
import CollabOverlay from "./components/collab/CollabOverlay";
import { CollabAlertsSync, CollabChartSync, CollabDrawingSync, CollabPineSync, CollabPresenceSync, CollabReplaySync } from "./components/collab/CollabSync";
import { collab, useCollabActive, useCollabChartActive } from "./lib/collab/session";
import type { ScriptLanguage } from "./lib/scripting";
import { displaySymbol } from "@/app/lib/symbolDisplay";
import AppBridge from "./components/AppBridge";
import { appPlatform, type AppPlatform } from "./lib/appBridge";

const DRAWINGS_PANEL_KEY = "tv:drawingsPanelVisible";
const RIGHT_PANEL_KEY = "tv:rightPanelOpen";

// Short toolbar label for an interval value ("15min" → "15m", "1day" → "D", "2week" → "2W")
function intervalToLabel(interval: string): string | undefined {
  return parseInterval(interval) ? intervalShort(interval) : undefined;
}

function AppLayout() {
  const searchParams = useSearchParams();
  const router = useRouter();
  
  const [theme, setTheme] = useState("light");
  const [selectedInterval, setSelectedInterval] = useState("15min");
  const [intervalLabel, setIntervalLabel] = useState("15m");
  const [targetTimestamp, setTargetTimestamp] = useState<number | null>(null);
  const [targetBarSpacing, setTargetBarSpacing] = useState<number | null>(null);
  // Where the chart is scrolled to / its zoom, as the user pans: kept in refs, not state —
  // updating page state on every pan/zoom frame re-rendered the whole app each frame
  const viewTimestampRef = useRef<number | null>(null);
  const viewBarSpacingRef = useRef<number | null>(null);
  const [triggerSettings, setTriggerSettings] = useState(0);
  const [isStateLoaded, setIsStateLoaded] = useState(false);
  const [activeIndicators, setActiveIndicators] = useState<{id: string, name: string, visible?: boolean, inputs?: Record<string, any>, config?: Record<string, any>}[]>([]);
  // (an indicator added: counted for Django Admin's "Features used"; not the ones a layout brings back on load)
  const indicatorsSeen = useRef({ n: 0, since: Date.now() });
  useEffect(() => {
    const seen = indicatorsSeen.current;
    if (activeIndicators.length > seen.n && Date.now() - seen.since > 5000) trackFeature("indicator");
    seen.n = activeIndicators.length;
  }, [activeIndicators.length]);
  // The order ticket docked in the right column (floating otherwise)
  const tradingUiState = useTradingUi();
  const ticketPrefsState = useTicketPrefs();
  const dockedTicketOpen = ticketPrefsState.docked && tradingUiState.dock.open;
  const [showAlertModal, setShowAlertModal] = useState(false);
  const [showIntervalModal, setShowIntervalModal] = useState(false);
  const [intervalInitialDigit, setIntervalInitialDigit] = useState("");
  // The "Change interval" quick-change dialog vs. its "Add custom interval..." form
  const [intervalCustomForm, setIntervalCustomForm] = useState(false);
  const [showSymbolSearch, setShowSymbolSearch] = useState(false);
  const [symbolSearchInitial, setSymbolSearchInitial] = useState("");
  const [showQuickSearch, setShowQuickSearch] = useState(false);
  // Narrow screens: the header's menu, the right-hand panel it opened, and whether the
  // drawing toolbar is shown (TradingView's "Drawings panel" switch, remembered)
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [mobilePanel, setMobilePanel] = useState<MobilePanel | null>(null);
  // Inside the VelorisCharts phone apps (lib/appBridge): the chart only — the app draws the header and
  // the chart bar; the drawing toolbar and the bottom panel open when it asks
  const [app, setApp] = useState<AppPlatform | null>(null);
  const [appDraw, setAppDraw] = useState(false);
  const [appBottom, setAppBottom] = useState(false);
  useEffect(() => {
    const a = appPlatform();
    setApp(a);
    if (a) document.documentElement.dataset.app = a;
  }, []);
  const [drawingsPanelVisible, setDrawingsPanelVisible] = useState(true);
  useEffect(() => {
    try { if (localStorage.getItem(DRAWINGS_PANEL_KEY) === "false") setDrawingsPanelVisible(false); } catch { /* ignore */ }
  }, []);
  // The right toolbar's panel (watchlist / alerts / object tree): clicking the open panel's
  // button again collapses it and the chart takes the width, as on TradingView (remembered)
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  useEffect(() => {
    // (a tablet in portrait, or any screen under 1000px: the panel starts closed so the chart keeps
    // the width; it opens from the right toolbar, and that choice is kept on this device)
    try {
      const saved = localStorage.getItem(RIGHT_PANEL_KEY);
      if (saved === "false" || (saved === null && window.innerWidth < 1000)) setRightPanelOpen(false);
    } catch { /* ignore */ }
  }, []);
  const setRightPanel = (open: boolean) => {
    setRightPanelOpen(open);
    try { localStorage.setItem(RIGHT_PANEL_KEY, String(open)); } catch { /* ignore */ }
  };
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  // Collab charts: the Collaborate dialog (from the chart's right-click menu or the group panel)
  const [showCollabDialog, setShowCollabDialog] = useState(false);
  const inCollab = useCollabActive();
  useEffect(() => {
    const open = () => setShowCollabDialog(true);
    window.addEventListener("tv:open-collab", open);
    return () => window.removeEventListener("tv:open-collab", open);
  }, []);
  // Create Alert opens at a given price (e.g. a drawing's, from its toolbar) or else at the
  // latest close of the symbol on the chart
  const [alertInitialPrice, setAlertInitialPrice] = useState<number | undefined>(undefined);
  // Editing an existing alert (its row's settings button or a toast's "Edit alert")
  const [editAlertId, setEditAlertId] = useState<string | undefined>(undefined);
  const openAlert = (price?: number) => {
    if (gameRules.blocks("alerts")) return;   // (switched off in the trading game being played)
    const data = (window as any).__chartFullData;
    const lastClose = Array.isArray(data) && data.length > 0 ? data[data.length - 1].close : undefined;
    setAlertInitialPrice(typeof price === "number" ? price : lastClose);
    setEditAlertId(undefined);
    setShowAlertModal(true);
  };
  // A drawing's toolbar can ask for an alert at its price, or (long/short position) an order
  useEffect(() => {
    const onAlert = (e: Event) => openAlert((e as CustomEvent).detail?.price);
    const onOrder = (e: Event) => requestTrade((e as CustomEvent).detail?.side === "sell" ? "sell" : "buy", symbolRef.current);
    const onEditAlert = (e: Event) => { const id = (e as CustomEvent).detail?.id; if (id) { setEditAlertId(id); setShowAlertModal(true); } };
    window.addEventListener("tv:create-alert", onAlert);
    window.addEventListener("tv:edit-alert", onEditAlert);
    window.addEventListener("tv:open-order-panel", onOrder);
    return () => {
      window.removeEventListener("tv:create-alert", onAlert);
      window.removeEventListener("tv:edit-alert", onEditAlert);
      window.removeEventListener("tv:open-order-panel", onOrder);
    };
  }, []);
  // The docked order ticket opens in the same column, so it shows even while the panel is collapsed
  const showRightPanel = rightPanelOpen || dockedTicketOpen;

  const toggleDrawingsPanel = () => {
    setDrawingsPanelVisible(prev => {
      try { localStorage.setItem(DRAWINGS_PANEL_KEY, String(!prev)); } catch { /* ignore */ }
      return !prev;
    });
  };
  const [activeSidebarPanel, setActiveSidebarPanel] = useState("watchlist");
  // The Chats panel's open conversation (a name clicked in a collab's group chat opens one)
  const [openChat, setOpenChat] = useState<OpenChat | null>(null);
  useEffect(() => {
    const open = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (!d?.token || (!d?.uid && !d?.group)) return;
      setOpenChat(d.group ? { token: d.token, group: true } : { token: d.token, uid: d.uid });
      setPanelsHidden(false);
      setActiveSidebarPanel("chats");
      setRightPanel(true);
    };
    window.addEventListener("tv:open-dm", open);
    return () => window.removeEventListener("tv:open-dm", open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The chart's right-click "Object tree" (and anything else) can open a right-panel page
  useEffect(() => {
    const open = (e: Event) => {
      const id = (e as CustomEvent).detail;
      if (typeof id !== "string") return;
      setPanelsHidden(false);
      setActiveSidebarPanel(id);
      setRightPanel(true);
    };
    window.addEventListener("tv:open-sidebar-panel", open);
    // (/chart?chats=1: the unread-messages toast from another page opens the Chats panel)
    if (new URLSearchParams(window.location.search).get("chats") === "1") setTimeout(() => open(new CustomEvent("x", { detail: "chats" })), 0);
    // (/chart?game=<token>: a trading game's link opens the Games panel on it; …&watch=<uid> is
    // the organiser watching a player: GameWatcher)
    const q = new URLSearchParams(window.location.search);
    if (q.get("game") && !q.get("watch")) setTimeout(() => open(new CustomEvent("x", { detail: "games" })), 0);
    return () => window.removeEventListener("tv:open-sidebar-panel", open);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A trading game's clean layout (the side panels hidden while playing), and the Pine Editor
  // when the game switches it off
  useEffect(() => {
    const on = (e: Event) => setPanelsHidden(!!(e as CustomEvent).detail?.clean);
    window.addEventListener("tv:game-layout", on);
    return () => window.removeEventListener("tv:game-layout", on);
  }, []);
  // The Pine Editor's place and state live in a store it shares with the bottom panel (split view,
  // bottom tab, collapse); the right toolbar's Pine button opens it, or collapses / restores it
  const pine = pineDock.useValue();
  const showPineEditor = pine.open;
  const pineVisible = pine.open && !pine.collapsed;
  const setShowPineEditor = (v: boolean | ((open: boolean) => boolean)) => {
    const cur = pineDock.get();
    const next = typeof v === "function" ? v(cur.open && !cur.collapsed) : v;
    if (next && gameRules.blocks("pine")) return;   // (switched off in the trading game being played)
    if (!next) { if (cur.open) pineDock.set({ collapsed: true }); return; }
    if (cur.open) pineDock.set({ collapsed: false }); else openPine();
  };
  const closePineEditor = () => pineDock.set({ open: false, collapsed: false, maximized: false });
  // The layout's own width (narrower than the window in split view), for the header's compact rules
  const [winW, setWinW] = useState(1440);
  useEffect(() => {
    const on = () => setWinW(window.innerWidth);
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  // The Calendar window (right toolbar → Calendars): an overlay, or a split view like the Pine Editor's.
  // One of the two at a time: opening one collapses the other
  const cal = calendarDock.useValue();
  const calVisible = cal.open && !cal.collapsed;
  const prevPineVisible = useRef(pineVisible), prevCalVisible = useRef(calVisible);
  useEffect(() => {
    if (calVisible && !prevCalVisible.current && pineVisible && pine.mode !== "bottom") pineDock.set({ collapsed: true });
    else if (pineVisible && !prevPineVisible.current && calVisible && pine.mode !== "bottom") calendarDock.set({ collapsed: true });
    prevPineVisible.current = pineVisible; prevCalVisible.current = calVisible;
  }, [pineVisible, calVisible, pine.mode]);
  const calSplitW = calVisible && cal.mode === "split" && !cal.maximized ? (cal.width || defaultCalendarWidth()) : 0;
  // The merge branch's features (chats, community, layout redesign, floating…): premium with the extras
  const extras = usePremiumExtras();
  // Floating panels, chart, Pine Editor, bottom panel (lib/floatingPanels)
  const floating = useFloating();
  const panelWidths = usePanelWidths();
  // The top bar's height (dragged at its bottom edge): the page's own header height, which the grid and
  // a Redesign layout both read
  useEffect(() => {
    const root = document.documentElement;
    if (extras && panelWidths.top) root.style.setProperty("--tv-header-height", `${panelWidths.top}px`);
    else root.style.removeProperty("--tv-header-height");
  }, [extras, panelWidths.top]);
  const splitW = Math.max(calSplitW, pineVisible && pine.mode === "split" && !pine.maximized && !(extras && floating.pine) ? (pine.width || defaultPineWidth()) : 0);
  const layoutW = winW - splitW;
  const headerRef = useFitHeader();
  const layoutWidthClass = splitW ? `${layoutW <= 1150 ? "tv-lw-1150" : ""} ${layoutW <= 1000 ? "tv-lw-1000" : ""}` : "";
  // Lets the on-chart Pine script legend row's icons reopen the editor
  // without ChartContainer needing to own the editor's open state. The
  // "{}" icon includes the exact running script's code/name in the event so
  // the editor opens showing THAT script, not whatever it last had.
  const [pineOpenRequest, setPineOpenRequest] = useState<{ code?: string; scriptName?: string; language?: ScriptLanguage; key: number } | null>(null);
  useEffect(() => {
    const openPineEditor = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      setPineOpenRequest({ code: detail.code, scriptName: detail.scriptName, language: detail.language, key: Date.now() });
      setShowPineEditor(true);
    };
    window.addEventListener("tv:open-pine-editor", openPineEditor);
    return () => window.removeEventListener("tv:open-pine-editor", openPineEditor);
  }, []);
  const [panelsHidden, setPanelsHidden] = useState(false);
  const [showPanelsHiddenToast, setShowPanelsHiddenToast] = useState(false);

  // Initialize symbol from URL or default to AAPL
  const [symbol, setSymbol] = useState(() => { const u = searchParams.get("symbol"); return u && (!OWN_DATA_ONLY || isOwnSymbol(u)) ? u : "XAU/USD"; });
  // (VelorisCharts: a symbol only TwelveData has, from a link or a saved layout, becomes gold)
  useEffect(() => { if (OWN_DATA_ONLY && !isOwnSymbol(symbol)) setSymbol("XAU/USD"); }, [symbol]);
  // the symbol the page was opened for (?symbol=…): it wins over the saved chart's on opening
  const urlSymbolAtOpen = useRef(searchParams.get("symbol") || "");
  const { mode, enterSelectMode, hasStarted, getReplayTime } = useReplay();
  const [leaveReplayOpen, setLeaveReplayOpen] = useState(false);

  // Refs to always have latest values for debounced/async callbacks
  const symbolRef = useRef(symbol);
  useEffect(() => { symbolRef.current = symbol; }, [symbol]);
  const intervalRef = useRef(selectedInterval);
  useEffect(() => { intervalRef.current = selectedInterval; }, [selectedInterval]);

  // ── Chart layouts (Layout setup / Manage layouts): the grid of charts, which one is active,
  // and "Sync in layout". The page's symbol / interval are the active chart's.
  const layoutState = layoutStore.useValue();
  const workingLayout = layoutState.working;
  // The layout once the page's chart state is known (and a shared layout link opens as a copy)
  const layoutReady = useRef(false);
  useEffect(() => {
    if (!isStateLoaded || layoutReady.current) return;
    layoutReady.current = true;
    let legacy: string | undefined;
    try { legacy = localStorage.getItem("tv:layoutName") || undefined; } catch { /* ignore */ }
    ensureLayout({ symbol, interval: selectedInterval, intervalLabel }, legacy);
    const shared = readSharedLayout(searchParams.get("layout"));
    if (shared) {
      const l = { ...newLayout(`${shared.name || "Unnamed"} (shared)`, shared.cells[0]), ...shared, name: `${shared.name || "Unnamed"} (shared)` };
      const s0 = layoutStore.get();
      const copy = { ...l, id: Math.random().toString(36).slice(2, 10), savedAt: Date.now(), shared: false };
      layoutStore.set({ layouts: [...s0.layouts, copy], working: copy, currentId: copy.id, recent: [copy.id, ...s0.recent] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStateLoaded]);
  // The page follows the active chart when the layout or the active chart changes
  const followedKey = useRef("");
  useEffect(() => {
    if (!workingLayout) return;
    const key = `${workingLayout.id}:${workingLayout.active}`;
    if (followedKey.current === key) return;
    const first = followedKey.current === "";
    followedKey.current = key;
    // (a page opened for a symbol, from the screener say, shows that symbol, not the saved chart's)
    if (first && urlSymbolAtOpen.current) return;
    const cell = workingLayout.cells[workingLayout.active] || workingLayout.cells[0];
    if (!cell) return;
    if (cell.symbol !== symbolRef.current) setSymbol(cell.symbol);
    // (an interval saved as its label, e.g. "15m" from an older bug, isn't applied)
    if (cell.interval !== intervalRef.current && parseInterval(cell.interval)) { setSelectedInterval(cell.interval); setIntervalLabel(intervalShort(cell.interval)); }
  }, [workingLayout]);
  // …and the active chart follows the page (symbol search, interval menu, …), with Sync in layout
  useEffect(() => {
    const w = layoutStore.get().working;
    if (!w || followedKey.current !== `${w.id}:${w.active}`) return;
    const cur = w.cells[w.active];
    if (cur && cur.symbol === symbol && cur.interval === selectedInterval && cur.intervalLabel === intervalLabel) return;
    layouts.update(l => ({
      cells: l.cells.map((c, i) => {
        if (i === l.active) return { symbol, interval: selectedInterval, intervalLabel };
        return {
          ...c,
          ...(l.sync.symbol ? { symbol } : {}),
          ...(l.sync.interval ? { interval: selectedInterval, intervalLabel } : {}),
        };
      }),
    }));
  }, [symbol, selectedInterval, intervalLabel]);
  // Crosshair / time / date range sync (the charts read these while they draw)
  useEffect(() => {
    const w = workingLayout;
    setLayoutSync({ multi: !!w && w.cells.length > 1, crosshair: !!w?.sync.crosshair, time: !!w?.sync.time, dateRange: !!w?.sync.dateRange });
  }, [workingLayout]);
  // Manage layouts → Open layout… / a recent one, Create new layout…
  useEffect(() => {
    const onOpen = (e: Event) => { const id = (e as CustomEvent).detail; if (typeof id === "string") layouts.open(id); };
    const onCreate = () => layouts.create({ symbol: symbolRef.current, interval: intervalRef.current, intervalLabel: intervalLabelRef.current });
    window.addEventListener("tv:layout-open", onOpen);
    window.addEventListener("tv:layout-create", onCreate);
    return () => { window.removeEventListener("tv:layout-open", onOpen); window.removeEventListener("tv:layout-create", onCreate); };
  }, []);
  const intervalLabelRef = useRef(intervalLabel);
  intervalLabelRef.current = intervalLabel;
  const hasLoadedOnce = useRef(false);
  // Whose saved chart state (symbol, timeframe, view, indicators) has been read from the server:
  // nothing of it is saved for a user before that. On a browser whose data was cleared, the chart
  // first shows the (empty) local copy; saving that before the account's state had loaded wiped the
  // account's indicators
  const [stateOwner, setStateOwner] = useState<string | null>(null);
  const stateOwnerRef = useRef<string | null>(null);
  stateOwnerRef.current = stateOwner;

  // The URL mirrors the symbol. It's written synchronously: an async router round-trip could
  // land after a newer pick and flip the chart back to the older symbol, over and over. While the
  // chart first settles (the address has no symbol yet, or the saved chart's symbol is loading in
  // its first seconds) it's written in place, so one Back leaves the chart; a symbol picked after
  // that is a step of its own (Back returns to the one before).
  const openedAt = useRef(Date.now());
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("symbol") === symbol) return;
    const settling = !url.searchParams.get("symbol") || Date.now() - openedAt.current < 5000;
    url.searchParams.set("symbol", symbol);
    if (settling) window.history.replaceState(window.history.state, "", url);
    else window.history.pushState(null, "", url);
  }, [symbol]);

  // ...and it's read back only on the browser's Back/Forward
  useEffect(() => {
    const onPop = () => {
      const urlSymbol = new URLSearchParams(window.location.search).get("symbol");
      if (urlSymbol) setSymbol(urlSymbol);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    document.title = `${displaySymbol(symbol)} | VelorisCharts`;
  }, [symbol]);

  // Paper trading follows the chart's symbol; the account manager can switch it
  useEffect(() => { tradingUi.set({ chartSymbol: symbol }); }, [symbol]);
  useEffect(() => {
    const onSet = (e: Event) => { const sym = (e as CustomEvent).detail?.symbol; if (typeof sym === "string" && sym) setSymbol(sym); };
    window.addEventListener("tv:set-symbol", onSet);
    return () => window.removeEventListener("tv:set-symbol", onSet);
  }, []);
  // The theme is remembered (the layout's inline script applies it before the first paint)
  // (nothing is saved until the page holds the saved theme: saving the starting "light" first
  // overwrote a dark one — in development, where effects run twice, every reload came back light)
  const themeLoaded = useRef(false);
  const themeToLoad = useRef<string | null>(null);
  useEffect(() => {
    try { const t = localStorage.getItem("tv:theme"); if (t === "dark" || t === "light") { themeToLoad.current = t; setTheme(t); } } catch { /* ignore */ }
    themeLoaded.current = true;
  }, []);
  useEffect(() => {
    if (themeToLoad.current && theme !== themeToLoad.current) return;   // still the starting theme
    themeToLoad.current = null;
    document.documentElement.setAttribute("data-theme", theme);
    if (themeLoaded.current) { try { localStorage.setItem("tv:theme", theme); } catch { /* ignore */ } }
  }, [theme]);

  // The site theme (Settings → Canvas → Site theme) sits on a light or dark base: when the
  // chart settings move to another base (a theme picked, the dialog's Cancel, a template, the
  // account's settings arriving), the page follows
  useEffect(() => {
    let last = chartSettings.get().colorsTheme;
    return chartSettings.subscribe(() => {
      const want = chartSettings.get().colorsTheme;
      if (want === last) return;
      last = want;
      setTheme(prev => (prev === want ? prev : want));
    });
  }, []);

  // Plain light / dark: back to the classic look (a theme's candles would suit only its own canvas)
  const toggleTheme = () => {
    const cs = chartSettings.get();
    if (cs.siteTheme && cs.siteTheme !== CLASSIC_ID) {
      chartSettings.set({ siteTheme: CLASSIC_ID, candle: { ...cs.candle, upColor: "#089981", downColor: "#f23645", borderUpColor: "#089981", borderDownColor: "#f23645", wickUpColor: "#089981", wickDownColor: "#f23645" } });
    }
    setTheme(prev => (prev === "light" ? "dark" : "light"));
  };
  // The voice assistant switches the theme (tv:set-theme { theme: "light" | "dark" })
  useEffect(() => {
    const on = (e: Event) => { const t = (e as CustomEvent).detail?.theme; if (t === "light" || t === "dark") setTheme(t); };
    window.addEventListener("tv:set-theme", on);
    return () => window.removeEventListener("tv:set-theme", on);
  }, []);

  // Esc always restores hidden panels, regardless of focus
  useEffect(() => {
    if (!panelsHidden) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPanelsHidden(false);
        setShowPanelsHiddenToast(false);
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [panelsHidden]);

  // Auto-fade the "panels hidden" toast a few seconds after hiding
  useEffect(() => {
    if (!showPanelsHiddenToast) return;
    const timer = setTimeout(() => setShowPanelsHiddenToast(false), 3000);
    return () => clearTimeout(timer);
  }, [showPanelsHiddenToast]);

  const togglePanelsHidden = () => {
    setPanelsHidden(prev => {
      const next = !prev;
      setShowPanelsHiddenToast(next);
      return next;
    });
  };

  // Global keydown: TradingView keyboard shortcuts for navigation/UI
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger if user is typing in an input/textarea, a contenteditable
      // area (e.g. the CodeMirror-based Pine Editor), or a modal is open
      const target = e.target as HTMLElement;
      const tag = target?.tagName;
      if (isTypingTarget(target)) return;
      if (showAlertModal || showIntervalModal || showSymbolSearch || showQuickSearch || showMobileMenu || showShortcuts) return;

      // --- Ctrl/Cmd shortcuts ---
      if (e.ctrlKey || e.metaKey) {
        // Ctrl+Alt+S = download chart image, Ctrl+Shift+S = copy chart image
        // (matched on e.code so Alt/Shift don't change which letter the key reports)
        if (e.code === 'KeyS' && e.altKey) { e.preventDefault(); runSnapshotRef.current('download'); return; }
        if (e.code === 'KeyS' && e.shiftKey) { e.preventDefault(); runSnapshotRef.current('copy-image'); return; }
        // Ctrl+S = Save (prevent browser save dialog)
        if (e.key === 's') {
          e.preventDefault();
          saveLayoutRef.current();
          return;
        }
        // Ctrl+K = Quick search (drawings, functions and settings)
        if (e.key === 'k') {
          e.preventDefault();
          setShowQuickSearch(true);
          return;
        }
        // Ctrl+/ = Keyboard shortcuts
        if (e.key === '/') {
          e.preventDefault();
          setShowShortcuts(true);
          return;
        }
        return;
      }

      // --- Alt shortcuts (UI actions) ---
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const key = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();   // (the key itself: on a Mac Option changes e.key, ⌥T = †)
        // Alt+A = Add Alert
        if (key === 'a') {
          e.preventDefault();
          openAlert();
          return;
        }
        // Alt+G = Go to date (the bottom bar's calendar dialog)
        if (key === 'g') {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('tv:open-goto'));
          return;
        }
        // Alt+R = Reset chart view (default zoom at the latest bars, auto price scale)
        if (key === 'r') {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('tv:reset-chart-view'));
          return;
        }
        // Alt+W = Add current symbol to watchlist
        if (key === 'w') {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('tv:add-to-watchlist', { detail: symbol }));
          return;
        }
        // Alt+S = copy a link to the chart image
        if (e.code === 'KeyS') {
          e.preventDefault();
          runSnapshotRef.current('copy-link');
          return;
        }
        return;
      }

      // --- Simple key shortcuts ---
      // / = Open indicators modal
      if (e.key === '/') {
        e.preventDefault();
        // Trigger indicators modal by simulating a click on the Indicators button
        // We'll dispatch a custom event that TopBar listens to
        window.dispatchEvent(new CustomEvent('tv:open-indicators'));
        return;
      }

      // Numbers = Open interval quick-change dialog (TradingView's "Change interval")
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setIntervalInitialDigit(e.key);
        setIntervalCustomForm(false);
        setShowIntervalModal(true);
        return;
      }

      // Shift+B / Shift+S = Market buy / Market sell (opens the order panel to that side)
      if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const key = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();   // (the key itself: on a Mac Option changes e.key, ⌥T = †)
        if (key === 'b') { e.preventDefault(); requestTrade('buy', symbolRef.current); return; }
        if (key === 's') { e.preventDefault(); requestTrade('sell', symbolRef.current); return; }
        // Shift+F = hide/show all panels (same as the fullscreen-style toggle button)
        if (key === 'f') { e.preventDefault(); togglePanelsHidden(); return; }
        // Shift+W = the watchlist's "Open list…" dialog (showing the watchlist first if needed;
        // the flag covers the watchlist mounting after this event)
        if (key === 'w') {
          e.preventDefault();
          setPanelsHidden(false);
          setActiveSidebarPanel('watchlist');
          setRightPanel(true);
          (window as any).__tvOpenListPending = true;
          window.dispatchEvent(new CustomEvent('tv:open-list-dialog'));
          return;
        }
      }

      // Space / Shift+Space = the watchlist's next / previous symbol (round the end of the list), as
      // on TradingView. In replay Space plays / pauses instead (the replay's own shortcut).
      if (e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (mode !== 'idle') return;
        const wl = watchlists.get();
        const list = wl.lists.find(l => l.id === wl.activeId) || wl.lists[0];
        const syms = list ? listSymbols(list) : [];
        if (!syms.length) return;
        e.preventDefault();
        const i = syms.findIndex(x => sameSymbol(x, symbol));
        setSymbol(i < 0 ? syms[0] : syms[(i + (e.shiftKey ? -1 : 1) + syms.length) % syms.length]);
        return;
      }

      // Typing a letter (with or without Shift) while nothing is focused and no
      // dialog is open = open symbol search, pre-filled with what was just typed
      if (/^[a-zA-Z]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setSymbolSearchInitial(e.key.toUpperCase());
        setShowSymbolSearch(true);
        return;
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showAlertModal, showIntervalModal, showSymbolSearch, showQuickSearch, showMobileMenu, showShortcuts, symbol, mode]);

  const handleIntervalChange = (interval: string, label?: string) => {
    if (!requireInterval(interval)) return;   // 30s and custom intervals are premium
    // (a trading game that keeps everyone on its timeframe)
    const gp = gamePlay.get();
    const giv = gp.chart?.interval || gp.game?.interval || "";   // (the game's chart being played)
    if (gp.phase === "playing" && gp.game && interval !== giv && gameRules.blocks("timeframe")) return;
    if (gp.phase === "playing" && gp.game && !gameRules.allowInterval(interval, giv, gp.game.allowed_intervals)) return;
    setSelectedInterval(interval);
    if (label) setIntervalLabel(label);
  };

  // The "Change interval" quick-change dialog, pre-filled from the chart's current interval
  const openQuickChangeInterval = () => {
    setIntervalInitialDigit("");
    setIntervalCustomForm(false);
    setShowIntervalModal(true);
  };

  // Bottom bar date ranges: switch to the range's interval here; the chart then shows the
  // range itself once that interval's bars are loaded (it listens to the same event)
  const handleIntervalChangeRef = useRef(handleIntervalChange);
  handleIntervalChangeRef.current = handleIntervalChange;
  useEffect(() => {
    const onRange = (e: Event) => {
      const next = (e as CustomEvent).detail?.interval;
      if (next && next !== intervalRef.current) handleIntervalChangeRef.current(next, intervalToLabel(next));
    };
    window.addEventListener('tv:apply-date-range', onRange);
    return () => window.removeEventListener('tv:apply-date-range', onRange);
  }, []);

  const { user } = useAuth();
  // Alt / Option + Shift shortcuts for VelorisCharts's own features (lib/appShortcuts)
  const shortcutCtx = useRef({ uid: null as string | null, extras: false });
  shortcutCtx.current = { uid: user?.uid || null, extras };
  // (the user's own keys first: lib/shortcuts sends a rebound shortcut's original keys on to its handler)
  useEffect(() => installShortcutRemapper(() => shortcutCtx.current), []);
  useEffect(() => installFeatureShortcuts(() => shortcutCtx.current), []);
  // voice: "open the screener", "open the Pine screener"
  useEffect(() => {
    registerVoiceCommands("screeners", [
      { id: "open-screener", run: () => setScreenerDock("screener") },
      { id: "open-pine-screener", run: () => setScreenerDock("pine") },
      { id: "open-weekly-recap", run: () => { window.open("/recap", "_blank"); } },
    ]);
    return () => registerVoiceCommands("screeners", null);
  }, []);

  // Without premium (an account whose access ended, or signed out), what the chart opened with is
  // brought within the free plan, with the popup saying why: a 30s / custom interval becomes the
  // nearest standard one, and indicators and charts in the layout beyond the free 3 are dropped.
  // Nothing happens until it's known whether they're premium. In a collab the timeframe and the
  // indicators are the room's (set by whoever may change them, e.g. a 30s chart): everyone in it
  // sees them as they are — only their own choices are held to their plan.
  const { plan: accessPlan } = useAccess();
  const inCollabChart = useCollabChartActive();
  useEffect(() => {
    if (!isStateLoaded || !accessPlan) return;
    if (!inCollabChart && intervalLocked(selectedInterval)) {
      const secs = intervalSeconds(selectedInterval) || 60;
      const dist = (v: string) => Math.abs(Math.log(intervalSeconds(v) / secs));
      const free = SECTIONS.flatMap(sec => sec.standard).filter(v => isIntervalAvailable(v) && !intervalLocked(v) && intervalSeconds(v) > 0);
      const next = free.reduce((best, v) => (dist(v) < dist(best) ? v : best), "1min");
      requireFeature(intervalFeature(selectedInterval)!);
      setSelectedInterval(next);
      setIntervalLabel(intervalToLabel(next) || intervalShort(next));
    }
    const maxIndicators = featureLimit("indicators");
    if (!inCollabChart && activeIndicators.length > maxIndicators) {
      requireRoom("indicators", activeIndicators.length);
      setActiveIndicators(prev => prev.slice(0, maxIndicators));
    }
    const maxCharts = featureLimit("charts");
    const w = layoutStore.get().working;
    if (w && w.cells.length > maxCharts) {
      const row = [...LAYOUT_ROWS].reverse().find(r => r.charts <= maxCharts);
      if (row) {
        requireRoom("charts", w.cells.length);
        layouts.update(l => ({ grid: row.layouts[0].id, cells: l.cells.slice(0, row.charts), active: Math.min(l.active, row.charts - 1) }));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStateLoaded, accessPlan, selectedInterval, activeIndicators.length, workingLayout?.cells.length, inCollabChart]);
  // "Save this replay" is kept in the account: load this user's (and send any saved here before)
  useEffect(() => { setSavedReplayUser(user?.uid ?? null); }, [user?.uid]);
  // (a saved or linked chart on another feed's crypto name, BTC/USD…: our own pair instead)
  useEffect(() => { const c = ourCrypto(symbol); if (c && c !== symbol) setSymbol(c); }, [symbol]);
  // (which second timeframes build: every one for crypto, lib/intervals)
  setIntervalSymbol(symbol);
  // The merge branch's features (chats, community, layout redesign…): premium with the extras
  // Floating panels (premium with the extras): which float, and the dock they pop out of
  const dockRef = useRef<HTMLElement | null>(null);
  const activePanelRef = useRef<string>("");
  activePanelRef.current = activeSidebarPanel;
  useEffect(() => {
    const on = (e: Event) => {
      const id = (e as CustomEvent).detail?.id;
      if (!extras || typeof id !== "string" || !id) return;
      if (isFloating(id)) { dockPanel(id); setActiveSidebarPanel(id); setRightPanel(true); return; }
      const src = PANEL_TITLES[id] ? dockRef.current : document.querySelector<HTMLElement>(`[data-float-src="${id}"]`);
      floatPanel(id, src?.getBoundingClientRect());
      // (the dock closes when the panel it showed pops out)
      if (PANEL_TITLES[id] && (activePanelRef.current === id || (!activePanelRef.current && id === "watchlist"))) setRightPanel(false);
    };
    window.addEventListener(FLOAT_EVENT, on);
    return () => window.removeEventListener(FLOAT_EVENT, on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extras]);
  // Links from the Community pages: /?chat=<token> opens that one-to-one chat; /?addScript=<id>
  // adds a published script to the chart once its bars are in
  useEffect(() => {
    if (!user?.uid || !extras) return;
    const url = new URL(window.location.href);
    const chat = url.searchParams.get("chat");
    const scriptId = Number(url.searchParams.get("addScript"));
    if (!chat && !(scriptId > 0)) return;
    url.searchParams.delete("chat");
    url.searchParams.delete("addScript");
    window.history.replaceState(null, "", url.toString());
    if (chat) setTimeout(() => window.dispatchEvent(new CustomEvent("tv:open-dm", { detail: { token: chat, group: true } })), 500);
    if (scriptId > 0) {
      let tries = 0;
      const wait = setInterval(async () => {
        if (++tries > 120) { clearInterval(wait); return; }
        if (!((window as any).__chartFullData?.length > 0)) return;
        clearInterval(wait);
        try {
          const s = await getScript(user.uid, scriptId, true);
          window.dispatchEvent(new CustomEvent(ADD_SCRIPT_EVENT, { detail: s.code ? { code: s.code, language: s.language, scriptName: s.name } : { compiled: s.compiled, language: "pine", scriptName: s.name } }));
        } catch (e) { console.warn("Couldn't add the script:", e); }
      }, 500);
      return () => clearInterval(wait);
    }
  }, [user?.uid, extras]);

  // Shape settings dialogs shrink to fit a small window (lib/fitDialogs)
  useEffect(() => installDialogFit(), []);

  const { runSnapshot, toastElement: snapshotToast } = useChartSnapshot({ symbol, intervalLabel, theme });
  const runSnapshotRef = useRef(runSnapshot);
  runSnapshotRef.current = runSnapshot;

  // The chart's indicators as last kept in this browser (signed out, or the backend unreachable)
  const restoreLocalIndicators = () => {
    try {
      const saved = JSON.parse(localStorage.getItem('tv:indicators') || 'null');
      if (Array.isArray(saved) && saved.every((i: any) => i && typeof i.id === 'string' && typeof i.name === 'string')) setActiveIndicators(saved);
    } catch { /* none kept */ }
  };

  // The chart's view (centre bar and zoom) as last kept in this browser: signed out, the backend
  // unreachable, or it has none yet
  const restoreLocalView = () => {
    try {
      const v = JSON.parse(localStorage.getItem('tv:chartView') || 'null');
      if (v && typeof v.timestamp === 'number') { setTargetTimestamp(v.timestamp); viewTimestampRef.current = v.timestamp; }
      if (v && typeof v.bar_spacing === 'number' && v.bar_spacing > 0) { setTargetBarSpacing(v.bar_spacing); viewBarSpacingRef.current = v.bar_spacing; }
    } catch { /* none kept */ }
  };

  // A collab's own view in this browser (kept per collab link, apart from this user's chart): its
  // symbol, timeframe, centre bar and zoom, so reloading a collab comes back where you were
  const collabToken = () => new URLSearchParams(window.location.search).get("collab") || collab.get().token || "";
  const restoreCollabView = (token: string) => {
    try {
      const v = JSON.parse(localStorage.getItem(`tv:collabView:${token}`) || 'null');
      if (!v) return;
      if (typeof v.symbol === 'string' && v.symbol) setSymbol(v.symbol);
      const label = typeof v.interval === 'string' ? intervalToLabel(v.interval) : undefined;
      if (label) { setSelectedInterval(v.interval); setIntervalLabel(label); }
      if (typeof v.timestamp === 'number') { setTargetTimestamp(v.timestamp); viewTimestampRef.current = v.timestamp; }
      if (typeof v.bar_spacing === 'number' && v.bar_spacing > 0) { setTargetBarSpacing(v.bar_spacing); viewBarSpacingRef.current = v.bar_spacing; }
    } catch { /* none kept */ }
  };
  const saveCollabView = (timestamp: number | null, barSpacing: number | null) => {
    const token = collabToken();
    if (!token || timestamp == null) return;
    try { localStorage.setItem(`tv:collabView:${token}`, JSON.stringify({ symbol: symbolRef.current, interval: intervalRef.current, timestamp, bar_spacing: barSpacing })); } catch { /* full */ }
  };
  // The view a page opens with: a collab link's own, else this browser's
  const restoreView = () => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("collab");
    if (token) restoreCollabView(token);
    else if (!params.has("session")) restoreLocalView();   // a session places the chart itself
  };

  // Load Chart State from Django Backend (a failed read is tried again a few times; until it's
  // read, nothing is saved over it)
  useEffect(() => {
    if (user) {
      let gone = false;
      setStateOwner(null);
      const read = async () => {
        let lastErr: any = null;
        for (const wait of [0, 1500, 4000, 10000]) {
          if (wait) await new Promise(r => setTimeout(r, wait));
          if (gone) throw new Error("superseded");
          try {
            const res = await backendFetch(`${BACKEND_URL}/api/users/chart_state/${user.uid}/`);
            if (res.ok) return res.json();
            lastErr = new Error(`HTTP error! status: ${res.status}`);
          } catch (e) { lastErr = e; }
          // (meanwhile the chart opens with this browser's copy)
          if (!wait) { restoreLocalIndicators(); restoreView(); setIsStateLoaded(true); }
        }
        throw lastErr;
      };
      read()
        .then(data => {
          if (gone) return;
          // (a backtest session being opened picks its own symbol and timeframe; so does a collab
          // link: the room's chart where this user last was in that collab — their own chart's
          // view doesn't carry into it)
          const params = new URLSearchParams(window.location.search);
          const openingCollab = params.has("collab");
          const openingSession = params.has("session") || openingCollab;
          if (data.symbol && !openingSession && !urlSymbolAtOpen.current) setSymbol(data.symbol);
          // Only an interval the app knows ("15min", not the label "15m" older saves can hold)
          const label = data.interval ? intervalToLabel(data.interval) : undefined;
          if (label && !openingSession) {
            setSelectedInterval(data.interval);
            setIntervalLabel(label);
          }
          if (openingCollab) restoreCollabView(params.get("collab") || "");
          // (a backtest session places the chart at its own bar: this user's view would fight it)
          else if (!params.has("session")) {
            if (data.timestamp) { setTargetTimestamp(data.timestamp); viewTimestampRef.current = data.timestamp; }
            if (data.bar_spacing) { setTargetBarSpacing(data.bar_spacing); viewBarSpacingRef.current = data.bar_spacing; }
            if (!data.timestamp) restoreLocalView();
          }
          if (data.indicators && Array.isArray(data.indicators) && data.indicators.length > 0) {
            setActiveIndicators(data.indicators);
          }
          setStateOwner(user.uid);
        })
        // the backend being down or failing just means the chart opens with what this browser kept
        // (and none of it is saved to the account)
        .catch(err => { if (!gone) console.warn("Chart state not loaded, using this browser's:", err?.message); })
        .finally(() => { if (!gone) setIsStateLoaded(true); });
      return () => { gone = true; };
    } else {
      restoreLocalIndicators();
      restoreView();
      setIsStateLoaded(true);
    }
  }, [user]);

  // This browser's copy of the indicators (and, through cloud sync, the account's)
  useEffect(() => {
    if (!isStateLoaded) return;
    try { localStorage.setItem('tv:indicators', JSON.stringify(activeIndicators)); } catch { /* full */ }
  }, [activeIndicators, isStateLoaded]);

  // Save chart state when symbol or interval changes (skip initial load)
  useEffect(() => {
    // (in a collab the chart is the room's: nothing of it is saved as this user's own chart)
    if (user && isStateLoaded && stateOwner === user.uid && !collab.chartActive) {
      // Skip the very first fire (when isStateLoaded transitions to true with loaded values)
      if (!hasLoadedOnce.current) {
        hasLoadedOnce.current = true;
        return;
      }
      // Cancel any pending onChartStateChange save to prevent stale-closure overwrites
      clearTimeout((window as any).__saveChartStateTimer);
      const timer = setTimeout(() => {
        console.log(`[Page] Saving state on symbol/interval change: ${symbol} / ${selectedInterval}`);
        backendFetch(`${BACKEND_URL}/api/users/chart_state/${user.uid}/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            symbol, 
            interval: selectedInterval,
            timestamp: viewTimestampRef.current,
            bar_spacing: viewBarSpacingRef.current
          })
        }).catch(err => console.warn("[Page] Failed to save state on symbol/interval change", err));
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [symbol, selectedInterval, user, isStateLoaded, stateOwner]);

  // Save indicators when they change
  useEffect(() => {
    if (user && isStateLoaded && stateOwner === user.uid && hasLoadedOnce.current && !collab.chartActive) {
      const timer = setTimeout(() => {
        console.log(`[Page] Saving indicators: ${activeIndicators.length} indicators`);
        backendFetch(`${BACKEND_URL}/api/users/chart_state/${user.uid}/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ 
            symbol, 
            interval: selectedInterval,
            indicators: activeIndicators
          })
        }).catch(err => console.warn("[Page] Failed to save indicators", err));
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [activeIndicators, user, isStateLoaded, stateOwner]);

  // Save chart state on page unload (beforeunload) so the last state is always captured
  useEffect(() => {
    if (!user) return;
    const handleBeforeUnload = () => {
      // the room's chart isn't this user's own: kept as that collab's view instead
      if (collab.chartActive) { saveCollabView(viewTimestampRef.current, viewBarSpacingRef.current); return; }
      if (stateOwnerRef.current !== user.uid) return;   // (their saved state hasn't been read yet)
      const payload = JSON.stringify({
        symbol,
        interval: selectedInterval,
        timestamp: viewTimestampRef.current,
        bar_spacing: viewBarSpacingRef.current,
        indicators: activeIndicators
      });
      // Use sendBeacon for reliable delivery during page unload
      navigator.sendBeacon(
        `${BACKEND_URL}/api/users/chart_state/${user.uid}/?session_key=${encodeURIComponent(sessionKey())}`,
        new Blob([payload], { type: 'application/json' })
      );
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [user, symbol, selectedInterval, activeIndicators]);

  // Header "Save" / Ctrl+S: write the current layout to the account right away (signed out → sign in).
  // "Publish": sharing ideas needs an account; there is no ideas feed to publish to yet.
  // Kept in a ref so the window listeners always see the latest symbol/interval/indicators.
  const [headerToast, setHeaderToast] = useState<string | null>(null);
  useEffect(() => {
    if (!headerToast) return;
    const timer = setTimeout(() => setHeaderToast(null), 3000);
    return () => clearTimeout(timer);
  }, [headerToast]);
  // (a short message from anywhere on the page: tv:toast { text }, e.g. lib/positionOrders)
  useEffect(() => {
    const on = (e: Event) => { const t = (e as CustomEvent).detail?.text; if (typeof t === "string" && t) setHeaderToast(t); };
    window.addEventListener("tv:toast", on);
    return () => window.removeEventListener("tv:toast", on);
  }, []);
  const userRef = useRef(user);
  userRef.current = user;
  const saveLayoutRef = useRef<() => void>(() => {});
  saveLayoutRef.current = () => {
    trackFeature("layout");
    layouts.save();
    // Signed out, the layout is still kept on this device: stay on the chart
    if (!user) { setHeaderToast("Chart layout saved"); return; }
    clearTimeout((window as any).__saveChartStateTimer);
    backendFetch(`${BACKEND_URL}/api/users/chart_state/${user.uid}/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol,
        interval: selectedInterval,
        timestamp: viewTimestampRef.current,
        bar_spacing: viewBarSpacingRef.current,
        indicators: activeIndicators
      })
    })
      .then(res => setHeaderToast(res.ok ? "Chart layout saved" : "Couldn't save the chart layout"))
      .catch(() => setHeaderToast("Couldn't save the chart layout"));
  };
  useEffect(() => {
    const onSave = () => saveLayoutRef.current();
    const onPublish = () => {
      if (!userRef.current) { router.push("/login"); return; }
      setHeaderToast("Publishing ideas isn't available yet");
    };
    const onShortcuts = () => setShowShortcuts(true);
    const onFeedback = () => setShowFeedback(true);
    window.addEventListener("tv:save-chart", onSave);
    window.addEventListener("tv:publish-idea", onPublish);
    window.addEventListener("tv:open-shortcuts", onShortcuts);
    window.addEventListener("tv:open-feedback", onFeedback);
    return () => {
      window.removeEventListener("tv:save-chart", onSave);
      window.removeEventListener("tv:publish-idea", onPublish);
      window.removeEventListener("tv:open-shortcuts", onShortcuts);
      window.removeEventListener("tv:open-feedback", onFeedback);
    };
  }, [router]);

  const handleReplayClick = () => {
    if (!user) {
      router.push("/login");
      return;
    }
    // Leaving a replay that's under way asks first (TradingView's "Leave current replay?")
    if (mode === 'active' && hasStarted) { setLeaveReplayOpen(true); return; }
    enterSelectMode();
  };
  const leaveReplay = (save: boolean) => {
    setLeaveReplayOpen(false);
    const time = getReplayTime();
    if (save && time !== null) saveReplay(symbol, { interval: selectedInterval, time, savedAt: Date.now() });
    enterSelectMode();
  };

  const handleIndicatorSelect = (indicator: string) => {
    if (!gameRules.allowIndicator(indicator)) return;   // (the trading game being played: off, not allowed, or used up)
    // EMAs and the Pine-based indicators can be added several times (as on TradingView); Volume / FXN once
    if (indicator !== "Moving Average Exponential" && !isPineIndicator(indicator) && activeIndicators.some(i => i.name === indicator)) return;
    if (!requireRoom("indicators", activeIndicators.length + 1)) return;   // more than 3 is premium
    setActiveIndicators(prev => [...prev, { id: Math.random().toString(36).substring(7), name: indicator }]);
    gameRules.usedIndicator(indicator);
  };

  // A trading game starts with no indicators (only what its rules allow gets added); the player's own
  // come back after it (also after a tab closed mid-game: kept in localStorage until then)
  const gamePhase = useGamePlay().phase;
  const inGame = gamePhase === "waiting" || gamePhase === "starting" || gamePhase === "playing";
  const gameIndicatorsBackup = useRef<typeof activeIndicators | null>(null);
  const activeIndicatorsRef = useRef(activeIndicators);
  activeIndicatorsRef.current = activeIndicators;
  useEffect(() => {
    const KEY = "tv:gameIndicatorsBackup";
    if (inGame && !gameIndicatorsBackup.current) {
      gameIndicatorsBackup.current = activeIndicatorsRef.current;
      try { localStorage.setItem(KEY, JSON.stringify(activeIndicatorsRef.current)); } catch { /* still restored from memory */ }
      setActiveIndicators([]);
    } else if (!inGame && gameIndicatorsBackup.current) {
      setActiveIndicators(gameIndicatorsBackup.current);
      gameIndicatorsBackup.current = null;
      try { localStorage.removeItem(KEY); } catch { /* ignore */ }
    }
  }, [inGame]);
  useEffect(() => {
    // (left over from a game whose tab closed: once the chart's own state has loaded)
    const t = setTimeout(() => {
      if (gameIndicatorsBackup.current || gamePlay.get().phase !== "idle") return;
      try {
        const saved = JSON.parse(localStorage.getItem("tv:gameIndicatorsBackup") || "null");
        if (Array.isArray(saved)) { setActiveIndicators(saved); localStorage.removeItem("tv:gameIndicatorsBackup"); }
      } catch { /* ignore */ }
    }, 2500);
    return () => clearTimeout(t);
  }, []);

  const handleRemoveIndicator = (id: string) => {
    setActiveIndicators(prev => prev.filter(i => i.id !== id));
  };
  // (the names of the indicators on the chart, for menus outside it — e.g. Order flow's Heatmap tick)
  useEffect(() => {
    (window as any).__activeIndicatorNames = activeIndicators.map(i => i.name);
    window.dispatchEvent(new CustomEvent("tv:indicators-changed"));
  }, [activeIndicators]);
  // The voice assistant adds / removes an indicator by name (tv:add-indicator, tv:remove-indicator
  // { name }: removes every one of that name), takes the chart image (tv:snapshot { action }),
  // changes the timeframe (tv:set-interval), opens / closes the Pine Editor (tv:pine-editor) and
  // opens a right-hand panel (tv:open-panel { id })
  const selectedIntervalRef = useRef(selectedInterval);
  selectedIntervalRef.current = selectedInterval;
  const handleIndicatorSelectRef = useRef<(name: string) => void>(() => {});
  handleIndicatorSelectRef.current = (name: string) => handleIndicatorSelect(name);
  const setShowPineEditorRef = useRef(setShowPineEditor);
  setShowPineEditorRef.current = setShowPineEditor;
  useEffect(() => {
    const onAdd = (e: Event) => { const n = (e as CustomEvent).detail?.name; if (typeof n === "string" && n) handleIndicatorSelectRef.current(n); };
    const onRemove = (e: Event) => { const n = (e as CustomEvent).detail?.name; if (typeof n === "string" && n) setActiveIndicators(prev => prev.filter(i => i.name !== n)); };
    const onSnapshot = (e: Event) => { const a = (e as CustomEvent).detail?.action; runSnapshotRef.current(a === "copy" ? "copy-image" : "download"); };
    const onInterval = (e: Event) => {
      const iv = (e as CustomEvent).detail?.interval;
      if (typeof iv === "string" && iv && iv !== selectedIntervalRef.current) handleIntervalChangeRef.current(iv, intervalToLabel(iv));
    };
    const onPine = (e: Event) => { if ((e as CustomEvent).detail?.open) setShowPineEditorRef.current(true); else closePineEditor(); };
    const onPanel = (e: Event) => {
      const id = (e as CustomEvent).detail?.id;
      if (typeof id !== "string" || !id) return;
      setPanelsHidden(false);
      setActiveSidebarPanel(id);
      setRightPanel(true);
    };
    const pairs: [string, (e: Event) => void][] = [["tv:add-indicator", onAdd], ["tv:remove-indicator", onRemove], ["tv:snapshot", onSnapshot],
      ["tv:set-interval", onInterval], ["tv:pine-editor", onPine], ["tv:open-panel", onPanel]];
    pairs.forEach(([n, f]) => window.addEventListener(n, f));
    return () => pairs.forEach(([n, f]) => window.removeEventListener(n, f));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // An indicator's inputs / visibility, kept on its entry so they save with the layout
  const handleUpdateIndicator = (id: string, patch: { inputs?: Record<string, any>; visible?: boolean; config?: Record<string, any> }) => {
    setActiveIndicators(prev => prev.map(i => (i.id === id ? { ...i, ...patch } : i)));
  };

  // Applying an indicator template replaces the chart's indicators with the saved set
  // (fresh ids, saved settings restored), then switches symbol/interval if it kept them.
  const applyIndicatorTemplate = (template: IndicatorTemplate) => {
    if (!requireRoom("indicators", template.indicators.length)) return;
    const next = template.indicators.map(item => ({
      id: Math.random().toString(36).substring(7),
      name: item.name,
      ...(item.visible !== undefined ? { visible: item.visible } : {}),
      config: item.config,
      ...(item.inputs ? { inputs: item.inputs } : {}),
    }));
    // The template's custom script / strategy: its code from where it's saved on the site (saved
    // privately, or published), then on the chart with the settings the template kept
    const sc = template.script;
    if (sc) {
      resolveScriptCode(sc.key, user?.uid ?? null).then((found) => {
        if (!found) {
          console.warn(`[Indicator template] "${sc.name}" (${sc.key}) is no longer saved or published on the site; left out`);
          return;
        }
        window.dispatchEvent(new CustomEvent("tv:apply-template-script", { detail: {
          code: found.code, compiled: found.compiled, language: found.language, scriptName: sc.name || found.name, templateKey: sc.key,
          inputs: sc.inputs || {}, capital: sc.capital ?? null, plotColors: sc.plotColors || {},
        } }));
      });
    }
    const ema: Record<string, any> = {};
    next.forEach(i => { if (i.config) ema[i.id] = i.config; });
    (window as any).__indicatorSettings?.set?.({ ema, volume: template.volumeConfig });
    pendingTemplateMarketRef.current = {
      symbol: template.symbol && template.symbol !== symbol ? template.symbol : undefined,
      interval: template.interval && template.interval !== selectedInterval ? template.interval : undefined,
    };
    setActiveIndicators(next);
  };

  // A template's symbol/interval is switched to only after the chart has rebuilt the new
  // indicators on its current data (the chart's effects run before this parent effect);
  // doing both in one render races the EMA rebuild against the new data's reload.
  const pendingTemplateMarketRef = useRef<{ symbol?: string; interval?: string } | null>(null);
  useEffect(() => {
    const pending = pendingTemplateMarketRef.current;
    if (!pending) return;
    pendingTemplateMarketRef.current = null;
    if (pending.symbol) setSymbol(pending.symbol);
    if (pending.interval) handleIntervalChange(pending.interval, intervalToLabel(pending.interval));
  }, [activeIndicators]);

  const icon18 = { size: 18, strokeWidth: 1.5 };
  // The voice assistant (premium accounts). It can do all of these (lib/voice/registry): Quick
  // search's functions and the rest of the site's controls, re-registered every render (they use
  // the latest state), and read out the economic calendar
  const voiceAllowed = useExtra("voice");
  const replayApi = useReplay();
  const voiceRegister = useRef<() => void>(() => {});
  useEffect(() => { voiceRegister.current(); });
  useEffect(() => () => { registerVoiceCommands("page", null); registerVoiceFunctions("economic-calendar", null); setVoiceContext("indicators", null); setVoiceContext("interval-label", null); }, []);
  const symbolForVoice = useRef(symbol);
  symbolForVoice.current = symbol;
  useEffect(() => {
    if (!voiceAllowed) return;
    registerVoiceFunctions("economic-calendar", [{
      name: "economic_calendar",
      signature: `economic_calendar(period?, impact?, currency?) reads the economic calendar's news events; period: ${PERIODS.map(p => p.id).join(", ")} (default today); impact: high, medium, low or all (default high and medium); currency: a code like USD, or "chart" for the chart symbol's currencies (default all)`,
      run: async a => {
        const period = (String(a.period || "today").toLowerCase().replace(/\s+/g, "_")) as Period;
        if (!PERIODS.some(p => p.id === period)) throw new VoiceQuestion(`Which period: ${PERIODS.map(p => p.label.toLowerCase()).join(", ")}?`);
        const impact = String(a.impact || "").toLowerCase();
        const impacts = impact === "all" ? ["high", "medium", "low", "holiday"] : impact && impact !== "default" ? [impact] : ["high", "medium"];
        const cur = String(a.currency || "").toUpperCase();
        const currencies = cur === "CHART" ? symbolCurrencies(symbolForVoice.current) : cur && cur !== "ALL" ? [cur] : null;
        const tz = calendarTimezone();
        const [from, to] = periodRange(period, tz);
        const r = await fetchEconomicEvents(from, to);
        const now = Date.now() / 1000;
        const evs = r.events.filter(e => impacts.includes(e.impact) && (!currencies || currencies.includes(e.currency)));
        const label = PERIODS.find(p => p.id === period)!.label.toLowerCase();
        const which = `${impact === "all" ? "" : impacts.length === 1 ? `${impacts[0]} impact ` : "high and medium impact "}${currencies ? `${currencies.join(" and ")} ` : ""}`;
        if (!evs.length) return r.coverage.to != null && from > r.coverage.to ? `${label}'s events aren't published yet.` : `No ${which}events ${label}.`;
        const next = evs.find(e => e.time > now);
        const list = evs.slice(0, 8).map(e => `${e.all_day ? "all day" : fmtEventTime(e.time, tz)} ${e.currency} ${e.title}${e.forecast ? `, forecast ${e.forecast}` : ""}${e.previous ? `, prior ${e.previous}` : ""}`);
        return `${evs.length} ${which}events ${label}: ${list.join("; ")}${evs.length > 8 ? `; and ${evs.length - 8} more` : ""}.${next ? ` Next: ${next.currency} ${next.title} in ${fmtIn(next.time - now)}.` : ""}`;
      },
    }]);
    return () => registerVoiceFunctions("economic-calendar", null);
  }, [voiceAllowed]);
  // voice: "remove the top bar", "bring back the drawing toolbar" (premium with the extras)
  useEffect(() => {
    registerVoiceFunctions("page-components", [{
      name: "page_component",
      signature: "page_component(component, show) removes a component from the page or brings it back: component one of topbar (top bar), left (drawing toolbar), panel (right panel), sidebar (right toolbar), bottom (bottom panel); show true / false",
      run: (a: any) => {
        if (!hasExtras()) throw new VoiceQuestion("Removing page components comes with premium with live replay.");
        const id = String(a.component || "").toLowerCase();
        const w = WIDGETS.find(x => x.id === id && x.id !== "chart") || WIDGETS.find(x => x.id !== "chart" && x.label.toLowerCase().includes(id));
        if (!w) throw new VoiceQuestion("Which one: the top bar, the drawing toolbar, the right panel, the right toolbar or the bottom panel?");
        const show = a.show === undefined ? false : a.show === true || /^(true|yes|on|1|show)$/i.test(String(a.show));
        setWidgetRemoved(w.id, !show);
        return show ? `${w.label} is back.` : `${w.label} removed. Settings → Canvas → Page components brings it back.`;
      },
    }]);
    return () => registerVoiceFunctions("page-components", null);
  }, []);
  const quickActions: QuickAction[] = [
    { id: 'indicators', label: 'Indicators, metrics, and strategies', section: 'FUNCTIONS', keywords: ['indicator', 'study', 'add'], shortcut: ['/'], icon: <TVIndicatorsIcon size={28} />, run: () => window.dispatchEvent(new CustomEvent('tv:open-indicators')) },
    { id: 'alert', label: 'Create alert', section: 'FUNCTIONS', keywords: ['alarm', 'notify'], shortcut: ['Alt', 'A'], icon: <TVAlertIcon size={28} />, run: () => openAlert() },
    { id: 'replay', label: 'Bar replay', section: 'FUNCTIONS', keywords: ['replay', 'backtest', 'history'], icon: <TVReplayIcon size={28} />, run: handleReplayClick },
    { id: 'symbol', label: 'Change symbol', section: 'FUNCTIONS', keywords: ['search', 'ticker', 'stock'], icon: <Search {...icon18} />, run: () => { setSymbolSearchInitial(''); setShowSymbolSearch(true); } },
    { id: 'interval', label: 'Change interval', section: 'FUNCTIONS', keywords: ['timeframe', 'resolution'], icon: <Clock3 {...icon18} />, run: openQuickChangeInterval },
    { id: 'goto', label: 'Go to date', section: 'FUNCTIONS', keywords: ['calendar', 'jump', 'navigate'], shortcut: ['Alt', 'G'], icon: <TVGoToDateIcon size={28} />, run: () => window.dispatchEvent(new CustomEvent('tv:open-goto')) },
    { id: 'reset-view', label: 'Reset chart view', section: 'FUNCTIONS', keywords: ['zoom out', 'fit', 'autoscale'], shortcut: ['Alt', 'R'], icon: <RotateCcw {...icon18} />, run: () => window.dispatchEvent(new CustomEvent('tv-zoom-out')) },
    { id: 'watchlist', label: 'Add symbol to watchlist', section: 'FUNCTIONS', keywords: ['watchlist'], shortcut: ['Alt', 'W'], icon: <ListPlus {...icon18} />, run: () => window.dispatchEvent(new CustomEvent('tv:add-to-watchlist', { detail: symbol })) },
    { id: 'open-watchlist', label: 'Open watchlist…', section: 'FUNCTIONS', keywords: ['watchlist', 'list'], shortcut: ['Shift', 'W'], icon: <ListPlus {...icon18} />, run: () => { setPanelsHidden(false); setActiveSidebarPanel('watchlist'); setRightPanel(true); (window as any).__tvOpenListPending = true; window.dispatchEvent(new CustomEvent('tv:open-list-dialog')); } },
    { id: 'download-image', label: 'Download chart image', section: 'FUNCTIONS', keywords: ['snapshot', 'screenshot', 'save', 'png'], shortcut: ['Ctrl', 'Alt', 'S'], icon: <Download {...icon18} />, run: () => runSnapshot('download') },
    { id: 'copy-image', label: 'Copy chart image', section: 'FUNCTIONS', keywords: ['snapshot', 'screenshot', 'clipboard'], shortcut: ['Ctrl', 'Shift', 'S'], icon: <Copy {...icon18} />, run: () => runSnapshot('copy-image') },
    { id: 'copy-link', label: 'Copy link to the chart image', section: 'FUNCTIONS', keywords: ['snapshot', 'share', 'url'], shortcut: ['Alt', 'S'], icon: <Link2 {...icon18} />, run: () => runSnapshot('copy-link') },
    { id: 'save-indicator-template', label: 'Save indicator template', section: 'FUNCTIONS', keywords: ['template', 'indicator'], icon: <CloudUpload {...icon18} />, run: () => window.dispatchEvent(new CustomEvent('tv:indicator-templates', { detail: 'save' })) },
    { id: 'open-indicator-template', label: 'Open indicator template', section: 'FUNCTIONS', keywords: ['template', 'indicator', 'load'], icon: <Folder {...icon18} />, run: () => window.dispatchEvent(new CustomEvent('tv:indicator-templates', { detail: 'open' })) },
    { id: 'pine-editor', label: 'Open Pine Editor', section: 'FUNCTIONS', keywords: ['pine', 'script', 'code', 'strategy'], icon: <TVPineIcon size={28} />, run: () => setShowPineEditor(true) },
    { id: 'market-buy', label: 'Market buy', section: 'FUNCTIONS', keywords: ['order', 'trade', 'long'], shortcut: ['Shift', 'B'], icon: <ArrowUpCircle {...icon18} />, run: () => requestTrade('buy', symbolRef.current) },
    { id: 'market-sell', label: 'Market sell', section: 'FUNCTIONS', keywords: ['order', 'trade', 'short'], shortcut: ['Shift', 'S'], icon: <ArrowDownCircle {...icon18} />, run: () => requestTrade('sell', symbolRef.current) },
    { id: 'toggle-panels', label: panelsHidden ? 'Show panels' : 'Hide panels', section: 'FUNCTIONS', keywords: ['fullscreen', 'maximize', 'focus'], shortcut: ['Shift', 'F'], icon: <Maximize {...icon18} />, run: togglePanelsHidden },
    { id: 'feedback', label: 'Send feedback / report a bug', section: 'FUNCTIONS', keywords: ['feedback', 'bug', 'report', 'issue', 'contact'], icon: <MessageCircle {...icon18} />, run: () => window.dispatchEvent(new CustomEvent('tv:open-feedback')) },
    { id: 'shortcuts', label: 'Keyboard shortcuts', section: 'FUNCTIONS', keywords: ['hotkeys', 'keys', 'help'], shortcut: ['Ctrl', '/'], icon: <Keyboard {...icon18} />, run: () => setShowShortcuts(true) },
    { id: 'chart-settings', label: 'Chart settings', section: 'SETTINGS', keywords: ['settings', 'appearance', 'scales', 'canvas', 'colors'], icon: <TVSettingsIcon size={18} />, run: () => setTriggerSettings(t => t + 1) },
    { id: 'theme', label: theme === 'dark' ? 'Light theme' : 'Dark theme', section: 'SETTINGS', keywords: ['theme', 'color', 'mode', 'appearance'], icon: <SunMoon {...icon18} />, run: toggleTheme },
    { id: 'timezone', label: 'Time zone', section: 'SETTINGS', keywords: ['timezone', 'clock', 'utc'], icon: <Globe {...icon18} />, run: () => window.dispatchEvent(new CustomEvent('tv:open-timezone-menu')) },
  ];
  voiceRegister.current = () => {
    if (!voiceAllowed) { registerVoiceCommands("page", null); return; }
    const ev = (name: string, detail?: any) => () => { window.dispatchEvent(new CustomEvent(name, { detail })); };
    const tab = (href: string) => () => { try { window.open(href, "_blank", "noopener"); } catch { /* blocked */ } };
    registerVoiceCommands("page", [
      // (not the ones the assistant has its own action or function for: theme, alert, replay, Pine
      // Editor, reset view, chart image, the watchlist, go to date, symbol, interval, orders)
      ...quickActions.filter(a => !["theme", "alert", "replay", "pine-editor", "reset-view", "download-image", "copy-image", "open-watchlist",
        "goto", "watchlist", "symbol", "interval", "market-buy", "market-sell"].includes(a.id))
        .map(a => ({ id: a.id, run: () => { a.run(); } })),
      { id: "theme-toggle-light-dark", run: toggleTheme },
      { id: "indicators-remove-all", run: () => setActiveIndicators([]),
        confirm: () => (activeIndicators.length ? `Remove all ${activeIndicators.length} indicators from the chart? Say yes or no.` : null) },
      // bar replay
      { id: "replay-select-bar", run: handleReplayClick },
      { id: "replay-play", run: () => { if (!replayApi.isPlaying) replayApi.togglePlay(); } },
      { id: "replay-pause", run: () => { if (replayApi.isPlaying) replayApi.togglePlay(); } },
      { id: "replay-step-forward", run: replayApi.stepForward },
      { id: "replay-step-back", run: replayApi.stepBack },
      { id: "replay-skip-to-end", run: replayApi.skipToEnd },
      { id: "replay-exit", run: () => leaveReplay(false) },
      { id: "replay-exit-and-save", run: () => leaveReplay(true) },
      ...[10, 7, 5, 3, 1, 0.5, 0.3, 0.2, 0.1].map(x => ({ id: `replay-speed-${x}x`, run: () => replayApi.setSpeed(x) })),
      // date ranges (the bottom bar's 1D … All)
      ...DATE_RANGES.map(r => ({ id: `range-${r.key.toLowerCase()}`, run: ev("tv:apply-date-range", { interval: r.interval, span: r.span }) })),
      // layouts
      { id: "layout-new", run: ev("tv:layout-create") },
      { id: "layout-save", run: ev("tv:save-chart") },
      ...(extras ? [{ id: "layout-redesign", run: ev("tv:redesign") }] : []),
      // the bars' buttons: moved in Redesign mode (lib/barReorder)
      ...(extras ? [{ id: "toolbar-buttons-move", run: ev("tv:redesign") }, { id: "toolbar-buttons-reset", run: resetBarOrders }] : []),
      // trading games (components/games): the panel, and a new game's form
      ...(extras ? [{ id: "games-panel", run: ev("tv:open-sidebar-panel", "games") }, { id: "game-new", run: () => { window.dispatchEvent(new CustomEvent("tv:open-sidebar-panel", { detail: "games" })); setTimeout(() => window.dispatchEvent(new CustomEvent("tv:game-new")), 50); } }] : []),
      // settings
      ...["symbol", "legend", "scales", "canvas", "layout", "trading", "alerts", "events"].map(t => ({ id: `settings-${t}`, run: ev("tv:open-chart-settings", { tab: t }) })),
      // trading, data, collabs
      { id: "paper-trading-panel", run: ev("tv:open-trading-panel") },
      { id: "download-chart-data", run: ev("tv:download-chart-data") },
      { id: "collab-dialog", run: () => setShowCollabDialog(true) },
      { id: "feedback-panel", run: () => setShowFeedback(true) },
      // the economic calendar: its window, and its events on the chart (Settings → Events)
      { id: "economic-calendar-open", run: openCalendar },
      { id: "economic-calendar-close", run: () => calendarDock.set({ open: false, collapsed: false, maximized: false }) },
      { id: "economic-events-on-chart-show", run: () => chartSettings.set({ economicEvents: true }) },
      { id: "economic-events-on-chart-hide", run: () => chartSettings.set({ economicEvents: false }) },
      { id: "news-countdown-show", run: () => chartSettings.set({ newsCountdown: true }) },
      { id: "news-countdown-hide", run: () => chartSettings.set({ newsCountdown: false }) },
      // the site's other pages (in a new tab)
      { id: "page-analytics", run: tab("/analytics") },
      { id: "page-past-games", run: tab("/profile?tab=games") },
      { id: "page-backtest-sessions", run: tab("/analytics?view=backtests") },
      ...(extras ? [{ id: "page-community", run: tab("/community") }] : []),
    ]);
    setVoiceContext("indicators", () => activeIndicators);
    setVoiceContext("interval-label", () => intervalLabel);
  };


  // ---- The site's layout: the default grid, or the widgets where Redesign put them (lib/widgetLayout)
  const lay = widgetLayout.useValue();
  const [winH, setWinH] = useState(0);
  useEffect(() => {
    const on = () => setWinH(window.innerHeight);
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  // The bottom panel's height follows its content (date ranges, Strategy Tester, trading panel)
  const footerRef = useRef<HTMLElement | null>(null);
  // The bottom panel opened (a tab like the Strategy report: it grows) goes above the Pine Editor (lib/panelStack)
  const bottomZ = usePanelZ("bottom");
  const lastBottomH = useRef(0);
  const [bottomH, setBottomH] = useState(0);
  useEffect(() => { if (bottomH > lastBottomH.current + 40) raisePanel("bottom"); lastBottomH.current = bottomH; }, [bottomH]);
  useEffect(() => {
    const el = footerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBottomH(Math.round(el.getBoundingClientRect().height)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [redesign, setRedesign] = useState<Record<WidgetId, Rect> | null>(null);
  const viewW = layoutW, viewH = winH;
  const canCustom = viewW >= MIN_CUSTOM_WIDTH && viewH > 0 && !panelsHidden;
  // (components removed from the page: premium with the extras, lib/widgetLayout removed)
  const removed = (extras && !app ? lay.removed : null) || {};
  const widgetsShown: Record<WidgetId, boolean> = { topbar: !removed.topbar, left: drawingsPanelVisible && !removed.left, panel: showRightPanel && !removed.panel, sidebar: !removed.sidebar, bottom: !removed.bottom, chart: true };
  // the chart's edge being dragged: the chart and the widgets giving way to it, shown live
  const [chartDrag, setChartDrag] = useState<Partial<Record<WidgetId, Rect>> | null>(null);
  const chartDragBase = useRef<{ placed: Record<WidgetId, Rect>; area: Rect } | null>(null);
  const placedRaw: Record<WidgetId, Rect> | null = !canCustom || !extras ? null : redesign || (lay.custom ? fitRects(lay, viewW, viewH, bottomH) : null);
  // (outside Redesign: the top bar's dragged height counts, and the side panel stops at the right sidebar)
  const placed: Record<WidgetId, Rect> | null = !placedRaw || redesign ? placedRaw : (() => {
    const out = { ...placedRaw };
    if (panelWidths.top && out.topbar.y <= 2) out.topbar = { ...out.topbar, h: Math.max(out.topbar.h, panelWidths.top) };
    const sb = out.sidebar, pn = out.panel;
    if (widgetsShown.sidebar && sb.x > viewW / 2 && pn.x < sb.x && pn.x + pn.w > sb.x) out.panel = { ...pn, w: sb.x - pn.x };
    // the bottom bar gives way to a side panel or toolbar made wider, like the chart
    const bt = out.bottom, p2 = out.panel, lf = out.left;
    let bx = bt.x, br = bt.x + bt.w;
    if (widgetsShown.panel && p2.x > viewW / 2 && p2.x < br && p2.x + p2.w > bt.x) br = Math.min(br, p2.x);
    if (widgetsShown.left && lf.x < viewW / 2 && lf.x + lf.w > bx && lf.x <= bx + 4) bx = Math.max(bx, lf.x + lf.w);
    if (br - bx >= 200 && (bx !== bt.x || br !== bt.x + bt.w)) out.bottom = { ...bt, x: bx, w: br - bx };
    return chartDrag ? { ...out, ...chartDrag } : out;
  })();
  const layoutLocked = useLayoutLocked();
  const areaFit = (() => {
    if (!placed) return null;
    const others = Object.fromEntries((Object.keys(placed) as WidgetId[]).filter(id => widgetsShown[id] && id !== "chart")
      .map(id => [id, id === "bottom" && bottomH ? { ...placed[id], h: bottomH } : placed[id]]));
    const free = chartArea(others, viewW, viewH);
    if (redesign) return placed.chart || free;
    if (!lay.chartPlaced || !placed.chart) return free;
    // a chart placed by hand still gives way to a bar or panel made bigger: it's kept inside the free space
    const c = placed.chart, x = Math.max(c.x, free.x), y = Math.max(c.y, free.y);
    const r = Math.min(c.x + c.w, free.x + free.w), b = Math.min(c.y + c.h, free.y + free.h);
    return r - x >= 120 && b - y >= 80 ? { x, y, w: r - x, h: b - y } : free;
  })();
  const area = chartDrag?.chart || areaFit;
  // the chart's edges dragged (ChartEdges): it's then placed by hand
  const stretchChart = (r: Rect, done: boolean) => {
    // (measured once when the drag starts: the layout as it was)
    if (!chartDragBase.current) { if (!placed || !areaFit) return; chartDragBase.current = { placed, area: areaFit }; }
    const { placed: base, area: was } = chartDragBase.current;
    // the bar or panel on the side the chart grew into gives way (down to its smallest size)
    const rects: Partial<Record<WidgetId, Rect>> = { chart: r };
    const pn = base.panel, lf = base.left, bt = base.bottom;
    if (widgetsShown.panel && r.x + r.w > was.x + was.w + 2 && pn.x < r.x + r.w) {
      const right = pn.x + pn.w, w = Math.max(200, right - (r.x + r.w));
      rects.panel = { ...pn, x: right - w, w };
    }
    if (widgetsShown.left && r.x < was.x - 2 && lf.x + lf.w > r.x) rects.left = { ...lf, w: Math.max(40, r.x - lf.x) };
    let topH: number | undefined, botH: number | undefined;
    if (r.y < was.y - 2) { topH = Math.max(42, r.y); if (base.topbar.y <= 2) rects.topbar = { ...base.topbar, h: topH }; }
    if (r.y + r.h > was.y + was.h + 2) botH = Math.max(39, viewH - (r.y + r.h));
    if (rects.panel && bt) {
      const br = Math.min(bt.x + bt.w, rects.panel.x);
      if (br - bt.x >= 200) rects.bottom = { ...bt, w: br - bt.x };
    }
    if (topH !== undefined) setPanelWidth("top", topH, done);
    if (botH !== undefined) setPanelWidth("bottom", botH, done);
    if (!done) { setChartDrag(rects); return; }
    chartDragBase.current = null;
    setChartDrag(null);
    widgetLayout.set({ custom: true, rects: { ...base, ...rects }, viewport: { w: viewW, h: viewH }, chartPlaced: true });
  };
  const unstretchChart = () => {
    if (!placed) return;
    const { chart: _c, ...rects } = placed;
    widgetLayout.set({ custom: true, rects, viewport: { w: viewW, h: viewH }, chartPlaced: false });
  };
  const widgetStyle = (id: WidgetId): React.CSSProperties => {
    const col = lay.colors[id];
    const colour: React.CSSProperties = col ? { background: col, ["--tv-color-bg" as any]: col } : {};
    if (!placed) return colour;
    let r = placed[id];
    // (the bottom bar under the chart spans the chart's width: from its left edge to its right)
    if (id === "bottom" && area && !redesign && r.y >= area.y + area.h - 4) r = { ...r, x: area.x, w: area.w };
    return {
      ...colour, position: "fixed", left: r.x, top: r.y, width: r.w, height: id === "bottom" ? "var(--tv-bottom-toolbar-height)" : r.h,
      margin: 0, gridColumn: "auto", gridRow: "auto", justifySelf: "auto", alignSelf: "auto",
    };
  };
  // A Redesign layout's side panel dragged wider or narrower (PanelResizer): the right panel keeps its
  // right edge, the left toolbar its left edge
  const resizePlaced = (id: "panel" | "left", w: number) => {
    if (!placed) return;
    const r = placed[id];
    const next = id === "panel" ? { ...r, x: r.x + r.w - w, w } : { ...r, w };
    const rects: Partial<Record<WidgetId, Rect>> = { ...placed, [id]: next };
    // (the chart gives way to the wider panel, unless it was placed by hand)
    if (!lay.chartPlaced) delete rects.chart;
    widgetLayout.set({ custom: true, rects, viewport: { w: viewW, h: viewH } });
  };
  // Redesign: starts from where everything is now (measured), so nothing jumps
  const beginRedesign = () => {
    if (!extras) return;
    if (panelsHidden) setPanelsHidden(false);
    const W = window.innerWidth - splitW, H = window.innerHeight;
    if (W < MIN_CUSTOM_WIDTH) return;
    const start = lay.custom ? fitRects(lay, W, H, bottomH) : defaultRects(W, H);
    for (const { id } of WIDGETS) {
      const el = document.querySelector<HTMLElement>(`[data-widget="${id}"]`);
      if (!el) continue;
      const b = el.getBoundingClientRect();
      if (b.width > 0 && b.height > 0) start[id] = { x: b.left, y: b.top, w: b.width, h: b.height };
    }
    setRedesign(start);
  };
  const beginRedesignRef = useRef(beginRedesign);
  beginRedesignRef.current = beginRedesign;
  useEffect(() => {
    const on = () => beginRedesignRef.current();
    window.addEventListener("tv:redesign", on);
    return () => window.removeEventListener("tv:redesign", on);
  }, []);
  // the bars' buttons move too while redesigning (lib/barReorder): Cancel puts their order back
  const barOrdersAtStart = useRef<Record<string, string | null> | null>(null);
  useEffect(() => { installBarReorder(); }, []);
  useEffect(() => {
    const on = !!redesign;
    if (on && !barOrdersAtStart.current) {
      const snap: Record<string, string | null> = {};
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; if (k.startsWith("tv:barOrder:")) snap[k] = localStorage.getItem(k); }
      barOrdersAtStart.current = snap;
    }
    setBarReorderEditing(on);
  }, [!!redesign]);
  const finishRedesign = (keep: boolean) => {
    if (!keep && barOrdersAtStart.current) {
      const snap = barOrdersAtStart.current;
      for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i)!; if (k.startsWith("tv:barOrder:") && !(k in snap)) localStorage.removeItem(k); }
      for (const [k, v] of Object.entries(snap)) if (v !== null) localStorage.setItem(k, v);
      resetBarOrdersView();
    }
    barOrdersAtStart.current = null;
    if (keep && redesign) {
      // the chart counts as placed only when it no longer just fills what the others leave free
      const { chart, ...others } = redesign;
      const free = chartArea(others, viewW, viewH);
      const moved = !!chart && (["x", "y", "w", "h"] as const).some(k => Math.abs(chart[k] - free[k]) > 6);
      const chartPlaced = moved || (!!lay.chartPlaced && !!chart);
      const rects: Partial<Record<WidgetId, Rect>> = { ...redesign };
      if (!chartPlaced) delete rects.chart;
      widgetLayout.set({ custom: true, rects, viewport: { w: viewW, h: viewH }, chartPlaced });
    }
    setRedesign(null);
  };
  const saveLayoutTemplate = (name: string) => {
    const layout = { ...lay, custom: true, rects: redesign || placed || lay.rects, viewport: { w: viewW, h: viewH } };
    widgetLayoutTemplates.set(t => ({ items: [...t.items, { id: `lt${Date.now()}`, name, layout, createdAt: Date.now() }] }));
  };

  // A right-hand panel's contents, docked or floating (null: not available to this account)
  const renderPanel = (id: string): React.ReactNode =>
    id === "alerts" ? <AlertsSidebar />
      : id === "object_tree" ? <ObjectTreePanel />
      : id === "collab" ? (extras ? <CollabPanel onShare={() => setShowCollabDialog(true)} /> : null)
      : id === "chats" ? (extras ? <ChatsPanel open={openChat} onOpen={setOpenChat} /> : null)
      : id === "notifications" ? (extras ? <NotificationsPanel /> : null)
      : id === "prop_guard" ? (extras ? <PropGuardPanel /> : null)
      : id === "prop_challenge" ? (extras ? <PropChallengePanel /> : null)
      : id === "backtest_sessions" ? <BacktestSessionsPanel />
      : id === "games" ? (extras ? <GamesPanel symbol={symbol} interval={selectedInterval} intervalLabel={intervalLabel} /> : null)
      : id === "voice" ? (voiceAllowed ? <VoicePanel /> : null)
      : <RightToolbar symbol={symbol} onSymbolChange={setSymbol} />;

  return (
    <div
      className={`${styles.layout} ${layoutWidthClass}`}
      style={{
        ...(panelsHidden ? { gridTemplateColumns: "0 1fr 0 0", gridTemplateRows: "0 1fr var(--tv-bottom-toolbar-height)" } : {}),
        // (premium with the extras: the side panels at the widths dragged to — PanelResizer)
        ...(extras && panelWidths.left ? { ["--tv-left-toolbar-width" as any]: `${panelWidths.left}px` } : {}),
        ...(extras && panelWidths.right ? { ["--tv-right-toolbar-width" as any]: `${panelWidths.right}px` } : {}),
        ...(!drawingsPanelVisible ? { ["--tv-left-toolbar-width" as any]: "0px" } : {}),
        ...(!showRightPanel ? { ["--tv-right-toolbar-width" as any]: "0px" } : {}),
        // components removed from the page give their room to the chart
        ...(removed.topbar ? { ["--tv-header-height" as any]: "0px" } : {}),
        ...(removed.left ? { ["--tv-left-toolbar-width" as any]: "0px" } : {}),
        ...(removed.panel ? { ["--tv-right-toolbar-width" as any]: "0px" } : {}),
        ...(removed.sidebar ? { ["--tv-right-sidebar-width" as any]: "0px" } : {}),
        ...(removed.bottom ? { ["--tv-bottom-toolbar-height" as any]: "0px" } : {}),
        // Pine Editor in split view: the whole layout makes room beside it
        ...(splitW ? { width: `calc(100vw - ${splitW}px)` } : {}),
        // A redesigned layout: what sits around the chart for the overlays that read these
        ...(area ? { ["--tv-header-height" as any]: `${area.y}px`, ["--tv-left-toolbar-width" as any]: `${area.x}px` } : {}),
        ...(app ? {
          gridTemplateColumns: `${appDraw ? "var(--tv-left-toolbar-width)" : "0px"} 1fr 0 0`,
          gridTemplateRows: `0 minmax(0, 1fr) ${appBottom ? "45%" : "0"}`,
          ["--tv-header-height" as any]: "0px", ["--tv-right-toolbar-width" as any]: "0px", ["--tv-right-sidebar-width" as any]: "0px",
        } : {}),
      }}
    >
      {!panelsHidden && !removed.topbar && (
        <header className={`${styles.topbar} tv-chart-header`} ref={headerRef}
          data-widget="topbar" style={app ? { ...widgetStyle("topbar"), height: 0, minHeight: 0, padding: 0, overflow: "hidden", border: 0 } : widgetStyle("topbar")}>
          {extras && !app && <PanelResizer side="top" current={panelWidths.top || 42} />}
          <TopBar
            theme={theme}
            toggleTheme={toggleTheme}
            drawingsPanelVisible={drawingsPanelVisible}
            onToggleDrawingsPanel={toggleDrawingsPanel}
            interval={selectedInterval}
            onIntervalChange={handleIntervalChange}
            onReplayClick={handleReplayClick}
            isReplayActive={mode !== "idle"}
            symbol={symbol}
            onSymbolChange={setSymbol}
            onIndicatorSelect={handleIndicatorSelect}
            onAlertClick={() => openAlert()}
            symbolSearchOpen={showSymbolSearch}
            symbolSearchInitial={symbolSearchInitial}
            onSymbolSearchClose={() => setShowSymbolSearch(false)}
            onSettingsClick={() => setTriggerSettings(t => t + 1)}
            onMaximizeClick={togglePanelsHidden}
            onSnapshot={runSnapshot}
            activeIndicators={activeIndicators}
            onApplyIndicatorTemplate={applyIndicatorTemplate}
            onQuickSearchClick={() => setShowQuickSearch(true)}
            onMenuClick={() => setShowMobileMenu(true)}
            onRedesignClick={extras ? beginRedesign : (SHOW_EXTRAS_TEASERS ? () => askPremium("Redesign layout") : undefined)}
            redesigning={!!redesign}
          />
          {extras && !app && <ChartTabs symbol={symbol} interval={selectedInterval} />}
        </header>
      )}

      {(app ? appDraw : !panelsHidden && drawingsPanelVisible && !removed.left) && (
        <aside className={styles.leftToolbar} data-widget="left" style={{ position: "relative", ...widgetStyle("left") }} data-left-toolbar>
          {extras && !app && <PanelResizer side="left" current={placed ? placed.left.w : panelWidths.left || 56} onChange={placed ? (w) => resizePlaced("left", w) : undefined} />}
          <ScrollArrows />
          <LeftToolbar indicatorCount={activeIndicators.length} onRemoveIndicators={() => setActiveIndicators([])} />
        </aside>
      )}

      <main className={styles.mainChart} data-float-src="chart" data-widget="chart"
        style={extras && floating.chart ? floatBox(floating.chart, { background: "var(--tv-color-pane-bg)" })
          : area ? { position: "fixed", left: area.x, top: area.y, width: area.w, height: area.h, gridColumn: "auto", gridRow: "auto" } : undefined}>
        {extras && floating.chart && <FloatHandles id="chart" rect={floating.chart} label="Chart" />}
        {extras && !floating.chart && area && !redesign && !layoutLocked && <ChartEdges rect={area} bounds={{ w: viewW, h: viewH }} onChange={stretchChart} onReset={unstretchChart} />}
        {(() => {
          // Layout setup: each chart's cell; the full chart sits in the active one (moved, not
          // remounted, when another chart is clicked), the others are SecondaryCharts
          const grid = workingLayout ? (LAYOUTS[workingLayout.grid] || LAYOUTS["1a"]) : LAYOUTS["1a"];
          const cells = workingLayout ? workingLayout.cells.slice(0, grid.charts) : [];
          const multi = grid.charts > 1 && cells.length === grid.charts;
          const active = multi ? Math.min(workingLayout!.active, grid.charts - 1) : 0;
          const rect = (i: number): React.CSSProperties => {
            const [x, y, w, h] = grid.cells[i];
            const g = (from: number, to: number) => (from > 0 ? 1 : 0) + (to < 0.999 ? 1 : 0);
            return {
              position: "absolute",
              left: `calc(${x * 100}% + ${x > 0 ? 1 : 0}px)`, top: `calc(${y * 100}% + ${y > 0 ? 1 : 0}px)`,
              width: `calc(${w * 100}% - ${g(x, x + w)}px)`, height: `calc(${h * 100}% - ${g(y, y + h)}px)`,
            };
          };
          return (
            <div data-chart-grid={grid.id} style={{ position: "absolute", inset: 0, background: multi ? "var(--tv-color-border)" : undefined }}>
              {multi && cells.map((c, i) => i === active ? null : (
                <div key={`cell-${i}`} data-chart-cell={i} style={{ ...rect(i), background: "var(--tv-color-pane-bg)", overflow: "hidden" }}>
                  <CellFreeze index={i} />
                  <SecondaryChart index={i} symbol={c.symbol} interval={c.interval} intervalLabel={c.intervalLabel} theme={theme} chartType={c.chartType}
                    showVolume={activeIndicators.some(ind => ind.name === "Volume" && (ind as any).visible !== false)}
                    onActivate={(idx) => {
                      // each pane keeps its own view (the dates on screen): the full chart's goes to the
                      // pane it leaves, the clicked pane's comes to the full chart
                      const w = window as any, views = (w.__paneViews ||= {});
                      // (kept as bars back from the last one, so the empty space past it comes too)
                      const grab = (chart: any, n: number) => { const r = chart?.timeScale().getVisibleLogicalRange(); return r && n ? { fromEnd: n - 1 - r.from, toEnd: n - 1 - r.to } : null; };
                      try { const v = grab(w.__chartInstance, typeof w.__replayVisibleCutoff === "number" ? w.__replayVisibleCutoff + 1 : (w.__chartFullData || []).length); if (v) views[active] = v; } catch { /* no chart yet */ }
                      try { const s = w.__secondaryCharts?.[idx]; const v = grab(s?.chart, s?.bars?.() ?? 0); if (v) views[idx] = v; } catch { /* no chart yet */ }
                      // (frozen copies of both panes as they are now: shown until the charts in their new
                      // places have drawn, so neither pane blinks blank on the switch)
                      try {
                        const main = document.querySelector('[data-active-chart]') as HTMLElement | null;
                        const clicked = document.querySelector(`[data-chart-cell="${idx}"]`) as HTMLElement | null;
                        w.__switchSnap = { toActive: clicked ? frozenCopy(clicked) : null, toCell: main ? frozenCopy(main) : null, cell: active };
                      } catch { w.__switchSnap = null; }
                      layouts.update({ active: idx });
                    }} />
                </div>
              ))}
              <div data-active-chart style={{ ...(multi ? rect(active) : { position: "absolute", inset: 0 }), overflow: "hidden" }}>
        {isStateLoaded ? (
          <ChartContainer 
            theme={theme} 
            interval={selectedInterval} 
            intervalLabel={intervalLabel} 
            symbol={symbol}
            activeIndicators={activeIndicators}
            onRemoveIndicator={handleRemoveIndicator}
            onUpdateIndicator={handleUpdateIndicator}
            initialTargetTimestamp={targetTimestamp}
            initialBarSpacing={targetBarSpacing}
            onOpenOrderPanel={(side) => requestTrade(side, symbol)}
            onChartStateChange={(newTimestamp, newBarSpacing) => {
              // In a collab the view is kept as that collab's (this browser), not this user's own chart
              if (collab.chartActive) {
                viewTimestampRef.current = newTimestamp;
                viewBarSpacingRef.current = newBarSpacing;
                saveCollabView(newTimestamp, newBarSpacing);
                return;
              }
              // Keep local state in sync so beforeunload can persist latest values
              viewTimestampRef.current = newTimestamp;
              viewBarSpacingRef.current = newBarSpacing;
              try { localStorage.setItem('tv:chartView', JSON.stringify({ timestamp: newTimestamp, bar_spacing: newBarSpacing })); } catch { /* full */ }
              // (the chart keeps the first copy of this function, made before sign-in may have
              // finished: the user is read from the ref, or a signed-in view would never be saved)
              const u = userRef.current;
              if (u && stateOwnerRef.current === u.uid) {
                // Debounced save — use refs to always read latest symbol/interval
                clearTimeout((window as any).__saveChartStateTimer);
                (window as any).__saveChartStateTimer = setTimeout(() => {
                  const currentSymbol = symbolRef.current;
                  const currentInterval = intervalRef.current;
                  console.log(`[Page] Saving state to DB: sym=${currentSymbol}, int=${currentInterval}, ts=${newTimestamp}, bs=${newBarSpacing}`);
                  backendFetch(`${BACKEND_URL}/api/users/chart_state/${u.uid}/`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ 
                      symbol: currentSymbol, 
                      interval: currentInterval, 
                      timestamp: newTimestamp,
                      bar_spacing: newBarSpacing 
                    })
                  }).catch(err => console.warn("[Page] Failed to save state (backend may be offline)", err));
                }, 1000);
              }
            }}
            triggerSettings={triggerSettings}
          />
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--tv-color-text-muted)' }}>
            <VcSpinner />
          </div>
        )}
              </div>
              {multi && cells[active] && <SwitchCover key={`cover-${active}`} index={active} cell={cells[active]} style={rect(active)} theme={theme} />}
              {multi && <div aria-hidden style={{ ...rect(active), boxShadow: "inset 0 0 0 1px var(--tv-color-accent)", pointerEvents: "none", zIndex: 60 }} />}
            </div>
          );
        })()}
        <FavoritesToolbar />
        {/* the voice assistant's functions with inputs (premium accounts) */}
        {voiceAllowed && <VoiceBridge />}
      </main>

      {!panelsHidden && !app && showRightPanel && !removed.panel && (
        <aside ref={dockRef} className={styles.rightToolbar} data-widget="panel" style={{ position: "relative", ...widgetStyle("panel") }}
          // (double-clicking a bar or panel doesn't pop it out: the right toolbar's icons do)
          >
          {extras && <PanelResizer side="right" current={placed ? placed.panel.w : panelWidths.right || 320} onChange={placed ? (w) => resizePlaced("panel", w) : undefined} />}
          {dockedTicketOpen ? <DockedTradingPanel /> : renderPanel(activeSidebarPanel)}
        </aside>
      )}

      {/* Panels popped out of the dock (premium with the extras: lib/floatingPanels) */}
      {extras && !app && Object.entries(floating).map(([id, r]) => {
        const body = renderPanel(id);
        return body && <FloatingPanel key={id} id={id} title={PANEL_TITLES[id] || "Panel"} rect={r}>{body}</FloatingPanel>;
      })}

      {!panelsHidden && !app && !removed.sidebar && (
        <aside className={styles.rightSidebar} data-widget="sidebar" style={widgetStyle("sidebar")}>
          <ScrollArrows />
          <RightSidebar
            activePanel={showRightPanel ? activeSidebarPanel : null}
            onPanelChange={(id) => {
              // (a floating panel: its window comes to the front)
              if (extras && floating[id]) { bringToFront(id); return; }
              if (id === activeSidebarPanel && showRightPanel && !dockedTicketOpen) { setRightPanel(false); return; }
              setActiveSidebarPanel(id);
              setRightPanel(true);
              if (dockedTicketOpen) closeDock();
            }}
            onOpenPineEditor={() => setShowPineEditor(open => !open)}
            pineOpen={pineVisible}
            onOpenReplay={handleReplayClick}
            onOpenShortcuts={() => setShowShortcuts(true)}
          />
        </aside>
      )}

      <footer className={styles.bottomPanel} data-widget="bottom" data-float-src="bottom" ref={footerRef}
        onPointerDownCapture={() => raisePanel("bottom")}
        hidden={!!removed.bottom}
        style={extras && !app && floating.bottom ? floatBox(floating.bottom, { background: "var(--tv-color-pane-bg)", display: "flex", flexDirection: "column" })
          : app && !appBottom ? { ...widgetStyle("bottom"), overflow: "hidden", minHeight: 0 } : { position: "relative", zIndex: bottomZ, ...widgetStyle("bottom") }}>
        {extras && !app && floating.bottom && <FloatHandles id="bottom" rect={floating.bottom} label="Bottom panel" />}
        {extras && !app && !floating.bottom && <PanelResizer side="bottom" current={bottomH || 39} />}
        <BottomPanel theme={theme} interval={selectedInterval} />
      </footer>

      {app && (
        <AppBridge
          symbol={symbol} interval={selectedInterval} theme={theme} replayActive={mode !== "idle"}
          drawOpen={appDraw} bottomOpen={appBottom}
          setSymbol={setSymbol} setInterval={iv => handleIntervalChange(iv)}
          setTheme={t => { if (t !== theme) toggleTheme(); }}
          setDrawOpen={setAppDraw} setBottomOpen={setAppBottom}
          openSheet={p => setMobilePanel(p)}
          openReplay={handleReplayClick}
          openPine={() => setShowPineEditor(true)}
        />
      )}

      {redesign && (
        <LayoutEditor rects={redesign} visible={widgetsShown} W={viewW} H={viewH} onRemove={id => setWidgetRemoved(id, true)}
          onChange={(id, r) => setRedesign(cur => (cur ? { ...cur, [id]: r } : cur))}
          onDone={() => finishRedesign(true)} onCancel={() => finishRedesign(false)}
          onReset={() => { setRedesign(defaultRects(viewW, viewH)); resetBarOrders(); }}
          onSaveTemplate={saveLayoutTemplate} />
      )}

      {cal.open && (
        <EconomicCalendarPanel theme={theme === "dark" ? "dark" : "light"} onClose={() => calendarDock.set({ open: false, collapsed: false, maximized: false })} />
      )}
      {showPineEditor && (
        <PineEditorPanel
          key={pineOpenRequest?.key ?? "default"}
          theme={theme}
          onClose={closePineEditor}
          initialCode={pineOpenRequest?.code}
          initialScriptName={pineOpenRequest?.scriptName}
          initialLanguage={pineOpenRequest?.language}
        />
      )}

      {snapshotToast}

      {showPanelsHiddenToast && (
        <div style={{
          position: "fixed", bottom: "calc(var(--tv-bottom-toolbar-height) + 16px)", left: "50%",
          transform: "translateX(-50%)", backgroundColor: "rgba(30, 34, 45, 0.95)", color: "#fff",
          fontSize: "13px", padding: "8px 16px", borderRadius: "6px",
          display: "flex", alignItems: "center", gap: "8px",
          boxShadow: "0 2px 8px rgba(0,0,0,0.3)", zIndex: 5000, pointerEvents: "none",
        }}>
          <Info size={15} />
          Panels hidden. Press ESC to show panels.
        </div>
      )}

      {headerToast && (
        <div role="status" style={{
          position: "fixed", bottom: "calc(var(--tv-bottom-toolbar-height) + 16px)", left: "50%",
          transform: "translateX(-50%)", backgroundColor: "rgba(30, 34, 45, 0.95)", color: "#fff",
          fontSize: "13px", padding: "8px 16px", borderRadius: "6px",
          display: "flex", alignItems: "center", gap: "8px",
          boxShadow: "0 2px 8px rgba(0,0,0,0.3)", zIndex: 5000, pointerEvents: "none",
        }}>
          <Info size={15} />
          {headerToast}
        </div>
      )}

      <OrderTicket placement="floating" />
      <TradingDialogs />
      <TradingNotifications />
      <ExitHitFx />
      <ReplayResultsCard />
      <RiskLimitsDialog />
      <FlowRadar />
      <AlertToasts theme={theme} />
      <NewsGuardDialog />
      {extras && <PropGuardTracker />}
      {extras && <PropWarnDialog />}
      {extras && <PropChallengeWatcher />}
      <AiRangeOverlay />
      <ScreenerDock />

      {showAlertModal && (
        <CreateAlertModal
          key={editAlertId ?? "new"}
          theme={theme}
          symbol={symbol}
          initialPrice={alertInitialPrice}
          editId={editAlertId}
          onClose={() => { setShowAlertModal(false); setEditAlertId(undefined); }}
        />
      )}

      {showQuickSearch && (
        <QuickSearchDialog actions={quickActions} onClose={() => setShowQuickSearch(false)} />
      )}

      {leaveReplayOpen && <ReplayLeaveDialog onStay={() => setLeaveReplayOpen(false)} onLeave={leaveReplay} />}
      <BacktestSessionBar symbol={symbol} interval={selectedInterval} intervalLabel={intervalLabel}
        onSymbol={setSymbol} onInterval={(iv, label) => handleIntervalChange(iv, label)} />
      {extras && <GamePlayer symbol={symbol} interval={selectedInterval}
        onSymbol={setSymbol} onInterval={(iv, label) => handleIntervalChange(iv, label)} />}
      {extras && <GameStage />}
      {extras && <GameStreamer />}
      {extras && <GameWatcher symbol={symbol} interval={selectedInterval}
        onSymbol={setSymbol} onInterval={(iv, label) => handleIntervalChange(iv, label)} />}
      {showShortcuts && <KeyboardShortcutsDialog onClose={() => setShowShortcuts(false)} />}

      {showFeedback && (
        <FeedbackPanel
          theme={theme}
          symbol={symbol}
          interval={intervalLabel}
          onClose={() => setShowFeedback(false)}
        />
      )}
      {/* The chart's feedback icon: a small bubble above the bottom bar, on the chart's bottom-left
          corner beside the logo; clicking it opens the bug-report panel. Hidden when panels are
          hidden or the panel itself is open */}
      {/* (the round feedback button on the chart is gone: Send feedback is in quick search, Ctrl + K) */}

      {/* Collab charts: opening links and invites, keeping the shared chart in step, others' cursors and trades */}
      {extras && <CollabController />}
      <CollabDrawingSync />
      <PremiumPrompt />
      <CollabChartSync
        symbol={symbol}
        interval={selectedInterval}
        indicators={activeIndicators}
        setSymbol={setSymbol}
        // The room's timeframe as it is (a 30s or custom one too, without premium): only this
        // user's own switches go through the plan check (handleIntervalChange)
        setInterval={(i) => { setSelectedInterval(i); setIntervalLabel(intervalToLabel(i) || intervalShort(i)); }}
        setIndicators={setActiveIndicators}
      />
      <CollabPresenceSync symbol={symbol} />
      <CollabReplaySync />
      <CollabPineSync />
      <CollabAlertsSync />
      <CollabOverlay symbol={symbol} />
      {showCollabDialog && extras && (
        <CollabDialog symbol={symbol} interval={selectedInterval} indicators={activeIndicators} onClose={() => setShowCollabDialog(false)} />
      )}

      {showMobileMenu && (
        <MobileMenuDrawer
          isDark={theme === "dark"}
          drawingsPanelVisible={drawingsPanelVisible}
          onClose={() => setShowMobileMenu(false)}
          onOpenPanel={setMobilePanel}
          onOpenPineEditor={() => setShowPineEditor(true)}
          onOpenTradingPanel={() => window.dispatchEvent(new CustomEvent('tv:open-trading-panel'))}
          onToggleTheme={toggleTheme}
          onToggleDrawingsPanel={toggleDrawingsPanel}
        />
      )}

      {mobilePanel && (
        <MobilePanelSheet panel={mobilePanel} onClose={() => setMobilePanel(null)}>
          {mobilePanel === "alerts" ? (
            <AlertsSidebar />
          ) : mobilePanel === "object_tree" ? (
            <ObjectTreePanel />
          ) : (
            <RightToolbar symbol={symbol} onSymbolChange={(s) => { setSymbol(s); setMobilePanel(null); }} />
          )}
        </MobilePanelSheet>
      )}

      {showIntervalModal && (
        <ChangeIntervalModal
          theme={theme}
          currentInterval={selectedInterval}
          initialDigit={intervalInitialDigit}
          startInCustomForm={intervalCustomForm}
          onApply={(newInterval, newLabel) => {
            handleIntervalChange(newInterval, newLabel);
            setShowIntervalModal(false);
          }}
          onClose={() => setShowIntervalModal(false)}
        />
      )}
    </div>
  );
}

// A double-click on an empty part of a bar (not on a button, field, link or menu): pops it out
const blankTarget = (e: React.MouseEvent) => !(e.target as HTMLElement).closest("button, input, textarea, select, a, [role=menu], [role=menuitem], [contenteditable], canvas");

// The right-hand panels' names, for their floating windows' title bars
const PANEL_TITLES: Record<string, string> = {
  watchlist: "Watchlist", alerts: "Alerts", object_tree: "Object tree", collab: "Collab", chats: "Chats",
  notifications: "Notifications", backtest_sessions: "Backtest sessions", prop_guard: "Prop firm rule guard", prop_challenge: "Prop challenge simulator", voice: "Voice assistant",
};

// Right after another chart of a layout is clicked, the full chart moves into that pane and loads
// its symbol: until it has, the pane's own chart stays on top (no candles of the previous symbol
// under the new name, no blank pane)
// A pane's look frozen: its DOM copied, with each canvas's pixels (a clone's canvases are blank)
function frozenCopy(el: HTMLElement): HTMLElement {
  const copy = el.cloneNode(true) as HTMLElement;
  const from = el.querySelectorAll('canvas'), to = copy.querySelectorAll('canvas');
  to.forEach((c, i) => { const src = from[i]; if (!src) return; c.width = src.width; c.height = src.height; try { c.getContext('2d')?.drawImage(src, 0, 0); } catch { /* tainted */ } });
  copy.removeAttribute('data-active-chart'); copy.removeAttribute('data-chart-cell');
  copy.querySelectorAll('[data-active-chart],[data-chart-cell],[id]').forEach(n => { n.removeAttribute('data-active-chart'); n.removeAttribute('data-chart-cell'); n.removeAttribute('id'); });
  Object.assign(copy.style, { position: 'absolute', left: '0', top: '0', width: `${el.clientWidth}px`, height: `${el.clientHeight}px`, pointerEvents: 'none' });
  return copy;
}

// The pane just left: the full chart's frozen look over it until its own chart has drawn
function CellFreeze({ index }: { index: number }) {
  const holder = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(() => (window as any).__switchSnap?.cell === index && !!(window as any).__switchSnap?.toCell);
  useLayoutEffect(() => {
    if (!on) return;
    const w = window as any;
    const snap = w.__switchSnap?.toCell as HTMLElement | null;
    w.__switchSnap.toCell = null;
    if (snap && holder.current) holder.current.appendChild(snap);
    const t = setTimeout(() => setOn(false), 700);
    return () => clearTimeout(t);
  }, [on]);
  if (!on) return null;
  return <div ref={holder} style={{ position: "absolute", inset: 0, zIndex: 30, pointerEvents: "none", overflow: "hidden", background: "var(--tv-color-pane-bg)" }} />;
}

function SwitchCover({ index, cell, style, theme }: { index: number; cell: { symbol: string; interval: string; intervalLabel?: string; chartType?: string }; style: React.CSSProperties; theme: any }) {
  const want = `${cell.symbol}|${cell.interval}`;
  const [snap] = useState<HTMLElement | null>(() => { const w = window as any; const v = w.__switchSnap?.toActive ?? null; if (w.__switchSnap) w.__switchSnap.toActive = null; return v; });
  const [on, setOn] = useState(() => !!snap || (window as any).__chartDataKey !== want);
  const holder = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { if (snap && holder.current) holder.current.appendChild(snap); }, [snap]);
  useEffect(() => {
    if (!on) return;
    const started = Date.now();
    const t = setInterval(() => {
      const w = window as any;
      if (w.__chartDataKey === want || Date.now() - started > 10000) {
        clearInterval(t);
        // the pane's view onto the full chart, then the cover goes (a moment later: the chart
        // settles its own first view as its data arrives)
        // (put on a few times: the chart moves to its own saved view once as it settles)
        const put = () => {
          const v = w.__paneViews?.[index];
          // (in replay the chart's last bar is the replay's: its bars end there)
          const n = typeof w.__replayVisibleCutoff === "number" ? w.__replayVisibleCutoff + 1 : (w.__chartFullData || []).length;
          try { if (v && n && w.__chartDataKey === want) w.__chartInstance?.timeScale().setVisibleLogicalRange({ from: n - 1 - v.fromEnd, to: n - 1 - v.toEnd }); } catch { /* no chart */ }
        };
        [150, 400, 800].forEach(ms => setTimeout(put, ms));
        setTimeout(() => setOn(false), 860);
      }
    }, 80);
    return () => clearInterval(t);
  }, [on, want]);
  if (!on) return null;
  return (
    <div style={{ ...style, zIndex: 40, pointerEvents: "none", background: "var(--tv-color-pane-bg)", overflow: "hidden" }} data-name="layout-switch-cover">
      {snap ? <div ref={holder} style={{ position: "absolute", inset: 0 }} />
        : <SecondaryChart index={100 + index} symbol={cell.symbol} interval={cell.interval} intervalLabel={cell.intervalLabel || ""} theme={theme} chartType={cell.chartType as any} onActivate={() => {}} />}
    </div>
  );
}

export default function Home() {
  return (
    <DrawingProvider>
      <ReplayProvider>
        <Suspense fallback={<div>Loading...</div>}>
          <AppLayout />
        </Suspense>
      </ReplayProvider>
    </DrawingProvider>
  );
}
