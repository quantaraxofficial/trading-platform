"use client";

// The Screener and the Pine Screener (lib/screener): shown on the /screener page and in the chart's
// right-hand panel (ScreenerDock), where a row switches the chart to that symbol.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { candles, eachLimited, metricsOf, screenUniverse, type Group, type Metrics, type ScreenSymbol } from "../lib/screener";
import { runPineOffThread } from "../lib/pineRunner";
import { loadIndicatorCode, PINE_INDICATOR_NAMES } from "./pine/usePineIndicators";
import { COMMUNITY_SCRIPTS } from "../lib/communityScripts";
import { BUILTIN_STRATEGIES } from "../lib/builtinStrategies";
import { SymbolLogo } from "../trading/symbolLogos";

export type Mode = "screener" | "pine";
const GROUPS: ("All" | Group)[] = ["All", "Metals", "Forex", "Crypto"];
const num = (v: number | null | undefined, d = 2) => (v == null || !Number.isFinite(v) ? "—" : v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: Math.min(d, 2) }));
const signed = (v: number | null | undefined) => (v == null ? <span className="scr-muted">—</span> : <span className={v > 0 ? "scr-up" : v < 0 ? "scr-down" : ""}>{v > 0 ? "+" : ""}{num(v)}%</span>);
const big = (v: number) => (v >= 1e9 ? `${num(v / 1e9)}B` : v >= 1e6 ? `${num(v / 1e6)}M` : v >= 1e3 ? `${num(v / 1e3)}K` : num(v, 0));
const openTab = (s: string) => window.open(`/chart?symbol=${encodeURIComponent(s)}`, "_blank");

// ================= Screener =================
type Row = ScreenSymbol & { m: Metrics | null };
type Range = { min?: number; max?: number };
type Col = { key: string; label: string; get: (m: Metrics) => number | null; render: (m: Metrics, r: Row) => React.ReactNode };
const COLS: Record<string, Col> = {
  price: { key: "price", label: "Price", get: m => m.price, render: m => num(m.price, m.price < 10 ? 5 : 2) },
  chgPct: { key: "chgPct", label: "Chg %", get: m => m.chgPct, render: m => signed(m.chgPct) },
  volume: { key: "volume", label: "Vol", get: m => m.volume, render: m => big(m.volume) },
  relVol: { key: "relVol", label: "Rel vol", get: m => m.relVol, render: m => num(m.relVol) },
  perfW: { key: "perfW", label: "Perf W %", get: m => m.perfW, render: m => signed(m.perfW) },
  perfM: { key: "perfM", label: "Perf M %", get: m => m.perfM, render: m => signed(m.perfM) },
  perf3M: { key: "perf3M", label: "Perf 3M %", get: m => m.perf3M, render: m => signed(m.perf3M) },
  perfYTD: { key: "perfYTD", label: "Perf YTD %", get: m => m.perfYTD, render: m => signed(m.perfYTD) },
  perfY: { key: "perfY", label: "Perf Y %", get: m => m.perfY, render: m => signed(m.perfY) },
  rsi: { key: "rsi", label: "RSI (14)", get: m => m.rsi, render: m => num(m.rsi) },
  atrPct: { key: "atrPct", label: "ATR %", get: m => m.atrPct, render: m => num(m.atrPct) },
  volatility: { key: "volatility", label: "Volatility", get: m => m.volatility, render: m => `${num(m.volatility)}%` },
  fromHigh: { key: "fromHigh", label: "From 52W high", get: m => m.fromHigh, render: m => signed(m.fromHigh) },
  fromLow: { key: "fromLow", label: "From 52W low", get: m => m.fromLow, render: m => signed(m.fromLow) },
  trend: { key: "trend", label: "Trend (SMA 50 / 200)", get: m => ({ "Above both": 2, "Above 50": 1, "Below 50": -1, "Below both": -2, "—": null } as const)[m.trend], render: m => <span className={m.trend.startsWith("Above") ? "scr-up" : m.trend.startsWith("Below") ? "scr-down" : ""}>{m.trend}</span> },
};
const TABS: Record<string, string[]> = {
  Overview: ["price", "chgPct", "volume", "relVol", "perfW", "rsi", "trend"],
  Performance: ["price", "chgPct", "perfW", "perfM", "perf3M", "perfYTD", "perfY"],
  Technicals: ["price", "rsi", "atrPct", "volatility", "fromHigh", "fromLow", "trend"],
};
const FILTERS: { key: string; label: string }[] = [
  { key: "chgPct", label: "Chg %" }, { key: "rsi", label: "RSI" }, { key: "relVol", label: "Rel vol" }, { key: "perfM", label: "Perf M %" },
  { key: "atrPct", label: "ATR %" }, { key: "fromHigh", label: "From 52W high %" }, { key: "perfW", label: "Perf W %" }, { key: "volatility", label: "Volatility" },
];
const PRESETS: { label: string; filters: Record<string, Range>; trend?: string; sort?: [string, 1 | -1] }[] = [
  { label: "All symbols", filters: {} },
  { label: "Top gainers", filters: { chgPct: { min: 0 } }, sort: ["chgPct", -1] },
  { label: "Top losers", filters: { chgPct: { max: 0 } }, sort: ["chgPct", 1] },
  { label: "Oversold (RSI < 30)", filters: { rsi: { max: 30 } }, sort: ["rsi", 1] },
  { label: "Overbought (RSI > 70)", filters: { rsi: { min: 70 } }, sort: ["rsi", -1] },
  { label: "Unusual volume", filters: { relVol: { min: 1.5 } }, sort: ["relVol", -1] },
  { label: "Near 52-week high", filters: { fromHigh: { min: -2 } }, sort: ["fromHigh", -1] },
  { label: "Strong uptrend", filters: {}, trend: "Above both", sort: ["perfM", -1] },
  { label: "Most volatile", filters: {}, sort: ["volatility", -1] },
];


// A pop-up menu that closes on Escape and on a click outside (TradingView's dropdowns)
function usePop() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key, true);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key, true); };
  }, [open]);
  return { open, setOpen, ref };
}
const Caret = () => <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="m5 7.5 4 4 4-4" /></svg>;
const SearchIcon = () => <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><circle cx="8" cy="8" r="5.5" /><path d="m12 12 4 4" /></svg>;
// The symbol cell: logo (initials when we have none), ticker badge, name
function SymCell({ r, extra }: { r: ScreenSymbol; extra?: React.ReactNode }) {
  return (
    <td className="sym">
      <span style={{ display: "inline-flex", alignItems: "center" }}>
        <span style={{ width: 24, height: 24, marginRight: 10, display: "inline-flex", alignItems: "center", justifyContent: "center", borderRadius: "50%", overflow: "hidden", background: "var(--s-chip)", color: "var(--s-strong)", fontSize: 10, fontWeight: 700 }}>
          <span style={{ position: "relative", width: 24, height: 24, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
            {r.display.replace(/USDT$/, "").slice(0, 2)}
            <span style={{ position: "absolute", inset: 0 }}><SymbolLogo symbol={r.symbol} size={24} /></span>
          </span>
        </span>
        <span className="scr-badge">{r.display.replace("/", "")}</span>
        <span className="scr-name">{r.name}</span>
        {extra}
      </span>
    </td>
  );
}

function FilterButton({ label, value, onChange, onRemove }: { label: string; value?: Range; onChange: (r?: Range) => void; onRemove?: () => void }) {
  const pop = usePop();
  const [min, setMin] = useState(value?.min != null ? String(value.min) : "");
  const [max, setMax] = useState(value?.max != null ? String(value.max) : "");
  useEffect(() => { setMin(value?.min != null ? String(value.min) : ""); setMax(value?.max != null ? String(value.max) : ""); }, [value]);
  const set = value && (value.min != null || value.max != null);
  const apply = () => { const a = min.trim() === "" ? undefined : Number(min), b = max.trim() === "" ? undefined : Number(max); onChange(a == null && b == null ? undefined : { min: a, max: b }); pop.setOpen(false); };
  return (
    <span className="relative" ref={pop.ref} style={{ position: "relative" }}>
      <button type="button" className={`scr-btn${set ? " set" : ""}`} onClick={() => pop.setOpen(o => !o)}>
        {label}{set ? <b style={{ fontWeight: 600 }}>{` ${value!.min ?? "…"} to ${value!.max ?? "…"}`}</b> : null}<Caret />
      </button>
      {pop.open && (
        <div className="scr-pop" style={{ padding: 12, width: 240 }} onKeyDown={e => { if (e.key === "Enter") apply(); }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input autoFocus className="scr-input" style={{ width: 90 }} placeholder="From" value={min} onChange={e => setMin(e.target.value)} inputMode="decimal" />
            <span className="scr-muted">–</span>
            <input className="scr-input" style={{ width: 90 }} placeholder="To" value={max} onChange={e => setMax(e.target.value)} inputMode="decimal" />
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 12 }}>
            <button type="button" className="scr-btn ghost" style={{ fontSize: 14, height: 30 }} onClick={() => { onChange(undefined); onRemove?.(); pop.setOpen(false); }}>{onRemove ? "Remove" : "Clear"}</button>
            <button type="button" className="scr-btn dark" style={{ fontSize: 14, height: 30 }} onClick={apply}>Apply</button>
          </div>
        </div>
      )}
    </span>
  );
}

// A button with a list (TradingView's "US ▾", "Table ▾"…)
function Choice<T extends string>({ value, options, onChange, render, className = "scr-btn", label }: { value: T; options: T[]; onChange: (v: T) => void; render?: (v: T) => React.ReactNode; className?: string; label?: React.ReactNode }) {
  const pop = usePop();
  return (
    <span ref={pop.ref} style={{ position: "relative" }}>
      <button type="button" className={className} onClick={() => pop.setOpen(o => !o)}>{label ?? (render ? render(value) : value)}<Caret /></button>
      {pop.open && (
        <div className="scr-pop">
          {options.map(o => <button key={o} type="button" className={`item${o === value ? " on" : ""}`} onClick={() => { onChange(o); pop.setOpen(false); }}>{render ? render(o) : o}{o === value && <span>✓</span>}</button>)}
        </div>
      )}
    </span>
  );
}

export function Screener({ onOpen = openTab, compact = false, modeSwitch }: { onOpen?: (symbol: string) => void; compact?: boolean; modeSwitch?: React.ReactNode }) {
  const [rows, setRows] = useState<Row[]>(() => screenUniverse().map(s => ({ ...s, m: null })));
  const [loaded, setLoaded] = useState(0);
  const [group, setGroup] = useState<(typeof GROUPS)[number]>("All");
  const [tab, setTab] = useState("Overview");
  const [filters, setFilters] = useState<Record<string, Range>>({});
  const [shownFilters, setShownFilters] = useState<string[]>([]);
  const [trend, setTrend] = useState("");
  const [sort, setSort] = useState<[string, 1 | -1]>(["chgPct", -1]);
  const [q, setQ] = useState("");
  const [searching, setSearching] = useState(false);
  const [preset, setPreset] = useState("All symbols");
  const [full, setFull] = useState(false);
  const addPop = usePop();
  const titlePop = usePop();
  const stopRef = useRef<() => void>(() => {});
  const load = () => {
    let stop = false;
    setLoaded(0);
    const list = screenUniverse();
    setRows(list.map(s => ({ ...s, m: null })));
    eachLimited(list, 3, async (s) => {
      const m = metricsOf(await candles(s.symbol, "D"));
      setRows(r => r.map(x => (x.symbol === s.symbol ? { ...x, m } : x)));
      setLoaded(n => n + 1);
    }, () => stop);
    return () => { stop = true; };
  };
  useEffect(() => { stopRef.current = load(); return () => stopRef.current(); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!full) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [full]);

  const shown = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const out = rows.filter(r => (group === "All" || r.group === group) && (!ql || r.display.toLowerCase().includes(ql) || r.name.toLowerCase().includes(ql)))
      .filter(r => {
        if (!r.m) return !Object.keys(filters).length && !trend;
        if (trend && r.m.trend !== trend) return false;
        return Object.entries(filters).every(([k, f]) => { const v = COLS[k].get(r.m!); return v != null && (f.min == null || v >= f.min) && (f.max == null || v <= f.max); });
      });
    const [k, dir] = sort;
    return out.sort((a, b) => {
      if (k === "symbol") return a.display.localeCompare(b.display) * dir;
      const va = a.m ? COLS[k]?.get(a.m) : null, vb = b.m ? COLS[k]?.get(b.m) : null;
      if (va == null) return 1; if (vb == null) return -1;
      return (va - vb) * dir;
    });
  }, [rows, group, filters, trend, sort, q]);

  const pickPreset = (p: (typeof PRESETS)[number]) => { setPreset(p.label); setFilters(p.filters); setShownFilters(Object.keys(p.filters)); setTrend(p.trend || ""); if (p.sort) setSort(p.sort); };
  const cols = TABS[tab].map(k => COLS[k]);
  const head = (key: string, label: string) => (
    <th key={key} onClick={() => setSort(([k, d]) => [key, k === key ? (d === 1 ? -1 : 1) : -1])}>
      {sort[0] === key ? (sort[1] === 1 ? "↑ " : "↓ ") : ""}{label}
    </th>
  );
  const visibleFilters = Array.from(new Set([...shownFilters, ...Object.keys(filters)]));
  const wrap: React.CSSProperties = full ? { position: "fixed", inset: 0, zIndex: 9000, background: "var(--s-bg)", padding: "12px 20px", overflow: "auto" } : {};
  return (
    <div className="scr" style={wrap}>
      {modeSwitch}
      <span ref={titlePop.ref} style={{ position: "relative", display: "inline-block", margin: compact ? "0 0 10px" : "4px 0 12px" }}>
        <button type="button" className="scr-title" style={compact ? { fontSize: 18 } : undefined} onClick={() => titlePop.setOpen(o => !o)} data-testid="screener-preset-title">{preset || "Custom screen"}<Caret /></button>
        {titlePop.open && (
          <div className="scr-pop">{PRESETS.map(p => <button key={p.label} type="button" className={`item${preset === p.label ? " on" : ""}`} onClick={() => { pickPreset(p); titlePop.setOpen(false); }}>{p.label}</button>)}</div>
        )}
      </span>
      <div className="scr-row" style={{ marginBottom: 16 }}>
        {PRESETS.map(p => <button key={p.label} type="button" className={`scr-pill${preset === p.label ? " on" : ""}`} onClick={() => pickPreset(p)}>{p.label}</button>)}
      </div>
      <div className="scr-row" style={{ marginBottom: 16 }}>
        <Choice value={group} options={GROUPS as any} onChange={setGroup} render={g => (g === "All" ? "All markets" : g)} />
        <span className="scr-sep" />
        {visibleFilters.map(k => {
          const f = FILTERS.find(x => x.key === k)!;
          return <FilterButton key={k} label={f.label} value={filters[k]} onRemove={() => setShownFilters(s => s.filter(x => x !== k))}
            onChange={r => { setPreset(""); setFilters(x => { const n = { ...x }; if (r) n[k] = r; else delete n[k]; return n; }); }} />;
        })}
        {trend && <button type="button" className="scr-btn set" onClick={() => { setTrend(""); setPreset(""); }} title="Remove">Trend: {trend} ×</button>}
        <span ref={addPop.ref} style={{ position: "relative" }}>
          <button type="button" className="scr-btn" onClick={() => addPop.setOpen(o => !o)} data-testid="screener-add-filter">
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="M9 3v12M3 9h12" /></svg>Add filter
          </button>
          {addPop.open && (
            <div className="scr-pop">
              {FILTERS.filter(f => !visibleFilters.includes(f.key)).map(f => <button key={f.key} type="button" className="item" onClick={() => { setShownFilters(s => [...s, f.key]); addPop.setOpen(false); }}>{f.label}</button>)}
              {["Above both", "Above 50", "Below 50", "Below both"].map(t => <button key={t} type="button" className="item" onClick={() => { setTrend(t); setPreset(""); addPop.setOpen(false); }}>Trend: {t}</button>)}
            </div>
          )}
        </span>
        {(visibleFilters.length > 0 || trend) && <button type="button" className="scr-btn ghost" style={{ fontSize: 14 }} onClick={() => { setFilters({}); setShownFilters([]); setTrend(""); setPreset("All symbols"); }}>Reset</button>}
      </div>
      <div className="scr-row" style={{ gap: 4, marginBottom: 4, flexWrap: compact ? "wrap" : "nowrap" }}>
        <span className="scr-btn ghost" style={{ cursor: "default", paddingLeft: 6 }}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden><rect x="2.5" y="3.5" width="13" height="11" rx="1.5" /><path d="M2.5 7.5h13M7 7.5v7" /></svg>Table
        </span>
        <span className="scr-sep" />
        {Object.keys(TABS).map(t => <button key={t} type="button" className={`scr-tab${tab === t ? " on" : ""}`} onClick={() => setTab(t)}>{t}</button>)}
        <span style={{ flex: 1 }} />
        <span className="scr-muted" style={{ fontSize: 12, marginRight: 6 }}>{loaded < rows.length ? `Loading ${loaded}/${rows.length}…` : ""}</span>
        <button type="button" className="scr-icon" title="Refresh" aria-label="Refresh" onClick={() => { stopRef.current(); stopRef.current = load(); }}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="M16 10a6 6 0 1 1-1.8-4.3M16 3.5v3h-3" /></svg>
        </button>
        {!compact && (
          <button type="button" className="scr-icon" title={full ? "Exit full screen" : "Full screen"} aria-label="Full screen" onClick={() => setFull(f => !f)}>
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>{full ? <path d="M8 3v5H3M12 3v5h5M8 17v-5H3M12 17v-5h5" /> : <path d="M3 8V3h5M17 8V3h-5M3 12v5h5M17 12v5h-5" />}</svg>
          </button>
        )}
      </div>
      <div style={{ overflowX: "auto" }}>
        <table className="scr-table" data-testid="screener-table">
          <thead>
            <tr>
              <th className="sym">
                <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                  <button type="button" className="scr-icon" style={{ width: 28, height: 28 }} aria-label="Search symbol" onClick={() => { setSearching(v => !v); if (searching) setQ(""); }}><SearchIcon /></button>
                  {searching
                    ? <input autoFocus className="scr-input" style={{ height: 30, width: 180 }} placeholder="Search symbol" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === "Escape") { setQ(""); setSearching(false); } }} />
                    : <span style={{ lineHeight: "14px", cursor: "pointer" }} onClick={() => setSort(([k, d]) => ["symbol", k === "symbol" ? (d === 1 ? -1 : 1) : 1])}>Symbol<br /><span style={{ fontSize: 11 }}>{shown.length}</span></span>}
                </span>
              </th>
              {cols.map(c => head(c.key, c.label))}
            </tr>
          </thead>
          <tbody>
            {shown.map(r => (
              <tr key={r.symbol} onClick={() => onOpen(r.symbol)} title={`Open the ${r.display} chart`}>
                <SymCell r={r} />
                {cols.map(c => <td key={c.key}>{r.m ? c.render(r.m, r) : <span className="scr-muted">—</span>}</td>)}
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={cols.length + 1} className="scr-muted" style={{ textAlign: "center", height: 120 }}>No symbol matches these filters.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ================= Pine Screener =================
type PineRow = ScreenSymbol & { values: Record<string, number | null> | null; error?: string };
type Cond = { col: string; op: ">" | "<" | ">=" | "<=" | "=" | "true" | "false"; value: string };
const TFS: [string, string][] = [["15", "15 minutes"], ["60", "1 hour"], ["240", "4 hours"], ["D", "1 day"], ["W", "1 week"]];
const SCRIPT_GROUPS = (): { label: string; names: string[] }[] => {
  let mine: string[] = [];
  try { mine = (JSON.parse(localStorage.getItem("tv-pine-scripts-v1") || "[]") as { name: string; language?: string }[]).filter(s => !s.language || s.language === "pine").map(s => `My: ${s.name}`); } catch { /* none */ }
  return [
    { label: "Your scripts", names: mine },
    { label: "Technicals", names: PINE_INDICATOR_NAMES.filter(n => n !== "Volume Profile Visible Range") },
    { label: "Strategies", names: BUILTIN_STRATEGIES.map(s => s.name) },
    { label: "Community", names: COMMUNITY_SCRIPTS.map(s => s.name) },
  ].filter(g => g.names.length);
};
async function codeOf(name: string): Promise<string | null> {
  if (name.startsWith("My: ")) {
    try { return (JSON.parse(localStorage.getItem("tv-pine-scripts-v1") || "[]") as { name: string; code: string }[]).find(s => s.name === name.slice(4))?.code || null; } catch { return null; }
  }
  return loadIndicatorCode(name);
}

export function PineScreener({ onOpen = openTab, modeSwitch }: { onOpen?: (symbol: string) => void; modeSwitch?: React.ReactNode }) {
  const groups = useMemo(SCRIPT_GROUPS, []);
  const [script, setScript] = useState("Relative Strength Index");
  const [tf, setTf] = useState("D");
  const [group, setGroup] = useState<(typeof GROUPS)[number]>("All");
  const [rows, setRows] = useState<PineRow[]>(() => screenUniverse().map(s => ({ ...s, values: null })));
  const [cols, setCols] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [conds, setConds] = useState<Cond[]>([]);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [searching, setSearching] = useState(false);
  const stopRef = useRef(false);
  const scriptPop = usePop();
  const [scriptQ, setScriptQ] = useState("");
  useEffect(() => { if (!PINE_INDICATOR_NAMES.includes(script) && groups[0]) setScript(groups.find(g => g.label === "Technicals")?.names[0] || groups[0].names[0]); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  // (the list shown before a scan: every symbol of the group, values "–", as TradingView's)
  useEffect(() => { if (!busy) { setRows(screenUniverse().filter(s => group === "All" || s.group === group).map(s => ({ ...s, values: null }))); setCols([]); setConds([]); } }, [group, script, tf]);   // eslint-disable-line react-hooks/exhaustive-deps

  const scan = async () => {
    setErr("");
    const code = await codeOf(script);
    if (!code) { setErr("That script couldn't be loaded."); return; }
    const list = screenUniverse().filter(s => group === "All" || s.group === group);
    stopRef.current = false;
    setBusy(true); setDone(0); setCols([]);
    setRows(list.map(s => ({ ...s, values: null })));
    const seen = new Set<string>();
    await eachLimited(list, 2, async (s) => {
      const bars = await candles(s.symbol, tf);
      let values: Record<string, number | null> | null = null, error: string | undefined;
      if (bars.length < 5) error = "No candles";
      else {
        try {
          const r = await runPineOffThread(code, bars, { symbol: s.symbol, pineTf: tf });
          if (r?.errors?.length) error = r.errors[0].message;
          values = {};
          for (const p of r?.plots || []) {
            if (p.hidden || !p.title) continue;
            const last = p.values.length ? p.values[p.values.length - 1].value : null;
            values[p.title] = last != null && Number.isFinite(last) ? last : null;
            if (!seen.has(p.title)) { seen.add(p.title); setCols(c => (c.includes(p.title) ? c : [...c, p.title])); }
          }
        } catch (e: any) { error = String(e?.message || e).slice(0, 80); }
      }
      setRows(rs => rs.map(x => (x.symbol === s.symbol ? { ...x, values, error } : x)));
      setDone(n => n + 1);
    }, () => stopRef.current);
    setBusy(false);
  };

  const pass = (r: PineRow) => conds.every(c => {
    const v = r.values?.[c.col];
    if (c.op === "true") return v != null && v !== 0;
    if (c.op === "false") return v == null || v === 0;
    if (v == null) return false;
    const n = Number(c.value);
    if (!Number.isFinite(n)) return true;
    return c.op === ">" ? v > n : c.op === "<" ? v < n : c.op === ">=" ? v >= n : c.op === "<=" ? v <= n : Math.abs(v - n) < 1e-9;
  });
  const ql = q.trim().toLowerCase();
  const shown = rows.filter(pass).filter(r => !ql || r.display.toLowerCase().includes(ql) || r.name.toLowerCase().includes(ql));
  const tfLabel = (v: string) => ({ "15": "15m", "60": "1h", "240": "4h", D: "1D", W: "1W" } as Record<string, string>)[v] || v;
  const ops: Cond["op"][] = [">", "<", ">=", "<=", "=", "true", "false"];
  const opLabel = (o: string) => (o === "true" ? "is true" : o === "false" ? "is false" : o);
  return (
    <div className="scr">
      {modeSwitch}
      <div className="scr-row" style={{ marginBottom: 12 }}>
        <Choice value={group} options={GROUPS as any} onChange={setGroup} render={g => (g === "All" ? "All our symbols" : g)} className="scr-btn" />
        {/* the script box: name · timeframe */}
        <span style={{ display: "inline-flex", alignItems: "center", border: "1px solid var(--s-line)", borderRadius: 8, height: 34 }}>
          <span ref={scriptPop.ref} style={{ position: "relative" }}>
            <button type="button" className="scr-btn ghost" style={{ fontWeight: 600, fontSize: 14, maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis" }} onClick={() => scriptPop.setOpen(o => !o)} data-testid="pine-screener-script">{script.replace(/^My: /, "")}</button>
            {scriptPop.open && (
              <div className="scr-pop" style={{ width: 320, maxHeight: 420, overflowY: "auto" }}>
                <div style={{ padding: "4px 10px 8px" }}><input autoFocus className="scr-input" style={{ width: "100%" }} placeholder="Search scripts" value={scriptQ} onChange={e => setScriptQ(e.target.value)} /></div>
                {groups.map(g => {
                  const names = g.names.filter(n => n.toLowerCase().includes(scriptQ.trim().toLowerCase()));
                  if (!names.length) return null;
                  return (
                    <div key={g.label}>
                      <div className="scr-muted" style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".05em", padding: "8px 16px 4px" }}>{g.label}</div>
                      {names.map(n => <button key={g.label + n} type="button" className={`item${n === script ? " on" : ""}`} onClick={() => { setScript(n); scriptPop.setOpen(false); setScriptQ(""); }}>{n.replace(/^My: /, "")}</button>)}
                    </div>
                  );
                })}
              </div>
            )}
          </span>
          <Choice value={tf} options={TFS.map(t => t[0])} onChange={setTf} render={tfLabel} className="scr-btn ghost" label={<span style={{ fontSize: 14 }}>{tfLabel(tf)}</span>} />
        </span>
        <span className="scr-sep" />
        {conds.map((c, i) => (
          <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: 4, border: "1px solid var(--s-text)", borderRadius: 8, height: 34, padding: "0 6px 0 10px" }}>
            <select className="scr-input" style={{ border: 0, height: 30, padding: 0, background: "transparent" }} value={c.col} onChange={e => setConds(cs => cs.map((x, k) => (k === i ? { ...x, col: e.target.value } : x)))}>{cols.map(k => <option key={k} style={{ background: "var(--s-pop)" }}>{k}</option>)}</select>
            <select className="scr-input" style={{ border: 0, height: 30, padding: 0, background: "transparent" }} value={c.op} onChange={e => setConds(cs => cs.map((x, k) => (k === i ? { ...x, op: e.target.value as Cond["op"] } : x)))}>
              {ops.map(o => <option key={o} value={o} style={{ background: "var(--s-pop)" }}>{opLabel(o)}</option>)}
            </select>
            {c.op !== "true" && c.op !== "false" && <input className="scr-input" style={{ width: 64, height: 26 }} value={c.value} onChange={e => setConds(cs => cs.map((x, k) => (k === i ? { ...x, value: e.target.value } : x)))} inputMode="decimal" />}
            <button type="button" className="scr-icon" style={{ width: 24, height: 24 }} aria-label="Remove condition" onClick={() => setConds(cs => cs.filter((_, k) => k !== i))}>×</button>
          </span>
        ))}
        {/* one pill per plot, as TradingView's: a click adds a condition on it */}
        {cols.filter(c => !conds.some(x => x.col === c)).slice(0, 6).map(c => (
          <button key={c} type="button" className="scr-btn" style={{ fontSize: 14, color: "var(--s-muted)" }} onClick={() => setConds(cs => [...cs, { col: c, op: ">", value: "0" }])}>{c}<Caret /></button>
        ))}
        <button type="button" className="scr-icon" style={{ border: "1px solid var(--s-line)", borderRadius: 8 }} aria-label="Add condition" title="Add condition" disabled={!cols.length}
          onClick={() => cols.length && setConds(cs => [...cs, { col: cols[0], op: ">", value: "0" }])}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="M9 3v12M3 9h12" /></svg>
        </button>
        {busy
          ? <button type="button" className="scr-btn dark" onClick={() => { stopRef.current = true; }}>Stop {done}/{rows.length}</button>
          : <button type="button" className="scr-btn dark" onClick={scan} data-testid="pine-screener-scan">
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><circle cx="10" cy="10" r="7.5" /><circle cx="10" cy="10" r="4" /><path d="M10 10l5-5" /></svg>Scan
            </button>}
        {err && <span className="scr-down" style={{ fontSize: 14 }}>{err}</span>}
        {conds.length > 0 && <span className="scr-muted" style={{ fontSize: 12 }}>{shown.length} of {rows.length} match</span>}
      </div>
      <div style={{ overflowX: "auto" }}>
        <table className="scr-table" data-testid="pine-screener-table">
          <thead>
            <tr>
              <th className="sym">
                <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                  <button type="button" className="scr-icon" style={{ width: 28, height: 28 }} aria-label="Search symbol" onClick={() => { setSearching(v => !v); if (searching) setQ(""); }}><SearchIcon /></button>
                  {searching
                    ? <input autoFocus className="scr-input" style={{ height: 30, width: 180 }} placeholder="Search symbol" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === "Escape") { setQ(""); setSearching(false); } }} />
                    : <span style={{ lineHeight: "14px" }}>Symbol<br /><span style={{ fontSize: 11 }}>{shown.length}</span></span>}
                </span>
              </th>
              {cols.map(c => <th key={c} style={{ cursor: "default" }}>{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map(r => (
              <tr key={r.symbol} onClick={() => onOpen(r.symbol)}>
                <SymCell r={r} extra={r.error ? <span style={{ color: "#f7a600", fontSize: 12, marginLeft: 8 }}>{r.error}</span> : undefined} />
                {cols.map(c => <td key={c}>{r.values ? num(r.values[c] ?? null, 4) : <span className="scr-muted">–</span>}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!cols.length && !busy && <p className="scr-muted" style={{ fontSize: 13, marginTop: 12 }}>Pick a script and a timeframe, then press Scan: it runs on every symbol and lists its plots&apos; last values.</p>}
    </div>
  );
}
