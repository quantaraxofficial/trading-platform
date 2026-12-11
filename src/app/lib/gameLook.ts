// A trading game's chart look (set by its organiser: theme, candle colours, background, grid, a
// clean layout) put on the player's chart while they play, and their own settings put back
// after. A copy of their own is kept in this browser until then, so a closed tab mid-game still
// gets them back on the next visit.

import { chartSettings, themeCanvas } from "./chartSettings";
import { CLASSIC_ID, siteThemeById, themeSettings } from "./siteThemes";
import type { GameLook } from "./games";

const BACKUP_KEY = "tv:gameLookBackup";

// The chart's parts an organiser can set one by one: [key, label, kind, extra]
export type LookPart = { key: string; label: string; kind: "color" | "bool" | "number" | "choice"; group: string; min?: number; max?: number; unit?: string; choices?: string[] };
export const LOOK_PARTS: LookPart[] = [
  { key: "background", label: "Background", kind: "color", group: "Canvas" },
  { key: "gridVert", label: "Vertical grid lines", kind: "color", group: "Canvas" },
  { key: "gridHorz", label: "Horizontal grid lines", kind: "color", group: "Canvas" },
  { key: "vertGrid", label: "Show vertical grid", kind: "bool", group: "Canvas" },
  { key: "horzGrid", label: "Show horizontal grid", kind: "bool", group: "Canvas" },
  { key: "crosshair", label: "Crosshair", kind: "color", group: "Canvas" },
  { key: "watermarkColor", label: "Watermark", kind: "color", group: "Canvas" },
  { key: "upColor", label: "Up body", kind: "color", group: "Candles" },
  { key: "borderUpColor", label: "Up border", kind: "color", group: "Candles" },
  { key: "wickUpColor", label: "Up wick", kind: "color", group: "Candles" },
  { key: "downColor", label: "Down body", kind: "color", group: "Candles" },
  { key: "borderDownColor", label: "Down border", kind: "color", group: "Candles" },
  { key: "wickDownColor", label: "Down wick", kind: "color", group: "Candles" },
  { key: "text", label: "Scale text", kind: "color", group: "Scales" },
  { key: "lines", label: "Scale lines", kind: "color", group: "Scales" },
  { key: "fontSize", label: "Font size", kind: "number", group: "Scales", min: 8, max: 40 },
  { key: "scalesPlacement", label: "Scales placement", kind: "choice", group: "Scales", choices: ["Auto", "Stack on the left", "Stack on the right"] },
  { key: "countdown", label: "Countdown to bar close", kind: "bool", group: "Scales" },
  { key: "timeFormat", label: "Time format", kind: "choice", group: "Scales", choices: ["24-hours", "12-hours"] },
  { key: "dayOfWeek", label: "Day of week on labels", kind: "bool", group: "Scales" },
  { key: "symbolName", label: "Symbol name label", kind: "bool", group: "Status line" },
  { key: "symbolValue", label: "Symbol last price label", kind: "bool", group: "Status line" },
  { key: "symbolLine", label: "Symbol last price line", kind: "bool", group: "Status line" },
  { key: "indicatorsName", label: "Indicator name labels", kind: "bool", group: "Status line" },
  { key: "indicatorsValue", label: "Indicator value labels", kind: "bool", group: "Status line" },
  { key: "marginTop", label: "Top margin", kind: "number", group: "Layout", min: 0, max: 80, unit: "%" },
  { key: "marginBottom", label: "Bottom margin", kind: "number", group: "Layout", min: 0, max: 80, unit: "%" },
  { key: "marginRight", label: "Right margin", kind: "number", group: "Layout", min: 0, max: 200, unit: "bars" },
];
const CANDLE_KEYS = ["upColor", "downColor", "borderUpColor", "borderDownColor", "wickUpColor", "wickDownColor"];

// An organiser's own chart, read into the parts above ("Copy my chart")
export function lookFromMyChart(): Record<string, string | number | boolean> {
  const cs: any = chartSettings.get();
  const out: Record<string, string | number | boolean> = {};
  for (const p of LOOK_PARTS) {
    const v = CANDLE_KEYS.includes(p.key) ? cs.candle?.[p.key] : p.key === "crosshair" ? cs.crosshair?.color : cs[p.key];
    if (v !== undefined && v !== null && v !== "") out[p.key] = v;
  }
  return out;
}

export function applyGameLook(look: GameLook) {
  const canvas = look.canvas || {};
  const touches = !!(look.theme || look.up || look.down || look.background || look.grid !== undefined || Object.keys(canvas).length);
  if (touches && !localStorage.getItem(BACKUP_KEY)) {
    try { localStorage.setItem(BACKUP_KEY, JSON.stringify(chartSettings.get())); } catch { /* full */ }
  }
  const cs = chartSettings.get();
  let patch: Record<string, any> = {};
  if (look.theme) {
    const t = siteThemeById(look.theme);
    if (t) patch = themeSettings(t.id, t.base, cs, themeCanvas) as any;
    else if (look.theme === "light" || look.theme === "dark") patch = themeSettings(CLASSIC_ID, look.theme, cs, themeCanvas) as any;
  }
  const candle = { ...cs.candle, ...(patch.candle || {}) };
  if (look.up || look.down) {
    const up = look.up || candle.upColor, down = look.down || candle.downColor;
    Object.assign(candle, { upColor: up, downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down });
  }
  if (look.background) Object.assign(patch, { backgroundType: "Solid", background: look.background, background2: look.background });
  if (look.grid !== undefined) Object.assign(patch, { vertGrid: look.grid, horzGrid: look.grid });
  // the parts set one by one win over the theme
  for (const [k, v] of Object.entries(canvas)) {
    if (CANDLE_KEYS.includes(k)) (candle as any)[k] = v;
    else if (k === "crosshair") patch.crosshair = { ...cs.crosshair, ...(patch.crosshair || {}), color: v };
    else if (k === "background") Object.assign(patch, { backgroundType: "Solid", background: v, background2: v });
    else patch[k] = v;
  }
  if (look.theme || look.up || look.down || CANDLE_KEYS.some(k => k in canvas)) patch.candle = candle;
  if (Object.keys(patch).length) chartSettings.set(patch as any);
  if (look.clean) window.dispatchEvent(new CustomEvent("tv:game-layout", { detail: { clean: true } }));
}

// The player's own settings back (also on the next page load after a game left unfinished)
export function restoreGameLook() {
  window.dispatchEvent(new CustomEvent("tv:game-layout", { detail: { clean: false } }));
  const saved = localStorage.getItem(BACKUP_KEY);
  if (!saved) return;
  localStorage.removeItem(BACKUP_KEY);
  // (a tick later: on a page load this runs before the page starts following the chart settings'
  // light / dark base, which would leave the page in the game's theme)
  setTimeout(() => { try { chartSettings.set(JSON.parse(saved)); } catch { /* broken copy: keep what's there */ } }, 0);
}
