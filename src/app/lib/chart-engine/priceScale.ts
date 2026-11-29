// A price scale: the price range shown (auto-fitted to what's on screen, or set by dragging), its
// margins, its mode (normal, logarithmic, percent, indexed to 100), inverted or not, and its marks.
import { PriceScaleMode } from "./types";
import { Delegate } from "./util";

export const PRICE_SCALE_DEFAULTS = {
  autoScale: true, mode: PriceScaleMode.Normal as number, invertScale: false, alignLabels: true,
  scaleMargins: { top: 0.2, bottom: 0.1 }, borderVisible: true, borderColor: "#2B2B43", textColor: undefined as string | undefined,
  entireTextOnly: false, visible: true, ticksVisible: false, minimumWidth: 0, ensureEdgeTickMarksVisible: false,
};
export type PriceScaleOptions = typeof PRICE_SCALE_DEFAULTS;

type LogFormula = { logicalOffset: number; coordOffset: number };
const DEF_LOG: LogFormula = { logicalOffset: 4, coordOffset: 1e-4 };
const toLog = (p: number, f: LogFormula) => { const m = Math.abs(p); if (m < 1e-15) return 0; const r = Math.log10(m + f.coordOffset) + f.logicalOffset; return p < 0 ? -r : r; };
const fromLog = (l: number, f: LogFormula) => { const m = Math.abs(l); if (m < 1e-15) return 0; const r = 10 ** (m - f.logicalOffset) - f.coordOffset; return l < 0 ? -r : r; };
function logFormulaFor(min: number, max: number): LogFormula {
  const diff = Math.abs(max - min);
  if (diff >= 1 || diff < 1e-15) return DEF_LOG;
  const digits = Math.ceil(Math.abs(Math.log10(diff)));
  const lo = DEF_LOG.logicalOffset + digits;
  return { logicalOffset: lo, coordOffset: 1 / 10 ** lo };
}
const toPercent = (v: number, base: number) => { const r = 100 * (v - base) / base; return base < 0 ? -r : r; };
const fromPercent = (v: number, base: number) => (base < 0 ? -v : v) / 100 * base + base;
const toIndexed = (v: number, base: number) => { const r = 100 * (v - base) / base + 100; return base < 0 ? -r : r; };
const fromIndexed = (v: number, base: number) => ((base < 0 ? -(v - 100) : v - 100) / 100) * base + base;

// A source on the scale (a series, or a plugin): its first visible value (percent modes' base) and
// its range over the visible bars
export interface ScaleSource {
  visible(): boolean;
  firstValue(from: number, to: number): number | null;
  autoscaleInfo(from: number, to: number): { priceRange: { minValue: number; maxValue: number } | null; margins?: { above: number; below: number } } | null;
  minMove(): number;
  formatPrice(p: number): string;
}

export class PriceScaleModel {
  options: PriceScaleOptions;
  height = 0;
  // the range in the scale's own units (log / percent when in those modes)
  private range: { min: number; max: number } | null = null;
  private logF: LogFormula = DEF_LOG;
  private marginAbove = 0;
  private marginBelow = 0;
  sources: ScaleSource[] = [];
  base: number | null = null;   // percent / indexed base (the first visible value)
  readonly changed = new Delegate<[]>();
  constructor(public id: string, options: Partial<PriceScaleOptions> = {}) {
    this.options = { ...PRICE_SCALE_DEFAULTS, ...options, scaleMargins: { ...PRICE_SCALE_DEFAULTS.scaleMargins, ...(options.scaleMargins || {}) } };
  }
  isLog() { return this.options.mode === PriceScaleMode.Logarithmic; }
  isPercent() { return this.options.mode === PriceScaleMode.Percentage; }
  isIndexed() { return this.options.mode === PriceScaleMode.IndexedTo100; }
  isEmpty() { return this.range === null || this.height <= 0; }
  firstSource(): ScaleSource | null { return this.sources.find(s => s.visible()) || this.sources[0] || null; }
  private toLogical(p: number) {
    if (this.isLog()) return toLog(p, this.logF);
    if (this.isPercent() && this.base) return toPercent(p, this.base);
    if (this.isIndexed() && this.base) return toIndexed(p, this.base);
    return p;
  }
  private fromLogical(l: number) {
    if (this.isLog()) return fromLog(l, this.logF);
    if (this.isPercent() && this.base) return fromPercent(l, this.base);
    if (this.isIndexed() && this.base) return fromIndexed(l, this.base);
    return l;
  }
  private topMargin() { const m = this.options.scaleMargins; return this.options.invertScale ? m.bottom * this.height + this.marginBelow : m.top * this.height + this.marginAbove; }
  private bottomMargin() { const m = this.options.scaleMargins; return this.options.invertScale ? m.top * this.height + this.marginAbove : m.bottom * this.height + this.marginBelow; }
  internalHeight() { return Math.max(0, this.height - this.topMargin() - this.bottomMargin()); }
  private inv(y: number) { return this.options.invertScale ? y : this.height - 1 - y; }

  priceToCoordinate(price: number): number {
    if (!this.range) return 0;
    const l = this.toLogical(price);
    const len = this.range.max - this.range.min || 1;
    const invY = this.bottomMargin() + (this.internalHeight() - 1) * (l - this.range.min) / len;
    return this.inv(invY);
  }
  coordinateToPrice(y: number): number {
    if (!this.range) return 0;
    const invY = this.inv(y);
    const len = this.range.max - this.range.min;
    const l = this.range.min + len * ((invY - this.bottomMargin()) / (this.internalHeight() - 1 || 1));
    return this.fromLogical(l);
  }
  // The visible range in prices
  priceRange(): { from: number; to: number } | null {
    if (!this.range) return null;
    return { from: this.fromLogical(this.range.min), to: this.fromLogical(this.range.max) };
  }
  setPriceRange(from: number, to: number) {
    this.options.autoScale = false;
    if (this.isLog()) this.logF = logFormulaFor(Math.min(from, to), Math.max(from, to));
    this.range = { min: this.toLogical(Math.min(from, to)), max: this.toLogical(Math.max(from, to)) };
    this.changed.fire();
  }

  // Auto scale: the range of every visible source over the visible bars
  recalc(from: number, to: number) {
    const first = this.firstSource();
    this.base = first ? first.firstValue(from, to) : null;
    if (!this.options.autoScale && this.range) return;
    let min = Infinity, max = -Infinity, above = 0, below = 0;
    for (const s of this.sources) {
      if (!s.visible()) continue;
      const info = s.autoscaleInfo(from, to);
      const r = info?.priceRange;
      if (r && isFinite(r.minValue) && isFinite(r.maxValue)) {
        min = Math.min(min, r.minValue); max = Math.max(max, r.maxValue);
        if (info!.margins) { above = Math.max(above, info!.margins.above); below = Math.max(below, info!.margins.below); }
      }
    }
    this.marginAbove = above; this.marginBelow = below;
    if (!(min <= max)) { if (!this.range) this.range = { min: -0.5, max: 0.5 }; return; }
    if (min === max) { const e = 5 * (first?.minMove() || 0.01); min -= e; max += e; }
    if (this.isLog()) this.logF = logFormulaFor(min, max);
    this.range = { min: this.toLogical(min), max: this.toLogical(max) };
  }

  // Dragging the axis: scale the range around its middle (as on TradingView: drag down = squeeze)
  private scaleStart: { y: number; range: { min: number; max: number } } | null = null;
  startScale(y: number) { if (this.range) { this.scaleStart = { y, range: { ...this.range } }; this.options.autoScale = false; } }
  scaleTo(y: number) {
    if (!this.scaleStart || this.height <= 0) return;
    const s = this.scaleStart;
    const k = Math.exp((y - s.y) / this.height * 2 * (this.options.invertScale ? -1 : 1));
    const mid = (s.range.min + s.range.max) / 2, half = (s.range.max - s.range.min) / 2 * k;
    this.range = { min: mid - half, max: mid + half };
    this.changed.fire();
  }
  endScale() { this.scaleStart = null; }
  // Scrolling the scale up / down (dragging the pane when the scale is manual)
  private scrollStart: { y: number; range: { min: number; max: number } } | null = null;
  startScroll(y: number) { if (this.range) this.scrollStart = { y, range: { ...this.range } }; }
  scrollTo(y: number) {
    if (!this.scrollStart || !this.range) return;
    const s = this.scrollStart, len = s.range.max - s.range.min;
    const d = (y - s.y) / (this.internalHeight() - 1 || 1) * len * (this.options.invertScale ? -1 : 1);
    this.range = { min: s.range.min + d, max: s.range.max + d };
    this.changed.fire();
  }
  endScroll() { this.scrollStart = null; }

  // ---- tick marks (lightweight-charts' spans: 1, 2, 2.5, 5 × 10ⁿ, at least ~2.5 font heights apart)
  marks(fontSize: number): { coord: number; price: number; logical: number }[] {
    if (!this.range || this.height <= 0) return [];
    const top = this.toLogicalFromCoord(0), bottom = this.toLogicalFromCoord(this.height - 1);
    const high = Math.max(top, bottom), low = Math.min(top, bottom);
    if (!(high > low)) return [];
    const markH = Math.ceil(fontSize * 2.5);
    const src = this.firstSource();
    const minMove = this.isLog() || this.isPercent() || this.isIndexed() ? 0 : (src?.minMove() || 0);
    let span = this.tickSpan(high, low, (high - low) * markH / this.height, minMove);
    const out: { coord: number; price: number; logical: number }[] = [];
    let mod = high % span; mod += mod < 0 ? span : 0;
    let prev: number | null = null;
    const minC = this.options.entireTextOnly ? fontSize / 2 : 0, maxC = this.height - 1 - minC;
    for (let l = high - mod; l > low; l -= span) {
      const price = this.fromLogical(l);
      const c = this.priceToCoordinate(price);
      if (prev !== null && Math.abs(c - prev) < markH) continue;
      if (c < minC || c > maxC) continue;
      out.push({ coord: c, price, logical: l });
      prev = c;
      if (this.isLog()) span = this.tickSpan(l, low, (l - low) * markH / this.height, 0) || span;
      if (out.length > 200) break;
    }
    return out;
  }
  private toLogicalFromCoord(y: number) {
    const len = this.range!.max - this.range!.min;
    return this.range!.min + len * ((this.inv(y) - this.bottomMargin()) / (this.internalHeight() - 1 || 1));
  }
  private tickSpan(high: number, low: number, maxSpan: number, minMove: number): number {
    const calc = (div: number[]) => {
      let span = 10 ** Math.max(0, Math.ceil(Math.log10(high - low)));
      let i = 0, c = div[0];
      while (span >= maxSpan * c - 1e-14 && span > minMove + 1e-14 && span >= 1 - 1e-14) { span /= c; c = div[++i % div.length]; }
      if (span <= minMove + 1e-14) span = minMove || span;
      span = Math.max(1, span);
      if (Math.abs(span - 1) < 1e-14) {
        const frac = [2, 2.5, 2];
        i = 0; c = frac[0];
        while (span >= maxSpan * c - 1e-14 && span > minMove + 1e-14) { span /= c; c = frac[++i % frac.length]; }
      }
      return span;
    };
    return Math.min(calc([2, 2.5, 2]), calc([2, 2, 2.5]), calc([2.5, 2, 2]));
  }
  // A mark's label: percent / indexed scales show their own units
  formatMark(price: number, logical: number): string {
    if (this.isPercent()) return `${logical.toFixed(2)}%`;
    if (this.isIndexed()) return logical.toFixed(2);
    const src = this.firstSource();
    return src ? src.formatPrice(price) : price.toFixed(2);
  }
  formatPrice(price: number): string {
    if (this.isPercent() && this.base) return `${toPercent(price, this.base).toFixed(2)}%`;
    if (this.isIndexed() && this.base) return toIndexed(price, this.base).toFixed(2);
    const src = this.firstSource();
    return src ? src.formatPrice(price) : price.toFixed(2);
  }
}
