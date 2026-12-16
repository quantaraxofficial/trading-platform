"use client";

import { intervalSeconds } from "../lib/intervals";
import { VcSpinner, VcBadge, VcMark, VcWordmark } from "./VcLogo";
import { observeStrategy } from '../lib/messageFilters';
import { gameRules } from "@/app/lib/games";
import { corporateEvents, eventMarkers, hasCorporateEvents, type CorporateEvents } from "@/app/lib/corporateEvents";
import { useVolumeColors, volumeColors } from "../lib/volumeColors";
import { withAlpha } from "../lib/chartBackgroundImage";
import { barEnd as blockBarEnd } from "../lib/barBlocks";
import { useEffect, useRef, useState, useCallback, useMemo, forwardRef, useSyncExternalStore, startTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { createChart, ColorType, ISeriesApi, IChartApi, CandlestickSeries, HistogramSeries, LineSeries, BarSeries, AreaSeries, BaselineSeries, LineType, PriceScaleMode, TickMarkType, LineStyle, createTextWatermark } from "@/app/lib/chart-engine";
import { CandleBodyAwareLine, candlestickBodyWidthCss } from "./chartPrimitives/CandleBodyAwareLine";
import { quietChartUpdates } from "./drawing/core/chartFrame";
import { buildBricks, isBrick } from "../lib/bricks";
import { StyleLayer, styleBars, styleBar, overlayPoint, overlayKind, overlayOptions, labelColor, styleOf } from "./chartPrimitives/ChartStyles";
import { useChartType, DRAWN_TYPES, BRICK_TYPES, type ChartType } from "../lib/chartType";
import { ExecutionMarks, type ExecMark } from "./chartPrimitives/ExecutionMarks";
import { SeriesSelection } from "./chartPrimitives/SeriesSelection";
import ChartNavButtons from "./ChartNavButtons";
import SymbolInfoDialog from "./SymbolInfoDialog";
import { attachLayoutSync } from "../lib/layoutSync";
import { watchlists as wlStore, wl as wlActions } from "./watchlist/store";
import { ReplayWatermark } from "./chartPrimitives/ReplayWatermark";
import { FutureGrid } from "./chartPrimitives/FutureGrid";
import { chartModeCursor, CROSSHAIR_CURSOR, demoCursorNow } from "./chartCursor";
import { pointerStyle } from "../lib/pointerStyle";
import dynamic from "next/dynamic";
const DrawingLayer = dynamic(() => import("./drawing/DrawingLayer"), { ssr: false });
import { SubBar } from "./drawing/ui/SubBar";
import { useDrawing } from "./drawing/core/DrawingContext";
import { useReplay } from "./ReplayContext";
import ReplayBar from "./ReplayBar";
import { Eye, Code, Trash2, MoreHorizontal, EyeOff, Clock, Star, Copy, RotateCcw, ChevronDown, ChevronUp, PlusSquare, ChevronRight, Settings as SettingsIcon, Zap, Check, Activity, Info, ListPlus, FilePenLine } from "lucide-react";
import VolumeSettingsModal from "./VolumeSettingsModal";
import EmaSettingsModal from "./EmaSettingsModal";
import SessionSettingsModal, { defaultSessionConfig } from "./SessionSettingsModal";
import ChartSettingsModal from "./ChartSettingsModal";
import SaveTemplateModal from "./SaveTemplateModal";
import CreateAlertModal from "./CreateAlertModal";
import StrategyReportPanel from "./StrategyReportPanel";
import { Footprint } from "./chartPrimitives/Footprint";
import OrderFlowTools from "./orderflow/OrderFlowTools";
import PaneControls from "./PaneControls";
import LiveNewsMarker from "./LiveNewsMarker";
import OptionChainPanel from "./OptionChainPanel";
import PositionBookButtons from "./drawing/PositionBookButtons";
import { hasExtras, usePremiumExtras } from "@/lib/access";
import { expectEffect, installErrorWatch } from "@/lib/actionWatch";
import { strategyDock } from "./strategy/strategyStore";
import { fetchPineTimeframeData } from "../lib/pineDataFetch";
import { appIntervalToPineTf, runCompiledPineAsync, getCompiledPineInputsMeta, type CompiledPine, type PineInputMeta } from "../lib/pineScriptEngine";
import { runScriptAsync, getScriptInputsMeta, asLanguage, type ScriptLanguage } from "../lib/scripting";
import PineSettingsModal from "./PineSettingsModal";
import { scriptDefault } from "../lib/scriptTemplates";
import { useAuth } from "@/context/AuthContext";
import { MultiSelectSubBar } from "./drawing/ui/MultiSelectSubBar";
import { TVSettingsIcon } from "./icons/TVIcons";
import { SubSettingsIcon } from "./drawing/ui/subbarIcons";
import { isTypingTarget } from "../lib/isTypingTarget";
import { db } from "@/lib/firebase";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { useAlerts } from "@/context/AlertsContext";
import { engine, useEngineState, openTicket, projectChartOrder, orderTypeAt, lastQtyFor, tradingUi } from "@/app/trading/store";
import { quoteOf, activeBook } from "@/app/trading/engine";
import { useTradingSettings } from "@/app/trading/settings";
import { formatQty } from "@/app/trading/instruments";
import TradingOverlay from "@/app/trading/TradingOverlay";
import { Tip, TipKey as Kbd, SymbolAvatar, Popover, MenuItem, MenuDivider } from "@/app/trading/ui";
import { saveBacktest } from "@/app/analytics/data";
import { installCursorLog } from "@/app/lib/cursorLog";
import { statusLine, type StatusLineSettings } from "../lib/statusLine";
import { loadFavoriteIndicators, saveFavoriteIndicators } from "@/app/utils/favoriteIndicators";
import { rememberExchangeTimezone, toChartTime, exchangeTimezoneOf } from "@/app/utils/exchangeTime";
import { createSeriesMarkers, MismatchDirection } from "@/app/lib/chart-engine";
import { futureTimes } from "../lib/futureTimes";
import { PineChartView } from "./pine/PineChartView";
import { usePineIndicators, isPineIndicator } from "./pine/usePineIndicators";
import { precomputeAllTimeframes, getAggCachedData, setAggCachedData, AGGREGATABLE_INTERVALS } from "@/app/utils/aggregateCandles";
import { displaySymbol } from "@/app/lib/symbolDisplay";

// The full "UTC" timezone selector list — city groups exactly as shown in the reference dropdown.
export const TIMEZONES: { label: string; tz: string }[] = [
  { label: 'UTC', tz: 'UTC' },
  { label: 'Exchange', tz: 'exchange' },
  { label: '(UTC-10) Honolulu', tz: 'Pacific/Honolulu' },
  { label: '(UTC-8) Anchorage', tz: 'America/Anchorage' },
  { label: '(UTC-8) Juneau', tz: 'America/Juneau' },
  { label: '(UTC-7) Los Angeles', tz: 'America/Los_Angeles' },
  { label: '(UTC-7) Phoenix', tz: 'America/Phoenix' },
  { label: '(UTC-7) Vancouver', tz: 'America/Vancouver' },
  { label: '(UTC-6) Denver', tz: 'America/Denver' },
  { label: '(UTC-6) Mexico City', tz: 'America/Mexico_City' },
  { label: '(UTC-6) San Salvador', tz: 'America/El_Salvador' },
  { label: '(UTC-5) Bogota', tz: 'America/Bogota' },
  { label: '(UTC-5) Chicago', tz: 'America/Chicago' },
  { label: '(UTC-5) Lima', tz: 'America/Lima' },
  { label: '(UTC-4) Caracas', tz: 'America/Caracas' },
  { label: '(UTC-4) New York', tz: 'America/New_York' },
  { label: '(UTC-4) Santiago', tz: 'America/Santiago' },
  { label: '(UTC-4) Toronto', tz: 'America/Toronto' },
  { label: '(UTC-3) Buenos Aires', tz: 'America/Argentina/Buenos_Aires' },
  { label: '(UTC-3) Halifax', tz: 'America/Halifax' },
  { label: '(UTC-3) Sao Paulo', tz: 'America/Sao_Paulo' },
  { label: '(UTC) Azores', tz: 'Atlantic/Azores' },
  { label: '(UTC) Reykjavik', tz: 'Atlantic/Reykjavik' },
  { label: '(UTC+1) Casablanca', tz: 'Africa/Casablanca' },
  { label: '(UTC+1) Dublin', tz: 'Europe/Dublin' },
  { label: '(UTC+1) Lagos', tz: 'Africa/Lagos' },
  { label: '(UTC+1) Lisbon', tz: 'Europe/Lisbon' },
  { label: '(UTC+1) London', tz: 'Europe/London' },
  { label: '(UTC+1) Tunis', tz: 'Africa/Tunis' },
  { label: '(UTC+2) Amsterdam', tz: 'Europe/Amsterdam' },
  { label: '(UTC+2) Belgrade', tz: 'Europe/Belgrade' },
  { label: '(UTC+2) Berlin', tz: 'Europe/Berlin' },
  { label: '(UTC+2) Bratislava', tz: 'Europe/Bratislava' },
  { label: '(UTC+2) Brussels', tz: 'Europe/Brussels' },
  { label: '(UTC+2) Budapest', tz: 'Europe/Budapest' },
  { label: '(UTC+2) Copenhagen', tz: 'Europe/Copenhagen' },
  { label: '(UTC+2) Johannesburg', tz: 'Africa/Johannesburg' },
  { label: '(UTC+2) Ljubljana', tz: 'Europe/Ljubljana' },
  { label: '(UTC+2) Luxembourg', tz: 'Europe/Luxembourg' },
  { label: '(UTC+2) Madrid', tz: 'Europe/Madrid' },
  { label: '(UTC+2) Malta', tz: 'Europe/Malta' },
  { label: '(UTC+2) Oslo', tz: 'Europe/Oslo' },
  { label: '(UTC+2) Paris', tz: 'Europe/Paris' },
  { label: '(UTC+2) Prague', tz: 'Europe/Prague' },
  { label: '(UTC+2) Rome', tz: 'Europe/Rome' },
  { label: '(UTC+2) Stockholm', tz: 'Europe/Stockholm' },
  { label: '(UTC+2) Vienna', tz: 'Europe/Vienna' },
  { label: '(UTC+2) Warsaw', tz: 'Europe/Warsaw' },
  { label: '(UTC+2) Zagreb', tz: 'Europe/Zagreb' },
  { label: '(UTC+2) Zurich', tz: 'Europe/Zurich' },
  { label: '(UTC+3) Athens', tz: 'Europe/Athens' },
  { label: '(UTC+3) Bahrain', tz: 'Asia/Bahrain' },
  { label: '(UTC+3) Bucharest', tz: 'Europe/Bucharest' },
  { label: '(UTC+3) Cairo', tz: 'Africa/Cairo' },
  { label: '(UTC+3) Helsinki', tz: 'Europe/Helsinki' },
  { label: '(UTC+3) Istanbul', tz: 'Europe/Istanbul' },
  { label: '(UTC+3) Jerusalem', tz: 'Asia/Jerusalem' },
  { label: '(UTC+3) Kuwait', tz: 'Asia/Kuwait' },
  { label: '(UTC+3) Moscow', tz: 'Europe/Moscow' },
  { label: '(UTC+3) Nairobi', tz: 'Africa/Nairobi' },
  { label: '(UTC+3) Nicosia', tz: 'Asia/Nicosia' },
  { label: '(UTC+3) Qatar', tz: 'Asia/Qatar' },
  { label: '(UTC+3) Riga', tz: 'Europe/Riga' },
  { label: '(UTC+3) Riyadh', tz: 'Asia/Riyadh' },
  { label: '(UTC+3) Sofia', tz: 'Europe/Sofia' },
  { label: '(UTC+3) Tallinn', tz: 'Europe/Tallinn' },
  { label: '(UTC+3) Vilnius', tz: 'Europe/Vilnius' },
  { label: "(UTC+3:30) Tehran", tz: 'Asia/Tehran' },
  { label: '(UTC+4) Dubai', tz: 'Asia/Dubai' },
  { label: '(UTC+4) Muscat', tz: 'Asia/Muscat' },
  { label: "(UTC+4:30) Kabul", tz: 'Asia/Kabul' },
  { label: '(UTC+5) Ashgabat', tz: 'Asia/Ashgabat' },
  { label: '(UTC+5) Astana', tz: 'Asia/Almaty' },
  { label: '(UTC+5) Karachi', tz: 'Asia/Karachi' },
  { label: "(UTC+5:30) Colombo", tz: 'Asia/Colombo' },
  { label: "(UTC+5:30) Kolkata", tz: 'Asia/Kolkata' },
  { label: "(UTC+5:45) Kathmandu", tz: 'Asia/Kathmandu' },
  { label: '(UTC+6) Dhaka', tz: 'Asia/Dhaka' },
  { label: "(UTC+6:30) Yangon", tz: 'Asia/Yangon' },
  { label: '(UTC+7) Bangkok', tz: 'Asia/Bangkok' },
  { label: '(UTC+7) Ho Chi Minh', tz: 'Asia/Ho_Chi_Minh' },
  { label: '(UTC+7) Jakarta', tz: 'Asia/Jakarta' },
  { label: '(UTC+8) Chongqing', tz: 'Asia/Shanghai' },
  { label: '(UTC+8) Hong Kong', tz: 'Asia/Hong_Kong' },
  { label: '(UTC+8) Kuala Lumpur', tz: 'Asia/Kuala_Lumpur' },
  { label: '(UTC+8) Manila', tz: 'Asia/Manila' },
  { label: '(UTC+8) Perth', tz: 'Australia/Perth' },
  { label: '(UTC+8) Shanghai', tz: 'Asia/Shanghai' },
  { label: '(UTC+8) Singapore', tz: 'Asia/Singapore' },
  { label: '(UTC+8) Taipei', tz: 'Asia/Taipei' },
  { label: '(UTC+9) Seoul', tz: 'Asia/Seoul' },
  { label: '(UTC+9) Tokyo', tz: 'Asia/Tokyo' },
  { label: "(UTC+9:30) Adelaide", tz: 'Australia/Adelaide' },
  { label: '(UTC+10) Brisbane', tz: 'Australia/Brisbane' },
  { label: '(UTC+10) Sydney', tz: 'Australia/Sydney' },
  { label: '(UTC+11) Norfolk Island', tz: 'Pacific/Norfolk' },
  { label: '(UTC+12) New Zealand', tz: 'Pacific/Auckland' },
  { label: "(UTC+12:45) Chatham Islands", tz: 'Pacific/Chatham' },
  { label: '(UTC+13) Tokelau', tz: 'Pacific/Fakaofo' },
];

// TradingView's default bar spacing (what Reset chart view returns to)
const DEFAULT_BAR_SPACING = 6;
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The price scale (mode/invert/autoscale/manual zoom) has no subscribe-to-change API like
// the time scale does, so DrawingLayer can't natively react to it — this event lets it
// know to re-project its shapes onto the new price coordinates right away instead of
// waiting for some unrelated re-render to happen to catch it up.
function notifyPriceScaleChanged() {
  window.dispatchEvent(new CustomEvent('tv-price-scale-changed'));
}

// The "Exchange" timezone option: the chart symbol's exchange time zone (set by the chart)
let currentExchangeTz = 'UTC';

// Reads a unix timestamp's wall-clock components in a given IANA timezone (or the "exchange"
// sentinel: the chart symbol's exchange time zone).
function getZonedDateParts(unixSeconds: number, tz: string) {
  const d = new Date(unixSeconds * 1000);
  const zone = tz === 'exchange' ? currentExchangeTz : tz;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hour12: false,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short',
    }).formatToParts(d);
    const get = (t: string) => parts.find(p => p.type === t)?.value || '0';
    let hour = get('hour');
    if (hour === '24') hour = '00';
    return {
      weekday: get('weekday'),
      year: get('year'),
      month: parseInt(get('month'), 10) - 1,
      day: parseInt(get('day'), 10),
      hour,
      minute: get('minute'),
      second: get('second'),
    };
  } catch {
    return {
      weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()],
      year: String(d.getFullYear()),
      month: d.getMonth(),
      day: d.getDate(),
      hour: String(d.getHours()).padStart(2, '0'),
      minute: String(d.getMinutes()).padStart(2, '0'),
      second: String(d.getSeconds()).padStart(2, '0'),
    };
  }
}

// Utility: "Wed 02 Sep '26  00:09" style formatting, shared by the crosshair label and the replay split-line label.
// Without a `tz`, keeps the original local-browser-time behavior for callers that don't care about the timezone selector.
// A trading game that hides its dates: "Day n" from the game's first bar (day 1), and the time of day
const gameDay = (unixSeconds: number): string | null => {
  const start = typeof window !== 'undefined' ? (window as any).__gameHideDates : null;
  return typeof start === 'number' ? `Day ${Math.floor((unixSeconds - start) / 86400) + (unixSeconds >= start ? 1 : 0)}` : null;
};
function formatCrosshairTime(unixSeconds: number, tz?: string): string {
  const hidden = gameDay(unixSeconds);
  if (hidden) { const q = getZonedDateParts(unixSeconds, tz || Intl.DateTimeFormat().resolvedOptions().timeZone); return `${hidden}  ${formatClock(q.hour, q.minute)}`; }
  const p = tz ? getZonedDateParts(unixSeconds, tz) : (() => {
    const d = new Date(unixSeconds * 1000);
    return {
      weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()],
      year: String(d.getFullYear()),
      month: d.getMonth(),
      day: d.getDate(),
      hour: String(d.getHours()).padStart(2, '0'),
      minute: String(d.getMinutes()).padStart(2, '0'),
    };
  })();
  const date = formatDatePattern(p);
  return timeFmt.dailyOrMore ? date : `${date}  ${formatClock(p.hour, p.minute)}`;
}

// Settings → Scales and lines → Time scale: day of week, date format and 12/24-hour clock
// (module-level: lightweight-charts' formatters read them when they draw)
const timeFmt = { dayOfWeek: true, dateFormat: "Mon 29 Sep '97", hours12: false, dailyOrMore: false };
function formatDatePattern(p: { weekday: string; year: string; month: number; day: number }): string {
  const pat = timeFmt.dayOfWeek ? timeFmt.dateFormat : timeFmt.dateFormat.replace(/^Mon /, '');
  const map: Record<string, string> = {
    Mon: p.weekday, Q3: `Q${Math.floor(p.month / 3) + 1}`, '1997': p.year, "'97": `'${p.year.slice(-2)}`, '97': p.year.slice(-2),
    Sep: MONTH_ABBR[p.month], '29': String(p.day).padStart(2, '0'), '09': String(p.month + 1).padStart(2, '0'),
  };
  return pat.replace(/Mon|Q3|1997|'97|97|Sep|29|09/g, t => map[t]);
}
function formatClock(hour: string, minute: string, second?: string): string {
  const tail = second !== undefined ? `:${second}` : '';
  if (!timeFmt.hours12) return `${hour}:${minute}${tail}`;
  const h = parseInt(hour, 10);
  return `${h % 12 || 12}:${minute}${tail} ${h < 12 ? 'AM' : 'PM'}`;
}

// Formats a time-axis tick mark, timezone-aware, matching lightweight-charts' own tick-granularity switching.
function formatTickMark(unixSeconds: number, tickMarkType: TickMarkType, tz: string): string {
  const p = getZonedDateParts(unixSeconds, tz);
  const hidden = gameDay(unixSeconds);
  if (hidden && (tickMarkType === TickMarkType.Year || tickMarkType === TickMarkType.Month || tickMarkType === TickMarkType.DayOfMonth)) return hidden;
  switch (tickMarkType) {
    case TickMarkType.Year: return p.year;
    case TickMarkType.Month: return `${MONTH_ABBR[p.month]} '${p.year.slice(-2)}`;
    case TickMarkType.DayOfMonth: return `${MONTH_ABBR[p.month]} ${p.day}`;
    case TickMarkType.TimeWithSeconds: return formatClock(p.hour, p.minute, p.second);
    case TickMarkType.Time:
    default: return formatClock(p.hour, p.minute);
  }
}

// Utility: get the duration of one candle in milliseconds for any interval string
function getIntervalMs(interval: string): number {
  const map: Record<string, number> = {
    '30s': 30_000,
    '1min': 60_000, '5min': 5 * 60_000, '15min': 15 * 60_000,
    '30min': 30 * 60_000, '45min': 45 * 60_000,
    '1h': 3600_000, '2h': 2 * 3600_000, '4h': 4 * 3600_000,
    '1day': 86400_000, '1week': 7 * 86400_000, '1month': 30 * 86400_000,
  };
  if (map[interval]) return map[interval];
  // Sub-minute second intervals (e.g. "30s")
  const ms = interval.match(/^(\d+)s$/);
  if (ms) return parseInt(ms[1], 10) * 1000;
  // Custom minute intervals like "4min", "7min"
  const m = interval.match(/^(\d+)min$/);
  if (m) return parseInt(m[1], 10) * 60_000;
  // Custom hour intervals like "3h"
  const mh = interval.match(/^(\d+)h$/);
  if (mh) return parseInt(mh[1], 10) * 3600_000;
  // Custom day and week intervals like "2day", "3week"
  const md = interval.match(/^(\d+)day$/);
  if (md) return parseInt(md[1], 10) * 86400_000;
  const mw = interval.match(/^(\d+)week$/);
  if (mw) return parseInt(mw[1], 10) * 7 * 86400_000;
  // Custom multi-month intervals like "3month", "6month", "12month" (approximate)
  const mm = interval.match(/^(\d+)month$/);
  if (mm) return parseInt(mm[1], 10) * 30 * 86400_000;
  return 60_000; // fallback to 1min
}

interface ChartContainerProps {
  theme: string;
  interval: string;
  intervalLabel?: string;
  symbol?: string;
  activeIndicators?: {id: string, name: string, visible?: boolean, inputs?: Record<string, any>, config?: Record<string, any>}[];
  // Changes one indicator entry (its inputs or visibility), saved with the layout
  onUpdateIndicator?: (id: string, patch: { inputs?: Record<string, any>; visible?: boolean; config?: Record<string, any> }) => void;
  onRemoveIndicator?: (id: string) => void;
  onOpenOrderPanel?: (side: "buy" | "sell") => void;
  initialTargetTimestamp?: number | null;
  initialBarSpacing?: number | null;
  onChartStateChange?: (timestamp: number, barSpacing: number) => void;
  triggerSettings?: number;
}

// The Pine script on the chart, kept for the next load
const PINE_ON_CHART_KEY = "tv:pineOnChart";

// ── Stock data cache (localStorage) ───────────────────────────────────────────
// Moved to lib/stockDataCache.ts so it can be shared with the Pine engine's
// multi-timeframe fetcher without a circular import between this file and
// PineEditorPanel.tsx. Re-exported here since other files still import these
// from "./ChartContainer".
import { getCacheKey, getCachedData, setCachedData } from "../lib/stockDataCache";
import { barVolume, volumeHistogram, formatVolume } from "../utils/volume";
import { rememberFromSeriesMeta, useSymbolInfo, marketOpenNow, getSymbolInfo } from "../utils/symbolInfo";
import { getEarliestBarTime } from "../utils/earliestBar";
import { useEscapeClose } from "../lib/useEscapeClose";
import TvMenu, { type TvMenuItem } from "./ui/TvMenu";
import { MenuAlertIcon, MenuBuyIcon, MenuSellIcon, MenuAddOrderIcon, MenuSettingsIcon, MenuResetIcon } from "./ui/tvMenuIcons";
import ChartTableView from "./ChartTableView";
import { useChartTick } from "./drawing/core/useChartTick";
import { chartObjects, sameObjects, type ChartObject, type DataWindowData, type DataWindowSection, type DataWindowRow } from "../lib/chartObjects";
import { sideOfPlacement, applyScaleSide, mainPriceScale, paneGeometry, onPriceAxis, mainScaleSide } from "../lib/priceScaleSide";
import { applyChartWheel, stopChartGlide } from "../lib/chartWheel";
import { registerChartBars, registerChartInfo } from "../lib/chartBars";
import { registerVoiceFunctions, registerVoiceCommands, VoiceQuestion, type VoiceArgs } from "../lib/voice/registry";
const ask = (q: string): never => { throw new VoiceQuestion(q); };
import { easedAutoscale } from "../lib/easedAutoscale";
import { computeEma, normalizeEma, savedEmaDefaults, emaVisibleOnInterval, emaInputsText, type EmaConfig } from "../lib/emaCalc";
import { BandFill } from "./chartPrimitives/BandFill";
import { SessionBreaks } from "./chartPrimitives/SessionBreaks";
import { EconomicEvents, type EventMark } from "./chartPrimitives/EconomicEvents";
import { fetchEconomicEvents, symbolCurrencies, fmtTime as fmtEventTime, IMPACT_COLOR, IMPACT_LABEL } from "../lib/economicCalendar";
import { chartSettings, themeCanvas, precisionFormat, wheelSpeed, type ChartSettings } from "../lib/chartSettings";
import { chartBgImage, canvasBackgroundCss } from "../lib/chartBackgroundImage";
import type { DateRangeSpan } from "./BottomPanel";
import { detectPrecision, simulatedQuote } from "@/app/utils/pricePrecision";
import { feedTimeToUnix } from "../utils/feedTime";
import { backendFetch, BACKEND_URL } from "@/lib/backend";
import { fetchVantageCandles, isVantageSymbol, vantageBarEnd, vantageBarTime, vantageInterval, vantageMarketOpen } from "../lib/vantageFeed";
import { cryptoBarTime, cryptoInterval, fetchCryptoCandles, isCryptoSymbol } from "../lib/cryptoFeed";
import { barEnd, barStart, momentAfter } from "../lib/barSpan";
import { isSketch, sketchCandles, sketchRev, subscribeSketch } from "../lib/sketch";
import { isGameData, gameDataCandles } from "../lib/gameData";
import { featureLocked, requireFeature } from "@/lib/access";
import { DEFAULT_FONT_STACK, FONTS, applySiteFont, type FontKey } from "../lib/fonts";
import { CollabIcon } from "./collab/icons";
import { useCollabAlerts } from "../lib/collab/session";
export { getCacheKey, getCachedData, setCachedData } from "../lib/stockDataCache";

// Requests currently on the wire, keyed like the localStorage cache. The cache only
// fills once a response has arrived, so several effects asking for the same
// symbol/interval at the same moment (initial load runs the loader more than once,
// plus React StrictMode's double-invoke in dev) each missed it and each hit the
// paid API. Sharing the pending promise makes them all wait on a single request.
const inflightStockFetches = new Map<string, Promise<any[]>>();

export function fetchStockData(symbol: string = 'AAPL', interval: string = '1min', endDate?: string, lastPrice?: number, startDate?: string): Promise<any[]> {
  // (the sketch board's made-up candles: lib/sketch)
  if (isSketch(symbol)) return Promise.resolve(sketchCandles(interval, endDate));
  // (a trading game's own candles: lib/gameData)
  if (isGameData(symbol)) return gameDataCandles(symbol, endDate, startDate);
  const key = getCacheKey(symbol, interval, endDate, startDate);
  let pending = inflightStockFetches.get(key);
  if (!pending) {
    pending = fetchStockDataUncached(symbol, interval, endDate, lastPrice, startDate)
      .finally(() => { inflightStockFetches.delete(key); });
    inflightStockFetches.set(key, pending);
  }
  // Callers sort/filter/mutate what they get back, so each waiter gets its own copy.
  return pending.then(rows => rows.map(r => ({ ...r })));
}

async function fetchStockDataUncached(symbol: string = 'AAPL', interval: string = '1min', endDate?: string, lastPrice?: number, startDate?: string) {
  // Vantage symbols (XAUUSD): only our server, never a browser cache or TwelveData — those are
  // other prices / other candles (an old cached copy, or a fallback after one failed request,
  // showed wrong bars until a reload). A failed request is retried; if the server still can't
  // answer, nothing is shown rather than the other feed's prices
  if (isVantageSymbol(symbol) && vantageInterval(interval)) {
    for (const wait of [0, 700, 2000]) {
      if (wait) await new Promise(r => setTimeout(r, wait));
      const bars = await fetchVantageCandles(symbol, interval, endDate, startDate);
      if (bars) return bars;
    }
    console.warn(`[Vantage] no candles for ${symbol} ${interval} after 3 tries`);
    return [];
  }
  // Our Binance pairs (BTCUSDT…): our server's candles from the stored 1-second bars, the same way
  if (isCryptoSymbol(symbol) && cryptoInterval(interval)) {
    for (const wait of [0, 700, 2000]) {
      if (wait) await new Promise(r => setTimeout(r, wait));
      const bars = await fetchCryptoCandles(symbol, interval, endDate, startDate);
      if (bars) return bars;
    }
    console.warn(`[Crypto] no candles for ${symbol} ${interval} after 3 tries`);
    return [];
  }
  const cacheKey = getCacheKey(symbol, interval, endDate, startDate);
  
  // Check cache first
  const cached = getCachedData(cacheKey, endDate);
  if (cached && cached.length > 0) {
    console.log(`[Cache] HIT for ${symbol}/${interval} (${cached.length} bars)`);
    return cached;
  }

  try {
    // Vantage symbols (XAUUSD) come from our own store on every timeframe; TwelveData only when
    // the store can't answer (an interval it can't build, or nothing stored yet). Not cached here:
    // the backend answers quickly and the newest bar keeps moving
    const vantage = await fetchVantageCandles(symbol, interval, endDate, startDate);
    if (vantage) return vantage;

    let url = `/api/stock-data?symbol=${encodeURIComponent(symbol)}&interval=${interval}`;
    if (endDate) url += `&end_date=${encodeURIComponent(endDate)}`;
    if (startDate) url += `&start_date=${encodeURIComponent(startDate)}`;
    
    const response = await fetch(url);
    const data = await response.json();
    rememberExchangeTimezone(symbol, data?.meta?.exchange_timezone);
    rememberFromSeriesMeta(symbol, data?.meta);
    
    if (data.error && data.error.toLowerCase().includes('limit')) {
      const e: any = new Error('API_LIMIT');
      e.scope = /\bday\b|daily/i.test(data.error) ? 'day' : 'minute';
      throw e;
    }
    
    if (data.error) return [];
    if (!data.values || !Array.isArray(data.values)) return [];
    const result = data.values.map((item: any) => ({
      time: feedTimeToUnix(item.datetime),
      open: parseFloat(item.open),
      high: parseFloat(item.high),
      low: parseFloat(item.low),
      close: parseFloat(item.close),
      volume: barVolume(item)
    })).reverse();
    
    // Cache the result
    if (result.length > 0) {
      setCachedData(cacheKey, result);
      console.log(`[Cache] STORED ${symbol}/${interval} (${result.length} bars)`);
    }
    
    return result;
  } catch (err: any) {
    if (err.message === 'API_LIMIT') throw err;
    return [];
  }
}

// Weekend bars are feed artefacts, dropped; Vantage's Sunday-evening bars are the real week open
function weekendBar(symbol: string, time: number): boolean {
  // (crypto trades at the weekend too)
  if (isVantageSymbol(symbol) || isSketch(symbol) || isCryptoSymbol(symbol) || isGameData(symbol)) return false;
  const day = new Date(time * 1000).getUTCDay();
  return day === 0 || day === 6;
}

// The EMA settings' line style as lightweight-charts' lineStyle (0 solid, 1 dotted, 2 dashed)
const emaLineStyle = (s?: string) => (s === 'Dotted' ? 1 : s === 'Dashed' ? 2 : 0);

// Helper: remap drawing points from one dataset to another, extrapolating for out-of-range times
export function remapDrawingPoints(drawings: any[], stockData: any[], label: string, oldStockData?: any[]) {
  if (!drawings || drawings.length === 0 || stockData.length === 0) return drawings;
  
  // Calculate average bar spacing in seconds for extrapolation
  const avgBarSpacing = stockData.length > 1
    ? (stockData[stockData.length - 1].time - stockData[0].time) / (stockData.length - 1)
    : 300; // fallback to 5min
  
  // A timeframe's own bar length: the commonest gap between bars (the median of the latest ones), not
  // the average, which nights and weekends stretch well past it (a 4h chart's came to ~5.5 hours)
  const barLength = (data?: any[]): number | null => {
    if (!data || data.length < 2) return null;
    const gaps: number[] = [];
    for (let i = Math.max(1, data.length - 500); i < data.length; i++) { const g = data[i].time - data[i - 1].time; if (g > 0) gaps.push(g); }
    if (!gaps.length) return null;
    gaps.sort((a, b) => a - b);
    return gaps[Math.floor(gaps.length / 2)];
  };
  const oldBarSpacing = barLength(oldStockData);
  const newBarSpacing = barLength(stockData);
  
  // Helper: compute time from logical index in old data
  const getTimeFromOldLogical = (logical: number): number | null => {
    if (!oldStockData || oldStockData.length === 0) return null;
    const intIdx = Math.floor(logical);
    const fraction = logical - intIdx;
    
    if (intIdx >= 0 && intIdx < oldStockData.length) {
      if (fraction > 0 && intIdx + 1 < oldStockData.length) {
        return oldStockData[intIdx].time + fraction * (oldStockData[intIdx + 1].time - oldStockData[intIdx].time);
      }
      return oldStockData[Math.min(Math.round(logical), oldStockData.length - 1)].time;
    }
    
    // Extrapolate for out-of-range
    if (oldStockData.length >= 2) {
      const spacing = (oldStockData[oldStockData.length - 1].time - oldStockData[0].time) / (oldStockData.length - 1);
      return oldStockData[0].time + logical * spacing;
    }
    return null;
  };

  // Helper: remap a single point to the new data
  const remapPoint = (p: any, pointTime: number, skipMagnetSnap: boolean) => {
    const firstTime = stockData[0].time;
    const lastTime = stockData[stockData.length - 1].time;
    
    if (pointTime >= firstTime && pointTime <= lastTime) {
      // Time is within range — find the closest candle using binary search
      let lo = 0, hi = stockData.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (stockData[mid].time < pointTime) lo = mid + 1;
        else hi = mid;
      }
      let closestIdx = lo;
      if (lo > 0 && Math.abs(stockData[lo - 1].time - pointTime) < Math.abs(stockData[lo].time - pointTime)) {
        closestIdx = lo - 1;
      }
      
      // Compute fractional logical for precise placement between candles
      let fractionalLogical = closestIdx;
      if (closestIdx < stockData.length - 1) {
        const candleTime = stockData[closestIdx].time;
        const nextCandleTime = stockData[closestIdx + 1].time;
        if (nextCandleTime > candleTime && pointTime > candleTime) {
          const frac = (pointTime - candleTime) / (nextCandleTime - candleTime);
          fractionalLogical = closestIdx + Math.min(frac, 0.999);
        }
      }
      
      // Magnet-snap: only for non-fibonacci or when not skipped
      // Use a tight search range to avoid false matches on distant candles
      if (!skipMagnetSnap) {
        const searchStart = Math.max(0, closestIdx - 3);
        const searchEnd = Math.min(stockData.length - 1, closestIdx + 3);
        
        for (let i = searchStart; i <= searchEnd; i++) {
          const c = stockData[i];
          const minD = Math.min(
            Math.abs(c.open - p.price),
            Math.abs(c.high - p.price),
            Math.abs(c.low - p.price),
            Math.abs(c.close - p.price)
          );
          
          if (minD < 0.0001) {
            return { ...p, time: pointTime, logical: i };
          }
        }
      }
      
      return { ...p, time: pointTime, logical: fractionalLogical };
    } else {
      // Time is OUTSIDE the data range — extrapolate
      const extrapolatedLogical = (pointTime - firstTime) / avgBarSpacing;
      return { ...p, time: pointTime, logical: extrapolatedLogical };
    }
  };

  return drawings.map(d => {
    if (!d.points) return d;
    
    // A Fib keeps its territory on every timeframe, after a switch and after a reload alike:
    // - its saved times are never rewritten (each switch used to stretch them a little further);
    // - one drawn on a single candle (both ends on it) spreads, on smaller timeframes only, over that
    //   candle's own length (`fibSpan`: its timeframe's bar length, remembered on the drawing so a reload
    //   or a second switch spreads it the same), from the candle's first small bar's left edge to its
    //   last one's right edge; on its own timeframe and larger ones it's back on the one candle;
    // - its ends aren't moved sideways onto a candle that happens to share their price
    if (d.type === 'fibonacci' && d.points.length === 2) {
      const pts = d.points;
      let time0 = pts[0].time;
      let time1 = pts[1].time;
      if (!time0 && pts[0].logical !== undefined) time0 = getTimeFromOldLogical(pts[0].logical);
      if (!time1 && pts[1].logical !== undefined) time1 = getTimeFromOldLogical(pts[1].logical);
      if (time0 && time1) {
        const sameCandle = (len: number | null) => !!len && Math.abs(time1 - time0) < len * 0.5;
        const span: number | null = (d as any).fibSpan ?? (sameCandle(oldBarSpacing) ? oldBarSpacing : null);
        const keep = (q: any, t: number, at: number) => ({ ...remapPoint(q, at, true), time: q.time ?? t });
        if (span && sameCandle(span)) {
          const base = Math.min(time0, time1);
          if (newBarSpacing && newBarSpacing < span * 0.75) {
            const a = keep(pts[0], time0, base), z = keep(pts[1], time1, base + span);
            return { ...d, fibSpan: span, points: [{ ...a, logical: a.logical - 0.5 }, { ...z, logical: z.logical - 0.5 }] };
          }
          return { ...d, fibSpan: span, points: [keep(pts[0], time0, time0), keep(pts[1], time1, time1)] };
        }
        return { ...d, points: [keep(pts[0], time0, time0), keep(pts[1], time1, time1)] };
      }
    }

    return {
      ...d,
      points: d.points.map((p: any) => {
        let pointTime = p.time;
        
        // If time is missing, compute it from old data using the logical index
        if (!pointTime && p.logical !== undefined) {
          pointTime = getTimeFromOldLogical(p.logical);
          if (!pointTime) return p;
        }
        if (!pointTime) return p;
        
        return remapPoint(p, pointTime, false);
      })
    };
  });
}


export default function ChartContainer({ 
  theme = "light", interval = "15min", intervalLabel = "15m", symbol = "AAPL",
  activeIndicators = [], onRemoveIndicator, onUpdateIndicator, onOpenOrderPanel,
  initialTargetTimestamp = null, initialBarSpacing = null, onChartStateChange,
  triggerSettings
}: ChartContainerProps) {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  // Debug, off by default: console logs of every cursor change on the chart ([CursorLog];
  // localStorage tv:cursorLog = 1)
  useEffect(() => {
    const el = (chartContainerRef.current?.closest('[data-active-chart]') as HTMLElement | null) || chartContainerRef.current;
    return el ? installCursorLog(el) : undefined;
  }, []);
  const overlayRef = useRef<HTMLDivElement>(null);
  const { activeTool, shiftDrawings, setSymbol: setDrawingSymbol, setDrawings, selectedShapeId } = useDrawing();
  // Demonstration's hint at the chart's foot, as TradingView's ("Hold Alt for temporary drawing"):
  // shown each time the tool is picked, until its ✕
  const [demoHintClosed, setDemoHintClosed] = useState(false);
  useEffect(() => { if (activeTool !== 'demonstration') setDemoHintClosed(false); }, [activeTool]);
  const { mode, replayIndex, startReplayAt, getReplayTime, getReplayEnd, getPlayed, stopReplay, togglePlay, stepBack, stepForward, setHoverX, hoverX, updateReplayData, cancelSelect } = useReplay();
  const { checkAlerts, alerts, updateAlert } = useAlerts();
  // A collab's shared alerts: drawn too, in the colour of whoever set them
  const sharedAlerts = useCollabAlerts();
  const tradingState = useEngineState();
  const tradingSettings = useTradingSettings();

  // Keep track of active price lines so we can remove them when they update or close
  const priceLinesRef = useRef<any[]>([]);

  // Sync symbol with DrawingContext
  useEffect(() => {
    setDrawingSymbol(symbol);
  }, [symbol, setDrawingSymbol]);

  // Expose the currently loaded symbol/interval globally, mirroring the
  // window.__chartFullData pattern, so panels like the Pine Editor (which
  // aren't wired with these as props) can fetch other-timeframe data for
  // request.security()/request.security_lower_tf() against the right symbol.
  useEffect(() => {
    (window as any).__chartSymbol = symbol;
    (window as any).__chartInterval = interval;
    // Zoom In history belongs to the old bars; start over (Zoom Out hides again)
    (window as any).__zoomStack = [];
    window.dispatchEvent(new CustomEvent('tv:zoom-depth', { detail: 0 }));
  }, [symbol, interval]);

  const [chart, setChart] = useState<IChartApi | null>(null);
  const [series, setSeries] = useState<any>(null);
  const tradeMarkersRef = useRef<any[]>([]);
  // The chart type: what the main series' bars are drawn as (see the setData wrapper)
  const chartTypeState = useChartType();
  const effectiveType: ChartType = DRAWN_TYPES.has(chartTypeState) ? chartTypeState : 'candle';
  const brickType: ChartType | null = BRICK_TYPES.has(effectiveType) ? effectiveType : null;
  const brickTypeRef = useRef<ChartType | null>(brickType);
  brickTypeRef.current = brickType;
  const brickParams = brickType ? (({ method, atrLength, boxSize, percentage, reversal, lines, source, oneStepBack }: any) => ({ method, atrLength, boxSize, percentage, reversal, lines, source, oneStepBack }))(styleOf(chartSettings.get().series, brickType)) : null;
  const effectiveTypeRef = useRef<ChartType>(effectiveType);
  effectiveTypeRef.current = effectiveType;
  const styleRawRef = useRef<any[]>([]);
  const styleStyledRef = useRef<any[]>([]);
  const styleLayerRef = useRef<StyleLayer | null>(null);
  const styleOverlayRef = useRef<{ type: ChartType; kind: string; api: any; baseLine?: any } | null>(null);
  const typeStyleRef = useRef<any>({});
  // the built type and its inputs (the shown bars are rebuilt when they change)
  const brickKeyRef = useRef<string | null>(null);
  const styleOverlaySyncRef = useRef<() => void>(() => {});
  const styleOverlayUpdateRef = useRef<(bar: any) => void>(() => {});
  // Execution marks (the ExecutionMarks primitive) and the fills card of the one clicked
  const execMarksRef = useRef<ExecutionMarks | null>(null);
  const [execCard, setExecCard] = useState<string | null>(null);
  const execCardRef = useRef(execCard);
  execCardRef.current = execCard;
  useEffect(() => { execMarksRef.current?.setActive(execCard); }, [execCard]);
  useEscapeClose(() => setExecCard(null), !!execCard);
  // the card goes when the chart scrolls or zooms under it
  useEffect(() => {
    if (!execCard || !chart) return;
    const close = () => setExecCard(null);
    const ts = chart.timeScale();
    const t = setTimeout(() => ts.subscribeVisibleLogicalRangeChange(close), 0);
    return () => { clearTimeout(t); ts.unsubscribeVisibleLogicalRangeChange(close); };
  }, [execCard, chart]);
  const seriesMarkersRef = useRef<{ series: any; api: any } | null>(null);
  const snapshotHideTradesRef = useRef(false);
  const pineMarkersRef = useRef<any[]>([]);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [isLoading, setIsLoading] = useState(true);
  // a new sketch on the sketch board: its candles reloaded
  const sketchVersion = useSyncExternalStore(subscribeSketch, sketchRev, sketchRev);
  // The data plan's limit: per minute (retried automatically once the minute resets) or per day
  const [apiLimitReached, setApiLimitReachedState] = useState<false | 'minute' | 'day'>(false);
  const limitRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setApiLimitReached = (v: boolean | 'minute' | 'day') => {
    if (!v && limitRetryTimerRef.current) { clearTimeout(limitRetryTimerRef.current); limitRetryTimerRef.current = null; }
    setApiLimitReachedState(v === true ? 'minute' : v);
  };
  // A request hit the limit: show it, and for the per-minute limit run `retry` (the load that
  // failed) just after the minute resets
  const onApiLimit = (err: any, retry?: () => void) => {
    const scope: 'minute' | 'day' = err?.scope === 'day' ? 'day' : 'minute';
    setApiLimitReachedState(scope);
    if (limitRetryTimerRef.current) clearTimeout(limitRetryTimerRef.current);
    limitRetryTimerRef.current = null;
    if (scope === 'minute') {
      const ms = 60000 - (Date.now() % 60000) + 2500;
      limitRetryTimerRef.current = setTimeout(() => { limitRetryTimerRef.current = null; setApiLimitReachedState(false); retry?.(); }, ms);
    }
  };
  useEffect(() => () => { if (limitRetryTimerRef.current) clearTimeout(limitRetryTimerRef.current); }, []);
  const [lastPriceData, setLastPriceData] = useState<{ price: number; prevPrice: number } | null>(null);
  // The bar (and EMA values) under the crosshair, for the legend. Kept in a small store the
  // legend subscribes to, so a crosshair move re-renders the legend only, not the whole chart
  const hoverStore = useState(() => createHoverStore())[0];
  // vertical line state in select mode
  const [vLineX, setVLineX] = useState<number | null>(null);
  const [vLineTime, setVLineTime] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number, y: number, clientX: number, clientY: number, price: number | null, time: number | null, visible: boolean, onCandle?: boolean } | null>(null);
  // The price series selected by clicking a candle (TradingView's dots along it)
  const [seriesSelected, setSeriesSelected] = useState(false);
  const [showSymbolInfo, setShowSymbolInfo] = useState(false);
  const seriesSelectionRef = useRef<SeriesSelection | null>(null);
  useEffect(() => { seriesSelectionRef.current?.setSelected(seriesSelected); }, [seriesSelected]);
  // selecting a drawing, or Esc, clears it
  useEffect(() => { if (selectedShapeId) setSeriesSelected(false); }, [selectedShapeId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSeriesSelected(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // "Lock vertical cursor line by time": the bar time the vertical line stays on
  const [lockedCursorTime, setLockedCursorTime] = useState<number | null>(null);
  const [showTableView, setShowTableView] = useState(false);
  const [psAnchor, setPsAnchor] = useState<{ right: number; top: number } | { left: number; top: number } | null>(null);
  const [showChartSettings, setShowChartSettings] = useState(false);
  const [chartSettingsTab, setChartSettingsTab] = useState<string | undefined>(undefined);
  const crosshairPriceRef = useRef<number | null>(null);
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [showAlertModal, setShowAlertModal] = useState(false);

  useEffect(() => {
    if (triggerSettings && triggerSettings > 0) {
      setChartSettingsTab(undefined);
      setShowChartSettings(true);
    }
  }, [triggerSettings]);

  // ── Timezone selector (bottom-left "UTC" button; also opened from the bottom-bar clock) ──
  const [chartTimezone, setChartTimezone] = useState<string>(() => {
    try {
      const stored = localStorage.getItem('tv:chartTimezone');
      if (stored) return stored;
    } catch { /* ignore */ }
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
  });
  const chartTimezoneRef = useRef(chartTimezone);
  // read-only for components that label times (axis highlights), like window.__chartInterval
  useEffect(() => { (window as any).__chartTimezone = chartTimezone === 'exchange' ? exchangeTimezoneOf(symbol) : chartTimezone; }, [chartTimezone, symbol]);
  useEffect(() => { currentExchangeTz = exchangeTimezoneOf(symbol); }, [symbol]);
  const [showTimezoneMenu, setShowTimezoneMenu] = useState(false);
  useEffect(() => {
    chartTimezoneRef.current = chartTimezone;
    if (chartRef.current) {
      try { chartRef.current.timeScale().applyOptions({ timeVisible: true, secondsVisible: false }); } catch { /* ignore */ }
    }
    try { localStorage.setItem('tv:chartTimezone', chartTimezone); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('tv:timezone-changed', { detail: chartTimezone }));
  }, [chartTimezone]);

  // Lets other components (e.g. the bottom-bar clock) open this same timezone menu
  useEffect(() => {
    const handleOpen = () => setShowTimezoneMenu(true);
    window.addEventListener('tv:open-timezone-menu', handleOpen);
    return () => window.removeEventListener('tv:open-timezone-menu', handleOpen);
  }, []);

  // ── Price scale quick-settings menu (bottom-right gear button) ──────────────
  const [showPriceScaleMenu, setShowPriceScaleMenu] = useState(false);
  const [priceScaleSubmenu, setPriceScaleSubmenu] = useState<'labels' | 'lines' | null>(null);
  const [psAutoScale, setPsAutoScale] = useState(true);
  // Chart settings (the Settings dialog and this menu share them; see lib/chartSettings)
  const cs = chartSettings.useValue();
  // Settings → Canvas → Background image: the canvas turns see-through and its area shows the
  // background colour over the photo instead
  const bgImageData = chartBgImage.useValue().data;
  const bgImageOn = cs.bgImage && !!bgImageData;
  // Settings → Canvas → Site font: every text on the site
  useEffect(() => { applySiteFont(cs.siteFont); }, [cs.siteFont]);
  const canvasBgStyle = useMemo(() => (bgImageOn
    ? canvasBackgroundCss({ data: bgImageData, opacity: cs.bgImageOpacity, fit: cs.bgImageFit, type: cs.backgroundType, top: cs.background, bottom: cs.backgroundType === 'Gradient' ? cs.background2 : cs.background })
    : undefined), [bgImageOn, bgImageData, cs.bgImageOpacity, cs.bgImageFit, cs.backgroundType, cs.background, cs.background2]);
  const symbolInfo = useSymbolInfo(symbol);
  const csRef = useRef(cs);
  csRef.current = cs;
  const psLockRatio = cs.lockPriceToBarRatio;
  const setPsLockRatio = (v: boolean) => chartSettings.set({ lockPriceToBarRatio: v });
  const [psScaleOnly, setPsScaleOnly] = useState(false);
  const [psInvert, setPsInvert] = useState(false);
  const [psMode, setPsMode] = useState<number>(PriceScaleMode.Normal);
  const psScaleLeft = cs.scalesPlacement === 'Stack on the left';
  const setPsScaleLeft = (v: boolean) => chartSettings.set({ scalesPlacement: v ? 'Stack on the left' : 'Auto' });
  const psPlusButton = cs.plusButton;
  const setPsPlusButton = (v: boolean) => chartSettings.set({ plusButton: v });
  const labelSettings = {
    symbolName: cs.symbolName, lastPrice: cs.symbolValue, prevClose: cs.prevCloseValue, prePostMarket: cs.prePostValue,
    highLow: cs.highLowValue, bidAsk: cs.bidAskValue, indicatorName: cs.indicatorsName, indicatorValue: cs.indicatorsValue,
    countdown: cs.countdown, noOverlap: cs.noOverlappingLabels,
  };
  const lineSettings = { priceLine: cs.symbolLine, prevClose: cs.prevCloseLine, prePostMarket: cs.prePostLine, highLow: cs.highLowLine, bidAsk: cs.bidAskLine };
  const LABEL_KEYS: Record<string, keyof ChartSettings> = { symbolName: 'symbolName', lastPrice: 'symbolValue', prevClose: 'prevCloseValue', prePostMarket: 'prePostValue', highLow: 'highLowValue', bidAsk: 'bidAskValue', indicatorName: 'indicatorsName', indicatorValue: 'indicatorsValue', countdown: 'countdown', noOverlap: 'noOverlappingLabels' };
  const LINE_KEYS: Record<string, keyof ChartSettings> = { priceLine: 'symbolLine', prevClose: 'prevCloseLine', prePostMarket: 'prePostLine', highLow: 'highLowLine', bidAsk: 'bidAskLine' };
  const mapSetter = (keys: Record<string, keyof ChartSettings>, cur: Record<string, boolean>) => (v: any) => {
    const next = typeof v === 'function' ? v(cur) : v;
    const patch: any = {};
    Object.keys(keys).forEach(k => { if (k in next) patch[keys[k]] = !!next[k]; });
    chartSettings.set(patch);
  };
  const setLabelSettings = mapSetter(LABEL_KEYS, labelSettings);
  const setLineSettings = mapSetter(LINE_KEYS, lineSettings);
  const prevCloseLineRef = useRef<any>(null);
  const [countdown, setCountdown] = useState<{ text: string; price: string; top: number; width: number; color: string; fontSize: number } | null>(null);
  const countdownRef = useRef(countdown);
  countdownRef.current = countdown;

  // Scales placement / "Move scale to left": the main price scale's side (lib/priceScaleSide)
  const scaleSide = sideOfPlacement(cs.scalesPlacement);
  const [, setScaleLaidOut] = useState(0);
  useEffect(() => {
    if (!chart) return;
    if (applyScaleSide(chart, scaleSide)) notifyPriceScaleChanged();
    // the overlays need the scale's width, known once the chart has laid it out
    const raf = requestAnimationFrame(() => setScaleLaidOut(n => n + 1));
    return () => cancelAnimationFrame(raf);
  }, [chart, scaleSide]);
  // The legend, logo… start after a scale on the left
  const leftScaleW = scaleSide === 'left' ? paneGeometry(chart).scaleW : 0;
  useEffect(() => {
    try { if (chartRef.current) mainPriceScale(chartRef.current).applyOptions({ autoScale: psAutoScale }); } catch { /* ignore */ }
    notifyPriceScaleChanged();
  }, [psAutoScale, chart, scaleSide]);
  useEffect(() => {
    try { if (chartRef.current) mainPriceScale(chartRef.current).applyOptions({ invertScale: psInvert }); } catch { /* ignore */ }
    notifyPriceScaleChanged();
  }, [psInvert, chart, scaleSide]);
  useEffect(() => {
    try { if (chartRef.current) mainPriceScale(chartRef.current).applyOptions({ mode: psMode }); } catch { /* ignore */ }
    notifyPriceScaleChanged();
  }, [psMode, chart, scaleSide]);
  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series) return;
    if (prevCloseLineRef.current) {
      try { series.removePriceLine(prevCloseLineRef.current); } catch { /* ignore */ }
      prevCloseLineRef.current = null;
    }
    if (cs.prevCloseLine || cs.prevCloseValue) {
      const data = fullDataRef.current;
      if (data && data.length > 1) {
        const lastBar = data[data.length - 1];
        const lastDay = new Date(lastBar.time * 1000).toDateString();
        let prevClose: number | null = null;
        for (let i = data.length - 2; i >= 0; i--) {
          if (new Date(data[i].time * 1000).toDateString() !== lastDay) { prevClose = data[i].close; break; }
        }
        if (prevClose !== null) {
          try {
            const st = cs.prevCloseStyle;
            prevCloseLineRef.current = series.createPriceLine({
              price: prevClose, color: st.color, lineWidth: st.width as any, lineStyle: st.style === 'Dotted' ? LineStyle.Dotted : st.style === 'Dashed' ? LineStyle.Dashed : LineStyle.Solid,
              lineVisible: cs.prevCloseLine, axisLabelVisible: cs.prevCloseValue, title: '',
            });
          } catch { /* ignore */ }
        }
      }
    }
  }, [cs.prevCloseLine, cs.prevCloseValue, cs.prevCloseStyle, series, lastPriceData]);

  // "Countdown to bar close": as on TradingView, a line under the last-price label on the
  // price scale, in the label's colour. Recomputed each second and whenever the view moves.
  useEffect(() => {
    if (!labelSettings.countdown || !labelSettings.lastPrice) { if (countdownRef.current) setCountdown(null); return; }
    let frame = 0;
    const update = () => {
      const data = fullDataRef.current;
      const series = candleSeriesRef.current;
      const chart = chartRef.current;
      // (a replay "like the live market" counts down its forming candle on the replay's clock)
      const replayLive = modeRef.current !== 'idle' && (window as any).__replayLive && typeof (window as any).__replayNow === 'number';
      if (!data || data.length === 0 || !series || !chart || (modeRef.current !== 'idle' && !replayLive)) { if (countdownRef.current) setCountdown(null); return; }
      const shown = replayLive ? (series.data() as any[]) : null;
      const last = replayLive ? shown![shown!.length - 1] : data[data.length - 1];
      if (!last) { if (countdownRef.current) setCountdown(null); return; }
      // (the short bar before a 4-hour boundary — 45m's last of each four hours — ends there: lib/barBlocks)
      const barEnd = (isVantageSymbol(symbolRef.current) ? vantageBarEnd(intervalRef.current, last.time, symbolRef.current) : null)
        ?? blockBarEnd(intervalRef.current, last.time) ?? last.time + Math.floor(getIntervalMs(intervalRef.current) / 1000);
      const remain = Math.floor(barEnd - (replayLive ? (window as any).__replayNow : toChartTime(symbolRef.current, Date.now())));
      const y = series.priceToCoordinate(last.close);
      const width = mainPriceScale(chart).width();
      // Nothing to count down once the bar has closed (e.g. the market is shut)
      // (and none while the market is shut: a bar whose end is worked out from the session can still
      // lie ahead — gold's 15m on a Saturday counted down a bar that never forms)
      const shut = !replayLive && isVantageSymbol(symbolRef.current) && !vantageMarketOpen(Date.now(), symbolRef.current);
      if (shut || remain <= 0 || y == null || !width) { if (countdownRef.current) setCountdown(null); return; }
      const d = Math.floor(remain / 86400), h = Math.floor((remain % 86400) / 3600);
      const m = Math.floor((remain % 3600) / 60), sec = remain % 60;
      const pad = (n: number) => String(n).padStart(2, '0');
      const text = d > 0 ? `${d}d ${h}h` : h > 0 ? `${pad(h)}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
      // (solid: a see-through candle colour made the box see-through, the axis showing through it)
      const color = opaqueColor(last.close >= last.open ? candleColorsRef.current.upColor : candleColorsRef.current.downColor);
      let price = '';
      try { price = series.priceFormatter().format(last.close); } catch { price = String(last.close); }
      let fontSize = 12;
      try { fontSize = chart.options().layout.fontSize || 12; } catch { /* chart gone */ }
      // Compared here, not in a setState updater: an updater still makes React render the whole
      // chart before it can tell nothing changed, and this runs on every pan / zoom frame
      const prev = countdownRef.current;
      if (prev && prev.text === text && prev.price === price && prev.top === y && prev.width === width && prev.color === color && prev.fontSize === fontSize) return;
      setCountdown({ text, price, top: y, width, color, fontSize });
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(update); };
    update();
    const id = setInterval(update, 1000);
    const chart = chartRef.current;
    chart?.timeScale().subscribeVisibleLogicalRangeChange(schedule);
    // Each live tick moves the last-price label: the countdown under it moves in the same frame
    window.addEventListener('tv:live-price', schedule);
    // (a live replay's ticks move the price and its clock)
    window.addEventListener('tv:replay-ticks', schedule);
    return () => {
      clearInterval(id);
      window.removeEventListener('tv:live-price', schedule);
      window.removeEventListener('tv:replay-ticks', schedule);
      cancelAnimationFrame(frame);
      try { chart?.timeScale().unsubscribeVisibleLogicalRangeChange(schedule); } catch { /* chart gone */ }
    };
  }, [labelSettings.countdown, labelSettings.lastPrice, chart]);

  // Alt+I / Alt+P / Alt+L price-scale shortcuts (Invert / Percent / Logarithmic)
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const key = e.key.toLowerCase();
      if (key === 'i') { e.preventDefault(); setPsInvert(v => !v); }
      else if (key === 'p') { e.preventDefault(); setPsMode(m => m === PriceScaleMode.Percentage ? PriceScaleMode.Normal : PriceScaleMode.Percentage); }
      else if (key === 'l') { e.preventDefault(); setPsMode(m => m === PriceScaleMode.Logarithmic ? PriceScaleMode.Normal : PriceScaleMode.Logarithmic); }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  // Indicator states
  const [volumeVisible, setVolumeVisible] = useState(true);
  const [mainVisible, setMainVisible] = useState(true);
  const [showVolumeSettings, setShowVolumeSettings] = useState(false);
  const [showEmaSettingsFor, setShowEmaSettingsFor] = useState<string | null>(null);
  
  const candleColors = cs.candle;
  const setCandleColors = (v: any) => chartSettings.set(p => ({ candle: { ...p.candle, ...(typeof v === 'function' ? v(p.candle) : v) } }));
  const candleColorsRef = useRef(candleColors);
  useEffect(() => { candleColorsRef.current = candleColors; }, [candleColors]);

  const canvasColors = useMemo(() => ({ background: cs.background, gridVert: cs.gridVert, gridHorz: cs.gridHorz, crosshair: cs.crosshair.color, text: cs.text, lines: cs.lines }),
    [cs.background, cs.gridVert, cs.gridHorz, cs.crosshair.color, cs.text, cs.lines]);
  const setCanvasColors = (v: any) => chartSettings.set(p => {
    const cur = { background: p.background, gridVert: p.gridVert, gridHorz: p.gridHorz, crosshair: p.crosshair.color, text: p.text, lines: p.lines };
    const n = { ...cur, ...(typeof v === 'function' ? v(cur) : v) };
    return { background: n.background, background2: p.backgroundType === 'Solid' ? n.background : p.background2, gridVert: n.gridVert, gridHorz: n.gridHorz, crosshair: { ...p.crosshair, color: n.crosshair }, text: n.text, lines: n.lines };
  });
  const canvasColorsRef = useRef(canvasColors);
  useEffect(() => { canvasColorsRef.current = canvasColors; }, [canvasColors]);

  // canvasColors is only seeded from the theme at mount, so flipping light/dark
  // afterwards would leave the chart pane on the old background. Re-seed the
  // theme-dependent colors when the theme actually changes (skipping first mount so
  // colors loaded from saved settings aren't overwritten).
  // Switching the theme puts the chart's canvas colours to that theme's (as TradingView does);
  // reloading in the same theme keeps any custom colours
  useEffect(() => {
    const want = theme === "dark" ? "dark" : "light";
    // (read from the store, not csRef: a site theme sets colorsTheme the moment the page's theme
    // changes for it, before this component has re-rendered with it — its colours stay)
    const now = chartSettings.get();
    if (now.colorsTheme === want) return;
    // A site theme's colours are changed only by picking another theme or by the light / dark
    // toggle (which goes back to the classic look first): not by the page's theme settling on
    // load (it starts out light for a moment)
    if (now.siteTheme && now.siteTheme !== 'classic') return;
    const t = themeCanvas(want === "dark");
    chartSettings.set({ colorsTheme: want, background: t.background, background2: t.background2, gridVert: t.gridVert, gridHorz: t.gridHorz, crosshair: { ...csRef.current.crosshair, color: t.crosshair.color }, text: t.text, lines: t.lines, watermarkColor: t.watermarkColor });
  }, [theme]);

  const { user } = useAuth();

  // Saved chart templates — listed under "Chart template" in the right-click menu
  const [savedTemplates, setSavedTemplates] = useState<any[]>([]);
  const fetchSavedTemplates = useCallback(() => {
    if (!user?.uid) return;
    backendFetch(`${BACKEND_URL}/api/users/templates/${user.uid}/?tool_type=chart_settings`)
      .then(res => res.json())
      .then(data => { if (Array.isArray(data)) setSavedTemplates(data); })
      .catch(e => console.error("Failed to load chart templates:", e));
  }, [user?.uid]);
  useEffect(() => { fetchSavedTemplates(); }, [fetchSavedTemplates]);

  // Load user settings from Firestore
  useEffect(() => {
    if (!user?.uid) return;
    const fetchSettings = async () => {
      try {
        const docRef = doc(db, 'userSettings', user.uid);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          const data = docSnap.data().chartSettings;
          if (data?.all) chartSettings.set(data.all);
          else if (data) {
            if (data.candleColors) {
              // The effect below re-applies candleColors to the series whenever they change
              setCandleColors(data.candleColors);
            }
            if (data.canvasColors) {
              setCanvasColors(data.canvasColors);
            }
          }
        }
      } catch (e: any) {
        // Firebase may be offline — this is non-critical, settings will use defaults
        if (e?.code === 'unavailable' || e?.message?.includes('offline')) {
          console.warn("[Settings] Firebase offline, using default settings");
        } else {
          console.error("Failed to load user settings", e);
        }
      }
    };
    fetchSettings();
  }, [user]);

  // Sync loaded settings to chart if chart is already ready (the live series only — state can
  // briefly still hold the previous chart's series while the chart is being rebuilt)
  useEffect(() => {
    if (chartRef.current && series && series === candleSeriesRef.current) {
      series.applyOptions({
        upColor: candleColors.bodyVisible ? candleColors.upColor : 'transparent',
        downColor: candleColors.bodyVisible ? candleColors.downColor : 'transparent',
        borderVisible: candleColors.borderVisible,
        borderUpColor: candleColors.borderVisible ? candleColors.borderUpColor : 'transparent',
        borderDownColor: candleColors.borderVisible ? candleColors.borderDownColor : 'transparent',
        wickVisible: candleColors.wickVisible,
        wickUpColor: candleColors.wickVisible ? candleColors.wickUpColor : 'transparent',
        wickDownColor: candleColors.wickVisible ? candleColors.wickDownColor : 'transparent',
      });
      // the colour-by-previous-close bars carry their own colours: recolour them too
      if (csRef.current.colorBarsOnPrevClose) recolorCandlesRef.current();
    }
  }, [candleColors, series]); // Dependency on series ensures this runs once the series is created

  // ── Settings → Canvas: background (solid / gradient), grid lines, crosshair, the scales'
  // text and lines, price margins, and Scales → No overlapping labels ──
  useEffect(() => {
    const ch = chartRef.current;
    if (!ch || !chart) return;
    const ls = (st: string) => (st === 'Dotted' ? LineStyle.Dotted : st === 'Dashed' ? LineStyle.Dashed : LineStyle.Solid);
    const scale = { borderColor: cs.lines, alignLabels: cs.noOverlappingLabels, scaleMargins: { top: cs.marginTop / 100, bottom: cs.marginBottom / 100 } };
    const hair = { color: cs.crosshair.color, width: cs.crosshair.width as any, style: ls(cs.crosshair.style) };
    ch.applyOptions({
      layout: {
        background: bgImageOn ? { type: ColorType.Solid, color: 'transparent' }
          : cs.backgroundType === 'Gradient' ? { type: ColorType.VerticalGradient, topColor: cs.background, bottomColor: cs.background2 } : { type: ColorType.Solid, color: cs.background },
        textColor: cs.text, fontSize: cs.fontSize,
        // Settings → Canvas → Site font: the scales' labels too (they're drawn, not page text)
        fontFamily: FONTS[cs.siteFont as FontKey]?.css || DEFAULT_FONT_STACK,
      },
      grid: { vertLines: { visible: cs.vertGrid, color: cs.gridVert }, horzLines: { visible: cs.horzGrid, color: cs.gridHorz } },
      crosshair: { vertLine: hair, horzLine: hair },
      timeScale: { borderColor: cs.lines },
      rightPriceScale: scale, leftPriceScale: scale,
    });
    notifyPriceScaleChanged();
  }, [chart, cs.siteFont, bgImageOn, cs.backgroundType, cs.background, cs.background2, cs.text, cs.fontSize, cs.vertGrid, cs.gridVert, cs.horzGrid, cs.gridHorz, cs.crosshair, cs.lines, cs.noOverlappingLabels, cs.marginTop, cs.marginBottom]);
  // Margins → Right: the bars of space after the last one (applied when changed, not on load,
  // so it doesn't scroll a restored view)
  const marginRightSeen = useRef<number | null>(null);
  useEffect(() => {
    if (!chart) return;
    if (marginRightSeen.current !== null && marginRightSeen.current !== cs.marginRight) chart.timeScale().applyOptions({ rightOffset: cs.marginRight });
    marginRightSeen.current = cs.marginRight;
  }, [chart, cs.marginRight]);

  // ── Symbol tab → Precision (the scale, labels and legend; the trading engine keeps the
  // instrument's own tick size) ──
  useEffect(() => { applyDisplayPrecisionRef.current(); }, [cs.precision]);

  // ── Scales → Symbol: name / value labels, the price line (colour, width) and the
  // "Price and percentage value" label ──
  useEffect(() => {
    const sr = candleSeriesRef.current;
    if (!sr || sr !== series) return;
    let title = cs.symbolName ? symbol.replace('/', '') : '';
    if (cs.symbolValue && cs.symbolValueMode === 'Price and percentage value') {
      const bars = fullDataRef.current;
      const last = bars[bars.length - 1];
      const prev = last ? previousDayClose(bars, bars.length - 1, interval) ?? (bars.length > 1 ? bars[bars.length - 2].close : null) : null;
      if (last && prev) { const pct = ((last.close - prev) / prev) * 100; title = `${title ? title + ' ' : ''}${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct).toFixed(2)}%`; }
    }
    sr.applyOptions({ priceLineVisible: cs.symbolLine, lastValueVisible: cs.symbolValue, priceLineColor: cs.symbolLineStyle.color, priceLineWidth: cs.symbolLineStyle.width as any, title });
  }, [series, cs.symbolLine, cs.symbolValue, cs.symbolName, cs.symbolLineStyle, cs.symbolValueMode, symbol, interval, lastPriceData]);

  // ── Scales → Indicators and financials: name / value labels on the scale ──
  useEffect(() => { Object.keys(emasRef.current).forEach(id => applyEmaStylesRef.current(id)); }, [cs.indicatorsName, cs.indicatorsValue]);

  // ── Scales → High and low: the visible range's highest high and lowest low ──
  useEffect(() => {
    const sr = series;
    if (!sr || !chart || sr !== candleSeriesRef.current || (!cs.highLowValue && !cs.highLowLine)) return;
    const lsOf = (st: string) => (st === 'Dotted' ? LineStyle.Dotted : st === 'Dashed' ? LineStyle.Dashed : LineStyle.Solid);
    const mk = (color: string) => sr.createPriceLine({ price: 0, color, lineWidth: cs.highLowStyle.width as any, lineStyle: lsOf(cs.highLowStyle.style), lineVisible: cs.highLowLine, axisLabelVisible: cs.highLowValue, title: '' });
    const hi = mk(cs.highLowStyle.color || candleColors.upColor), lo = mk(cs.highLowStyle.color || candleColors.downColor);
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        try {
          const r = chart.timeScale().getVisibleLogicalRange();
          const d = sr.data() as any[];
          if (!r || !d.length) return;
          let h = -Infinity, l = Infinity;
          for (let i = Math.max(0, Math.floor(r.from)); i <= Math.min(d.length - 1, Math.ceil(r.to)); i++) { if (d[i].high > h) h = d[i].high; if (d[i].low < l) l = d[i].low; }
          if (isFinite(h)) { hi.applyOptions({ price: h }); lo.applyOptions({ price: l }); }
        } catch { /* chart gone */ }
      });
    };
    update();
    chart.timeScale().subscribeVisibleLogicalRangeChange(update);
    sr.subscribeDataChanged(update);
    return () => {
      cancelAnimationFrame(raf);
      try { chart.timeScale().unsubscribeVisibleLogicalRangeChange(update); sr.unsubscribeDataChanged(update); sr.removePriceLine(hi); sr.removePriceLine(lo); } catch { /* chart gone */ }
    };
  }, [chart, series, cs.highLowValue, cs.highLowLine, cs.highLowStyle, candleColors.upColor, candleColors.downColor]);

  // ── Scales → Bid and ask ──
  useEffect(() => {
    const sr = series;
    if (!sr || sr !== candleSeriesRef.current || (!cs.bidAskValue && !cs.bidAskLine)) return;
    const bars = fullDataRef.current;
    const last = bars[bars.length - 1];
    if (!last) return;
    const live = quoteOf(tradingState, symbol);
    const { bid, ask } = live ? { bid: live.bid, ask: live.ask } : simulatedQuote(last.close, pricePrecisionRef.current);
    const mk = (price: number, color: string) => sr.createPriceLine({ price, color, lineWidth: 1, lineStyle: LineStyle.Dotted, lineVisible: cs.bidAskLine, axisLabelVisible: cs.bidAskValue, title: '' });
    const b = mk(bid, cs.bidColor), a = mk(ask, cs.askColor);
    return () => { try { sr.removePriceLine(b); sr.removePriceLine(a); } catch { /* chart gone */ } };
  }, [series, cs.bidAskValue, cs.bidAskLine, cs.bidColor, cs.askColor, tradingState, symbol, lastPriceData]);

  // ── Scales → Time scale: day of week, date format, 12/24 hours ──
  useEffect(() => {
    timeFmt.dayOfWeek = cs.dayOfWeek; timeFmt.dateFormat = cs.dateFormat; timeFmt.hours12 = cs.timeFormat === '12-hours';
    timeFmt.dailyOrMore = /day|week|month/.test(interval);
    const ch = chartRef.current;
    if (!ch || !chart) return;
    const tsOf = (time: any) => (typeof time === 'number' ? time : (time?.timestamp ?? 0));
    ch.applyOptions({
      localization: { timeFormatter: (time: any) => formatCrosshairTime(tsOf(time), chartTimezoneRef.current) },
      timeScale: { tickMarkFormatter: (time: any, type: TickMarkType) => formatTickMark(tsOf(time), type, chartTimezoneRef.current) },
    });
  }, [chart, cs.dayOfWeek, cs.dateFormat, cs.timeFormat, interval]);

  // ── Scales → Lock price to bar ratio: zooming the time axis scales prices with it ──
  const priceToBarRatioNow = () => {
    const ch = chartRef.current, sr = candleSeriesRef.current;
    if (!ch || !sr) return null;
    const r = ch.timeScale().getVisibleLogicalRange();
    const h = ch.panes()[0]?.getHeight?.() ?? 0;
    const top = sr.coordinateToPrice(0), bottom = sr.coordinateToPrice(h);
    if (!r || !h || top === null || bottom === null) return null;
    const barSpacing = ch.timeScale().width() / (r.to - r.from);
    return +((((top as number) - (bottom as number)) / h) * barSpacing).toFixed(7);
  };
  useEffect(() => {
    const ch = chart, sr = series;
    if (!ch || !sr || !cs.lockPriceToBarRatio) return;
    const apply = () => {
      try {
        const r = ch.timeScale().getVisibleLogicalRange();
        const h = ch.panes()[0]?.getHeight?.() ?? 0;
        const vr = mainPriceScale(ch).getVisibleRange();
        if (!r || !h || !vr) return;
        const barSpacing = ch.timeScale().width() / (r.to - r.from);
        const span = (csRef.current.priceToBarRatio * h) / barSpacing;
        const mid = (vr.from + vr.to) / 2;
        if (Math.abs((vr.to - vr.from) - span) < span * 1e-6) return;
        mainPriceScale(ch).setAutoScale(false);
        mainPriceScale(ch).setVisibleRange({ from: mid - span / 2, to: mid + span / 2 });
        notifyPriceScaleChanged();
      } catch { /* chart gone */ }
    };
    apply();
    ch.timeScale().subscribeVisibleLogicalRangeChange(apply);
    return () => { try { ch.timeScale().unsubscribeVisibleLogicalRangeChange(apply); } catch { /* chart gone */ } };
  }, [chart, series, cs.lockPriceToBarRatio, cs.priceToBarRatio]);
  // locking keeps the current ratio
  const lockSeen = useRef(cs.lockPriceToBarRatio);
  useEffect(() => {
    if (cs.lockPriceToBarRatio && !lockSeen.current) { const r = priceToBarRatioNow(); if (r) chartSettings.set({ priceToBarRatio: r }); setPsAutoScale(false); }
    lockSeen.current = cs.lockPriceToBarRatio;
  }, [cs.lockPriceToBarRatio]); // eslint-disable-line react-hooks/exhaustive-deps
  (globalThis as any).__priceToBarRatioNow = priceToBarRatioNow;

  // ── Canvas → Watermark: ticker, interval, description (and the replay watermark) ──
  const watermarkRef = useRef<any>(null);
  useEffect(() => {
    const ch = chart;
    if (!ch) return;
    let wm = watermarkRef.current;
    if (!wm || wm.__chart !== ch) {
      try { wm = createTextWatermark(ch.panes()[0], { horzAlign: 'center', vertAlign: 'center', lines: [] }); wm.__chart = ch; watermarkRef.current = wm; } catch { return; }
    }
    const w = cs.watermark;
    const first = [w.ticker ? symbol.replace('/', '') : '', w.interval ? legendIntervalLabel(interval) : ''].filter(Boolean).join(', ');
    const lines: any[] = [];
    if (first) lines.push({ text: first, color: cs.watermarkColor, fontSize: 96, fontStyle: 'bold' });
    if (w.description && symbolInfo.description) lines.push({ text: symbolInfo.description, color: cs.watermarkColor, fontSize: 32 });
    try { wm.applyOptions({ visible: lines.length > 0, lines }); } catch { /* chart gone */ }
    replayWatermarkRef.current?.update();
  }, [chart, cs.watermark, cs.watermarkColor, symbol, interval, symbolInfo.description]);

  // ── Events → Session breaks ──
  const sessionBreaksRef = useRef<SessionBreaks | null>(null);
  useEffect(() => {
    if (!series || series !== candleSeriesRef.current) return;
    const sb = new SessionBreaks(
      () => ({ visible: csRef.current.sessionBreaks, ...csRef.current.sessionBreaksStyle }),
      (t) => { const p = getZonedDateParts(t, chartTimezoneRef.current); return `${p.year}-${p.month}-${p.day}`; },
      () => !/day|week|month/.test(intervalRef.current),
    );
    series.attachPrimitive(sb as any);
    sessionBreaksRef.current = sb;
    return () => { try { series.detachPrimitive(sb as any); } catch { /* chart gone */ } sessionBreaksRef.current = null; };
  }, [series]);
  useEffect(() => { sessionBreaksRef.current?.update(); }, [cs.sessionBreaks, cs.sessionBreaksStyle, chartTimezone]);

  // ── Events → Economic events: the calendar's high and medium importance events for the symbol's
  // currencies, as flags along the bottom (chartPrimitives/EconomicEvents); hovering one lists them
  const econEventsRef = useRef<EconomicEvents | null>(null);
  const [econHover, setEconHover] = useState<{ mark: EventMark; left: number; top: number } | null>(null);
  useEffect(() => {
    if (!series || series !== candleSeriesRef.current || !chart) return;
    const ee = new EconomicEvents(() => ({ visible: csRef.current.economicEvents && typeof (window as any).__gameHideDates !== 'number', countdown: csRef.current.newsCountdown !== false, onlyFuture: csRef.current.onlyFutureEvents, breaks: csRef.current.eventsBreaks, breaksStyle: csRef.current.eventsBreaksStyle }));
    series.attachPrimitive(ee as any);
    econEventsRef.current = ee;
    const onMove = (param: any) => {
      const pt = param?.point;
      const m = pt && csRef.current.economicEvents ? ee.hit(pt.x, pt.y) : null;
      if (!m) { setEconHover(h => (h ? null : h)); return; }
      const box = chartContainerRef.current?.getBoundingClientRect();
      let leftW = 0; try { leftW = chart.priceScale("left").width(); } catch { /* no left scale */ }
      if (box) setEconHover(h => (h?.mark.x === m.x && h.mark.events.length === m.events.length ? h : { mark: m, left: box.left + leftW + m.x, top: box.top + m.y }));
    };
    chart.subscribeCrosshairMove(onMove);
    return () => {
      try { chart.unsubscribeCrosshairMove(onMove); } catch { /* chart gone */ }
      try { series.detachPrimitive(ee as any); } catch { /* chart gone */ }
      econEventsRef.current = null;
      setEconHover(null);
    };
  }, [series, chart]);
  useEffect(() => {
    if (!cs.economicEvents) { econEventsRef.current?.setEvents([]); return; }
    const currencies = symbolCurrencies(symbol);
    let alive = true;
    const load = () => {
      const now = Math.floor(Date.now() / 1000);
      fetchEconomicEvents(now - 110 * 86400, now + 10 * 86400)
        .then(r => { if (alive) econEventsRef.current?.setEvents(r.events.filter(e => currencies.includes(e.currency) && (e.impact === "high" || e.impact === "medium"))); })
        .catch(() => { /* the marks just aren't shown */ });
    };
    load();
    const id = window.setInterval(load, 15 * 60_000);
    return () => { alive = false; window.clearInterval(id); };
  }, [symbol, series, cs.economicEvents]);
  useEffect(() => { econEventsRef.current?.update(); }, [cs.economicEvents, cs.newsCountdown, cs.onlyFutureEvents, cs.eventsBreaks, cs.eventsBreaksStyle]);
  // The next news' countdown on the time scale: redrawn every second while it's less than a day
  // away, every half minute before that (it shows days, hours and minutes then)
  useEffect(() => {
    if (!cs.economicEvents) return;
    let tick = 0;
    const id = window.setInterval(() => {
      const ee = econEventsRef.current;
      const left = ee?.secondsToNext();
      if (left == null) return;
      if (left < 86400 || ++tick % 30 === 0) ee!.update();
    }, 1000);
    return () => window.clearInterval(id);
  }, [cs.economicEvents]);

  // ── Alerts → Alert lines (only active ones) ──
  useEffect(() => {
    const sr = series;
    if (!sr || sr !== candleSeriesRef.current || !cs.alertLines) return;
    const norm = (x: string) => x.replace('/', '').toUpperCase();
    const mine = alerts.filter(a => norm(a.symbol) === norm(symbol) && (!cs.onlyActiveAlerts || a.status === 'active'));
    const lines = mine.map(a => sr.createPriceLine({ price: a.value, color: cs.alertLineColor, lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: '' }));
    const shared = sharedAlerts.filter(a => norm(a.symbol) === norm(symbol) && (!cs.onlyActiveAlerts || a.status === 'active'));
    shared.forEach(a => lines.push(sr.createPriceLine({ price: a.value, color: a.color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: `🔔 ${a.created_by_name}` })));
    // Your alert lines can be dragged to a new level (as on TradingView): over one the pointer turns to ↕,
    // a press there moves it, the release saves the alert at the new price (its message too, when it's
    // the automatic "SYMBOL Crossing 123" one). Collab alerts' lines stay where they are.
    const host = chartContainerRef.current;
    const step = Math.pow(10, -(pricePrecisionRef.current ?? 2));
    const near = (y: number) => {
      for (let i = 0; i < mine.length; i++) {
        const ly = sr.priceToCoordinate(mine[i].value);
        if (ly != null && Math.abs(ly - y) <= 5) return i;
      }
      return -1;
    };
    const rel = (e: MouseEvent) => { const r = host!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width }; };
    let drag: { i: number; price: number } | null = null;
    const onHover = (e: MouseEvent) => {
      if (drag || e.buttons) return;
      const { x, y, w } = rel(e);
      const hit = x < w - 60 ? near(y) : -1;
      const t = e.target as HTMLElement;
      if (hit >= 0) { t.dataset.alertCursor = t.style.cursor || ' '; t.style.cursor = 'ns-resize'; }
      else if (t.dataset.alertCursor) { t.style.cursor = t.dataset.alertCursor.trim(); delete t.dataset.alertCursor; }
    };
    const onMove = (e: MouseEvent) => {
      if (!drag) return;
      const p = sr.coordinateToPrice(rel(e).y);
      if (p == null) return;
      drag.price = Math.round(p / step) * step;
      try { lines[drag.i].applyOptions({ price: drag.price }); } catch { /* gone */ }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('mouseup', onUp, true);
      const d = drag; drag = null;
      if (!d) return;
      const a = mine[d.i];
      if (Math.abs(d.price - a.value) < step / 2) return;
      const auto = !a.message || a.message === `${a.symbol} ${a.condition} ${a.value}`;
      updateAlert(a.id, { value: d.price, ...(auto ? { message: `${a.symbol} ${a.condition} ${d.price}` } : {}) } as any);
    };
    const onDown = (e: MouseEvent) => {
      if (e.button !== 0 || !host) return;
      const { x, y, w } = rel(e);
      const i = x < w - 60 ? near(y) : -1;
      if (i < 0) return;
      e.preventDefault(); e.stopPropagation();
      drag = { i, price: mine[i].value };
      window.addEventListener('mousemove', onMove, true);
      window.addEventListener('mouseup', onUp, true);
    };
    host?.addEventListener('mousemove', onHover);
    host?.addEventListener('mousedown', onDown, true);
    return () => {
      host?.removeEventListener('mousemove', onHover);
      host?.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('mouseup', onUp, true);
      lines.forEach(l => { try { sr.removePriceLine(l); } catch { /* chart gone */ } });
    };
  }, [series, alerts, sharedAlerts, symbol, cs.alertLines, cs.alertLineColor, cs.onlyActiveAlerts, updateAlert]);

  // ── Symbol → Color bars based on previous close: each bar coloured by its close against
  // the previous bar's close, not its own open ──
  const recolorCandlesRef = useRef<() => void>(() => {});
  recolorCandlesRef.current = () => {
    const sr = candleSeriesRef.current as any;
    if (!sr) return;
    sr.setData(styleRawRef.current);
  };
  const prevCloseColorSeen = useRef(cs.colorBarsOnPrevClose);
  useEffect(() => {
    if (prevCloseColorSeen.current === cs.colorBarsOnPrevClose) return;
    prevCloseColorSeen.current = cs.colorBarsOnPrevClose;
    recolorCandlesRef.current();
  }, [cs.colorBarsOnPrevClose]);
  const weekendKey = JSON.stringify(cs.weekendCandles ?? null);
  const weekendSeen = useRef(weekendKey);
  useEffect(() => {
    if (weekendSeen.current === weekendKey) return;
    weekendSeen.current = weekendKey;
    recolorCandlesRef.current();
  }, [weekendKey]);

  // (the pointer tools' styles: Tool settings → Cursors)
  const pointerLook = pointerStyle.useValue();
  // Sync Price Lines for Positions and Orders
  useEffect(() => {
    if (!chart || !chartContainerRef.current) return;

    const { cursor: cursorStyle, crosshairMode } = chartModeCursor(activeTool, theme);

    try {
      chart.applyOptions({ crosshair: { mode: crosshairMode } });
    } catch(e) {}
    // Demonstration: holding Alt shows the crosshair lines through the spot, as on TradingView
    let altOn = false;
    const onAlt = (e: KeyboardEvent) => {
      if (activeTool !== 'demonstration' || e.altKey === altOn) return;
      altOn = e.altKey;
      try { chart.applyOptions({ crosshair: { mode: altOn ? 0 : crosshairMode } }); } catch { /* chart gone */ }
    };
    window.addEventListener('keydown', onAlt);
    window.addEventListener('keyup', onAlt);
    // …and Alt + click darkens its spot (as TradingView's), until the mouse moves on
    let demoPressAt: { x: number; y: number } | null = null;
    const demoPressed = demoCursorNow(true);
    const ps = pointerStyle.get();
    const setPaneCursor = (c: string) => chartContainerRef.current?.querySelectorAll('.tv-lightweight-charts table tr td').forEach(p => { (p as HTMLElement).style.cursor = c; });
    const onDemoDown = (e: MouseEvent) => {
      if (activeTool !== 'demonstration' || !e.altKey || e.button !== 0) return;
      demoPressAt = { x: e.clientX, y: e.clientY };
      setPaneCursor(demoPressed); spotPaint();
    };
    const onDemoMove = (e: MouseEvent) => {
      if (!demoPressAt || e.buttons) return;
      if (Math.abs(e.clientX - demoPressAt.x) + Math.abs(e.clientY - demoPressAt.y) < 3) return;
      demoPressAt = null;
      setPaneCursor(cursorStyle); spotPaint();
    };
    const demoBox = chartContainerRef.current;
    // The spot is an element on the page (not part of the cursor), so screenshots show it, as TradingView's
    let spot: HTMLDivElement | null = null;
    const spotSize = Math.max(16, Math.min(80, Math.round(ps.demoSize + 4))) - 4;
    const spotPaint = () => { if (spot) spot.style.opacity = String(Math.min(1, demoPressAt ? ps.demoOpacity + 0.17 : ps.demoOpacity)); };
    const onSpotMove = (e: PointerEvent) => {
      const r = demoBox.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      const overPane = !!(e.target as HTMLElement).closest?.('.tv-lightweight-charts table tr td') || !!live || (e.buttons !== 0 && spot?.style.display === 'block');
      if (!overPane || x < 0 || y < 0 || x > r.width || y > r.height) { if (spot) spot.style.display = 'none'; return; }
      if (!spot) {
        spot = document.createElement('div');
        spot.setAttribute('data-name', 'demonstration-spot');
        Object.assign(spot.style, { position: 'absolute', left: '0', top: '0', width: spotSize + 'px', height: spotSize + 'px', borderRadius: '50%', background: ps.demoColor || '#F23645', pointerEvents: 'none', zIndex: '49' });
        demoBox.appendChild(spot);
      }
      spot.style.display = 'block';
      spot.style.transform = `translate(${x - spotSize / 2}px, ${y - spotSize / 2}px)`;
      spotPaint();
    };
    const onSpotLeave = () => { if (spot) spot.style.display = 'none'; };
    if (activeTool === 'demonstration') {
      window.addEventListener('pointermove', onSpotMove, true);
      demoBox.addEventListener('mouseleave', onSpotLeave);
    }
    demoBox.addEventListener('mousedown', onDemoDown, true);
    demoBox.addEventListener('mousemove', onDemoMove, true);
    // …and Alt + drag draws TradingView's "temporary drawing": a translucent red highlighter stroke
    // that fades away after it's drawn. The chart doesn't pan meanwhile (the press goes no further).
    // (an overlay canvas, drawn only while a stroke is on screen: no work otherwise)
    // (as TradingView's: about the spot's width, a fifth opaque, gone 4 s after the release)
    // (Tool settings → Cursors → Demonstration can change all of it: lib/pointerStyle)
    // (it fades gradually over the whole time, from the release)
    const HOLD_MS = 0, FADE_MS = Math.max(200, ps.inkSeconds * 1000), WIDTH = spotSize;   // the spot's diameter
    type Stroke = { pts: { x: number; y: number }[]; done: number | null };
    let strokes: Stroke[] = [];
    let live: Stroke | null = null;
    let ink: HTMLCanvasElement | null = null;
    let frame = 0;
    const paint = () => {
      frame = 0;
      if (!ink) return;
      const dpr = window.devicePixelRatio || 1;
      const w = demoBox.clientWidth, h = demoBox.clientHeight;
      if (ink.width !== Math.round(w * dpr) || ink.height !== Math.round(h * dpr)) { ink.width = Math.round(w * dpr); ink.height = Math.round(h * dpr); }
      const g = ink.getContext('2d')!;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const now = performance.now();
      strokes = strokes.filter(st => st.done === null || now - st.done < HOLD_MS + FADE_MS);
      for (const st of strokes) {
        const age = st.done === null ? 0 : now - st.done;
        const fade = age <= HOLD_MS ? 1 : 1 - (age - HOLD_MS) / FADE_MS;
        g.globalAlpha = ps.inkOpacity * Math.max(0, fade);
        g.strokeStyle = ps.inkColor || '#F23645'; g.lineWidth = WIDTH; g.lineCap = 'round'; g.lineJoin = 'round';
        g.beginPath();
        st.pts.forEach((pt, i) => (i ? g.lineTo(pt.x, pt.y) : g.moveTo(pt.x, pt.y)));
        if (st.pts.length === 1) g.lineTo(st.pts[0].x + 0.01, st.pts[0].y);
        g.stroke();
      }
      g.globalAlpha = 1;
      if (strokes.length) frame = requestAnimationFrame(paint);
      else { ink.remove(); ink = null; }
    };
    const kick = () => { if (!frame) frame = requestAnimationFrame(paint); };
    const at = (e: PointerEvent | MouseEvent) => { const r = demoBox.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const onInkDown = (e: PointerEvent | MouseEvent) => {
      if (activeTool !== 'demonstration' || !e.altKey || e.button !== 0) return;
      e.stopPropagation(); e.preventDefault();
      if (e.type !== 'pointerdown' && live) return;   // (the mousedown after its pointerdown)
      if (!ink) {
        ink = document.createElement('canvas');
        ink.setAttribute('data-name', 'demonstration-ink');
        Object.assign(ink.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '50' });
        demoBox.appendChild(ink);
      }
      live = { pts: [at(e)], done: null };
      strokes.push(live);
      kick();
    };
    const onInkMove = (e: PointerEvent) => {
      if (!live) return;
      e.stopPropagation();
      live.pts.push(at(e));
      kick();
    };
    const onInkUp = (e: PointerEvent) => {
      if (!live) return;
      e.stopPropagation();
      live.done = performance.now();
      live = null;
      kick();
    };
    demoBox.addEventListener('pointerdown', onInkDown, true);
    demoBox.addEventListener('mousedown', onInkDown, true);
    window.addEventListener('pointermove', onInkMove, true);
    window.addEventListener('pointerup', onInkUp, true);

    const panes = chartContainerRef.current.querySelectorAll('.tv-lightweight-charts table tr td');
    panes.forEach(pane => {
      (pane as HTMLElement).style.cursor = cursorStyle;
    });

    // Panning the chart shows TradingView's closed hand: not on the press itself, only once
    // the mouse moves with the button held; the mode's cursor comes back on release
    const container = chartContainerRef.current;
    let grabbed: HTMLElement | null = null;
    let startX = 0, startY = 0;
    const onDown = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const cell = (e.target as HTMLElement).closest?.('.tv-lightweight-charts table tr td') as HTMLElement | null;
      // the pane cells only: the axes keep their resize cursors while they're dragged
      if (!cell || getComputedStyle(e.target as HTMLElement).cursor.includes('resize')) return;
      grabbed = cell; startX = e.clientX; startY = e.clientY;
    };
    // The pane keeps the mode's cursor (the cross) everywhere, over candles and a trade's
    // execution arrow too (still clickable: its fills card)
    let hoverCell: HTMLElement | null = null;
    const onHover = (e: MouseEvent) => {
      if (grabbed || e.buttons) return;
      const target = e.target as HTMLElement;
      const cell = target.closest?.('.tv-lightweight-charts table tr td') as HTMLElement | null;
      if (hoverCell && hoverCell !== cell) { hoverCell.style.cursor = cursorStyle; hoverCell = null; }
      if (!cell || getComputedStyle(target).cursor.includes('resize')) { execMarksRef.current?.setHover(null); return; }
      const r = container.getBoundingClientRect();
      const px = e.clientX - r.left - paneGeometry(chartRef.current).paneLeft, py = e.clientY - r.top;
      const mark = execMarksRef.current?.hitTest(px, py) ?? null;
      execMarksRef.current?.setHover(mark);
      const over = !!mark;
      cell.style.cursor = demoPressAt ? demoPressed : cursorStyle;
      hoverCell = over ? cell : null;
    };
    const onMove = (e: MouseEvent) => {
      onHover(e);
      if (!grabbed || !(e.buttons & 1)) return;
      if (Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) < 3) return;
      grabbed.style.cursor = 'grabbing';
    };
    const onUp = () => { if (grabbed) grabbed.style.cursor = demoPressAt ? demoPressed : cursorStyle; grabbed = null; };
    // Clicking an execution arrow opens its fills card; clicking anywhere else closes it
    const onClick = (e: MouseEvent) => {
      if (Math.abs(e.clientX - startX) + Math.abs(e.clientY - startY) > 3) return;   // a drag
      const r = container.getBoundingClientRect();
      const mark = execMarksRef.current?.hitTest(e.clientX - r.left - paneGeometry(chartRef.current).paneLeft, e.clientY - r.top) ?? null;
      setExecCard(mark);
    };
    container.addEventListener('click', onClick);
    container.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      container.removeEventListener('mousedown', onDown);
      container.removeEventListener('click', onClick);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('keydown', onAlt);
      window.removeEventListener('keyup', onAlt);
      demoBox.removeEventListener('mousedown', onDemoDown, true);
      demoBox.removeEventListener('mousemove', onDemoMove, true);
      demoBox.removeEventListener('pointerdown', onInkDown, true);
      demoBox.removeEventListener('mousedown', onInkDown, true);
      window.removeEventListener('pointermove', onInkMove, true);
      window.removeEventListener('pointerup', onInkUp, true);
      cancelAnimationFrame(frame); ink?.remove();
      window.removeEventListener('pointermove', onSpotMove, true);
      demoBox.removeEventListener('mouseleave', onSpotLeave);
      spot?.remove();
    };
  }, [activeTool, chart, theme, pointerLook]);

  // Sync Price Lines for Positions and Orders
  // Execution marks: an arrow on the bar each paper-trading fill happened in (blue up below
  // the bar for buys, red down above it for sells), per Settings → Trading → Execution marks
  const executions = activeBook(tradingState).executions;
  useEffect(() => {
    if (!series) return;
    const bars = fullDataRef.current;
    // one arrow per bar and side, carrying that bar's fills (drawn by the ExecutionMarks primitive)
    const byKey = new Map<string, ExecMark>();
    let fills = 0;
    // none while a replay bar is being picked (the scissors cursor): those would be the real
    // account's fills, piled on the latest candle
    if (tradingSettings.executionMarks && tradingState.connected && bars.length && mode !== 'selecting') {
      const firstTime = bars[0].time as number;
      for (const ex of executions) {
        if (ex.symbol !== symbol) continue;
        const t = toChartTime(symbol, ex.time);
        if (t < firstTime) continue;
        let lo = 0, hi = bars.length - 1;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if ((bars[mid].time as number) <= t) lo = mid; else hi = mid - 1; }
        const time = bars[lo].time as number;
        const key = `${time}:${ex.side}`;
        let m = byKey.get(key);
        if (!m) byKey.set(key, m = { key, time, side: ex.side as 'buy' | 'sell', fills: [] });
        m.fills.push({ qty: ex.qty, price: ex.price, time: ex.time });
        fills++;
      }
    }
    const marks = Array.from(byKey.values());
    if (tradingSettings.executionLabels) for (const m of marks) m.label = `${m.side === 'buy' ? 'Buy' : 'Sell'} ${formatQty(m.fills.reduce((a, f) => a + f.qty, 0))}`;
    execMarksRef.current?.setMarks(marks);
    if (execCardRef.current && !byKey.has(execCardRef.current)) setExecCard(null);
    tradeMarkersRef.current = [];
    (window as any).__tradeMarkerCount = fills;   // read-only, for checks
    applyAllMarkers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, symbol, executions, tradingSettings.executionMarks, tradingSettings.executionLabels, tradingState.connected, lastPriceData, interval, mode]);

  // Chart snapshots (Settings → Trading → "Orders, executions, and positions in chart
  // snapshots"): lets the snapshot hide execution marks, or draw the position/order lines,
  // which are HTML on top of the chart rather than part of its canvas
  useEffect(() => {
    if (!series) return;
    (window as any).__tradingSnapshot = {
      setMarksHidden: (hidden: boolean) => { snapshotHideTradesRef.current = hidden; applyAllMarkers(); execMarksRef.current?.setHover(null); execMarksRef.current?.setMarks(execMarksRef.current ? (execMarksRef.current as any)._marks : []); },
      lines: () => {
        const st = engine.getState();
        if (!st.connected) return [];
        const sym = symbolRef.current;
        const book = activeBook(st);
        const out: { y: number; color: string; dashed: boolean; text: string }[] = [];
        const add = (price: number | undefined, color: string, dashed: boolean, text: string) => {
          if (price === undefined) return;
          const y = series.priceToCoordinate(price);
          if (y !== null && y !== undefined && isFinite(y)) out.push({ y, color, dashed, text });
        };
        const pos = book.positions.find(p => p.symbol === sym);
        if (pos) add(pos.avgPrice, pos.side === 'buy' ? '#2962ff' : '#f23645', false, `${pos.side === 'sell' ? '−' : ''}${formatQty(pos.qty)}`);
        for (const o of book.orders) {
          if (o.symbol !== sym || (o.status !== 'working' && o.status !== 'inactive')) continue;
          const price = o.type === 'limit' ? o.limitPrice : o.stopPrice;
          if (o.role === 'tp') add(price, '#089981', o.status === 'inactive', `TP ${formatQty(o.qty)}`);
          else if (o.role === 'sl') add(price, '#ff9800', o.status === 'inactive', `SL ${formatQty(o.qty)}`);
          else add(price, o.side === 'buy' ? '#2962ff' : '#f23645', true, `${formatQty(o.qty)} ${o.type === 'limit' ? 'Limit' : 'Stop'}`);
        }
        return out;
      },
    };
    return () => { delete (window as any).__tradingSnapshot; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series]);

  const [pineVisible, setPineVisible] = useState(true);
  // Collapses the buy/sell price boxes + indicator/strategy legend rows,
  // leaving just the symbol/OHLC line — on by default, matching TradingView.
  const [legendExpanded, setLegendExpanded] = useState(true);
  const statusLineSettings = statusLine.useValue();

  // Merges trade-execution markers with any markers produced by a running Pine
  // script, since both share the single candle series' marker list.
  function applyAllMarkers() {
    if (!series) return;
    const trades = snapshotHideTradesRef.current ? [] : tradeMarkersRef.current;
    const evs = eventsRef.current && eventsRef.current.symbol === symbolRef.current ? eventMarkers(eventsRef.current.ev, fullDataRef.current || []) : [];
    const merged = [...trades, ...evs, ...(pineVisibleRef.current ? pineMarkersRef.current : []), ...pineIndMarkersRef.current()].sort((a, b) => a.time - b.time);
    try {
      if (!seriesMarkersRef.current || seriesMarkersRef.current.series !== series) {
        seriesMarkersRef.current = { series, api: createSeriesMarkers(series, []) };
      }
      seriesMarkersRef.current.api.setMarkers(merged);
    } catch (e) {
      // a marker time that isn't one of the series' bars is rejected; skip this round
    }
  }

  const applyAllMarkersRef = useRef(applyAllMarkers);
  // Earnings / dividends under a stock's bars (lib/corporateEvents; premium with live replay)
  const eventsRef = useRef<{ symbol: string; ev: CorporateEvents } | null>(null);
  const extrasOn = usePremiumExtras();
  useEffect(() => {
    eventsRef.current = null;
    if (!extrasOn || cs.eventMarks === false || !hasCorporateEvents(symbol)) { applyAllMarkersRef.current(); return; }
    let gone = false;
    void corporateEvents(symbol).then(ev => { if (gone || !ev) return; eventsRef.current = { symbol, ev }; applyAllMarkersRef.current(); });
    return () => { gone = true; };
  }, [symbol, series, cs.eventMarks, extrasOn]);
  applyAllMarkersRef.current = applyAllMarkers;

  // Pine-based built-in indicators (VWAP, Ichimoku, Pivot Points, RSI…) and the visible-range
  // volume profile: one instance per indicator entry, on the bars the chart shows (replay-clipped)
  // The bars for code outside the chart (lib/chartBars: the voice assistant's analysis)
  useEffect(() => {
    registerChartBars(() => {
      const d = fullDataRef.current || [];
      return modeRef.current !== 'idle' && replayIndexRef.current >= 0 && replayIndexRef.current < d.length ? d.slice(0, replayIndexRef.current + 1) : d;
    });
    registerChartInfo(() => ({ symbol: symbolRef.current, interval: intervalRef.current }));
    return () => { registerChartBars(null); registerChartInfo(null); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pineIndicators = usePineIndicators({
    chart,
    mainSeries: () => candleSeriesRef.current as any,
    getBars: () => {
      const d = fullDataRef.current || [];
      return modeRef.current !== 'idle' && replayIndexRef.current >= 0 && replayIndexRef.current < d.length ? d.slice(0, replayIndexRef.current + 1) : d;
    },
    symbol,
    pineTf: appIntervalToPineTf(interval),
    indicators: (activeIndicators || []) as any,
    onChangeInputs: (id, inputs) => onUpdateIndicator?.(id, { inputs }),
    onMarkersChanged: () => applyAllMarkersRef.current(),
    // (called later, so the picker declared below is there by then)
    pickPoints: (metas) => pickPoints(metas),
    onRemove: (id) => onRemoveIndicator?.(id),
  });
  const pineIndRerunRef = useRef(pineIndicators.rerunAll);
  pineIndRerunRef.current = pineIndicators.rerunAll;
  const pineIndMarkersRef = useRef(pineIndicators.overlayMarkers);
  pineIndMarkersRef.current = pineIndicators.overlayMarkers;

  // An EMA's settings applied: drawn at once on the chart (just this EMA), the rest of the page's
  // state follows in the background so typing a length never waits on a full re-render
  const applyEmaConfig = (id: string, newConfig: any) => {
    emaConfigsRef.current = { ...emaConfigsRef.current, [id]: newConfig };
    if (emasRef.current[id]) {
      applyEmaStyles(id);
      refreshEma(id, emaBars(fullDataRef.current));
      emaAppliedRef.current.cfgs[id] = JSON.stringify(emaCfg(id));
    }
    // (kept on the indicator's entry too: it's saved with the chart, so a reload keeps it)
    startTransition(() => { setEmaConfigs(prev => ({ ...prev, [id]: newConfig })); onUpdateIndicator?.(id, { config: newConfig }); });
  };

  // The voice assistant changes an indicator's settings ("make the EMA 15", "RSI length 21", "EMA
  // colour red"): the EMA's own settings, or any input a Pine indicator has (by its title)
  const voiceIndicatorRef = useRef<(a: VoiceArgs) => string>(() => "");
  voiceIndicatorRef.current = (a: VoiceArgs) => {
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : typeof v === "boolean" ? String(v) : "");
    const low = (v: unknown) => str(v).toLowerCase();
    const num = (v: unknown) => { const n = typeof v === "number" ? v : parseFloat(str(v).replace(/,/g, "")); return isFinite(n) ? n : undefined; };
    const EMA = "Moving Average Exponential";
    const ALIASES: Record<string, string> = {
      ema: EMA, "exponential moving average": EMA, "moving average exponential": EMA, sma: "Moving Average Simple", "simple moving average": "Moving Average Simple",
      rsi: "Relative Strength Index", "relative strength index": "Relative Strength Index", macd: "MACD", atr: "Average True Range", "average true range": "Average True Range",
      vwap: "Volume Weighted Average Price", ichimoku: "Ichimoku Cloud", pivots: "Pivot Points Standard", "pivot points": "Pivot Points Standard",
      donchian: "Donchian Channels", momentum: "Momentum", "williams r": "Williams %R", "williams %r": "Williams %R", "awesome oscillator": "Awesome Oscillator",
      "bull bear power": "Bull Bear Power", roc: "Rate Of Change", "rate of change": "Rate Of Change", "price channel": "Price Channel", "volume profile": "Volume Profile Visible Range",
    };
    const list = (activeIndicatorsRef.current || []) as { id: string; name: string; config?: any; inputs?: Record<string, any> }[];
    if (!list.length) throw new VoiceQuestion("There are no indicators on the chart. Shall I add an EMA?");
    const said = low(a.indicator);
    const wanted = said ? ALIASES[said] ?? said : "";
    let cands = wanted ? list.filter(i => i.name.toLowerCase() === wanted.toLowerCase() || i.name.toLowerCase().includes(wanted.toLowerCase())) : list;
    if (!wanted && cands.length > 1 && cands.some(i => i.name === EMA)) cands = cands.filter(i => i.name === EMA);
    if (!cands.length) throw new VoiceQuestion(`There's no ${str(a.indicator)} on the chart. It has: ${Array.from(new Set(list.map(i => i.name))).join(", ")}.`);
    const lengthOf = (i: { id: string; name: string; inputs?: Record<string, any> }) => (i.name === EMA ? emaCfg(i.id).length : num(Object.entries(i.inputs || {}).find(([k]) => /len|period/i.test(k))?.[1]));
    const labelOf = (i: { id: string; name: string; inputs?: Record<string, any> }) => (i.name === EMA ? `${emaCfg(i.id).length} EMA` : i.name);
    let ind = cands[0];
    if (cands.length > 1) {
      const w = num(a.which);
      const byLength = w !== undefined ? cands.filter(i => lengthOf(i) === w) : [];
      if (byLength.length === 1) ind = byLength[0];
      else if (w !== undefined && Number.isInteger(w) && w >= 1 && w <= cands.length) ind = cands[w - 1];
      else throw new VoiceQuestion(`Which one: ${cands.map(labelOf).join(", or the ")}?`);
    }
    const setting = low(a.setting) || "length";
    const value = a.value;
    if (value === undefined || str(value) === "") throw new VoiceQuestion(`What should the ${setting} be?`);
    const COLORS: Record<string, string> = {
      red: "#f23645", green: "#089981", blue: "#2962ff", white: "#ffffff", black: "#000000", yellow: "#ffeb3b", orange: "#ff9800",
      purple: "#9c27b0", gray: "#787b86", grey: "#787b86", teal: "#00bcd4", pink: "#e91e63", brown: "#795548", aqua: "#00bcd4", violet: "#7e57c2",
    };
    const colorOf = (v: unknown) => COLORS[low(v)] ?? (/^#[0-9a-f]{6}$/i.test(str(v)) ? str(v) : null);
    const label = labelOf(ind);

    if (ind.name === EMA) {
      const cfg = emaCfg(ind.id);
      let patch: Record<string, any> | null = null, said2 = "";
      if (/len|period|^\d|value|number|days|bars/.test(setting)) {
        const n = num(value);
        if (!n || n < 1 || n > 5000 || !Number.isInteger(n)) throw new VoiceQuestion("What length? A whole number like 9, 20 or 200.");
        patch = { length: n }; said2 = `length to ${n}`;
      } else if (/source|price/.test(setting)) {
        const SOURCES = ["Open", "High", "Low", "Close", "HL2", "HLC3", "OHLC4", "HLCC4"];
        const src = SOURCES.find(x => x.toLowerCase() === low(value).replace(/[^a-z0-9]/g, "")) ?? ask(`Which source: ${SOURCES.join(", ")}?`);
        patch = { source: src }; said2 = `source to ${src}`;
      } else if (/colou?r/.test(setting)) {
        const c = colorOf(value) ?? ask("What colour? Say a name like red or blue.");
        patch = { color: c, maPlot: { ...cfg.maPlot, color: c } }; said2 = `colour to ${str(value)}`;
      } else if (/width|thick/.test(setting)) {
        const n = Math.round(num(value) ?? 0);
        if (n < 1 || n > 4) throw new VoiceQuestion("What width: 1, 2, 3 or 4?");
        patch = { lineWidth: n, maPlot: { ...cfg.maPlot, width: n } }; said2 = `line width to ${n}`;
      } else if (/offset|shift/.test(setting)) {
        const n = Math.round(num(value) ?? NaN);
        if (!isFinite(n)) throw new VoiceQuestion("What offset, in bars?");
        patch = { offset: n }; said2 = `offset to ${n}`;
      } else throw new VoiceQuestion("For the EMA I can change its length, source, colour, line width or offset.");
      applyEmaConfig(ind.id, { ...cfg, ...patch });
      return `Set the ${label}'s ${said2}.`;
    }

    const props = pineIndicators.settingsProps(ind.id);
    if (!props) throw new VoiceQuestion(`I can't change the ${label}'s settings.`);
    const metas = props.inputsMeta.filter(m => m.type !== "text_area");
    const words = setting.replace(/colour/g, "color").split(/\s+/);
    const score = (m: { title: string; varName: string }) => {
      const t = `${m.title} ${m.varName}`.toLowerCase();
      return words.reduce((n, w) => n + (t.includes(w) ? 2 : /len|period/.test(w) && /len|period/.test(t) ? 1 : 0), 0);
    };
    const ranked = metas.map(m => ({ m, s: score(m) })).filter(x => x.s > 0).sort((x, y) => y.s - x.s);
    if (!ranked.length || (ranked.length > 1 && ranked[0].s === ranked[1].s && ranked[0].m.title !== ranked[1].m.title)) {
      throw new VoiceQuestion(`Which setting of the ${label}: ${metas.slice(0, 8).map(m => m.title).join(", ")}?`);
    }
    const m = ranked[0].m;
    let v: any;
    if (m.type === "int" || m.type === "float") {
      const n = num(value);
      if (n === undefined) throw new VoiceQuestion(`What number should ${m.title} be?`);
      v = m.type === "int" ? Math.round(n) : n;
      if (m.minval !== undefined && v < m.minval) v = m.minval;
      if (m.maxval !== undefined && v > m.maxval) v = m.maxval;
    } else if (m.type === "bool") {
      v = /^(on|yes|true|show|enable|1)$/i.test(str(value)) ? true : /^(off|no|false|hide|disable|0)$/i.test(str(value)) ? false : ask("On or off?");
    } else if (m.type === "color") {
      v = colorOf(value) ?? ask("What colour? Say a name like red or blue.");
    } else if (m.options?.length) {
      v = m.options.find(o => o.toLowerCase() === low(value)) ?? m.options.find(o => o.toLowerCase().includes(low(value))) ?? ask(`${m.title}: ${m.options.join(", ")}?`);
    } else v = str(value);
    props.onApply({ ...props.currentOverrides, [m.varName]: v });
    return `Set the ${label}'s ${m.title} to ${v}.`;
  };
  useEffect(() => {
    registerVoiceFunctions("indicator-settings", [{
      name: "indicator_settings",
      signature: "indicator_settings(setting, value, indicator?, which?) changes an indicator on the chart: \"EMA 15\" is setting length value 15; indicator EMA, RSI, MACD… (default: the EMA, or the only one); setting length, source, colour, width, offset, or any input it has by its name; which: its place (1, 2…) or its current length when there are several",
      run: a => voiceIndicatorRef.current(a),
    }]);
    return () => registerVoiceFunctions("indicator-settings", null);
  }, []);
  // Voice: weekend candles on / off and their colours (Settings → Symbol; premium with live replay)
  useEffect(() => {
    registerVoiceFunctions("weekend-candles", [{
      name: "weekend_candles",
      signature: "weekend_candles(on?, up_color?, down_color?) colours Saturday's and Sunday's candles (UTC) in their own colours, as in Settings → Symbol → Weekend: on true / false, colours as CSS colours (\"#2962FF\", \"purple\")",
      run: a => {
        if (!hasExtras()) throw new VoiceQuestion("Weekend candle colours come with premium with live replay.");
        const w = chartSettings.get().weekendCandles ?? { enabled: false, upColor: "#2962FF", downColor: "#FF9800" };
        const on = a.on === undefined ? true : a.on === true || /^(true|on|yes|1)$/i.test(String(a.on));
        const next = { ...w, enabled: on, ...(a.up_color ? { upColor: String(a.up_color) } : {}), ...(a.down_color ? { downColor: String(a.down_color) } : {}) };
        chartSettings.set({ weekendCandles: next });
        return on ? `Weekend candles are coloured: up ${next.upColor}, down ${next.downColor}.` : "Weekend candles are back to the normal colours.";
      },
    }]);
    registerVoiceFunctions("event-marks", [{
      name: "earnings_marks",
      signature: "earnings_marks(on) shows or hides the earnings (E) and dividend (D) marks under a stock's bars",
      run: a => {
        if (!hasExtras()) throw new VoiceQuestion("Earnings and dividend marks come with premium with live replay.");
        const on = a.on === undefined ? true : a.on === true || /^(true|on|yes|show|1)$/i.test(String(a.on));
        chartSettings.set({ eventMarks: on });
        const ev = eventsRef.current?.ev;
        return on ? (ev?.limited ? "Earnings marks are on, but our data plan doesn't include earnings and dividends, so none can be shown." : "Earnings and dividend marks are on (stocks only).") : "Earnings and dividend marks are off.";
      },
    }]);
    return () => { registerVoiceFunctions("weekend-candles", null); registerVoiceFunctions("event-marks", null); };
  }, []);

  const pineVisibleRef = useRef(true);
  useEffect(() => { pineVisibleRef.current = pineVisible; }, [pineVisible]);

  function togglePineVisible() {
    const next = !pineVisible;
    setPineVisible(next);
    pineViewRef.current?.setVisible(next);
    pineVisibleRef.current = next;
    applyAllMarkers();
  }

  function removePineScript() {
    window.dispatchEvent(new CustomEvent("tv:clear-pine-script"));
  }

  // "Reset chart view" shows once the view differs from its default (scrolled, zoomed, or the
  // price scale no longer auto), and puts it back: default bar spacing at the latest bars, as
  // TradingView's Alt + R does (not a fit-everything)
  function isChartViewChanged() {
    const ch = chartRef.current, se = candleSeriesRef.current;
    if (!ch) return false;
    const ts = ch.timeScale();
    const o: any = ts.options();
    const spacing = Math.abs((ts.logicalToCoordinate(1 as any) ?? 0) - (ts.logicalToCoordinate(0 as any) ?? 0));
    const scrolled = Math.abs(ts.scrollPosition() - csRef.current.marginRight) > 0.5;
    const zoomed = Math.abs(spacing - DEFAULT_BAR_SPACING) > 0.01;
    const auto = se ? se.priceScale().options().autoScale : true;
    return scrolled || zoomed || !auto;
  }
  // As measured on TradingView: bar spacing 6 and the Right margin's bars (10) after the last
  // bar — in replay, after the replay's current bar — price autoscale back on; log / inverted
  // scale stay as they are
  function resetChartView() {
    const ch = chartRef.current;
    if (!ch) return;
    ch.timeScale().applyOptions({ barSpacing: DEFAULT_BAR_SPACING, rightOffset: csRef.current.marginRight });
    ch.timeScale().resetTimeScale();
    candleSeriesRef.current?.priceScale().applyOptions({ autoScale: true });
    setPsAutoScale(true);
    (window as any).__zoomStack = [];
    window.dispatchEvent(new CustomEvent('tv:zoom-depth', { detail: 0 }));
    notifyPriceScaleChanged();
  }
  const resetChartViewRef = useRef(resetChartView);
  resetChartViewRef.current = resetChartView;
  useEffect(() => {
    const on = () => resetChartViewRef.current();
    window.addEventListener('tv:reset-chart-view', on);
    return () => window.removeEventListener('tv:reset-chart-view', on);
  }, []);
  // The price scale menu's "Lock price to bar ratio" value: price units per bar step
  function priceToBarRatioText() {
    const ch = chartRef.current, se = candleSeriesRef.current;
    if (!ch || !se) return "";
    const ts = ch.timeScale();
    const spacing = Math.abs((ts.logicalToCoordinate(1 as any) ?? 0) - (ts.logicalToCoordinate(0 as any) ?? 0));
    const a = se.coordinateToPrice(0 as any), b = se.coordinateToPrice(100 as any);
    if (a === null || b === null || !spacing) return "";
    const r = (Math.abs(a - b) / 100) * spacing;
    return r >= 1 ? r.toFixed(4) : r.toPrecision(4);
  }
  // While a vertical cursor line is locked, the chart's own vertical crosshair line steps aside
  useEffect(() => {
    try { chartRef.current?.applyOptions({ crosshair: { vertLine: { visible: lockedCursorTime === null, labelVisible: lockedCursorTime === null } } }); } catch { /* ignore */ }
  }, [lockedCursorTime]);

  // Runs whenever the Pine Editor's "Add to chart" is clicked, or the script is
  // removed — renders plot() output as line series, strategy/plotshape
  // output as markers on the main candle series, and table.new()/table.cell()
  // output as a positioned HTML overlay (see pineTables below).
  const [pineTables, setPineTables] = useState<any[]>([]);
  const [strategyReport, setStrategyReport] = useState<any>(null);
  const [strategyScriptName, setStrategyScriptName] = useState<string>("");
  // The on-chart legend line for whatever script is currently added — name,
  // its real input values (for the "D 240 6 2 Directional 0.34 ..." style
  // summary), and each plot's live (most recent bar) value in its own color.
  const [pineLegend, setPineLegend] = useState<{ name: string; inputs: string[]; plots: { title: string; color: string; lastValue: number | null }[] } | null>(null);
  // The script's own source + the symbol/timeframe it was run against —
  // kept here (not just inside PineEditorPanel, which unmounts when closed)
  // so the strategy report's "Testing period" picker can re-run the exact
  // same script over a different bar range at any time, editor open or not.
  // The script on the chart (Pine Script, Python or MQL5), re-run for backtests, settings and new bars
  // (compiled: a published script whose author hides its code — it runs from this, and `code` is empty)
  const lastPineRunRef = useRef<{ code: string; symbol: string; pineTf: string; scriptName: string; language: ScriptLanguage; compiled?: CompiledPine; templateKey?: string | null } | null>(null);
  const [backtestRange, setBacktestRange] = useState<{ kind: "all" | "days" | "custom" | "history"; days?: number; from?: number; to?: number }>({ kind: "all" });
  // A testing period that reaches before the oldest bar that could be loaded (see ensureHistoryForRange)
  const [historyLimit, setHistoryLimit] = useState<{ reason: "source" | "cap"; from: number; to: number; bars: number } | null>(null);
  const backtestRangeRef = useRef(backtestRange);
  backtestRangeRef.current = backtestRange;
  const [backtestBusy, setBacktestBusy] = useState(false);
  const [capitalOverride, setCapitalOverride] = useState<number | null>(null);
  const [inputOverrides, setInputOverrides] = useState<Record<string, any>>({});
  // Keyed by plot title, survives a re-run (which otherwise rebuilds every
  // series fresh from the script's own colors) so a Style-tab recolor
  // doesn't get silently undone the next time the range/capital/inputs change.
  const [plotColorOverrides, setPlotColorOverrides] = useState<Record<string, string>>({});
  // Read when a result is drawn, so a collab's script gets its colours on its first run
  const plotColorsRef = useRef(plotColorOverrides);
  plotColorsRef.current = plotColorOverrides;
  const [pineInputsMeta, setPineInputsMeta] = useState<PineInputMeta[]>([]);
  // ---- Points a script asks to be clicked on the chart (input.time / input.price with confirm=true),
  // one click each, as it's added (TradingView's way: a time and a price on the same `inline` line come
  // from one click). Escape cancels. Resolves with the picked values by input name, or null.
  type PickStep = { title: string; inline?: string; time?: string; price?: string };
  const pickRef = useRef<{ steps: PickStep[]; idx: number; values: Record<string, any>; resolve: (v: Record<string, any> | null) => void } | null>(null);
  const [pointPick, setPointPick] = useState<{ title: string; idx: number; total: number; kind: string } | null>(null);
  const pickShown = (steps: PickStep[], idx: number) => {
    const s = steps[idx];
    setPointPick({ title: s.title, idx, total: steps.length, kind: s.time && s.price ? "point" : s.time ? "time" : "price" });
  };
  const pickPoints = useCallback((metas: PineInputMeta[]) => new Promise<Record<string, any> | null>((resolve) => {
    const steps: PickStep[] = [];
    for (const m of metas) {
      if (!m.confirm || (m.type !== "time" && m.type !== "price")) continue;
      const k = m.type;
      const same = m.inline ? steps.find((s) => s.inline === m.inline && !s[k]) : undefined;
      if (same) { same[k] = m.varName; if (!same.title) same.title = m.title; }
      else steps.push({ title: m.title, inline: m.inline, [k]: m.varName });
    }
    if (!steps.length) { resolve({}); return; }
    pickRef.current?.resolve(null);
    pickRef.current = { steps, idx: 0, values: {}, resolve };
    pickShown(steps, 0);
  }), []);
  const cancelPick = useCallback(() => {
    const pk = pickRef.current;
    pickRef.current = null;
    setPointPick(null);
    pk?.resolve(null);
  }, []);
  // A click on the chart while points are being picked: the bar's time and the price under the cursor
  const pickClickRef = useRef<(param: any) => boolean>(() => false);
  pickClickRef.current = (param: any) => {
    const pk = pickRef.current;
    if (!pk) return false;
    if (!param?.point || typeof param.time !== "number") return true;
    const step = pk.steps[pk.idx];
    const price = candleSeriesRef.current?.coordinateToPrice(param.point.y);
    if (step.time) pk.values[step.time] = param.time * 1000;
    if (step.price) { if (price == null) return true; pk.values[step.price] = Number(price); }
    pk.idx++;
    if (pk.idx >= pk.steps.length) { pickRef.current = null; setPointPick(null); pk.resolve(pk.values); }
    else pickShown(pk.steps, pk.idx);
    return true;
  };
  useEscapeClose(cancelPick, !!pointPick);
  // (the voice assistant and others: pick the script's points again)
  useEffect(() => {
    const onReset = () => resetPointsRef.current();
    window.addEventListener("tv:pine-reset-points", onReset);
    // Voice: "reset the points", "pick the harmonic's points again", "cancel picking"
    registerVoiceCommands("pine-points", [
      { id: "pine-reset-points", run: () => resetPointsRef.current() },
      { id: "pine-cancel-point-picking", run: () => cancelPick() },
    ]);
    return () => { window.removeEventListener("tv:pine-reset-points", onReset); registerVoiceCommands("pine-points", null); };
  }, [cancelPick]);
  const resetPointsRef = useRef<() => void>(() => {});
  // The script on the chart (if it has points to pick), else the first indicator that has
  resetPointsRef.current = () => {
    const mine = pineInputsMeta.filter((m) => m.confirm);
    if (mine.length && lastPineRunRef.current) {
      pickPoints(mine).then((v) => { if (v) runBacktest(backtestRange, capitalOverride, { ...inputOverrides, ...v }); });
      return;
    }
    for (const inst of pineIndicators.instances) {
      const sp = pineIndicators.settingsProps(inst.id);
      const metas = sp?.inputsMeta.filter((m) => m.confirm) || [];
      if (sp && metas.length) { pickPoints(metas).then((v) => { if (v) sp.onApply({ ...sp.currentOverrides, ...v }); }); return; }
    }
  };
  const [pineDeclMeta, setPineDeclMeta] = useState<{ initialCapital: number; pyramiding?: number; defaultQtyValue?: number; defaultQtyType?: string }>({ initialCapital: 100000 });
  const [showPineSettings, setShowPineSettings] = useState(false);
  // Ephemeral "Updating report" / "updated successfully" toast — shown for
  // every re-run triggered from the settings modal, the date-range picker or
  // the capital picker, since those are silent state changes that otherwise
  // give no feedback that the report actually recomputed.
  const [reportToast, setReportToast] = useState<"updating" | "success" | "failed" | null>(null);
  // Each backtest run's number: only the newest may show its result (see runBacktest)
  const backtestSeqRef = useRef(0);
  const reportToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The Pine editor script's output on the chart (series, pane, levels, fills, drawings)
  const pineViewRef = useRef<PineChartView | null>(null);
  const barTimes = () => (fullDataRef.current || []).map((b: any) => b.time as number);
  function pineView(): PineChartView | null {
    const chart = chartRef.current;
    if (!chart) return null;
    if (!pineViewRef.current) pineViewRef.current = new PineChartView(chart, () => candleSeriesRef.current as any, barTimes);
    return pineViewRef.current;
  }

  // Removes everything the editor's script drew
  function clearPineGraphics() {
    pineViewRef.current?.clear();
  }

  // The Strategy Tester's "Save to Analytics": this backtest's closed trades, kept in your account
  // for the Analytics page (/analytics → Backtests)
  async function saveStrategyToAnalytics(): Promise<string> {
    if (!user?.uid) throw new Error("Sign in to save backtests");
    if (!strategyReport?.trades.length) throw new Error("No closed trades to save yet");
    const name = strategyScriptName || "Strategy";
    const b = await saveBacktest(user.uid, {
      name: `${name} · ${symbolRef.current} ${intervalLabel}`, script: name, language: lastPineRunRef.current?.language || "pine",
      symbol: symbolRef.current, timeframe: intervalLabel || intervalRef.current, report: strategyReport,
    });
    return b.name;
  }

  // Renders a completed PineRunResult onto the chart (series/markers/tables/
  // legend/report) — shared by the initial run (tv:run-pine-script) and by
  // re-running the same script over a different backtest date range.
  function applyPineResult(result: any, scriptName: string) {
    const view = pineView();
    if (!view) return;
    const plots = view.apply(result, plotColorsRef.current);
    pineMarkersRef.current = view.overlayMarkers();
    setPineVisible(true);
    applyAllMarkers();
    setPineTables(result?.tables || []);
    const report = result?.strategyReport;
    setStrategyReport(report || null);
    setStrategyScriptName(report ? (scriptName || "Strategy") : "");
    // New live entries / exits to Telegram, Discord and the chosen chats (lib/messageFilters)
    if (report) {
      const raw = barsRef.current.raw;
      observeStrategy({ symbol: symbolRef.current, interval: intervalLabel || intervalRef.current, name: result?.meta?.shortTitle || scriptName || "Strategy",
        report, lastBarTime: raw.length ? Number(raw[raw.length - 1].time) : undefined, precision: result?.meta?.precision });
    }
    setPineLegend({
      // The legend uses the script's short title ("RSI"), as TradingView's does
      name: result?.meta?.shortTitle || scriptName || (report ? "Strategy" : "Script"),
      inputs: result?.inputs || [],
      plots,
    });
  }

  // The chart only ever holds as much history as has actually been fetched
  // (an initial ~5000-bar load, plus whatever infinite-scroll has backfilled)
  // — for an intraday interval that can easily be far short of "Last 90 days"
  // or "Last 365 days". Picking one of those presets when the real requested
  // window reaches further back than what's loaded would otherwise silently
  // run the backtest over the SAME (too-short) bar set every time, since
  // there'd be nothing new to filter down to — which is exactly what looks
  // like "the report isn't updating" even though the re-run genuinely ran.
  // This backfills older bars the same way scrolling the chart left does
  // (same /api/stock-data endpoint, same merge/dedupe/weekend-filter), just
  // triggered by the picker instead of a scroll event.
  async function ensureHistoryForRange(range: { kind: "all" | "days" | "custom" | "history"; days?: number; from?: number; to?: number }): Promise<any[]> {
    let all = fullDataRef.current || [];
    setHistoryLimit(null);
    if (all.length === 0) return all;
    // A chart holding only past bars (after Go to date, or a timeframe change while an old period was in
    // view) ends there: a period after its last bar would have nothing to test, so the newest bars come
    // back first (as the chart's go-to-latest button does; not in a replay, which keeps its own date)
    // ("Last N days" counts back from the newest bar: from an old period's last bar the window would
    // move by however far back that period is, a year when a timeframe change kept an old date in view)
    const wantsNewer = range.kind !== "custom" || (range.to !== undefined && range.to > all[all.length - 1].time);
    // (also a chart whose bars stop days before now without being marked as past, as a timeframe
    // built from the cached smaller bars can: a weekend and a holiday are allowed for)
    const endsLongAgo = Date.now() / 1000 - all[all.length - 1].time > 5 * 86400 + intervalSeconds(intervalRef.current);
    if ((historicRef.current || endsLongAgo) && modeRef.current === 'idle' && wantsNewer) {
      await reloadLatestRef.current();
      all = fullDataRef.current || [];
      if (all.length === 0) return all;
    }
    let neededFrom: number | null = null;
    if (range.kind === "days" && range.days) {
      neededFrom = all[all.length - 1].time - range.days * 86400;
    } else if (range.kind === "custom" && range.from) {
      neededFrom = range.from;
    } else if (range.kind === "history") {
      // "Entire history": everything the data source has, back to its first bar
      neededFrom = 1;
    }
    // A hole in the loaded bars (Go to date loads the bars around the date picked beside the newest
    // ones, with nothing between): filled for the period tested, so a backtest doesn't skip it
    const fillGaps = async (bars: any[], from: number): Promise<any[]> => {
      const sym = symbolRef.current, iv = intervalRef.current;
      let tries = 0;
      for (;;) {
        let i = bars.findIndex((b: any, k: number) => k > 0 && b.time > from && b.time - bars[k - 1].time > 7 * 86400);
        if (i < 0 || tries >= 12 || modeRef.current !== 'idle') return bars;
        tries++;
        const before = bars[i - 1], after = bars[i];
        let got: any[] = [];
        try {
          got = await fetchStockData(sym, iv, new Date(after.time * 1000).toISOString().split('T')[0], after.close, new Date(before.time * 1000).toISOString().split('T')[0]);
        } catch { return bars; }
        if (sym !== symbolRef.current || iv !== intervalRef.current) return bars;
        const add = (got || []).filter((d: any) => d.time > before.time && d.time < after.time && !weekendBar(sym, d.time));
        if (!add.length) return bars;   // (the source has nothing there: a real pause in trading)
        const map = new Map<number, any>();
        bars.forEach((d: any) => map.set(d.time, d));
        add.forEach((d: any) => { if (!map.has(d.time)) map.set(d.time, d); });
        bars = Array.from(map.values()).sort((x: any, y: any) => x.time - y.time);
        fullDataRef.current = bars;
        (window as any).__chartFullData = bars; (window as any).__chartDataKey = `${sym}|${iv}`;
      }
    };
    if (neededFrom === null || neededFrom >= all[0].time) return fillGaps(all, neededFrom ?? all[0].time);

    const symbol = symbolRef.current;
    const interval = intervalRef.current;
    let guard = 0;
    while (all.length > 0 && all[0].time > neededFrom && guard < 8) {
      guard++;
      const oldestBar = all[0];
      const endDateStr = new Date(oldestBar.time * 1000).toISOString().split('T')[0];
      const startDateStr = new Date(neededFrom * 1000).toISOString().split('T')[0];
      let moreData: any[] = [];
      try {
        moreData = await fetchStockData(symbol, interval, endDateStr, oldestBar.close, startDateStr);
      } catch {
        break;
      }
      if (!moreData || moreData.length === 0) break;

      const dataMap = new Map<number, any>();
      moreData.forEach((d: any) => dataMap.set(d.time, d));
      all.forEach((d: any) => dataMap.set(d.time, d));
      let unique = Array.from(dataMap.values());
      unique.sort((a: any, b: any) => (a.time as number) - (b.time as number));
      unique = unique.filter((d: any) => {
        return !weekendBar(symbolRef.current, d.time);
      });

      if (unique.length <= all.length || unique[0].time >= oldestBar.time) break; // no real progress
      all = unique;
      fullDataRef.current = unique;
      (window as any).__chartFullData = fullDataRef.current; (window as any).__chartDataKey = `${symbolRef.current}|${intervalRef.current}`;
    }
    // The period starts before the oldest bar that could be loaded: the data source has nothing
    // older, or the backtest's loading limit was reached first (the report says which, in a dialog)
    if (all.length && all[0].time > neededFrom + 86400 && range.kind !== "history") {
      setHistoryLimit({ reason: guard >= 8 ? "cap" : "source", from: all[0].time, to: all[all.length - 1].time, bars: all.length });
    }
    return fillGaps(all, neededFrom);
  }

  // Re-runs the last-run script over a filtered slice of the full loaded bar
  // history with a given initial capital — this is what backs both the
  // strategy report's "Testing period" and "Initial capital" pickers, since
  // changing either one needs the exact same re-run mechanics.
  async function runBacktest(
    range: { kind: "all" | "days" | "custom" | "history"; days?: number; from?: number; to?: number },
    capital: number | null,
    overrides?: Record<string, any>,
    silent?: boolean,
  ) {
    const last = lastPineRunRef.current;
    if (!last) return;
    if (fullDataRef.current.length === 0) return;
    // (a newer run, e.g. after the chart switched to another symbol, makes this one's result stale)
    const seq = ++backtestSeqRef.current;
    const runFor = `${last.symbol}|${last.pineTf}`;
    const stale = () => seq !== backtestSeqRef.current || `${lastPineRunRef.current?.symbol}|${lastPineRunRef.current?.pineTf}` !== runFor || symbolRef.current !== last.symbol;
    if (!silent) {
      if (reportToastTimerRef.current) { clearTimeout(reportToastTimerRef.current); reportToastTimerRef.current = null; }
      setReportToast("updating");
      setBacktestBusy(true);
    }
    setBacktestRange(range);
    backtestRangeRef.current = range;
    setCapitalOverride(capital);
    if (overrides) setInputOverrides(overrides);
    try {
      const all = await ensureHistoryForRange(range);
      if (stale()) return;
      if (all.length === 0) { setReportToast(null); return; }
      // TradingView's real "Testing period" keeps calculating the strategy
      // across the FULL loaded chart history and only restricts which bars
      // may submit new orders — truncating the bar array to just the
      // selected window (the old approach) starves any var-persisted state
      // the script needs to warm up before its first in-window signal.
      // So the full backfilled history is always passed through here; only
      // backtestFrom/backtestTo change per range, gating trades inside the
      // engine instead of pre-filtering the data.
      let backtestFrom: number | undefined;
      let backtestTo: number | undefined;
      if (range.kind === "days" && range.days) {
        backtestFrom = all[all.length - 1].time - range.days * 86400;
      } else if (range.kind === "custom" && range.from && range.to) {
        backtestFrom = range.from;
        backtestTo = range.to;
      }
      const runOpts = {
        symbol: last.symbol,
        pineTf: last.pineTf,
        fetchTimeframe: fetchPineTimeframeData,
        initialCapital: capital ?? undefined,
        inputOverrides: overrides ?? inputOverrides,
        backtestFrom,
        backtestTo,
      };
      const result = last.compiled ? await runCompiledPineAsync(last.compiled, all, runOpts) : await runScriptAsync(last.language, last.code, all, runOpts);
      if (stale()) return;
      if (result.errors.length === 0) {
        applyPineResult(result, last.scriptName);
        if (!silent) {
          setReportToast("success");
          reportToastTimerRef.current = setTimeout(() => setReportToast(null), 2200);
        }
      } else {
        // (never the previous symbol's report under this one: cleared, and said)
        setStrategyReport(null);
        if (!silent) {
          setReportToast("failed");
          reportToastTimerRef.current = setTimeout(() => setReportToast(null), 3500);
        }
      }
    } catch {
      if (!stale()) {
        setStrategyReport(null);
        if (!silent) { setReportToast("failed"); reportToastTimerRef.current = setTimeout(() => setReportToast(null), 3500); }
      }
    } finally {
      if (!silent && seq === backtestSeqRef.current) setBacktestBusy(false);
    }
  }
  // The latest re-run and its inputs, for the live-price handler (registered once per mode)
  const realtimeRerunRef = useRef<{ run: () => void; busy: boolean; last: number }>({ run: () => {}, busy: false, last: 0 });
  realtimeRerunRef.current.run = () => {
    const rt = realtimeRerunRef.current;
    if (rt.busy || !lastPineRunRef.current || !strategyReport) return;
    rt.busy = true; rt.last = Date.now();
    runBacktest(backtestRange, capitalOverride, undefined, true).finally(() => { rt.busy = false; });
  };
  // Like TradingView, a script on the chart recalculates for the new symbol/timeframe;
  // called once that switch's bars are on the chart.
  const pineRerunOnLoadRef = useRef<() => void>(() => {});
  pineRerunOnLoadRef.current = () => {
    const last = lastPineRunRef.current;
    if (!last) return;
    last.pineTf = appIntervalToPineTf(intervalRef.current);
    last.symbol = symbolRef.current;
    runBacktest(backtestRange, capitalOverride);
  };

  // "Show on chart" (the report's trades): scroll the chart to a bar, or to a trade's entry..exit
  function showTimeOnChart(from: number, to?: number) {
    const chart = chartRef.current;
    const bars = fullDataRef.current;
    if (!chart || !bars.length) return;
    const ts = chart.timeScale();
    // the bar at (or last before) a time, as the chart's own logical index
    const idxOf = (t: number) => {
      let lo = 0, hi = bars.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if ((bars[mid].time as number) <= t) lo = mid; else hi = mid - 1; }
      const idx = ts.timeToIndex(bars[lo].time as any, true);
      return idx === null ? lo : (idx as number);
    };
    const i0 = idxOf(from), i1 = to !== undefined ? idxOf(to) : i0;
    const cur = ts.getVisibleLogicalRange();
    const span = cur ? Math.max(20, cur.to - cur.from) : 120;
    const half = Math.max(span / 2, (i1 - i0) / 2 + 10);
    const mid = (i0 + i1) / 2;
    ts.setVisibleLogicalRange({ from: mid - half, to: mid + half });
  }

  useEffect(() => {
    return () => { if (reportToastTimerRef.current) clearTimeout(reportToastTimerRef.current); };
  }, []);

  function rerunPineForRange(range: { kind: "all" | "days" | "custom" | "history"; days?: number; from?: number; to?: number }) {
    return runBacktest(range, capitalOverride);
  }

  function changeInitialCapital(capital: number) {
    return runBacktest(backtestRange, capital);
  }

  // Applied when the settings modal's Ok button is clicked. Recoloring is
  // applied directly to the live series immediately (no re-run needed for a
  // cosmetic change), and is also remembered in plotColorOverrides so the
  // NEXT re-run (triggered here for any changed inputs/capital, via the same
  // mechanics as the date-range/capital pickers) doesn't reset it back to
  // the script's own colors.
  function applyPineSettings(overrides: Record<string, any>, capital: number, plotColors: Record<string, string>) {
    setPlotColorOverrides((prev) => ({ ...prev, ...plotColors }));
    if (pineLegend) {
      const updatedPlots = pineLegend.plots.map((p, idx) => {
        const newColor = plotColors[p.title];
        if (newColor && newColor !== p.color) {
          pineViewRef.current?.setPlotColor(idx, newColor);
          return { ...p, color: newColor };
        }
        return p;
      });
      setPineLegend({ ...pineLegend, plots: updatedPlots });
    }
    // In a collab, everyone's copy of the script takes the same settings
    window.dispatchEvent(new CustomEvent("tv:pine-settings-changed", { detail: { overrides, capital, colors: { ...plotColorOverrides, ...plotColors } } }));
    return runBacktest(backtestRange, capital, overrides);
  }

  // A collab's Pine script (or its removal), as someone else put it on the shared chart: run here
  // on this chart's own bars with the same settings (now, or once the bars load)
  const applyCollabPineRef = useRef<(p: any) => void>(() => {});
  applyCollabPineRef.current = (p: any) => {
    if (!p) {
      if (lastPineRunRef.current) window.dispatchEvent(new CustomEvent("tv:clear-pine-script", { detail: { remote: true } }));
      return;
    }
    const language = asLanguage(p.language);
    const compiled: CompiledPine | undefined = !p.code && p.compiled ? p.compiled : undefined;
    lastPineRunRef.current = { code: p.code || "", symbol: symbolRef.current, pineTf: appIntervalToPineTf(intervalRef.current), scriptName: p.scriptName || "Script", language, compiled, templateKey: p.templateKey ?? null };
    // A published script just added from Indicators: the user's saved default settings for it
    const def = p.applyDefault ? scriptDefault(p.templateKey) : undefined;
    if (def) p = { ...p, overrides: def.inputs || {}, capital: def.capital ?? null, colors: def.plotColors || {} };
    (window as any).__pineScript = { code: p.code || "", scriptName: p.scriptName || "Script", language, ...(compiled ? { compiled } : {}) };
    const metas = compiled ? getCompiledPineInputsMeta(compiled) : getScriptInputsMeta(language, p.code);
    setPineInputsMeta(metas);
    plotColorsRef.current = p.colors || {};
    setPlotColorOverrides(p.colors || {});
    // (a testing period comes with the strategy optimizer's Apply to chart)
    const range = p.range && ["all", "days", "custom", "history"].includes(p.range.kind) ? p.range : { kind: "all" as const };
    setBacktestRange(range);
    const go = (overrides: Record<string, any>) => {
      if (fullDataRef.current.length) runBacktest(range, p.capital ?? null, overrides, true);
      else { setCapitalOverride(p.capital ?? null); setInputOverrides(overrides); }
    };
    // Points the script asks to be clicked on the chart, and not given with it (a collab's come
    // with its settings): picked first; cancelled = the script is taken off, as on TradingView
    const given = p.overrides || {};
    const toPick = metas.filter((m) => m.confirm && !Object.prototype.hasOwnProperty.call(given, m.varName));
    if (toPick.length) {
      pickPoints(toPick).then((v) => {
        if (!v) { window.dispatchEvent(new CustomEvent("tv:clear-pine-script")); return; }
        go({ ...given, ...v });
      });
      return;
    }
    go(given);
  };
  // An indicator template's script (applied in ChartApp): onto the chart with the settings the
  // template kept, the same way a published script is added
  useEffect(() => {
    const onTemplateScript = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (!d?.code && !d?.compiled) return;
      applyCollabPineRef.current({ code: d.code, compiled: d.compiled, language: d.language, scriptName: d.scriptName, templateKey: d.templateKey,
        overrides: d.inputs || {}, capital: d.capital ?? null, colors: d.plotColors || {} });
    };
    window.addEventListener("tv:apply-template-script", onTemplateScript);
    return () => window.removeEventListener("tv:apply-template-script", onTemplateScript);
  }, []);
  // The script on the chart and its current settings, for saving an indicator template
  useEffect(() => {
    const last = lastPineRunRef.current;
    (window as any).__pineScriptState = last && pineLegend
      ? { templateKey: last.templateKey ?? null, scriptName: last.scriptName, inputs: inputOverrides, capital: capitalOverride, plotColors: plotColorOverrides }
      : null;
  });

  // The script on the chart stays there after a reload (as on TradingView): kept with its settings
  // while it's on the chart, put back once on load, forgotten when it's taken off
  useEffect(() => {
    const last = lastPineRunRef.current;
    if (!last || !pineLegend) return;
    try {
      localStorage.setItem(PINE_ON_CHART_KEY, JSON.stringify({ code: last.code, compiled: last.compiled, language: last.language, scriptName: last.scriptName,
        templateKey: last.templateKey ?? null, overrides: inputOverrides, capital: capitalOverride, colors: plotColorOverrides }));
    } catch { /* storage full or off */ }
  }, [pineLegend, inputOverrides, capitalOverride, plotColorOverrides]);
  useEffect(() => {
    const forget = () => { try { localStorage.removeItem(PINE_ON_CHART_KEY); } catch { /* ignore */ } };
    window.addEventListener("tv:clear-pine-script", forget);
    let saved: any = null;
    try { saved = JSON.parse(localStorage.getItem(PINE_ON_CHART_KEY) || "null"); } catch { /* ignore */ }
    if (saved && (saved.code || saved.compiled) && !lastPineRunRef.current) applyCollabPineRef.current(saved);
    return () => window.removeEventListener("tv:clear-pine-script", forget);
  }, []);

  useEffect(() => {
    const onCollabPine = (e: Event) => applyCollabPineRef.current((e as CustomEvent).detail?.pine ?? null);
    window.addEventListener("tv:collab-pine", onCollabPine);
    // A published script added from Indicators or the Community pages ({code, language, scriptName}):
    // runs on the chart the same way
    const onAddScript = (e: Event) => { const d = (e as CustomEvent).detail; if ((d?.code || d?.compiled) && !gameRules.blocks("pine")) applyCollabPineRef.current(d); };
    window.addEventListener("tv:add-script", onAddScript);
    return () => { window.removeEventListener("tv:collab-pine", onCollabPine); window.removeEventListener("tv:add-script", onAddScript); };
  }, []);

  useEffect(() => {
    function handleRunPine(e: any) {
      if (!chartRef.current) return;
      const scriptName = e?.detail?.scriptName || "Script";
      const result = e?.detail?.result;
      applyPineResult(result, scriptName);
      setBacktestRange({ kind: "all" });
      setCapitalOverride(null);
      setInputOverrides({});
      setPlotColorOverrides({});
      if (result?.meta) {
        setPineDeclMeta({
          initialCapital: result.meta.initialCapital,
          pyramiding: result.meta.pyramiding,
          defaultQtyValue: result.meta.defaultQtyValue,
          defaultQtyType: result.meta.defaultQtyType,
        });
      }
      if (e?.detail?.code) {
        const language = asLanguage(e.detail.language);
        lastPineRunRef.current = {
          code: e.detail.code,
          symbol,
          pineTf: appIntervalToPineTf(interval),
          scriptName,
          language,
          templateKey: e.detail.templateKey ?? null,
        };
        (window as any).__pineScript = { code: e.detail.code, scriptName, language };
        const metas = getScriptInputsMeta(language, e.detail.code);
        setPineInputsMeta(metas);
        // The user's saved default settings for this script (its settings → Defaults → Save as
        // default): applied as it's added, as on TradingView
        const def = scriptDefault(e.detail.templateKey);
        // Points to click on the chart (input.time / input.price, confirm=true): asked for, then it runs on them
        const toPick = metas.filter((m) => m.confirm && !(def?.inputs && Object.prototype.hasOwnProperty.call(def.inputs, m.varName)));
        if (toPick.length) {
          if (def) { plotColorsRef.current = def.plotColors || {}; setPlotColorOverrides(def.plotColors || {}); }
          pickPoints(toPick).then((v) => {
            if (v) runBacktest({ kind: "all" }, def?.capital ?? null, { ...(def?.inputs || {}), ...v });
          });
        } else if (def) {
          plotColorsRef.current = def.plotColors || {};
          setPlotColorOverrides(def.plotColors || {});
          runBacktest({ kind: "all" }, def.capital ?? null, def.inputs || {}, true);
        }
      }
    }
    function handleClearPine() {
      if (!chartRef.current) return;
      clearPineGraphics();
      pineMarkersRef.current = [];
      applyAllMarkers();
      setPineTables([]);
      setStrategyReport(null);
      setPineLegend(null);
      setPineInputsMeta([]);
      setShowPineSettings(false);
      lastPineRunRef.current = null;
      (window as any).__pineScript = null;
    }
    window.addEventListener('tv:run-pine-script', handleRunPine);
    window.addEventListener('tv:clear-pine-script', handleClearPine);
    return () => {
      window.removeEventListener('tv:run-pine-script', handleRunPine);
      window.removeEventListener('tv:clear-pine-script', handleClearPine);
    };
  }, [series, symbol, interval]);

  // Maps Pine's position.* constant (see resolveIdent's dot-namespace
  // fallback in pineScriptEngine.ts) to CSS anchoring for the table overlay.
  // A table cell's text_size: size.tiny … size.huge, or a size in points
  function pineCellFontSize(size: any): string {
    if (typeof size === "number" && size > 0) return `${size}pt`;
    const named: Record<string, number> = { auto: 11, tiny: 8, small: 10, normal: 12, large: 16, huge: 22 };
    return `${named[String(size || "auto").replace(/^size\./, "")] ?? 11}px`;
  }

  function pineTablePositionStyle(position: string): React.CSSProperties {
    const style: React.CSSProperties = { position: "absolute" };
    const p = position || "top_right";
    if (p.includes("top")) style.top = "8px"; else if (p.includes("bottom")) style.bottom = "8px";
    else { style.top = "50%"; style.transform = "translateY(-50%)"; }
    if (p.includes("left")) style.left = "8px"; else if (p.includes("right")) style.right = "8px";
    else {
      style.left = "50%";
      style.transform = style.transform ? "translate(-50%, -50%)" : "translateX(-50%)";
    }
    return style;
  }

  // (lib/volumeColors: the candles' colours at half opacity, following the theme, unless set by hand)
  const volStore = useVolumeColors();
  const volumeConfig = useMemo(() => (volStore.custom
    ? { upColor: volStore.upColor, downColor: volStore.downColor, maColor: volStore.maColor }
    : { upColor: withAlpha(candleColors.upColor, 0.5), downColor: withAlpha(candleColors.downColor, 0.5), maColor: volStore.maColor }),
    [volStore, candleColors.upColor, candleColors.downColor]);
  const setVolumeConfig = (c: { upColor: string; downColor: string; maColor: string }) => volumeColors.set({ ...c, custom: true });
  const volumeConfigRef = useRef(volumeConfig);
  useEffect(() => { volumeConfigRef.current = volumeConfig; }, [volumeConfig]);

  const [emaConfigs, setEmaConfigs] = useState<Record<string, any>>({});
  const [emaVisibilities, setEmaVisibilities] = useState<Record<string, boolean>>({});
  const emaConfigsRef = useRef(emaConfigs);
  useEffect(() => { emaConfigsRef.current = emaConfigs; }, [emaConfigs]);
  const emaVisibilitiesRef = useRef(emaVisibilities);
  useEffect(() => { emaVisibilitiesRef.current = emaVisibilities; }, [emaVisibilities]);

  // Indicator templates (TopBar) snapshot and restore the per-indicator settings kept here
  useEffect(() => {
    const w = window as any;
    w.__indicatorSettings = {
      get: () => ({ ema: emaConfigsRef.current, volume: volumeConfigRef.current }),
      set: ({ ema, volume }: { ema?: Record<string, any>; volume?: any }) => {
        if (ema) {
          // Written to the ref right away so the effect that creates the new EMA series
          // (on the same render) builds them with these settings instead of the defaults
          emaConfigsRef.current = { ...emaConfigsRef.current, ...ema };
          setEmaConfigs(prev => ({ ...prev, ...ema }));
        }
        if (volume) setVolumeConfig(volume);
      },
    };
    return () => { delete w.__indicatorSettings; };
  }, []);


  const [sessionConfig, setSessionConfig] = useState(defaultSessionConfig);
  const [sessionSettingsOpen, setSessionSettingsOpen] = useState(false);
  const [sessionVisible, setSessionVisible] = useState(true);

  const activeIndicatorsRef = useRef(activeIndicators);
  useEffect(() => { activeIndicatorsRef.current = activeIndicators; }, [activeIndicators]);

  useEffect(() => {
    volumeConfigRef.current = volumeConfig;
    if (volumeSeriesRef.current && fullDataRef.current.length > 0) {
      const volData = volumeHistogram(fullDataRef.current, volumeConfig.upColor, volumeConfig.downColor);
      volumeSeriesRef.current.setData(volData);
    }
  }, [volumeConfig]);

  // The chart's bars. For Renko, Line break, Kagi, Point & figure and Range (lib/bricks) the shown
  // bars are built from the time bars: setting `fullDataRef.current` to time bars keeps them
  // (rawBars()) and builds what's shown; reading it gives what's shown. The data feed, live ticks
  // and history loading work on rawBars().
  const barsRef = useRef<{ raw: any[]; shown: any[]; builtWith: string | null }>({ raw: [], shown: [], builtWith: null });
  const brickCacheRef = useRef<{ key: string; src: any[] | null; out: any[] }>({ key: '', src: null, out: [] });
  const shownOf = (raw: any[]): any[] => {
    const type = brickTypeRef.current;
    if (!type || !raw.length || raw.every(isBrick)) return raw;
    const last = raw[raw.length - 1];
    const lastOpen = Date.now() / 1000 < last.time + getIntervalMs(intervalRef.current) / 1000;
    const key = `${brickKeyRef.current}|${raw.length}|${last.time}|${last.close}|${last.high}|${last.low}|${pricePrecisionRef.current}|${lastOpen}`;
    const c = brickCacheRef.current;
    if (c.src === raw && c.key === key) return c.out;
    const out = buildBricks(type, raw, Math.pow(10, -pricePrecisionRef.current), styleOf(csRef.current.series, type), lastOpen);
    brickCacheRef.current = { key, src: raw, out };
    return out;
  };
  const rawBars = () => barsRef.current.raw;
  const fullDataRef = useMemo(() => ({
    get current() { return barsRef.current.shown; },
    set current(v: any[]) { const raw = v.length && v.every(isBrick) ? barsRef.current.raw : v; barsRef.current = { raw, shown: shownOf(raw), builtWith: brickKeyRef.current }; },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []) as React.MutableRefObject<any[]>;
  const orderFlowBars = useCallback(() => fullDataRef.current as any[], [fullDataRef]);
  const isNavigatingRef = useRef(false); // Guard to prevent infinite scroll during GoToDate
  const isSwitchingIntervalRef = useRef(false); // Guard to prevent infinite scroll while an interval switch is (re)cropping replay data
  const refreshRunIdRef = useRef(0); // Lets a stale refresh's trailing guard-clear no-op if a newer switch has since started
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  // The bar whose candle (body or wick) is under a point of the pane, or -1
  const candleAt = (x: number, y: number): number => {
    const chart = chartRef.current, s = candleSeriesRef.current, bars = fullDataRef.current;
    if (!chart || !s || !bars.length) return -1;
    const ts = chart.timeScale();
    const l = ts.coordinateToLogical(x);
    if (l === null) return -1;
    const i = Math.round(l);
    const cut = (window as any).__replayVisibleCutoff;
    if (i < 0 || i >= bars.length || (typeof cut === 'number' && i > cut)) return -1;
    const bx = ts.logicalToCoordinate(i as any);
    if (bx === null) return -1;
    const spacing = Math.abs((ts.logicalToCoordinate((i + 1) as any) ?? bx + 6) - bx);
    if (Math.abs(x - bx) > Math.max(2, candlestickBodyWidthCss(spacing) / 2) + 1) return -1;
    const yh = s.priceToCoordinate(bars[i].high), yl = s.priceToCoordinate(bars[i].low);
    if (yh === null || yl === null) return -1;
    return y >= Math.min(yh, yl) - 2 && y <= Math.max(yh, yl) + 2 ? i : -1;
  };
  const candleAtRef = useRef(candleAt);
  candleAtRef.current = candleAt;
  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const emasRef = useRef<Record<string, ISeriesApi<"Line">>>({});

  // The other charts of a multi-chart layout follow this one (and it follows them)
  useEffect(() => {
    if (!chart || !series) return;
    return attachLayoutSync(chart, series, () => fullDataRef.current, 'active');
  }, [chart, series]);
  // and draw in the same colours
  useEffect(() => { (window as any).__chartColors = { canvas: canvasColors, candle: candleColors }; }, [canvasColors, candleColors]);

  // Manage layouts → Download chart data: the chart's bars and indicator values as a CSV
  useEffect(() => {
    const onDownload = (e: Event) => {
      const format: 'iso' | 'unix' = (e as CustomEvent).detail?.format === 'unix' ? 'unix' : 'iso';
      const bars = fullDataRef.current;
      if (!bars.length) return;
      const tz = chartTimezoneRef.current === 'exchange' ? 'UTC' : chartTimezoneRef.current;
      const iso = (t: number) => {
        try {
          const d = new Date(t * 1000);
          const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]));
          const wall = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
          const off = Math.round((wall - d.getTime()) / 60000);
          const sign = off >= 0 ? '+' : '-', a = Math.abs(off);
          return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${off === 0 ? 'Z' : `${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`}`;
        } catch { return new Date(t * 1000).toISOString(); }
      };
      // indicator columns: each EMA's values by time
      const emaCols = Object.entries(emasRef.current).map(([id, s]) => {
        const byTime = new Map<number, number>();
        (s.data() as any[]).forEach(p => { if (typeof p.value === 'number') byTime.set(p.time as number, p.value); });
        const cfg = (emaConfigsRef.current as any)[id];
        return { title: `EMA${cfg?.length ? ` ${cfg.length}` : ''}`, byTime };
      });
      const head = ['time', 'open', 'high', 'low', 'close', 'Volume', ...emaCols.map(c => c.title)].join(',');
      const rows = bars.map((b: any) => [format === 'unix' ? String(b.time) : iso(b.time), b.open, b.high, b.low, b.close, b.volume ?? '', ...emaCols.map(c => c.byTime.get(b.time) ?? '')].join(','));
      const blob = new Blob([[head, ...rows].join('\n')], { type: 'text/csv' });
      const minutes: Record<string, string> = { '1min': '1', '5min': '5', '15min': '15', '30min': '30', '45min': '45', '1h': '60', '2h': '120', '4h': '240', '1day': '1D', '1week': '1W', '1month': '1M' };
      const ex = (getSymbolInfo(symbolRef.current).exchange || 'NASDAQ').toUpperCase();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${ex}_${symbolRef.current.replace('/', '')}, ${minutes[intervalRef.current] || intervalRef.current}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };
    window.addEventListener('tv:download-chart-data', onDownload);
    return () => window.removeEventListener('tv:download-chart-data', onDownload);
  }, []);

  const modeRef = useRef(mode);
  modeRef.current = mode;
  // TradingView's "Replay" watermark in the chart's background while replay mode is on
  const replayWatermarkRef = useRef<ReplayWatermark | null>(null);
  useEffect(() => { replayWatermarkRef.current?.update(); }, [mode]);

  const replayIndexRef = useRef(0);
  useEffect(() => { replayIndexRef.current = replayIndex; }, [replayIndex]);

  // Drawing tools (e.g. Fibonacci's "duck under the candle body" line gaps) key off
  // window.__chartFullData, which always holds the FULL dataset regardless of replay —
  // only what's actually setData()'d on the series is cropped. Without this, a tool
  // would still carve out a gap for a candle's body even though that candle isn't
  // currently rendered (rewound past), leaving a hole in the line with nothing under it.
  useEffect(() => {
    const w = window as any;
    w.__replayVisibleCutoff = mode !== 'idle' ? replayIndex : null;
    // …and as a time (the replay's current bar), for the layout's other charts: they show their
    // own candles only up to it, so every chart of the layout is in the replay (SecondaryChart)
    const t = mode !== 'idle' ? w.__chartFullData?.[replayIndex]?.time : null;
    const cut = typeof t === 'number' ? t : null;
    if (w.__replayCutTime !== cut) { w.__replayCutTime = cut; window.dispatchEvent(new Event('tv:replay-cut')); }
  }, [mode, replayIndex]);

  // Call before the candles get a dataset with different bar times (new interval, symbol
  // or go-to date). Otherwise the time scale briefly holds the overlays' old bar times
  // alongside the new candle times, and when the overlays are refilled lightweight-charts
  // paints the candles with stale bar indices and throws "Value is null".
  // Price axis / legend decimals follow the symbol's own quotes (EUR/USD to 5 places, stocks
  // to 2), set whenever the candles get a new dataset
  const [pricePrecision, setPricePrecision] = useState(2);
  const pricePrecisionRef = useRef(2);
  const priceFormatFor = (p: number) => ({ type: 'price' as const, precision: p, minMove: Math.pow(10, -p) });
  const detectedPrecisionRef = useRef(2);
  const applyPricePrecision = (data: any[]) => {
    const p = detectPrecision(data, symbolRef.current);
    detectedPrecisionRef.current = p;
    engine.setPrecision(symbolRef.current, p);
    applyDisplayPrecisionRef.current();
  };
  // Settings → Symbol → Precision overrides the instrument's own on the chart
  const applyDisplayPrecisionRef = useRef<() => void>(() => {});
  applyDisplayPrecisionRef.current = () => {
    const f = precisionFormat(csRef.current.precision, detectedPrecisionRef.current);
    pricePrecisionRef.current = f.precision;
    (window as any).__pricePrecision = f.precision;
    setPricePrecision(f.precision);
    candleSeriesRef.current?.applyOptions({ priceFormat: { type: 'price', precision: f.precision, minMove: f.minMove } });
    Object.keys(emasRef.current).forEach(id => applyEmaStylesRef.current(id));
  };

  const clearOverlaySeriesData = () => {
    Object.values(emasRef.current).forEach(s => s.setData([]));
    volumeSeriesRef.current?.setData([]);
  };

  // Bottom bar date ranges ("3 months in 1 hour intervals"…): the page switches the
  // interval, and the chart shows that span ending at the newest bar — right away if the
  // interval is unchanged, else once the new interval's bars are loaded.
  const pendingDateRangeRef = useRef<{ interval: string; span: DateRangeSpan } | null>(null);
  const showDateRange = (span: DateRangeSpan, data: any[]) => {
    if (!chartRef.current || data.length === 0) return;
    const last = data[data.length - 1].time as number;
    let fromIdx: number;
    if (span === 'all') fromIdx = 0;
    else if (span !== 'ytd' && span.days) {
      // Trading days, not calendar days (so 5D over a weekend is still 5 sessions):
      // walk back through the last N dates that actually have bars
      let seen = 0, prevDate = '', i = data.length - 1;
      for (; i >= 0; i--) {
        const date = new Date(data[i].time * 1000).toISOString().slice(0, 10);
        if (date !== prevDate) { prevDate = date; if (++seen > span.days) break; }
      }
      fromIdx = i + 1;
    } else {
      let fromTime: number;
      if (span === 'ytd') fromTime = Date.UTC(new Date(last * 1000).getUTCFullYear(), 0, 1) / 1000;
      else {
        const d = new Date(last * 1000);
        d.setUTCMonth(d.getUTCMonth() - (span.months || 0));
        fromTime = d.getTime() / 1000;
      }
      fromIdx = Math.max(0, data.findIndex(b => b.time >= fromTime));
    }
    chartRef.current.timeScale().setVisibleLogicalRange({ from: fromIdx, to: data.length - 1 + 3 });
  };
  useEffect(() => {
    const onRange = (e: Event) => {
      const { interval: target, span } = (e as CustomEvent).detail || {};
      if (!span) return;
      if (target === intervalRef.current && fullDataRef.current.length > 0) showDateRange(span, fullDataRef.current);
      else pendingDateRangeRef.current = { interval: target, span };
    };
    window.addEventListener('tv:apply-date-range', onRange);
    return () => window.removeEventListener('tv:apply-date-range', onRange);
  }, []);

  // An EMA's settings (with everything an older saved config lacks filled in)
  // (an EMA's settings as saved with the chart's indicators, until changed here)
  const emaCfg = (id: string): EmaConfig => normalizeEma(emaConfigsRef.current[id] ?? activeIndicatorsRef.current?.find(i => i.id === id)?.config ?? savedEmaDefaults());
  // Smoothing adds plots: the "EMA-based MA", and for "SMA + Bollinger Bands" the two bands and
  // the fill between them — series created / removed as the smoothing type needs them
  const emaExtrasRef = useRef<Record<string, { ma?: ISeriesApi<"Line">; upper?: ISeriesApi<"Line">; lower?: ISeriesApi<"Line">; fill?: BandFill }>>({});
  const syncEmaExtras = (id: string, cfg: EmaConfig) => {
    const chart = chartRef.current;
    if (!chart) return;
    const x = emaExtrasRef.current[id] || (emaExtrasRef.current[id] = {});
    const wantMa = cfg.smoothingType !== "None", wantBb = cfg.smoothingType === "SMA + Bollinger Bands";
    const line = () => chart.addSeries(LineSeries, { crosshairMarkerVisible: false, priceLineVisible: false, lineWidth: 1 });
    const drop = (k: 'ma' | 'upper' | 'lower') => { const sr = x[k]; if (sr) { try { if (k === 'upper' && x.fill) sr.detachPrimitive(x.fill as any); chart.removeSeries(sr); } catch { /* gone */ } delete x[k]; if (k === 'upper') delete x.fill; } };
    if (wantMa && !x.ma) x.ma = line(); else if (!wantMa) drop('ma');
    if (wantBb && !x.upper) {
      x.upper = line(); x.lower = line();
      x.fill = new BandFill(x.upper, x.lower!, () => emaCfg(id).bbFill);
      x.upper.attachPrimitive(x.fill as any);
    } else if (!wantBb) { drop('upper'); drop('lower'); }
    applyEmaStylesRef.current(id);
  };
  const removeEmaExtras = (id: string) => {
    const x = emaExtrasRef.current[id];
    if (!x) return;
    (['ma', 'upper', 'lower'] as const).forEach(k => { const sr = x[k]; if (sr) { try { chartRef.current?.removeSeries(sr); } catch { /* gone */ } } });
    delete emaExtrasRef.current[id];
  };
  // Every style / output option of an EMA, applied to its series (also on interval changes:
  // the Visibility tab hides it on some intervals)
  const applyEmaStyles = (id: string) => {
    const main = emasRef.current[id];
    if (!main) return;
    const cfg = emaCfg(id);
    const shown = (emaVisibilitiesRef.current[id] ?? true) && emaVisibleOnInterval(cfg, intervalRef.current);
    const prec = cfg.precision === "Default" ? pricePrecisionRef.current : Number(cfg.precision);
    const fmt = priceFormatFor(prec);
    main.applyOptions({
      visible: shown && cfg.plotVisible,
      color: cfg.color, lineWidth: cfg.lineWidth as any, lineStyle: emaLineStyle(cfg.lineStyle),
      priceLineVisible: !!cfg.priceLine, lastValueVisible: cfg.labelsOnScale && csRef.current.indicatorsValue, priceFormat: fmt,
      title: csRef.current.indicatorsName ? `EMA ${cfg.length}` : '',
    });
    const x = emaExtrasRef.current[id];
    const style = (sr: ISeriesApi<"Line"> | undefined, st: { visible: boolean; color: string; lineWidth: number; lineStyle: string }) =>
      sr?.applyOptions({ visible: shown && st.visible, color: st.color, lineWidth: st.lineWidth as any, lineStyle: emaLineStyle(st.lineStyle), lastValueVisible: cfg.labelsOnScale && csRef.current.indicatorsValue, priceFormat: fmt });
    style(x?.ma, cfg.maPlot); style(x?.upper, cfg.upperPlot); style(x?.lower, cfg.lowerPlot);
    x?.fill?.update();
  };
  const applyEmaStylesRef = useRef(applyEmaStyles);
  applyEmaStylesRef.current = applyEmaStyles;

  // EMA results remembered for the bars on the chart: going back to a length (9 → 15 → 9) or
  // re-applying the same settings reuses the result instead of working it out again. Keyed by the
  // settings, the timeframe and the bars (count, first / last bar and its close: a live tick on
  // the last bar or new history makes a new key). Small: the last 24 results.
  const emaMemoRef = useRef(new Map<string, ReturnType<typeof computeEma>>());
  const computeEmaCached = (bars: any[], cfg: EmaConfig) => {
    const first = bars[0], last = bars[bars.length - 1];
    const key = `${intervalRef.current}|${bars.length}|${first?.time}|${last?.time}|${last?.close}|${JSON.stringify(cfg)}`;
    const memo = emaMemoRef.current;
    const hit = memo.get(key);
    if (hit) { memo.delete(key); memo.set(key, hit); return hit; }   // most recently used last
    const out = computeEma(bars, cfg, intervalRef.current);
    memo.set(key, out);
    if (memo.size > 24) memo.delete(memo.keys().next().value as string);
    return out;
  };
  // The bars the EMAs are worked out on (in replay, up to the replay's bar)
  const emaBars = (data: any[]) =>
    modeRef.current !== 'idle' && replayIndexRef.current >= 0 && replayIndexRef.current < data.length ? data.slice(0, replayIndexRef.current + 1) : data;
  // One EMA's lines from its settings
  const refreshEma = (id: string, bars: any[]) => {
    const s = emasRef.current[id];
    if (!s || !bars.length) return;
    const cfg = emaCfg(id);
    const out = computeEmaCached(bars, cfg);
    s.setData(out.ema as any);
    syncEmaExtras(id, cfg);
    const x = emaExtrasRef.current[id];
    if (x?.ma) x.ma.setData((out.ma || []) as any);
    if (x?.upper) x.upper.setData((out.upper || []) as any);
    if (x?.lower) x.lower.setData((out.lower || []) as any);
  };

  const updateEmaData = (data: any[]) => {
    if (!data || data.length === 0) return;
    // The Pine indicators follow the same bar updates (debounced, off the main thread)
    pineIndRerunRef.current();
    // In replay mode, clip data to the replay index
    const effectiveData = emaBars(data);
    Object.keys(emasRef.current).forEach(id => refreshEma(id, effectiveData));
    // Also clip volume in replay mode
    if (modeRef.current !== 'idle' && volumeSeriesRef.current && effectiveData !== data) {
      const volData = volumeHistogram(effectiveData, volumeConfigRef.current.upColor, volumeConfigRef.current.downColor);
      volumeSeriesRef.current.setData(volData);
    }
  };

  const sessionBoxesRef = useRef<any[]>([]);
  const overlayContainerRef = useRef<HTMLDivElement>(null);
  const updateSessionDOMRef = useRef<() => void>();
  
  updateSessionDOMRef.current = () => {
    requestAnimationFrame(() => {
    if (!overlayContainerRef.current || !chartRef.current || !candleSeriesRef.current) return;
    const ts = chartRef.current.timeScale();
    const ps = candleSeriesRef.current;
    const boxes = sessionBoxesRef.current;
    const container = overlayContainerRef.current;
    
    let boxDivs = Array.from(container.children).filter(c => c.classList.contains('session-box')) as HTMLDivElement[];
    
    while (boxDivs.length < boxes.length) {
       const div = document.createElement('div');
       div.className = 'session-box';
       div.style.position = 'absolute';
       div.style.pointerEvents = 'none';
       div.style.border = '1px solid';
       div.style.borderTop = 'none';
       div.style.borderBottom = 'none';
       
       const label = document.createElement('div');
       label.style.position = 'absolute';
       label.style.bottom = '-18px';
       label.style.left = '4px';
       label.style.fontSize = '10px';
       label.style.fontWeight = '600';
       label.className = 'session-label';
       label.style.whiteSpace = 'nowrap';
       
       div.appendChild(label);
       container.appendChild(div);
       boxDivs.push(div);
    }
    while (boxDivs.length > boxes.length) {
       const divToRemove = boxDivs.pop();
       if (divToRemove) container.removeChild(divToRemove);
    }
    
    for (let i = 0; i < boxes.length; i++) {
       const box = boxes[i];
       const div = boxDivs[i];
       const logicalRange = ts.getVisibleLogicalRange();
       if (!logicalRange) {
         div.style.display = 'none';
         continue;
       }
       
       const barSpacing = container.clientWidth / (logicalRange.to - logicalRange.from);
       const getX = (logical: number) => {
         let x = ts.logicalToCoordinate(logical);
         if (x === null || isNaN(x)) {
           x = (logical - logicalRange.from) * barSpacing;
         }
         return x;
       };

       let x1 = getX(box.firstLogical);
       let x2 = getX(box.lastLogical);
       
       const y1 = ps.priceToCoordinate(box.maxH);
       const y2 = ps.priceToCoordinate(box.minL);
       
       if (y1 === null || y2 === null || isNaN(x1) || isNaN(x2)) {
         div.style.display = 'none';
         continue;
       }
       if (Math.abs(x2 - x1) < 2) x2 = x1 + 10;
       
       const w = Math.max(x2 - x1, 2); 
       const h = Math.abs(y2 - y1); 
       const top = Math.min(y1, y2);
       
       div.style.display = 'block';
       div.style.left = `${(x1 as number) + paneGeometry(chartRef.current).paneLeft}px`;
       div.style.top = `${top}px`;
       div.style.width = `${w}px`;
       div.style.height = `${h}px`;
       div.style.backgroundColor = box.bg;
       div.style.borderColor = box.color;
       
       const label = div.querySelector('.session-label') as HTMLDivElement;
       label.textContent = `${box.label} = ${box.maxH.toFixed(2)} ADR = ${(box.maxH - box.minL).toFixed(2)}`;
       label.style.color = box.color;
    }
    }); // end requestAnimationFrame
  };

  const sessionConfigRef = useRef(sessionConfig);
  const sessionVisibleRef = useRef(sessionVisible);
  useEffect(() => { sessionConfigRef.current = sessionConfig; }, [sessionConfig]);
  useEffect(() => { sessionVisibleRef.current = sessionVisible; }, [sessionVisible]);

  const recalcSessionBoxes = (data: any[]) => {
    const showFXN = activeIndicatorsRef.current?.some(i => i.name === "FXN - Asian Session Range" && i.visible !== false);
    const isVisible = sessionVisibleRef.current;
    
    // Visibility checks based on interval
    // For simplicity, we just toggle everything if sessionVisible is false.
    // A robust version would parse sessionConfig.visibility against the current interval.
    
    if (!showFXN || !isVisible || !data || data.length === 0) {
      sessionBoxesRef.current = [];
      if (updateSessionDOMRef.current) updateSessionDOMRef.current();
      return;
    }
    
    const config = sessionConfigRef.current;
    
    const days: Record<string, any[]> = {};
    data.forEach(bar => {
      const d = new Date(bar.time * 1000);
      const dateStr = `${d.getUTCFullYear()}-${d.getUTCMonth()}-${d.getUTCDate()}`;
      if (!days[dateStr]) days[dateStr] = [];
      days[dateStr].push(bar);
    });
    
    const boxes: any[] = [];
    Object.values(days).forEach(dayBars => {
      const extractSession = (startH: number, endH: number, color: string, bg: string, label: string) => {
        const sessionBars = dayBars.filter(b => {
          const h = new Date(b.time * 1000).getUTCHours();
          return startH < endH ? (h >= startH && h < endH) : (h >= startH || h < endH);
        });
        if (sessionBars.length > 0) {
          const firstBar = sessionBars[0];
          const lastBar = sessionBars[sessionBars.length - 1];
          const firstLogical = data.indexOf(firstBar);
          const lastLogical = data.indexOf(lastBar);
          const maxH = Math.max(...sessionBars.map(b => b.high));
          const minL = Math.min(...sessionBars.map(b => b.low));
          boxes.push({ 
            firstTime: firstBar.time, lastTime: lastBar.time, 
            firstLogical, lastLogical,
            maxH, minL, color, bg, label 
          });
        }
      };
      
      const toUTC = (edtH: number) => (edtH + 4) % 24;
      
      if (config.asian.bgEnabled) {
         extractSession(toUTC(config.asian.startH), toUTC(config.asian.endH), config.asian.borderColor, config.asian.bgColor, 'A');
      }
      if (config.london.show && config.london.bgEnabled) {
         extractSession(toUTC(config.london.startH), toUTC(config.london.endH), config.london.borderColor, config.london.bgColor, 'L');
      }
      if (config.ny.show && config.ny.bgEnabled) {
         extractSession(toUTC(config.ny.startH), toUTC(config.ny.endH), config.ny.borderColor, config.ny.bgColor, 'N');
      }
    });
    
    sessionBoxesRef.current = boxes;
    if (updateSessionDOMRef.current) updateSessionDOMRef.current();
  };

  useEffect(() => {
    if (!chartRef.current) return;
    
    const showVolume = activeIndicators?.some(i => i.name === "Volume" && i.visible !== false);
    
    if (showVolume && !volumeSeriesRef.current) {
      const volumeSeries = chartRef.current.addSeries(HistogramSeries, {
        color: '#26a69a',
        priceFormat: { type: 'volume' },
        priceScaleId: '', // set as an overlay
      });
      // The bottom quarter of the pane, as on TradingView (its tallest visible bar: 214 of 855 px)
      chartRef.current.priceScale('').applyOptions({
        // The bottom quarter of the pane, as on TradingView (its tallest visible bar: 214 of 855 px)
        scaleMargins: { top: 0.75, bottom: 0 },
      });
      volumeSeriesRef.current = volumeSeries;
      
      // Compute data if available
      const data = fullDataRef.current;
      if (data && data.length > 0) {
        const volData = volumeHistogram(data, volumeConfigRef.current.upColor, volumeConfigRef.current.downColor);
        volumeSeries.setData(volData);
      }
    } else if (!showVolume && volumeSeriesRef.current) {
      chartRef.current.removeSeries(volumeSeriesRef.current);
      volumeSeriesRef.current = null;
    }

    const currentEmas = activeIndicators?.filter(i => i.name === "Moving Average Exponential" && i.visible !== false) || [];
    const currentEmaIds = currentEmas.map(i => i.id);
    let changed = false;
    
    currentEmas.forEach(ema => {
      if (!emasRef.current[ema.id]) {
        const config = emaCfg(ema.id);
        const series = chartRef.current!.addSeries(LineSeries, {
          color: config.color,
          lineWidth: (config.lineWidth ?? 1) as any,
          lineStyle: emaLineStyle(config.lineStyle),
          // the "Price line" switch in the plot-type menu (off by default, as on TradingView)
          priceLineVisible: config.priceLine ?? false,
          priceFormat: priceFormatFor(pricePrecisionRef.current),
          crosshairMarkerVisible: false,
          visible: emaVisibilitiesRef.current[ema.id] ?? true,
          // Painted by CandleBodyAwareLine instead (ducking under candle bodies);
          // this series stays invisible but still drives the price-axis label.
          lineVisible: false
        });
        const emaId = ema.id;
        series.attachPrimitive(new CandleBodyAwareLine(() => emaConfigsRef.current[emaId]?.plotType));
        emasRef.current[ema.id] = series;
        if (!emaConfigsRef.current[ema.id]) { emaConfigsRef.current = { ...emaConfigsRef.current, [ema.id]: config }; setEmaConfigs(prev => ({ ...prev, [ema.id]: config })); }
        if (emaVisibilitiesRef.current[ema.id] === undefined) setEmaVisibilities(prev => ({ ...prev, [ema.id]: true }));
        changed = true;
      }
    });
    
    Object.keys(emasRef.current).forEach(id => {
      if (!currentEmaIds.includes(id)) {
        chartRef.current!.removeSeries(emasRef.current[id]);
        delete emasRef.current[id];
        removeEmaExtras(id);
        changed = true;
      }
    });

    if (changed) updateEmaData(fullDataRef.current);
    recalcSessionBoxes(fullDataRef.current);
    // `chart`: a rebuilt chart (e.g. after a theme change) gets its indicators added again
  }, [activeIndicators, chart]);

  useEffect(() => {
    if (volumeSeriesRef.current) {
      volumeSeriesRef.current.applyOptions({ visible: volumeVisible });
    }
  }, [volumeVisible, activeIndicators]);

  // Settings changes show at once (the settings dialog edits live, as on TradingView). Only the
  // EMAs whose settings changed are worked out again, and an EMA setting doesn't re-run the Pine
  // indicators (they don't depend on it); a new timeframe redoes them all
  const emaAppliedRef = useRef<{ interval: string; cfgs: Record<string, string> }>({ interval: '', cfgs: {} });
  useEffect(() => {
    emaConfigsRef.current = { ...emaConfigsRef.current, ...emaConfigs };
    emaVisibilitiesRef.current = emaVisibilities;
    Object.keys(emasRef.current).forEach(id => applyEmaStyles(id));
    const applied = emaAppliedRef.current;
    if (applied.interval !== interval) {
      emaAppliedRef.current = { interval, cfgs: Object.fromEntries(Object.keys(emasRef.current).map(id => [id, JSON.stringify(emaCfg(id))])) };
      updateEmaData(fullDataRef.current);
      return;
    }
    const bars = emaBars(fullDataRef.current);
    Object.keys(emasRef.current).forEach(id => {
      const json = JSON.stringify(emaCfg(id));
      if (applied.cfgs[id] === json) return;
      applied.cfgs[id] = json;
      refreshEma(id, bars);
    });
  }, [emaConfigs, emaVisibilities, interval]);

  const updateReplayDataRef = useRef(updateReplayData);
  const startReplayAtRef = useRef(startReplayAt);
  startReplayAtRef.current = startReplayAt;
  updateReplayDataRef.current = updateReplayData;

  // Clip EMA and volume data to the replay index during replay mode
  useEffect(() => {
    if (mode !== 'idle' && fullDataRef.current.length > 0 && replayIndex >= 0) {
      updateEmaData(fullDataRef.current);
    } else if (mode === 'idle' && fullDataRef.current.length > 0) {
      // Restore full data when replay stops
      updateEmaData(fullDataRef.current);
    }
  }, [mode, replayIndex]);

  const symbolRef = useRef(symbol);
  symbolRef.current = symbol;
  const intervalRef = useRef(interval);
  intervalRef.current = interval;

  // A symbol or timeframe whose candles never come is recorded (lib/actionWatch), as are the page's
  // uncaught script errors
  useEffect(() => { installErrorWatch(); }, []);
  useEffect(() => {
    const sym = symbol, iv = interval;
    expectEffect(`Opening ${sym} on ${iv}`, () => symbolRef.current !== sym || intervalRef.current !== iv || (fullDataRef.current?.length ?? 0) > 0,
      "no candles after 15 seconds", 15000);
  }, [symbol, interval]);

  // Bar replay trades in its own account, filled at the replay's prices and bar times
  useEffect(() => {
    if (mode === 'active') engine.startReplaySession();
    else if (!engine.inLiveGame() && !engine.keepSession) engine.endReplaySession();   // (a live-market game's session isn't the replay's)
  }, [mode]);
  useEffect(() => () => engine.endReplaySession(), []);
  // (a replay "like the live market" sends its prices as they happen instead, a frame's at a time:
  // tv:replay-ticks)
  useEffect(() => {
    const onTicks = (e: Event) => {
      const ticks = (e as CustomEvent).detail?.ticks;
      if (Array.isArray(ticks) && ticks.length) engine.setReplayQuotes(symbolRef.current, ticks.map((t: any) => ({ price: t.price, time: t.time * 1000 })));
    };
    window.addEventListener("tv:replay-ticks", onTicks);
    return () => window.removeEventListener("tv:replay-ticks", onTicks);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (mode !== 'active' || (window as any).__replayLive) return;
    const bar = fullDataRef.current[replayIndex];
    if (!bar) return;
    const t = (bar.time as number) * 1000;
    // The bar's path: open, the nearer extreme, the farther one, close
    const path = bar.close >= bar.open ? [bar.open, bar.low, bar.high, bar.close] : [bar.open, bar.high, bar.low, bar.close];
    engine.setReplayBar(symbol, path, t);
  }, [mode, replayIndex, symbol]);

  // Update document title dynamically
  useEffect(() => {
    if (lastPriceData) {
      const { price, prevPrice } = lastPriceData;
      // As TradingView's tab: "XAUUSD 3,945.400 ▼ −1.06%" (3 decimals at least, the symbol's own if more)
      const digits = Math.max(3, pricePrecision || 0);
      const formattedPrice = price.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
      const change = price - prevPrice;
      const changePercent = (change / prevPrice) * 100;
      const sign = change >= 0 ? '▲' : '▼';
      const pct = `${change >= 0 ? '+' : '−'}${Math.abs(changePercent).toFixed(2)}%`;
      document.title = `${displaySymbol(symbol)} ${formattedPrice} ${sign} ${pct} | VelorisCharts`;
      
      // The last loaded bar is a quote for paper trading (a newer live quote wins)
      if (mode === 'idle') {
        const bars = fullDataRef.current;
        const lastTime = bars.length ? (bars[bars.length - 1].time as number) * 1000 : Date.now();
        engine.setQuote(symbol, price, lastTime);
      }
      // (alerts are checked by every live price itself, per feed — AlertsContext. Checking the chart's
      // price here too, which follows whichever feed spoke last and starts from the loaded candles'
      // close, made alerts sound before the price got there)
      if (mode === 'idle') {
        // A collab's shared alerts check the chart's live price too
        window.dispatchEvent(new CustomEvent('tv:chart-price', { detail: { symbol, price } }));
      }
    } else {
      document.title = `${displaySymbol(symbol)} | VelorisCharts`;
    }
  }, [symbol, lastPriceData, checkAlerts, mode, pricePrecision]);

  // "Add order on AAPL at 180.00…": the ticket as a limit/stop at that price
  const addOrderAt = (price: number) => {
    if (!engine.getState().connected) { tradingUi.set({ dialog: { kind: 'broker', then: { side: 'buy', symbol } } }); return; }
    const f = Math.pow(10, pricePrecisionRef.current);
    const p = Math.round(price * f) / f;
    openTicket({ symbol, side: 'buy', type: orderTypeAt(symbol, 'buy', p), price: p });
  };
  const addOrderAtRef = useRef(addOrderAt);
  addOrderAtRef.current = addOrderAt;

  // Trading shortcuts at the crosshair price: Alt+Shift+B / Alt+Shift+S project a buy / sell
  // limit or stop there, Shift+T opens the ticket at that price
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (isTypingTarget(t)) return;
      if (e.ctrlKey || e.metaKey || !e.shiftKey) return;
      const price = crosshairPriceRef.current;
      if (price === null || !(price > 0) || mode !== 'idle') return;
      const f = Math.pow(10, pricePrecisionRef.current);
      const p = Math.round(price * f) / f;
      if (e.altKey && (e.code === 'KeyB' || e.code === 'KeyS')) {
        e.preventDefault(); e.stopPropagation();
        const side = e.code === 'KeyB' ? 'buy' : 'sell';
        projectChartOrder(symbolRef.current, side, orderTypeAt(symbolRef.current, side, p), p);
      } else if (!e.altKey && e.code === 'KeyT') {
        e.preventDefault(); e.stopPropagation();
        addOrderAtRef.current(p);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [mode]);

  // Bars the live feed missed (its connection dropped, the computer slept, the tab was asleep) are
  // fetched and put back: before, a gap stayed in the chart until a reload ("the chart drops bits")
  // — and on TwelveData's symbols the candles stopped moving altogether after one. The latest bars
  // from the server, the ones the chart lacks merged in; the view and the drawings stay where they were.
  // The bars were fetched up to a past date (endDateStr), not the newest ones
  const historicRef = useRef(false);
  const backfillRef = useRef({ busy: false, at: 0 });
  const backfillGap = async (why: string) => {
    const st = backfillRef.current;
    if (st.busy || Date.now() - st.at < 15000) return;   // (at most every 15 s)
    st.busy = true; st.at = Date.now();
    const sym = symbolRef.current, iv = intervalRef.current;
    try {
      const got = await fetchStockData(sym, iv);
      if (sym !== symbolRef.current || iv !== intervalRef.current || modeRef.current !== 'idle' || (window as any).__replayActive) return;
      const raw = rawBars();
      const cs = candleSeriesRef.current, ch = chartRef.current;
      if (!raw.length || !got?.length || !cs || !ch) return;
      // Only a real gap: the server's latest bars must reach back to the chart's last one. A chart
      // holding older history (after a replay, or a timeframe switch around an old date) got the newest
      // 5,000 bars glued straight after it — weeks missing, the price scale spread over both, and short
      // timeframes (15 s) squashed flat ("15 seconds doesn't come")
      const firstGot = Math.min(...got.map((b: any) => b.time));
      if (firstGot > raw[raw.length - 1].time) return;
      const have = new Set(raw.map((b: any) => b.time));
      const add = got.filter((b: any) => b.time > raw[0].time && !have.has(b.time) && !weekendBar(sym, b.time));
      if (!add.length) return;
      const oldShown = fullDataRef.current.slice();
      const range = ch.timeScale().getVisibleLogicalRange();
      // (the view keeps its bars: shifted by those added before its left edge, or by all of them at the live edge)
      const atEdge = !!range && range.to >= oldShown.length - 2;
      const leftTime = range ? oldShown[Math.max(0, Math.min(oldShown.length - 1, Math.floor(range.from)))]?.time : undefined;
      const shift = atEdge ? add.length : leftTime === undefined ? 0 : add.filter((b: any) => b.time < leftTime).length;
      fullDataRef.current = [...raw, ...add].sort((a: any, b: any) => a.time - b.time);
      (window as any).__chartFullData = fullDataRef.current; (window as any).__chartDataKey = `${sym}|${iv}`;
      cs.setData(fullDataRef.current);
      if (volumeSeriesRef.current) volumeSeriesRef.current.setData(volumeHistogram(fullDataRef.current, volumeConfigRef.current.upColor, volumeConfigRef.current.downColor));
      updateEmaData(fullDataRef.current);
      if (range && shift) ch.timeScale().setVisibleLogicalRange({ from: range.from + shift, to: range.to + shift });
      const shown = fullDataRef.current;
      setDrawings(prev => remapDrawingPoints(prev, shown, 'DrawingRemap-LiveGap', oldShown));
      console.info('[LiveGap] filled', add.length, 'missing bars', { symbol: sym, interval: iv, why });
    } catch { /* tried again on the next gap */ } finally { st.busy = false; }
  };
  // A chart holding past bars (historicRef) back to the newest ones: the go-to-latest button
  const reloadLatest = async () => {
    const sym = symbolRef.current, iv = intervalRef.current;
    const got = await fetchStockData(sym, iv).catch(() => []);
    const cs = candleSeriesRef.current, ch = chartRef.current;
    if (sym !== symbolRef.current || iv !== intervalRef.current || !got?.length || !cs || !ch || modeRef.current !== 'idle') return;
    const oldShown = fullDataRef.current.slice();
    const data = got.filter((b: any) => !weekendBar(sym, b.time)).sort((a: any, b: any) => a.time - b.time);
    historicRef.current = false;
    fullDataRef.current = data;
    (window as any).__chartFullData = data; (window as any).__chartDataKey = `${sym}|${iv}`;
    cs.setData(data);
    if (volumeSeriesRef.current) volumeSeriesRef.current.setData(volumeHistogram(data, volumeConfigRef.current.upColor, volumeConfigRef.current.downColor));
    updateEmaData(data);
    setDrawings(prev => remapDrawingPoints(prev, data, 'DrawingRemap-Latest', oldShown));
    ch.timeScale().scrollToRealTime();
  };
  const reloadLatestRef = useRef(reloadLatest);
  reloadLatestRef.current = reloadLatest;
  const backfillGapRef = useRef(backfillGap);
  backfillGapRef.current = backfillGap;

  // Back to the chart after a while away (the tab hidden, the computer asleep, the network back): if
  // bars should have come since the last one, fetch them
  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== 'visible' || modeRef.current !== 'idle' || (window as any).__replayActive) return;
      const raw = rawBars();
      if (!raw.length) return;
      const step = getIntervalMs(intervalRef.current) / 1000;
      if (!(step > 0) || step >= 86400) return;
      const next = futureTimes(symbolRef.current, intervalRef.current, raw[raw.length - 1].time, step, 1)[0];
      // (a bar after the next one should have opened by now)
      if (next !== undefined && next + step < Date.now() / 1000) void backfillGapRef.current('back on the page');
    };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('online', check);
    return () => { document.removeEventListener('visibilitychange', check); window.removeEventListener('online', check); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live prices from the paper-trading quote feed move the last candle (or open the next one)
  useEffect(() => {
    const onLive = (e: Event) => {
      const d = (e as CustomEvent).detail;
      // (__replayActive: a replay that has just started, before this listener knows it)
      if (!d || d.symbol !== symbolRef.current || mode !== 'idle' || (window as any).__replayActive || !d.marketOpen) return;
      const bars = rawBars();
      const cs = candleSeriesRef.current;
      // (a chart holding past bars only — loaded around an old date — isn't the live chart: it isn't
      // extended with today's ticks, weeks after its last bar)
      if (!bars.length || !cs || historicRef.current) return;
      const step = getIntervalMs(intervalRef.current) / 1000;
      if (!(step > 0)) return;
      const last = bars[bars.length - 1];
      const t = toChartTime(d.symbol, d.time);
      // A batch of ticks carries its own high / low (and first price, for a bar it opens)
      const hi = Math.max(d.price, typeof d.high === 'number' ? d.high : d.price);
      const lo = Math.min(d.price, typeof d.low === 'number' ? d.low : d.price);
      const vol = (b: any) => (typeof d.ticks === 'number' && typeof b.volume === 'number' ? b.volume + d.ticks : b.volume);
      // (Binance: what takers bought, the real order flow, added up the same way)
      const buy = (b: any) => (typeof d.buy === 'number' && typeof b.buyVolume === 'number' ? { buyVolume: b.buyVolume + d.buy } : {});
      // Our own feed's bars (Vantage) start on its own boundaries (17:00 New York sessions), so the
      // bar a tick belongs to is computed, not stepped
      const start = d.source === 'vantage' ? vantageBarTime(intervalRef.current, d.time, symbolRef.current)
        : d.source === 'binance' ? cryptoBarTime(intervalRef.current, d.time) : null;
      // (45m and the like: the bar before a 4-hour boundary is short, the next starts on it: lib/barBlocks)
      const end = blockBarEnd(intervalRef.current, last.time) ?? last.time + step;
      let bar: any;
      let opened = false;
      if (start !== null ? start === last.time : t >= last.time && t < end) {
        bar = { ...last, high: Math.max(last.high, hi), low: Math.min(last.low, lo), close: d.price, volume: vol(last), ...buy(last) };
        bars[bars.length - 1] = bar;
      } else if (start !== null && start > last.time) {
        // (bars missing between the last one and this: the feed was away — fetched and put back)
        const expected = futureTimes(d.symbol, intervalRef.current, last.time, step, 1)[0];
        if (expected !== undefined && start > expected) void backfillGapRef.current(`${d.source} gap`);
        const open = typeof d.open === 'number' ? d.open : d.price;
        bar = { time: start, open, high: Math.max(open, hi), low: Math.min(open, lo), close: d.price, volume: d.ticks, ...(typeof d.buy === 'number' ? { buyVolume: d.buy } : {}) };
        bars.push(bar);
        opened = true;
      } else if (start === null && step < 86400 && t >= end && t < end + step) {
        bar = { time: end, open: last.close, high: Math.max(last.close, d.price), low: Math.min(last.close, d.price), close: d.price };
        bars.push(bar);
        opened = true;
      } else {
        // (more than a bar since the last one: the missing bars from the server, then the ticks go on)
        if (start === null && step < 86400 && t >= end + step) void backfillGapRef.current('ticks after a gap');
        return;
      }
      if (brickTypeRef.current) {
        fullDataRef.current = bars.slice();
        (window as any).__chartFullData = fullDataRef.current; (window as any).__chartDataKey = `${symbolRef.current}|${intervalRef.current}`;
        try { cs.setData(rawBars()); } catch { return; }
        if (volumeSeriesRef.current) volumeSeriesRef.current.setData(volumeHistogram(fullDataRef.current, volumeConfigRef.current.upColor, volumeConfigRef.current.downColor));
      } else {
        try { cs.update(bar); } catch { return; }
        const vs = volumeSeriesRef.current;
        const vp = vs && typeof bar.volume === 'number'
          ? volumeHistogram([bar], volumeConfigRef.current.upColor, volumeConfigRef.current.downColor)[0] : null;
        if (vs && vp) { try { vs.update(vp); } catch { /* the volume pane is being rebuilt */ } }
      }
      updateEmaData(fullDataRef.current);
      setLastPriceData({ price: d.price, prevPrice: titleBaseClose(bars, symbolRef.current, intervalRef.current) ?? (bars.length > 1 ? bars[bars.length - 2].close : d.price) });
      // Script execution "On realtime bar tick": the strategy recalculates on each real-time update
      // (at most every 1.5 s, one run at a time)
      // (and, whatever that setting, on each bar's close: the new bar opening closes the last one)
      if (opened || (strategyDock.get().onRealtimeTick && Date.now() - realtimeRerunRef.current.last > 1500)) realtimeRerunRef.current.run();
    };
    window.addEventListener('tv:live-price', onLive);
    window.addEventListener('tv:broker-price', onLive);
    return () => { window.removeEventListener('tv:live-price', onLive); window.removeEventListener('tv:broker-price', onLive); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // Open chart settings on a tab
  useEffect(() => {
    const onOpen = (e: Event) => {
      if (gameRules.blocks("settings")) return;   // (switched off in the trading game being played)
      setChartSettingsTab((e as CustomEvent).detail?.tab);
      setShowChartSettings(true);
    };
    // (and closed: the guided tours open it for a step and close it after)
    const onClose = () => setShowChartSettings(false);
    window.addEventListener('tv:open-chart-settings', onOpen);
    window.addEventListener('tv:close-chart-settings', onClose);
    return () => { window.removeEventListener('tv:open-chart-settings', onOpen); window.removeEventListener('tv:close-chart-settings', onClose); };
  }, []);

  // "Draw horizontal line at …" from the price axis "+" menu: a horizontal level from the
  // first loaded bar, spanning the chart
  useEffect(() => {
    const onDraw = (e: Event) => {
      const price = (e as CustomEvent).detail?.price;
      const bars = fullDataRef.current;
      if (typeof price !== 'number' || !bars.length) return;
      const id = `horizontal_ray-${Date.now()}`;
      setDrawings(prev => [...prev, {
        id, type: 'horizontal_ray', visible: true, locked: false, stroke: '#2962ff', strokeWidth: 2,
        points: [{ logical: 0, price, time: bars[0].time }],
      } as any]);
    };
    window.addEventListener('tv:draw-hline', onDraw);
    return () => window.removeEventListener('tv:draw-hline', onDraw);
  }, [setDrawings]);

  useEffect(() => {
    recalcSessionBoxes(fullDataRef.current);
  }, [sessionConfig, sessionVisible]);

  useEffect(() => {
    if (!chartContainerRef.current) return;

    const handleResize = () => {
      if (chartContainerRef.current) {
        const w = chartContainerRef.current.clientWidth;
        const h = chartContainerRef.current.clientHeight;
        setDimensions({ width: w, height: h });
        if (chartRef.current) {
          // As on TradingView, a resize (a side panel shown or hidden, the Pine Editor's split
          // view, the window) keeps the bar spacing and the right edge: candles and drawings stay
          // where they are on screen, and the chart just shows more or fewer bars on the left.
          chartRef.current.applyOptions({ width: w, height: h });
        }
      }
    };

    const w = chartContainerRef.current.clientWidth;
    const h = chartContainerRef.current.clientHeight;
    setDimensions({ width: w, height: h });

    const newChart = createChart(chartContainerRef.current, {
      layout: { background: { type: ColorType.Solid, color: canvasColorsRef.current.background }, textColor: canvasColorsRef.current.text },
      grid: { vertLines: { color: canvasColorsRef.current.gridVert }, horzLines: { color: canvasColorsRef.current.gridHorz } },
      width: w, height: h,
      timeScale: {
        timeVisible: true,
        secondsVisible: false,
        rightOffset: csRef.current.marginRight,
        borderColor: canvasColorsRef.current.lines,
        tickMarkFormatter: (time: any, tickMarkType: TickMarkType) => {
          const ts = typeof time === 'number' ? time : (time?.timestamp ?? 0);
          return formatTickMark(ts, tickMarkType, chartTimezoneRef.current);
        },
      },
      // A drag released while moving keeps the chart gliding, slowing down (as on openmarket.xyz)
      kineticScroll: { mouse: true, touch: true },
      crosshair: {
        mode: 0,
        vertLine: { color: canvasColorsRef.current.crosshair },
        horzLine: { color: canvasColorsRef.current.crosshair }
      },
      localization: {
        timeFormatter: (time: any) => {
          const ts = typeof time === 'number' ? time : (time?.timestamp ?? 0);
          return formatCrosshairTime(ts, chartTimezoneRef.current);
        },
      },
    });

    // The price axis glides to a new range rather than snapping (lib/easedAutoscale). Its next
    // step is asked for by re-sending the last bar unchanged: lightweight-charts recomputes the
    // auto scale on every data update, and nothing else moves
    const priceGlide = easedAutoscale(() => {
      try {
        const d = (candleSeries as any).data?.();
        if (d?.length) rawUpdate(d[d.length - 1]);
      } catch { /* the chart is gone */ }
    });
    // lightweight-charts works out the visible time range for its time-range listeners, and throws
    // ("Value is null") when the visible bars have no times — a moment that comes when a replay
    // cuts the bars a view was just placed on. That threw out of the page (a blank error page);
    // "no range" (null, as the API already returns when there's none) is what it means
    {
      const tsProto = Object.getPrototypeOf(newChart.timeScale());
      if (tsProto && !tsProto.__safeVisibleRange) {
        const orig = tsProto.getVisibleRange;
        tsProto.getVisibleRange = function (this: any) { try { return orig.call(this); } catch { return null; } };
        tsProto.__safeVisibleRange = true;
      }
    }
    const candleSeries = newChart.addSeries(CandlestickSeries, {
      autoscaleInfoProvider: priceGlide.provider,
      upColor: candleColorsRef.current.bodyVisible ? candleColorsRef.current.upColor : 'transparent', 
      downColor: candleColorsRef.current.bodyVisible ? candleColorsRef.current.downColor : 'transparent',
      borderVisible: candleColorsRef.current.borderVisible,
      borderUpColor: candleColorsRef.current.borderVisible ? candleColorsRef.current.borderUpColor : 'transparent',
      borderDownColor: candleColorsRef.current.borderVisible ? candleColorsRef.current.borderDownColor : 'transparent',
      wickVisible: candleColorsRef.current.wickVisible,
      wickUpColor: candleColorsRef.current.wickVisible ? candleColorsRef.current.wickUpColor : 'transparent', 
      wickDownColor: candleColorsRef.current.wickVisible ? candleColorsRef.current.wickDownColor : 'transparent',
    });

    // Symbol → Color bars based on previous close (see recolorCandlesRef)
    const rawUpdate = candleSeries.update.bind(candleSeries);
    {
      const rawSetData = candleSeries.setData.bind(candleSeries);
      const colorOf = (bar: any, prevClose: number | null) => {
        const c = candleColorsRef.current;
        const up = bar.close >= (prevClose ?? bar.open);
        return {
          ...bar,
          color: c.bodyVisible ? (up ? c.upColor : c.downColor) : 'transparent',
          borderColor: c.borderVisible ? (up ? c.borderUpColor : c.borderDownColor) : 'transparent',
          wickColor: c.wickVisible ? (up ? c.wickUpColor : c.wickDownColor) : 'transparent',
        };
      };
      // …and the chart type (lib/chartType): each bar reshaped for the type (chartPrimitives/
      // ChartStyles), the type's extra series (line, area, bars…) given the same bars
      // Weekend candles (Settings → Symbol): Saturday's and Sunday's bars (UTC days) in their own up / down
      // colours, body, border and wick alike (a part switched off stays hidden); premium with live replay
      const weekendOf = (bar: any, prevClose: number | null) => {
        const w = csRef.current.weekendCandles;
        if (!w?.enabled || !hasExtras() || typeof bar.time !== 'number') return null;
        const day = new Date(bar.time * 1000).getUTCDay();
        if (day !== 0 && day !== 6) return null;
        const c = candleColorsRef.current;
        const col = bar.close >= ((csRef.current.colorBarsOnPrevClose ? prevClose : null) ?? bar.open) ? w.upColor : w.downColor;
        return { ...bar, color: c.bodyVisible ? col : 'transparent', borderColor: c.borderVisible ? col : 'transparent', wickColor: c.wickVisible ? col : 'transparent' };
      };
      const candleColor = (b: any, prevClose: number | null) => weekendOf(b, prevClose) ?? (csRef.current.colorBarsOnPrevClose ? colorOf(b, prevClose) : b);
      (candleSeries as any).setData = (input: any[]) => {
        const data = shownOf(input);
        styleRawRef.current = data.slice();
        styleStyledRef.current = styleBars(effectiveTypeRef.current, typeStyleRef.current, data, candleColor);
        // the extra series first, so the two never hold different symbols' bars at once
        styleOverlaySyncRef.current();
        priceGlide.snap();   // new bars: their range at once, not a glide from the old ones
        rawSetData(styleStyledRef.current);
      };
      (candleSeries as any).update = (bar: any, ...rest: any[]) => {
        if (typeof bar.close !== 'number') return (rawUpdate as any)(bar, ...rest);
        const raw = styleRawRef.current, styled = styleStyledRef.current;
        const same = raw.length > 0 && raw[raw.length - 1].time === bar.time;
        if (same) raw[raw.length - 1] = bar; else raw.push(bar);
        const i = raw.length - 1;
        const st = styleBar(effectiveTypeRef.current, typeStyleRef.current, bar, i > 0 ? raw[i - 1] : null, i > 0 ? styled[i - 1] : null, candleColor);
        if (same && styled.length) styled[styled.length - 1] = st; else styled.push(st);
        const res = (rawUpdate as any)(st, ...rest);
        styleOverlayUpdateRef.current(bar);
        return res;
      };
    }

    const replayWatermark = new ReplayWatermark(() => modeRef.current !== 'idle' && csRef.current.watermark.replay);
    newChart.panes()[0].attachPrimitive(replayWatermark);
    replayWatermarkRef.current = replayWatermark;
    // Vertical grid lines carry on to the right of the latest candle (not for brick charts,
    // whose bars have no real times)
    newChart.panes()[0].attachPrimitive(new FutureGrid(() => { const b = fullDataRef.current; return b.length && isBrick(b[b.length - 1]) ? [] : b; }) as any);

    // Clicking a candle selects the price series; a click anywhere else clears it
    const seriesSelection = new SeriesSelection();
    candleSeries.attachPrimitive(seriesSelection as any);
    seriesSelectionRef.current = seriesSelection;
    const execMarks = new ExecutionMarks(() => snapshotHideTradesRef.current);
    candleSeries.attachPrimitive(execMarks as any);
    execMarksRef.current = execMarks;
    const styleLayer = new StyleLayer();
    candleSeries.attachPrimitive(styleLayer as any);
    styleLayerRef.current = styleLayer;
    styleOverlayRef.current = null;
    newChart.subscribeClick((param: any) => {
      if (pickClickRef.current(param)) return;
      const tool = activeToolRef.current;
      if (tool && !['cross', 'dot', 'arrow_cursor', 'demonstration', 'magic'].includes(tool)) return;
      setSeriesSelected(!!param.point && candleAtRef.current(param.point.x, param.point.y) >= 0);
    });

    newChart.timeScale().subscribeVisibleLogicalRangeChange(() => {
      if (updateSessionDOMRef.current) updateSessionDOMRef.current();
    });
    // The zoom as it is now: options().barSpacing stays at what was last set with applyOptions
    // (wheel and pinch zooming don't change it), so it's worked out from the visible bars
    const currentBarSpacing = () => {
      const ts = newChart.timeScale();
      const r = ts.getVisibleLogicalRange();
      const w = ts.width();
      // (the visible logical range spans one bar less than fits: lightweight-charts' leftBorder + 1)
      return r && w > 0 && r.to > r.from ? Math.round((w / (r.to - r.from + 1)) * 1000) / 1000 : ts.options().barSpacing || 6;
    };
    newChart.timeScale().subscribeVisibleTimeRangeChange(() => {
      if (updateSessionDOMRef.current) updateSessionDOMRef.current();

      if (isNavigatingRef.current) return;

      // Notify parent of center timestamp for state persistence
      if (onChartStateChange && fullDataRef.current.length > 0) {
        const ts = newChart.timeScale();
        const range = ts.getVisibleLogicalRange();
        if (range) {
          // The middle bar's time; in the empty space after the last bar, a time that far past it
          // (so a view with room on the right comes back the same), before the first bar the first
          const data = fullDataRef.current;
          const mid = Math.floor((range.from + range.to) / 2);
          const last = data.length - 1;
          const sec = getIntervalMs(intervalRef.current) / 1000;
          const centerTime = mid > last && sec > 0 ? data[last].time + (mid - last) * sec : data[Math.max(0, Math.min(last, mid))].time;
          onChartStateChange(centerTime, currentBarSpacing());
        }
      }
    });

    newChart.subscribeCrosshairMove((param) => {
      if (updateSessionDOMRef.current) updateSessionDOMRef.current();
      try {
        crosshairPriceRef.current = param.point ? (candleSeries.coordinateToPrice(param.point.y) as number | null) : null;
      } catch { crosshairPriceRef.current = null; }
      if (param.time) {
        const data = param.seriesData.get(candleSeries) || null;
        // same bar as before: nothing in the legend changes
        if (hoverStore.get().bar === data && data) return;
        const emas: Record<string, any> = {};
        Object.keys(emasRef.current).forEach(id => {
          emas[id] = param.seriesData.get(emasRef.current[id]) || null;
          const x = emaExtrasRef.current[id];
          if (x) (['ma', 'upper', 'lower'] as const).forEach(k => { const sr = x[k]; if (sr) emas[`${id}:${k}`] = param.seriesData.get(sr) || null; });
        });
        hoverStore.set({ bar: data, emas });
      } else if (hoverStore.get().bar) {
        hoverStore.set({ bar: null, emas: {} });
      }
    });

    const loadData = async () => {
      console.log(`[ChartLoad] Starting loadData. initialTargetTimestamp: ${initialTargetTimestamp}`);
      setIsLoading(true);
      setApiLimitReached(false);
      try {
        let stockData;
        if (initialTargetTimestamp) {
          // Fetch data centered around initialTargetTimestamp
          let halfMs = 2500 * getIntervalMs(interval);
          let fetchEndDateStr = undefined;
          if (halfMs > 0) {
             const targetMs = initialTargetTimestamp * 1000;
             const endTargetMs = targetMs + halfMs;
             // Don't ask for dates in the future
             if (endTargetMs < Date.now()) {
                 const endTargetDate = new Date(endTargetMs);
                 fetchEndDateStr = endTargetDate.toISOString().split('T')[0];
             }
          }
          stockData = await fetchStockData(symbol, interval, fetchEndDateStr);
        } else {
          stockData = await fetchStockData(symbol, interval);
        }
        
      // The symbol or timeframe changed while this first load was on its way (e.g. a backtest
      // session switching 1h → 15m): these bars are the old one's — the switch loads the right
      // ones. Shown anyway, they were taken for the new timeframe's (a session started its replay
      // on 1h bars and the view ended up weeks away)
      if (symbolRef.current !== symbol || intervalRef.current !== interval) return;

      // Deduplicate and sort by time to ensure strictly increasing timestamps
      stockData = stockData.filter((v: any, i: number, a: any[]) => a.findIndex((t: any) => t.time === v.time) === i);
      stockData.sort((a: any, b: any) => (a.time as number) - (b.time as number));

      // Filter out weekends and "dead" bars (identifiable by identical open prices and low volatility)
      // Filter out weekend bars only — keep all trading-session candles regardless of range
      stockData = stockData.filter((d: any) => {
        return !weekendBar(symbolRef.current, d.time);
      });

      const oldInitData = fullDataRef.current; // May be empty on first load, but helps for subsequent remaps
      clearOverlaySeriesData();
      candleSeries.setData(stockData);
      applyPricePrecision(stockData);
      fullDataRef.current = stockData;
      (window as any).__chartFullData = fullDataRef.current; (window as any).__chartDataKey = `${symbol}|${interval}`;

      // Pre-compute higher timeframes from 1m data for instant switching
      if (interval === '1min' && stockData.length > 0) {
        precomputeAllTimeframes(symbol, stockData);
      }
      // Also cache this interval's data in agg cache for future use
      if (AGGREGATABLE_INTERVALS[interval] && stockData.length > 0) {
        setAggCachedData(symbol, interval, stockData);
      }
      
      // Re-map drawings logically based on time to survive timeframe changes
      setDrawings(prevDrawings => remapDrawingPoints(prevDrawings, stockData, 'DrawingRemap-InitLoad', oldInitData));
      
      if (volumeSeriesRef.current) {
        const volData = volumeHistogram(shownOf(stockData), volumeConfigRef.current.upColor, volumeConfigRef.current.downColor);
        volumeSeriesRef.current.setData(volData);
      }
      
      updateEmaData(shownOf(stockData));
      
      if (stockData.length > 1) {
        setLastPriceData({
          price: stockData[stockData.length - 1].close,
          prevPrice: titleBaseClose(stockData, symbolRef.current, intervalRef.current) ?? stockData[stockData.length - 2].close
        });
      }

      if (initialTargetTimestamp && stockData.length > 0) {
        let closestIdx = 0;
        let minDiff = Infinity;
        for (let i = 0; i < stockData.length; i++) {
          const diff = Math.abs(stockData[i].time - initialTargetTimestamp);
          if (diff < minDiff) { minDiff = diff; closestIdx = i; }
        }
        // A middle saved in the empty space after the last bar (see the range subscription)
        const lastBar = stockData[stockData.length - 1];
        const barSec = getIntervalMs(interval) / 1000;
        if (initialTargetTimestamp > lastBar.time && barSec > 0) {
          closestIdx = stockData.length - 1 + Math.min(500, Math.round((initialTargetTimestamp - lastBar.time) / barSec));
        }
        const timeScale = newChart.timeScale();

        let retries = 0;
        const applyPosition = () => {
          const visibleRange = timeScale.getVisibleLogicalRange();
          if (visibleRange && visibleRange.to - visibleRange.from > 0) {
            // The saved zoom as the number of bars across: lightweight-charts applies a new bar
            // spacing only on its next frame, so the range measured now still has the old zoom,
            // and setting the range from it would put that old zoom back
            const width = timeScale.width();
            const halfWidth = initialBarSpacing && width > 0 ? (width / initialBarSpacing - 1) / 2 : (visibleRange.to - visibleRange.from) / 2;
            console.log(`[ChartLoad] Applying position. closestIdx: ${closestIdx}, halfWidth: ${halfWidth}`);
            timeScale.setVisibleLogicalRange({ from: closestIdx - halfWidth, to: closestIdx + halfWidth });
          } else if (retries < 20) {
            retries++;
            console.log(`[ChartLoad] Chart not ready (retries: ${retries}). Waiting...`);
            requestAnimationFrame(applyPosition);
          } else {
            console.log(`[ChartLoad] Chart position timeout. Fallback centering.`);
            timeScale.setVisibleLogicalRange({ from: closestIdx - 50, to: closestIdx + 50 });
          }
        };
        applyPosition();
      }
      } catch (err: any) {
        if (err.message === 'API_LIMIT') onApiLimit(err, () => { if (chartRef.current === newChart) loadData(); });
      } finally {
        setIsLoading(false);
      }
    };
    loadData();

    // Infinite scroll handler
    let isFetchingMore = false;
    newChart.timeScale().subscribeVisibleTimeRangeChange(async (range) => {
      if (!range || isFetchingMore || isNavigatingRef.current || isSwitchingIntervalRef.current) return;
      
      const logicalRange = newChart.timeScale().getVisibleLogicalRange();
      if (!logicalRange || fullDataRef.current.length === 0) return;

      const isScrollingLeft = logicalRange.from < 50;
      const isScrollingRight = logicalRange.to > fullDataRef.current.length - 50;

      // Already at the live edge: there's nothing newer to load. Checked before any state is set —
      // this runs on every pan / zoom frame, and each setState re-rendered the whole chart
      if (!isScrollingLeft && isScrollingRight) {
        const newest = fullDataRef.current[fullDataRef.current.length - 1];
        if (Date.now() / 1000 - newest.time < 35 * 86400) return;
      }
      if (isScrollingLeft || isScrollingRight) {
        isFetchingMore = true;
        setIsLoading(true);
        setApiLimitReached(false);
        try {
          let moreData: any[] = [];
          const interval = intervalRef.current;
          
          if (isScrollingLeft) {
          const oldestBar = rawBars()[0];
          const dateStr = new Date(oldestBar.time * 1000).toISOString().split('T')[0];
          console.log(`[Chart] Infinite scroll (LEFT) triggered. Loading before ${dateStr}`);
          moreData = await fetchStockData(symbolRef.current, interval, dateStr, oldestBar.close);
        } else if (isScrollingRight) {
          const newestBar = rawBars()[rawBars().length - 1];
          const isLiveEdge = Date.now() / 1000 - newestBar.time < 35 * 86400; // Within ~1 month, safe for all intervals
          if (isLiveEdge) {
            isFetchingMore = false;
            setIsLoading(false);
            return;
          }
          const startDateStr = new Date(newestBar.time * 1000).toISOString().split('T')[0];
          
          // Compute future end date to ensure we fetch enough data going forward
          let addMs = 4000 * getIntervalMs(interval);
          
          if (addMs < 3 * 24 * 60 * 60 * 1000 && !interval.includes('day') && !interval.includes('week') && !interval.includes('month')) {
             addMs += 3 * 24 * 60 * 60 * 1000; // guarantee jumping over weekend
          }
          
          const endTimestamp = Math.min(new Date(startDateStr).getTime() + addMs, Date.now());
          const d = new Date(endTimestamp);
          const pad = (n: number) => n.toString().padStart(2, '0');
          const endDateStr = `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`;
          
          console.log(`[Chart] Infinite scroll (RIGHT) triggered. Loading from ${startDateStr} to ${endDateStr}`);
          moreData = await fetchStockData(symbolRef.current, interval, endDateStr, newestBar.close, startDateStr);
        }
        
        if (moreData.length > 0) {
          let gapSeconds = 0;
          if (isScrollingLeft) {
            const currentOldest = rawBars()[0]?.time || 0;
            const newestOfMore = moreData.reduce((max: number, d: any) => Math.max(max, d.time), 0);
            gapSeconds = currentOldest - newestOfMore;
          } else {
            const currentNewest = rawBars()[rawBars().length - 1]?.time || 0;
            const oldestOfMore = moreData.reduce((min: number, d: any) => Math.min(min, d.time), Infinity);
            gapSeconds = oldestOfMore - currentNewest;
          }
          
          // If the gap is > 30 days (on intraday) or > 1 year (on daily), skip merge
          const maxGap = intervalRef.current.includes('day') || intervalRef.current.includes('week') ? 365 * 86400 : 30 * 86400;
          if (gapSeconds > maxGap) {
            console.log(`[Chart] Skipping merge: gap of ${Math.round(gapSeconds / 86400)} days detected`);
            isFetchingMore = false;
            setIsLoading(false);
            return;
          }

          // Merge and strictly deduplicate using a Map for performance and reliability
          const dataMap = new Map<number, any>();
          
          // Add old data first
          moreData.forEach((d: any) => dataMap.set(d.time, d));
          // Add current data (will overwrite if same timestamp exists)
          rawBars().forEach((d: any) => dataMap.set(d.time, d));
          
          let unique = Array.from(dataMap.values());
          unique.sort((a: any, b: any) => (a.time as number) - (b.time as number));
          
          // Filter out weekend bars only — keep all trading-session candles regardless of range
          unique = unique.filter((d: any) => {
            return !weekendBar(symbolRef.current, d.time);
          });
          
          // Calculate shift for drawings
          const oldFirstTime = fullDataRef.current.length > 0 ? fullDataRef.current[0].time : null;
          const shownBefore = fullDataRef.current;
          let shift = 0;
          if (oldFirstTime !== null && !brickTypeRef.current) {
            const newIdx = unique.findIndex(d => d.time === oldFirstTime);
            if (newIdx > 0) shift = newIdx;
          }

          if (shift > 0) {
            console.log(`[Chart] Historical data loaded. Shifting drawings by ${shift}`);
            shiftDrawings(shift);
          }
          
          // Notify the ReplayContext first if active
          if (modeRef.current !== 'idle') {
            updateReplayDataRef.current(shownOf(unique));
          } else {
            // Only update the series directly if NOT in replay mode
            candleSeries.setData(unique);
            if (volumeSeriesRef.current) {
              const volData = volumeHistogram(shownOf(unique), volumeConfigRef.current.upColor, volumeConfigRef.current.downColor);
              volumeSeriesRef.current.setData(volData);
            }
            updateEmaData(shownOf(unique));
          }

          fullDataRef.current = unique;
          (window as any).__chartFullData = fullDataRef.current; (window as any).__chartDataKey = `${symbolRef.current}|${intervalRef.current}`;
          if (brickTypeRef.current) setDrawings((prev: any[]) => remapDrawingPoints(prev, fullDataRef.current, '', shownBefore));
          recalcSessionBoxes(shownOf(unique));
          
          // Update aggregated cache with expanded data for future instant switching
          const currentInterval = intervalRef.current;
          const currentSymbol = symbolRef.current;
          if (AGGREGATABLE_INTERVALS[currentInterval] && unique.length > 0) {
            setAggCachedData(currentSymbol, currentInterval, unique);
          }
        }
        } catch (err: any) {
          if (err.message === 'API_LIMIT') onApiLimit(err);
        } finally {
          setIsLoading(false);
          isFetchingMore = false;
        }
      }
    });

    setChart(newChart);
    chartRef.current = newChart;
    setSeries(candleSeries);
    candleSeriesRef.current = candleSeries;
    (window as any).__chartInstance = newChart;

    // The time axis goes on past the last candle, as TradingView's does: an invisible series of
    // empty bars (times only) after it, on the market's hours (lib/futureTimes), so the axis shows the
    // times and dates ahead and the crosshair a time there. The chart's own last bar, right margin and
    // "scroll to the latest" stay the candles' (empty bars don't count as data). Redone only when the
    // last candle's time changes (a new bar, another timeframe, a replay's step), not on every tick.
    const futureAxis = newChart.addSeries(LineSeries, { visible: false, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
    let futureFrom = NaN, futureKey = '';
    const extendAxis = () => {
      try {
        const last = candleSeries.dataByIndex(Number.MAX_SAFE_INTEGER, MismatchDirection.NearestLeft) as any;
        const key = `${symbolRef.current}|${intervalRef.current}`;
        if (!last || typeof last.time !== 'number') { if (!Number.isNaN(futureFrom)) futureAxis.setData([]); futureFrom = NaN; return; }
        if (last.time === futureFrom && key === futureKey) return;
        futureFrom = last.time; futureKey = key;
        const sec = Math.floor(getIntervalMs(intervalRef.current) / 1000);
        futureAxis.setData(futureTimes(symbolRef.current, intervalRef.current, last.time, sec, 1000).map(time => ({ time: time as any })));
      } catch { /* the chart is going */ }
    };
    candleSeries.subscribeDataChanged(extendAxis);
    (window as any).__chartSeries = candleSeries;

    // Loads a window of history (end date, optionally a start date) into the chart and every
    // series that mirrors it, replacing what was loaded. Returns the bars, or null if none came.
    const pad2 = (n: number) => n.toString().padStart(2, '0');
    const apiDate = (ms: number) => {
      const d = new Date(ms);
      return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:00`;
    };
    const loadWindow = async (endDateStr: string, startDateStr?: string): Promise<any[] | null> => {
      isNavigatingRef.current = true; // Block infinite scroll during navigation
      setIsLoading(true);
      setApiLimitReached(false);
      try {
        let stockData = await fetchStockData(symbolRef.current, intervalRef.current, endDateStr, undefined, startDateStr);
        // Deduplicate, sort, filter
        stockData = stockData.filter((v: any, i: number, a: any[]) => a.findIndex((t: any) => t.time === v.time) === i);
        stockData.sort((a: any, b: any) => (a.time as number) - (b.time as number));
        stockData = stockData.filter((d: any) => {
          return !weekendBar(symbolRef.current, d.time);
        });
        if (stockData.length === 0) return null;

        // IMPORTANT: Update refs BEFORE setData so any synchronous scroll
        // handler events during setData see the new data, not the old data
        fullDataRef.current = stockData;
        (window as any).__chartFullData = fullDataRef.current; (window as any).__chartDataKey = `${symbolRef.current}|${intervalRef.current}`;

        // Cache in agg cache for future instant switching
        const currentInterval = intervalRef.current;
        const currentSymbol = symbolRef.current;
        if (AGGREGATABLE_INTERVALS[currentInterval] && stockData.length > 0) {
          setAggCachedData(currentSymbol, currentInterval, stockData);
        }

        // Now replace the chart data
        clearOverlaySeriesData();
        candleSeries.setData(stockData);
        applyPricePrecision(stockData);
        if (volumeSeriesRef.current) {
          volumeSeriesRef.current.setData(volumeHistogram(shownOf(stockData), volumeConfigRef.current.upColor, volumeConfigRef.current.downColor));
        }
        updateEmaData(shownOf(stockData));

        if (stockData.length > 1) {
          setLastPriceData({
            price: stockData[stockData.length - 1].close,
            prevPrice: titleBaseClose(stockData, symbolRef.current, intervalRef.current) ?? stockData[stockData.length - 2].close
          });
        }
        return stockData;
      } catch (err: any) {
        if (err.message === 'API_LIMIT') onApiLimit(err);
        console.error('[LoadWindow] Failed to fetch historical data:', err);
        return null;
      } finally {
        setIsLoading(false);
        // Release the guard after a tiny delay — just enough to catch synchronous events
        // from setData/setVisibleLogicalRange, but short enough that user scrolling works immediately
        setTimeout(() => { isNavigatingRef.current = false; }, 50);
      }
    };

    // Expose a goToDate function for the GoToModal calendar
    (window as any).__goToDate = async (dateStr: string, timeStr: string) => {
      const targetTimestamp = new Date(`${dateStr}T${timeStr}`).getTime() / 1000;
      const centreOn = (data: any[]) => {
        let closestIdx = 0;
        let minDiff = Infinity;
        for (let i = 0; i < data.length; i++) {
          const diff = Math.abs(data[i].time - targetTimestamp);
          if (diff < minDiff) { minDiff = diff; closestIdx = i; }
        }
        const timeScale = newChart.timeScale();
        const visibleRange = timeScale.getVisibleLogicalRange();
        if (visibleRange) {
          const halfWidth = (visibleRange.to - visibleRange.from) / 2;
          timeScale.setVisibleLogicalRange({ from: closestIdx - halfWidth, to: closestIdx + halfWidth });
        } else {
          timeScale.setVisibleLogicalRange({ from: closestIdx - 50, to: closestIdx + 50 });
        }
      };
      const currentData = fullDataRef.current;
      // Already loaded: just scroll to it
      if (currentData.length > 0 && targetTimestamp >= currentData[0].time && targetTimestamp <= currentData[currentData.length - 1].time) {
        centreOn(currentData);
        return;
      }
      // Outside the loaded range: fetch ~2500 bars either side, so the date sits in the middle
      const halfMs = 2500 * getIntervalMs(intervalRef.current);
      const stockData = await loadWindow(apiDate(Math.min(targetTimestamp * 1000 + halfMs, Date.now())));
      if (!stockData) return;
      centreOn(stockData);
      if (onChartStateChange) onChartStateChange(targetTimestamp, currentBarSpacing());
    };

    // Replay's "Select starting point" (as on TradingView): a date from the dialog, the first bar
    // the provider has, or a random bar anywhere in the history. The chart is cut just before the
    // chosen bar, so it's the first one Play reveals; history outside the loaded range is fetched.
    const replayFrom = async (detail: { kind: 'date' | 'first' | 'random' | 'saved'; date?: string; time?: string; at?: number; visibleBars?: number }) => {
      if (!requireFeature('replay')) return;   // (a subscription that's ended)
      const iv = intervalRef.current;
      const daily = /day|week|month/.test(iv);
      const barMs = getIntervalMs(iv);
      const dateOf = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
      let data: any[] = fullDataRef.current;
      const earliest = detail.kind === 'date' || detail.kind === 'saved' ? null : await getEarliestBarTime(symbolRef.current, iv);
      // "First available" needs the provider's first bar; without it there's nothing true to show
      if (detail.kind === 'first' && earliest === null) { onApiLimit({}); return; }

      // The moment to start from, as chart time (daily bars compare by calendar date)
      let target: number;
      if (detail.kind === 'first') {
        target = earliest ?? (data[0]?.time ?? 0);
      } else if (detail.kind === 'saved') {
        // a replay saved on leaving it: carry on from the bar it was on
        target = detail.at ?? 0;
      } else if (detail.kind === 'random') {
        const lo = earliest ?? (data[0]?.time ?? 0);
        const hi = data.length ? data[data.length - 1].time : Math.floor(Date.now() / 1000);
        target = Math.floor(lo + Math.random() * Math.max(0, hi - lo));
      } else {
        target = daily
          ? Math.floor(new Date(`${detail.date}T00:00:00Z`).getTime() / 1000)
          : Math.floor(new Date(`${detail.date}T${detail.time || '00:00'}`).getTime() / 1000);
      }

      // Make sure the bars around it are loaded
      const inRange = data.length > 0 && target >= data[0].time && target <= data[data.length - 1].time + barMs / 1000;
      if (!inRange) {
        const loaded = detail.kind === 'first'
          ? await loadWindow(apiDate(Math.min(target * 1000 + 4990 * barMs, Date.now())), apiDate(target * 1000))
          : await loadWindow(apiDate(Math.min(target * 1000 + 2500 * barMs, Date.now())));
        // Couldn't fetch that part of history (e.g. the data plan's rate limit): don't start from
        // a wrong bar — the chart stays as it was, with the API-limit notice showing
        if (!loaded) return;
        data = loaded;
      }
      if (data.length === 0) return;

      let startIdx: number;
      if (detail.kind === 'first') {
        startIdx = 0;
      } else if (detail.kind === 'random' || detail.kind === 'saved') {
        // The random moment's own bar (or the saved replay's): the last one at or before it
        let i = data.findIndex((b: any) => b.time > target);
        if (i < 0) i = data.length;
        startIdx = Math.max(0, i - 1);
      } else {
        // The chosen day's bar plays next, so the chart ends on the bar before it
        const firstOnOrAfter = daily
          ? data.findIndex((b: any) => dateOf(b.time) >= (detail.date as string))
          : data.findIndex((b: any) => b.time >= target);
        startIdx = firstOnOrAfter < 0 ? data.length - 1 : Math.max(0, firstOnOrAfter - 1);
      }

      // Keep the bar spacing (or a backtest session's own zoom), with the start bar near the right edge
      const vr = newChart.timeScale().getVisibleLogicalRange();
      const width = detail.visibleBars && detail.visibleBars > 5 ? detail.visibleBars : vr ? Math.max(20, vr.to - vr.from) : 120;
      startReplayAtRef.current(startIdx, data, candleSeries, newChart);
      // Placed on the replay's last bar (the one it starts from), and again once the chart has
      // settled: entering replay resizes the chart and cuts the series, which moved the view by
      // whole weeks (a session left on 14 July opened showing June)
      const place = () => {
        const shown = (candleSeries as any).data?.() || [];
        if (!shown.length || !(window as any).__replayActive) return;   // (set as the replay starts: React's mode follows later)
        const i = shown.length - 1;
        try { newChart.timeScale().setVisibleLogicalRange({ from: i - width * 0.85, to: i + width * 0.15 }); } catch { /* chart removed */ }
      };
      place();
      setTimeout(place, 60);
      setTimeout(place, 300);
    };
    const onReplayStart = (e: Event) => { replayFrom((e as CustomEvent).detail); };
    // How many bars the chart shows across (a backtest session keeps its zoom)
    (window as any).__chartVisibleBars = () => {
      const r = newChart.timeScale().getVisibleLogicalRange();
      return r ? Math.round(r.to - r.from) : null;
    };
    window.addEventListener('tv:replay-start', onReplayStart);

    window.addEventListener("resize", handleResize);

    // Also react to container-size changes that aren't window resizes (e.g. a CSS
    // grid layout change when side panels are hidden/shown) — window never fires
    // "resize" for those, so without this the chart canvas keeps its old dimensions.
    const resizeObserver = new ResizeObserver(() => handleResize());
    resizeObserver.observe(chartContainerRef.current);

    // Scrolling over the price axis stretches/compresses the vertical scale
    // (zooming around the cursor's price), instead of the library's default
    // behavior of zooming the time axis no matter where the wheel event fires.
    const containerEl = chartContainerRef.current;
    const handlePriceAxisWheel = (e: WheelEvent) => {
      if (!containerEl) return;
      const rect = containerEl.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const priceScale = mainPriceScale(newChart);
      const axisWidth = priceScale.width();
      if (axisWidth <= 0 || !onPriceAxis(newChart, x, rect.width)) return;

      // Capture-phase + stopImmediatePropagation: the library binds its own wheel
      // handler (time-axis zoom) directly on an inner canvas, deeper in the DOM than
      // this container. A bubble-phase stop here would run too late — that inner
      // handler already fired on the way up. Intercepting on the way down instead.
      e.preventDefault();
      e.stopImmediatePropagation();

      const visibleRange = priceScale.getVisibleRange();
      if (!visibleRange) return;

      const cursorPrice = candleSeries.coordinateToPrice(y);
      const anchor = cursorPrice !== null ? cursorPrice : (visibleRange.from + visibleRange.to) / 2;

      // Scroll up = zoom in (compress the visible range), scroll down = zoom out (expand it)
      const zoomFactor = Math.pow(e.deltaY < 0 ? 0.9 : 1 / 0.9, wheelSpeed());
      const newFrom = anchor - (anchor - visibleRange.from) * zoomFactor;
      const newTo = anchor + (visibleRange.to - anchor) * zoomFactor;
      if (newTo - newFrom < 1e-9) return;

      priceScale.setAutoScale(false);
      priceScale.setVisibleRange({ from: newFrom, to: newTo });
      setPsAutoScale(false);
      notifyPriceScaleChanged();
    };
    containerEl.addEventListener('wheel', handlePriceAxisWheel, { passive: false, capture: true });
    // Everywhere else over the chart: TradingView's wheel (see chartWheel) instead of the
    // library's (which zooms around the cursor, one fixed step per event)
    const handleChartWheel = (e: WheelEvent) => {
      const rect = containerEl.getBoundingClientRect();
      if (applyChartWheel(newChart, e, e.clientX - rect.left - paneGeometry(newChart).paneLeft)) { e.preventDefault(); e.stopImmediatePropagation(); }
    };
    containerEl.addEventListener('wheel', handleChartWheel, { passive: false, capture: true });
    // Grabbing the chart stops a wheel glide still under way (the drag takes over)
    const stopGlide = () => stopChartGlide(newChart);
    containerEl.addEventListener('pointerdown', stopGlide, true);

    // Clicking and dragging directly on the price axis rescales it live — this is
    // the library's own native gesture, handled entirely internally with no
    // subscribe-to-change API (same constraint as the wheel-zoom case above), so
    // without this Konva-drawn shapes never moved at all until the drag ended,
    // rather than tracking it continuously the way panning the time axis already
    // does via useChartTick's subscribeVisibleLogicalRangeChange.
    let priceAxisDragRaf: number | null = null;
    const stopPriceAxisDragTracking = () => {
      if (priceAxisDragRaf !== null) { cancelAnimationFrame(priceAxisDragRaf); priceAxisDragRaf = null; }
      window.removeEventListener('mouseup', stopPriceAxisDragTracking);
    };
    const handlePriceAxisMouseDown = (e: MouseEvent) => {
      const rect = containerEl.getBoundingClientRect();
      const x = e.clientX - rect.left;
      if (!onPriceAxis(newChart, x, rect.width)) return;

      const tick = () => {
        notifyPriceScaleChanged();
        priceAxisDragRaf = requestAnimationFrame(tick);
      };
      priceAxisDragRaf = requestAnimationFrame(tick);
      window.addEventListener('mouseup', stopPriceAxisDragTracking);
    };
    containerEl.addEventListener('mousedown', handlePriceAxisMouseDown);

    return () => {
      window.removeEventListener('tv:replay-start', onReplayStart);
      window.removeEventListener("resize", handleResize);
      resizeObserver.disconnect();
      containerEl.removeEventListener('wheel', handlePriceAxisWheel, { capture: true });
      containerEl.removeEventListener('wheel', handleChartWheel, { capture: true });
      containerEl.removeEventListener('pointerdown', stopGlide, true);
      stopChartGlide(newChart);
      priceGlide.dispose();
      containerEl.removeEventListener('mousedown', handlePriceAxisMouseDown);
      stopPriceAxisDragTracking();
      newChart.remove();
      // The removed chart's series went with it: forget them, so the next chart rebuilds
      // its indicators instead of feeding (and repainting) dead series ("Object is disposed")
      if (chartRef.current === newChart) chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      emasRef.current = {};
      emaExtrasRef.current = {};
      pineViewRef.current = null;
      setChart(null); setSeries(null);
    };
    // Built once: a theme switch only recolours the chart (the canvas-colours effect applies the
    // new colours to it), so the view, the data and the drawings stay exactly where they are
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resize chart when replay mode changes (container height changes via CSS)
  useEffect(() => {
    if (!chartRef.current || !chartContainerRef.current) return;
    // Small delay to allow the CSS height change to take effect in the DOM
    const timer = setTimeout(() => {
      if (chartContainerRef.current && chartRef.current) {
        const w = chartContainerRef.current.clientWidth;
        const h = chartContainerRef.current.clientHeight;
        let savedRange = null;
        try { savedRange = chartRef.current.timeScale().getVisibleLogicalRange(); } catch { /* ignore */ }
        chartRef.current.applyOptions({ width: w, height: h });
        if (savedRange) {
          try { chartRef.current.timeScale().setVisibleLogicalRange(savedRange); } catch { /* ignore */ }
        }
        setDimensions({ width: w, height: h });
      }
    }, 20);
    return () => clearTimeout(timer);
  }, [mode]);

  const prevIntervalRef = useRef(interval);
  const prevSymbolRef = useRef(symbol);

  useEffect(() => {
    if (series) {
      let cancelled = false;
      const refresh = async () => {
        setIsLoading(true);
        // The interval's full (uncropped) dataset gets set on the series first, with the
        // replay re-crop only applied afterward — that transient uncropped state can itself
        // trigger the infinite-scroll subscription below, which (still thinking replay is
        // idle-safe) merges in more data via the SAME-timeframe "shift by matching bar time"
        // path. That path is meaningless across a timeframe change (old and new bars almost
        // never share a timestamp) and was clobbering the correct re-crop with a stale,
        // wrongly-indexed one. Block infinite-scroll for the duration of this refresh.
        isSwitchingIntervalRef.current = true;
        // Tagged with a run id so that if another switch starts before this one's
        // trailing clear (in the finally block below) fires, that stale clear
        // becomes a no-op instead of dropping the guard mid-way through the
        // newer switch.
        const myRunId = ++refreshRunIdRef.current;
        const prevInterval = prevIntervalRef.current; // Capture old interval before processing
        try {
          let endDateStr: string | undefined = undefined;
          let targetTimestamp: number | null = null;
          // The old view's bar count (kept: the same candle size on the new timeframe, as on
          // TradingView) and, when it showed the newest bar, the gap after it
          let preservedBars: number | null = null;
          let liveEdgeGap: number | null = null;
          // Scales → "Save chart left edge position when changing interval"
          let leftEdgeTime: number | null = null;
          let leftEdgeBars: number | null = null;
          // In a replay: where across the chart its bar was (0 left edge .. 1 right edge)
          let replayAt: number | null = null;
          // Save replay timestamp BEFORE we overwrite fullDataRef
          let savedReplayTime: number | null = null;
          // …the moment the replay had reached, and the bars it had played (for a bar formed part-way)
          let savedReplayEnd: number | null = null;
          let savedPlayed: ReturnType<typeof getPlayed> | null = null;
          // A bottom-bar date range always ends at the newest bar, so it fetches the latest
          // data rather than data centered on the old view
          // (during replay it's just a timeframe change: the replay keeps its date, and the
          // range's "latest bars" view doesn't apply)
          const inReplay = modeRef.current !== 'idle';
          if (inReplay && pendingDateRangeRef.current?.interval === interval) pendingDateRangeRef.current = null;
          const switchingForDateRange = !inReplay && pendingDateRangeRef.current?.interval === interval;

          if (chartRef.current && fullDataRef.current.length > 0 && !switchingForDateRange) {
            // Determine target time: if in replay, use replay time. Otherwise use screen center.
            if (modeRef.current !== 'idle') {
              const rTime = getReplayTime();
              if (rTime) {
                savedReplayTime = rTime; // Save for later use after data swap
                savedReplayEnd = getReplayEnd((d, i) => momentAfter(d, i, symbolRef.current, prevInterval, getIntervalMs(prevInterval) / 1000));
                savedPlayed = getPlayed();
                // (the new bars are fetched around the replay's moment, not its last bar's start: a
                // week's bar starts days before it, and 1-minute bars from there never reached it)
                targetTimestamp = savedReplayEnd ?? rTime;
              }
              // The candle size, and where across the chart the replay's bar sits
              try {
                const vr = chartRef.current.timeScale().getVisibleLogicalRange();
                const shownLast = (((series as any).data?.() as any[]) || []).length - 1;
                if (vr && vr.to > vr.from && shownLast >= 0) {
                  preservedBars = vr.to - vr.from;
                  replayAt = Math.max(0.05, Math.min(1, (shownLast - vr.from) / preservedBars));
                }
              } catch { /* chart removed */ }
            } else {
              const timeScale = chartRef.current.timeScale();
              const visibleRange = timeScale.getVisibleLogicalRange();
              if (visibleRange) {
                // Keep the BAR COUNT (candle size), not the time span: a 1m → 4h switch keeping
                // the span would show a fraction of one huge candle
                const fromIdx = Math.max(0, Math.floor(visibleRange.from));
                const lastIdx = fullDataRef.current.length - 1;
                if (csRef.current.saveLeftEdge && visibleRange.from >= 0) { leftEdgeTime = fullDataRef.current[fromIdx]?.time ?? null; leftEdgeBars = visibleRange.to - visibleRange.from; }
                preservedBars = visibleRange.to - visibleRange.from;
                if (visibleRange.to >= lastIdx) liveEdgeGap = visibleRange.to - lastIdx;
                // (the middle in the space after the newest bar: that bar)
                const centerIdx = Math.max(0, Math.min(lastIdx, Math.round((visibleRange.from + visibleRange.to) / 2)));
                if (lastIdx >= 0) targetTimestamp = fullDataRef.current[centerIdx].time;
              }
            }

            if (targetTimestamp) {
              // We want the target timestamp to be well within the fetched data.
              // When in replay mode, we need most of the data AFTER the replay point
              // so the user can play forward through thousands of bars.
              // When not in replay, we center the data around the view.
              const forwardPaddingBars = modeRef.current !== 'idle' ? 4500 : 500;
              const paddingMs = forwardPaddingBars * getIntervalMs(interval);
              
              // (the newest bar was on screen: the newest bars, or e.g. 1h → 1m would end days
              // back, at the old view's middle plus the padding, with only the live bar after it)
              // (never on a new symbol: the old symbol's scrolled-back view would load the new one's
              // past — e.g. gold weeks ago at an old price — as a historic, non-live chart)
              if (liveEdgeGap === null && prevSymbolRef.current === symbol && Date.now() - (targetTimestamp * 1000) > paddingMs) {
                const fetchEndTimestamp = (targetTimestamp * 1000) + paddingMs;
                const d = new Date(fetchEndTimestamp);
                const pad = (n: number) => n.toString().padStart(2, '0');
                endDateStr = `${d.getUTCFullYear()}-${pad(d.getUTCMonth()+1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`;
              }
              // When close to current time, fetch latest data (no endDate) 
              // but keep targetTimestamp for view positioning
            }
          }
          // Try aggregated cache first for instant switching (no API call)
          let stockData: any[] = [];
          let usedAggCache = false;
          
          // (never for the sketch board: each sketch is new candles)
          if (AGGREGATABLE_INTERVALS[interval] && !isSketch(symbol) && !isGameData(symbol)) {
            const cached = getAggCachedData(symbol, interval);
            // (for a date range, only a cache that reaches the present — within a long weekend)
            const reachesPresent = !!cached?.length && Date.now() / 1000 - cached[cached.length - 1].time < 4 * 86400;
            if (cached && cached.length > 0 && (!switchingForDateRange || reachesPresent)) {
              console.log(`[AggCache] HIT for ${symbol}/${interval} (${cached.length} bars) — instant switch!`);
              stockData = cached;
              usedAggCache = true;
            }
          }
          
          if (!usedAggCache) {
            stockData = await fetchStockData(symbol, interval, endDateStr);
          }
          historicRef.current = !!endDateStr && !usedAggCache;

          // A newer symbol/interval switch started while this fetch was in flight —
          // discard this stale response instead of letting it clobber the current view
          // (this is what caused the chart to occasionally "rewind" after rapid switches).
          if (cancelled) return;

          if (stockData.length === 0) return; // Don't clear chart if fetch failed silently

          // A replay's date must be in the new timeframe's bars (with some before it), or the
          // replay would start from whichever bar the batch happens to begin with. When the batch
          // (fewer bars than asked for) doesn't reach back to it, fetch one window placed so the
          // date sits ~300 bars from its start.
          // (the replay's moment, not its last bar's start: a week's bar starts days before it)
          const replayAnchor = savedReplayEnd ?? savedReplayTime;
          if (replayAnchor && modeRef.current !== 'idle' && stockData.length) {
            stockData.sort((a: any, b: any) => a.time - b.time);
            if (stockData[0].time > replayAnchor) {
              const barSec = getIntervalMs(interval) / 1000;
              const endT = Math.min(replayAnchor + Math.max(50, stockData.length - 300) * barSec, Math.floor(Date.now() / 1000));
              const d = new Date(endT * 1000);
              const pad = (n: number) => n.toString().padStart(2, '0');
              try {
                const around = await fetchStockData(symbol, interval, `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`);
                if (cancelled) return;
                const sorted = [...around].sort((a: any, b: any) => a.time - b.time);
                if (sorted.length && sorted[0].time <= replayAnchor) stockData = sorted;
              } catch { /* keep the batch we have */ }
            }
          }

          // Filter out weekends
          stockData = stockData.filter((d: any) => {
            return !weekendBar(symbolRef.current, d.time);
          });

          clearOverlaySeriesData();
          series.setData(stockData);
          applyPricePrecision(stockData);
          if (volumeSeriesRef.current) {
            const volData = volumeHistogram(shownOf(stockData), volumeConfigRef.current.upColor, volumeConfigRef.current.downColor);
            volumeSeriesRef.current.setData(volData);
          }
          const oldStockData = fullDataRef.current; // Save before overwriting
          fullDataRef.current = stockData;
          (window as any).__chartFullData = fullDataRef.current; (window as any).__chartDataKey = `${symbolRef.current}|${intervalRef.current}`;
          pineRerunOnLoadRef.current();
          
          // Cache this interval's data in agg cache for future use
          if (AGGREGATABLE_INTERVALS[interval] && stockData.length > 0) {
            setAggCachedData(symbol, interval, stockData);
          }
          
          // Re-map drawings logically based on time to survive timeframe changes
          setDrawings(prevDrawings => remapDrawingPoints(prevDrawings, stockData, 'DrawingRemap-IntervalChange', oldStockData));

          recalcSessionBoxes(shownOf(stockData));
          updateEmaData(shownOf(stockData));

          if (stockData.length > 1) {
            setLastPriceData({
              price: stockData[stockData.length - 1].close,
              prevPrice: titleBaseClose(stockData, symbolRef.current, intervalRef.current) ?? stockData[stockData.length - 2].close
            });
          }

          const pendingRange = pendingDateRangeRef.current;
          if (pendingRange && pendingRange.interval === interval) {
            // Switched here by a bottom-bar date range: show that span instead of the old view
            pendingDateRangeRef.current = null;
            showDateRange(pendingRange.span, stockData);
          } else if (targetTimestamp && chartRef.current) {
            let closestIdx = 0;
            let minDiff = Infinity;
            for (let i = 0; i < stockData.length; i++) {
              const diff = Math.abs(stockData[i].time - targetTimestamp);
              if (diff < minDiff) { minDiff = diff; closestIdx = i; }
            }
            // As many bars across as before (the same candle size); fallback ~80
            const halfBars = preservedBars && preservedBars > 0 ? preservedBars / 2 : 40;
            let from = closestIdx - halfBars;
            let to = closestIdx + halfBars;
            // The newest bar was on screen: the new timeframe's newest bars, with the same gap after
            if (liveEdgeGap !== null) {
              to = stockData.length - 1 + liveEdgeGap;
              from = to - halfBars * 2;
            }
            // Centering on the old view's middle can push most of the window past the newest
            // bar (e.g. 1h → 15m near the live edge), leaving an empty chart — so stop the
            // window at the last bar plus a small right margin, keeping its width.
            if (leftEdgeTime !== null && leftEdgeBars !== null) {
              // keep the left edge's time where it was, and the bar spacing
              let li = stockData.findIndex((b: any) => b.time >= leftEdgeTime!);
              if (li < 0) li = stockData.length - 1;
              from = li; to = li + leftEdgeBars;
            }
            const maxTo = stockData.length - 1 + Math.max(5, liveEdgeGap ?? 0);
            if (to > maxTo) { from -= to - maxTo; to = maxTo; }
            // (always some bars on screen: the window never starts past the newest bar)
            if (from > stockData.length - 10) { const w = Math.max(20, to - from); to = stockData.length - 1 + 5; from = to - w; }
            chartRef.current.timeScale().setVisibleLogicalRange({ from, to });
          }
          // A new symbol: price autoscale back on, as on TradingView — the old symbol's fixed price
          // range (gold's 2,600 for EURUSD's 1.08) left the candles off screen until Reset view
          if (prevSymbolRef.current !== symbol) {
            prevSymbolRef.current = symbol;
            try { mainPriceScale(chartRef.current!).applyOptions({ autoScale: true }); setPsAutoScale(true); notifyPriceScaleChanged(); } catch { /* chart removed */ }
          }

          // If interval changes, preserve active replay by mapping the time
          // Use savedReplayTime (captured BEFORE data swap) instead of getReplayTime()
          // which would read stale index from the now-replaced dataset
          if (modeRef.current !== 'idle') {
            if (savedReplayTime && stockData.length > 0) {
              // The new timeframe's bars that had fully passed by the replay's moment, by when each
              // really starts and ends (lib/barSpan: a bar ends when the next starts, if that's
              // sooner — 45-minute bars restart every 4 hours; gold's daily bars start the evening
              // before their date). Lower → higher, the bar the replay is part-way through shows as
              // far as it had formed, built from the bars played (TradingView's forming candle)
              const sym = symbolRef.current;
              const oldSec = getIntervalMs(prevInterval) / 1000;
              const newSec = getIntervalMs(interval) / 1000;
              const knownEnd = savedReplayEnd ?? savedReplayTime + oldSec;
              let closestIdx = 0;
              for (let i = 0; i < stockData.length; i++) {
                if (barEnd(stockData, i, sym, interval, newSec) <= knownEnd) closestIdx = i;
                else break; // sorted by time, no need to keep looking
              }
              let ahead: { asOf: number; bar: any } | null = null;
              const nextBar = stockData[closestIdx + 1];
              const nextStart = nextBar ? barStart(sym, interval, nextBar.time) : Infinity;
              if (nextBar && nextStart < knownEnd && !(window as any).__replayLive) {
                const played: any[] = savedPlayed?.bars || [];
                const oldStart = (b: any) => barStart(sym, prevInterval, b.time);
                let first = played.findIndex((b: any) => oldStart(b) >= nextStart);
                const parts: any[] = first < 0 ? [] : played.slice(first).filter((b: any) => oldStart(b) < knownEnd);
                const was = savedPlayed?.ahead?.bar;
                if (was && oldStart(was) >= nextStart && oldStart(was) < knownEnd && !parts.some((b: any) => b.time === was.time)) parts.push(was);
                if (first < 0 && parts.length) first = played.length;
                let bar: any = null;
                // (only when no bar played straddles its start: a coarser timeframe can't show its first part)
                const straddles = first > 0 && barEnd(played, first - 1, sym, prevInterval, oldSec) > nextStart;
                // (…or the bars loaded don't reach back to its start: a week from 1-minute bars)
                const unreached = first === 0 && played.length > 0 && oldStart(played[0]) > nextStart;
                let from: any[] = parts.length && !straddles && !unreached ? parts : [];
                // (none played to build it from — e.g. 1h → 45m, whose bar began inside an hour played:
                // finer bars up to the moment, from the server)
                if (!from.length) {
                  const span = knownEnd - nextStart;
                  const fine = span <= 3 * 86400 ? '1min' : span <= 16 * 86400 ? '5min' : '1h';
                  const fineSec = getIntervalMs(fine) / 1000;
                  const d = new Date(knownEnd * 1000);
                  const pad = (n: number) => n.toString().padStart(2, '0');
                  try {
                    const got = await fetchStockData(sym, fine, `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`);
                    if (cancelled) return;
                    const sorted = [...got].sort((a: any, b: any) => a.time - b.time);
                    // (only if they reach back to its start)
                    if (sorted.length && barStart(sym, fine, sorted[0].time) <= nextStart) {
                      from = sorted.filter((b: any, i: number) => barStart(sym, fine, b.time) >= nextStart && barEnd(sorted, i, sym, fine, fineSec) <= knownEnd);
                    }
                  } catch { /* no forming bar then */ }
                }
                if (from.length) {
                  bar = { time: nextBar.time, open: from[0].open, high: -Infinity, low: Infinity, close: from[from.length - 1].close };
                  for (const b of from) { bar.high = Math.max(bar.high, b.high); bar.low = Math.min(bar.low, b.low); }
                }
                ahead = { asOf: knownEnd, bar };
              }
              // (the subscription ran out during the replay: it ends, with the full chart back)
              if (featureLocked('replay')) { stopReplay(stockData); requireFeature('replay'); }
              else {
                startReplayAt(closestIdx, stockData, candleSeriesRef.current, chartRef.current, { continuing: true, ahead });
                // Cutting the bars back to the replay's keeps the old distance from the last bar
                // (thousands of bars on the full data), which parked the view at the far left:
                // place it again, the candle size and the replay bar's spot as before
                if (preservedBars && preservedBars > 0) {
                  const w = preservedBars, f = replayAt ?? 0.85, ch = chartRef.current;
                  const place = () => { try { ch?.timeScale().setVisibleLogicalRange({ from: closestIdx - f * w, to: closestIdx + (1 - f) * w }); } catch { /* chart removed */ } };
                  place(); requestAnimationFrame(place);
                }
              }
            } else {
              stopReplay(stockData);
            }
          }
        } catch (err: any) {
          if (err.message === 'API_LIMIT') onApiLimit(err, () => { if (!cancelled) refresh(); });
        } finally {
          if (!cancelled) {
            setIsLoading(false);
            prevIntervalRef.current = interval; // Update previous interval after processing
          }
          // lightweight-charts can dispatch the visible-range-change notification for
          // the setData() calls above on a later tick than this function's own await
          // chain — clearing the guard synchronously here left a gap where it could
          // still slip through. Give it a moment to settle first, matching how
          // isNavigatingRef is released elsewhere in this file. Only clear if no
          // newer switch has started in the meantime (see myRunId above).
          setTimeout(() => {
            if (refreshRunIdRef.current === myRunId) isSwitchingIntervalRef.current = false;
          }, 100);
        }
      };
      refresh();
      return () => { cancelled = true; };
    }
  }, [interval, series, symbol, isSketch(symbol) ? sketchVersion : 0]);

  // Keyboard shortcuts for replay
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if (mode === 'idle') return;
      if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
      if (e.code === 'ArrowLeft') { e.preventDefault(); stepBack(); }
      if (e.code === 'ArrowRight') { e.preventDefault(); stepForward(); }
      if (e.code === 'Escape') { stopReplay(); }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [mode, togglePlay, stepBack, stepForward, stopReplay]);

  // General chart navigation — Arrow keys pan by a bar, Ctrl+Arrow pans further,
  // Ctrl+Up/Down zooms in/out. Only outside replay, which already owns Left/Right for stepping.
  useEffect(() => {
    const handleNavKey = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      if (mode !== 'idle') return;
      if (!chartRef.current) return;
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) return;

      const ts = chartRef.current.timeScale();
      const range = ts.getVisibleLogicalRange();
      if (!range) return;
      const width = range.to - range.from;

      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        const step = (e.ctrlKey || e.metaKey) ? Math.max(1, width * 0.5) : 1;
        const delta = e.code === 'ArrowLeft' ? -step : step;
        e.preventDefault();
        ts.setVisibleLogicalRange({ from: range.from + delta, to: range.to + delta });
        return;
      }

      if ((e.ctrlKey || e.metaKey) && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) {
        e.preventDefault();
        const factor = e.code === 'ArrowUp' ? 0.9 : 1 / 0.9; // Up = zoom in, Down = zoom out
        const center = (range.from + range.to) / 2;
        const newWidth = width * factor;
        ts.setVisibleLogicalRange({ from: center - newWidth / 2, to: center + newWidth / 2 });
      }
    };
    window.addEventListener('keydown', handleNavKey);
    return () => window.removeEventListener('keydown', handleNavKey);
  }, [mode]);

  // ── Mouse handlers for the select-mode overlay ──────────────────────────────
  // The select-mode overlay sits above the chart (for the scissors line), so the mouse wheel
  // never reached it: hand each wheel event to the chart (zoom / pan, or the price axis's
  // zoom over the scale), then move the split line to the bar now under the cursor
  useEffect(() => {
    const el = overlayRef.current;
    if (mode !== 'selecting' || !el) return;
    const onWheel = (e: WheelEvent) => {
      const target = chartContainerRef.current;
      if (!target) return;
      e.preventDefault();
      target.dispatchEvent(new WheelEvent('wheel', {
        bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY,
        deltaX: e.deltaX, deltaY: e.deltaY, deltaZ: e.deltaZ, deltaMode: e.deltaMode,
        ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey,
      }));
      const { clientX, clientY } = e;
      requestAnimationFrame(() => handleOverlayMouseMoveRef.current?.({ clientX, clientY, currentTarget: el } as any));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [mode]);
  const handleOverlayMouseMoveRef = useRef<((e: any) => void) | null>(null);

  const handleOverlayMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (modeRef.current !== 'selecting') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const pl = paneGeometry(chartRef.current).paneLeft;
    const x = e.clientX - rect.left - pl;

    // Magnetic snap: jump the split-line to the exact center of the nearest bar,
    // the same horizontal snap-to-candle behavior drawing tools like Fibonacci
    // already apply, instead of following the raw mouse pixel.
    if (chartRef.current && fullDataRef.current.length > 0) {
      const logical = chartRef.current.timeScale().coordinateToLogical(x);
      if (logical !== null) {
        const idx = Math.max(0, Math.min(fullDataRef.current.length - 1, Math.round(logical)));
        // Snaps to the middle of the bar under the cursor (its wick), as on TradingView; a click
        // cuts that bar and everything after it
        const snappedX = chartRef.current.timeScale().logicalToCoordinate(idx as any);
        setVLineX((snappedX !== null ? snappedX : x) + pl);
        setVLineTime(fullDataRef.current[idx].time);
        return;
      }
    }
    setVLineX(x + pl);
  }, []);
  handleOverlayMouseMoveRef.current = handleOverlayMouseMove;

  const handleOverlayMouseLeave = useCallback(() => {
    setVLineX(null);
    setVLineTime(null);
  }, []);

  const handleOverlayClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if (modeRef.current !== 'selecting') return;
    if (!chartRef.current || fullDataRef.current.length === 0) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - paneGeometry(chartRef.current).paneLeft;
    // Convert pixel X to logical index
    const logical = chartRef.current.timeScale().coordinateToLogical(x);
    if (logical === null) return;
    // Find closest data index
    const idx = Math.max(0, Math.min(fullDataRef.current.length - 1, Math.round(logical)));
    // The clicked bar is cut too: the replay shows the bars before it and plays it next
    startReplayAt(Math.max(0, idx - 1), fullDataRef.current, candleSeriesRef.current, chartRef.current);
    setVLineX(null);
  }, [startReplayAt]);

  const isSelectMode = mode === 'selecting';
  const isActive = mode === 'active';

  useEffect(() => {
    // Zoom Out goes back one zoom-in (the ranges the Zoom In tool recorded); with none left
    // it fits the whole chart
    const handleZoomOut = () => {
      if (!chartRef.current) return;
      const stack: any[] = (window as any).__zoomStack || [];
      const prev = stack.pop();
      if (prev) chartRef.current.timeScale().setVisibleLogicalRange(prev);
      else chartRef.current.timeScale().fitContent();
      mainPriceScale(chartRef.current).applyOptions({ autoScale: true });
      notifyPriceScaleChanged();
      window.dispatchEvent(new CustomEvent('tv:zoom-depth', { detail: stack.length }));
    };
    window.addEventListener('tv-zoom-out', handleZoomOut);
    return () => window.removeEventListener('tv-zoom-out', handleZoomOut);
  }, []);

  // ── Chart type: the extra series a type is drawn with (or that carries its price label), on
  // the main series' price scale; the type's style from Settings → Symbol (chartSettings.series) ──
  const typeStyle = styleOf(cs.series, effectiveType);
  typeStyleRef.current = typeStyle;
  brickKeyRef.current = brickType ? `${brickType}|${JSON.stringify(brickParams)}` : null;
  const typeStyleKey = JSON.stringify(typeStyle);
  styleOverlaySyncRef.current = () => {
    const o = styleOverlayRef.current;
    if (!o) return;
    const raw = styleRawRef.current, st = typeStyleRef.current;
    try { o.api.setData(raw.map((b: any, i: number) => overlayPoint(o.type, st, b, i > 0 ? raw[i - 1] : null))); } catch { /* bars mid-swap */ }
    styleLabelColorRef.current();
  };
  styleOverlayUpdateRef.current = (bar: any) => {
    const o = styleOverlayRef.current;
    if (!o) return;
    const raw = styleRawRef.current;
    try { o.api.update(overlayPoint(o.type, typeStyleRef.current, bar, raw.length > 1 ? raw[raw.length - 2] : null)); } catch { /* older than the last */ }
    styleLabelColorRef.current();
  };
  // a label-only extra series takes the last bar's colour
  const styleLabelColorRef = useRef<() => void>(() => {});
  styleLabelColorRef.current = () => {
    const o = styleOverlayRef.current;
    if (!o || o.kind !== 'label') return;
    const raw = styleRawRef.current, last = raw[raw.length - 1];
    if (!last) return;
    o.api.applyOptions({ color: labelColor(o.type, typeStyleRef.current, last, raw[raw.length - 2]) });
  };
  const lastBrickTypeRef = useRef<ChartType | null>(null);
  useEffect(() => quietChartUpdates(() => {
    if (!chart || !series) return;
    const type = effectiveType, st = typeStyle, kind = overlayKind(type, st);
    styleLayerRef.current?.setType(type, st);
    // the extra series (a new one when the type or its kind changes)
    if (styleOverlayRef.current && (styleOverlayRef.current.type !== type || styleOverlayRef.current.kind !== kind)) {
      try { chart.removeSeries(styleOverlayRef.current.api); } catch { /* already gone */ }
      styleOverlayRef.current = null;
    }
    if (kind && !styleOverlayRef.current) {
      const Ctor: any = kind === 'bar' ? BarSeries : kind === 'area' ? AreaSeries : kind === 'baseline' ? BaselineSeries : LineSeries;
      const api = chart.addSeries(Ctor, { priceScaleId: mainScaleSide(chart), priceFormat: series.options().priceFormat } as any);
      styleOverlayRef.current = { type, kind, api };
    }
    styleOverlayRef.current?.api.applyOptions(overlayOptions(type, st));
    const sr = candleSeriesRef.current as any;
    const raw = rawBars();
    if (sr && raw.length && barsRef.current.builtWith !== brickKeyRef.current) {
      // the shown bars change (a built type, or its inputs): build them, place everything on them again
      const before = fullDataRef.current;
      fullDataRef.current = raw;
      (window as any).__chartFullData = fullDataRef.current; (window as any).__chartDataKey = `${symbolRef.current}|${intervalRef.current}`;
      sr.setData(raw);
      if (volumeSeriesRef.current) volumeSeriesRef.current.setData(volumeHistogram(fullDataRef.current, volumeConfigRef.current.upColor, volumeConfigRef.current.downColor));
      updateEmaData(fullDataRef.current);
      recalcSessionBoxes(fullDataRef.current);
      setDrawings((prev: any[]) => remapDrawingPoints(prev, fullDataRef.current, '', before));
      if (lastBrickTypeRef.current !== brickType) {
        // Point & figure's X / O columns need room: wider bars, as on TradingView
        chart.timeScale().applyOptions({ rightOffset: csRef.current.marginRight, barSpacing: brickType === 'pnf' ? 14 : DEFAULT_BAR_SPACING });
        chart.timeScale().scrollToRealTime();
      }
    } else if (sr && styleRawRef.current.length) sr.setData(styleRawRef.current);   // re-style the bars on the chart
    lastBrickTypeRef.current = brickType;
    notifyPriceScaleChanged();
  }), [chart, series, effectiveType, typeStyleKey]);
  // the main series' own look per type: its candles, or transparent with the extra series
  // carrying the price label and line (Heikin Ashi with real prices keeps its candles)
  useEffect(() => quietChartUpdates(() => {
    const sr = candleSeriesRef.current;
    if (!sr || sr !== series) return;
    const o = styleOverlayRef.current;
    const candles = {
      upColor: candleColors.bodyVisible ? candleColors.upColor : 'transparent', downColor: candleColors.bodyVisible ? candleColors.downColor : 'transparent',
      borderUpColor: candleColors.borderVisible ? candleColors.borderUpColor : 'transparent', borderDownColor: candleColors.borderVisible ? candleColors.borderDownColor : 'transparent',
      wickUpColor: candleColors.wickVisible ? candleColors.wickUpColor : 'transparent', wickDownColor: candleColors.wickVisible ? candleColors.wickDownColor : 'transparent',
    };
    if (!o) { sr.applyOptions({ ...candles, lastValueVisible: cs.symbolValue, priceLineVisible: cs.symbolLine }); return; }
    const clear = 'transparent';
    if (effectiveType === 'ha') sr.applyOptions({ ...candles, lastValueVisible: false, priceLineVisible: false });
    else sr.applyOptions({ upColor: clear, downColor: clear, borderUpColor: clear, borderDownColor: clear, wickUpColor: clear, wickDownColor: clear, lastValueVisible: false, priceLineVisible: false });
    o.api.applyOptions({ lastValueVisible: cs.symbolValue, priceLineVisible: cs.symbolLine, visible: mainVisible, priceScaleId: mainScaleSide(chart) });
  }), [series, chart, effectiveType, typeStyleKey, cs, candleColors, lastPriceData, mainVisible, scaleSide]);
  // Volume footprint for crypto (premium with live replay): Binance's real trades per price row on each
  // candle (chartPrimitives/Footprint); the candles stay under it
  useEffect(() => {
    if (!series || chartTypeState !== 'volFootprint') return;
    const fp = new Footprint(() => symbolRef.current, () => fullDataRef.current, hasExtras);
    try { series.attachPrimitive(fp as any); } catch { return; }
    return () => { try { series.detachPrimitive(fp as any); } catch { /* chart gone */ } };
  }, [series, chartTypeState]);
  // Baseline: the base level sits at its percentage of the visible prices, so it follows scrolling / zooming
  useEffect(() => {
    if (!chart || effectiveType !== 'baseline') return;
    const level = (typeStyle.level ?? 50) / 100;
    let raf = 0;
    const place = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const o = styleOverlayRef.current;
        if (!o || o.type !== 'baseline') return;
        const vr = mainPriceScale(chart).getVisibleRange();
        if (!vr) return;
        const base = vr.from + (vr.to - vr.from) * level;
        o.api.applyOptions({ baseValue: { type: 'price', price: base } });
        if (o.baseLine) o.api.removePriceLine(o.baseLine);
        o.baseLine = o.api.createPriceLine({ price: base, color: '#8C8C8C', lineWidth: 1, lineStyle: 2, axisLabelVisible: false });
      });
    };
    place();
    chart.timeScale().subscribeVisibleLogicalRangeChange(place);
    window.addEventListener('tv-price-scale-changed', place);
    return () => { cancelAnimationFrame(raf); chart.timeScale().unsubscribeVisibleLogicalRangeChange(place); window.removeEventListener('tv-price-scale-changed', place); };
  }, [chart, effectiveType, typeStyleKey]);

  // ── Object tree and Data window (lib/chartObjects): the symbol's series, the indicators and a
  // Pine script, with the legend's own visibility / settings / remove handlers ─────────────
  const objectActionsRef = useRef<Record<string, { toggle: () => void; settings?: () => void; remove?: () => void }>>({});
  const mainTitle = `${symbol.replace('/', '')}${symbolInfo.exchange ? ` · ${symbolInfo.exchange}` : ''}, ${legendIntervalLabel(interval)}`;
  const treeObjects: ChartObject[] = [];
  const addObject = (id: string, kind: ChartObject['kind'], title: string, fullName: string, visible: boolean, a: { toggle: () => void; settings?: () => void; remove?: () => void }) => {
    objectActionsRef.current[id] = a;
    treeObjects.push({
      id, kind, title, fullName, visible,
      toggleVisible: () => objectActionsRef.current[id]?.toggle(),
      openSettings: a.settings && (() => objectActionsRef.current[id]?.settings?.()),
      remove: a.remove && (() => objectActionsRef.current[id]?.remove?.()),
    });
  };
  addObject('main', 'main', mainTitle, symbol, mainVisible, {
    toggle: () => setMainVisible(v => !v),
    settings: () => { setChartSettingsTab('symbol'); setShowChartSettings(true); },
  });
  for (const ind of activeIndicators || []) {
    const remove = () => onRemoveIndicator?.(ind.id);
    // (an indicator's eye saves `visible` on it, so it's still off after a reload)
    const shownVol = volumeVisible && ind.visible !== false, shownSession = sessionVisible && ind.visible !== false;
    if (ind.name === 'Volume') addObject(ind.id, 'indicator', 'Vol', 'Volume', shownVol, { toggle: () => { setVolumeVisible(true); onUpdateIndicator?.(ind.id, { visible: !shownVol }); }, settings: () => setShowVolumeSettings(true), remove });
    else if (ind.name === 'Moving Average Exponential') {
      const cfg = normalizeEma(emaConfigs[ind.id] ?? ind.config ?? savedEmaDefaults());
      const on = (emaVisibilities[ind.id] ?? true) && ind.visible !== false;
      const vis = on && emaVisibleOnInterval(cfg, interval);
      addObject(ind.id, 'indicator', `EMA (${emaInputsText(cfg).split(' ').join(', ')})`, 'Moving Average Exponential', vis, {
        toggle: () => { setEmaVisibilities(prev => ({ ...prev, [ind.id]: true })); onUpdateIndicator?.(ind.id, { visible: !on }); }, settings: () => setShowEmaSettingsFor(ind.id), remove,
      });
    } else if (ind.name === 'FXN - Asian Session Range') addObject(ind.id, 'indicator', ind.name, ind.name, shownSession, { toggle: () => { setSessionVisible(true); onUpdateIndicator?.(ind.id, { visible: !shownSession }); }, settings: () => setSessionSettingsOpen(true), remove });
    else if (isPineIndicator(ind.name)) {
      const inst = pineIndicators.instances.find(i => i.id === ind.id);
      const title = inst ? (inst.inputsText.length ? `${inst.title} (${inst.inputsText.join(', ')})` : inst.title) : ind.name;
      addObject(ind.id, 'indicator', title, ind.name, ind.visible !== false, { toggle: () => onUpdateIndicator?.(ind.id, { visible: ind.visible === false }), settings: () => pineIndicators.setSettingsFor(ind.id), remove });
    }
  }
  if (pineLegend) addObject('pine', strategyReport ? 'strategy' : 'indicator', pineLegend.inputs.length ? `${pineLegend.name} (${pineLegend.inputs.join(', ')})` : pineLegend.name, pineLegend.name, pineVisible, {
    toggle: togglePineVisible, settings: () => setShowPineSettings(true), remove: removePineScript,
  });
  // The Data window: the hovered bar (or the last one), its change, and each indicator's values
  const dataWindowRef = useRef<() => DataWindowData | null>(() => null);
  dataWindowRef.current = () => {
    const bars = fullDataRef.current;
    if (!bars.length) return null;
    const h = hoverStore.get();
    const hoverIdx = h.bar ? barIndexAtTime(bars, h.bar.time as number) : -1;
    const idx = hoverIdx >= 0 ? hoverIdx : bars.length - 1;
    const bar = bars[idx], prev = idx > 0 ? bars[idx - 1] : null;
    const fmt = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: pricePrecision, maximumFractionDigits: pricePrecision });
    const signed = (v: number, text: string) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${text}`;
    const change = (from: number, to: number) => {
      const d = to - from, pct = from ? (d / from) * 100 : 0;
      return { value: `${signed(d, fmt(Math.abs(d)))} (${signed(pct, Math.abs(pct).toFixed(2))}%)`, color: d >= 0 ? candleColors.upColor : candleColors.downColor };
    };
    const barColor = bar.close >= bar.open ? candleColors.upColor : candleColors.downColor;
    const [date, time] = formatCrosshairTime(bar.time, chartTimezone).split('  ');
    const sections: DataWindowSection[] = [];
    const mainRows: DataWindowRow[] = [
      { label: 'Open', value: fmt(bar.open), color: barColor }, { label: 'High', value: fmt(bar.high), color: barColor },
      { label: 'Low', value: fmt(bar.low), color: barColor }, { label: 'Close', value: fmt(bar.close), color: barColor },
    ];
    if (prev) mainRows.push({ label: 'Change', ...change(prev.close, bar.close) });
    const pdc = previousDayClose(bars, idx, interval);
    if (pdc != null) mainRows.push({ label: 'Last day change', ...change(pdc, bar.close) });
    sections.push({ id: 'main', kind: 'main', title: [symbol.replace('/', ''), legendIntervalLabel(interval), symbolInfo.exchange].filter(Boolean).join(' · '), rows: mainRows });
    for (const o of treeObjects) {
      if (o.kind === 'main') continue;
      const ind = (activeIndicators || []).find(i => i.id === o.id);
      let rows: DataWindowRow[] = [];
      if (ind?.name === 'Volume') rows = [{ label: 'Volume', value: o.visible && (bar as any).volume != null ? formatVolume((bar as any).volume) : '∅', color: barColor }];
      else if (ind?.name === 'Moving Average Exponential') {
        const cfg = normalizeEma(emaConfigs[ind.id] ?? ind.config ?? savedEmaDefaults());
        const prec = cfg.precision === 'Default' ? pricePrecision : Number(cfg.precision);
        const v = (key: string, sr: any) => { const pt = hoverIdx >= 0 ? h.emas[key] : lastSeriesPoint(sr); return o.visible && pt && typeof pt.value === 'number' ? pt.value.toLocaleString('en-US', { minimumFractionDigits: prec, maximumFractionDigits: prec }) : '∅'; };
        const x = emaExtrasRef.current[ind.id];
        rows = [{ label: 'EMA', value: v(ind.id, emasRef.current[ind.id]), color: cfg.color }];
        if (x?.ma) rows.push({ label: 'Smoothing', value: v(`${ind.id}:ma`, x.ma), color: cfg.maPlot.color });
        if (x?.upper) rows.push({ label: 'Upper', value: v(`${ind.id}:upper`, x.upper), color: cfg.upperPlot.color });
        if (x?.lower) rows.push({ label: 'Lower', value: v(`${ind.id}:lower`, x.lower), color: cfg.lowerPlot.color });
      } else if (o.id === 'pine' && pineLegend) {
        rows = pineLegend.plots.map((pl: any) => ({ label: pl.title, value: o.visible && pl.lastValue != null ? fmt(pl.lastValue) : '∅', color: pl.color }));
      }
      sections.push({ id: o.id, kind: o.kind, title: o.title, rows });
    }
    return { date, time: time ?? null, sections };
  };
  useEffect(() => {
    const cur = chartObjects.get();
    if (!sameObjects(cur.objects, treeObjects) || cur.hover !== hoverStore) {
      chartObjects.set({ objects: treeObjects, hover: hoverStore, dataWindow: () => dataWindowRef.current() });
    }
  });
  useEffect(() => () => chartObjects.set({ objects: [], hover: null, dataWindow: null }), []);
  // The symbol's own series can be hidden from the Object tree
  useEffect(() => {
    try { candleSeriesRef.current?.applyOptions({ visible: mainVisible }); } catch { /* not created yet */ }
  }, [mainVisible, chart]);

  return (
    <div
      className="tv-chart-root"
      style={{ position: "relative", width: "100%", height: "100%" }}
      onDoubleClick={(e) => {
        // a candle's double-click opens Settings on its Symbol tab, as TradingView's does
        // only on the chart itself (a drawing over the candle has its own double-click)
        if (!(e.target as HTMLElement).closest?.('.tv-lightweight-charts')) return;
        const rect = e.currentTarget.getBoundingClientRect();
        if (candleAt(e.clientX - rect.left - paneGeometry(chartRef.current).paneLeft, e.clientY - rect.top) < 0) return;
        setChartSettingsTab('symbol');
        setShowChartSettings(true);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        if (!chartRef.current || !candleSeriesRef.current) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - rect.left - paneGeometry(chartRef.current).paneLeft;
        const y = e.clientY - rect.top;
        const price = candleSeriesRef.current.coordinateToPrice(y as any);
        const logical = chartRef.current.timeScale().coordinateToLogical(x as any);
        const bars = fullDataRef.current;
        const idx = logical === null ? -1 : Math.max(0, Math.min(bars.length - 1, Math.round(logical)));
        const onCandle = !!(e.target as HTMLElement).closest?.('.tv-lightweight-charts') && candleAt(x, y) >= 0;
        if (onCandle) setSeriesSelected(true);
        setContextMenu({ x, y, clientX: e.clientX, clientY: e.clientY, price, time: idx >= 0 && bars[idx] ? bars[idx].time : null, visible: true, onCandle });
      }}
    >
      {/* Watermark - bottom left like TradingView */}
      <div style={{
        position: "absolute", bottom: "32px", left: 12 + leftScaleW,
        fontSize: "13px", fontWeight: 600, letterSpacing: "-0.3px",
        color: theme === "dark" ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)",
        pointerEvents: "none", zIndex: 1,
        display: "flex", alignItems: "center", gap: "4px"
      }}>
        <svg width="18" height="18" viewBox="0 0 36 36" fill="currentColor">
          <path d="M18 4L4 32h28L18 4zm0 8l8 16H10l8-16z"/>
        </svg>
        VelorisCharts
      </div>

      {/* Legend (the status line), as on TradingView: logo, title, market status and the bar's
          values; the buy/sell buttons; then a row per indicator, which the arrow at the end
          folds away. What it shows follows Chart settings → Status line. Kept clear of the
          price axis; on a narrow chart the values wrap. */}
      <HoverScope store={hoverStore} render={({ bar: hoveredBarData, emas: hoveredEmasData }) => {
        const sl = statusLineSettings;
        const bars = fullDataRef.current;
        const hoverIdx = hoveredBarData ? barIndexAtTime(bars, hoveredBarData.time as number) : -1;
        // (in a replay: its last bar, not the latest loaded one, which is in the replay's future)
        const idx = hoverIdx >= 0 ? hoverIdx : mode !== 'idle' && replayIndex >= 0 ? Math.min(replayIndex, bars.length - 1) : bars.length - 1;
        const bar = idx >= 0 ? bars[idx] : null;
        const prev = idx > 0 ? bars[idx - 1] : null;
        const upColor = candleColors.upColor, downColor = candleColors.downColor;
        const fmt = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: pricePrecision, maximumFractionDigits: pricePrecision });
        // TradingView writes changes with a true minus sign
        const signed = (v: number, text: string) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${text}`;
        const changeText = (from: number, to: number) => {
          const d = to - from;
          const pct = from ? (d / from) * 100 : 0;
          return { text: `${signed(d, fmt(Math.abs(d)))} (${signed(pct, Math.abs(pct).toFixed(2))}%)`, color: d >= 0 ? upColor : downColor };
        };
        const barColor = bar ? (bar.close >= bar.open ? upColor : downColor) : undefined;
        const barChange = bar && prev ? changeText(prev.close, bar.close) : null;
        const dayChange = bar && sl.lastDayChange ? (() => {
          const prevDayClose = previousDayClose(bars, idx, interval);
          return prevDayClose != null ? changeText(prevDayClose, bar.close) : null;
        })() : null;

        const description = symbolInfo.description;
        const main = sl.titleMode === "Ticker" || !description ? displaySymbol(symbol)
          : sl.titleMode === "Ticker and description" ? `${displaySymbol(symbol)} · ${description}` : description;
        const titleText = [main, legendIntervalLabel(interval), symbolInfo.exchange].filter(Boolean).join(" · ");
        const marketOpen = marketOpenNow(symbolInfo);
        // TradingView's status-line background is the chart's own background colour (so it only
        // shows where candles or drawings pass behind the text), not the UI panel colour
        const legendBg = (on: boolean, pct: number) => on ? `color-mix(in srgb, ${canvasColors.background} ${pct}%, transparent)` : "transparent";
        const mainBg = legendBg(sl.background, sl.backgroundOpacity);
        const indicatorBg = legendBg(sl.indBackground, sl.indBackgroundOpacity);

        const rows: React.ReactNode[] = [];
        // A script in its own pane (overlay=false) has its legend at the top of that pane
        const pinePaneTop = pineViewRef.current?.paneTop();
        if (pineLegend) rows.push(
          <div key="pine" style={pinePaneTop ? { position: "absolute", top: pinePaneTop - 2, left: 0 } : undefined}>
          <PineScriptLegendRow
            name={pineLegend.name}
            inputs={pineLegend.inputs}
            plots={pineLegend.plots}
            status={statusLineSettings}
            background={indicatorBg}
            format={fmt}
            isVisible={pineVisible}
            onToggleVisibility={togglePineVisible}
            onOpenSettings={() => setShowPineSettings(true)}
            onOpenCode={() => !lastPineRunRef.current?.compiled && window.dispatchEvent(new CustomEvent("tv:open-pine-editor", {
              detail: { code: lastPineRunRef.current?.code, scriptName: lastPineRunRef.current?.scriptName, language: lastPineRunRef.current?.language },
            }))}
            onRemove={removePineScript}
          />
          </div>
        );
        // Pine-based indicators: overlay ones in this list, pane ones at the top of their pane
        pineIndicators.instances.forEach(inst => rows.push(
          <div key={`pi-${inst.id}`} style={!inst.overlay && inst.paneTop ? { position: "absolute", top: inst.paneTop - 2, left: 0 } : undefined}>
            <PineScriptLegendRow
              name={inst.error ? `${inst.title} — ${inst.error}` : inst.title}
              inputs={inst.inputsText}
              plots={inst.plots}
              status={statusLineSettings}
              background={indicatorBg}
              format={inst.overlay ? fmt : (v: number) => v.toFixed(2)}
              isVisible={inst.visible}
              onToggleVisibility={() => onUpdateIndicator?.(inst.id, { visible: !inst.visible })}
              onOpenSettings={() => pineIndicators.setSettingsFor(inst.id)}
              onRemove={() => onRemoveIndicator?.(inst.id)}
            />
          </div>
        ));
        activeIndicators?.forEach(ind => {
          if (ind.name === "Volume") {
            rows.push(
              <IndicatorRow
                key={ind.id}
                name="Vol" fullName="Volume" args=""
                values={[{ text: formatVolume(bar?.volume), color: barColor }]}
                status={statusLineSettings} background={indicatorBg}
                isVisible={volumeVisible && ind.visible !== false}
                onToggleVisibility={() => { const on = !(volumeVisible && ind.visible !== false); setVolumeVisible(true); onUpdateIndicator?.(ind.id, { visible: on }); }}
                onOpenSettings={() => setShowVolumeSettings(true)}
                onRemove={() => onRemoveIndicator?.(ind.id)}
              />
            );
          } else if (ind.name === "Moving Average Exponential") {
            const cfg = normalizeEma(emaConfigs[ind.id] ?? ind.config ?? savedEmaDefaults());
            // (shown: on in the indicator list, which is saved, and not switched off on this chart)
            const isVis = (emaVisibilities[ind.id] ?? true) && ind.visible !== false;
            const prec = cfg.precision === "Default" ? pricePrecision : Number(cfg.precision);
            const fmtE = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: prec, maximumFractionDigits: prec });
            const val = (key: string, sr: any, color: string) => {
              const point = hoverIdx >= 0 ? hoveredEmasData[key] : lastSeriesPoint(sr);
              return { text: point && typeof point.value === "number" ? fmtE(point.value) : "∅", color };
            };
            const x = emaExtrasRef.current[ind.id];
            const values = !cfg.valuesInStatusLine ? [] : [
              ...(cfg.plotVisible ? [val(ind.id, emasRef.current[ind.id], cfg.color)] : []),
              ...(x?.ma && cfg.maPlot.visible ? [val(`${ind.id}:ma`, x.ma, cfg.maPlot.color)] : []),
              ...(x?.upper && cfg.upperPlot.visible ? [val(`${ind.id}:upper`, x.upper, cfg.upperPlot.color)] : []),
              ...(x?.lower && cfg.lowerPlot.visible ? [val(`${ind.id}:lower`, x.lower, cfg.lowerPlot.color)] : []),
            ];
            rows.push(
              <IndicatorRow
                key={ind.id}
                name="EMA" fullName="Moving Average Exponential" args={cfg.inputsInStatusLine ? emaInputsText(cfg) : ""}
                values={values}
                status={statusLineSettings} background={indicatorBg}
                isVisible={isVis && emaVisibleOnInterval(cfg, interval)}
                onToggleVisibility={() => { setEmaVisibilities(prev => ({ ...prev, [ind.id]: true })); onUpdateIndicator?.(ind.id, { visible: !isVis }); }}
                onOpenSettings={() => setShowEmaSettingsFor(ind.id)}
                onRemove={() => onRemoveIndicator?.(ind.id)}
              />
            );
          } else if (ind.name === "FXN - Asian Session Range") {
            rows.push(
              <IndicatorRow
                key={ind.id}
                name="FXN - Asian Session Range" fullName="FXN - Asian Session Range" args="" values={[]}
                status={statusLineSettings} background={indicatorBg}
                isVisible={sessionVisible && ind.visible !== false}
                onToggleVisibility={() => { const on = !(sessionVisible && ind.visible !== false); setSessionVisible(true); onUpdateIndicator?.(ind.id, { visible: on }); }}
                onOpenSettings={() => setSessionSettingsOpen(true)}
                onRemove={() => onRemoveIndicator?.(ind.id)}
              />
            );
          }
        });

        return (
          <div style={{ position: "absolute", top: "6px", left: 9 + leftScaleW, maxWidth: "calc(100% - 90px)", zIndex: 11, display: "flex", flexDirection: "column", alignItems: "flex-start", pointerEvents: "none", color: canvasColors.text, ["--tv-legend-args" as any]: `color-mix(in srgb, ${canvasColors.text} 65%, transparent)` }}>
            {/* Title line */}
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "0 8px", minHeight: "22px" }}>
              {(sl.logo || sl.title) && (
                <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", padding: "0 4px", margin: "0 -4px", borderRadius: "4px", background: mainBg }}>
                  {sl.logo && <SymbolAvatar symbol={symbol} size={18} />}
                  {sl.title && <span style={{ fontSize: "16px", lineHeight: "22px", whiteSpace: "nowrap" }}>{titleText}</span>}
                </div>
              )}
              {sl.marketStatus && marketOpen === false && (
                <Tip text="Market closed">
                  <span aria-label="Market closed" style={{ pointerEvents: "auto", display: "inline-flex", alignItems: "center", justifyContent: "center", height: "22px", minWidth: "26px", padding: "0 6px", borderRadius: "11px", background: "rgba(0, 0, 0, 0.08)" }}>
                    <svg width="10" height="4" viewBox="0 0 10 4" aria-hidden><rect width="10" height="4" rx="2" fill="currentColor" opacity="0.75" /></svg>
                  </span>
                </Tip>
              )}
              {bar && (sl.chartValues || sl.barChange || sl.volume || sl.lastDayChange) && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0 8px", fontSize: "14px", lineHeight: "22px", padding: "0 4px", margin: "0 -4px", borderRadius: "4px", background: mainBg }}>
                  {sl.chartValues && ([["O", bar.open], ["H", bar.high], ["L", bar.low], ["C", bar.close]] as [string, number][]).map(([k, v]) => (
                    <span key={k} style={{ whiteSpace: "nowrap" }}>{k}<span style={{ color: barColor }}>{fmt(v)}</span></span>
                  ))}
                  {sl.barChange && barChange && <span style={{ color: barChange.color, whiteSpace: "nowrap" }}>{barChange.text}</span>}
                  {sl.volume && <span style={{ whiteSpace: "nowrap" }}>Vol <span style={{ color: barColor }}>{formatVolume(bar.volume)}</span></span>}
                  {dayChange && <span style={{ color: dayChange.color, whiteSpace: "nowrap" }}>{dayChange.text}</span>}
                </div>
              )}
            </div>

            {/* Buy / Sell buttons (Settings → Trading → Buy/sell buttons): the live bid and ask,
                outlined until a broker is connected and filled after, like TradingView's */}
            {tradingSettings.buySellButtons && (() => {
              const lastBar = bars.length > 0 ? bars[bars.length - 1] : null;
              const live = quoteOf(tradingState, symbol);
              if (!live && !lastBar) return null;
              const { bid, ask } = live ? { bid: live.bid, ask: live.ask } : simulatedQuote(lastBar!.close, pricePrecision);
              const connected = tradingState.connected;
              // At 3+ decimals the last (fractional pip) digit is set small, as on TradingView
              const pip = (str: string) => pricePrecision >= 3 ? { main: str.slice(0, -1), sup: str.slice(-1) } : { main: str, sup: "" };
              const spreadTicks = Math.round((ask - bid) * Math.pow(10, pricePrecision));
              const button = (side: "sell" | "buy") => {
                const parts = pip(fmt(side === "sell" ? bid : ask));
                const color = side === "sell" ? "#f23645" : "var(--tv-trade-buy, #2962ff)";
                const hover = side === "sell" ? "#d5303e" : "var(--tv-trade-buy-hover, #1e53e5)";
                const idleBg = "var(--tv-color-pane-bg)";
                return (
                  <Tip key={side} text={<span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>{side === "sell" ? "Sell Market" : "Buy Market"}<span style={{ width: 1, height: 14, background: "rgba(255,255,255,0.3)" }} /><Kbd>Shift</Kbd><Kbd>{side === "sell" ? "S" : "B"}</Kbd></span>} placement="bottom">
                    <button
                      className="tv-buy-sell-btn"
                      aria-label={side === "sell" ? "Sell" : "Buy"}
                      style={{
                        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "1px",
                        padding: "0 10px", borderRadius: "6px", border: `1px solid ${color}`,
                        background: connected ? color : idleBg, color: connected ? "#ffffff" : color,
                        pointerEvents: "auto", cursor: "pointer", minWidth: "78px", height: "34px", fontFamily: "inherit",
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = connected ? hover : (side === "sell" ? "rgba(242, 54, 69, 0.08)" : "rgba(41, 98, 255, 0.08)"); }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = connected ? color : idleBg; }}
                      onClick={() => onOpenOrderPanel?.(side)}
                    >
                      <span style={{ fontSize: "14px", fontWeight: 700, display: "flex", alignItems: "flex-start", lineHeight: "15px" }}>
                        {parts.main}
                        {parts.sup && <span style={{ fontSize: "10px", lineHeight: "10px", marginLeft: "1px" }}>{parts.sup}</span>}
                      </span>
                      <span style={{ fontSize: "11px", fontWeight: 700, lineHeight: "12px" }}>{side === "sell" ? "SELL" : "BUY"}</span>
                    </button>
                  </Tip>
                );
              };
              return (
                <div style={{ display: "flex", alignItems: "center", gap: "8px", margin: "2px 0 6px" }}>
                  {button("sell")}
                  <span style={{ fontSize: "11px", minWidth: 10, textAlign: "center" }}>{spreadTicks}</span>
                  {button("buy")}
                </div>
              );
            })()}

            {/* Indicator rows */}
            {legendExpanded && rows}

            {rows.length > 0 && (
              <Tip text={legendExpanded ? "Hide indicator legend" : "Show indicator legend"}>
                <button
                  type="button"
                  aria-label={legendExpanded ? "Hide indicator legend" : "Show indicator legend"}
                  onClick={() => setLegendExpanded(v => !v)}
                  className="tv-legend-btn"
                  style={{ pointerEvents: "auto", height: "22px", minWidth: "22px", padding: legendExpanded ? 0 : "0 6px", gap: "4px", marginTop: "1px", fontSize: "13px" }}
                >
                  <svg width="10" height="6" viewBox="0 0 10 6" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden>
                    <path d={legendExpanded ? "M1 5l4-4 4 4" : "M1 1l4 4 4-4"} />
                  </svg>
                  {!legendExpanded && <span>{rows.length}</span>}
                </button>
              </Tip>
            )}
          </div>
        );
      }} />

      {showVolumeSettings && (
        <VolumeSettingsModal onClose={() => setShowVolumeSettings(false)} theme={theme} config={volumeConfig} onChangeConfig={setVolumeConfig} />
      )}

      {showEmaSettingsFor && (
        <EmaSettingsModal 
          onClose={() => setShowEmaSettingsFor(null)} 
          theme={theme} 
          config={normalizeEma(emaConfigs[showEmaSettingsFor] ?? savedEmaDefaults())}
          onChangeConfig={(newConfig) => applyEmaConfig(showEmaSettingsFor, newConfig)}
        />
      )}


      {/* Chart canvas */}
      <div 
        ref={chartContainerRef} 
        style={{ 
          position: "relative",
          width: "100%", 
          height: mode !== 'idle' ? "calc(100% - 38px)" : "100%", 
          zIndex: 1,
          ...canvasBgStyle,
        }} 
        data-bg-image={bgImageOn ? "on" : undefined}
      />

      {/* Order flow tools for crypto (premium with live replay): Delta, CVD, speed of tape, big trades,
          icebergs, cluster statistics, smart tape, pressure (orderflow/OrderFlowTools) */}
      {/* TradingView's pane buttons: move up / down, delete, collapse, maximize, manage (PaneControls) */}
      {chart && (() => {
        const { scaleW: psW, side } = paneGeometry(chart);
        return <PaneControls chart={chart} host={chartContainerRef.current} dark={theme === "dark"} visibility={cs.paneButtons} scaleW={psW} scaleSide={side === "left" ? "left" : "right"}
          onDelete={i => {
            const panes = chart.panes();
            let top = 0; for (let k = 0; k < i; k++) top += panes[k].getHeight() + 1;
            const near = (t?: number) => t != null && Math.abs(t - top) <= 2;
            let any = false;
            pineIndicators.instances.forEach(inst => { if (!inst.overlay && near(inst.paneTop)) { onRemoveIndicator?.(inst.id); any = true; } });
            if (near(pineViewRef.current?.paneTop())) { removePineScript(); any = true; }
            // (anything else in the pane, the order flow panes say: its owner lets go of it)
            window.dispatchEvent(new CustomEvent("tv:pane-delete", { detail: { pane: panes[i] } }));
            if (!any) setTimeout(() => { try { const j = chart.panes().indexOf(panes[i]); if (j > 0) chart.removePane(j); } catch { /* gone */ } }, 0);
          }} />;
      })()}
      {/* NSE option chain on NIFTY 50 / BANKNIFTY / FINNIFTY charts (OptionChainPanel) */}
      <OptionChainPanel symbol={symbol} dark={theme === "dark"} />
      {/* TradingView's news flash at the live candle (LiveNewsMarker) */}
      {/* Book beside a moved / resized Long / Short that places orders (drawing/PositionBookButtons) */}
      <PositionBookButtons chart={chart} series={series} />
      <LiveNewsMarker chart={chart} symbol={symbol} bars={orderFlowBars} dark={theme === "dark"} />
      <OrderFlowTools chart={chart} series={series} symbol={symbol} barSec={cryptoInterval(interval)?.secs ?? 0} bars={orderFlowBars} dark={theme === "dark"} />

      {/* Settings → Scales: the currency label at the top of the price scale and the A (auto)
          / L (logarithmic) buttons at its bottom — shown on hover, always or never */}
      {chart && dimensions.width > 0 && (() => {
        const { scaleW: psW, side } = paneGeometry(chart);
        const atAxis = side === 'left' ? { left: 0 } : { right: 0 };
        const axisH = (() => { try { return chart.timeScale().height(); } catch { return 26; } })();
        if (!psW) return null;
        const cls = (v: string) => (v === 'Always visible' ? '' : 'tv-hover-reveal');
        const currency = (symbolInfo as any).currency || (symbol.includes('/') ? symbol.split('/')[1] : 'USD');
        const btn = (label: string, title: string, on: boolean, onClick: () => void) => (
          <button type="button" aria-label={title} aria-pressed={on} onClick={onClick}
            style={{ width: 18, height: 18, padding: 0, border: 'none', borderRadius: 3, fontSize: 11, lineHeight: '18px', cursor: 'pointer', fontFamily: 'inherit',
              background: on ? cs.text : 'transparent', color: on ? cs.background : cs.text }}>{label}</button>
        );
        return (<>
          {cs.currencyUnit !== 'Always invisible' && (
            <div className={cls(cs.currencyUnit)} aria-label="Currency and unit" style={{ position: 'absolute', top: 4, ...atAxis, width: psW, textAlign: 'center', fontSize: 11, color: cs.text, pointerEvents: 'none', zIndex: 6 }}>{currency}</div>
          )}
          {cs.scaleModes !== 'Always invisible' && (
            <div className={cls(cs.scaleModes)} style={{ position: 'absolute', ...atAxis, bottom: axisH + 4 + (mode !== 'idle' ? 38 : 0), width: psW, display: 'flex', justifyContent: 'center', gap: 4, zIndex: 6 }}>
              {btn('A', 'Auto (fits data to screen)', psAutoScale, () => setPsAutoScale(!psAutoScale))}
              {btn('L', 'Logarithmic scale', psMode === PriceScaleMode.Logarithmic, () => setPsMode(psMode === PriceScaleMode.Logarithmic ? PriceScaleMode.Normal : PriceScaleMode.Logarithmic))}
            </div>
          )}
        </>);
      })()}
      <style>{`.tv-chart-root .tv-hover-reveal{opacity:0;transition:opacity .15s}.tv-chart-root:hover .tv-hover-reveal{opacity:1}`}</style>

      {/* The clicked execution arrow's fills: "1 Sell" and a row per fill, "qty @ price  date" */}
      {execCard && chart && (() => {
        const m = execMarksRef.current?.mark(execCard);
        const g = m && execMarksRef.current?.geometry(m);
        if (!m || !g) return null;
        const { paneLeft } = paneGeometry(chart);
        const dark = theme === 'dark';
        const color = m.side === 'buy' ? '#2962ff' : '#f23645';
        const tz = (window as any).__chartTimezone;
        const when = (ms: number) => {
          const o: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false };
          try { if (tz && tz !== 'exchange') o.timeZone = tz; return new Date(ms).toLocaleString('en-US', o); } catch { return new Date(ms).toLocaleString('en-US', { ...o, timeZone: undefined }); }
        };
        const top = Math.min(g.tip, g.tail) - 8;
        const left = Math.min(g.x + paneLeft + 20, Math.max(0, dimensions.width - 300));
        return (
          <div role="dialog" aria-label={`${m.side === 'buy' ? 'Buy' : 'Sell'} executions`} data-exec-card={m.key}
            onMouseDown={e => e.stopPropagation()}
            style={{ position: 'absolute', left, top: Math.max(4, Math.min(top, dimensions.height - 120)), minWidth: 260, zIndex: 75, borderRadius: 6, overflow: 'hidden',
              background: dark ? '#0f0f0f' : '#ffffff', color: dark ? '#dbdbdb' : '#131722', boxShadow: '0 2px 12px rgba(0,0,0,0.3)', borderLeft: `4px solid ${color}`, padding: '14px 18px 14px 16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <span style={{ minWidth: 20, height: 20, padding: '0 5px', borderRadius: 10, background: color, color: '#fff', fontSize: 12, fontWeight: 600, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>{m.fills.length}</span>
              <span style={{ fontSize: 18, fontWeight: 600 }}>{m.side === 'buy' ? 'Buy' : 'Sell'}</span>
            </div>
            <table style={{ borderCollapse: 'collapse', fontSize: 13 }}>
              <tbody>
                {m.fills.map((f, i) => (
                  <tr key={i}>
                    <td style={{ padding: '2px 8px 2px 4px' }}>{formatQty(f.qty)}</td>
                    <td style={{ padding: '2px 8px 2px 0' }}>@</td>
                    <td style={{ padding: '2px 26px 2px 0', fontVariantNumeric: 'tabular-nums' }}>{f.price.toFixed(pricePrecision)}</td>
                    <td style={{ padding: '2px 0', color: dark ? '#787b86' : '#9598a1', whiteSpace: 'nowrap' }}>{when(f.time)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })()}

      {/* The last price and the countdown to bar close in one solid box, as on TradingView: it covers
          the chart's own last-price label. On the price scale only the cursor's label is above it (z 72);
          the drawings' labels (AxisHighlights, z 11) and the positions' / orders' tags (TradingOverlay,
          z 70) are under it */}
      {activeTool === 'demonstration' && !demoHintClosed && (
        <div data-name="demonstration-hint" role="status" style={{
          position: "absolute", left: "50%", bottom: 44, transform: "translateX(-50%)", zIndex: 60,
          background: "#2962FF", color: "#fff", fontSize: 13, lineHeight: "18px", borderRadius: 6,
          padding: "11px 34px 11px 16px", boxShadow: "0 2px 8px rgba(0,0,0,.2)", whiteSpace: "nowrap", pointerEvents: "auto",
        }}>
          Hold Alt for temporary drawing
          <button type="button" aria-label="Close" onClick={() => setDemoHintClosed(true)}
            style={{ position: "absolute", top: 3, right: 5, background: "none", border: "none", color: "#fff", cursor: "pointer", fontSize: 14, lineHeight: 1, padding: 2 }}>✕</button>
        </div>
      )}
      {countdown && (() => {
        const row = countdown.fontSize + 8;
        return (
          <div aria-label={`Last price ${countdown.price}, bar closes in ${countdown.text}`} data-name="last-price-countdown" style={{
            position: "absolute", ...(scaleSide === 'left' ? { left: 0 } : { right: 0 }), top: Math.round(countdown.top - row / 2), width: countdown.width,
            background: countdown.color, color: labelTextOn(countdown.color), fontSize: countdown.fontSize, textAlign: "center",
            borderRadius: 2, pointerEvents: "none", zIndex: 71, fontVariantNumeric: "tabular-nums", overflow: "hidden",
          }}>
            <div style={{ height: row, lineHeight: `${row}px` }}>{countdown.price}</div>
            <div style={{ height: row - 3, lineHeight: `${row - 5}px` }}>{countdown.text}</div>
          </div>
        );
      })()}
      {chart && series && <CrosshairPriceLabel chart={chart} series={series} side={scaleSide === 'left' ? 'left' : 'right'} />}

      {/* Pine script table.new()/table.cell() output — a positioned HTML
          overlay, since this chart has no native drawing-object renderer.
          Sized to `dimensions` (chartContainerRef's own clientWidth/Height,
          the same measurement DrawingLayer uses) rather than 100% of this
          component's outer wrapper: that wrapper doesn't actually shrink
          when the Pine Editor panel opens (only the chart canvas itself
          does, via an explicit resize call), so anchoring directly to it
          placed "top_right" behind the editor panel instead of on the chart. */}
      {(pineTables.length > 0 || pineIndicators.instances.some(i => i.visible && i.tables?.length)) && dimensions.width > 0 && (
        <div style={{ position: "absolute", top: 0, left: 0, width: dimensions.width, height: dimensions.height, pointerEvents: "none", overflow: "hidden", zIndex: 40 }}>
          {/* the Pine editor script's tables, then each chart indicator's (a dashboard, a board…) */}
          {[...pineTables, ...pineIndicators.instances.flatMap(i => (i.visible && i.tables) || [])].map((t: any, ti: number) => (
            <div
              key={ti}
              style={{
                ...pineTablePositionStyle(t.position),
                borderCollapse: "collapse" as any,
                display: "table",
                background: t.bgcolor || "rgba(30,34,45,0.9)",
                border: t.borderColor ? `1px solid ${t.borderColor}` : "1px solid rgba(255,255,255,0.1)",
                borderRadius: "2px", overflow: "hidden",
                fontFamily: "inherit",
              }}
            >
              {t.cells.map((row: any[], ri: number) => (
                <div key={ri} style={{ display: "table-row" }}>
                  {row.map((cell: any, ci: number) => (
                    <div
                      key={ci}
                      title={cell?.tooltip}
                      style={{
                        display: "table-cell",
                        padding: "3px 8px",
                        fontSize: pineCellFontSize(cell?.textSize),
                        whiteSpace: "pre",
                        textAlign: /left/.test(cell?.textHalign || "") ? "left" : /right/.test(cell?.textHalign || "") ? "right" : "center",
                        verticalAlign: /top/.test(cell?.textValign || "") ? "top" : /bottom/.test(cell?.textValign || "") ? "bottom" : "middle",
                        color: cell?.textColor || "#d1d4dc",
                        background: cell?.bgcolor || "transparent",
                        pointerEvents: cell?.tooltip ? "auto" : undefined,
                        // width / height: a % of the chart, as Pine sizes them
                        ...(cell?.width ? { width: `${(cell.width / 100) * dimensions.width}px`, maxWidth: `${(cell.width / 100) * dimensions.width}px`, overflow: "hidden" } : {}),
                        ...(cell?.height ? { height: `${(cell.height / 100) * dimensions.height}px` } : {}),
                        // (a sized cell keeps its size: no padding, text on one tight line)
                        ...(cell?.width || cell?.height ? { padding: 0, lineHeight: 1 } : {}),
                      }}
                    >
                      {cell?.text ?? ""}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Strategy backtest report — appears after a successful strategy run.
          Sized to `dimensions` for the same reason as the Pine table overlay
          above: the outer wrapper doesn't shrink when a side panel opens.
          The wrapper itself stays pointer-events:none — it spans the WHOLE
          chart area regardless of the panel's own (possibly much shorter,
          e.g. minimized) height, so only the panel's own box below should
          ever intercept clicks; StrategyReportPanel re-enables pointer
          events on just its own root, matching its real rendered size. */}
      {strategyReport && (
        <StrategyReportPanel
          theme={theme}
          scriptName={strategyScriptName}
          symbol={symbol}
          intervalLabel={intervalLabel}
          report={strategyReport}
          range={backtestRange}
          busy={backtestBusy}
          tz={chartTimezone}
          pricePrecision={pricePrecision}
          onChangeRange={rerunPineForRange}
          onChangeCapital={changeInitialCapital}
          onShowTime={showTimeOnChart}
          onOpenSettings={() => setShowPineSettings(true)}
          onAddAlert={() => setShowAlertModal(true)}
          onRemove={removePineScript}
          onSaveToAnalytics={saveStrategyToAnalytics}
          fullRangeStart={fullDataRef.current[0]?.time}
          historyLimit={historyLimit}
          fullRangeEnd={fullDataRef.current[fullDataRef.current.length - 1]?.time}
        />
      )}

      {/* "Updating report" / "updated successfully" toast — pops in above
          whatever is docked at the bottom (strategy report panel included,
          hence the high z-index) and dismisses itself; the success variant's
          own fade-out is baked into its keyframe so no extra unmount timer
          juggling is needed for the exit animation. */}
      {/* Picking a script's points on the chart: what to click now, and Cancel (Escape) */}
      {pointPick && (
        <div data-tour="pine-point-pick" role="status" aria-live="polite" style={{
          position: "absolute", top: 12, left: "50%", transform: "translateX(-50%)", zIndex: 60,
          display: "flex", alignItems: "center", gap: 12, padding: "8px 10px 8px 14px", borderRadius: 6,
          background: theme === "dark" ? "rgba(30,34,45,0.96)" : "rgba(255,255,255,0.97)", color: theme === "dark" ? "#d1d4dc" : "#131722",
          border: `1px solid ${theme === "dark" ? "#363a45" : "#e0e3eb"}`, boxShadow: "0 2px 10px rgba(0,0,0,0.25)", fontSize: 13,
        }}>
          <span>
            {pointPick.kind === "time" ? "Click a bar to set the time" : pointPick.kind === "price" ? "Click on the chart to set the price" : "Click on the chart to set the point"}
            {pointPick.title ? <> for <b>{pointPick.title}</b></> : null}
            {pointPick.total > 1 ? <span style={{ opacity: 0.7 }}> ({pointPick.idx + 1} of {pointPick.total})</span> : null}
          </span>
          <button type="button" onClick={cancelPick}
            style={{ height: 28, padding: "0 12px", borderRadius: 4, border: `1px solid ${theme === "dark" ? "#434651" : "#d1d4dc"}`, background: "transparent", color: "inherit", cursor: "pointer", fontSize: 13 }}>
            Cancel
          </button>
        </div>
      )}

      {reportToast && (
        <div style={{
          position: "fixed", bottom: "calc(var(--tv-bottom-toolbar-height) + 16px)", left: "50%",
          transform: "translateX(-50%)", zIndex: 5000, pointerEvents: "none",
        }}>
          <div
            key={reportToast}
            style={{
              display: "flex", alignItems: "center", gap: "9px",
              background: "rgba(30, 34, 45, 0.95)", color: "#fff", fontSize: "13px", fontWeight: 500,
              padding: "8px 16px", borderRadius: "6px", boxShadow: "0 2px 8px rgba(0,0,0,0.3)",
              animation: reportToast === "success" ? "chartToastSuccess 2.2s ease forwards" : "chartToastIn 0.2s ease forwards",
            }}
          >
            {reportToast === "failed" ? (
              <>
                <span style={{ display: "flex", alignItems: "center", justifyContent: "center", width: "16px", height: "16px", borderRadius: "50%", background: "#f23645", flexShrink: 0, fontSize: "11px", fontWeight: 700 }}>!</span>
                The strategy couldn&apos;t calculate on {displaySymbol(symbol)}
              </>
            ) : reportToast === "updating" ? (
              <>
                <span style={{ display: "flex", alignItems: "center", gap: "3px" }}>
                  {[0, 1, 2].map((i) => (
                    <span key={i} style={{
                      width: "5px", height: "5px", borderRadius: "50%", background: "#9598a1",
                      animation: `chartToastDot 1.2s ${i * 0.15}s infinite ease-in-out`,
                    }} />
                  ))}
                </span>
                Updating report
              </>
            ) : (
              <>
                <span style={{
                  display: "flex", alignItems: "center", justifyContent: "center",
                  width: "16px", height: "16px", borderRadius: "50%", background: "#26a69a", flexShrink: 0,
                }}>
                  <Check size={11} color="#fff" strokeWidth={3} />
                </span>
                The report has been updated successfully
              </>
            )}
          </div>
          <style>{`
            @keyframes chartToastIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
            @keyframes chartToastSuccess {
              0% { opacity: 0; transform: translateY(6px); }
              10% { opacity: 1; transform: translateY(0); }
              85% { opacity: 1; transform: translateY(0); }
              100% { opacity: 0; transform: translateY(-4px); }
            }
            @keyframes chartToastDot {
              0%, 60%, 100% { opacity: 0.35; transform: scale(0.7); }
              30% { opacity: 1; transform: scale(1); }
            }
          `}</style>
        </div>
      )}

      {/* Settings modal — opened from the legend row's gear icon, built
          dynamically from the running script's own declared inputs. */}
      {pineIndicators.settingsFor && (() => {
        const sp = pineIndicators.settingsProps(pineIndicators.settingsFor);
        if (!sp) return null;
        return (
          <PineSettingsModal
            theme={theme}
            scriptName={sp.scriptName}
            templateKey={sp.templateKey}
            inputsMeta={sp.inputsMeta}
            currentOverrides={sp.currentOverrides}
            initialCapital={0}
            showProperties={false}
            plots={sp.plots}
            onApply={(overrides) => sp.onApply(overrides)}
            onClose={() => pineIndicators.setSettingsFor(null)}
            onResetPoints={() => pickPoints(sp.inputsMeta.filter((m) => m.confirm)).then((v) => { if (v) sp.onApply({ ...sp.currentOverrides, ...v }); })}
          />
        );
      })()}

      {showPineSettings && pineLegend && (
        <PineSettingsModal
          theme={theme}
          scriptName={pineLegend.name}
          templateKey={lastPineRunRef.current?.templateKey ?? null}
          inputsMeta={pineInputsMeta}
          currentOverrides={inputOverrides}
          initialCapital={capitalOverride ?? pineDeclMeta.initialCapital}
          pyramiding={pineDeclMeta.pyramiding}
          defaultQtyValue={pineDeclMeta.defaultQtyValue}
          defaultQtyType={pineDeclMeta.defaultQtyType}
          plots={pineLegend.plots}
          onApply={applyPineSettings}
          onClose={() => setShowPineSettings(false)}
          onResetPoints={() => resetPointsRef.current()}
        />
      )}

      {/* The site's logo and name in the chart's bottom-left corner, above the time axis (as TradingView's) */}
      <div data-name="vc-chart-brand" aria-hidden style={{ position: 'absolute', left: 12, bottom: 36, zIndex: 3, pointerEvents: 'none', display: 'flex', alignItems: 'center', gap: 7, color: 'var(--tv-color-text)' }}>
        <VcMark size={40} />
        <span className="vc-chart-wordmark"><VcWordmark size={22} /></span>
      </div>

      {/* Loading & API Limit Overlay */}
      {(isLoading || apiLimitReached) && (
        <div style={{
          position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(19, 23, 34, 0.7)',
          zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center',
          flexDirection: 'column', color: '#d1d4dc', fontSize: '14px', fontWeight: 600, gap: '16px'
        }}>
          {apiLimitReached ? (
            <div style={{ padding: '24px', backgroundColor: '#1e222d', borderRadius: '8px', border: '1px solid #f23645', textAlign: 'center', boxShadow: '0 8px 32px rgba(0,0,0,0.5)' }}>
              <div style={{ color: '#f23645', marginBottom: '8px', fontSize: '16px' }}>{apiLimitReached === 'day' ? 'Daily data limit reached' : 'Data limit reached'}</div>
              <div style={{ color: 'var(--tv-color-text-muted)', maxWidth: 320, lineHeight: '20px' }}>
                {apiLimitReached === 'day'
                  ? "The data provider's daily allowance is used up. It resets at 00:00 UTC."
                  : "The data provider allows 8 requests a minute. Retrying automatically when the minute resets…"}
              </div>
              {apiLimitReached === 'day' ? (
                <button type="button" onClick={() => setApiLimitReached(false)} style={{ marginTop: 16, height: 32, padding: '0 16px', borderRadius: 6, border: 'none', background: 'var(--tv-color-accent)', color: 'var(--tv-color-on-accent)', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>OK</button>
              ) : (
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ animation: "spin 1s linear infinite", color: "#f23645", margin: "16px auto 0", display: "block" }}>
                  <path d="M21 12a9 9 0 1 1-6.219-8.56" />
                  <style>{`@keyframes spin { 100% { transform: rotate(360deg); } }`}</style>
                </svg>
              )}
            </div>
          ) : (
            <VcSpinner />
          )}
        </div>
      )}

      {/* Session Overlay */}
      <div ref={overlayContainerRef} style={{ position: "absolute", top: 0, left: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 50, overflow: "hidden" }} />

      {/* Replay select-mode overlay — captures mouse and shows vertical line */}
      {isSelectMode && (
        <div
          ref={overlayRef}
          onMouseMove={handleOverlayMouseMove}
          onMouseLeave={handleOverlayMouseLeave}
          onClick={handleOverlayClick}
          onContextMenu={(e) => {
            // Right-click while the scissors cursor is showing cancels the pick: drop the
            // cursor and close the replay panel instead of opening the chart context menu.
            e.preventDefault();
            e.stopPropagation();
            setVLineX(null);
            setVLineTime(null);
            cancelSelect();
          }}
          style={{
            position: "absolute",
            top: 0, left: 0, right: 0, bottom: 0,
            zIndex: 20,
            cursor: CROSSHAIR_CURSOR,
            pointerEvents: activeTool ? "none" : "auto",
          }}
        >
          {/* Vertical hairline */}
          {vLineX !== null && (
            <>
              {/* Future area overlay (right of cursor — semi-transparent grey) */}
              <div style={{
                position: "absolute",
                top: 0, left: vLineX, right: 0, bottom: 0,
                backgroundColor: theme === "dark" ? "rgba(19,23,34,0.6)" : "rgba(240,243,250,0.55)",
                pointerEvents: "none",
              }} />
              {/* The vertical line itself */}
              <div style={{
                position: "absolute",
                top: 0, bottom: 0,
                left: vLineX,
                width: "1px",
                backgroundColor: theme === "dark" ? "#d1d4dc" : "#131722",
                pointerEvents: "none",
              }} />
              {/* Scissors icon near cursor */}
              <div style={{
                position: "absolute",
                left: vLineX + 8,
                top: "20px",
                pointerEvents: "none",
              }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={theme === "dark" ? "#d1d4dc" : "#131722"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="6" cy="6" r="3"/>
                  <circle cx="6" cy="18" r="3"/>
                  <line x1="20" y1="4" x2="8.12" y2="15.88"/>
                  <line x1="14.47" y1="14.48" x2="20" y2="20"/>
                  <line x1="8.12" y1="8.12" x2="12" y2="12"/>
                </svg>
              </div>
              {/* Split time, at the vertical middle of the line */}
              {vLineTime !== null && (
                <div style={{
                  position: "absolute",
                  left: vLineX,
                  top: "50%",
                  transform: "translate(-50%, -50%)",
                  pointerEvents: "none",
                  backgroundColor: theme === "dark" ? "#d1d4dc" : "#131722",
                  color: theme === "dark" ? "#131722" : "#ffffff",
                  fontSize: "11px",
                  fontWeight: 600,
                  padding: "3px 8px",
                  borderRadius: "4px",
                  whiteSpace: "nowrap",
                }}>
                  {formatCrosshairTime(vLineTime, chartTimezone)}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Drawing layer + SubBar (now persistent during replay) */}
      {chart && series && dimensions.width > 0 && (
        <>
          <DrawingLayer chart={chart} series={series} width={dimensions.width} height={dimensions.height} theme={theme} />
          {/* positions, orders and the projected order with TP / SL — in replay too (it trades
              in its own Replay Trading account), except while a replay bar is being picked */}
          {mode !== 'selecting' && (
            <TradingOverlay chart={chart} series={series} symbol={symbol} width={dimensions.width} height={dimensions.height} plusButton={psPlusButton} />
          )}
          <SubBar />
          <MultiSelectSubBar />
        </>
      )}

      {/* Replay controls bar */}
      <ReplayBar intervalLabel={intervalLabel} interval={interval} symbol={symbol} />

      {/* Session Settings Modal */}
      <SessionSettingsModal
        isOpen={sessionSettingsOpen}
        onClose={() => setSessionSettingsOpen(false)}
        config={sessionConfig}
        onSave={(newConf: any) => { setSessionConfig(newConf); setSessionSettingsOpen(false); }}
        onPreview={setSessionConfig}
        theme={theme}
      />

      {contextMenu?.visible && (
        contextMenu.onCandle ? (
          <SeriesContextMenu
            pos={{ x: contextMenu.clientX, y: contextMenu.clientY }}
            price={contextMenu.price}
            precision={pricePrecision}
            symbol={symbol}
            theme={theme}
            onClose={() => setContextMenu(null)}
            onAddAlert={() => { setShowAlertModal(true); setContextMenu(null); }}
            onAddOrder={() => { if (contextMenu.price !== null) addOrderAt(contextMenu.price); setContextMenu(null); }}
            onAddIndicator={() => { window.dispatchEvent(new CustomEvent('tv:open-indicators')); setContextMenu(null); }}
            onSymbolInfo={() => { setShowSymbolInfo(true); setContextMenu(null); }}
            onCopyPrice={(text: string) => { navigator.clipboard?.writeText(text).catch(() => {}); setContextMenu(null); }}
            canPaste={!!(window as any).__copiedDrawings?.length}
            onPaste={() => { window.dispatchEvent(new CustomEvent('tv:paste-drawings')); setContextMenu(null); }}
            onTableView={() => { setShowTableView(true); setContextMenu(null); }}
            onAddNote={() => {
              wlActions.setDetails({ notes: true });
              window.dispatchEvent(new CustomEvent('tv:open-sidebar-panel', { detail: 'watchlist' }));
              window.dispatchEvent(new CustomEvent('tv:edit-note', { detail: symbol }));
              setContextMenu(null);
            }}
            onSettings={() => { setChartSettingsTab('symbol'); setShowChartSettings(true); setContextMenu(null); }}
          />
        ) : (
        <ChartContextMenu
          pos={{ x: contextMenu.clientX, y: contextMenu.clientY }}
          price={contextMenu.price}
          symbol={symbol}
          theme={theme}
          onClose={() => setContextMenu(null)}
          viewChanged={isChartViewChanged()}
          onReset={() => { resetChartView(); setContextMenu(null); }}
          drawingCount={((window as any).__drawings || []).filter((d: any) => d.type !== 'measure').length}
          indicatorCount={activeIndicators.length + (pineLegend ? 1 : 0)}
          onRemoveDrawings={() => { setDrawings([]); setContextMenu(null); }}
          onRemoveIndicators={() => {
            activeIndicators.forEach(ind => onRemoveIndicator?.(ind.id));
            if (pineLegend) removePineScript();
            setContextMenu(null);
          }}
          onSettings={() => { setShowChartSettings(true); setContextMenu(null); }}
          onAddAlert={() => { setShowAlertModal(true); setContextMenu(null); }}
          precision={pricePrecision}
          onCopyPrice={(text: string) => { navigator.clipboard?.writeText(text).catch(() => {}); setContextMenu(null); }}
          canPaste={!!(window as any).__copiedDrawings?.length}
          onPaste={() => { window.dispatchEvent(new CustomEvent('tv:paste-drawings')); setContextMenu(null); }}
          quickQty={formatQty(lastQtyFor(symbol))}
          buyType={contextMenu.price !== null ? orderTypeAt(symbol, 'buy', contextMenu.price) : 'limit'}
          sellType={contextMenu.price !== null ? orderTypeAt(symbol, 'sell', contextMenu.price) : 'stop'}
          onQuickOrder={(side: 'buy' | 'sell', type: 'limit' | 'stop') => {
            if (contextMenu.price !== null) projectChartOrder(symbol, side, type, contextMenu.price);
            setContextMenu(null);
          }}
          onAddOrder={() => { if (contextMenu.price !== null) addOrderAt(contextMenu.price); setContextMenu(null); }}
          cursorLocked={lockedCursorTime !== null}
          onToggleCursorLock={() => { setLockedCursorTime(t => (t !== null ? null : contextMenu.time)); setContextMenu(null); }}
          onTableView={() => { setShowTableView(true); setContextMenu(null); }}
          onObjectTree={() => { window.dispatchEvent(new CustomEvent('tv:open-sidebar-panel', { detail: 'object_tree' })); setContextMenu(null); }}
          onCollaborate={() => { window.dispatchEvent(new CustomEvent('tv:open-collab')); setContextMenu(null); }}
        />
        )
      )}
      {/* Settings → Canvas → Buttons → Navigation */}
      {cs.navButtons !== 'Always invisible' && <ChartNavButtons chart={chart} container={chartContainerRef.current} onReset={() => resetChartViewRef.current()} mode={cs.navButtons} />}
      {showSymbolInfo && <SymbolInfoDialog symbol={symbol} precision={pricePrecision} onClose={() => setShowSymbolInfo(false)} />}
      {lockedCursorTime !== null && chartRef.current && (
        <LockedCursorLine chart={chartRef.current} time={lockedCursorTime} theme={theme} tz={chartTimezone} />
      )}
      {econHover && (
        <div data-testid="econ-event-tooltip" style={{ position: "fixed", left: Math.max(8, Math.min(econHover.left - 130, window.innerWidth - 268)), top: econHover.top - 16, transform: "translateY(-100%)", width: 260, zIndex: 1000, pointerEvents: "none", padding: "8px 10px", borderRadius: 6, fontSize: 12, lineHeight: 1.45, background: theme === "dark" ? "#2a2e39" : "#ffffff", color: theme === "dark" ? "#d1d4dc" : "#131722", boxShadow: "0 2px 10px rgba(0,0,0,0.25)" }}>
          {econHover.mark.events.slice(0, 6).map(e => (
            <div key={e.id} style={{ padding: "3px 0" }}>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <span title={IMPACT_LABEL[e.impact]} style={{ width: 8, height: 8, borderRadius: 4, flexShrink: 0, background: IMPACT_COLOR[e.impact] }} />
                <b style={{ fontWeight: 600 }}>{e.currency}</b>
                <span style={{ flex: 1 }}>{e.title}</span>
              </div>
              <div style={{ opacity: 0.7, paddingLeft: 14 }}>
                {e.all_day ? "All day" : fmtEventTime(e.time, (window as any).__chartTimezone || "UTC")}
                {" · "}{new Date(e.time * 1000).toLocaleDateString([], { timeZone: (window as any).__chartTimezone || "UTC", day: "numeric", month: "short" })}
                {e.forecast || e.previous ? ` · Forecast ${e.forecast || "—"} · Prior ${e.previous || "—"}` : ""}
                {e.actual ? ` · Actual ${e.actual}` : ""}
              </div>
            </div>
          ))}
          {econHover.mark.events.length > 6 && <div style={{ opacity: 0.7 }}>and {econHover.mark.events.length - 6} more</div>}
        </div>
      )}
      {showTableView && (
        <ChartTableView bars={fullDataRef.current} precision={pricePrecision} theme={theme} tz={chartTimezone} onClose={() => setShowTableView(false)} />
      )}

      {showChartSettings && (
        <ChartSettingsModal
          theme={theme}
          initialTab={chartSettingsTab}
          onClose={() => setShowChartSettings(false)}
          timezones={TIMEZONES}
          timezone={chartTimezone}
          onTimezone={setChartTimezone}
          onCommit={() => {
            if (!user?.uid) return;
            const v = chartSettings.get();
            setDoc(doc(db, 'userSettings', user.uid), { chartSettings: { candleColors: v.candle, canvasColors, all: v } }, { merge: true }).catch(() => { /* offline */ });
          }}
        />
      )}

      {showSaveTemplate && (
        <SaveTemplateModal
          theme={theme}
          settingsToSave={{ candleColors, canvasColors }}
          onClose={(saved) => {
            setShowSaveTemplate(false);
            if (saved) fetchSavedTemplates();
          }}
        />
      )}

      {showAlertModal && (
        <CreateAlertModal
          theme={theme}
          symbol={symbol}
          initialPrice={contextMenu?.price || lastPriceData?.price || 0}
          onClose={() => setShowAlertModal(false)}
        />
      )}

      {/* Jump to real-time */}
      <button
        title="Jump to real-time"
        onClick={() => { if (historicRef.current) void reloadLatestRef.current(); else chartRef.current?.timeScale().scrollToRealTime(); }}
        style={{
          position: "absolute", bottom: "32px", right: "45px",
          width: "26px", height: "26px", borderRadius: "50%",
          backgroundColor: "var(--tv-color-pane-bg)",
          border: "1.5px solid var(--tv-color-accent)",
          display: "flex", alignItems: "center", justifyContent: "center",
          cursor: "pointer", zIndex: 40,
          boxShadow: "0 1px 4px rgba(0,0,0,0.15)",
        }}
      >
        {/* (the news flash ⚡ is LiveNewsMarker, at the live candle) */}
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--tv-color-accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m6 17 5-5-5-5M13 17l5-5-5-5" /></svg>
      </button>

      {/* The time zone menu opens from the bottom bar's clock, as on TradingView */}
      {showTimezoneMenu && (
        <TimezoneMenu
          theme={theme}
          selected={chartTimezone}
          onSelect={(tz) => { setChartTimezone(tz); setShowTimezoneMenu(false); }}
          onClose={() => setShowTimezoneMenu(false)}
        />
      )}

      {/* Chart settings — sits in the corner where the price scale meets the time axis */}
      <button
        title="Chart settings"
        data-price-scale-toggle
        onClick={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          const c = e.currentTarget.parentElement?.getBoundingClientRect();
          setPsAnchor(scaleSide === 'left' ? { left: c ? c.left : b.left, top: b.top } : { right: c ? c.right : b.right, top: b.top });
          setShowTimezoneMenu(false); setShowPriceScaleMenu(v => !v); setPriceScaleSubmenu(null);
        }}
        style={{
          position: "absolute", bottom: "4px", ...(scaleSide === 'left' ? { left: "6px" } : { right: "6px" }),
          width: "20px", height: "20px", borderRadius: "50%",
          background: showPriceScaleMenu ? "var(--tv-color-hover-bg, rgba(135,141,157,0.15))" : "none",
          border: "none",
          display: "flex", alignItems: "center", justifyContent: "center",
          cursor: "pointer", zIndex: 40,
          color: "var(--tv-color-text-muted)",
        }}
      >
        <SubSettingsIcon size={18} />
      </button>
      {showPriceScaleMenu && psAnchor && (
        <PriceScaleMenu
          theme={theme}
          anchor={psAnchor}
          ratioText={priceToBarRatioText()}
          dailyOrMore={/day|week|month/.test(interval)}
          psAutoScale={psAutoScale} setPsAutoScale={setPsAutoScale}
          psLockRatio={psLockRatio} setPsLockRatio={setPsLockRatio}
          psScaleOnly={psScaleOnly} setPsScaleOnly={setPsScaleOnly}
          psInvert={psInvert} setPsInvert={setPsInvert}
          psMode={psMode} setPsMode={setPsMode}
          psScaleLeft={psScaleLeft} setPsScaleLeft={setPsScaleLeft}
          psPlusButton={psPlusButton} setPsPlusButton={setPsPlusButton}
          labelSettings={labelSettings} setLabelSettings={setLabelSettings}
          lineSettings={lineSettings} setLineSettings={setLineSettings}
          onClose={() => { setShowPriceScaleMenu(false); setPriceScaleSubmenu(null); }}
          onMoreSettings={() => { setShowPriceScaleMenu(false); setPriceScaleSubmenu(null); setShowChartSettings(true); }}
        />
      )}
    </div>
  );
}

// Text colour on a price-axis label, by the chart library's own rule (so the countdown matches
// the last-price label above it): black on a light label (e.g. white bullish candles), else white
// A colour without its see-through part (#rrggbbaa → #rrggbb, rgba(…, a) → rgb(…)): labels stay solid
function opaqueColor(c: string): string {
  const s = String(c || '').trim();
  const hex = /^#([0-9a-f]{6})[0-9a-f]{2}$/i.exec(s);
  if (hex) return `#${hex[1]}`;
  const hex4 = /^#([0-9a-f]{3})[0-9a-f]$/i.exec(s);
  if (hex4) return `#${hex4[1]}`;
  const rgba = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(s);
  if (rgba) return `rgb(${rgba[1]}, ${rgba[2]}, ${rgba[3]})`;
  return s;
}

// The cursor's price on the price scale, above every other label there, as on TradingView (the
// chart draws its own one on its canvas, under all the page's labels: the last price and countdown,
// drawings', positions'). Moved straight in the page on each mouse move: the chart doesn't re-render.
// Hidden when the crosshair (or its price label) is; in a magnet mode on the price it snaps to.
function CrosshairPriceLabel({ chart, series, side }: { chart: any; series: any; side: 'left' | 'right' }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const hide = () => { el.style.display = 'none'; };
    const onMove = (param: any) => {
      const pt = param?.point;
      let o: any;
      try { o = chart.options(); } catch { hide(); return; }
      const hz = o?.crosshair?.horzLine || {};
      const mode = o?.crosshair?.mode;
      if (!pt || (param.paneIndex ?? 0) !== 0 || mode === 2 || hz.visible === false || hz.labelVisible === false) { hide(); return; }
      let price: number | null = null;
      try { price = series.coordinateToPrice(pt.y); } catch { /* not ready */ }
      if (price == null) { hide(); return; }
      // magnet (1): the bar's close; magnet to OHLC (3): its nearest price
      const bar = mode === 1 || mode === 3 ? param.seriesData?.get?.(series) : null;
      if (bar && bar.close != null) {
        const at = price;
        price = mode === 1 ? bar.close : [bar.open, bar.high, bar.low, bar.close].filter((v: any) => v != null)
          .reduce((a: number, b: number) => (Math.abs(b - at) < Math.abs(a - at) ? b : a));
      }
      let y: number | null = null, w = 0, text = '', fontSize = 12;
      try {
        y = series.priceToCoordinate(price);
        w = mainPriceScale(chart).width();
        text = series.priceFormatter().format(price);
        fontSize = o.layout?.fontSize || 12;
      } catch { /* chart gone */ }
      if (y == null || !w) { hide(); return; }
      const h = fontSize + 8, bg = opaqueColor(hz.labelBackgroundColor || '#131722');
      el.textContent = text;
      el.style.top = `${Math.round(y - h / 2)}px`;
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      el.style.lineHeight = `${h}px`;
      el.style.fontSize = `${fontSize}px`;
      el.style.background = bg;
      el.style.color = labelTextOn(bg);
      el.style.display = 'block';
    };
    chart.subscribeCrosshairMove(onMove);
    return () => { try { chart.unsubscribeCrosshairMove(onMove); } catch { /* chart gone */ } hide(); };
  }, [chart, series]);
  return (
    <div ref={ref} aria-hidden data-name="crosshair-price-label" style={{
      position: 'absolute', [side]: 0, display: 'none', textAlign: 'center', borderRadius: 2, pointerEvents: 'none',
      zIndex: 72, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden',
    }} />
  );
}

function labelTextOn(bg: string): string {
  let r = 0, g = 0, b = 0;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})([0-9a-f]{2})?$/i.exec(bg.trim());
  const rgb = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i.exec(bg);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map(x => x + x).join('') : hex[1];
    r = parseInt(h.slice(0, 2), 16); g = parseInt(h.slice(2, 4), 16); b = parseInt(h.slice(4, 6), 16);
  } else if (rgb) { r = +rgb[1]; g = +rgb[2]; b = +rgb[3]; } else return '#ffffff';
  return 0.199 * r + 0.687 * g + 0.114 * b > 160 ? '#000000' : '#ffffff';
}

// --- Legend helpers ---

// The bar at `time` (the crosshair's), by binary search over the loaded bars
function barIndexAtTime(bars: { time: number }[], time: number): number {
  let lo = 0, hi = bars.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = bars[mid].time;
    if (t === time) return mid;
    if (t < time) lo = mid + 1; else hi = mid - 1;
  }
  return -1;
}

// Close of the last bar of the day before bar `idx` (for "Last day change values"); on daily
// and longer bars that's simply the previous bar
function previousDayClose(bars: { time: number; close: number }[], idx: number, interval: string): number | null {
  if (idx <= 0) return null;
  if (/day|week|month/.test(interval)) return bars[idx - 1].close;
  const dayOf = (t: number) => { const d = new Date(t * 1000); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
  const today = dayOf(bars[idx].time);
  for (let i = idx - 1; i >= 0; i--) if (dayOf(bars[i].time) !== today) return bars[i].close;
  return null;
}

// The tab title's change is since the previous trading day's close, as on TradingView (the bar
// before the last one moved it by ~0.00% on a minute chart). A trading day: the feed's own for gold
// and the stored forex pairs (from 17:00 New York), else the UTC date; daily and longer bars compare
// with the bar before.
function titleBaseClose(bars: { time: number; close: number }[], symbol: string, interval: string): number | null {
  const n = bars.length;
  if (n < 2) return null;
  if (/day|week|month/.test(interval)) return bars[n - 2].close;
  const dayOf = (t: number) => (isVantageSymbol(symbol) ? vantageBarTime("1day", t * 1000, symbol) : null) ?? Math.floor(t / 86400) * 86400;
  const today = dayOf(bars[n - 1].time);
  for (let i = n - 2; i >= 0; i--) if (dayOf(bars[i].time) !== today) return bars[i].close;
  return null;
}

// A line series' latest point (the legend's value when the crosshair isn't on the chart)
function lastSeriesPoint(series: any): { value: number } | null {
  try {
    const data = series?.data?.();
    return data && data.length ? data[data.length - 1] : null;
  } catch { return null; }
}

// The interval as TradingView's legend writes it: minutes as a bare number, then 1h, 1D, 1W, 1M
export function legendIntervalLabel(interval: string): string {
  const m = interval.match(/^(\d+)(min|h|day|week|month)$/);
  if (!m) return interval;
  const unit = { min: "", h: "h", day: "D", week: "W", month: "M" }[m[2] as "min"];
  return `${m[1]}${unit}`;
}

const LegendEye = ({ off }: { off?: boolean }) => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1" aria-hidden>
    <path d="M1.5 9c1.9-3.3 4.4-5 7.5-5s5.6 1.7 7.5 5c-1.9 3.3-4.4 5-7.5 5S3.4 12.3 1.5 9z" />
    <circle cx="9" cy="9" r="2.5" />
    {off && <path d="M3 15L15 3" />}
  </svg>
);
const LegendTrash = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1" aria-hidden>
    <path d="M3 5.5h12M7 5.5v-2h4v2M4.5 5.5l.9 9.5a1 1 0 0 0 1 .9h5.2a1 1 0 0 0 1-.9l.9-9.5" />
  </svg>
);
const LegendMore = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden>
    <circle cx="4" cy="9" r="1.2" /><circle cx="9" cy="9" r="1.2" /><circle cx="14" cy="9" r="1.2" />
  </svg>
);
const LegendCode = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1" aria-hidden>
    <path d="M6.5 4.5L2.5 9l4 4.5M11.5 4.5l4 4.5-4 4.5" />
  </svg>
);
const LegendStar = ({ filled }: { filled?: boolean }) => (
  <svg width="18" height="18" viewBox="0 0 18 18" fill={filled ? "#f7a600" : "none"} stroke={filled ? "#f7a600" : "currentColor"} strokeWidth="1" aria-hidden>
    <path d="M9 2.5l2 4.3 4.7.5-3.5 3.2 1 4.6L9 12.7l-4.2 2.4 1-4.6-3.5-3.2 4.7-.5z" />
  </svg>
);

const LegendIconBtn = forwardRef<HTMLButtonElement, { label: string; onClick?: () => void; children: React.ReactNode }>(
  function LegendIconBtn({ label, onClick, children }, ref) {
    return (
      <Tip text={label}>
        <button ref={ref} type="button" aria-label={label} className="tv-legend-btn" style={{ width: 22, height: 22, padding: 0 }}
          onClick={e => { e.stopPropagation(); onClick?.(); }}>
          {children}
        </button>
      </Tip>
    );
  }
);

// One indicator's legend row, as on TradingView: its name, inputs (grey) and values. Hovered
// (or clicked, which keeps it that way until you click elsewhere) it becomes a chip with the
// full name as a tooltip and Show/Hide, Settings, Remove and More in place of the values; a
// hidden indicator is greyed out with its "Show" eye left in view.
function IndicatorRow({
  name, fullName, args, values, status, background, isVisible = true,
  onToggleVisibility, onOpenSettings, onOpenCode, onRemove,
}: {
  name: string; fullName: string; args: string; values: { text: string; color?: string }[];
  status: StatusLineSettings; background: string; isVisible?: boolean;
  onToggleVisibility?: () => void; onOpenSettings?: () => void; onOpenCode?: () => void; onRemove?: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const [selected, setSelected] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const active = hovered || selected || menuOpen;

  useEffect(() => {
    if (!selected) return;
    const onDown = (e: MouseEvent) => { if (!rowRef.current?.contains(e.target as Node)) setSelected(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [selected]);

  const openMenu = () => {
    setFavorite(loadFavoriteIndicators().includes(fullName));
    setMenuOpen(o => !o);
  };
  const toggleFavorite = () => {
    const list = loadFavoriteIndicators();
    const next = list.includes(fullName) ? list.filter(n => n !== fullName) : [...list, fullName];
    saveFavoriteIndicators(next);
    setMenuOpen(false);
  };

  return (
    <div
      ref={rowRef}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={() => setSelected(true)}
      style={{ display: "flex", alignItems: "center", height: "24px", pointerEvents: "auto" }}
    >
      <div style={{
        display: "inline-flex", alignItems: "center", gap: "6px", height: "22px", padding: "0 4px", margin: "0 -4px",
        borderRadius: "4px", fontSize: "13px", whiteSpace: "nowrap", cursor: "default",
        background: active ? "var(--tv-color-bg)" : background,
        boxShadow: selected ? "inset 0 0 0 1px var(--tv-color-accent)" : undefined,
        color: isVisible ? "inherit" : "var(--tv-legend-muted)",
      }}>
        {(status.indTitles || active) && <Tip text={fullName}><span>{name}</span></Tip>}
        {status.indInputs && args && <span style={{ color: isVisible ? "var(--tv-legend-args)" : "inherit" }}>{args}</span>}
        {!active && isVisible && status.indValues && values.map((v, i) => (
          <span key={i} style={{ color: v.color }}>{v.text}</span>
        ))}
        {active ? (
          <span style={{ display: "inline-flex", alignItems: "center", gap: "2px", color: "var(--tv-hdr-text)" }}>
            <LegendIconBtn label={isVisible ? "Hide" : "Show"} onClick={onToggleVisibility}><LegendEye off={!isVisible} /></LegendIconBtn>
            <LegendIconBtn label="Settings" onClick={onOpenSettings}><TVSettingsIcon size={18} /></LegendIconBtn>
            {onOpenCode && <LegendIconBtn label="Source code" onClick={onOpenCode}><LegendCode /></LegendIconBtn>}
            <LegendIconBtn label="Remove" onClick={onRemove}><LegendTrash /></LegendIconBtn>
            <LegendIconBtn ref={moreRef} label="More" onClick={openMenu}><LegendMore /></LegendIconBtn>
          </span>
        ) : !isVisible && (
          <LegendIconBtn label="Show" onClick={onToggleVisibility}><LegendEye off /></LegendIconBtn>
        )}
      </div>
      <Popover anchor={moreRef.current} open={menuOpen} onClose={() => setMenuOpen(false)} width={280}>
        <MenuItem icon={<LegendStar filled={favorite} />} onClick={toggleFavorite}>
          {favorite ? "Remove this indicator from favorites" : "Add this indicator to favorites"}
        </MenuItem>
        <MenuDivider />
        <MenuItem icon={<LegendEye off={isVisible} />} onClick={() => { setMenuOpen(false); onToggleVisibility?.(); }}>{isVisible ? "Hide" : "Show"}</MenuItem>
        <MenuItem icon={<LegendTrash />} onClick={() => { setMenuOpen(false); onRemove?.(); }}>Remove</MenuItem>
        <MenuDivider />
        <MenuItem icon={<TVSettingsIcon size={18} />} onClick={() => { setMenuOpen(false); onOpenSettings?.(); }}>Settings…</MenuItem>
      </Popover>
    </div>
  );
}

// Legend row for a script added from the Pine Editor: its name, its real current input values
// (TradingView's "name + inputs" legend text) and each plot's latest value in the plot's colour
function PineScriptLegendRow({
  name, inputs, plots, status, background, format, isVisible, onToggleVisibility, onOpenSettings, onOpenCode, onRemove,
}: {
  name: string; inputs: string[]; plots: { title: string; color: string; lastValue: number | null }[];
  status: StatusLineSettings; background: string; format: (v: number) => string;
  isVisible: boolean; onToggleVisibility: () => void; onOpenSettings?: () => void; onOpenCode?: () => void; onRemove?: () => void;
}) {
  return (
    <IndicatorRow
      name={name} fullName={name} args={inputs.join(" ")}
      values={plots.filter(p => p.lastValue !== null && !isNaN(p.lastValue)).map(p => ({ text: format(p.lastValue as number), color: p.color }))}
      status={status} background={background} isVisible={isVisible}
      onToggleVisibility={onToggleVisibility} onOpenSettings={onOpenSettings} onOpenCode={onOpenCode} onRemove={onRemove}
    />
  );
}


function TimezoneMenu({ theme, selected, onSelect, onClose }: {
  theme: string; selected: string; onSelect: (tz: string) => void; onClose: () => void;
}) {
  useEscapeClose(onClose);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (ref.current && !ref.current.contains(target) && !target.closest?.('[data-timezone-toggle]')) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [onClose]);

  const isDark = theme === "dark";
  const bg = isDark ? "#1e222d" : "#ffffff";
  const text = isDark ? "#d1d4dc" : "#131722";
  const border = isDark ? "#2a2e39" : "#e0e3eb";
  const hoverBg = isDark ? "#2a2e39" : "#f0f3fa";

  return (
    <div
      ref={ref}
      style={{
        position: "absolute", top: "8px", bottom: "30px", right: "8px",
        width: "230px", overflowY: "auto",
        backgroundColor: bg, color: text, border: `1px solid ${border}`,
        borderRadius: "6px", boxShadow: "0 4px 16px rgba(0,0,0,0.25)",
        zIndex: 1000, padding: "6px 0", fontSize: "13px",
      }}
    >
      {TIMEZONES.map((item) => {
        const isSelected = item.tz === selected;
        return (
          <div
            key={item.label}
            onClick={() => onSelect(item.tz)}
            style={{
              display: "flex", alignItems: "center", gap: "8px",
              padding: "6px 12px", cursor: "pointer",
            }}
            onMouseEnter={(e) => e.currentTarget.style.backgroundColor = hoverBg}
            onMouseLeave={(e) => e.currentTarget.style.backgroundColor = "transparent"}
          >
            <span style={{ width: "14px", display: "inline-flex", justifyContent: "center", flexShrink: 0 }}>
              {isSelected && <Check size={13} />}
            </span>
            <span>{item.label}</span>
          </div>
        );
      })}
    </div>
  );
}

function PriceScaleMenu({
  theme, anchor, ratioText, dailyOrMore,
  psAutoScale, setPsAutoScale, psLockRatio, setPsLockRatio, psScaleOnly, setPsScaleOnly,
  psInvert, setPsInvert, psMode, setPsMode, psScaleLeft, setPsScaleLeft, psPlusButton, setPsPlusButton,
  labelSettings, setLabelSettings, lineSettings, setLineSettings,
  onClose, onMoreSettings,
}: any) {
  const toggleLabel = (key: string) => setLabelSettings((s: any) => ({ ...s, [key]: !s[key] }));
  const toggleLine = (key: string) => setLineSettings((s: any) => ({ ...s, [key]: !s[key] }));
  // TradingView's price scale menu (the gear under the price scale); checkable rows stay open
  const items: TvMenuItem[] = [
    { label: "Auto (fits data to screen)", checked: !!psAutoScale, keepOpen: true, onClick: () => setPsAutoScale(!psAutoScale) },
    { label: "Lock price to bar ratio", checked: !!psLockRatio, shortcut: ratioText, keepOpen: true, onClick: () => setPsLockRatio(!psLockRatio) },
    { label: "Scale price chart only", checked: !!psScaleOnly, keepOpen: true, onClick: () => setPsScaleOnly(!psScaleOnly) },
    { label: "Invert scale", checked: !!psInvert, shortcut: "Alt + I", keepOpen: true, onClick: () => setPsInvert(!psInvert) },
    { kind: "divider" },
    { label: "Regular", checked: psMode === PriceScaleMode.Normal, keepOpen: true, onClick: () => setPsMode(PriceScaleMode.Normal) },
    { label: "Percent", checked: psMode === PriceScaleMode.Percentage, shortcut: "Alt + P", keepOpen: true, onClick: () => setPsMode(PriceScaleMode.Percentage) },
    { label: "Indexed to 100", checked: psMode === PriceScaleMode.IndexedTo100, keepOpen: true, onClick: () => setPsMode(PriceScaleMode.IndexedTo100) },
    { label: "Logarithmic", checked: psMode === PriceScaleMode.Logarithmic, shortcut: "Alt + L", keepOpen: true, onClick: () => setPsMode(PriceScaleMode.Logarithmic) },
    { kind: "divider" },
    { label: psScaleLeft ? "Move scale to right" : "Move scale to left", onClick: () => setPsScaleLeft(!psScaleLeft) },
    { kind: "divider" },
    { label: "Labels", testId: "ps-labels", submenu: [
      { label: "Symbol name label", checked: !!labelSettings.symbolName, keepOpen: true, onClick: () => toggleLabel('symbolName') },
      { label: "Symbol last price label", checked: !!labelSettings.lastPrice, keepOpen: true, onClick: () => toggleLabel('lastPrice') },
      { label: "Symbol previous day close price label", checked: !dailyOrMore && !!labelSettings.prevClose, disabled: dailyOrMore, keepOpen: true, onClick: () => toggleLabel('prevClose') },
      { label: "Pre/post/night market price label", checked: false, disabled: true },
      { label: "High and low price labels", checked: !!labelSettings.highLow, keepOpen: true, onClick: () => toggleLabel('highLow') },
      { label: "Bid and ask labels", checked: !!labelSettings.bidAsk, keepOpen: true, onClick: () => toggleLabel('bidAsk') },
      { label: "Indicators and financials name labels", checked: !!labelSettings.indicatorName, keepOpen: true, onClick: () => toggleLabel('indicatorName') },
      { label: "Indicators and financials value labels", checked: !!labelSettings.indicatorValue, keepOpen: true, onClick: () => toggleLabel('indicatorValue') },
      { label: "Countdown to bar close", checked: !!labelSettings.countdown, keepOpen: true, onClick: () => toggleLabel('countdown') },
      { kind: "divider" },
      { label: "No overlapping labels", checked: !!labelSettings.noOverlap, keepOpen: true, onClick: () => toggleLabel('noOverlap') },
    ] },
    { label: "Lines", testId: "ps-lines", submenu: [
      { label: "Price line", checked: !!lineSettings.priceLine, keepOpen: true, onClick: () => toggleLine('priceLine') },
      { label: "Previous day close price line", checked: !dailyOrMore && !!lineSettings.prevClose, disabled: dailyOrMore, keepOpen: true, onClick: () => toggleLine('prevClose') },
      { label: "Pre/post/night market price line", checked: false, disabled: true },
      { label: "High and low price lines", checked: !!lineSettings.highLow, keepOpen: true, onClick: () => toggleLine('highLow') },
      { label: "Bid and ask lines", checked: !!lineSettings.bidAsk, keepOpen: true, onClick: () => toggleLine('bidAsk') },
    ] },
    { label: "Plus button", checked: !!psPlusButton, keepOpen: true, onClick: () => setPsPlusButton(!psPlusButton) },
    { kind: "divider" },
    { label: "More settings…", icon: <MenuSettingsIcon />, onClick: onMoreSettings },
  ];
  return <TvMenu items={items} position={{ above: anchor }} isDark={theme === "dark"} onClose={onClose} ariaLabel="Price scale" testId="price-scale-menu" />;
}

// The vertical cursor line locked at a bar's time ("Lock vertical cursor line by time"), with
// its time label on the time axis, drawn like the crosshair's
function LockedCursorLine({ chart, time, theme, tz }: { chart: any; time: number; theme: string; tz: string }) {
  useChartTick(chart);
  const px = chart.timeScale().timeToCoordinate(time as any);
  if (px === null || px === undefined) return null;
  const x = px + paneGeometry(chart).paneLeft;
  const axisH = chart.timeScale().height();
  const dark = theme === "dark";
  return (
    <>
      <div aria-hidden data-testid="locked-cursor-line" style={{ position: "absolute", top: 0, bottom: axisH, left: Math.round(x), width: 0, borderLeft: `1px dashed ${dark ? "#758696" : "#9598a1"}`, pointerEvents: "none", zIndex: 5 }} />
      <div aria-hidden style={{ position: "absolute", bottom: 0, height: axisH, left: Math.round(x), transform: "translateX(-50%)", display: "flex", alignItems: "center", padding: "0 6px", background: dark ? "#363a45" : "#131722", color: "#ffffff", fontSize: 12, whiteSpace: "nowrap", pointerEvents: "none", zIndex: 6 }}>
        {formatCrosshairTime(time, tz)}
      </div>
    </>
  );
}

// TradingView's right-click menu on the chart
// Right-click on a candle: TradingView's menu for the price series
function SeriesContextMenu({ pos, price, precision = 3, symbol, theme, onClose, onAddAlert, onAddOrder, onAddIndicator, onSymbolInfo, onCopyPrice, canPaste, onPaste, onTableView, onAddNote, onSettings }: any) {
  const p = price !== null ? price.toLocaleString('en-US', { minimumFractionDigits: precision, maximumFractionDigits: precision }) : '0';
  const lists = wlStore.useValue().lists;
  const ic = { size: 18, strokeWidth: 1.25 } as const;
  const items: TvMenuItem[] = [
    { label: `Add alert on ${displaySymbol(symbol)} at ${p}…`, icon: <MenuAlertIcon />, shortcut: 'Alt + A', onClick: onAddAlert },
    { label: `Add order on ${displaySymbol(symbol)} at ${p}…`, icon: <MenuAddOrderIcon />, shortcut: 'Shift + T', onClick: onAddOrder },
    { label: `Add indicator/strategy on ${displaySymbol(symbol)}…`, icon: <Activity {...ic} />, onClick: onAddIndicator },
    { kind: 'divider' },
    { label: 'Symbol info…', icon: <Info {...ic} />, onClick: onSymbolInfo },
    { kind: 'divider' },
    { label: `Copy price ${p}`, onClick: () => onCopyPrice(p) },
    { label: 'Paste', shortcut: 'Ctrl + V', disabled: !canPaste, onClick: onPaste },
    { kind: 'divider' },
    { label: 'Table view', onClick: onTableView },
    { kind: 'divider' },
    {
      label: `Add ${displaySymbol(symbol)} to watchlist`, icon: <ListPlus {...ic} />,
      submenu: lists.map(l => ({ label: l.name, onClick: () => { wlActions.addSymbol(symbol, l.id); onClose(); } })),
    },
    { label: `Add text note for ${displaySymbol(symbol)}`, icon: <FilePenLine {...ic} />, shortcut: 'Alt + N', onClick: onAddNote },
    { kind: 'divider' },
    { label: 'Collaborate…', icon: <CollabIcon size={28} />, onClick: () => { window.dispatchEvent(new CustomEvent('tv:open-collab')); onClose(); }, testId: 'series-menu-collaborate' },
    { kind: 'divider' },
    { label: 'Settings…', icon: <MenuSettingsIcon />, onClick: onSettings },
  ];
  return <TvMenu items={items} position={pos} isDark={theme === 'dark'} onClose={onClose} ariaLabel='Series' testId='series-context-menu' />;
}
function ChartContextMenu({ pos, price, precision = 3, symbol, theme, onClose, viewChanged, onReset, drawingCount, indicatorCount, onRemoveDrawings, onRemoveIndicators, onSettings, onAddAlert, onCopyPrice, onPaste, canPaste, onQuickOrder, onAddOrder, quickQty, buyType, sellType, cursorLocked, onToggleCursorLock, onTableView, onObjectTree, onCollaborate }: any) {
  const p = price !== null ? price.toFixed(precision) : "0";
  // The limit order comes first, with its shortcut (a buy below the market, a sell above it)
  const buy: TvMenuItem = { label: `Buy ${quickQty} ${displaySymbol(symbol)} @ ${p} ${buyType}`, icon: <MenuBuyIcon />, shortcut: buyType === 'limit' ? "Alt + Shift + B" : undefined, onClick: () => onQuickOrder('buy', buyType) };
  const sell: TvMenuItem = { label: `Sell ${quickQty} ${displaySymbol(symbol)} @ ${p} ${sellType}`, icon: <MenuSellIcon />, shortcut: sellType === 'limit' ? "Alt + Shift + S" : undefined, onClick: () => onQuickOrder('sell', sellType) };
  const removals: TvMenuItem[] = [
    ...(drawingCount > 0 ? [{ label: `Remove ${drawingCount} drawing${drawingCount === 1 ? "" : "s"}`, onClick: onRemoveDrawings } as TvMenuItem] : []),
    ...(indicatorCount > 0 ? [{ label: `Remove ${indicatorCount} indicator${indicatorCount === 1 ? "" : "s"}`, onClick: onRemoveIndicators } as TvMenuItem] : []),
  ];
  const items: TvMenuItem[] = [
    ...(viewChanged ? [{ label: "Reset chart view", icon: <MenuResetIcon />, shortcut: "Alt + R", onClick: onReset } as TvMenuItem, { kind: "divider" } as TvMenuItem] : []),
    { label: `Copy price ${p}`, onClick: () => onCopyPrice(p) },
    { label: "Paste", shortcut: "Ctrl + V", disabled: !canPaste, onClick: onPaste },
    { kind: "divider" },
    { label: `Add alert on ${displaySymbol(symbol)} at ${p}…`, icon: <MenuAlertIcon />, shortcut: "Alt + A", onClick: onAddAlert },
    ...(buyType === 'limit' ? [buy, sell] : [sell, buy]),
    { label: `Add order on ${displaySymbol(symbol)} at ${p}…`, icon: <MenuAddOrderIcon />, shortcut: "Shift + T", onClick: onAddOrder },
    { kind: "divider" },
    { label: cursorLocked ? "Unlock vertical cursor line" : "Lock vertical cursor line by time", onClick: onToggleCursorLock },
    { kind: "divider" },
    { label: "Table view", onClick: onTableView },
    { label: "Object tree", onClick: onObjectTree },
    { kind: "divider" },
    { label: "Collaborate…", icon: <CollabIcon size={28} />, onClick: onCollaborate, testId: "chart-menu-collaborate" },
    ...(removals.length ? [{ kind: "divider" } as TvMenuItem, ...removals] : []),
    { kind: "divider" },
    { label: "Settings…", icon: <MenuSettingsIcon />, onClick: onSettings },
  ];
  return <TvMenu items={items} position={pos} isDark={theme === "dark"} onClose={onClose} ariaLabel="Chart" testId="chart-context-menu" />;
}

// The crosshair's bar for the legend: a tiny external store (see hoverStore above)
type HoverState = { bar: any; emas: Record<string, any> };
function createHoverStore() {
  let state: HoverState = { bar: null, emas: {} };
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set: (next: HoverState) => { state = next; subs.forEach(f => f()); },
    subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
  };
}
function HoverScope({ store, render }: { store: ReturnType<typeof createHoverStore>; render: (h: HoverState) => ReactNode }) {
  const h = useSyncExternalStore(store.subscribe, store.get, store.get);
  return <>{render(h)}</>;
}
