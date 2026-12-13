// A backtest session's option "Long / Short Position drawings place orders" (sessions.ts
// positions_as_orders): while such a session runs, drawing a Long or Short Position places that
// trade in the session's account (its entry, take profit and stop loss, and the quantity the drawing
// shows: market when the entry is at the price now, limit or stop otherwise). Moving the drawing's
// lines moves the order (or, once filled, the position's TP / SL); deleting a drawing whose order
// hasn't filled cancels it. The drawing keeps its order's id (orderId), so this survives a reload.
import { engine } from "../trading/store";
import { activeBook } from "../trading/engine";
import { qtyStepOf } from "../trading/instruments";
import { inBacktestSession, positionsAsOrdersOn, sessionBalance, sessionInitialBalance } from "../analytics/sessions";

type Pt = { logical: number; price: number };
interface PositionDrawing {
  id: string; type: string; points: Pt[];
  accountSize?: number; risk?: number; riskType?: string; lotSize?: number; qtyPrecision?: string;
  orderId?: string; orderSymbol?: string; awaitEnter?: boolean;
}

// A trading game being played (components/games/GamePlayer) turns it on too, in the game's own account,
// sized from that account's equity at the same risk per trade
let gameOrders = false;
export function setGamePositionOrders(on: boolean) { gameOrders = on; }
let gameRisk = false;   // a game being played sizes tickets at its risk per trade
export function setGameRisk(on: boolean) { gameRisk = on; }
export const gamePositionOrdersOn = () => gameOrders;
const ordersOn = () => gameOrders || positionsAsOrdersOn();
const gameEquity = () => { try { const st = engine.getState(); const a = st.accounts.find(x => x.id === st.activeAccountId); return a ? a.balance : 0; } catch { return 0; } };

const isPosition = (d: { type?: string }) => d.type === "long_position" || d.type === "short_position";
const chartSymbol = () => String((window as any).__chartDataKey || "").split("|")[0];
const notify = (text: string) => window.dispatchEvent(new CustomEvent("tv:toast", { detail: { text } }));

// the drawing's entry / target / stop and the quantity it shows (as PositionTool works it out)
function plan(d: PositionDrawing, symbol: string) {
  const [entryPt, , targetPt, stopPt] = d.points || [];
  if (!entryPt || !targetPt || !stopPt) return null;
  const entry = entryPt.price, tp = targetPt.price, sl = stopPt.price;
  const stopDist = Math.abs(entry - sl);
  const accountSize = d.accountSize ?? 1000, risk = d.risk ?? 25, lot = d.lotSize ?? 1;
  const riskAmount = (d.riskType ?? "%") === "%" ? accountSize * risk / 100 : risk;
  const step = !d.qtyPrecision || d.qtyPrecision === "Default" ? qtyStepOf(symbol) : Math.pow(10, -Number(d.qtyPrecision));
  const raw = stopDist > 0 && lot > 0 ? riskAmount / (stopDist * lot) : 0;
  const qty = Math.floor(raw / step + 1e-9) * step;
  return { side: d.type === "long_position" ? "buy" as const : "sell" as const, entry, tp, sl, qty };
}

function orderType(side: "buy" | "sell", entry: number, price: number): "market" | "limit" | "stop" {
  if (!(price > 0) || Math.abs(entry - price) <= price * 0.0002) return "market";
  if (side === "buy") return entry < price ? "limit" : "stop";
  return entry > price ? "limit" : "stop";
}

// The risk per trade in a backtest session (% of its balance): set on the replay bar (the session
// chip's Risk %), kept in "tv:sessionRiskPct" (synced), 1% until set. A position drawn is sized so its
// stop loses that much; moving the stop resizes a pending order to keep it.
const RISK_KEY = "tv:sessionRiskPct";
export function sessionRiskPct(): number {
  try { const v = parseFloat(localStorage.getItem(RISK_KEY) || ""); return v > 0 && v <= 100 ? v : 1; } catch { return 1; }
}
// What the risk % is of: the session's equity now, or its initial capital (10,000…) — "tv:sessionRiskBase"
const BASE_KEY = "tv:sessionRiskBase";
export type RiskBase = "equity" | "initial";
export function sessionRiskBase(): RiskBase { try { return localStorage.getItem(BASE_KEY) === "initial" ? "initial" : "equity"; } catch { return "equity"; } }
export function setSessionRiskBase(b: RiskBase) {
  try { localStorage.setItem(BASE_KEY, b); } catch { /* storage off */ }
  window.dispatchEvent(new CustomEvent("tv:session-risk-base", { detail: b }));
}
/** the amount the risk % is taken of: equity or the starting capital */
export const sessionRiskAmountBase = () => (sessionRiskBase() === "initial" && sessionInitialBalance() > 0 ? sessionInitialBalance() : sessionBalance());
/** in a backtest session: its risk % and the amount it's of (for new Long / Short Positions and tickets) */
export const sessionRisk = () => (gameOrders || gameRisk ? { pct: sessionRiskPct(), base: gameEquity() } : inBacktestSession() ? { pct: sessionRiskPct(), base: sessionRiskAmountBase() } : null);
export function setSessionRiskPct(v: number) {
  if (!(v > 0 && v <= 100)) return;
  try { localStorage.setItem(RISK_KEY, String(v)); } catch { /* storage off */ }
  window.dispatchEvent(new CustomEvent("tv:session-risk", { detail: v }));
}

// A new drawing doesn't trade straight away (the student's ask): it's sized from the session's balance
// at the risk per trade and waits, marked awaitEnter, while its take profit and stop loss are set. The
// Enter button beside it (PositionBookButtons) then places the trade — sized so the stop loses the
// risk per trade, the target at the drawing's reward : risk. After that only Book is offered.
function sizedFrom(d: PositionDrawing): PositionDrawing {
  return { ...d, accountSize: Math.round((gameOrders ? gameEquity() : sessionRiskAmountBase()) || 10000), risk: sessionRiskPct(), riskType: "%" };
}
const awaiting = new Map<string, PositionDrawing>();
export function positionDrawingAdded(d: PositionDrawing): Partial<PositionDrawing> | null {
  if (!isPosition(d) || !ordersOn() || !chartSymbol()) return null;
  const sized = sizedFrom(d);
  const add = { accountSize: sized.accountSize, risk: sized.risk, riskType: sized.riskType, awaitEnter: true };
  awaiting.set(d.id, { ...sized, ...add });
  bookPing();
  return add;
}
/** the drawings waiting for Enter (the drawing layer keeps it in step with its drawings: undo, delete, reload) */
export const awaitingEnter = () => Array.from(awaiting.values());
export function syncAwaitingEnter(drawings: PositionDrawing[]) {
  const on = ordersOn();
  const next = new Map<string, PositionDrawing>();
  if (on) for (const d of drawings) if (isPosition(d) && d.awaitEnter && !d.orderId) next.set(d.id, d);
  if (next.size === awaiting.size && Array.from(next).every(([k, v]) => awaiting.get(k) === v)) return;
  awaiting.clear(); next.forEach((v, k) => awaiting.set(k, v));
  bookPing();
}
// Enter: the trade is placed from the drawing as it is now; the drawing then gets its order's id
// ("tv:position-entered" — the drawing layer patches it)
export function enterPositionDrawing(id: string) {
  const d0 = awaiting.get(id);
  if (!d0) return;
  const symbol = chartSymbol();
  if (!symbol) return;
  const sized = sizedFrom(d0);
  const p = plan(sized, symbol);
  if (!p || !(p.qty > 0)) { notify("The position is too small to place: widen the stop or raise the risk"); return; }
  const price = engine.getState().quotes[symbol]?.price ?? 0;
  const type = orderType(p.side, p.entry, price);
  // (a market order fills at the price now, not the drawn entry: sized from there, so the stop still loses the risk set)
  if (type === "market" && price > 0 && Math.abs(price - p.sl) > 0 && Math.abs(p.entry - p.sl) > 0) {
    const step = !sized.qtyPrecision || sized.qtyPrecision === "Default" ? qtyStepOf(symbol) : Math.pow(10, -Number(sized.qtyPrecision));
    p.qty = Math.floor(p.qty * Math.abs(p.entry - p.sl) / Math.abs(price - p.sl) / step + 1e-9) * step;
    if (!(p.qty > 0)) { notify("The position is too small to place: widen the stop or raise the risk"); return; }
  }
  // (good till cancelled, as TradingView's chart orders are)
  const r = engine.placeOrder({ symbol, side: p.side, type, qty: p.qty, price: type === "market" ? undefined : p.entry, levels: [{ qty: p.qty, tp: p.tp, sl: p.sl }], tif: "GTD", expiresAt: Date.UTC(2100, 0, 1) });
  if (!r.ok) { notify(`Order not placed: ${r.error || "the account refused it"}`); return; }
  awaiting.delete(id);
  bookPing();
  entered.set(id, JSON.stringify(d0.points));
  notify(`${p.side === "buy" ? "Buy" : "Sell"} ${type} ${p.qty} entered (risking ${sized.risk}%)`);
  window.dispatchEvent(new CustomEvent("tv:position-entered", { detail: { id, patch: { accountSize: sized.accountSize, risk: sized.risk, riskType: sized.riskType, awaitEnter: false, orderId: r.orderId, orderSymbol: symbol } } }));
}
// (the levels each drawing was entered at: Book is offered once they're moved off them)
const entered = new Map<string, string>();

// a drawing moved or resized: its new levels wait for the Book button beside it (PositionBookButtons);
// Book places them — the pending order moves (entry, quantity, take profit, stop loss), or a filled
// position's take profit / stop loss move
const pendingBook = new Map<string, PositionDrawing>();
const bookSubs = new Set<() => void>();
// (deferred: drawings change inside React state updates, where other components mustn't be set)
let pingQueued = false;
const bookPing = () => { if (pingQueued) return; pingQueued = true; queueMicrotask(() => { pingQueued = false; bookSubs.forEach(f => f()); }); };
export const subscribePendingBooks = (f: () => void) => { bookSubs.add(f); return () => { bookSubs.delete(f); }; };
export const pendingBooks = () => Array.from(pendingBook.values());
export function positionDrawingChanged(d: PositionDrawing) {
  if (!isPosition(d) || !ordersOn()) return;
  if (d.awaitEnter && !d.orderId) { if (awaiting.has(d.id)) { awaiting.set(d.id, d); bookPing(); } return; }
  if (!d.orderId) return;
  if (entered.get(d.id) === JSON.stringify(d.points)) { discardPendingBook(d.id); return; }   // (the Enter patch itself isn't a move)
  pendingBook.set(d.id, d);
  bookPing();
}
export function discardPendingBook(id: string) { if (pendingBook.delete(id)) bookPing(); }
export function bookPositionDrawing(id: string) {
  const d = pendingBook.get(id);
  if (!d) return;
  pendingBook.delete(id);
  bookPing();
  entered.set(id, JSON.stringify(d.points));
  const symbol = d.orderSymbol || chartSymbol();
  const p = plan(d, symbol);
  if (!p || !(p.qty > 0)) { notify("The position is too small to book: widen the stop or raise the risk"); return; }
  const book = activeBook(engine.getState());
  const pending = book.orders.find(o => o.id === d.orderId);
  if (pending) {
    if (pending.type === "market") return;
    const price = engine.getState().quotes[symbol]?.price ?? 0;
    const t = orderType(p.side, p.entry, price);
    const r = engine.modifyOrder(d.orderId!, { price: p.entry, qty: p.qty, type: t === "market" ? (pending.type as "limit" | "stop") : t, levels: [{ qty: p.qty, tp: p.tp, sl: p.sl }] });
    notify((r as any)?.ok === false ? `Not booked: ${(r as any).error || "the account refused it"}` : "Booked: the order has the drawing's new entry, take profit and stop loss");
    return;
  }
  // filled: the position's exits take the drawing's lines
  const pos = book.positions.find(x => x.symbol === symbol);
  if (pos && pos.side === p.side) {
    const r = engine.setPositionExits(symbol, [{ qty: pos.qty, tp: p.tp, sl: p.sl }]);
    notify((r as any)?.ok === false ? `Not booked: ${(r as any).error || "the account refused it"}` : "Booked: the position's take profit and stop loss moved to the drawing's");
  } else notify("The drawing's trade is closed: nothing to book");
}

// a drawing deleted: its order goes too while it hasn't filled (a filled position stays open)
export function positionDrawingDeleted(d: PositionDrawing | undefined) {
  if (!d || !isPosition(d)) return;
  if (awaiting.delete(d.id)) bookPing();
  if (!d.orderId) return;
  discardPendingBook(d.id);
  const book = activeBook(engine.getState());
  if (book.orders.some(o => o.id === d.orderId)) { engine.cancelOrder(d.orderId); notify("The drawing's order was cancelled"); }
}

// Symbols whose trade a Long / Short Position drawing drives (the drawing has its order): the chart
// then doesn't draw that trade's own order / target / stop lines, so they show once, on the drawing,
// and are dragged there (positionDrawingChanged moves the order). Set by the drawing layer.
let linked = new Set<string>();
const linkedSubs = new Set<() => void>();
export function setLinkedPositionSymbols(symbols: string[]) {
  const next = new Set(symbols.map(s => s.toUpperCase()));
  if (next.size === linked.size && Array.from(next).every(s => linked.has(s))) return;
  linked = next;
  linkedSubs.forEach(f => f());
}
export const isLinkedPositionSymbol = (symbol: string) => linked.has((symbol || "").toUpperCase());
export const subscribeLinkedPositions = (f: () => void) => { linkedSubs.add(f); return () => { linkedSubs.delete(f); }; };
export const linkedPositionsVersion = () => linked;
