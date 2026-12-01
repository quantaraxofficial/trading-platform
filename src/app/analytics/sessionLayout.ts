"use client";

// A backtest session has its own layout: the page's panels (lib/widgetLayout) and the chart grid
// (lib/layoutStore). While a session runs, changes to them are its own (kept per session in
// "tv:sessionLayout:<id>"); the live market view's layout is set aside when the session starts
// ("tv:liveLayoutBackup") and comes back when it ends — or on the next page load, if the tab closed
// in the middle of a session.

import { widgetLayout } from "../lib/widgetLayout";
import { layoutStore } from "../lib/layoutStore";

const BACKUP = "tv:liveLayoutBackup";
const keyOf = (id: number) => `tv:sessionLayout:${id}`;
type Snap = { widget: unknown; layout: ReturnType<typeof layoutStore.get>["working"] };

const read = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage off */ } };
const snap = (): Snap => ({ widget: widgetLayout.get(), layout: layoutStore.get().working });

function apply(s: Snap) {
  if (s.widget) widgetLayout.set(s.widget as any);
  if (s.layout) {
    const l = s.layout;
    // (with Autosave the named layout took the session's changes: it gets its own back too)
    layoutStore.set(st => ({ working: l, layouts: st.layouts.map(x => (x.id === l.id ? { ...l } : x)) }));
  }
}

let current: { id: number; unsubs: (() => void)[] } | null = null;

export function enterSessionLayout(id: number) {
  if (current?.id === id) return;
  if (current) leaveSessionLayout();
  if (!read(BACKUP)) write(BACKUP, snap());
  const mine = read<Snap>(keyOf(id));
  if (mine) apply(mine);
  const save = () => write(keyOf(id), snap());
  current = { id, unsubs: [widgetLayout.subscribe(save), layoutStore.subscribe(save)] };
}

export function leaveSessionLayout() {
  if (!current) return;
  current.unsubs.forEach(f => f());
  current = null;
  const live = read<Snap>(BACKUP);
  if (live) apply(live);
  try { localStorage.removeItem(BACKUP); } catch { /* storage off */ }
}

/** On a page load outside a session: a live layout left set aside (the tab closed mid-session) comes back */
export function restoreStrandedLiveLayout() {
  if (current) return;
  const live = read<Snap>(BACKUP);
  if (!live) return;
  apply(live);
  try { localStorage.removeItem(BACKUP); } catch { /* storage off */ }
}
