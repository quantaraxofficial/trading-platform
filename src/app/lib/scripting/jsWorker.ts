// Runs a JavaScript (or TypeScript, already turned into JavaScript) indicator off the page, in its
// own worker that is ended after each run. The script gets the bars as arrays and a small API
// (indicator, input.*, ta.*, plot, hline, fill, plotshape, log); network and storage are taken away
// before it runs, so a shared script can't reach the site's API with the viewer's session.

import * as T from "./ta";

const BLOCK = ["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "importScripts", "indexedDB", "caches", "BroadcastChannel", "Worker", "SharedWorker", "navigator", "location"];

type Series = number[];
const COLORS: Record<string, string> = {
  red: "#F23645", green: "#089981", blue: "#2962FF", orange: "#FF9800", purple: "#9C27B0", yellow: "#FDD835", lime: "#00E676",
  aqua: "#00BCD4", fuchsia: "#E040FB", gray: "#787B86", white: "#FFFFFF", black: "#363A45", teal: "#00897B", maroon: "#880E4F", navy: "#311B92", olive: "#808000", silver: "#B2B5BE",
};

self.onmessage = (e: MessageEvent) => {
  const { code, bars, overrides, symbol, timeframe } = e.data as { code: string; bars: { time: number[]; open: Series; high: Series; low: Series; close: Series; volume: Series }; overrides: Record<string, unknown>; symbol: string; timeframe: string };
  const send = postMessage.bind(self);
  for (const k of BLOCK) {
    try { Object.defineProperty(self, k, { value: undefined, configurable: false, writable: false }); } catch { /* */ }
    let p = Object.getPrototypeOf(self);
    while (p) { try { if (Object.prototype.hasOwnProperty.call(p, k)) Object.defineProperty(p, k, { value: undefined, configurable: false, writable: false }); } catch { /* */ } p = Object.getPrototypeOf(p); }
  }

  const n = bars.close.length;
  const { open, high, low, close, volume, time } = bars;
  const hl2 = high.map((h, i) => (h + low[i]) / 2);
  const hlc3 = high.map((h, i) => (h + low[i] + close[i]) / 3);
  const ohlc4 = open.map((o, i) => (o + high[i] + low[i] + close[i]) / 4);
  const out = { meta: { title: "My script", shortTitle: undefined as string | undefined, overlay: false }, plots: [] as any[], hlines: [] as any[], fills: [] as any[], markers: [] as any[], logs: [] as string[], legend: [] as string[] };
  let inputNo = 0;
  const declared = new Map<number, string>();   // input order → its variable (filled by the host's scan)
  const names: string[] = (e.data.inputNames || []);
  names.forEach((v, i) => declared.set(i, v));

  const series = (v: number | Series): Series => (Array.isArray(v) ? v : new Array(n).fill(v));
  const inputFn = (kind: string) => (defval: unknown, _title?: string) => {
    const name = declared.get(inputNo++);
    const v = name !== undefined && overrides[name] !== undefined ? overrides[name] : defval;
    if (kind !== "bool" && kind !== "source") out.legend.push(String(v));
    if (kind === "source") return ({ open, high, low, close, volume, hl2, hlc3, ohlc4 } as Record<string, Series>)[String(v)] ?? (Array.isArray(v) ? v : close);
    return kind === "int" ? Math.round(Number(v)) : kind === "float" ? Number(v) : v;
  };
  const input = Object.assign(inputFn("any"), { int: inputFn("int"), float: inputFn("float"), bool: inputFn("bool"), string: inputFn("string"), color: inputFn("color"), source: (d: unknown, t?: string) => inputFn("source")(d === close ? "close" : d === open ? "open" : d === high ? "high" : d === low ? "low" : d === hl2 ? "hl2" : d === hlc3 ? "hlc3" : d === ohlc4 ? "ohlc4" : d, t) });
  const cross = (a: number | Series, b: number | Series, dir: number) => { const A = series(a), B = series(b); return A.map((v, i) => i > 0 && (dir >= 0 && v > B[i] && A[i - 1] <= B[i - 1] || dir <= 0 && v < B[i] && A[i - 1] >= B[i - 1])); };
  const ta = {
    sma: (s: Series, l: number) => T.sma(s, l), ema: (s: Series, l: number) => T.ema(s, l), rma: (s: Series, l: number) => T.smma(s, l), wma: (s: Series, l: number) => T.lwma(s, l),
    rsi: (s: Series, l: number) => T.rsi(s, l), stdev: (s: Series, l: number) => T.stdev(s, l), highest: (s: Series, l: number) => T.highest(s, l), lowest: (s: Series, l: number) => T.lowest(s, l),
    cci: (s: Series, l: number) => T.cci(s, l), tr: () => T.trueRange(high, low, close), atr: (l: number) => T.smma(T.trueRange(high, low, close), l),
    change: (s: Series, l = 1) => s.map((v, i) => (i >= l ? v - s[i - l] : NaN)),
    crossover: (a: number | Series, b: number | Series) => cross(a, b, 1), crossunder: (a: number | Series, b: number | Series) => cross(a, b, -1), cross: (a: number | Series, b: number | Series) => cross(a, b, 0),
    macd: (s: Series, f = 12, sl = 26, sig = 9) => { const fa = T.ema(s, f), sa = T.ema(s, sl); const m = fa.map((v, i) => v - sa[i]); const firstOk = m.findIndex(Number.isFinite); const sg = firstOk < 0 ? m.map(() => NaN) : [...m.slice(0, firstOk).map(() => NaN), ...T.ema(m.slice(firstOk), sig)]; return { macd: m, signal: sg, hist: m.map((v, i) => v - sg[i]) }; },
    bb: (s: Series, l = 20, mult = 2) => { const b = T.sma(s, l), d = T.stdev(s, l); return { basis: b, upper: b.map((v, i) => v + mult * d[i]), lower: b.map((v, i) => v - mult * d[i]) }; },
    vwap: () => { let pv = 0, vv = 0, day = -1; return hlc3.map((p, i) => { const d = Math.floor(time[i] / 86400); if (d !== day) { day = d; pv = 0; vv = 0; } pv += p * (volume[i] || 0); vv += volume[i] || 0; return vv ? pv / vv : p; }); },
  };
  const color = Object.assign({ ...COLORS }, {
    rgb: (r: number, g: number, b: number, t = 0) => `rgba(${r},${g},${b},${(100 - t) / 100})`,
    new: (c: string, t = 0) => { const m = /^#([0-9a-f]{6})$/i.exec(c); if (!m) return c; const v = parseInt(m[1], 16); return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${(100 - t) / 100})`; },
  });
  const indicator = (title: string, o: { overlay?: boolean; shortTitle?: string } = {}) => { out.meta.title = String(title); out.meta.overlay = !!o.overlay; out.meta.shortTitle = o.shortTitle; };
  const plot = (s: number | Series, title = `Plot ${out.plots.length + 1}`, o: { color?: string; linewidth?: number; style?: string } = {}) => {
    out.plots.push({ title, color: o.color || "#2962FF", lineWidth: o.linewidth ?? 1, style: o.style || "line", values: series(s).map(v => (Number.isFinite(v) ? v : null)) });
    return { kind: "plot", index: out.plots.length - 1 };
  };
  const hline = (price: number, title = "", o: { color?: string; linestyle?: string; linewidth?: number } = {}) => {
    out.hlines.push({ id: out.hlines.length + 1, price, title, color: o.color || "#787B86", lineStyle: o.linestyle || "dashed", lineWidth: o.linewidth ?? 1 });
    return { kind: "hline", index: out.hlines.length - 1 };
  };
  const fill = (a: { kind: string; index: number }, b: { kind: string; index: number }, o: { color?: string; title?: string } = {}) => { out.fills.push({ a, b, title: o.title || "", color: o.color || "rgba(41,98,255,.1)" }); };
  const plotshape = (cond: boolean[] | Series, title = "", o: { location?: string; color?: string; style?: string; text?: string; textcolor?: string } = {}) => {
    const loc = o.location || "abovebar";
    const shape = o.style === "arrowup" || o.style === "triangleup" || o.style === "labelup" ? "arrowUp" : o.style === "arrowdown" || o.style === "triangledown" || o.style === "labeldown" ? "arrowDown" : o.style === "square" ? "square" : "circle";
    cond.forEach((c, i) => { if (c && (typeof c !== "number" || Number.isFinite(c))) out.markers.push({ i, position: loc === "belowbar" ? "belowBar" : loc === "absolute" ? "atPriceMiddle" : "aboveBar", color: o.color || "#2962FF", shape, text: o.text || "", textColor: o.textcolor, price: loc === "absolute" && typeof c === "number" ? c : undefined }); });
    void title;
  };
  const log = (...a: unknown[]) => { if (out.logs.length < 500) out.logs.push(a.map(x => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")); };
  const nz = (s: number | Series, r = 0) => (Array.isArray(s) ? s.map(v => (Number.isFinite(v) ? v : r)) : Number.isFinite(s) ? s : r);
  const na = NaN;
  const bar_index = Array.from({ length: n }, (_, i) => i);

  try {
    const fn = new Function("indicator", "input", "ta", "plot", "hline", "fill", "plotshape", "log", "color", "nz", "na", "open", "high", "low", "close", "volume", "time", "hl2", "hlc3", "ohlc4", "bar_index", "symbol", "timeframe", "console",
      `"use strict";\n${code}`);
    fn(indicator, input, ta, plot, hline, fill, plotshape, log, color, nz, na, open, high, low, close, volume, time, hl2, hlc3, ohlc4, bar_index, symbol, timeframe, { log, warn: log, error: log });
    send({ ok: out });
  } catch (err: any) {
    const m = /<anonymous>:(\d+):/.exec(String(err?.stack || ""));
    send({ error: { message: String(err?.message || err), line: m ? Math.max(1, Number(m[1]) - 3) : 1 } });
  }
};
