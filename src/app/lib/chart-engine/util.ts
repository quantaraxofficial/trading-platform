// Helpers shared by the engine: options, times, line dashes, price formatting, text widths.
import { LineStyle, type PriceFormat, type Time } from "./types";

export const isObj = (v: any): v is Record<string, any> => v !== null && typeof v === "object" && !Array.isArray(v);
// Options merge: plain objects merge deeply; anything else (arrays, functions, null) replaces
export function merge<T extends Record<string, any>>(target: T, patch: Record<string, any> | undefined | null): T {
  if (!patch) return target;
  for (const k of Object.keys(patch)) {
    const v = patch[k];
    if (v === undefined) continue;
    if (isObj(v) && isObj((target as any)[k])) merge((target as any)[k], v);
    else (target as any)[k] = isObj(v) ? merge({}, v) : v;
  }
  return target;
}
export const clone = <T,>(o: T): T => merge({} as any, o as any);
export const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

// Times: UTC seconds; a business day ({year, month, day} or "yyyy-mm-dd") is that day at 00:00 UTC
export function toSeconds(t: Time): number {
  if (typeof t === "number") return t;
  if (typeof t === "string") { const [y, m, d] = t.split("-").map(Number); return Date.UTC(y, m - 1, d) / 1000; }
  if (t && typeof t === "object") return Date.UTC((t as any).year, (t as any).month - 1, (t as any).day) / 1000;
  return NaN;
}

export function dashOf(style: number | undefined, width: number): number[] {
  switch (style) {
    case LineStyle.Dotted: return [width, width];
    case LineStyle.Dashed: return [2 * width, 2 * width];
    case LineStyle.LargeDashed: return [6 * width, 6 * width];
    case LineStyle.SparseDotted: return [width, 4 * width];
    default: return [];
  }
}

// Price formatting, from a series' priceFormat (precision, minMove, volume / percent / custom)
export function priceFormatter(pf: PriceFormat | undefined): (p: number) => string {
  const f: PriceFormat = { type: "price", precision: 2, minMove: 0.01, ...(pf || {}) } as PriceFormat;
  if (f.type === "custom" && f.formatter) return f.formatter;
  if (f.type === "volume") return formatVolume;
  const prec = f.precision ?? precisionOf(f.minMove ?? 0.01);
  if (f.type === "percent") return p => `${fixed(p, prec)}%`;
  return p => fixed(p, prec);
}
export function precisionOf(minMove: number): number {
  if (!(minMove > 0)) return 2;
  let p = 0;
  while (p < 15 && Math.abs(Math.round(minMove * 10 ** p) - minMove * 10 ** p) > 1e-9) p++;
  return p;
}
// (a minus sign as TradingView writes it: "−" U+2212)
export function fixed(p: number, prec: number): string {
  if (!isFinite(p)) return "";
  const s = Math.abs(p).toFixed(prec);
  return p < 0 && Number(s) !== 0 ? `−${s}` : s;
}
export function formatVolume(v: number): string {
  const a = Math.abs(v), sign = v < 0 ? "−" : "";
  const r = (x: number) => (Math.round(x * 100) / 100).toString();
  if (a < 995) return sign + r(a);
  if (a < 999995) return sign + r(a / 1000) + "K";
  if (a < 999999995) return sign + r(a / 1e6) + "M";
  return sign + r(a / 1e9) + "B";
}

export const makeFont = (size: number, family: string, style = "") => `${style ? style + " " : ""}${size}px ${family}`;
export const DEFAULT_FONT = "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif";

// Text widths, cached per font (measuring is the slow part of drawing axes)
const widthCache = new Map<string, Map<string, number>>();
let measureCtx: CanvasRenderingContext2D | null = null;
export function textWidth(text: string, font: string): number {
  let byFont = widthCache.get(font);
  if (!byFont) { byFont = new Map(); widthCache.set(font, byFont); }
  // (digits are the same width in these fonts: "1,234.56" measures like "0,000.00")
  const key = text.replace(/[1-9]/g, "0");
  let w = byFont.get(key);
  if (w === undefined) {
    if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
    if (!measureCtx) return text.length * 7;
    measureCtx.font = font;
    w = measureCtx.measureText(key).width;
    if (byFont.size > 2000) byFont.clear();
    byFont.set(key, w);
  }
  return w;
}

// Colour helpers: a colour with its alpha scaled (for fills), parsed once
const rgbaCache = new Map<string, [number, number, number, number]>();
export function parseColor(c: string): [number, number, number, number] {
  const hit = rgbaCache.get(c);
  if (hit) return hit;
  let out: [number, number, number, number] = [0, 0, 0, 1];
  const s = c.trim().toLowerCase();
  let m: RegExpMatchArray | null;
  if (s === "transparent") out = [0, 0, 0, 0];
  else if ((m = s.match(/^#([0-9a-f]{3,8})$/))) {
    const h = m[1];
    const x = h.length <= 4 ? h.split("").map(ch => parseInt(ch + ch, 16)) : (h.match(/../g) || []).map(p => parseInt(p, 16));
    out = [x[0], x[1], x[2], x.length > 3 ? x[3] / 255 : 1];
  } else if ((m = s.match(/^rgba?\(([^)]+)\)$/))) {
    const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
    out = [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  }
  if (rgbaCache.size > 500) rgbaCache.clear();
  rgbaCache.set(c, out);
  return out;
}
export const isTransparent = (c: string | undefined) => !c || parseColor(c)[3] === 0;
// A readable text colour on a background (TradingView's labels: white on dark, black on light)
export function contrastText(bg: string): string {
  const [r, g, b] = parseColor(bg);
  return 0.199 * r + 0.687 * g + 0.114 * b > 160 ? "#000000" : "#FFFFFF";
}

export class Delegate<A extends any[] = any[]> {
  private subs: { f: (...a: A) => void; once: boolean }[] = [];
  subscribe(f: (...a: A) => void, once = false) { this.subs.push({ f, once }); }
  unsubscribe(f: (...a: A) => void) { this.subs = this.subs.filter(s => s.f !== f); }
  has() { return this.subs.length > 0; }
  fire(...a: A) {
    const list = this.subs.slice();
    this.subs = this.subs.filter(s => !s.once);
    for (const s of list) { try { s.f(...a); } catch (e) { console.error(e); } }
  }
  clear() { this.subs = []; }
}
