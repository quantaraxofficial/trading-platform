"use client";

// Screeners (as on TradingView), on our own data (lib/screener):
//  · Screener: every symbol with its figures from its daily candles; presets, filters, column sets
//    (Overview, Performance, Technicals), sorting; a row opens its chart
//  · Pine Screener: a Pine script (built-in, community, or one of yours) run on every symbol of a list
//    at a timeframe; its plots' last values as the columns, filtered with conditions
import React, { useEffect, useMemo, useRef, useState } from "react";
import SiteNav from "../components/external/SiteNav";
import { candles, eachLimited, metricsOf, screenUniverse, type Group, type Metrics, type ScreenSymbol } from "../lib/screener";
import { runPineOffThread } from "../lib/pineRunner";
import { loadIndicatorCode, PINE_INDICATOR_NAMES } from "../components/pine/usePineIndicators";
import { COMMUNITY_SCRIPTS } from "../lib/communityScripts";
import { BUILTIN_STRATEGIES } from "../lib/builtinStrategies";

type Mode = "screener" | "pine";
const GROUPS: ("All" | Group)[] = ["All", "Metals", "Forex", "Crypto"];
const card = "rounded-xl border border-purple-800/50 bg-black/40";
const pill = (on: boolean) => `px-3 h-8 rounded-full text-sm whitespace-nowrap border ${on ? "bg-purple-600 border-purple-500 text-white" : "border-purple-800/60 text-purple-200 hover:bg-purple-900/40"}`;
const num = (v: number | null | undefined, d = 2) => (v == null || !Number.isFinite(v) ? "—" : v.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: Math.min(d, 2) }));
const signed = (v: number | null | undefined) => (v == null ? <span className="text-purple-300/50">—</span> : <span className={v > 0 ? "text-emerald-400" : v < 0 ? "text-rose-400" : ""}>{v > 0 ? "+" : ""}{num(v)}%</span>);
const big = (v: number) => (v >= 1e9 ? `${num(v / 1e9)}B` : v >= 1e6 ? `${num(v / 1e6)}M` : v >= 1e3 ? `${num(v / 1e3)}K` : num(v, 0));
const openChart = (s: string) => window.open(`/chart?symbol=${encodeURIComponent(s)}`, "_blank");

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
  rsi: { key: "rsi", label: "RSI (14)", get: m => m.rsi, render: m => <span className={m.rsi != null && m.rsi >= 70 ? "text-rose-300" : m.rsi != null && m.rsi <= 30 ? "text-emerald-300" : ""}>{num(m.rsi)}</span> },
  atrPct: { key: "atrPct", label: "ATR %", get: m => m.atrPct, render: m => num(m.atrPct) },
  volatility: { key: "volatility", label: "Volatility", get: m => m.volatility, render: m => `${num(m.volatility)}%` },
  fromHigh: { key: "fromHigh", label: "From 52W high", get: m => m.fromHigh, render: m => signed(m.fromHigh) },
  fromLow: { key: "fromLow", label: "From 52W low", get: m => m.fromLow, render: m => signed(m.fromLow) },
  trend: { key: "trend", label: "Trend (SMA 50 / 200)", get: m => ({ "Above both": 2, "Above 50": 1, "Below 50": -1, "Below both": -2, "—": null } as const)[m.trend], render: m => <span className={m.trend.startsWith("Above") ? "text-emerald-300" : m.trend.startsWith("Below") ? "text-rose-300" : ""}>{m.trend}</span> },
};
const TABS: Record<string, string[]> = {
  Overview: ["price", "chgPct", "volume", "relVol", "perfW", "rsi", "trend"],
  Performance: ["price", "chgPct", "perfW", "perfM", "perf3M", "perfYTD", "perfY"],
  Technicals: ["price", "rsi", "atrPct", "volatility", "fromHigh", "fromLow", "trend"],
};
const FILTERS: { key: string; label: string }[] = [
  { key: "chgPct", label: "Chg %" }, { key: "rsi", label: "RSI" }, { key: "relVol", label: "Rel vol" }, { key: "perfM", label: "Perf M %" },
  { key: "atrPct", label: "ATR %" }, { key: "fromHigh", label: "From 52W high %" },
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

function RangePill({ label, value, onChange }: { label: string; value?: Range; onChange: (r?: Range) => void }) {
  const [open, setOpen] = useState(false);
  const [min, setMin] = useState(value?.min != null ? String(value.min) : "");
  const [max, setMax] = useState(value?.max != null ? String(value.max) : "");
  useEffect(() => { setMin(value?.min != null ? String(value.min) : ""); setMax(value?.max != null ? String(value.max) : ""); }, [value]);
  const set = value && (value.min != null || value.max != null);
  const apply = () => { const a = min.trim() === "" ? undefined : Number(min), b = max.trim() === "" ? undefined : Number(max); onChange(a == null && b == null ? undefined : { min: a, max: b }); setOpen(false); };
  return (
    <span className="relative">
      <button type="button" className={pill(!!set)} onClick={() => setOpen(o => !o)}>
        {label}{set ? `: ${value!.min ?? "…"} – ${value!.max ?? "…"}` : ""} ▾
      </button>
      {open && (
        <div className={`${card} absolute z-20 mt-2 p-3 w-56 bg-gray-950`} onKeyDown={e => { if (e.key === "Escape") setOpen(false); if (e.key === "Enter") apply(); }}>
          <div className="flex gap-2 items-center text-sm">
            <input autoFocus className="w-20 bg-gray-900 border border-purple-800/60 rounded px-2 h-8" placeholder="Min" value={min} onChange={e => setMin(e.target.value)} inputMode="decimal" />
            <span>–</span>
            <input className="w-20 bg-gray-900 border border-purple-800/60 rounded px-2 h-8" placeholder="Max" value={max} onChange={e => setMax(e.target.value)} inputMode="decimal" />
          </div>
          <div className="flex justify-end gap-2 mt-3 text-sm">
            <button type="button" className="text-purple-300" onClick={() => { onChange(undefined); setOpen(false); }}>Clear</button>
            <button type="button" className="px-3 h-7 rounded bg-purple-600" onClick={apply}>Apply</button>
          </div>
        </div>
      )}
    </span>
  );
}

function Screener() {
  const [rows, setRows] = useState<Row[]>(() => screenUniverse().map(s => ({ ...s, m: null })));
  const [loaded, setLoaded] = useState(0);
  const [group, setGroup] = useState<(typeof GROUPS)[number]>("All");
  const [tab, setTab] = useState("Overview");
  const [filters, setFilters] = useState<Record<string, Range>>({});
  const [trend, setTrend] = useState("");
  const [sort, setSort] = useState<[string, 1 | -1]>(["chgPct", -1]);
  const [q, setQ] = useState("");
  const [preset, setPreset] = useState("All symbols");
  const load = () => {
    let stop = false;
    setLoaded(0);
    const list = screenUniverse();
    eachLimited(list, 3, async (s) => {
      const m = metricsOf(await candles(s.symbol, "D"));
      setRows(r => r.map(x => (x.symbol === s.symbol ? { ...x, m } : x)));
      setLoaded(n => n + 1);
    }, () => stop);
    return () => { stop = true; };
  };
  useEffect(load, []);   // eslint-disable-line react-hooks/exhaustive-deps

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

  const cols = TABS[tab].map(k => COLS[k]);
  const head = (key: string, label: string, right = true) => (
    <th key={key} className={`px-3 py-2 font-medium text-purple-300/80 cursor-pointer select-none whitespace-nowrap ${right ? "text-right" : "text-left"}`}
      onClick={() => setSort(([k, d]) => [key, k === key ? (d === 1 ? -1 : 1) : -1])}>
      {label}{sort[0] === key ? (sort[1] === 1 ? " ↑" : " ↓") : ""}
    </th>
  );
  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-3">
        {PRESETS.map(p => (
          <button key={p.label} type="button" className={pill(preset === p.label)} onClick={() => { setPreset(p.label); setFilters(p.filters); setTrend(p.trend || ""); if (p.sort) setSort(p.sort); }}>{p.label}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {GROUPS.map(g => <button key={g} type="button" className={pill(group === g)} onClick={() => setGroup(g)}>{g}</button>)}
        <span className="w-px h-6 bg-purple-800/60 mx-1" />
        {FILTERS.map(f => <RangePill key={f.key} label={f.label} value={filters[f.key]} onChange={r => { setPreset(""); setFilters(x => { const n = { ...x }; if (r) n[f.key] = r; else delete n[f.key]; return n; }); }} />)}
        <select className={`${pill(!!trend)} bg-transparent`} value={trend} onChange={e => { setPreset(""); setTrend(e.target.value); }} aria-label="Trend">
          <option value="" className="bg-gray-900">Trend: any</option>
          {["Above both", "Above 50", "Below 50", "Below both"].map(t => <option key={t} value={t} className="bg-gray-900">{t}</option>)}
        </select>
      </div>
      <div className="flex items-center gap-1 mb-2">
        {Object.keys(TABS).map(t => <button key={t} type="button" className={`px-3 h-8 rounded-lg text-sm ${tab === t ? "bg-purple-900/60 text-white" : "text-purple-300 hover:bg-purple-900/30"}`} onClick={() => setTab(t)}>{t}</button>)}
        <span className="flex-1" />
        <input className="bg-gray-900/60 border border-purple-800/60 rounded-lg px-3 h-8 text-sm w-48" placeholder="Search symbol" value={q} onChange={e => setQ(e.target.value)} />
        <span className="text-xs text-purple-300/70 ml-2">{loaded < rows.length ? `Loading ${loaded}/${rows.length}…` : `${shown.length} of ${rows.length}`}</span>
      </div>
      <div className={`${card} overflow-x-auto`}>
        <table className="w-full text-sm" data-testid="screener-table">
          <thead className="border-b border-purple-800/50">
            <tr>{head("symbol", `Symbol (${shown.length})`, false)}{cols.map(c => head(c.key, c.label))}</tr>
          </thead>
          <tbody>
            {shown.map(r => (
              <tr key={r.symbol} className="border-b border-purple-900/40 hover:bg-purple-900/20 cursor-pointer" onClick={() => openChart(r.symbol)} title={`Open the ${r.display} chart`}>
                <td className="px-3 py-2 whitespace-nowrap"><b>{r.display}</b> <span className="text-purple-300/70 ml-1">{r.name}</span></td>
                {cols.map(c => <td key={c.key} className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{r.m ? c.render(r.m, r) : <span className="text-purple-300/40">…</span>}</td>)}
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={cols.length + 1} className="px-3 py-8 text-center text-purple-300/70">No symbol matches these filters.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-purple-300/60 mt-2">From each symbol&apos;s daily candles on our own feeds (gold, silver, forex from our MT5 broker; crypto from Binance). Click a row to open its chart.</p>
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

function PineScreener() {
  const groups = useMemo(SCRIPT_GROUPS, []);
  const [script, setScript] = useState("Relative Strength Index");
  const [tf, setTf] = useState("D");
  const [group, setGroup] = useState<(typeof GROUPS)[number]>("All");
  const [rows, setRows] = useState<PineRow[]>([]);
  const [cols, setCols] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [conds, setConds] = useState<Cond[]>([]);
  const [err, setErr] = useState("");
  const stopRef = useRef(false);
  useEffect(() => { if (!PINE_INDICATOR_NAMES.includes(script) && groups[0]) setScript(groups.find(g => g.label === "Technicals")?.names[0] || groups[0].names[0]); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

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
  const shown = rows.filter(pass);
  const sel = "bg-gray-900/70 border border-purple-800/60 rounded-lg px-3 h-9 text-sm";
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <select className={sel} value={group} onChange={e => setGroup(e.target.value as any)} aria-label="Symbols">
          {GROUPS.map(g => <option key={g} value={g}>{g === "All" ? "All our symbols" : g}</option>)}
        </select>
        <select className={`${sel} max-w-xs`} value={script} onChange={e => setScript(e.target.value)} aria-label="Script" data-testid="pine-screener-script">
          {groups.map(g => <optgroup key={g.label} label={g.label}>{g.names.map(n => <option key={g.label + n} value={n}>{n.replace(/^My: /, "")}</option>)}</optgroup>)}
        </select>
        <select className={sel} value={tf} onChange={e => setTf(e.target.value)} aria-label="Timeframe">
          {TFS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        {busy
          ? <button type="button" className="px-4 h-9 rounded-lg border border-purple-600 text-sm" onClick={() => { stopRef.current = true; }}>Stop ({done}/{rows.length})</button>
          : <button type="button" className="px-4 h-9 rounded-lg bg-purple-600 hover:bg-purple-700 text-sm font-semibold" onClick={scan} data-testid="pine-screener-scan">Scan</button>}
        {err && <span className="text-rose-400 text-sm">{err}</span>}
      </div>
      {cols.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-3 text-sm">
          {conds.map((c, i) => (
            <span key={i} className="flex items-center gap-1 rounded-full border border-purple-700/60 px-2 h-8">
              <select className="bg-transparent" value={c.col} onChange={e => setConds(cs => cs.map((x, k) => (k === i ? { ...x, col: e.target.value } : x)))}>{cols.map(k => <option key={k} className="bg-gray-900">{k}</option>)}</select>
              <select className="bg-transparent" value={c.op} onChange={e => setConds(cs => cs.map((x, k) => (k === i ? { ...x, op: e.target.value as Cond["op"] } : x)))}>
                {[">", "<", ">=", "<=", "=", "true", "false"].map(o => <option key={o} value={o} className="bg-gray-900">{o === "true" ? "is true" : o === "false" ? "is false" : o}</option>)}
              </select>
              {c.op !== "true" && c.op !== "false" && <input className="w-16 bg-transparent border-b border-purple-700" value={c.value} onChange={e => setConds(cs => cs.map((x, k) => (k === i ? { ...x, value: e.target.value } : x)))} inputMode="decimal" />}
              <button type="button" aria-label="Remove condition" onClick={() => setConds(cs => cs.filter((_, k) => k !== i))}>×</button>
            </span>
          ))}
          <button type="button" className={pill(false)} onClick={() => setConds(cs => [...cs, { col: cols[0], op: ">", value: "0" }])}>+ Condition</button>
          <span className="text-xs text-purple-300/70">{shown.length} of {rows.length} match</span>
        </div>
      )}
      <div className={`${card} overflow-x-auto`}>
        <table className="w-full text-sm" data-testid="pine-screener-table">
          <thead className="border-b border-purple-800/50">
            <tr><th className="px-3 py-2 text-left font-medium text-purple-300/80">Symbol ({shown.length})</th>{cols.map(c => <th key={c} className="px-3 py-2 text-right font-medium text-purple-300/80 whitespace-nowrap">{c}</th>)}</tr>
          </thead>
          <tbody>
            {shown.map(r => (
              <tr key={r.symbol} className="border-b border-purple-900/40 hover:bg-purple-900/20 cursor-pointer" onClick={() => openChart(r.symbol)}>
                <td className="px-3 py-2 whitespace-nowrap"><b>{r.display}</b> <span className="text-purple-300/70 ml-1">{r.name}</span>{r.error && <span className="text-amber-400 text-xs ml-2">{r.error}</span>}</td>
                {cols.map(c => <td key={c} className="px-3 py-2 text-right tabular-nums">{r.values ? num(r.values[c] ?? null, 4) : <span className="text-purple-300/40">…</span>}</td>)}
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={cols.length + 1} className="px-3 py-8 text-center text-purple-300/70">Pick a script and a timeframe, then press Scan: it runs on every symbol and lists its values.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-purple-300/60 mt-2">Each script runs on our own candles of each symbol at the timeframe picked; the columns are its plots&apos; values on the last bar.</p>
    </div>
  );
}

export default function ScreenerPage() {
  const [mode, setMode] = useState<Mode>(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("mode") === "pine" ? "pine" : "screener"));
  const [menu, setMenu] = useState(false);
  return (
    <div data-site-page className="min-h-screen bg-gradient-to-br from-black via-purple-950 to-black text-white" style={{ fontFamily: "Inter, sans-serif" }}>
      <SiteNav />
      <main className="max-w-7xl mx-auto px-4 pt-28 pb-10">
        <div className="relative mb-4">
          <button type="button" className="text-2xl font-bold flex items-center gap-2" onClick={() => setMenu(m => !m)} data-testid="screener-mode">
            {mode === "pine" ? "Pine Screener" : "Screener"} <span className="text-base">▾</span>
          </button>
          {menu && (
            <div className={`${card} absolute z-30 mt-2 py-1 w-52 bg-gray-950`}>
              {(["screener", "pine"] as Mode[]).map(m => (
                <button key={m} type="button" className={`block w-full text-left px-4 py-2 text-sm hover:bg-purple-900/40 ${mode === m ? "text-white font-semibold" : "text-purple-200"}`}
                  onClick={() => { setMode(m); setMenu(false); history.replaceState(null, "", m === "pine" ? "?mode=pine" : location.pathname); }}>
                  {m === "pine" ? "Pine Screener" : "Screener"}
                </button>
              ))}
            </div>
          )}
        </div>
        {mode === "pine" ? <PineScreener /> : <Screener />}
      </main>
    </div>
  );
}
