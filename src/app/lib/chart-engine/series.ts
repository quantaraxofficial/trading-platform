// A series: its bars or values (kept in time order), its options, its price lines and the plugins
// attached to it. Drawing lives in renderers.ts; the chart (chart.ts) places it.
import type { AutoscaleInfo, ISeriesPrimitive, SeriesType, Time } from "./types";
import { LineStyle, LineType, PriceLineSource } from "./types";
import { clone, merge, priceFormatter, precisionOf, toSeconds } from "./util";
import type { ScaleSource } from "./priceScale";
import type { ChartModel } from "./chart";

export type Item = { time: number; original: any; open?: number; high?: number; low?: number; close?: number; value?: number; whitespace: boolean };

const COMMON = {
  title: "", visible: true, lastValueVisible: true, priceLineVisible: true, priceLineSource: PriceLineSource.LastBar,
  priceLineWidth: 1, priceLineColor: "", priceLineStyle: LineStyle.Dashed, baseLineVisible: true, baseLineColor: "#B2B5BE",
  baseLineWidth: 1, baseLineStyle: LineStyle.Solid, priceFormat: { type: "price", precision: 2, minMove: 0.01 } as any,
  priceScaleId: undefined as string | undefined, autoscaleInfoProvider: undefined as any, lastPriceAnimation: 0,
};
export const DEFAULTS: Record<SeriesType, Record<string, any>> = {
  Candlestick: { ...COMMON, upColor: "#26a69a", downColor: "#ef5350", wickVisible: true, borderVisible: true, borderColor: "#378658", borderUpColor: "#26a69a", borderDownColor: "#ef5350", wickColor: "#737375", wickUpColor: "#26a69a", wickDownColor: "#ef5350" },
  Bar: { ...COMMON, upColor: "#26a69a", downColor: "#ef5350", openVisible: true, thinBars: true },
  Line: { ...COMMON, color: "#2196f3", lineStyle: LineStyle.Solid, lineWidth: 3, lineType: LineType.Simple, lineVisible: true, pointMarkersVisible: false, pointMarkersRadius: undefined, crosshairMarkerVisible: true, crosshairMarkerRadius: 4, crosshairMarkerBorderColor: "", crosshairMarkerBackgroundColor: "", crosshairMarkerBorderWidth: 2 },
  Area: { ...COMMON, topColor: "rgba( 46, 220, 135, 0.4)", bottomColor: "rgba( 40, 221, 100, 0)", invertFilledArea: false, relativeGradient: false, lineColor: "#33D778", lineStyle: LineStyle.Solid, lineWidth: 3, lineType: LineType.Simple, lineVisible: true, pointMarkersVisible: false, crosshairMarkerVisible: true, crosshairMarkerRadius: 4, crosshairMarkerBorderColor: "", crosshairMarkerBackgroundColor: "", crosshairMarkerBorderWidth: 2 },
  Baseline: { ...COMMON, baseValue: { type: "price", price: 0 }, relativeGradient: false, topFillColor1: "rgba(38, 166, 154, 0.28)", topFillColor2: "rgba(38, 166, 154, 0.05)", topLineColor: "rgba(38, 166, 154, 1)", bottomFillColor1: "rgba(239, 83, 80, 0.05)", bottomFillColor2: "rgba(239, 83, 80, 0.28)", bottomLineColor: "rgba(239, 83, 80, 1)", lineWidth: 3, lineStyle: LineStyle.Solid, lineType: LineType.Simple, lineVisible: true, pointMarkersVisible: false, crosshairMarkerVisible: true, crosshairMarkerRadius: 4, crosshairMarkerBorderColor: "", crosshairMarkerBackgroundColor: "", crosshairMarkerBorderWidth: 2 },
  Histogram: { ...COMMON, color: "#26a69a", base: 0 },
  Custom: { ...COMMON, color: "#2196f3" },
};
const OHLC = (t: SeriesType) => t === "Candlestick" || t === "Bar";
// (as in lightweight-charts: a candlestick's borderColor / wickColor set both the up and down ones)
export function upDown(type: SeriesType, o: Record<string, any>): Record<string, any> {
  if (type !== "Candlestick" || !o) return o;
  const out = { ...o };
  if (o.borderColor !== undefined) { out.borderUpColor = o.borderColor; out.borderDownColor = o.borderColor; }
  if (o.wickColor !== undefined) { out.wickUpColor = o.wickColor; out.wickDownColor = o.wickColor; }
  return out;
}

export type PriceLineOptions = { id?: string; price: number; color: string; lineWidth: number; lineStyle: number; lineVisible: boolean; axisLabelVisible: boolean; title: string; axisLabelColor: string; axisLabelTextColor: string };
export class PriceLine {
  options: PriceLineOptions;
  constructor(private series: SeriesModel, o: Partial<PriceLineOptions>) {
    this.options = { price: 0, color: "#FF0000", lineWidth: 1, lineStyle: LineStyle.Solid, lineVisible: true, axisLabelVisible: true, title: "", axisLabelColor: "", axisLabelTextColor: "", ...o } as PriceLineOptions;
  }
  applyOptions(o: Partial<PriceLineOptions>) { merge(this.options as any, o); this.series.chart.invalidate(); }
}

export class SeriesModel implements ScaleSource {
  items: Item[] = [];
  private byTime = new Map<number, number>();
  options: Record<string, any>;
  priceLines: PriceLine[] = [];
  primitives: ISeriesPrimitive[] = [];
  paneIndex = 0;
  // each item's logical index on the time scale (filled by the chart after the time points change)
  idx: Int32Array = new Int32Array(0);
  api!: SeriesApi;
  constructor(public chart: ChartModel, public type: SeriesType, options: Record<string, any>, public customDefaults: Record<string, any> = {}) {
    this.options = merge(clone({ ...DEFAULTS[type], ...customDefaults }), upDown(type, options));
  }
  get priceScaleId(): string { return this.options.priceScaleId ?? this.chart.defaultScaleId(); }
  visible() { return !!this.options.visible; }
  minMove() { const pf = this.options.priceFormat || {}; return pf.minMove ?? (pf.precision !== undefined ? 10 ** -pf.precision : 0.01); }
  private fmt: ((p: number) => string) | null = null;
  private fmtKey = "";
  formatPrice(p: number): string {
    const key = JSON.stringify(this.options.priceFormat || {}) + (this.chart.options.localization?.priceFormatter ? "f" : "");
    if (!this.fmt || key !== this.fmtKey) {
      this.fmtKey = key;
      const lf = this.chart.options.localization?.priceFormatter;
      const pf = this.options.priceFormat || {};
      this.fmt = lf && pf.type !== "custom" && pf.type !== "volume" ? lf : priceFormatter(pf);
    }
    return this.fmt!(p);
  }
  precision() { const pf = this.options.priceFormat || {}; return pf.precision ?? precisionOf(pf.minMove ?? 0.01); }

  // ---- data
  private toItem(d: any): Item {
    const time = toSeconds(d.time);
    if (OHLC(this.type)) {
      const ok = typeof d.close === "number" && typeof d.open === "number";
      return { time, original: d, open: d.open, high: d.high ?? Math.max(d.open, d.close), low: d.low ?? Math.min(d.open, d.close), close: d.close, whitespace: !ok };
    }
    const v = typeof d.value === "number" ? d.value : (this.type === "Custom" && typeof d.close === "number" ? d.close : undefined);
    return { time, original: d, value: v, whitespace: v === undefined || !isFinite(v) };
  }
  setData(data: readonly any[]) {
    const out: Item[] = [];
    for (const d of data) {
      if (!d || d.time === undefined) continue;
      const it = this.toItem(d);
      if (!isFinite(it.time)) continue;
      // (lightweight-charts requires ascending unique times; a repeat replaces the one before)
      if (out.length && out[out.length - 1].time === it.time) out[out.length - 1] = it;
      else if (out.length && out[out.length - 1].time > it.time) { out.push(it); out.sort((a, b) => a.time - b.time); }
      else out.push(it);
    }
    this.items = out;
    this.reindex();
    this.chart.dataChanged(this, "full");
  }
  update(d: any, historicalUpdate = false) {
    const it = this.toItem(d);
    if (!isFinite(it.time)) return;
    const last = this.items[this.items.length - 1];
    if (!last || it.time > last.time) { this.items.push(it); this.byTime.set(it.time, this.items.length - 1); }
    else if (it.time === last.time) this.items[this.items.length - 1] = it;
    else {
      const i = this.byTime.get(it.time);
      if (i !== undefined) this.items[i] = it;
      else if (historicalUpdate) { this.items.push(it); this.items.sort((a, b) => a.time - b.time); this.reindex(); }
      else throw new Error(`Cannot update oldest data, last time=${last.time}, new time=${it.time}`);
    }
    this.chart.dataChanged(this, "update");
  }
  pop(count = 1): any[] {
    const out = this.items.splice(Math.max(0, this.items.length - count), count).map(i => i.original);
    this.reindex();
    this.chart.dataChanged(this, "full");
    return out;
  }
  private reindex() { this.byTime.clear(); this.items.forEach((it, i) => this.byTime.set(it.time, i)); }
  times(): number[] { return this.items.map(i => i.time); }
  itemAtTime(t: number): Item | null { const i = this.byTime.get(t); return i === undefined ? null : this.items[i]; }
  // the item at a logical index (exact; or the nearest one on a side)
  itemIndexAtLogical(l: number, dir: -1 | 0 | 1 = 0): number {
    const idx = this.idx;
    let lo = 0, hi = idx.length - 1;
    if (hi < 0) return -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (idx[m] === l) return m; if (idx[m] < l) lo = m + 1; else hi = m - 1; }
    if (dir === -1) return hi >= 0 ? hi : -1;
    if (dir === 1) return lo < idx.length ? lo : -1;
    return -1;
  }
  // items whose logical index is in [from, to]
  visibleSlice(from: number, to: number): [number, number] {
    const idx = this.idx;
    let lo = 0, hi = idx.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (idx[m] < from) lo = m + 1; else hi = m; }
    const a = lo;
    hi = idx.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (idx[m] <= to) lo = m + 1; else hi = m; }
    return [a, lo];
  }
  barValue(it: Item): number | undefined { return OHLC(this.type) ? it.close : it.value; }

  // ---- scale source
  firstValue(from: number, to: number): number | null {
    const [a, b] = this.visibleSlice(Math.floor(from), Math.ceil(to));
    for (let i = a; i < b; i++) { const it = this.items[i]; if (!it.whitespace) return this.barValue(it) ?? null; }
    for (let i = a - 1; i >= 0; i--) { const it = this.items[i]; if (!it.whitespace) return this.barValue(it) ?? null; }
    return null;
  }
  private baseAutoscale(from: number, to: number): AutoscaleInfo {
    const [a, b] = this.visibleSlice(Math.floor(from), Math.ceil(to));
    let min = Infinity, max = -Infinity;
    const ohlc = OHLC(this.type);
    for (let i = a; i < b; i++) {
      const it = this.items[i];
      if (it.whitespace) continue;
      if (ohlc) { if (it.low! < min) min = it.low!; if (it.high! > max) max = it.high!; }
      else { if (it.value! < min) min = it.value!; if (it.value! > max) max = it.value!; }
    }
    if (this.type === "Histogram") { const base = this.options.base ?? 0; min = Math.min(min, base); max = Math.max(max, base); }
    if (this.type === "Baseline" && this.options.baseValue?.type === "price" && min <= max) {
      // (the baseline isn't part of the range in lightweight-charts either — only the values)
    }
    // price lines with a label don't widen the range (as in lightweight-charts)
    const r = min <= max ? { minValue: min, maxValue: max } : null;
    const marker = this.chart.markerMargins(this);
    return { priceRange: r, margins: marker || undefined } as any;
  }
  autoscaleInfo(from: number, to: number): AutoscaleInfo {
    const base = () => this.baseAutoscale(from, to);
    let info: AutoscaleInfo = this.options.autoscaleInfoProvider ? this.options.autoscaleInfoProvider(base) : base();
    for (const p of this.primitives) {
      const pi = p.autoscaleInfo?.(from as any, to as any);
      if (!pi?.priceRange) continue;
      if (!info?.priceRange) info = { priceRange: { ...pi.priceRange }, margins: info?.margins };
      else info = { ...info, priceRange: { minValue: Math.min(info.priceRange.minValue, pi.priceRange.minValue), maxValue: Math.max(info.priceRange.maxValue, pi.priceRange.maxValue) } };
    }
    return info;
  }
  // The last bar's value and colour (for the last-value label and the price line)
  lastValue(visibleOnly: boolean): { value: number; color: string; index: number } | null {
    let i = this.items.length - 1;
    if (visibleOnly || this.options.priceLineSource === PriceLineSource.LastVisible) {
      const r = this.chart.timeScale.visibleStrictRange();
      if (r) i = this.visibleSlice(r.from, r.to)[1] - 1;
    }
    for (; i >= 0; i--) {
      const it = this.items[i];
      if (it.whitespace) continue;
      return { value: this.barValue(it)!, color: this.barColor(it, i), index: i };
    }
    return null;
  }
  // A bar's main colour (its own, else up / down, else the series')
  barColor(it: Item, i: number): string {
    const o = this.options, d = it.original || {};
    switch (this.type) {
      case "Candlestick": return d.color || (it.close! >= it.open! ? o.upColor : o.downColor);
      case "Bar": return d.color || (it.close! >= it.open! ? o.upColor : o.downColor);
      case "Area": return d.lineColor || o.lineColor;
      case "Baseline": { const base = o.baseValue?.price ?? 0; return it.value! >= base ? (d.topLineColor || o.topLineColor) : (d.bottomLineColor || o.bottomLineColor); }
      default: return d.color || o.color;
    }
  }
}

export class SeriesApi {
  constructor(public m: SeriesModel) { m.api = this; }
  setData(data: readonly any[]) { this.m.setData(data); }
  update(bar: any, historicalUpdate?: boolean) { this.m.update(bar, historicalUpdate); }
  pop(count?: number) { return this.m.pop(count); }
  data(): readonly any[] { return this.m.items.map(i => i.original); }
  dataByIndex(logical: number, mismatch?: number): any | null {
    const i = this.m.itemIndexAtLogical(Math.round(logical), (mismatch ?? 0) as any);
    return i < 0 ? null : this.m.items[i].original;
  }
  barsInLogicalRange(range: { from: number; to: number }) {
    if (!this.m.items.length) return null;
    const [a, b] = this.m.visibleSlice(Math.floor(range.from), Math.ceil(range.to));
    const first = this.m.idx[0], last = this.m.idx[this.m.idx.length - 1];
    return {
      from: a < b ? this.m.items[a].original.time : undefined, to: a < b ? this.m.items[b - 1].original.time : undefined,
      barsBefore: Math.floor(range.from) - first, barsAfter: last - Math.ceil(range.to),
    };
  }
  applyOptions(o: Record<string, any>) {
    const scaleBefore = this.m.priceScaleId;
    merge(this.m.options, upDown(this.m.type, o));
    if (this.m.priceScaleId !== scaleBefore) this.m.chart.layoutScales();
    this.m.chart.invalidate();
  }
  options(): Record<string, any> { return clone(this.m.options); }
  seriesType(): SeriesType { return this.m.type; }
  priceScale() { return this.m.chart.priceScaleApi(this.m.priceScaleId, this.m.paneIndex); }
  priceToCoordinate(price: number): number | null {
    this.m.chart.ensureFresh();
    const s = this.m.chart.scaleFor(this.m);
    if (!s || s.isEmpty() || !isFinite(price)) return null;
    return s.priceToCoordinate(price);
  }
  coordinateToPrice(y: number): number | null {
    this.m.chart.ensureFresh();
    const s = this.m.chart.scaleFor(this.m);
    if (!s || s.isEmpty()) return null;
    return s.coordinateToPrice(y);
  }
  priceFormatter() { return { format: (p: number) => this.m.formatPrice(p) }; }
  createPriceLine(o: Partial<PriceLineOptions>) {
    const l = new PriceLine(this.m, o);
    const api = { applyOptions: (x: Partial<PriceLineOptions>) => l.applyOptions(x), options: () => clone(l.options), _line: l };
    (l as any)._api = api;
    this.m.priceLines.push(l);
    this.m.chart.invalidate();
    return api;
  }
  removePriceLine(line: any) {
    const l: PriceLine = line?._line || line;
    this.m.priceLines = this.m.priceLines.filter(x => x !== l);
    this.m.chart.invalidate();
  }
  priceLines() { return this.m.priceLines.map(l => (l as any)._api); }
  attachPrimitive(p: ISeriesPrimitive) {
    this.m.primitives.push(p);
    p.attached?.({ chart: this.m.chart.api, series: this, requestUpdate: () => this.m.chart.invalidate(), horzScaleBehavior: null });
    this.m.chart.invalidate();
  }
  detachPrimitive(p: ISeriesPrimitive) {
    const i = this.m.primitives.indexOf(p);
    if (i < 0) return;
    this.m.primitives.splice(i, 1);
    p.detached?.();
    this.m.chart.invalidate();
  }
  getPane() { return this.m.chart.paneApi(this.m.paneIndex); }
  moveToPane(paneIndex: number) { this.m.chart.moveSeriesToPane(this.m, paneIndex); }
  seriesOrder() { return this.m.chart.seriesOrder(this.m); }
  setSeriesOrder(order: number) { this.m.chart.setSeriesOrder(this.m, order); }
  subscribeDataChanged(f: (scope: "full" | "update") => void) { this.m.chart.dataChangedDelegate(this.m).subscribe(f); }
  unsubscribeDataChanged(f: (scope: "full" | "update") => void) { this.m.chart.dataChangedDelegate(this.m).unsubscribe(f); }
  lastValueData(globalLast: boolean) {
    const l = this.m.lastValue(!globalLast);
    return l ? { noData: false, price: l.value, color: l.color } : { noData: true };
  }
}
export type { Time };
