"use client";

// Flow Radar (premium with live replay): scans many markets at once for price near a live order
// block or fair value gap (lib/analysis/smc, the same zones the voice assistant marks). Each market
// shows its nearest zone and how far price is from it in ATRs (0 = inside). "Show on chart" opens
// the market at that timeframe and marks its order blocks and FVGs. With alerts on, it scans again
// every 5 minutes while the site is open and tells you (toast, sound and a browser notification
// when allowed) when a market comes within a quarter ATR of a zone.
// Markets: our own data (gold, forex, indices, oil… lib/vantageFeed, and crypto lib/cryptoFeed),
// never the outside data plan's few requests. Fetched three at a time.

import { useEffect, useRef, useState } from "react";
import { makeStore } from "@/app/trading/settings";
import { hasExtras } from "@/lib/access";
import { useEscapeClose } from "@/app/lib/useEscapeClose";
import { VANTAGE_SYMBOLS, fetchVantageCandles } from "@/app/lib/vantageFeed";
import { CRYPTO_PAIRS } from "@/app/lib/cryptoSymbols";
import { fetchCryptoCandles, isCryptoSymbol } from "@/app/lib/cryptoFeed";
import { orderBlocks, fairValueGaps, atr, type Zone } from "@/app/lib/analysis/smc";
import { markOnChart } from "@/app/lib/voice/marks";
import { registerVoiceCommands, registerVoiceFunctions } from "@/app/lib/voice/registry";

type Tf = "15min" | "1h" | "4h";
const TFS: { id: Tf; label: string }[] = [{ id: "15min", label: "15m" }, { id: "1h", label: "1H" }, { id: "4h", label: "4H" }];
export interface RadarRow { symbol: string; price: number; zone: Zone | null; kind: "OB" | "FVG" | null; dist: number; error?: boolean }

const prefs = makeStore<{ tf: Tf; alerts: boolean; crypto: boolean; near: number }>("tv:flowRadar", { tf: "1h", alerts: false, crypto: true, near: 0.25 });

function universe(crypto: boolean): string[] {
  const own = Array.from(VANTAGE_SYMBOLS);
  return crypto ? [...own, ...CRYPTO_PAIRS.slice(0, 12).map(p => p.symbol)] : own;
}

async function scanOne(symbol: string, tf: Tf): Promise<RadarRow> {
  try {
    const bars = isCryptoSymbol(symbol) ? await fetchCryptoCandles(symbol, tf) : await fetchVantageCandles(symbol, tf);
    if (!bars || bars.length < 60) return { symbol, price: NaN, zone: null, kind: null, dist: Infinity, error: true };
    const b = bars.slice(-400);
    const from = 0;
    const last = b[b.length - 1].close;
    const unit = atr(b).at(-1) || 1;
    const zones = [...orderBlocks(b, from).map(z => ({ z, kind: "OB" as const })), ...fairValueGaps(b, from).map(z => ({ z, kind: "FVG" as const }))]
      .filter(x => x.z.extend);    // still live (not broken / filled)
    let best: RadarRow = { symbol, price: last, zone: null, kind: null, dist: Infinity };
    for (const { z, kind } of zones) {
      const d = last > z.top ? (last - z.top) / unit : last < z.bottom ? (z.bottom - last) / unit : 0;
      if (d < best.dist) best = { symbol, price: last, zone: z, kind, dist: d };
    }
    return best;
  } catch { return { symbol, price: NaN, zone: null, kind: null, dist: Infinity, error: true }; }
}

async function scanAll(symbols: string[], tf: Tf, onRow: (r: RadarRow) => void, stop: () => boolean) {
  let i = 0;
  const worker = async () => { while (i < symbols.length && !stop()) { const s = symbols[i++]; onRow(await scanOne(s, tf)); } };
  await Promise.all([worker(), worker(), worker()]);
}

export function showOnChart(symbol: string, tf: Tf) {
  window.dispatchEvent(new CustomEvent("tv:set-symbol", { detail: { symbol } }));
  window.dispatchEvent(new CustomEvent("tv:set-interval", { detail: { interval: tf } }));
  // (marked once the chart has that market's bars)
  let tries = 0;
  const go = () => {
    const r = markOnChart("order_blocks");
    if (!r.ok && ++tries < 10) { setTimeout(go, 800); return; }
    markOnChart("fvg");
  };
  setTimeout(go, 1500);
}

const fmt = (v: number) => (!isFinite(v) ? "–" : v >= 1000 ? v.toFixed(1) : v >= 10 ? v.toFixed(2) : v.toFixed(4));

// The background alerts (while the site is open, with alerts on)
let alertTimer: ReturnType<typeof setInterval> | null = null;
const alerted = new Map<string, number>();   // symbol|zone → when told
function startAlerts() {
  if (alertTimer || typeof window === "undefined") return;
  const tick = () => {
    const p = prefs.get();
    if (!p.alerts || !hasExtras()) return;
    void scanAll(universe(p.crypto), p.tf, r => {
      if (!r.zone || r.dist > p.near) return;
      const key = `${r.symbol}|${r.kind}|${r.zone.top}|${r.zone.bottom}`;
      if (Date.now() - (alerted.get(key) ?? 0) < 4 * 3600_000) return;
      alerted.set(key, Date.now());
      const text = `Flow Radar: ${r.symbol} ${r.dist === 0 ? "is inside" : "is near"} a ${r.zone.side === "bull" ? "bullish" : "bearish"} ${r.kind} (${TFS.find(t => t.id === p.tf)?.label})`;
      window.dispatchEvent(new CustomEvent("tv:toast", { detail: { text } }));
      try { if ("Notification" in window && Notification.permission === "granted") new Notification("Flow Radar", { body: text }); } catch { /* */ }
    }, () => !prefs.get().alerts);
  };
  alertTimer = setInterval(tick, 5 * 60_000);
  tick();
}
function stopAlerts() { if (alertTimer) clearInterval(alertTimer); alertTimer = null; }

export default function FlowRadar() {
  const [open, setOpen] = useState(false);
  const p = prefs.useValue();
  const [rows, setRows] = useState<RadarRow[]>([]);
  const [busy, setBusy] = useState(false);
  const run = useRef(0);

  const scan = async () => {
    const id = ++run.current;
    setRows([]); setBusy(true);
    const cur = prefs.get();
    await scanAll(universe(cur.crypto), cur.tf, r => { if (run.current === id) setRows(prev => [...prev.filter(x => x.symbol !== r.symbol), r]); }, () => run.current !== id);
    if (run.current === id) setBusy(false);
  };
  const scanRef = useRef(scan);
  scanRef.current = scan;

  useEffect(() => { if (p.alerts && hasExtras()) startAlerts(); else stopAlerts(); }, [p.alerts]);
  useEffect(() => {
    const on = () => { if (hasExtras()) setOpen(true); };
    window.addEventListener("tv:flow-radar", on);
    registerVoiceCommands("flow-radar", [
      { id: "flow-radar-open", run: on },
      { id: "flow-radar-alerts-on", run: () => { if (hasExtras()) prefs.set({ alerts: true }); } },
      { id: "flow-radar-alerts-off", run: () => prefs.set({ alerts: false }) },
    ]);
    registerVoiceFunctions("flow-radar", [{
      name: "flow_radar_scan", signature: "flow_radar_scan(timeframe?) scans gold, forex, indices and crypto for price near an order block or FVG (timeframe 15m, 1h or 4h) and says the closest",
      run: async a => {
        if (!hasExtras()) return "Flow Radar is part of premium with live replay";
        const tf = (String(a.timeframe || "").toLowerCase().replace(/^15m?$/, "15min") as Tf);
        const use: Tf = TFS.some(t => t.id === tf) ? tf : prefs.get().tf;
        prefs.set({ tf: use }); setOpen(true);
        const found: RadarRow[] = [];
        await scanAll(universe(prefs.get().crypto), use, r => { found.push(r); }, () => false);
        setRows(found);
        const near = found.filter(r => r.zone && r.dist <= 0.5).sort((x, y) => x.dist - y.dist).slice(0, 3);
        return near.length ? `Closest: ${near.map(r => `${r.symbol} ${r.dist === 0 ? "inside" : `${r.dist.toFixed(1)} ATR from`} a ${r.zone!.side === "bull" ? "bullish" : "bearish"} ${r.kind}`).join("; ")}` : "No market is within half an ATR of an order block or FVG right now";
      },
    }]);
    return () => { window.removeEventListener("tv:flow-radar", on); registerVoiceCommands("flow-radar", null); registerVoiceFunctions("flow-radar", null); };
  }, []);
  useEffect(() => { if (open && !rows.length && !busy) void scan(); /* first open */ }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEscapeClose(() => setOpen(false), open);
  if (!open) return null;

  const sorted = [...rows].sort((a, b) => a.dist - b.dist);
  const total = universe(p.crypto).length;
  const btn = (on: boolean): React.CSSProperties => ({ padding: "4px 10px", borderRadius: 6, border: "1px solid var(--tv-color-border, #363a45)", background: on ? "#2962FF" : "transparent", color: on ? "#fff" : "inherit", cursor: "pointer", fontSize: 12 });
  return (
    <div role="dialog" aria-label="Flow Radar" data-name="flow-radar"
      style={{ position: "fixed", right: 70, top: 60, zIndex: 2500, width: 460, maxWidth: "calc(100vw - 24px)", maxHeight: "calc(100vh - 90px)", display: "flex", flexDirection: "column",
        background: "var(--tv-color-pane-bg, #1e222d)", color: "var(--tv-color-text, #d1d4dc)", border: "1px solid var(--tv-color-border, #363a45)", borderRadius: 12, boxShadow: "0 12px 40px rgba(0,0,0,.4)", fontSize: 13 }}>
      <div style={{ display: "flex", alignItems: "center", padding: "12px 14px 6px" }}>
        <b style={{ fontSize: 16, flex: 1 }}>Flow Radar</b>
        <button type="button" aria-label="Close" onClick={() => setOpen(false)} style={{ background: "none", border: "none", color: "inherit", fontSize: 18, cursor: "pointer" }}>✕</button>
      </div>
      <div style={{ padding: "0 14px 8px", color: "var(--tv-legend-args, #787b86)", fontSize: 12 }}>Markets nearest a live order block or fair value gap, in ATRs (0 = price inside it).</div>
      <div style={{ display: "flex", gap: 6, alignItems: "center", padding: "0 14px 10px", flexWrap: "wrap" }}>
        {TFS.map(t => <button key={t.id} type="button" style={btn(p.tf === t.id)} onClick={() => { prefs.set({ tf: t.id }); setRows([]); setTimeout(() => void scanRef.current(), 0); }}>{t.label}</button>)}
        <label style={{ display: "flex", gap: 4, alignItems: "center", marginLeft: 6 }}><input type="checkbox" checked={p.crypto} onChange={e => { prefs.set({ crypto: e.target.checked }); setTimeout(() => void scanRef.current(), 0); }} />Crypto</label>
        <label style={{ display: "flex", gap: 4, alignItems: "center" }} title="Scan every 5 minutes while the site is open and tell me when a market comes within ¼ ATR of a zone">
          <input type="checkbox" data-name="flow-radar-alerts" checked={p.alerts} onChange={e => { prefs.set({ alerts: e.target.checked }); if (e.target.checked && "Notification" in window && Notification.permission === "default") void Notification.requestPermission(); }} />Alerts
        </label>
        <button type="button" style={{ ...btn(false), marginLeft: "auto" }} disabled={busy} onClick={() => void scan()}>{busy ? `Scanning ${rows.length}/${total}…` : "Rescan"}</button>
      </div>
      <div style={{ overflowY: "auto", borderTop: "1px solid var(--tv-color-border, #363a45)" }}>
        {sorted.map(r => (
          <div key={r.symbol} style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr 1.3fr .7fr auto", gap: 8, alignItems: "center", padding: "7px 14px", borderBottom: "1px solid var(--tv-hover-neutral, rgba(120,123,134,.12))" }}>
            <b>{r.symbol}</b>
            <span style={{ fontVariantNumeric: "tabular-nums" }}>{fmt(r.price)}</span>
            <span style={{ color: !r.zone ? "var(--tv-legend-args, #787b86)" : r.zone.side === "bull" ? "#089981" : "#F23645" }}>
              {r.error ? "No data" : r.zone ? `${r.zone.side === "bull" ? "Bullish" : "Bearish"} ${r.kind}` : "No live zone"}
            </span>
            <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: r.dist <= p.near ? 700 : 400, color: r.dist <= p.near ? "#FF9800" : undefined }}>{isFinite(r.dist) ? (r.dist === 0 ? "inside" : r.dist.toFixed(2)) : "–"}</span>
            <button type="button" disabled={!r.zone} onClick={() => showOnChart(r.symbol, p.tf)} style={{ ...btn(false), padding: "3px 8px" }}>Show</button>
          </div>
        ))}
        {!sorted.length && <div style={{ padding: 16, color: "var(--tv-legend-args, #787b86)" }}>{busy ? "Scanning…" : "Nothing yet"}</div>}
      </div>
    </div>
  );
}
