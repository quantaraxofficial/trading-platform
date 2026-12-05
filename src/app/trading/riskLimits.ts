// Risk limits and the kill switch (premium with live replay): a daily loss limit, a cap on open
// positions and on one order's quantity. When a limit is hit, orders that would open or add to a
// position are rejected (closing, reducing and brackets always go through). The kill switch
// closes every position, cancels every working order and blocks new ones until the next day.
// Checked inside the engine for every order (trading/engine.ts setRiskGuard), so the ticket,
// one-click buttons, the DOM, chart orders and voice all obey it.

import { makeStore } from "./settings";
import { setRiskGuard, type EngineState, type OrderRequest } from "./engine";
import { engine } from "./store";
import { hasExtras } from "@/lib/access";

export interface RiskLimits {
  enabled: boolean;
  dailyLossLimit: number | null;     // money, realised today
  maxOpenPositions: number | null;   // symbols with a position
  maxOrderQty: number | null;        // one order's quantity
  killedUntil: number | null;        // kill switch: blocked until this time (the next midnight)
}

export const riskLimits = makeStore<RiskLimits>("tv:riskLimits", {
  enabled: false, dailyLossLimit: null, maxOpenPositions: null, maxOrderQty: null, killedUntil: null,
});

const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const nextMidnight = () => startOfToday() + 86_400_000;

export function todaysRealised(s: EngineState = engine.getState(), accId = s.activeAccountId): number {
  const from = startOfToday();
  const b = s.books[accId];
  if (!b) return 0;
  return b.trades.reduce((sum, t) => sum + (t.exitTime !== undefined && t.exitTime >= from ? t.pnl ?? 0 : 0), 0);
}

export function killActive(): boolean {
  const k = riskLimits.get().killedUntil;
  return !!k && Date.now() < k;
}

// Why an order that opens / adds is refused, or null
export function riskBlock(s: EngineState, accId: string, req: OrderRequest): string | null {
  if (!hasExtras()) return null;
  if (killActive()) return "Kill switch is on: no new trades until tomorrow";
  const r = riskLimits.get();
  if (!r.enabled) return null;
  if (r.maxOrderQty && req.qty > r.maxOrderQty + 1e-9) return `Risk limit: order quantity above ${r.maxOrderQty}`;
  if (r.dailyLossLimit && todaysRealised(s, accId) <= -Math.abs(r.dailyLossLimit)) return `Risk limit: daily loss of $${Math.abs(r.dailyLossLimit)} reached`;
  const b = s.books[accId];
  if (r.maxOpenPositions && b && !b.positions.some(p => p.symbol === req.symbol) && b.positions.length >= r.maxOpenPositions) {
    return `Risk limit: at most ${r.maxOpenPositions} open position${r.maxOpenPositions === 1 ? "" : "s"}`;
  }
  return null;
}

// Closes everything, cancels working orders, blocks new trades until midnight
export function killSwitch(): string {
  const s = engine.getState();
  const b = s.books[s.activeAccountId];
  let closed = 0, cancelled = 0;
  if (b) {
    for (const o of b.orders.filter(o => o.status === "working" && o.role === "entry")) { engine.cancelOrder(o.id); cancelled++; }
    for (const p of [...b.positions]) { if (engine.closePosition(p.symbol).ok) closed++; }
  }
  riskLimits.set({ killedUntil: nextMidnight() });
  return `Kill switch on: ${closed} position${closed === 1 ? "" : "s"} closed, ${cancelled} order${cancelled === 1 ? "" : "s"} cancelled, no new trades until tomorrow`;
}
export function releaseKillSwitch() { riskLimits.set({ killedUntil: null }); }

setRiskGuard(riskBlock);
