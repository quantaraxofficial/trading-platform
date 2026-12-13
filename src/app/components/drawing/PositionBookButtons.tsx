"use client";

// Beside a Long / Short Position that places orders (a backtest session's option), once it has been
// moved or resized: Book (its order — or its filled position's take profit / stop loss — takes the
// drawing's new levels) and ✕ (keep the booked levels). lib/positionOrders keeps what's waiting.

import { useEffect, useState, useSyncExternalStore } from "react";
import type { IChartApi } from "@/app/lib/chart-engine";
import { awaitingEnter, bookPositionDrawing, discardPendingBook, enterPositionDrawing, pendingBooks, subscribePendingBooks } from "@/app/lib/positionOrders";

let ver = 0;
const sub = (f: () => void) => subscribePendingBooks(() => { ver++; f(); });

export default function PositionBookButtons({ chart, series }: { chart: IChartApi | null; series: any }) {
  useSyncExternalStore(sub, () => ver, () => 0);
  const [, setTick] = useState(0);
  const books = pendingBooks();
  const enters = awaitingEnter();
  const list = [...enters.map(d => ({ d, enter: true })), ...books.filter(b => !enters.some(e => e.id === b.id)).map(d => ({ d, enter: false }))];
  // (follows scrolling / zooming while one is waiting)
  useEffect(() => {
    if (!chart || !list.length) return;
    const f = () => setTick(t => t + 1);
    chart.timeScale().subscribeVisibleLogicalRangeChange(f);
    const iv = setInterval(f, 500);
    return () => { clearInterval(iv); try { chart.timeScale().unsubscribeVisibleLogicalRangeChange(f); } catch { /* gone */ } };
  }, [chart, list.length]);
  if (!chart || !series || !list.length) return null;
  let leftScale = 0;
  try { leftScale = chart.priceScale("left").width() || 0; } catch { /* none */ }
  return (<>
    {list.map(({ d, enter }) => {
      const [entry, right] = d.points || [];
      if (!entry || !right) return null;
      const x = chart.timeScale().logicalToCoordinate(Math.max(entry.logical, right.logical) as any);
      const y = series.priceToCoordinate(entry.price);
      if (x == null || y == null) return null;
      const long = d.type === "long_position";
      // (beside its right edge; inside it when the chart has no room there — a position drawn up to the price scale)
      const paneW = chart.timeScale().width();
      const left = x + 8 + 96 <= paneW ? x + leftScale + 8 : Math.max(leftScale + 4, x + leftScale - 104);
      return (
        <div key={d.id} data-name="position-book" onMouseDown={e => e.stopPropagation()}
          style={{ position: "absolute", left, top: enter ? y + 5 : y - 13, zIndex: 30, display: "flex", gap: 4 }}>
          {enter ? (
          <button type="button" data-name="position-enter" onClick={() => enterPositionDrawing(d.id)} title="Enter the trade: sized so the stop loss risks your risk per trade, with this take profit and stop loss"
            style={{ height: 26, padding: "0 12px", borderRadius: 4, border: "none", background: long ? "#089981" : "#F23645", color: "#fff", fontWeight: 700, fontSize: 12, cursor: "pointer", boxShadow: "0 2px 6px rgba(0,0,0,.25)", display: "flex", alignItems: "center", gap: 5 }}>
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6.5l2.5 2.5L10 3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>Enter</button>
          ) : (<>
          <button type="button" onClick={() => bookPositionDrawing(d.id)} title="Book the trade at the drawing's new entry, take profit and stop loss"
            style={{ height: 26, padding: "0 12px", borderRadius: 4, border: "none", background: long ? "#089981" : "#F23645", color: "#fff", fontWeight: 700, fontSize: 12, cursor: "pointer", boxShadow: "0 2px 6px rgba(0,0,0,.25)" }}>Book</button>
          <button type="button" aria-label="Keep the booked levels" title="Keep the booked levels" onClick={() => discardPendingBook(d.id)}
            style={{ height: 26, width: 26, borderRadius: 4, border: "1px solid var(--tv-color-border)", background: "var(--tv-color-pane-bg)", color: "var(--tv-color-text)", cursor: "pointer" }}>✕</button>
          </>)}
        </div>
      );
    })}
  </>);
}
