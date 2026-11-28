"use client";

// The weekly recap's report (lib/weeklyRecap): last week's closed trades against the week before —
// results, insights, the best and worst trades, by symbol, day, hour and side, streaks, holding time.
import React, { useEffect, useState } from "react";
import SiteNav from "../components/external/SiteNav";
import { weeklyRecap, type Recap, type RecapStats } from "../lib/weeklyRecap";

const money = (n: number) => `${n < 0 ? "-" : n > 0 ? "+" : ""}$${Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
const tone = (n: number) => (n > 0 ? "text-emerald-400" : n < 0 ? "text-rose-400" : "");
const card = "rounded-2xl border border-purple-800/50 bg-black/40 p-5";

function Stat({ label, value, sub, cls = "" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div className={card}>
      <div className="text-xs uppercase tracking-wide text-purple-300/70">{label}</div>
      <div className={`text-2xl font-bold mt-1 ${cls}`}>{value}</div>
      {sub && <div className="text-xs text-purple-300/70 mt-1">{sub}</div>}
    </div>
  );
}

function Bars({ rows }: { rows: { label: string; net: number; trades: number }[] }) {
  const max = Math.max(1, ...rows.map(r => Math.abs(r.net)));
  return (
    <div className="grid gap-2">
      {rows.map(r => (
        <div key={r.label} className="grid grid-cols-[90px_1fr_90px] items-center gap-3 text-sm">
          <span className="text-purple-200 truncate">{r.label}</span>
          <div className="h-3 rounded bg-purple-950/60 relative overflow-hidden">
            <div className={`absolute top-0 bottom-0 ${r.net >= 0 ? "bg-emerald-500/70 left-1/2" : "bg-rose-500/70 right-1/2"}`} style={{ width: `${(Math.abs(r.net) / max) * 50}%` }} />
            <div className="absolute top-0 bottom-0 left-1/2 w-px bg-purple-700/60" />
          </div>
          <span className={`text-right tabular-nums ${tone(r.net)}`}>{r.trades ? money(r.net) : "—"}</span>
        </div>
      ))}
    </div>
  );
}

const pct = (a: number, b: number) => (b ? `${a >= b ? "▲" : "▼"} vs ${b.toFixed(0)}%` : undefined);

export default function RecapPage() {
  const [r, setR] = useState<Recap | null>(null);
  useEffect(() => { setR(weeklyRecap()); }, []);
  const w: RecapStats | null = r?.week || null, p = r?.prev || null;
  const range = r ? `${new Date(r.from).toLocaleDateString([], { day: "numeric", month: "short" })} – ${new Date(r.to - 1).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}` : "";
  return (
    <div data-site-page className="min-h-screen bg-gradient-to-br from-black via-purple-950 to-black text-white" style={{ fontFamily: "Inter, sans-serif" }}>
      <SiteNav />
      <main className="max-w-6xl mx-auto px-4 pt-28 pb-12">
        <h1 className="text-3xl font-bold mb-1">Your weekly recap</h1>
        <p className="text-purple-300 mb-6">{range} · your paper trading accounts&apos; closed trades</p>
        {!w ? <div className="text-purple-300">Reading your trades…</div> : !w.trades ? (
          <div className={card}>No trades closed last week. Your next recap comes after a week with trades.</div>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
              <Stat label="Net result" value={money(w.net)} cls={tone(w.net)} sub={p?.trades ? `Week before: ${money(p.net)}` : undefined} />
              <Stat label="Trades" value={String(w.trades)} sub={`${w.wins} won · ${w.losses} lost`} />
              <Stat label="Win rate" value={`${w.winRate.toFixed(0)}%`} sub={p?.trades ? pct(w.winRate, p.winRate) : undefined} />
              <Stat label="Profit factor" value={w.profitFactor == null ? "∞" : w.profitFactor.toFixed(2)} sub={`Avg win ${money(w.avgWin)} · avg loss ${money(-w.avgLoss)}`} />
            </div>

            <div className={`${card} mb-6`}>
              <h2 className="font-semibold mb-3">What stood out</h2>
              <ul className="grid gap-2 text-sm text-purple-100 list-disc pl-5">{r!.insights.map(x => <li key={x}>{x}</li>)}</ul>
            </div>

            <div className="grid md:grid-cols-2 gap-4 mb-6">
              <div className={card}>
                <h2 className="font-semibold mb-3">By day</h2>
                <Bars rows={w.byDay.map(d => ({ label: d.day.slice(0, 3), net: d.net, trades: d.trades }))} />
              </div>
              <div className={card}>
                <h2 className="font-semibold mb-3">By market</h2>
                <Bars rows={w.bySymbol.slice(0, 8).map(s => ({ label: s.symbol, net: s.net, trades: s.trades }))} />
              </div>
              <div className={card}>
                <h2 className="font-semibold mb-3">By hour you entered</h2>
                <Bars rows={w.byHour.map(h => ({ label: `${String(h.hour).padStart(2, "0")}:00`, net: h.net, trades: h.trades }))} />
              </div>
              <div className={card}>
                <h2 className="font-semibold mb-3">Longs vs shorts</h2>
                <Bars rows={[{ label: `Long (${w.long.winRate.toFixed(0)}%)`, net: w.long.net, trades: w.long.trades }, { label: `Short (${w.short.winRate.toFixed(0)}%)`, net: w.short.net, trades: w.short.trades }]} />
                <div className="grid grid-cols-3 gap-3 mt-5 text-sm">
                  <div><div className="text-purple-300/70 text-xs">Win streak</div><b>{w.maxWinStreak}</b></div>
                  <div><div className="text-purple-300/70 text-xs">Loss streak</div><b>{w.maxLossStreak}</b></div>
                  <div><div className="text-purple-300/70 text-xs">Avg hold</div><b>{w.avgHoldMin == null ? "—" : w.avgHoldMin < 60 ? `${w.avgHoldMin.toFixed(0)} min` : `${(w.avgHoldMin / 60).toFixed(1)} h`}</b></div>
                </div>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              {[["Best trade", w.best], ["Worst trade", w.worst]].map(([title, t]: any) => t && (
                <div key={title} className={card}>
                  <h2 className="font-semibold mb-2">{title}</h2>
                  <div className="text-sm text-purple-100">
                    {t.side === "long" ? "Long" : "Short"} {t.symbol} · {t.qty} · {new Date(t.entryTime).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}
                    <span className={`ml-2 font-semibold ${tone(t.pnl)}`}>{money(t.pnl)}</span>
                  </div>
                  <div className="text-xs text-purple-300/70 mt-1">Entry {t.entryPrice} → exit {t.exitPrice}</div>
                </div>
              ))}
            </div>
            <p className="text-xs text-purple-300/60 mt-6">Open Analytics for every trade, your journal and longer periods.</p>
          </>
        )}
      </main>
    </div>
  );
}
