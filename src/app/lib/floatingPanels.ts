// Floating panels (premium accounts with the extras): a right-hand panel (watchlist, alerts, object
// tree, collab, chats, notifications, backtest sessions, the voice assistant) double-clicked — its icon
// on the right toolbar, or its top — pops out into a window that can be dragged anywhere on the
// screen and resized; double-clicking its title puts it back. Where each one floats is kept in
// "tv:floatingPanels", a synced setting: it follows the account and goes into the settings file.

import { useSyncExternalStore } from "react";

export interface FloatRect { x: number; y: number; w: number; h: number; z: number }
type State = Record<string, FloatRect>;

const KEY = "tv:floatingPanels";
export const FLOAT_EVENT = "tv:float-panel";   // detail: { id } — float it (or dock it, if it floats)
const MIN_W = 240, MIN_H = 200;

let state: State = load();
const subs = new Set<() => void>();

function load(): State {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "{}");
    return v && typeof v === "object" ? v : {};
  } catch { return {}; }
}
function save(next: State) {
  state = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage off */ }
  subs.forEach(f => f());
}
// (another tab, or the account's settings arriving / a settings file applied)
if (typeof window !== "undefined") {
  window.addEventListener("storage", e => { if (e.key === KEY) { state = load(); subs.forEach(f => f()); } });
}

const topZ = () => Object.values(state).reduce((m, r) => Math.max(m, r.z || 0), 0);

// Kept on screen: at least its title bar reachable
export function fit(r: FloatRect): FloatRect {
  const W = typeof window !== "undefined" ? window.innerWidth : 1280, H = typeof window !== "undefined" ? window.innerHeight : 800;
  const w = Math.max(MIN_W, Math.min(r.w, W)), h = Math.max(MIN_H, Math.min(r.h, H));
  return { ...r, w, h, x: Math.max(0, Math.min(r.x, W - 80)), y: Math.max(0, Math.min(r.y, H - 40)) };
}

export function isFloating(id: string) { return !!state[id]; }

// Pops a panel out, near where it was docked (from: its docked box), or where it floated before
export function floatPanel(id: string, from?: DOMRect | null) {
  if (state[id]) return;
  const W = window.innerWidth;
  const w = Math.round(from?.width || 320), h = Math.round(Math.min(from?.height || 520, 560));
  const x = Math.round(from ? from.left - 40 : W - w - 120), y = Math.round(from ? from.top + 40 : 120);
  save({ ...state, [id]: fit({ x, y, w, h, z: topZ() + 1 }) });
}
export function dockPanel(id: string) {
  if (!state[id]) return;
  const next = { ...state };
  delete next[id];
  save(next);
}
export function togglePanel(id: string, from?: DOMRect | null) { if (state[id]) dockPanel(id); else floatPanel(id, from); }
export function moveFloat(id: string, r: Partial<FloatRect>) {
  if (!state[id]) return;
  save({ ...state, [id]: fit({ ...state[id], ...r }) });
}
export function bringToFront(id: string) {
  const r = state[id];
  if (!r || r.z === topZ()) return;
  save({ ...state, [id]: { ...r, z: topZ() + 1 } });
}

const NONE: State = {};   // (the server's snapshot: one object, as React wants)
export function useFloating(): State {
  return useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => state, () => NONE);
}
