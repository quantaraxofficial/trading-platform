// A trading game's own candles (uploaded from a CSV / Excel file, made from a description, or drawn
// as a path): the symbol GAMEDATA.<game id>. The chart loads them from the game (core/games.py
// game_bars) instead of a market; the server checks the players' trades against the same candles.
// Also the three ways of making them: reading a file, building from the AI's plan, following a drawn path.

import { BACKEND_URL, sessionKey } from "@/lib/backend";
import { sketchCandles, type SketchPattern } from "./analysis/sketchCandles";

export const isGameData = (symbol: string | null | undefined) => (symbol ?? "").toUpperCase().startsWith("GAMEDATA.");
export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };
export type CandleRow = [number, number, number, number, number, number];

// Which game a GAMEDATA symbol belongs to (set when a game's chart opens)
const owners = new Map<string, { uid: string; token: string }>();
const loaded = new Map<string, Promise<Candle[]>>();
export function registerGameData(symbol: string, uid: string, token: string) { owners.set(symbol.toUpperCase(), { uid, token }); }
// (GAMEDATA.<id>.<n>: the game's chart n, one of its other charts)
const chartNo = (symbol: string) => Number(symbol.split(".")[2] || 0) || 0;

// A simulated live game's ticks (the organiser's), for the replay "like the live market" (lib/replayLive)
const tickSymbols = new Set<string>();
export function registerGameTicks(symbol: string, on = true) { if (on) tickSymbols.add(symbol.toUpperCase()); else tickSymbols.delete(symbol.toUpperCase()); }
export const hasGameTicks = (symbol: string) => tickSymbols.has((symbol || "").toUpperCase());
export async function fetchGameTicks(symbol: string, start: number, end?: number): Promise<{ ticks: [number, number][]; to: number; next: number | null } | null> {
  const who = owners.get(symbol.toUpperCase());
  if (!who) return null;
  try {
    const r = await fetch(`${BACKEND_URL}/api/users/games/${encodeURIComponent(who.uid)}/${encodeURIComponent(who.token)}/ticks/?start=${start}${end ? `&end=${end}` : ""}${chartNo(symbol) ? `&chart=${chartNo(symbol)}` : ""}&session_key=${encodeURIComponent(sessionKey())}`, { cache: "no-store" });
    if (!r.ok) return null;
    const d = await r.json();
    return Array.isArray(d?.ticks) ? d : null;
  } catch { return null; }
}

// (a player's are only those up to a little past their game's bar, so they're asked for again as
// the replay moves on; kept once the server says it sent them all)
const LOAD_AGAIN_MS = 2000;
const loadedAt = new Map<string, number>();
function load(symbol: string): Promise<Candle[]> {
  const key = symbol.toUpperCase();
  let p = loaded.get(key);
  const at = loadedAt.get(key);
  if (!p || (at !== undefined && at > 0 && Date.now() - at > LOAD_AGAIN_MS)) {
    const who = owners.get(key);
    if (!who) return Promise.resolve([]);
    const prev = p;
    p = fetch(`${BACKEND_URL}/api/users/games/${encodeURIComponent(who.uid)}/${encodeURIComponent(who.token)}/bars/?session_key=${encodeURIComponent(sessionKey())}${chartNo(key) ? `&chart=${chartNo(key)}` : ""}`)
      .then(r => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(d => {
        loadedAt.set(key, d.complete === false ? Date.now() : 0);
        return (d.bars || []).map((b: CandleRow) => ({ time: b[0], open: b[1], high: b[2], low: b[3], close: b[4], volume: b[5] || 0 }));
      })
      .catch(() => { if (prev) { loaded.set(key, prev); return prev; } loaded.delete(key); return []; });
    loaded.set(key, p);
    loadedAt.set(key, Date.now());
  }
  return p;
}

// The candles up to a date (the chart asking for history before what it has: those before it)
const dateSecs = (d: string) => Date.parse(d.replace(" ", "T") + (d.length <= 10 ? "T00:00:00Z" : "Z")) / 1000;
export async function gameDataCandles(symbol: string, endDate?: string, startDate?: string): Promise<Candle[]> {
  const all = await load(symbol);
  const until = endDate ? dateSecs(endDate) : NaN, from = startDate ? dateSecs(startDate) : NaN;
  return all.filter(c => (!Number.isFinite(until) || c.time <= until) && (!Number.isFinite(from) || c.time >= from)).map(c => ({ ...c }));
}

// ---------------------------------------------------------------- making them

// Times for made-up candles: one per timeframe step on weekdays, ending a while ago (the dates
// mean nothing: the game hides them unless the organiser shows them)
export function timesFor(count: number, stepSec: number, end = Math.floor(Date.now() / 1000 / 86400) * 86400 - 30 * 86400): number[] {
  const out: number[] = [];
  const weekend = (t: number) => { const d = new Date(t * 1000).getUTCDay(); return d === 0 || d === 6; };
  let t = end - (end % stepSec);
  while (out.length < count) { if (stepSec >= 86400 * 7 || !weekend(t)) out.unshift(t); t -= stepSec; }
  return out;
}

// A file: CSV (any separator) or Excel (.xlsx, read here: no upload of the file itself). Columns
// found by their header (time / date, open, high, low, close, volume) or else in that order.
export async function readCandleFile(file: File): Promise<{ rows: CandleRow[]; note: string }> {
  const table = /\.xlsx$/i.test(file.name) ? await readXlsx(file) : parseCsv(await file.text());
  if (table.length < 2) throw new Error("The file has no rows");
  let head = table[0].map(h => String(h).trim().toLowerCase());
  const hasHeader = head.some(h => /open|high|low|close|time|date/.test(h));
  const body = hasHeader ? table.slice(1) : table;
  if (!hasHeader) head = ["time", "open", "high", "low", "close", "volume"];
  const col = (re: RegExp, d: number) => { const i = head.findIndex(h => re.test(h)); return i >= 0 ? i : d; };
  const ti = col(/^(time|date|datetime|timestamp)/, 0), oi = col(/^o(pen)?$/, 1), hi = col(/^h(igh)?$/, 2), li = col(/^l(ow)?$/, 3), ci = col(/^c(lose)?$/, 4), vi = col(/^v(ol(ume)?)?$|tick/, 5);
  // (a separate time column after a date column: joined)
  const tcol = head.findIndex((h, i) => i !== ti && /^time$/.test(h));
  const rows: CandleRow[] = [];
  for (const r of body) {
    if (!r.length || r.every(x => String(x).trim() === "")) continue;
    let tv: any = r[ti];
    if (tcol >= 0 && /date/.test(head[ti])) tv = `${r[ti]} ${r[tcol]}`;
    const t = toUnix(tv);
    const n = (x: any) => Number(String(x).replace(/,/g, ""));
    const row: CandleRow = [t, n(r[oi]), n(r[hi]), n(r[li]), n(r[ci]), vi < r.length ? n(r[vi]) || 0 : 0];
    if (!Number.isFinite(row[0]) || row.slice(1, 5).some(x => !Number.isFinite(x))) throw new Error(`Row ${rows.length + (hasHeader ? 2 : 1)} isn't time, open, high, low, close`);
    rows.push(row);
  }
  rows.sort((a, b) => a[0] - b[0]);
  return { rows, note: `${rows.length.toLocaleString()} candles read from ${file.name}` };
}

function toUnix(v: any): number {
  if (typeof v === "number") {
    if (v > 1e11) return Math.floor(v / 1000);         // ms
    if (v > 1e8) return Math.floor(v);                  // s
    return Math.round((v - 25569) * 86400);             // an Excel date serial
  }
  const s = String(v ?? "").trim();
  if (/^\d+(\.\d+)?$/.test(s)) return toUnix(Number(s));
  const iso = s.replace(/\./g, "-").replace(" ", "T");
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + (iso.length <= 10 ? "T00:00:00Z" : "Z"));
  return Number.isFinite(t) ? Math.floor(t / 1000) : NaN;
}

function parseCsv(text: string): string[][] {
  const lines = text.replace(/\r/g, "").split("\n").filter(l => l.trim());
  if (!lines.length) return [];
  const sep = [",", ";", "\t", "|"].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0];
  return lines.map(l => l.split(sep).map(x => x.trim().replace(/^"|"$/g, "")));
}

// A minimal .xlsx reader: the zip's first sheet and its shared strings, unzipped by the browser
async function readXlsx(file: File): Promise<any[][]> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const dv = new DataView(buf.buffer);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("This isn't an .xlsx file");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = new Map<string, { method: number; size: number; offset: number }>();
  for (let i = 0; i < count; i++) {
    const method = dv.getUint16(p + 10, true), size = dv.getUint32(p + 20, true), nameLen = dv.getUint16(p + 28, true);
    const extra = dv.getUint16(p + 30, true), comment = dv.getUint16(p + 32, true), offset = dv.getUint32(p + 42, true);
    files.set(new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nameLen)), { method, size, offset });
    p += 46 + nameLen + extra + comment;
  }
  const read = async (name: string): Promise<string | null> => {
    const f = files.get(name);
    if (!f) return null;
    const start = f.offset + 30 + dv.getUint16(f.offset + 26, true) + dv.getUint16(f.offset + 28, true);
    const data = buf.subarray(start, start + f.size);
    if (f.method === 0) return new TextDecoder().decode(data);
    const out = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer();
    return new TextDecoder().decode(out);
  };
  const sheetName = Array.from(files.keys()).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
  if (!sheetName) throw new Error("The workbook has no sheet");
  const xml = new DOMParser();
  const shared: string[] = [];
  const ss = await read("xl/sharedStrings.xml");
  if (ss) xml.parseFromString(ss, "application/xml").querySelectorAll("si").forEach(si => shared.push(si.textContent || ""));
  const sheet = xml.parseFromString((await read(sheetName)) || "", "application/xml");
  const rows: any[][] = [];
  sheet.querySelectorAll("sheetData > row").forEach(row => {
    const out: any[] = [];
    row.querySelectorAll("c").forEach(c => {
      const ref = c.getAttribute("r") || "";
      const letters = ref.replace(/\d+/g, "");
      let ci = 0;
      for (let k = 0; k < letters.length; k++) ci = ci * 26 + (letters.charCodeAt(k) - 64);
      const v = c.querySelector("v")?.textContent ?? c.querySelector("is")?.textContent ?? "";
      const type = c.getAttribute("t");
      out[Math.max(0, ci - 1)] = type === "s" ? shared[Number(v)] ?? "" : type === "inlineStr" || type === "str" ? v : v === "" ? "" : Number(v);
    });
    rows.push(Array.from(out, x => x ?? ""));
  });
  return rows;
}

// The AI's plan (core/games.py game_candles_plan) made into candles: each stretch from the site's
// candle maker, opening where the last one closed
export type CandlePlan = { start_price: number; volatility: "low" | "normal" | "high"; segments: { count: number; trend: "up" | "down" | "sideways"; bigger: "green" | "red" | "equal"; pattern: string | null }[] };
export function candlesFromPlan(plan: CandlePlan): { open: number; high: number; low: number; close: number }[] {
  const out: { open: number; high: number; low: number; close: number }[] = [];
  let price = plan.start_price || 100;
  const vol = plan.volatility === "high" ? 2 : plan.volatility === "low" ? 0.5 : 1;
  for (const sg of plan.segments) {
    const sk = sketchCandles({ count: sg.count, trend: sg.trend, bigger: sg.bigger, pattern: (sg.pattern || undefined) as SketchPattern | undefined, start: 100 });
    if (!sk.bars.length) continue;
    // (the maker draws around 100: scaled to the price here, opening at the last close)
    const base = sk.bars[0].open || 100;
    // (its moves as fractions of where it started, sized by the volatility)
    const f = (x: number) => price * (1 + ((x - base) / base) * vol);
    for (const b of sk.bars) out.push({ open: f(b.open), high: f(b.high), low: f(b.low), close: f(b.close) });
    price = out[out.length - 1].close;
  }
  // (each candle opens at the close before it)
  for (let i = 1; i < out.length; i++) {
    const shift = out[i - 1].close - out[i].open;
    out[i] = { open: out[i].open + shift, high: out[i].high + shift, low: out[i].low + shift, close: out[i].close + shift };
  }
  return out.map(c => ({ open: +c.open.toFixed(5), high: +Math.max(c.high, c.open, c.close).toFixed(5), low: +Math.max(1e-6, Math.min(c.low, c.open, c.close)).toFixed(5), close: +c.close.toFixed(5) }));
}

// A drawn path (points in 0..1, left to right, 0 the top) made into candles that follow it: the
// path is the close, each candle opens at the last close, with wicks and a little noise
export function candlesFromPath(points: { x: number; y: number }[], count: number, low: number, high: number, noise = 0.25): { open: number; high: number; low: number; close: number }[] {
  if (points.length < 2) return [];
  const pts = [...points].sort((a, b) => a.x - b.x);
  const at = (x: number) => {
    let i = pts.findIndex(p => p.x >= x);
    if (i <= 0) return pts[Math.max(0, i)].y;
    const a = pts[i - 1], b = pts[i];
    return a.y + (b.y - a.y) * ((x - a.x) / Math.max(1e-9, b.x - a.x));
  };
  const price = (y: number) => high - y * (high - low);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const step = (high - low) / Math.max(20, count) * 1.5;
  const out: { open: number; high: number; low: number; close: number }[] = [];
  let prev = price(at(pts[0].x));
  for (let i = 0; i < count; i++) {
    const x = pts[0].x + (pts[pts.length - 1].x - pts[0].x) * ((i + 1) / count);
    const close = price(at(x)) + (rnd() - 0.5) * step * noise * 2;
    const open = prev;
    const body = Math.abs(close - open);
    const hi = Math.max(open, close) + rnd() * (body * 0.6 + step * 0.4);
    const lo = Math.min(open, close) - rnd() * (body * 0.6 + step * 0.4);
    out.push({ open: +open.toFixed(5), high: +hi.toFixed(5), low: +Math.max(1e-6, lo).toFixed(5), close: +close.toFixed(5) });
    prev = close;
  }
  return out;
}

// A screenshot of a chart (TradingView's or any) turned into candles (analysis/candlesImage: every
// candle's wick, body and way read from the pixels). Prices: the highest wick in the picture is
// `high`, the lowest `low`, the rest in between as drawn.
export async function candlesFromImage(file: Blob, low: number, high: number): Promise<{ open: number; high: number; low: number; close: number }[]> {
  const { imagePixels } = await import("./voice/imageTheme");
  const { readImageCandles } = await import("./analysis/candlesImage");
  const found = readImageCandles(await imagePixels(file));
  if (!found || found.candles.length < 10) throw new Error("Couldn't find the candles in that picture: try a screenshot of just the chart");
  const cs = found.candles;
  const yTop = Math.min(...cs.map(c => c.top)), yBot = Math.max(...cs.map(c => c.bottom));
  const price = (y: number) => high - ((y - yTop) / Math.max(1, yBot - yTop)) * (high - low);
  return cs.map(c => {
    const bt = price(c.bodyTop), bb = price(c.bodyBottom);
    return { open: c.up ? bb : bt, close: c.up ? bt : bb, high: price(c.top), low: price(c.bottom) };
  });
}
