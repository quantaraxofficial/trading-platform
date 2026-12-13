"use client";

// Every keyboard shortcut on the site, each one changeable by the user (Keyboard shortcuts dialog,
// Ctrl + /). Two kinds of action:
//   "built-in": a shortcut the page's own handlers already know (Alt+T trend line, Ctrl+Z…). When the
//               user gives it other keys, pressing those keys sends the handler its original keys,
//               and the original keys stop doing it (so they're free for something else).
//   "run":      an action run from here: every drawing tool, the order flow tools, …
// A shortcut is written "Ctrl+Alt+Shift+K": modifiers in that order, then the key (a letter, a digit,
// or a key name: Delete, Escape, /, ArrowUp…). Ctrl is ⌘ on a Mac. Kept in this browser.

import { DRAWING_TOOLS } from "../components/drawing/toolCatalog";
import { FEATURE_SHORTCUTS } from "./appShortcuts";

export type ShortcutAction = { id: string; label: string; group: string; def: string; kind: "builtin" | "run"; fixed?: boolean; premium?: boolean; run?: () => void };

const KEY = "tp-shortcuts";
const ev = (name: string, detail?: unknown) => () => window.dispatchEvent(new CustomEvent(name, { detail }));

// The page's own handlers (keep in step with them: ChartApp, ChartContainer, DrawingContext)
const BUILTIN: [string, string, string, boolean?][] = [
  ["General", "Quick search", "Ctrl+K"],
  ["General", "Keyboard shortcuts", "Ctrl+/"],
  ["General", "Indicators, metrics, and strategies", "/"],
  ["General", "Change interval", "0–9", true],
  ["General", "Change symbol", "A–Z", true],
  ["General", "Go to date", "Alt+G"],
  ["General", "Reset chart view", "Alt+R"],
  ["General", "Hide or show panels", "Shift+F"],
  ["General", "Close dialog / show panels", "Escape", true],
  ["Alerts and trading", "Create alert", "Alt+A"],
  ["Alerts and trading", "Add symbol to watchlist", "Alt+W"],
  ["Alerts and trading", "Open watchlist", "Shift+W"],
  ["Alerts and trading", "Market buy", "Shift+B"],
  ["Alerts and trading", "Market sell", "Shift+S"],
  ["Chart snapshot", "Download chart image", "Ctrl+Alt+S"],
  ["Chart snapshot", "Copy chart image", "Ctrl+Shift+S"],
  ["Chart snapshot", "Copy link to the chart image", "Alt+S"],
  ["Drawings", "Undo", "Ctrl+Z"],
  ["Drawings", "Redo", "Ctrl+Y"],
  ["Drawings", "Select all drawings", "Ctrl+A"],
  ["Drawings", "Copy drawings", "Ctrl+C"],
  ["Drawings", "Paste drawings", "Ctrl+V"],
  ["Drawings", "Remove selected drawings", "Delete"],
  ["Drawings", "Hide all drawings", "Ctrl+Alt+H"],
];
// drawing tools the drawing handler already selects by key
const TOOL_BUILTIN: Record<string, string> = {
  trendline: "Alt+T", horizontal_line: "Alt+H", horizontal_ray: "Alt+J", vertical_line: "Alt+V", cross_line: "Alt+C",
  fibonacci: "Alt+F", eraser: "Alt+E", brush: "Alt+B", rectangle: "Alt+Shift+R",
};
// the other tools' defaults
const TOOL_DEFAULT: Record<string, string> = {
  cross: "Ctrl+Alt+1", dot: "Ctrl+Alt+2", arrow_cursor: "Ctrl+Alt+3", demonstration: "Ctrl+Alt+4", magic: "Ctrl+Alt+5",
  ray: "Ctrl+Alt+R", info_line: "Ctrl+Alt+I", extended_line: "Ctrl+Alt+X", trend_angle: "Ctrl+Alt+A",
  long_position: "Ctrl+Alt+L", short_position: "Ctrl+Alt+K", highlighter: "Ctrl+Alt+G", arrow_marker: "Ctrl+Alt+B",
  arrow: "Ctrl+Alt+W", arrow_mark_up: "Ctrl+Alt+ArrowUp", arrow_mark_down: "Ctrl+Alt+ArrowDown",
  rotated_rectangle: "Ctrl+Alt+Q", path: "Ctrl+Alt+P", circle: "Ctrl+Alt+O", ellipse: "Ctrl+Alt+E", polyline: "Ctrl+Alt+Y",
  triangle: "Ctrl+Alt+T", arc: "Ctrl+Alt+J", curve: "Ctrl+Alt+U", double_curve: "Ctrl+Alt+D", text: "Ctrl+Alt+N", measure: "Ctrl+Alt+M",
};
const ORDER_FLOW: [string, string][] = [["delta", "Delta"], ["cvd", "Cumulative delta (CVD)"], ["speed", "Speed of tape"], ["big", "Big trades"], ["iceberg", "Icebergs"], ["panel", "Order flow panel"], ["liq", "Liquidations"], ["walls", "Order book walls"]];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

let cache: ShortcutAction[] | null = null;
export function shortcutActions(): ShortcutAction[] {
  if (cache) return cache;
  const out: ShortcutAction[] = BUILTIN.map(([group, label, def, fixed]) => ({ id: `b:${slug(label)}`, label, group, def, kind: "builtin", fixed }));
  for (const f of FEATURE_SHORTCUTS) out.push({ id: `f:${f.code}`, label: f.label, group: "VelorisCharts features", def: f.keys.join("+").replace(/^(.*)$/, s => s), kind: "builtin", premium: f.premium });
  // every drawing tool; the ones without a default after the named ones get Ctrl+Alt+Shift+letter
  const used = new Set(out.map(a => a.def).concat(Object.values(TOOL_BUILTIN), Object.values(TOOL_DEFAULT)));
  const spare = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map(l => `Ctrl+Alt+Shift+${l}`).filter(c => !used.has(c));
  for (const t of DRAWING_TOOLS) {
    if (TOOL_BUILTIN[t.type]) out.push({ id: `t:${t.type}`, label: t.label, group: "Drawing tools", def: TOOL_BUILTIN[t.type], kind: "builtin" });
    else out.push({ id: `t:${t.type}`, label: t.label, group: "Drawing tools", def: TOOL_DEFAULT[t.type] ?? spare.shift() ?? "", kind: "run", run: ev("tv:select-tool", { type: t.type }) });
  }
  ORDER_FLOW.forEach(([k, label], i) => out.push({ id: `o:${k}`, label: `${label} on / off`, group: "Order flow (crypto)", def: `Alt+Shift+${i + 1}`, kind: "run", premium: true, run: ev("tv:order-flow-toggle", { tool: k }) }));
  cache = out;
  return out;
}

// ---- the user's own keys ----
type Overrides = Record<string, string>;      // id -> keys ("" = none)
let overrides: Overrides = (() => { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; } })();
const listeners = new Set<() => void>();
export const onShortcutsChange = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const keysOf = (a: ShortcutAction) => (a.id in overrides ? overrides[a.id] : a.def);
export function setKeys(id: string, keys: string | null) {
  const next = { ...overrides };
  const a = shortcutActions().find(x => x.id === id);
  if (keys === null || (a && keys === a.def)) delete next[id]; else next[id] = keys;
  overrides = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage off */ }
  listeners.forEach(f => f());
}
export function resetAllKeys() { overrides = {}; try { localStorage.removeItem(KEY); } catch { /* off */ } listeners.forEach(f => f()); }
export const isChanged = (a: ShortcutAction) => a.id in overrides;
/** the action already on these keys (not `except`) */
export const actionOnKeys = (keys: string, except?: string) => keys ? shortcutActions().find(a => a.id !== except && !a.fixed && keysOf(a) === keys) : undefined;

// ---- keys ----
const CODE_NAME: Record<string, string> = { Slash: "/", Backslash: "\\", Period: ".", Comma: ",", Semicolon: ";", Quote: "'", BracketLeft: "[", BracketRight: "]", Minus: "-", Equal: "=", Backquote: "`", Space: "Space" };
export function keyName(e: KeyboardEvent): string {
  if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
  if (/^Digit\d$/.test(e.code)) return e.code.slice(5);
  if (/^Numpad\d$/.test(e.code)) return e.code.slice(6);
  return CODE_NAME[e.code] ?? (e.key === "Del" ? "Delete" : e.key);
}
export function comboOf(e: KeyboardEvent): string {
  const k = keyName(e);
  if (["Control", "Alt", "Shift", "Meta", "AltGraph"].includes(k)) return "";
  return [(e.ctrlKey || e.metaKey) && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", k].filter(Boolean).join("+");
}
// The event the page's handler expects for keys written as above
function synth(keys: string, like: KeyboardEvent): KeyboardEvent {
  const parts = keys.split("+");
  const k = parts[parts.length - 1];
  const has = (m: string) => parts.slice(0, -1).includes(m);
  const shift = has("Shift");
  let code = k, key = k;
  if (/^[A-Z]$/.test(k)) { code = `Key${k}`; key = shift ? k : k.toLowerCase(); }
  else if (/^\d$/.test(k)) { code = `Digit${k}`; }
  else { const c = Object.entries(CODE_NAME).find(([, v]) => v === k); if (c) { code = c[0]; key = k === "Space" ? " " : k; } }
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || "");
  return new KeyboardEvent(like.type, { key, code, ctrlKey: has("Ctrl") && !mac, metaKey: has("Ctrl") && mac, altKey: has("Alt"), shiftKey: shift, bubbles: true, cancelable: true, composed: true });
}

// The page's handler for the user's keys (ChartApp): first in line (capture on window)
const sent = new WeakSet<Event>();
export function installShortcutRemapper(get: () => { extras: boolean }) {
  const onKey = (e: KeyboardEvent) => {
    if (sent.has(e) || e.repeat && e.type !== "keydown") return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest?.(".monaco-editor,[data-shortcut-capture]"))) return;
    const combo = comboOf(e);
    if (!combo) return;
    const acts = shortcutActions();
    const a = acts.find(x => !x.fixed && keysOf(x) === combo);
    if (a) {
      if (a.premium && !get().extras) return;
      if (a.kind === "run") { e.preventDefault(); e.stopImmediatePropagation(); if (e.type === "keydown" && !e.repeat) a.run?.(); return; }
      if (keysOf(a) === a.def) return;                     // (its own keys: the handler takes it)
      e.preventDefault(); e.stopImmediatePropagation();
      const s = synth(a.def, e); sent.add(s);
      (t || document.body).dispatchEvent(s);
      return;
    }
    // keys whose built-in action was moved elsewhere do nothing now
    if (acts.some(x => x.kind === "builtin" && !x.fixed && x.def === combo && keysOf(x) !== combo)) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  window.addEventListener("keydown", onKey, true);
  return () => window.removeEventListener("keydown", onKey, true);
}
