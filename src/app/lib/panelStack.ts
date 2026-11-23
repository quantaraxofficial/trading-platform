"use client";

// Which of the chart's big panels is on top: the one opened (or clicked) last. The Pine Editor (over
// the right of the chart) and the bottom panel (Strategy report, trading…) share BASE and go above each
// other in the order they were raised, so a panel opened after another is never under it.
import { useSyncExternalStore } from "react";

const BASE = 2100;
let counter = 0;
const order: Record<string, number> = {};
const subs = new Set<() => void>();

export function raisePanel(id: string) {
  if (order[id] === counter && counter > 0) return;   // (already on top)
  order[id] = ++counter;
  subs.forEach(f => f());
}

// The panel's z-index now: BASE plus its place in the order (never raised: just BASE)
export function usePanelZ(id: string): number {
  return useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => BASE + (order[id] ? Object.values(order).filter(v => v <= order[id]).length : 0), () => BASE);
}
