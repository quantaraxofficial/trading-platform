// The chart: its panes (each with series on price scales), one time scale under them all, the
// canvases and their layout, drawing, the mouse / wheel / touch, and the API the app calls.
//
// DOM (the same shape the app looks for): div.tv-lightweight-charts > table > a row per pane
// (left axis | pane | right axis), a 1px separator row between panes, and the time axis' row.
import type { ISeriesPrimitive, IPrimitivePaneView, MouseEventParams, SeriesType, Time } from "./types";
import { CrosshairMode, LineStyle, TickMarkType } from "./types";
import { TimeScaleModel, TIME_SCALE_DEFAULTS, defaultTickLabel, defaultTimeLabel, tickTypeOf } from "./timeScale";
import { PriceScaleModel, PRICE_SCALE_DEFAULTS } from "./priceScale";
import { reportFailure } from "@/lib/requestTracker";
import { SeriesApi, SeriesModel } from "./series";
import { Target, drawSeries, hLine, vLine } from "./renderers";
import { DEFAULT_FONT, Delegate, clone, contrastText, isTransparent, makeFont, merge, textWidth, toSeconds } from "./util";

const CHART_DEFAULTS = {
  width: 0, height: 0, autoSize: false,
  layout: {
    background: { type: "solid", color: "#FFFFFF" } as any, textColor: "#191919", fontSize: 12, fontFamily: DEFAULT_FONT,
    panes: { enableResize: true, separatorColor: "#2B2B43", separatorHoverColor: "rgba(178, 181, 190, 0.2)" }, attributionLogo: false, colorSpace: "srgb", colorParsers: [],
  },
  crosshair: {
    mode: CrosshairMode.Magnet as number, doNotSnapToHiddenSeriesIndices: false,
    vertLine: { color: "#9598A1", width: 1, style: LineStyle.LargeDashed as number, visible: true, labelVisible: true, labelBackgroundColor: "#131722" },
    horzLine: { color: "#9598A1", width: 1, style: LineStyle.LargeDashed as number, visible: true, labelVisible: true, labelBackgroundColor: "#131722" },
  },
  grid: { vertLines: { color: "#D6DCDE", style: LineStyle.Solid as number, visible: true }, horzLines: { color: "#D6DCDE", style: LineStyle.Solid as number, visible: true } },
  leftPriceScale: { ...clone(PRICE_SCALE_DEFAULTS), visible: false },
  rightPriceScale: { ...clone(PRICE_SCALE_DEFAULTS), visible: true },
  overlayPriceScales: { ...clone(PRICE_SCALE_DEFAULTS) },
  timeScale: { ...TIME_SCALE_DEFAULTS },
  localization: { locale: typeof navigator !== "undefined" ? navigator.language : "en-US", priceFormatter: undefined as any, timeFormatter: undefined as any, dateFormat: "dd MMM 'yy" },
  handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
  handleScale: { axisPressedMouseMove: { time: true, price: true }, axisDoubleClickReset: { time: true, price: true }, mouseWheel: true, pinch: true },
  kineticScroll: { mouse: false, touch: true },
  trackingMode: { exitMode: 1 },
  addDefaultPane: true,
};
export type ChartOptionsT = typeof CHART_DEFAULTS;
const TIME_AXIS_H = 28;   // border 1 + tick 5 + font 12 + paddings 3 + 3 + bottom offset 4 (for 12px)
const SEP_H = 1;

type Cell = { td: HTMLTableCellElement; canvas: HTMLCanvasElement; top?: HTMLCanvasElement; w: number; h: number };
class Pane {
  series: SeriesModel[] = [];
  scales = new Map<string, PriceScaleModel>();
  primitives: ISeriesPrimitive[] = [];
  stretch = 1;
  height = 0;
  preserve = false;
  tr!: HTMLTableRowElement;
  left!: Cell; main!: Cell; right!: Cell;
  sepTr: HTMLTableRowElement | null = null;
  api!: PaneApi;
  constructor(public chart: ChartModel) {}
  scale(id: string): PriceScaleModel {
    let s = this.scales.get(id);
    if (!s) {
      const o = this.chart.options;
      const base = id === "left" ? o.leftPriceScale : id === "right" ? o.rightPriceScale : o.overlayPriceScales;
      s = new PriceScaleModel(id, clone(base));
      this.scales.set(id, s);
    }
    return s;
  }
  index() { return this.chart.panes.indexOf(this); }
}

export class ChartModel {
  options: ChartOptionsT;
  readonly el: HTMLDivElement;
  private table: HTMLTableElement;
  private timeTr: HTMLTableRowElement;
  private timeCells!: { left: HTMLTableCellElement; main: Cell; right: HTMLTableCellElement };
  panes: Pane[] = [];
  timeScale: TimeScaleModel;
  series: SeriesModel[] = [];
  api: ChartApi;
  private raf = 0;
  private dirty = true;
  private pointsDirty = true;
  private width = 0;
  private height = 0;
  private leftW = 0;
  private rightW = 0;
  private ro: ResizeObserver | null = null;
  private dpr = 1;
  readonly crosshairMoved = new Delegate<[MouseEventParams]>();
  readonly clicked = new Delegate<[MouseEventParams]>();
  readonly dblClicked = new Delegate<[MouseEventParams]>();
  private dataDelegates = new Map<SeriesModel, Delegate<["full" | "update"]>>();
  // the crosshair: where the mouse is (or was put), in a pane
  cross: { pane: Pane; x: number; y: number; index: number; price: number; external?: boolean } | null = null;
  private removed = false;

  constructor(private container: HTMLElement, options: Record<string, any> | undefined) {
    this.options = merge(clone(CHART_DEFAULTS), options || {});
    this.timeScale = new TimeScaleModel(this.options.timeScale as any);
    this.timeScale.rangeChanged.subscribe(() => this.invalidate());
    this.el = document.createElement("div");
    this.el.className = "tv-lightweight-charts";
    this.el.setAttribute("style", "overflow: hidden; direction: ltr; width: 100%; height: 100%; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; position: relative;");
    this.table = document.createElement("table");
    this.table.setAttribute("cellspacing", "0");
    this.table.style.cssText = "height: 100%; width: 100%; border-spacing: 0px; border-collapse: collapse; table-layout: fixed;";
    this.el.appendChild(this.table);
    this.timeTr = document.createElement("tr");
    this.buildTimeRow();
    container.appendChild(this.el);
    this.api = new ChartApi(this);
    if (this.options.addDefaultPane !== false) this.addPane();
    this.dpr = window.devicePixelRatio || 1;
    const w = this.options.width || container.clientWidth, h = this.options.height || container.clientHeight;
    this.resize(w, h);
    if (this.options.autoSize) this.watchSize();
    this.attachInput();
  }

  // ---- DOM
  private cell(withTop: boolean, cursor = ""): Cell {
    const td = document.createElement("td");
    td.style.cssText = "padding: 0px; position: relative;" + (cursor ? `cursor: ${cursor};` : "");
    const box = document.createElement("div");
    box.style.cssText = "width: 100%; height: 100%; position: relative; overflow: hidden;";
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "user-select: none; -webkit-user-select: none; position: absolute; z-index: 1; left: 0px; top: 0px;";
    box.appendChild(canvas);
    let top: HTMLCanvasElement | undefined;
    if (withTop) {
      top = document.createElement("canvas");
      top.style.cssText = "user-select: none; -webkit-user-select: none; position: absolute; z-index: 2; left: 0px; top: 0px;";
      box.appendChild(top);
    }
    td.appendChild(box);
    return { td, canvas, top, w: 0, h: 0 };
  }
  private buildTimeRow() {
    const l = document.createElement("td"), r = document.createElement("td");
    l.style.cssText = r.style.cssText = "padding: 0px;";
    const main = this.cell(true);
    main.td.style.cursor = "default";
    this.timeTr.append(l, main.td, r);
    this.table.appendChild(this.timeTr);
    this.timeCells = { left: l, main, right: r };
  }
  addPane(): Pane {
    const p = new Pane(this);
    p.tr = document.createElement("tr");
    p.left = this.cell(true, "ns-resize"); p.main = this.cell(true, "crosshair"); p.right = this.cell(true, "ns-resize");
    p.tr.append(p.left.td, p.main.td, p.right.td);
    if (this.panes.length) {
      const sep = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 3;
      td.style.cssText = `padding: 0px; height: ${SEP_H}px; cursor: row-resize; background: ${this.options.layout.panes.separatorColor};`;
      sep.appendChild(td);
      p.sepTr = sep;
      this.table.insertBefore(sep, this.timeTr);
      this.attachSeparator(td, p);
    }
    this.table.insertBefore(p.tr, this.timeTr);
    p.api = new PaneApi(this, p);
    this.panes.push(p);
    this.attachPaneInput(p);
    this.layout();
    return p;
  }
  removePane(i: number) {
    const p = this.panes[i];
    if (!p || this.panes.length === 1) return;
    p.preserve = true;   // (its series go first: the pane mustn't remove itself along the way)
    for (const s of p.series.slice()) this.removeSeries(s);
    p.tr.remove();
    if (p.sepTr) p.sepTr.remove();
    this.panes.splice(i, 1);
    // the first pane never has a separator above it
    if (this.panes[0]?.sepTr) { this.panes[0].sepTr.remove(); this.panes[0].sepTr = null; }
    this.panes.forEach(x => x.series.forEach(s => (s.paneIndex = x.index())));
    this.layout();
  }
  swapPanes(a: number, b: number) {
    const pa = this.panes[a], pb = this.panes[b];
    if (!pa || !pb || a === b) return;
    this.panes[a] = pb; this.panes[b] = pa;
    // rebuild the rows in order
    for (const p of this.panes) { p.tr.remove(); p.sepTr?.remove(); }
    this.panes.forEach((p, i) => {
      if (i === 0) p.sepTr = null;
      else if (!p.sepTr) {
        const sep = document.createElement("tr"); const td = document.createElement("td");
        td.colSpan = 3; td.style.cssText = `padding: 0px; height: ${SEP_H}px; cursor: row-resize; background: ${this.options.layout.panes.separatorColor};`;
        sep.appendChild(td); p.sepTr = sep; this.attachSeparator(td, p);
      }
      if (p.sepTr) this.table.insertBefore(p.sepTr, this.timeTr);
      this.table.insertBefore(p.tr, this.timeTr);
      p.series.forEach(s => (s.paneIndex = i));
    });
    this.layout();
  }
  private watchSize() {
    if (typeof ResizeObserver === "undefined" || this.ro) return;
    this.ro = new ResizeObserver(entries => {
      const r = entries[0]?.contentRect;
      if (r) this.resize(Math.floor(r.width), Math.floor(r.height));
    });
    this.ro.observe(this.container);
  }
  resize(w: number, h: number) {
    if (this.removed) return;
    w = Math.max(0, Math.floor(w)); h = Math.max(0, Math.floor(h));
    if (w === this.width && h === this.height) return;
    const oldW = this.width;
    this.width = w; this.height = h;
    this.el.style.width = `${w}px`; this.el.style.height = `${h}px`;
    this.layout();
    if (oldW !== w || h) this.sizeChanged.fire(this.timeScale.width, this.paneHeight(0));
  }
  readonly sizeChanged = new Delegate<[number, number]>();
  private timeAxisH() { return this.options.timeScale.visible ? TIME_AXIS_H : 0; }
  // Sizes: the axes' widths (from their labels), the panes' heights (by stretch), each canvas
  layout() {
    if (this.removed || !this.width) return;
    const sepTotal = SEP_H * Math.max(0, this.panes.length - 1);
    const avail = Math.max(0, this.height - this.timeAxisH() - sepTotal);
    const total = this.panes.reduce((s, p) => s + p.stretch, 0) || 1;
    let used = 0;
    this.panes.forEach((p, i) => {
      p.height = i === this.panes.length - 1 ? avail - used : Math.round(avail * p.stretch / total);
      used += p.height;
    });
    const lw = this.leftW, rw = this.rightW;
    const mainW = Math.max(0, this.width - lw - rw);
    this.timeScale.setWidth(mainW);
    for (const p of this.panes) {
      p.tr.style.height = `${p.height}px`;
      this.sizeCell(p.left, lw, p.height); this.sizeCell(p.main, mainW, p.height); this.sizeCell(p.right, rw, p.height);
      for (const s of Array.from(p.scales.values())) s.height = p.height;
    }
    const th = this.timeAxisH();
    this.timeTr.style.height = `${th}px`;
    this.timeTr.style.display = th ? "" : "none";
    // (the side cells hidden like the panes' empty axis cells, or the columns wouldn't line up)
    this.timeCells.left.style.width = `${lw}px`; this.timeCells.right.style.width = `${rw}px`;
    this.timeCells.left.style.display = lw > 0 ? "" : "none"; this.timeCells.right.style.display = rw > 0 ? "" : "none";
    this.sizeCell(this.timeCells.main, mainW, th);
    this.invalidate();
  }
  private sizeCell(c: Cell, w: number, h: number) {
    c.td.style.width = `${w}px`; c.td.style.height = `${h}px`;
    c.td.style.display = w > 0 ? "" : "none";
    if (c.w === w && c.h === h && (c.canvas as any)._dpr === this.dpr) return;
    c.w = w; c.h = h;
    for (const cv of [c.canvas, c.top]) {
      if (!cv) continue;
      cv.width = Math.max(1, Math.round(w * this.dpr)); cv.height = Math.max(1, Math.round(h * this.dpr));
      cv.style.width = `${w}px`; cv.style.height = `${h}px`;
      (cv as any)._dpr = this.dpr;
    }
  }

  // ---- series and scales
  defaultScaleId(): string {
    const o = this.options;
    return o.rightPriceScale.visible ? "right" : "left";
  }
  // A pane by index; past the last one: one new pane (lightweight-charts' rule — not every pane in between)
  paneOrCreate(index: number): number {
    index = Math.max(0, Math.min(this.panes.length, index));
    if (index === this.panes.length) this.addPane();
    return index;
  }
  // A pane left with no series goes (unless made to stay: addPane(true)), and never the last one
  private cleanupPane(p: Pane | undefined) {
    if (!p || p.preserve || p.series.length || this.panes.length <= 1) return;
    this.removePane(this.panes.indexOf(p));
  }
  addSeries(type: SeriesType, opts: Record<string, any>, paneIndex = 0, customDefaults?: Record<string, any>): SeriesModel {
    paneIndex = this.paneOrCreate(paneIndex);
    const s = new SeriesModel(this, type, opts || {}, customDefaults);
    s.paneIndex = paneIndex;
    this.series.push(s);
    this.panes[paneIndex].series.push(s);
    new SeriesApi(s);
    this.layoutScales();
    return s;
  }
  removeSeries(s: SeriesModel) {
    for (const p of s.primitives.slice()) p.detached?.();
    s.primitives = [];
    this.series = this.series.filter(x => x !== s);
    const pane = this.panes[s.paneIndex];
    if (pane) pane.series = pane.series.filter(x => x !== s);
    this.dataDelegates.delete(s);
    this.pointsDirty = true;
    this.cleanupPane(pane);
    this.layoutScales();
  }
  moveSeriesToPane(s: SeriesModel, i: number) {
    if (i === s.paneIndex) return;
    const from = this.panes[s.paneIndex];
    if (from) from.series = from.series.filter(x => x !== s);
    i = this.paneOrCreate(i);
    const to = this.panes[i];
    to.series.push(s);
    this.cleanupPane(from);
    this.panes.forEach((p, k) => p.series.forEach(x => (x.paneIndex = k)));
    this.layoutScales();
  }
  seriesOrder(s: SeriesModel) { return this.panes[s.paneIndex]?.series.indexOf(s) ?? 0; }
  setSeriesOrder(s: SeriesModel, order: number) {
    const p = this.panes[s.paneIndex];
    if (!p) return;
    p.series = p.series.filter(x => x !== s);
    p.series.splice(Math.max(0, Math.min(order, p.series.length)), 0, s);
    this.invalidate();
  }
  // Which scale each series is on (scales are made as series ask for them)
  layoutScales() {
    for (const p of this.panes) {
      for (const sc of Array.from(p.scales.values())) sc.sources = [];
      for (const s of p.series) p.scale(s.priceScaleId).sources.push(s);
      p.scale("right"); p.scale("left");
      for (const sc of Array.from(p.scales.values())) sc.height = p.height;
    }
    this.invalidate();
  }
  scaleFor(s: SeriesModel): PriceScaleModel | null { return this.panes[s.paneIndex]?.scale(s.priceScaleId) || null; }
  dataChangedDelegate(s: SeriesModel) { let d = this.dataDelegates.get(s); if (!d) { d = new Delegate(); this.dataDelegates.set(s, d); } return d; }
  dataChanged(s: SeriesModel, scope: "full" | "update") {
    const before = this.timeScale.points.length;
    const lastBefore = this.timeScale.points[before - 1]?.time;
    if (scope === "update") {
      // the cheap case: the last bar changed, or one was added at the end
      const last = s.items[s.items.length - 1];
      if (last && lastBefore !== undefined && last.time > lastBefore && !this.pointsDirty) {
        const originals = new Map<number, Time>([[last.time, last.original.time]]);
        this.timeScale.setPoints([...this.timeScale.points.map(p => p.time), last.time], new Map([...this.timeScale.points.map(p => [p.time, p.original] as [number, Time]), ...Array.from(originals)]));
        for (const x of this.series) this.reindexSeries(x);
        const b0 = this.updateDataBase();
        if (this.timeScale.dataBase !== null && b0 !== null && this.timeScale.dataBase > b0) this.timeScale.onNewBars(this.timeScale.dataBase - b0, false);
        else this.timeScale.notify();
      } else if (last && lastBefore !== undefined && last.time <= lastBefore && !this.pointsDirty) {
        // (a bar at an existing time: maybe a future time getting its first value — the anchor moves)
        this.reindexSeries(s);
        const b0 = this.updateDataBase();
        if (this.timeScale.dataBase !== null && b0 !== null && this.timeScale.dataBase > b0) this.timeScale.onNewBars(this.timeScale.dataBase - b0, false);
      } else this.pointsDirty = true;
    } else this.pointsDirty = true;
    if (this.pointsDirty) this.rebuildPoints(before);
    this.dataDelegates.get(s)?.fire(scope);
    this.invalidate();
  }
  private rebuildPoints(before: number) {
    this.pointsDirty = false;
    const set = new Map<number, Time>();
    for (const s of this.series) for (const it of s.items) if (!set.has(it.time)) set.set(it.time, it.original.time);
    const times = Array.from(set.keys()).sort((a, b) => a - b);
    const baseTimeBefore = this.timeScale.dataBase !== null ? this.timeScale.points[this.timeScale.dataBase]?.time : undefined;
    this.timeScale.setPoints(times, set);
    for (const s of this.series) this.reindexSeries(s);
    const baseBefore = this.updateDataBase();
    const base = this.timeScale.dataBase;
    // bars with data added at the right (same history before them): the view follows them
    const oldBaseNow = baseTimeBefore === undefined ? -1 : this.timeScale.timeToIndex(baseTimeBefore, false) ?? -1;
    if ((baseBefore === null || before === 0) && base !== null) this.timeScale.onNewBars(base + 1, true);
    else if (base !== null && oldBaseNow >= 0 && oldBaseNow === baseBefore && base > oldBaseNow) this.timeScale.onNewBars(base - oldBaseNow, false);
    else this.timeScale.notify();
  }
  private reindexSeries(s: SeriesModel) {
    const idx = new Int32Array(s.items.length);
    for (let i = 0; i < s.items.length; i++) idx[i] = this.timeScale.timeToIndex(s.items[i].time, false) ?? -1;
    s.idx = idx;
  }
  // The time scale's anchor: the last index any series has a value at
  private updateDataBase(): number | null {
    let base: number | null = null;
    for (const s of this.series) {
      for (let i = s.items.length - 1; i >= 0; i--) {
        if (!s.items[i].whitespace) { if (base === null || s.idx[i] > base) base = s.idx[i]; break; }
      }
    }
    const before = this.timeScale.dataBase;
    this.timeScale.dataBase = base;
    return before;
  }
  markerMargins(_s: SeriesModel): { above: number; below: number } | null { return null; }

  // ---- drawing
  // The scales as of now (lightweight-charts recalculates them when asked, not only when it draws:
  // a drawing placed right after new data or a zoom needs the new range at once)
  private scalesDirty = true;
  ensureFresh() {
    if (this.removed) return;
    if (this.pointsDirty) this.rebuildPoints(this.timeScale.points.length);
    if (!this.scalesDirty) return;
    this.scalesDirty = false;
    const r = this.timeScale.visibleStrictRange();
    for (const p of this.panes) for (const sc of Array.from(p.scales.values())) { sc.height = p.height; if (r) sc.recalc(r.from, r.to); }
  }
  invalidate() {
    this.scalesDirty = true;
    if (this.removed || this.raf) return;
    this.dirty = true;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); });
  }
  private fontSize() { return this.options.layout.fontSize; }
  private font(bold = false) { return makeFont(this.fontSize(), this.options.layout.fontFamily, bold ? "bold" : ""); }
  private bg(): string { const b = this.options.layout.background; return b.type === "gradient" ? b.topColor || "#FFFFFF" : b.color || "#FFFFFF"; }
  // An axis' width from its labels (lightweight-charts' formula, kept even)
  private axisWidth(side: "left" | "right"): number {
    const o = side === "left" ? this.options.leftPriceScale : this.options.rightPriceScale;
    if (!o.visible) return 0;
    const f = this.font();
    let maxW = 0;
    for (const p of this.panes) {
      const sc = p.scales.get(side);
      if (!sc || !sc.sources.length || sc.isEmpty()) continue;
      for (const m of sc.marks(this.fontSize())) maxW = Math.max(maxW, textWidth(sc.formatMark(m.price, m.logical), f));
      for (const s of sc.sources) {
        const lv = s instanceof SeriesModel ? s.lastValue(false) : null;
        if (lv) maxW = Math.max(maxW, textWidth(sc.formatPrice(lv.value), f));
      }
      const top = sc.coordinateToPrice(1), bot = sc.coordinateToPrice(p.height - 2);
      maxW = Math.max(maxW, textWidth(sc.formatPrice(Math.ceil(Math.max(top, bot)) - 0.11111111111111), f), textWidth(sc.formatPrice(Math.floor(Math.min(top, bot)) + 0.11111111111111), f));
    }
    const res = Math.ceil(1 + 5 + 5 + 5 + 5 + (maxW || 34));
    const even = res % 2 ? res + 1 : res;
    return Math.max(even, o.minimumWidth || 0);
  }
  private render() {
    if (this.removed || !this.width || !this.height) return;
    const dpr = window.devicePixelRatio || 1;
    if (dpr !== this.dpr) { this.dpr = dpr; this.layout(); }
    if (this.pointsDirty) this.rebuildPoints(this.timeScale.points.length);
    const r = this.timeScale.visibleStrictRange();
    // scales first (their marks decide the axes' widths)
    for (const p of this.panes) for (const sc of Array.from(p.scales.values())) { sc.height = p.height; if (r) sc.recalc(r.from, r.to); }
    this.scalesDirty = false;
    const lw = this.axisWidth("left"), rw = this.axisWidth("right");
    if (lw !== this.leftW || rw !== this.rightW) {
      this.leftW = lw; this.rightW = rw;
      this.layout();
      if (r) for (const p of this.panes) for (const sc of Array.from(p.scales.values())) sc.recalc(r.from, r.to);
    }
    for (const p of this.panes) for (const s of [...p.series.flatMap(x => x.primitives), ...p.primitives]) s.updateAllViews?.();
    for (const p of this.panes) { this.drawPane(p); this.drawAxis(p, "left"); this.drawAxis(p, "right"); }
    this.drawTimeAxis();
    this.drawCrosshair();
    this.dirty = false;
  }
  private views(p: Pane, z: "bottom" | "normal" | "top"): IPrimitivePaneView[] {
    const out: IPrimitivePaneView[] = [];
    for (const prim of [...p.primitives, ...p.series.flatMap(s => s.primitives)]) {
      for (const v of prim.paneViews?.() || []) if ((v.zOrder?.() || "normal") === z) out.push(v);
    }
    return out;
  }
  private drawPane(p: Pane) {
    const c = p.main.canvas.getContext("2d")!;
    const t = new Target(c, p.main.w, p.height, this.dpr, this.dpr);
    c.setTransform(1, 0, 0, 1, 0, 0);
    // background
    const b = this.options.layout.background;
    if (b.type === "gradient") {
      const g = c.createLinearGradient(0, 0, 0, p.main.canvas.height);
      g.addColorStop(0, b.topColor); g.addColorStop(1, b.bottomColor);
      c.fillStyle = g;
    } else c.fillStyle = b.color || "#FFFFFF";
    c.clearRect(0, 0, p.main.canvas.width, p.main.canvas.height);
    c.fillRect(0, 0, p.main.canvas.width, p.main.canvas.height);
    const r = this.timeScale.visibleStrictRange();
    if (!r) { this.drawPrimitiveViews(t, p, "bottom"); this.drawPrimitiveViews(t, p, "normal"); this.drawPrimitiveViews(t, p, "top"); return; }
    // grid
    const g = this.options.grid;
    if (g.vertLines.visible && !isTransparent(g.vertLines.color)) {
      for (const m of this.timeScale.marks(this.maxTickLabelWidth())) vLine(c, this.timeScale.indexToCoordinate(m.index), p.height, g.vertLines.color, 1, g.vertLines.style, this.dpr, this.dpr);
    }
    const main = this.mainScale(p);
    if (g.horzLines.visible && main && !main.isEmpty() && !isTransparent(g.horzLines.color)) {
      for (const m of main.marks(this.fontSize())) hLine(c, m.coord, p.main.w, g.horzLines.color, 1, g.horzLines.style, this.dpr, this.dpr);
    }
    this.drawPrimitiveViews(t, p, "bottom", true);
    this.drawPrimitiveViews(t, p, "bottom");
    // series, in their order; each series' price lines and last-price line over it
    for (const s of p.series) {
      const ps = p.scale(s.priceScaleId);
      drawSeries(t, s, { ts: this.timeScale, ps, from: r.from, to: r.to, width: p.main.w, height: p.height });
    }
    this.drawPrimitiveViews(t, p, "normal", true);
    this.drawPrimitiveViews(t, p, "normal");
    for (const s of p.series) {
      if (!s.visible()) continue;
      const ps = p.scale(s.priceScaleId);
      if (ps.isEmpty()) continue;
      if (s.options.priceLineVisible) {
        const lv = s.lastValue(false);
        if (lv) hLine(c, ps.priceToCoordinate(lv.value), p.main.w, s.options.priceLineColor || lv.color, s.options.priceLineWidth, s.options.priceLineStyle, this.dpr, this.dpr);
      }
      for (const l of s.priceLines) {
        const o = l.options;
        if (!o.lineVisible || !isFinite(o.price)) continue;
        hLine(c, ps.priceToCoordinate(o.price), p.main.w, o.color, o.lineWidth, o.lineStyle, this.dpr, this.dpr);
        if (o.title) this.paneLabel(c, o.title, ps.priceToCoordinate(o.price), p.main.w, o.color);
      }
    }
    this.drawPrimitiveViews(t, p, "top", true);
    this.drawPrimitiveViews(t, p, "top");
  }
  // A price line's title: on the pane, against the axis
  private paneLabel(c: CanvasRenderingContext2D, text: string, y: number, w: number, color: string) {
    c.save();
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.font = this.font();
    const tw = textWidth(text, this.font()) + 10, h = this.fontSize() + 6;
    c.fillStyle = color;
    c.fillRect(w - tw - 1, y - h / 2, tw, h);
    c.fillStyle = contrastText(color);
    c.textBaseline = "middle";
    c.fillText(text, w - tw + 4, y + 0.5);
    c.restore();
  }
  private drawPrimitiveViews(t: Target, p: Pane, z: "bottom" | "normal" | "top", background = false) {
    for (const v of this.views(p, z)) {
      const r = v.renderer();
      if (!r) continue;
      try { if (background) r.drawBackground?.(t); else r.draw(t); } catch (e) { console.error(e); }
    }
  }
  mainScale(p: Pane): PriceScaleModel | null {
    const id = this.defaultScaleId();
    const s = p.scales.get(id);
    if (s && s.sources.length) return s;
    for (const sc of Array.from(p.scales.values())) if (sc.sources.length) return sc;
    return s || null;
  }
  private maxTickLabelWidth() {
    const n = this.options.timeScale.tickMarkMaxCharacterLength || 8;
    return Math.round((this.fontSize() + 4) * 5 / 8 * n);
  }
  // An axis label box (last value, price line, crosshair): coloured box with the text
  private axisLabel(c: CanvasRenderingContext2D, side: "left" | "right", w: number, y: number, text: string, bg: string, fg?: string) {
    const fs = this.fontSize(), h = fs + 2 * Math.round(2.5 / 12 * fs * 2) / 2 + 4;
    const top = Math.round(y - h / 2);
    c.fillStyle = bg;
    c.fillRect(0, top, w, h);
    c.fillStyle = fg || contrastText(bg);
    c.textBaseline = "middle";
    c.textAlign = side === "right" ? "left" : "right";
    c.fillText(text, side === "right" ? 1 + 5 + 5 : w - 1 - 5 - 5, top + h / 2 + 0.5);
  }
  private drawAxis(p: Pane, side: "left" | "right") {
    const cell = side === "left" ? p.left : p.right;
    if (!cell.w) return;
    const c = cell.canvas.getContext("2d")!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, cell.canvas.width, cell.canvas.height);
    c.fillStyle = this.bg();
    c.fillRect(0, 0, cell.canvas.width, cell.canvas.height);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const so = side === "left" ? this.options.leftPriceScale : this.options.rightPriceScale;
    const sc = p.scales.get(side);
    const textColor = so.textColor || this.options.layout.textColor;
    if (so.borderVisible) { c.fillStyle = so.borderColor; c.fillRect(side === "left" ? cell.w - 1 : 0, 0, 1, p.height); }
    if (!sc || !sc.sources.length || sc.isEmpty()) return;
    c.font = this.font();
    c.fillStyle = textColor;
    c.textBaseline = "middle";
    c.textAlign = side === "right" ? "left" : "right";
    const x = side === "right" ? 1 + 5 + 5 : cell.w - 1 - 5 - 5;
    for (const m of sc.marks(this.fontSize())) {
      if (so.ticksVisible) { c.fillRect(side === "right" ? 1 : cell.w - 6, Math.round(m.coord), 5, 1); }
      c.fillText(sc.formatMark(m.price, m.logical), x, m.coord + 0.5);
    }
    // last values, price lines' labels, plugins' labels
    for (const s of p.series) {
      if (!s.visible() || s.priceScaleId !== side) continue;
      if (s.options.lastValueVisible) {
        const lv = s.lastValue(false);
        if (lv) this.axisLabel(c, side, cell.w, sc.priceToCoordinate(lv.value), sc.formatPrice(lv.value), lv.color);
      }
      for (const l of s.priceLines) {
        const o = l.options;
        if (!o.axisLabelVisible || !isFinite(o.price)) continue;
        this.axisLabel(c, side, cell.w, sc.priceToCoordinate(o.price), sc.formatPrice(o.price), o.axisLabelColor || o.color, o.axisLabelTextColor || undefined);
      }
      for (const prim of s.primitives) for (const v of prim.priceAxisViews?.() || []) {
        if (v.visible && !v.visible()) continue;
        this.axisLabel(c, side, cell.w, v.coordinate(), v.text(), v.backColor(), v.textColor());
      }
    }
    for (const prim of [...p.primitives, ...p.series.flatMap(s => s.primitives)]) for (const v of prim.priceAxisPaneViews?.() || []) {
      try { v.renderer()?.draw(new Target(c, cell.w, p.height, this.dpr, this.dpr)); } catch (e) { console.error(e); }
    }
  }
  private timeLabel(index: number): string {
    const pt = this.timeScale.points[index];
    const lf = this.options.localization?.timeFormatter;
    if (pt) return lf ? lf(pt.original) : defaultTimeLabel(pt.time, this.options.timeScale.timeVisible, this.options.timeScale.secondsVisible);
    // (past the newest bar: no time to show)
    return "";
  }
  private drawTimeAxis() {
    const cell = this.timeCells.main;
    if (!cell.w || !cell.h) return;
    const c = cell.canvas.getContext("2d")!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, cell.canvas.width, cell.canvas.height);
    c.fillStyle = this.bg();
    c.fillRect(0, 0, cell.canvas.width, cell.canvas.height);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const o = this.options.timeScale;
    if (o.borderVisible) { c.fillStyle = o.borderColor; c.fillRect(0, 0, cell.w, 1); }
    // the side cells under the axes: the same background
    for (const td of [this.timeCells.left, this.timeCells.right]) td.style.background = this.bg();
    const marks = this.timeScale.marks(this.maxTickLabelWidth());
    const fmt = o.tickMarkFormatter;
    const hasIntraday = marks.some(m => m.weight < 50);
    c.fillStyle = this.options.layout.textColor;
    c.textAlign = "center";
    c.textBaseline = "middle";
    const y = 1 + 5 + 3 + this.fontSize() / 2;
    for (const m of marks) {
      const x = this.timeScale.indexToCoordinate(m.index);
      if (x < -50 || x > cell.w + 50) continue;
      const type = tickTypeOf(m.weight, o.timeVisible, o.secondsVisible);
      const label = (fmt && fmt(m.original, type, this.options.localization.locale)) ?? defaultTickLabel(m.time, type);
      c.font = this.font(o.allowBoldLabels && hasIntraday && m.weight >= 50 && type !== TickMarkType.Time);
      if (o.ticksVisible) c.fillRect(Math.round(x), 1, 1, 5);
      const tw = textWidth(label, c.font);
      const cx = Math.min(Math.max(x, tw / 2), cell.w - tw / 2);
      c.fillText(label, cx, y);
    }
    for (const p of this.panes) for (const prim of p.series.flatMap(s => s.primitives)) for (const v of prim.timeAxisViews?.() || []) {
      if (v.visible && !v.visible()) continue;
      this.timeAxisLabel(c, cell.w, v.coordinate(), v.text(), v.backColor(), v.textColor());
    }
  }
  private timeAxisLabel(c: CanvasRenderingContext2D, w: number, x: number, text: string, bg: string, fg?: string) {
    c.font = this.font();
    const tw = textWidth(text, c.font) + 2 * 9;
    const left = Math.round(Math.min(Math.max(x - tw / 2, 0), w - tw));
    c.fillStyle = bg;
    c.fillRect(left, 0, tw, TIME_AXIS_H - 1);
    c.fillStyle = fg || contrastText(bg);
    c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText(text, left + tw / 2, 1 + 5 + 3 + this.fontSize() / 2);
  }
  // The crosshair (on each pane's top canvas, so moving the mouse never redraws the bars)
  private drawCrosshair() {
    const ch = this.options.crosshair;
    for (const p of this.panes) {
      for (const cell of [p.main, p.left, p.right]) {
        if (!cell.top || !cell.w) continue;
        const c = cell.top.getContext("2d")!;
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.clearRect(0, 0, cell.top.width, cell.top.height);
      }
    }
    const tc = this.timeCells.main.top;
    if (tc) { const c = tc.getContext("2d")!; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, tc.width, tc.height); }
    const x = this.cross;
    if (!x || ch.mode === CrosshairMode.Hidden) return;
    const cx = this.timeScale.indexToCoordinate(x.index);
    for (const p of this.panes) {
      const c = p.main.top!.getContext("2d")!;
      if (ch.vertLine.visible) vLine(c, cx, p.height, ch.vertLine.color, ch.vertLine.width, ch.vertLine.style, this.dpr, this.dpr);
      if (p === x.pane) {
        if (ch.horzLine.visible) hLine(c, x.y, p.main.w, ch.horzLine.color, ch.horzLine.width, ch.horzLine.style, this.dpr, this.dpr);
        // markers on line-like series at that bar
        c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        for (const s of p.series) {
          if (!s.visible() || !s.options.crosshairMarkerVisible || !["Line", "Area", "Baseline"].includes(s.type)) continue;
          const i = s.itemIndexAtLogical(x.index);
          if (i < 0 || s.items[i].whitespace) continue;
          const sc = p.scale(s.priceScaleId);
          const y = sc.priceToCoordinate(s.items[i].value!);
          const col = s.barColor(s.items[i], i);
          const rr = s.options.crosshairMarkerRadius;
          c.beginPath(); c.arc(cx, y, rr, 0, Math.PI * 2);
          c.fillStyle = s.options.crosshairMarkerBackgroundColor || col; c.fill();
          if (s.options.crosshairMarkerBorderWidth) { c.lineWidth = s.options.crosshairMarkerBorderWidth; c.strokeStyle = s.options.crosshairMarkerBorderColor || this.bg(); c.stroke(); }
        }
        // the price label on the visible axis
        if (ch.horzLine.labelVisible) for (const side of ["right", "left"] as const) {
          const cell = side === "left" ? p.left : p.right;
          if (!cell.w || !cell.top) continue;
          const sc = p.scales.get(side);
          if (!sc || !sc.sources.length || sc.isEmpty()) continue;
          const ac = cell.top.getContext("2d")!;
          ac.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
          ac.font = this.font();
          this.axisLabel(ac, side, cell.w, x.y, sc.formatPrice(sc.coordinateToPrice(x.y)), ch.horzLine.labelBackgroundColor);
        }
      }
    }
    if (ch.vertLine.labelVisible && tc) {
      const text = this.timeLabel(x.index);
      if (text) {
        const c = tc.getContext("2d")!;
        c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        this.timeAxisLabel(c, this.timeCells.main.w, cx, text, ch.vertLine.labelBackgroundColor);
      }
    }
  }
  private redrawCrosshairOnly() {
    if (this.raf) return;   // a full draw is coming anyway
    requestAnimationFrame(() => this.drawCrosshair());
  }

  // ---- the crosshair and the events
  private crossFrom(p: Pane, x: number, y: number, external = false) {
    const index = this.timeScale.coordinateToIndex(x);
    let yy = y;
    const mode = this.options.crosshair.mode;
    if ((mode === CrosshairMode.Magnet || mode === CrosshairMode.MagnetOHLC) && !external) {
      let best: number | null = null;
      for (const s of p.series) {
        if (!s.visible()) continue;
        const i = s.itemIndexAtLogical(index);
        if (i < 0 || s.items[i].whitespace) continue;
        const it = s.items[i], sc = p.scale(s.priceScaleId);
        const vals = s.type === "Candlestick" || s.type === "Bar" ? (mode === CrosshairMode.MagnetOHLC ? [it.open!, it.high!, it.low!, it.close!] : [it.close!]) : [it.value!];
        for (const v of vals) { const cy = sc.priceToCoordinate(v); if (best === null || Math.abs(cy - y) < Math.abs(best - y)) best = cy; }
      }
      if (best !== null) yy = best;
    }
    const sc = this.mainScale(p);
    this.cross = { pane: p, x, y: yy, index, price: sc ? sc.coordinateToPrice(yy) : NaN, external };
  }
  paramsFor(index: number | undefined, point: { x: number; y: number } | undefined, p: Pane | undefined, ev?: MouseEvent): MouseEventParams {
    const seriesData = new Map<any, any>();
    let time: Time | undefined;
    if (index !== undefined) {
      const pt = this.timeScale.points[index];
      time = pt?.original;
      for (const s of this.series) {
        const i = s.itemIndexAtLogical(index);
        if (i >= 0) seriesData.set(s.api, s.items[i].original);
      }
    }
    const rect = ev && p ? p.main.td.getBoundingClientRect() : null;
    return {
      time, logical: index as any, point: point as any, paneIndex: p ? p.index() : undefined, seriesData,
      hoveredSeries: undefined, hoveredObjectId: undefined,
      sourceEvent: ev ? { clientX: ev.clientX, clientY: ev.clientY, pageX: ev.pageX, pageY: ev.pageY, screenX: ev.screenX, screenY: ev.screenY, localX: ev.clientX - (rect?.left || 0), localY: ev.clientY - (rect?.top || 0), ctrlKey: ev.ctrlKey, altKey: ev.altKey, shiftKey: ev.shiftKey, metaKey: ev.metaKey } : undefined,
    };
  }
  setCrosshairPosition(price: number, time: Time, s: SeriesModel | null) {
    const pane = s ? this.panes[s.paneIndex] : this.panes[0];
    const index = this.timeScale.timeToIndex(toSeconds(time), true);
    if (!pane || index === null) return;
    const sc = s ? this.scaleFor(s)! : this.mainScale(pane);
    const y = sc ? sc.priceToCoordinate(price) : 0;
    this.cross = { pane, x: this.timeScale.indexToCoordinate(index), y, index, price, external: true };
    this.redrawCrosshairOnly();
    this.crosshairMoved.fire(this.paramsFor(index, { x: this.cross.x, y }, pane));
  }
  clearCrosshairPosition() {
    this.cross = null;
    this.redrawCrosshairOnly();
    this.crosshairMoved.fire(this.paramsFor(undefined, undefined, undefined));
  }

  // ---- input
  private dragging: null | { kind: "pan" | "price" | "time" | "sep"; pane?: Pane; side?: string; x: number; y: number; startOffset: number; startSpacing?: number; moved: boolean; scale?: PriceScaleModel; samples: { x: number; t: number }[]; priceScroll?: PriceScaleModel | null; sep?: { above: Pane; below: Pane; ha: number; hb: number }; click?: (e: MouseEvent) => void } = null;
  private kinetic = 0;
  private attachInput() {
    // the time axis: drag to zoom the bars, double-click to reset
    const td = this.timeCells.main.td;
    td.addEventListener("mousedown", e => {
      if (e.button !== 0 || !this.options.handleScale.axisPressedMouseMove.time) return;
      e.preventDefault();
      this.stopKinetic();
      this.dragging = { kind: "time", x: e.clientX, y: e.clientY, startOffset: this.timeScale.rightOffset, startSpacing: this.timeScale.barSpacing, moved: false, samples: [] };
      td.style.cursor = "ew-resize";
      this.captureDocument();
    });
    td.addEventListener("dblclick", () => { if (this.options.handleScale.axisDoubleClickReset.time) this.timeScale.resetTimeScale(); });
    // (phones and tablets: a finger slid along the time axis zooms the bars the same way)
    this.axisTouch(td, t => {
      if (!this.options.handleScale.axisPressedMouseMove.time) return false;
      this.stopKinetic();
      this.dragging = { kind: "time", x: t.clientX, y: t.clientY, startOffset: this.timeScale.rightOffset, startSpacing: this.timeScale.barSpacing, moved: false, samples: [] };
      return true;
    }, "time", () => `bar spacing ${this.timeScale.barSpacing.toFixed(3)}`);
  }
  // A finger on an axis: the drag the mouse gives (zoom), followed until it lifts
  // (a slide of more than 20 px that left the zoom where it was is recorded for the admin's Failed requests)
  private axisTouch(el: HTMLElement, begin: (t: Touch) => boolean, what: string, zoom: () => string) {
    el.addEventListener("touchstart", e => {
      if (e.touches.length !== 1 || !begin(e.touches[0])) return;
      e.preventDefault();
      e.stopPropagation();
      const t0 = e.touches[0], x0 = t0.clientX, y0 = t0.clientY, z0 = zoom();
      let far = 0;
      const move = (ev: TouchEvent) => { const t = ev.touches[0]; if (!t) return; ev.preventDefault(); far = Math.max(far, Math.abs(t.clientX - x0), Math.abs(t.clientY - y0)); this.onDrag(t.clientX, t.clientY); };
      const end = () => {
        el.removeEventListener("touchmove", move); el.removeEventListener("touchend", end); el.removeEventListener("touchcancel", end); this.endDrag();
        if (far > 20) { const z1 = zoom(); if (z1 === z0) reportFailure({ path: location.pathname, method: "UI", status_code: 0, reason_code: "ui_action_failed",
          reason_message: `Finger slid along the ${what} axis (${Math.round(far)} px): the chart didn't zoom (${z0}; screen ${innerWidth}x${innerHeight})` }); }
      };
      el.addEventListener("touchmove", move, { passive: false });
      el.addEventListener("touchend", end);
      el.addEventListener("touchcancel", end);
    }, { passive: false });
    el.style.touchAction = "none";
  }
  private attachSeparator(td: HTMLTableCellElement, below: Pane) {
    td.addEventListener("mousedown", e => {
      if (e.button !== 0 || !this.options.layout.panes.enableResize) return;
      const i = this.panes.indexOf(below), above = this.panes[i - 1];
      if (!above) return;
      e.preventDefault();
      this.dragging = { kind: "sep", x: e.clientX, y: e.clientY, startOffset: 0, moved: false, samples: [], sep: { above, below, ha: above.height, hb: below.height } };
      this.captureDocument();
    });
    td.addEventListener("mouseenter", () => { td.style.background = this.options.layout.panes.separatorHoverColor; });
    td.addEventListener("mouseleave", () => { td.style.background = this.options.layout.panes.separatorColor; });
  }
  private attachPaneInput(p: Pane) {
    const td = p.main.td;
    const local = (e: { clientX: number; clientY: number }) => { const r = td.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    td.addEventListener("mousemove", e => {
      if (this.dragging && this.dragging.kind !== "pan") return;
      const { x, y } = local(e);
      this.crossFrom(p, x, y);
      this.redrawCrosshairOnly();
      this.crosshairMoved.fire(this.paramsFor(this.cross!.index, { x, y }, p, e));
    });
    td.addEventListener("mouseenter", e => { const { x, y } = local(e); this.crossFrom(p, x, y); this.redrawCrosshairOnly(); });
    td.addEventListener("mouseleave", () => {
      if (this.dragging?.kind === "pan") return;
      this.cross = null;
      this.redrawCrosshairOnly();
      this.crosshairMoved.fire(this.paramsFor(undefined, undefined, undefined));
    });
    td.addEventListener("mousedown", e => {
      if (e.button !== 0) return;
      this.stopKinetic();
      const sc = this.mainScale(p);
      // (the click is reported from the release without movement, as lightweight-charts does, not from the
      // browser's "click": a press handed over from a layer above, the drawings', never makes one here)
      const click = (ev: MouseEvent) => { const { x, y } = local(ev); this.clicked.fire(this.paramsFor(this.timeScale.coordinateToIndex(x), { x, y }, p, ev)); };
      this.dragging = { kind: "pan", pane: p, x: e.clientX, y: e.clientY, startOffset: this.timeScale.rightOffset, moved: false, samples: [{ x: e.clientX, t: performance.now() }], priceScroll: sc && !sc.options.autoScale ? sc : null, click };
      sc && !sc.options.autoScale && sc.startScroll(e.clientY);
      this.captureDocument();
    });
    td.addEventListener("dblclick", e => {
      const { x, y } = local(e);
      this.dblClicked.fire(this.paramsFor(this.timeScale.coordinateToIndex(x), { x, y }, p, e));
    });
    td.addEventListener("wheel", e => this.onWheel(e, p, local(e).x), { passive: false });
    // the price axes: drag to scale, double-click for auto
    for (const side of ["left", "right"] as const) {
      const cell = side === "left" ? p.left : p.right;
      cell.td.addEventListener("mousedown", e => {
        if (e.button !== 0 || !this.options.handleScale.axisPressedMouseMove.price) return;
        const sc = p.scales.get(side);
        if (!sc || sc.isEmpty()) return;
        e.preventDefault();
        sc.startScale(e.clientY);
        this.dragging = { kind: "price", pane: p, side, x: e.clientX, y: e.clientY, startOffset: 0, moved: false, scale: sc, samples: [] };
        this.captureDocument();
      });
      this.axisTouch(cell.td, t => {
        if (!this.options.handleScale.axisPressedMouseMove.price) return false;
        const sc = p.scales.get(side);
        if (!sc || sc.isEmpty()) return false;
        sc.startScale(t.clientY);
        this.dragging = { kind: "price", pane: p, side, x: t.clientX, y: t.clientY, startOffset: 0, moved: false, scale: sc, samples: [] };
        return true;
      }, "price", () => { const r = p.scales.get(side)?.priceRange(); return r ? `prices ${r.from.toPrecision(8)}..${r.to.toPrecision(8)}` : "no prices"; });
      cell.td.addEventListener("dblclick", () => {
        if (!this.options.handleScale.axisDoubleClickReset.price) return;
        const sc = p.scales.get(side);
        if (sc) { sc.options.autoScale = true; this.invalidate(); }
      });
    }
    this.attachTouch(p, td, local);
  }
  private captureDocument() {
    const move = (e: MouseEvent) => this.onDrag(e.clientX, e.clientY, e);
    const up = (e: MouseEvent) => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
      this.endDrag(e);
    };
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
  }
  private onDrag(cx: number, cy: number, e?: MouseEvent) {
    const d = this.dragging;
    if (!d) return;
    const dx = cx - d.x, dy = cy - d.y;
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 3) return;
    d.moved = true;
    if (d.kind === "pan") {
      if (this.options.handleScroll.pressedMouseMove) {
        this.timeScale.setRightOffset(d.startOffset - dx / this.timeScale.barSpacing);   // (dragging right shows older bars)
        d.samples.push({ x: cx, t: performance.now() });
        if (d.samples.length > 6) d.samples.shift();
      }
      if (d.priceScroll) d.priceScroll.scrollTo(cy);
      if (d.pane && e) {
        const r = d.pane.main.td.getBoundingClientRect();
        this.crossFrom(d.pane, cx - r.left, cy - r.top);
        this.crosshairMoved.fire(this.paramsFor(this.cross!.index, { x: cx - r.left, y: cy - r.top }, d.pane, e));
      }
      this.invalidate();
    } else if (d.kind === "price" && d.scale) {
      d.scale.scaleTo(cy);
      this.invalidate();
    } else if (d.kind === "time") {
      // dragging right spreads the bars (as on TradingView), keeping the right edge
      const k = Math.exp(dx / 200);
      this.timeScale.setBarSpacing((d.startSpacing || 6) * k);
    } else if (d.kind === "sep" && d.sep) {
      const min = 30;
      const ha = Math.max(min, Math.min(d.sep.ha + d.sep.hb - min, d.sep.ha + dy));
      const total = d.sep.above.stretch + d.sep.below.stretch;
      d.sep.above.stretch = total * ha / (d.sep.ha + d.sep.hb);
      d.sep.below.stretch = total - d.sep.above.stretch;
      this.layout();
    }
  }
  private endDrag(e?: MouseEvent) {
    const d = this.dragging;
    this.dragging = null;
    this.timeCells.main.td.style.cursor = "default";
    if (!d) return;
    if (!d.moved && d.click && e && e.button === 0) d.click(e);
    d.scale?.endScale();
    d.priceScroll?.endScroll();
    if (d.kind === "pan" && d.moved && this.options.kineticScroll.mouse && d.samples.length >= 2) {
      const a = d.samples[0], b = d.samples[d.samples.length - 1];
      const dt = b.t - a.t;
      if (dt > 0 && performance.now() - b.t < 80) this.startKinetic((b.x - a.x) / dt);
    }
  }
  private startKinetic(vPxPerMs: number) {
    if (Math.abs(vPxPerMs) < 0.2) return;
    let v = vPxPerMs, last = performance.now();
    const step = (now: number) => {
      const dt = now - last; last = now;
      v *= Math.pow(0.995, dt);
      if (Math.abs(v) < 0.02) { this.kinetic = 0; return; }
      this.timeScale.setRightOffset(this.timeScale.rightOffset - v * dt / this.timeScale.barSpacing);
      this.kinetic = requestAnimationFrame(step);
    };
    this.kinetic = requestAnimationFrame(step);
  }
  private stopKinetic() { if (this.kinetic) cancelAnimationFrame(this.kinetic); this.kinetic = 0; }
  private onWheel(e: WheelEvent, p: Pane, x: number) {
    if (e.defaultPrevented) return;
    const hs = this.options.handleScroll, hz = this.options.handleScale;
    let dx = e.deltaX, dy = e.deltaY;
    if (e.deltaMode === 1) { dx *= 32; dy *= 32; } else if (e.deltaMode === 2) { dx *= 120; dy *= 120; }
    let used = false;
    if (dy && hz.mouseWheel) {
      const scale = Math.sign(-dy / 100) * Math.min(1, Math.abs(dy / 100));
      this.timeScale.zoom(x, scale);
      used = true;
    }
    if (dx && hs.mouseWheel) { this.timeScale.setRightOffset(this.timeScale.rightOffset - dx / this.timeScale.barSpacing / 2); used = true; }
    if (used) { e.preventDefault(); this.stopKinetic(); }
  }
  // Touch: one finger pans (after a short hold it moves the crosshair, as on lightweight-charts), two pinch
  private attachTouch(p: Pane, td: HTMLElement, local: (e: { clientX: number; clientY: number }) => { x: number; y: number }) {
    let start: { x: number; y: number; offset: number; spacing: number; dist: number; mid: number; t: number; samples: { x: number; t: number }[] } | null = null;
    td.addEventListener("touchstart", e => {
      this.stopKinetic();
      const t0 = e.touches[0], t1 = e.touches[1];
      const dist = t1 ? Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY) : 0;
      const mid = t1 ? local({ clientX: (t0.clientX + t1.clientX) / 2, clientY: 0 }).x : 0;
      start = { x: t0.clientX, y: t0.clientY, offset: this.timeScale.rightOffset, spacing: this.timeScale.barSpacing, dist, mid, t: performance.now(), samples: [] };
    }, { passive: true });
    td.addEventListener("touchmove", e => {
      if (!start) return;
      const t0 = e.touches[0], t1 = e.touches[1];
      if (t1 && start.dist && this.options.handleScale.pinch) {
        const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
        const at = this.timeScale.coordinateToFloatIndex(start.mid);
        this.timeScale.setBarSpacing(start.spacing * dist / start.dist);
        this.timeScale.setRightOffset(this.timeScale.rightOffset + at - this.timeScale.coordinateToFloatIndex(start.mid));
        e.preventDefault();
      } else if (!t1 && this.options.handleScroll.horzTouchDrag) {
        const dx = t0.clientX - start.x;
        this.timeScale.setRightOffset(start.offset - dx / this.timeScale.barSpacing);
        start.samples.push({ x: t0.clientX, t: performance.now() });
        if (start.samples.length > 6) start.samples.shift();
        if (Math.abs(dx) > Math.abs(t0.clientY - start.y)) e.preventDefault();
      }
    }, { passive: false });
    td.addEventListener("touchend", () => {
      if (start && this.options.kineticScroll.touch && start.samples.length >= 2) {
        const a = start.samples[0], b = start.samples[start.samples.length - 1];
        if (b.t - a.t > 0) this.startKinetic((b.x - a.x) / (b.t - a.t));
      }
      start = null;
    });
  }

  // ---- API helpers
  paneHeight(i: number) { return this.panes[i]?.height ?? 0; }
  paneApi(i: number) { return this.panes[i]?.api; }
  priceScaleApi(id: string, paneIndex = 0) { return new PriceScaleApi(this, id, paneIndex); }
  applyOptions(o: Record<string, any>) {
    merge(this.options as any, o);
    if (o.timeScale) {
      merge(this.timeScale.options as any, o.timeScale);
      if (o.timeScale.rightOffset !== undefined) this.timeScale.setRightOffset(o.timeScale.rightOffset);
      if (o.timeScale.barSpacing !== undefined) this.timeScale.setBarSpacing(o.timeScale.barSpacing);
    }
    for (const key of ["leftPriceScale", "rightPriceScale", "overlayPriceScales"] as const) {
      if (!o[key]) continue;
      for (const p of this.panes) for (const [id, sc] of Array.from(p.scales)) {
        const isThis = key === "leftPriceScale" ? id === "left" : key === "rightPriceScale" ? id === "right" : id !== "left" && id !== "right";
        if (isThis) merge(sc.options as any, o[key]);
      }
    }
    if (o.layout?.panes) for (const p of this.panes) if (p.sepTr) (p.sepTr.firstChild as HTMLElement).style.background = this.options.layout.panes.separatorColor;
    if (o.autoSize === true) this.watchSize();
    if (o.autoSize === false && this.ro) { this.ro.disconnect(); this.ro = null; }
    if (o.width !== undefined || o.height !== undefined) this.resize(o.width ?? this.width, o.height ?? this.height);
    if (o.layout?.fontSize || o.layout?.fontFamily) { this.leftW = this.rightW = -1; }
    this.layoutScales();
  }
  remove() {
    this.removed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.stopKinetic();
    this.ro?.disconnect();
    for (const s of this.series) for (const p of s.primitives) p.detached?.();
    for (const p of this.panes) for (const prim of p.primitives) prim.detached?.();
    this.crosshairMoved.clear(); this.clicked.clear(); this.dblClicked.clear();
    this.el.remove();
  }
  screenshot(): HTMLCanvasElement {
    const out = document.createElement("canvas");
    out.width = Math.round(this.width * this.dpr); out.height = Math.round(this.height * this.dpr);
    const c = out.getContext("2d")!;
    const base = this.el.getBoundingClientRect();
    for (const cv of Array.from(this.el.querySelectorAll("canvas"))) {
      const r = cv.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      c.drawImage(cv, Math.round((r.left - base.left) * this.dpr), Math.round((r.top - base.top) * this.dpr));
    }
    return out;
  }
  get pixelRatio() { return this.dpr; }
  get size() { return { width: this.width, height: this.height }; }
  get axisWidths() { return { left: this.leftW, right: this.rightW }; }
  get timeAxisHeight() { return this.timeAxisH(); }
}

// ===================== the API objects =====================
export class TimeScaleApi {
  constructor(private c: ChartModel) {}
  private get ts() { return this.c.timeScale; }
  scrollPosition() { return this.ts.rightOffset; }
  scrollToPosition(pos: number, animated = false) {
    if (!animated) { this.ts.setRightOffset(pos); return; }
    const from = this.ts.rightOffset, t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 1000), e = 1 - (1 - k) ** 3;
      this.ts.setRightOffset(from + (pos - from) * e);
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  scrollToRealTime() { this.ts.setRightOffset(this.ts.options.rightOffset); }
  getVisibleRange(): { from: Time; to: Time } | null {
    const r = this.ts.visibleStrictRange();
    if (!r || !this.ts.points.length) return null;
    const last = this.ts.points.length - 1;
    const a = this.ts.points[Math.max(0, Math.min(last, r.from))], b = this.ts.points[Math.max(0, Math.min(last, r.to))];
    return a && b ? { from: a.original, to: b.original } : null;
  }
  setVisibleRange(range: { from: Time; to: Time }) {
    const a = this.ts.timeToIndex(toSeconds(range.from), true), b = this.ts.timeToIndex(toSeconds(range.to), true);
    if (a === null || b === null) return;
    this.ts.setLogicalRange(a, b);
  }
  getVisibleLogicalRange() { return this.ts.visibleLogicalRange() as any; }
  setVisibleLogicalRange(r: { from: number; to: number }) { this.ts.setLogicalRange(r.from, r.to); }
  resetTimeScale() { this.ts.resetTimeScale(); }
  fitContent() { this.ts.fitContent(); }
  logicalToCoordinate(l: number): number | null { return this.ts.isEmpty() ? null : this.ts.indexToCoordinate(l); }
  coordinateToLogical(x: number): number | null { return this.ts.isEmpty() ? null : this.ts.coordinateToIndex(x); }
  timeToIndex(t: Time, findNearest = false): number | null { return this.ts.timeToIndex(toSeconds(t), findNearest); }
  timeToCoordinate(t: Time): number | null {
    const i = this.ts.timeToIndex(toSeconds(t), false);
    return i === null ? null : this.ts.indexToCoordinate(i);
  }
  coordinateToTime(x: number): Time | null {
    const i = this.ts.coordinateToIndex(x);
    return this.ts.points[i]?.original ?? null;
  }
  width() { return this.ts.width; }
  height() { return this.c.timeAxisHeight; }
  applyOptions(o: Record<string, any>) { this.c.applyOptions({ timeScale: o }); }
  options() { return clone(this.ts.options); }
  subscribeVisibleTimeRangeChange(f: (r: { from: Time; to: Time } | null) => void) { this.wrap(f, () => this.getVisibleRange()); }
  unsubscribeVisibleTimeRangeChange(f: any) { this.unwrap(f); }
  subscribeVisibleLogicalRangeChange(f: (r: { from: number; to: number } | null) => void) { this.wrap(f, () => this.getVisibleLogicalRange()); }
  unsubscribeVisibleLogicalRangeChange(f: any) { this.unwrap(f); }
  subscribeSizeChange(f: (w: number, h: number) => void) { this.c.sizeChanged.subscribe(f); }
  unsubscribeSizeChange(f: (w: number, h: number) => void) { this.c.sizeChanged.unsubscribe(f); }
  private static wrapped = new WeakMap<object, () => void>();
  private wrap(f: any, get: () => any) {
    let busy = false;
    const w = () => { if (busy) return; busy = true; try { f(get()); } finally { busy = false; } };
    TimeScaleApi.wrapped.set(f, w);
    this.ts.rangeChanged.subscribe(w);
  }
  private unwrap(f: any) { const w = TimeScaleApi.wrapped.get(f); if (w) this.ts.rangeChanged.unsubscribe(w); }
}

export class PriceScaleApi {
  constructor(private c: ChartModel, private id: string, private paneIndex: number) {}
  private get m(): PriceScaleModel | null { return this.c.panes[this.paneIndex]?.scale(this.id) ?? null; }
  applyOptions(o: Record<string, any>) {
    const m = this.m;
    if (!m) return;
    merge(m.options as any, o);
    // the chart-level options for left / right keep visibility (that's where the axis lives)
    if ((this.id === "left" || this.id === "right") && o.visible !== undefined) merge(this.c.options as any, { [this.id === "left" ? "leftPriceScale" : "rightPriceScale"]: { visible: o.visible } });
    this.c.layoutScales();
  }
  options() {
    const m = this.m;
    const base = this.id === "left" ? this.c.options.leftPriceScale : this.id === "right" ? this.c.options.rightPriceScale : this.c.options.overlayPriceScales;
    return { ...clone(m ? m.options : base), visible: this.id === "left" || this.id === "right" ? base.visible : false };
  }
  width() { return this.id === "left" ? this.c.axisWidths.left : this.id === "right" ? this.c.axisWidths.right : 0; }
  setVisibleRange(r: { from: number; to: number }) { this.c.ensureFresh(); this.m?.setPriceRange(r.from, r.to); this.c.invalidate(); }
  getVisibleRange() { this.c.ensureFresh(); return this.m?.priceRange() ?? null; }
  setAutoScale(on: boolean) { const m = this.m; if (m) { m.options.autoScale = on; this.c.invalidate(); } }
}

export class PaneApi {
  constructor(private c: ChartModel, private p: Pane) {}
  getHeight() { return this.p.height; }
  setHeight(h: number) {
    const others = this.c.panes.filter(x => x !== this.p);
    const total = this.c.panes.reduce((s, x) => s + x.height, 0);
    if (!others.length || h >= total) return;
    const rest = total - h;
    const otherStretch = others.reduce((s, x) => s + x.stretch, 0) || 1;
    this.p.stretch = otherStretch * h / rest;
    this.c.layout();
  }
  getStretchFactor() { return this.p.stretch; }
  setStretchFactor(f: number) { this.p.stretch = Math.max(0.0001, f); this.c.layout(); }
  paneIndex() { return this.p.index(); }
  moveTo(i: number) { const from = this.p.index(); if (from !== i && i >= 0 && i < this.c.panes.length) this.c.swapPanes(from, i); }
  getSeries() { return this.p.series.map(s => s.api); }
  getHTMLElement() { return this.p.tr; }
  priceScale(id: string) { return this.c.priceScaleApi(id, this.p.index()); }
  attachPrimitive(prim: ISeriesPrimitive) {
    this.p.primitives.push(prim);
    prim.attached?.({ chart: this.c.api, series: undefined as any, requestUpdate: () => this.c.invalidate() });
    this.c.invalidate();
  }
  detachPrimitive(prim: ISeriesPrimitive) {
    const i = this.p.primitives.indexOf(prim);
    if (i < 0) return;
    this.p.primitives.splice(i, 1);
    prim.detached?.();
    this.c.invalidate();
  }
}

export class ChartApi {
  private tsApi: TimeScaleApi;
  constructor(private c: ChartModel) { this.tsApi = new TimeScaleApi(c); }
  get model() { return this.c; }
  addSeries(def: { type: SeriesType; defaults?: Record<string, any> } | any, options: Record<string, any> = {}, paneIndex = 0): SeriesApi {
    const type: SeriesType = def?.type || "Line";
    return this.c.addSeries(type, options, paneIndex, def?.defaults).api;
  }
  addCustomSeries(view: any, options: Record<string, any> = {}, paneIndex = 0): SeriesApi {
    return this.c.addSeries("Custom", { ...(view?.defaultOptions?.() || {}), ...options }, paneIndex).api;
  }
  removeSeries(s: SeriesApi) { this.c.removeSeries(s.m); }
  timeScale() { return this.tsApi; }
  priceScale(id: string, paneIndex = 0) { return this.c.priceScaleApi(id, paneIndex); }
  applyOptions(o: Record<string, any>) { this.c.applyOptions(o); }
  options() { return clone(this.c.options); }
  resize(w: number, h: number, _force?: boolean) { this.c.resize(w, h); }
  remove() { this.c.remove(); }
  chartElement() { return this.c.el; }
  paneSize(paneIndex = 0) { const p = this.c.panes[paneIndex]; return { width: this.c.timeScale.width, height: p ? p.height : 0 }; }
  panes() { return this.c.panes.map(p => p.api); }
  addPane(preserveEmptyPane = false) { const p = this.c.addPane(); p.preserve = preserveEmptyPane; return p.api; }
  removePane(i: number) { this.c.removePane(i); }
  swapPanes(a: number, b: number) { this.c.swapPanes(a, b); }
  subscribeCrosshairMove(f: (p: MouseEventParams) => void) { this.c.crosshairMoved.subscribe(f); }
  unsubscribeCrosshairMove(f: (p: MouseEventParams) => void) { this.c.crosshairMoved.unsubscribe(f); }
  subscribeClick(f: (p: MouseEventParams) => void) { this.c.clicked.subscribe(f); }
  unsubscribeClick(f: (p: MouseEventParams) => void) { this.c.clicked.unsubscribe(f); }
  subscribeDblClick(f: (p: MouseEventParams) => void) { this.c.dblClicked.subscribe(f); }
  unsubscribeDblClick(f: (p: MouseEventParams) => void) { this.c.dblClicked.unsubscribe(f); }
  setCrosshairPosition(price: number, time: Time, series?: SeriesApi) { this.c.setCrosshairPosition(price, time, series?.m ?? null); }
  clearCrosshairPosition() { this.c.clearCrosshairPosition(); }
  takeScreenshot() { return this.c.screenshot(); }
  autoSizeActive() { return !!this.c.options.autoSize; }
  horzBehaviour() { return { formatHorzItem: (t: any) => String(t) }; }
}

export function createChart(container: string | HTMLElement, options?: Record<string, any>): ChartApi {
  const el = typeof container === "string" ? document.getElementById(container) : container;
  if (!el) throw new Error("Chart container not found");
  return new ChartModel(el, options).api;
}
export { Pane };
