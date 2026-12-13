"use client";

// A short animation when a take profit or a stop loss fills, or a position is closed otherwise (a time
// exit: "Profit booked" / "Loss booked") (premium with live replay), in a backtest
// session and in live front-testing alike (both trade through the paper engine): a take profit bursts
// green with confetti and a tick, a stop loss flashes red and shakes. About 1.6 s, then gone; it
// doesn't block the chart (no pointer events). Settings → Trading → "Animate take profit / stop loss
// hits" turns it off (tradingSettings.exitFx).

import React, { useEffect, useState } from "react";
import { engine } from "./store";
import { hasExtras } from "@/lib/access";
import { tradingSettings } from "./settings";
import { formatPrice } from "./instruments";

// kind: tp / sl (a take profit or stop loss filled), win / loss (a position closed any other way —
// by hand, at a time, by a session's end —: profit booked or loss booked, with its P&L)
type Fx = { id: string; kind: "tp" | "sl" | "win" | "loss"; symbol: string; price?: number; precision: number; pnl?: number };

const CSS = `
@keyframes tpfx-pop { 0% { transform: translate(-50%,-50%) scale(.4); opacity: 0 } 18% { transform: translate(-50%,-50%) scale(1.08); opacity: 1 } 30% { transform: translate(-50%,-50%) scale(1) } 80% { opacity: 1 } 100% { transform: translate(-50%,-60%) scale(.96); opacity: 0 } }
@keyframes tpfx-ring { 0% { transform: translate(-50%,-50%) scale(.3); opacity: .9 } 100% { transform: translate(-50%,-50%) scale(2.6); opacity: 0 } }
@keyframes tpfx-bit { 0% { transform: translate(0,0) rotate(0); opacity: 1 } 100% { transform: translate(var(--dx), var(--dy)) rotate(var(--r)); opacity: 0 } }
@keyframes slfx-shake { 0%,100% { transform: translateX(0) } 10%,50% { transform: translateX(-10px) } 30%,70% { transform: translateX(10px) } 85% { transform: translateX(-4px) } }
@keyframes slfx-fade { 0% { opacity: 0 } 12% { opacity: 1 } 80% { opacity: 1 } 100% { opacity: 0 } }
@keyframes bookfx-up { 0% { transform: translate(-50%,-30%) scale(.7); opacity: 0 } 18% { transform: translate(-50%,-50%) scale(1.05); opacity: 1 } 80% { transform: translate(-50%,-55%) scale(1); opacity: 1 } 100% { transform: translate(-50%,-75%); opacity: 0 } }
@keyframes bookfx-down { 0% { transform: translate(-50%,-70%) scale(.9); opacity: 0 } 15% { transform: translate(-50%,-50%); opacity: 1 } 80% { transform: translate(-50%,-45%); opacity: 1 } 100% { transform: translate(-50%,-25%); opacity: 0 } }
@keyframes slfx-edge { 0% { opacity: 0 } 15% { opacity: .55 } 100% { opacity: 0 } }
`;

export default function ExitHitFx() {
  const [fx, setFx] = useState<Fx[]>([]);
  useEffect(() => engine.onNotice(n => {
    if (n.kind !== "executed" || !hasExtras()) return;
    if (tradingSettings.get().exitFx === false) return;
    const tp = /^Take Profit/i.test(n.orderLabel), sl = /^Stop Loss/i.test(n.orderLabel);
    if (!tp && !sl) return;
    show({ id: n.id, kind: tp ? "tp" : "sl", symbol: n.symbol, price: n.price, precision: n.precision });
  }), []);
  const show = (f: Fx) => {
    setFx(prev => [...prev.slice(-2), f]);
    setTimeout(() => setFx(prev => prev.filter(x => x.id !== f.id)), 1700);
  };
  // Time exits: a trade that closes on an order that isn't its take profit or stop loss
  useEffect(() => {
    let seen: Set<string> | null = null, acc = "";
    const check = () => {
      const s = engine.getState();
      const b = s.books?.[s.activeAccountId];
      if (!b) return;
      const closed = b.trades.filter(t => t.exitTime !== undefined);
      // (what was already closed when the account came up isn't new)
      if (!seen || acc !== s.activeAccountId) { seen = new Set(closed.map(t => t.id)); acc = s.activeAccountId; return; }
      for (const t of closed) {
        if (seen.has(t.id)) continue;
        seen.add(t.id);
        const o = b.orders.find(x => x.id === t.exitOrderId);
        if (o && (o.role === "tp" || o.role === "sl")) continue;
        if (!hasExtras() || tradingSettings.get().exitFx === false) continue;
        const pnl = t.pnl ?? 0;
        show({ id: `x${t.id}`, kind: pnl >= 0 ? "win" : "loss", symbol: t.symbol, price: t.exitPrice, precision: 5, pnl });
      }
    };
    check();
    return engine.subscribe(check);
  }, []);
  if (!fx.length) return null;
  return (
    <div aria-live="polite" style={{ position: "fixed", inset: 0, pointerEvents: "none", zIndex: 4000 }}>
      <style>{CSS}</style>
      {fx.map(f => f.kind === "tp" ? <Tp key={f.id} f={f} /> : f.kind === "sl" ? <Sl key={f.id} f={f} /> : <Booked key={f.id} f={f} />)}
    </div>
  );
}

const label = (f: Fx) => `${f.symbol}${f.price != null ? ` @ ${formatPrice(f.price, f.precision)}` : ""}`;

function Tp({ f }: { f: Fx }) {
  const bits = Array.from({ length: 22 }, (_, i) => {
    const a = (i / 22) * Math.PI * 2, d = 120 + (i % 5) * 28;
    return { dx: `${Math.cos(a) * d}px`, dy: `${Math.sin(a) * d}px`, r: `${(i * 67) % 360}deg`, c: ["#089981", "#22c55e", "#ffd400", "#2962FF", "var(--tv-color-accent)"][i % 5] };
  });
  return (
    <>
      <div style={{ position: "absolute", left: "50%", top: "45%", width: 160, height: 160, borderRadius: "50%", border: "4px solid #089981", animation: "tpfx-ring .9s ease-out forwards" }} />
      <div style={{ position: "absolute", left: "50%", top: "45%" }}>
        {bits.map((b, i) => <span key={i} style={{ position: "absolute", width: 8, height: 12, borderRadius: 2, background: b.c, ["--dx" as any]: b.dx, ["--dy" as any]: b.dy, ["--r" as any]: b.r, animation: "tpfx-bit 1.2s cubic-bezier(.15,.7,.3,1) forwards" }} />)}
      </div>
      <div data-testid="exit-fx-tp" style={{ position: "absolute", left: "50%", top: "45%", padding: "14px 22px", borderRadius: 14, background: "rgba(8,153,129,.95)", color: "#fff", boxShadow: "0 10px 40px rgba(8,153,129,.5)", textAlign: "center", animation: "tpfx-pop 1.6s ease forwards" }}>
        <div style={{ fontSize: 30, lineHeight: 1 }}>✓</div>
        <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>Take profit hit</div>
        <div style={{ fontSize: 12, opacity: .9 }}>{label(f)}</div>
      </div>
    </>
  );
}

function Sl({ f }: { f: Fx }) {
  return (
    <>
      <div style={{ position: "absolute", inset: 0, boxShadow: "inset 0 0 120px 30px rgba(242,54,69,.7)", animation: "slfx-edge 1.2s ease-out forwards" }} />
      <div data-testid="exit-fx-sl" style={{ position: "absolute", left: "50%", top: "45%", transform: "translate(-50%,-50%)", animation: "slfx-fade 1.6s ease forwards" }}>
        <div style={{ padding: "14px 22px", borderRadius: 14, background: "rgba(242,54,69,.95)", color: "#fff", boxShadow: "0 10px 40px rgba(242,54,69,.5)", textAlign: "center", animation: "slfx-shake .5s ease" }}>
          <div style={{ fontSize: 30, lineHeight: 1 }}>✕</div>
          <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>Stop loss hit</div>
          <div style={{ fontSize: 12, opacity: .9 }}>{label(f)}</div>
        </div>
      </div>
    </>
  );
}

// A time exit: "Profit booked" rising in green with coins, or "Loss booked" sinking in red, with the P&L
function Booked({ f }: { f: Fx }) {
  const win = f.kind === "win";
  const money = `${win ? "+" : "−"}$${Math.abs(f.pnl ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  return (
    <>
      {win && <div style={{ position: "absolute", left: "50%", top: "45%" }}>
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} style={{ position: "absolute", left: (i - 5) * 22, top: 30, width: 14, height: 14, borderRadius: "50%", background: "#ffd400", boxShadow: "inset -2px -2px 0 #c9a400",
            ["--dx" as any]: `${(i - 5) * 6}px`, ["--dy" as any]: `${-140 - (i % 3) * 30}px`, ["--r" as any]: "0deg", animation: `tpfx-bit 1.3s ${i * 0.05}s ease-out forwards` }} />
        ))}
      </div>}
      <div data-testid={win ? "exit-fx-profit" : "exit-fx-loss"} style={{ position: "absolute", left: "50%", top: "45%", transform: "translate(-50%,-50%)",
        animation: `${win ? "bookfx-up" : "bookfx-down"} 1.6s ease forwards` }}>
        <div style={{ padding: "14px 22px", borderRadius: 14, background: win ? "rgba(8,153,129,.95)" : "rgba(242,54,69,.95)", color: "#fff", textAlign: "center",
          boxShadow: `0 10px 40px ${win ? "rgba(8,153,129,.5)" : "rgba(242,54,69,.5)"}` }}>
          <div style={{ fontSize: 26, lineHeight: 1 }}>{win ? "⏱ ↑" : "⏱ ↓"}</div>
          <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>{win ? "Profit booked" : "Loss booked"}</div>
          <div style={{ fontSize: 16, fontWeight: 700 }}>{money}</div>
          <div style={{ fontSize: 12, opacity: .9 }}>{label(f)}</div>
        </div>
      </div>
    </>
  );
}
