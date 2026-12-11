"use client";

// A game on the organiser's own candles: from a CSV / Excel file, from a description the AI turns
// into a plan (core/games.py game_candles_plan -> lib/gameData candlesFromPlan), or from a path
// drawn on a blank canvas (lib/gameData candlesFromPath). A preview, and the candle play starts on
// (the ones before it are what players see first).

import { useEffect, useRef, useState } from "react";
import { BACKEND_URL, sessionKey } from "@/lib/backend";
import { registerVoiceFunctions } from "@/app/lib/voice/registry";
import { INTERVAL_CHOICES, intervalSecs } from "@/app/lib/games";
import { candlesFromImage, candlesFromPath, candlesFromPlan, readCandleFile, timesFor, type CandlePlan, type CandleRow } from "@/app/lib/gameData";

export type CustomData = { rows: CandleRow[]; startIndex: number; interval: string; label: string };

const box: React.CSSProperties = { width: "100%", boxSizing: "border-box", background: "var(--tv-color-pane-bg, #131722)", color: "inherit", border: "1px solid var(--tv-color-border, #434651)", borderRadius: 6, padding: "6px 8px", fontSize: 13 };
const muted: React.CSSProperties = { color: "var(--tv-legend-args, #787b86)", fontSize: 12 };
const label: React.CSSProperties = { display: "block", fontSize: 11, color: "var(--tv-legend-args, #787b86)", margin: "10px 0 4px" };

function Preview({ rows, start }: { rows: CandleRow[]; start: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !rows.length) return;
    const dpr = window.devicePixelRatio || 1, w = c.clientWidth, h = 120;
    c.width = w * dpr; c.height = h * dpr;
    const g = c.getContext("2d")!;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, w, h);
    // (at most ~300 candles drawn: a long file is sampled)
    const stepN = Math.max(1, Math.ceil(rows.length / 300));
    const shown: CandleRow[] = [];
    for (let i = 0; i < rows.length; i += stepN) {
      const part = rows.slice(i, i + stepN);
      shown.push([part[0][0], part[0][1], Math.max(...part.map(r => r[2])), Math.min(...part.map(r => r[3])), part[part.length - 1][4], 0]);
    }
    const hi = Math.max(...shown.map(r => r[2])), lo = Math.min(...shown.map(r => r[3]));
    const y = (p: number) => 6 + (1 - (p - lo) / Math.max(1e-9, hi - lo)) * (h - 12);
    const cw = w / shown.length;
    shown.forEach((r, i) => {
      const x = i * cw + cw / 2;
      g.strokeStyle = g.fillStyle = r[4] >= r[1] ? "#089981" : "#f23645";
      g.beginPath(); g.moveTo(x, y(r[2])); g.lineTo(x, y(r[3])); g.stroke();
      g.fillRect(x - Math.max(0.5, cw * 0.35), Math.min(y(r[1]), y(r[4])), Math.max(1, cw * 0.7), Math.max(1, Math.abs(y(r[1]) - y(r[4]))));
    });
    // where play starts
    const sx = (start / stepN) * cw;
    g.fillStyle = "rgba(41,98,255,.12)"; g.fillRect(sx, 0, w - sx, h);
    g.strokeStyle = "#2962ff"; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(sx, 0); g.lineTo(sx, h); g.stroke(); g.setLineDash([]);
  }, [rows, start]);
  return <canvas ref={ref} style={{ width: "100%", height: 120, display: "block", borderRadius: 6, background: "rgba(120,123,134,.08)" }} aria-label="The candles" />;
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
  const [how, setHow] = useState<"file" | "image" | "ai" | "draw">("file");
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
      <div style={{ display: "flex", gap: 6, marginTop: 6 }}>{tab("file", "📄 File")}{tab("image", "🖼️ Screenshot")}{tab("ai", "✨ Describe")}{tab("draw", "✏️ Draw")}</div>
      {(how === "ai" || how === "draw") && <>
        <label style={label}>Timeframe of each candle · how many candles</label>
        <div style={{ display: "flex", gap: 6 }}>
          <select style={box} value={iv} onChange={e => setIv(e.target.value)}>{INTERVAL_CHOICES.filter(c => c[2] >= 60).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <input style={box} type="number" min={20} max={5000} value={count} onChange={e => setCount(e.target.value)} aria-label="How many candles" />
        </div>
      </>}
      {how === "file" && <>
        <label style={label}>CSV or Excel (.xlsx): time, open, high, low, close (volume optional), one candle per row</label>
        <input type="file" accept=".csv,.txt,.xlsx" onChange={e => void fromFile(e.target.files?.[0])} style={{ fontSize: 12 }} data-name="game-candles-file" />
        <div style={muted}>Times as dates (2024-03-05 09:15) or unix seconds / milliseconds; a header row is optional.</div>
      </>}
      {how === "image" && <>
        <label style={label}>Paste a chart screenshot (Ctrl+V) or pick the picture · price at the top · at the bottom of the chart</label>
        <div style={{ display: "flex", gap: 6 }}>
          <input style={box} type="number" step="any" value={range.high} onChange={e => setRange(r => ({ ...r, high: e.target.value }))} aria-label="Top price" />
          <input style={box} type="number" step="any" value={range.low} onChange={e => setRange(r => ({ ...r, low: e.target.value }))} aria-label="Bottom price" />
        </div>
        <label style={label}>Timeframe of each candle</label>
        <select style={box} value={iv} onChange={e => setIv(e.target.value)}>{INTERVAL_CHOICES.filter(c => c[2] >= 60).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <div data-name="game-candles-paste" style={{ marginTop: 8, padding: 14, textAlign: "center", border: "1px dashed var(--tv-color-border, #434651)", borderRadius: 6, ...muted }}
          onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void fromImage(e.dataTransfer.files?.[0]); }}>
          {busy ? "Reading the candles…" : "Paste (Ctrl+V) or drop a screenshot here, or "}
          {!busy && <input type="file" accept="image/*" onChange={e => void fromImage(e.target.files?.[0])} style={{ fontSize: 12 }} data-name="game-candles-image" />}
        </div>
        <div style={muted}>Every candle in the picture becomes one, in order: bodies, wicks and colours read from its pixels.</div>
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
        <Preview rows={value.rows} start={value.startIndex} />
        <label style={label}>Play starts at candle {value.startIndex + 1} (players first see the {value.startIndex} before it)</label>
        <input type="range" min={1} max={value.rows.length - 2} value={value.startIndex} style={{ width: "100%" }} data-name="game-candles-start"
          onChange={e => onChange({ ...value, startIndex: Number(e.target.value) })} />
      </>}
    </div>
  );
}
