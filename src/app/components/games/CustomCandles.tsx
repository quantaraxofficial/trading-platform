"use client";

// A game on the organiser's own candles: from a CSV / Excel file, from a description the AI turns
// into a plan (core/games.py game_candles_plan -> lib/gameData candlesFromPlan), or from a path
// drawn on a blank canvas (lib/gameData candlesFromPath). A preview, and the candle play starts on
// (the ones before it are what players see first).

import TvSelect from "@/app/components/ui/TvSelect";
import { useEffect, useRef, useState } from "react";
import { BACKEND_URL, sessionKey } from "@/lib/backend";
import { registerVoiceFunctions } from "@/app/lib/voice/registry";
import { INTERVAL_CHOICES, intervalSecs } from "@/app/lib/games";
import { candlesFromImage, candlesFromPath, candlesFromPlan, readCandleFile, timesFor, type CandlePlan, type CandleRow } from "@/app/lib/gameData";

export type CustomData = { rows: CandleRow[]; startIndex: number; interval: string; label: string; ticks?: [number, number][] };

// A ticks file (time, price per row; a header row is optional): [[ms, price]] in order
async function readTickFile(f: File): Promise<[number, number][]> {
  const text = await f.text();
  const out: [number, number][] = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split(/[,;\t]/).map(c => c.trim().replace(/^"|"$/g, ""));
    if (cells.length < 2) continue;
    let t = Number(cells[0]);
    if (!isFinite(t)) { const d = Date.parse(cells[0].replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(cells[0]) ? "" : "Z")); if (!isFinite(d)) continue; t = d; }
    else if (t < 1e11) t *= 1000;
    const p = Number(cells[1]);
    if (!(p > 0)) continue;
    out.push([Math.round(t), p]);
  }
  out.sort((a, b) => a[0] - b[0]);
  if (out.length < 20) throw new Error("At least 20 ticks are needed (time, price on each row)");
  return out.slice(0, 300000);
}
// Candles of a timeframe from the ticks (the server makes the same ones)
function candlesFromTicks(ticks: [number, number][], span: number): CandleRow[] {
  const rows: CandleRow[] = [];
  for (const [ms, p] of ticks) {
    let t = Math.floor(ms / 1000); t -= t % span;
    const b = rows[rows.length - 1];
    if (b && b[0] === t) { b[2] = Math.max(b[2], p); b[3] = Math.min(b[3], p); b[4] = p; }
    else rows.push([t, p, p, p, p, 0]);
  }
  return rows;
}

const box: React.CSSProperties = { width: "100%", boxSizing: "border-box", background: "var(--tv-color-pane-bg, #131722)", color: "inherit", border: "1px solid var(--tv-color-border, #434651)", borderRadius: 6, padding: "6px 8px", fontSize: 13 };
const muted: React.CSSProperties = { color: "var(--tv-legend-args, #787b86)", fontSize: 12 };
const label: React.CSSProperties = { display: "block", fontSize: 11, color: "var(--tv-legend-args, #787b86)", margin: "10px 0 4px" };

// The candles, editable: click a candle (Ctrl+click adds / removes, drag a box on the empty space for
// several), then drag them up or down; arrow keys nudge. A long chart shows 150 at a time with a slider.
const VIEW = 150;
function Editor({ rows, start, onRows }: { rows: CandleRow[]; start: number; onRows: (r: CandleRow[]) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [from, setFrom] = useState(() => Math.max(0, Math.min(rows.length - VIEW, start - VIEW / 3)));
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [box, setBox] = useState<{ x0: number; x1: number; y0: number; y1: number } | null>(null);
  const drag = useRef<{ y: number; base: CandleRow[]; moved: boolean } | null>(null);
  const H = 220;
  const n = Math.min(VIEW, rows.length), lo0 = Math.max(0, Math.min(from, rows.length - n));
  const shown = rows.slice(lo0, lo0 + n);
  // (the price scale stays put while dragging, so the candle follows the mouse)
  const scale = useRef<{ hi: number; lo: number } | null>(null);
  const live = { hi: Math.max(...shown.map(r => r[2])), lo: Math.min(...shown.map(r => r[3])) };
  const sc = drag.current && scale.current ? scale.current : live;
  const pad = (sc.hi - sc.lo) * 0.08 || 1;
  const hi = sc.hi + pad, lo = sc.lo - pad;
  const w = () => ref.current?.clientWidth || 400;
  const yOf = (p: number) => (1 - (p - lo) / (hi - lo)) * H;
  const pOf = (y: number) => hi - (y / H) * (hi - lo);
  const idxAt = (x: number) => lo0 + Math.floor(x / (w() / n));
  useEffect(() => {
    const c = ref.current; if (!c) return;
    const dpr = window.devicePixelRatio || 1, cw = c.clientWidth;
    c.width = cw * dpr; c.height = H * dpr;
    const g = c.getContext("2d")!; g.scale(dpr, dpr); g.clearRect(0, 0, cw, H);
    const bw = cw / n;
    if (start >= lo0 && start < lo0 + n) { const sx = (start - lo0) * bw; g.fillStyle = "rgba(41,98,255,.10)"; g.fillRect(sx, 0, cw - sx, H); g.strokeStyle = "#2962ff"; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(sx, 0); g.lineTo(sx, H); g.stroke(); g.setLineDash([]); }
    else if (start < lo0) { g.fillStyle = "rgba(41,98,255,.10)"; g.fillRect(0, 0, cw, H); }
    shown.forEach((r, k) => {
      const x = k * bw + bw / 2, i = lo0 + k;
      if (sel.has(i)) { g.fillStyle = "rgba(255,183,77,.22)"; g.fillRect(k * bw, 0, bw, H); }
      g.strokeStyle = g.fillStyle = r[4] >= r[1] ? "#089981" : "#f23645";
      g.beginPath(); g.moveTo(x, yOf(r[2])); g.lineTo(x, yOf(r[3])); g.stroke();
      g.fillRect(x - Math.max(0.5, bw * 0.35), Math.min(yOf(r[1]), yOf(r[4])), Math.max(1, bw * 0.7), Math.max(1, Math.abs(yOf(r[1]) - yOf(r[4]))));
    });
    if (box) { g.strokeStyle = "#ffb74d"; g.setLineDash([3, 3]); g.strokeRect(Math.min(box.x0, box.x1), Math.min(box.y0, box.y1), Math.abs(box.x1 - box.x0), Math.abs(box.y1 - box.y0)); g.setLineDash([]); }
  });
  const move = (base: CandleRow[], idx: Set<number>, dp: number) => base.map((r, i) => idx.has(i) ? [r[0], r[1] + dp, r[2] + dp, r[3] + dp, r[4] + dp, r[5]] as CandleRow : r);
  const pt = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const down = (e: React.PointerEvent) => {
    const { x, y } = pt(e), i = idxAt(x), r = rows[i];
    ref.current!.setPointerCapture(e.pointerId); ref.current!.focus();
    const onCandle = r && y >= yOf(r[2]) - 4 && y <= yOf(r[3]) + 4;
    if (!onCandle) { if (!e.ctrlKey && !e.metaKey) setSel(new Set()); setBox({ x0: x, x1: x, y0: y, y1: y }); return; }
    let next = sel;
    if (e.ctrlKey || e.metaKey) { next = new Set(sel); if (next.has(i)) next.delete(i); else next.add(i); }
    else if (!sel.has(i)) next = new Set([i]);
    setSel(next);
    if (next.has(i)) { scale.current = live; drag.current = { y, base: rows, moved: false }; }
  };
  const moveP = (e: React.PointerEvent) => {
    const { x, y } = pt(e);
    if (box) { setBox({ ...box, x1: x, y1: y }); return; }
    const d = drag.current; if (!d) return;
    d.moved = true;
    onRows(move(d.base, sel, pOf(y) - pOf(d.y)));
  };
  const up = (e: React.PointerEvent) => {
    if (box) {
      const a = idxAt(Math.min(box.x0, box.x1)), b = idxAt(Math.max(box.x0, box.x1));
      const add = new Set(e.ctrlKey || e.metaKey ? sel : []);
      for (let i = Math.max(0, a); i <= Math.min(rows.length - 1, b); i++) add.add(i);
      if (Math.abs(box.x1 - box.x0) > 3) setSel(add);
      setBox(null);
    }
    drag.current = null; scale.current = null;
  };
  const key = (e: React.KeyboardEvent) => {
    if (!sel.size) return;
    if (e.key === "Escape") { e.stopPropagation(); setSel(new Set()); return; }
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const step = (hi - lo) / (e.shiftKey ? 20 : 100) * (e.key === "ArrowUp" ? 1 : -1);
    onRows(move(rows, sel, step));
  };
  return (
    <div data-name="game-candles-editor">
      <canvas ref={ref} tabIndex={0} onPointerDown={down} onPointerMove={moveP} onPointerUp={up} onKeyDown={key}
        style={{ width: "100%", height: H, display: "block", borderRadius: 6, background: "rgba(120,123,134,.08)", cursor: drag.current ? "ns-resize" : "pointer", touchAction: "none", outline: "none" }} aria-label="The candles: select and drag up or down" />
      {rows.length > VIEW && <input type="range" min={0} max={rows.length - VIEW} value={lo0} onChange={e => setFrom(Number(e.target.value))} style={{ width: "100%" }} aria-label="Scroll the candles" />}
      <div style={{ ...muted, display: "flex", gap: 8, alignItems: "center" }}>
        <span style={{ flex: 1 }}>{sel.size ? `${sel.size} selected: drag up / down or use the arrow keys (Shift: bigger steps)` : "Click a candle (Ctrl+click for more, or drag a box) and drag it up or down"}</span>
        {sel.size > 0 && <button type="button" onClick={() => setSel(new Set())} style={{ ...muted, background: "none", border: "none", cursor: "pointer" }}>Clear selection</button>}
      </div>
    </div>
  );
}

// A blank canvas to draw the chart's shape on (mouse, pen or finger)
function PathCanvas({ onPath }: { onPath: (pts: { x: number; y: number }[]) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const pts = useRef<{ x: number; y: number }[]>([]);
  const drawing = useRef(false);
  const paint = () => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
    c.width = w * dpr; c.height = h * dpr;
    const g = c.getContext("2d")!;
    g.scale(dpr, dpr);
    g.strokeStyle = "rgba(120,123,134,.25)";
    for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(0, (h / 4) * i); g.lineTo(w, (h / 4) * i); g.stroke(); }
    if (!pts.current.length) {
      g.fillStyle = "rgba(120,123,134,.7)"; g.font = "13px sans-serif"; g.textAlign = "center";
      g.fillText("Draw the chart's path here, left to right", w / 2, h / 2);
      return;
    }
    g.strokeStyle = "#2962ff"; g.lineWidth = 2; g.beginPath();
    pts.current.forEach((p, i) => (i ? g.lineTo(p.x * w, p.y * h) : g.moveTo(p.x * w, p.y * h)));
    g.stroke();
  };
  useEffect(paint, []);
  const at = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) }; };
  return (
    <div>
      <canvas ref={ref} data-name="game-candles-canvas" style={{ width: "100%", height: 160, display: "block", borderRadius: 6, background: "var(--tv-color-pane-bg, #131722)", border: "1px solid var(--tv-color-border, #434651)", cursor: "crosshair", touchAction: "none" }}
        onPointerDown={e => { drawing.current = true; pts.current = [at(e)]; (e.target as HTMLElement).setPointerCapture(e.pointerId); paint(); }}
        onPointerMove={e => { if (!drawing.current) return; const p = at(e); const last = pts.current[pts.current.length - 1]; if (p.x > last.x) { pts.current.push(p); paint(); } }}
        onPointerUp={() => { drawing.current = false; if (pts.current.length > 1) onPath(pts.current); }} />
      <button type="button" onClick={() => { pts.current = []; paint(); onPath([]); }} style={{ ...muted, background: "none", border: "none", cursor: "pointer", padding: "4px 0" }}>Clear and draw again</button>
    </div>
  );
}

export default function CustomCandles({ uid, interval, value, onChange }: { uid: string; interval: string; value: CustomData | null; onChange: (v: CustomData | null) => void }) {
  const [how, setHow] = useState<"file" | "image" | "ai" | "draw" | "ticks">("file");
  const fromTicks = async (f: File | undefined) => {
    if (!f) return;
    setError(null); setBusy(true);
    try {
      const ticks = await readTickFile(f);
      const rows = candlesFromTicks(ticks, intervalSecs(iv) || 60);
      if (rows.length < 3) throw new Error("The ticks make too few candles at this timeframe: pick a smaller one");
      onChange({ rows, ticks, startIndex: Math.floor(rows.length / 3), interval: iv, label: `${ticks.length.toLocaleString()} ticks` });
    } catch (e: any) { setError(e?.message || "Couldn't read the ticks"); onChange(null); } finally { setBusy(false); }
  };
  const [iv, setIv] = useState(value?.interval || (intervalSecs(interval) ? interval : "15min"));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [count, setCount] = useState("400");
  const [range, setRange] = useState({ low: "90", high: "110" });
  const [path, setPath] = useState<{ x: number; y: number }[]>([]);
  const [summary, setSummary] = useState("");

  const made = (ohlc: { open: number; high: number; low: number; close: number }[], what: string) => {
    const times = timesFor(ohlc.length, intervalSecs(iv) || 900);
    const rows: CandleRow[] = ohlc.map((c, i) => [times[i], c.open, c.high, c.low, c.close, 0]);
    onChange({ rows, startIndex: Math.floor(rows.length / 3), interval: iv, label: what });
  };
  // (the drawn path, again when the count or range changes)
  useEffect(() => {
    if (how !== "draw" || path.length < 2) return;
    const lo = Number(range.low), hi = Number(range.high);
    if (!(hi > lo && lo > 0)) { setError("The top price must be above the bottom one (both above 0)"); return; }
    setError(null);
    made(candlesFromPath(path, Math.max(20, Math.min(5000, Number(count) || 400)), lo, hi), "Drawn path");
  }, [path, count, range.low, range.high, iv, how]);   // eslint-disable-line react-hooks/exhaustive-deps

  const fromFile = async (f: File | undefined) => {
    if (!f) return;
    setError(null); setBusy(true);
    try {
      const { rows, note } = await readCandleFile(f);
      if (rows.length < 20) throw new Error("At least 20 candles are needed");
      // (the timeframe from the usual gap between candles)
      const gaps = rows.slice(1, 200).map((r, i) => r[0] - rows[i][0]).filter(g => g > 0).sort((a, b) => a - b);
      const gap = gaps[Math.floor(gaps.length / 2)] || 900;
      const best = INTERVAL_CHOICES.reduce((a, c) => (Math.abs(c[2] - gap) < Math.abs(a[2] - gap) ? c : a));
      setIv(best[0]);
      onChange({ rows: rows.slice(-20000), startIndex: Math.floor(Math.min(rows.length, 20000) / 3), interval: best[0], label: note });
    } catch (e: any) { setError(e?.message || "Couldn't read the file"); onChange(null); } finally { setBusy(false); }
  };
  const fromImage = async (f: Blob | undefined | null) => {
    if (!f) return;
    const lo = Number(range.low), hi = Number(range.high);
    if (!(hi > lo && lo > 0)) { setError("The top price must be above the bottom one (both above 0)"); return; }
    setError(null); setBusy(true);
    try { made(await candlesFromImage(f, lo, hi), "From the screenshot"); }
    catch (e: any) { setError(e?.message || "Couldn't read the picture"); } finally { setBusy(false); }
  };
  // (a screenshot pasted while this tab is open)
  useEffect(() => {
    if (how !== "image") return;
    const onPaste = (e: ClipboardEvent) => {
      const item = Array.from(e.clipboardData?.items ?? []).find(i => i.type.startsWith("image/"));
      if (item) { e.preventDefault(); void fromImage(item.getAsFile()); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });
  const fromAi = async (description = text, bars = Number(count) || 400) => {
    setError(null); setBusy(true);
    try {
      const r = await fetch(`${BACKEND_URL}/api/users/games/${encodeURIComponent(uid)}/candles-plan/?session_key=${encodeURIComponent(sessionKey())}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ description, bars }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.error || "The AI couldn't make it");
      setSummary(d.summary || "");
      made(candlesFromPlan(d as CandlePlan), "Made by the AI");
      return d.summary || "Made the candles";
    } catch (e: any) { setError(e?.message || "The AI couldn't make it"); throw e; } finally { setBusy(false); }
  };
  const aiRef = useRef(fromAi);
  aiRef.current = fromAi;
  useEffect(() => {
    registerVoiceFunctions("game-candles", [{
      name: "game_make_candles",
      signature: "game_make_candles(description, count?) makes the new game's own candles from a description of the chart's structure (the AI draws them)",
      run: async a => { setHow("ai"); setText(String(a.description || "")); if (a.count) setCount(String(a.count)); return aiRef.current(String(a.description || ""), Number(a.count) || Number(count) || 400); },
    }]);
    return () => registerVoiceFunctions("game-candles", null);
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const tab = (k: typeof how, t: string) => (
    <button type="button" onClick={() => setHow(k)} aria-pressed={how === k} data-name={`game-candles-${k}`}
      style={{ flex: 1, padding: "5px 0", borderRadius: 6, cursor: "pointer", fontSize: 12, color: "inherit", background: how === k ? "rgba(41,98,255,.18)" : "transparent", border: `1px solid ${how === k ? "#2962ff" : "var(--tv-color-border, #434651)"}` }}>{t}</button>
  );
  return (
    <div data-name="game-custom-candles">
      <div style={{ display: "flex", gap: 6, marginTop: 6 }}>{tab("file", "📄 File")}{tab("image", "🖼️ Screenshot")}{tab("ai", "✨ Describe")}{tab("draw", "✏️ Draw")}{tab("ticks", "⚡ Ticks")}</div>
      {how === "ticks" && <>
        <label style={label}>Simulated live market: a file of ticks (time, price on each row), played at real speed</label>
        <TvSelect style={box} value={iv} onChange={e => setIv(e.target.value)} aria-label="Candle timeframe">{INTERVAL_CHOICES.filter(c => c[2] >= 1 && c[2] <= 3600).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</TvSelect>
        <input type="file" accept=".csv,.txt" onChange={e => void fromTicks(e.target.files?.[0])} style={{ fontSize: 12, marginTop: 6 }} data-name="game-ticks-file" />
        <div style={muted}>Times as dates (2024-03-05 09:15:02.250) or unix seconds / milliseconds. The candles form from these ticks like the live market, at their own pace: players can't pause or skip ahead.</div>
      </>}
      {(how === "ai" || how === "draw") && <>
        <label style={label}>Timeframe of each candle · how many candles</label>
        <div style={{ display: "flex", gap: 6 }}>
          <TvSelect style={box} value={iv} onChange={e => setIv(e.target.value)}>{INTERVAL_CHOICES.filter(c => c[2] >= 60).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</TvSelect>
          <input style={box} type="number" min={20} max={5000} value={count} onChange={e => setCount(e.target.value)} aria-label="How many candles" />
        </div>
      </>}
      {how === "file" && <>
        <label style={label}>CSV or Excel (.xlsx): time, open, high, low, close (volume optional), one candle per row</label>
        <input type="file" accept=".csv,.txt,.xlsx" onChange={e => void fromFile(e.target.files?.[0])} style={{ fontSize: 12 }} data-name="game-candles-file" />
        <div style={muted}>Times as dates (2024-03-05 09:15) or unix seconds / milliseconds; a header row is optional.</div>
      </>}
      {how === "image" && <>
        <label style={label}>Paste a chart screenshot (Ctrl+V) or pick the picture · the highest price in it · the lowest</label>
        <div style={{ display: "flex", gap: 6 }}>
          <input style={box} type="number" step="any" value={range.high} onChange={e => setRange(r => ({ ...r, high: e.target.value }))} aria-label="Top price" />
          <input style={box} type="number" step="any" value={range.low} onChange={e => setRange(r => ({ ...r, low: e.target.value }))} aria-label="Bottom price" />
        </div>
        <label style={label}>Timeframe of each candle</label>
        <TvSelect style={box} value={iv} onChange={e => setIv(e.target.value)}>{INTERVAL_CHOICES.filter(c => c[2] >= 60).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</TvSelect>
        <div data-name="game-candles-paste" style={{ marginTop: 8, padding: 14, textAlign: "center", border: "1px dashed var(--tv-color-border, #434651)", borderRadius: 6, ...muted }}
          onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void fromImage(e.dataTransfer.files?.[0]); }}>
          {busy ? "Reading the candles…" : "Paste (Ctrl+V) or drop a screenshot here, or "}
          {!busy && <input type="file" accept="image/*" onChange={e => void fromImage(e.target.files?.[0])} style={{ fontSize: 12 }} data-name="game-candles-image" />}
        </div>
        <div style={muted}>Every candle in the picture becomes one, in order: bodies, wicks and which way (colours, or hollow / filled) read from its pixels. Best with just the chart in the picture.</div>
      </>}
      {how === "ai" && <>
        <label style={label}>Describe the chart</label>
        <textarea style={{ ...box, minHeight: 70, fontFamily: "inherit", resize: "vertical" }} value={text} maxLength={1500} onChange={e => setText(e.target.value)} data-name="game-candles-text"
          placeholder="e.g. Starts at 2000, ranges for a while, a liquidity sweep below the range, then a strong uptrend with a bull flag, ends in a double top and a sharp drop" />
        <button type="button" disabled={busy || text.trim().length < 3} onClick={() => void fromAi().catch(() => {})} data-name="game-candles-make"
          style={{ marginTop: 6, background: "#2962ff", color: "#fff", border: "none", borderRadius: 6, padding: "6px 12px", cursor: "pointer" }}>{busy ? "Making…" : value ? "Make again" : "Make the candles"}</button>
        {summary && <div style={{ ...muted, marginTop: 4 }}>{summary}</div>}
      </>}
      {how === "draw" && <>
        <label style={label}>Price at the top · at the bottom of the canvas</label>
        <div style={{ display: "flex", gap: 6 }}>
          <input style={box} type="number" step="any" value={range.high} onChange={e => setRange(r => ({ ...r, high: e.target.value }))} aria-label="Top price" />
          <input style={box} type="number" step="any" value={range.low} onChange={e => setRange(r => ({ ...r, low: e.target.value }))} aria-label="Bottom price" />
        </div>
        <div style={{ marginTop: 6 }}><PathCanvas onPath={setPath} /></div>
      </>}
      {error && <div style={{ color: "#F23645", fontSize: 12, marginTop: 6 }}>{error}</div>}
      {value && <>
        <div style={{ ...muted, margin: "8px 0 4px" }}>{value.label} · {value.rows.length.toLocaleString()} candles · {INTERVAL_CHOICES.find(c => c[0] === value.interval)?.[1] ?? value.interval}</div>
        {!value.ticks && <Editor key={value.label + value.rows.length} rows={value.rows} start={value.startIndex} onRows={rows => onChange({ ...value, rows })} />}
        <label style={label}>Play starts at candle {value.startIndex + 1} (players first see the {value.startIndex} before it)</label>
        <input type="range" min={1} max={value.rows.length - 2} value={value.startIndex} style={{ width: "100%" }} data-name="game-candles-start"
          onChange={e => onChange({ ...value, startIndex: Number(e.target.value) })} />
      </>}
    </div>
  );
}
