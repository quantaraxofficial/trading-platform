// The time scale: the bars' times (every series' times together, in order), how wide a bar is
// (barSpacing) and where the newest bar sits (rightOffset, in bars, from the right edge), and the
// time axis' tick marks. A bar's "logical" index is its place in that list; the right of the visible
// range can run past the newest bar (the empty space TradingView leaves after it).
import { TickMarkType, type Time } from "./types";
import { clamp, Delegate } from "./util";

export type TimePoint = { time: number; original: Time; weight: number };
type Mark = { index: number; weight: number; time: number; original: Time };

const MIN = 60, H = 3600;
const INTRADAY = [
  { div: 1, w: 10 }, { div: MIN, w: 20 }, { div: 5 * MIN, w: 21 }, { div: 30 * MIN, w: 22 },
  { div: H, w: 30 }, { div: 3 * H, w: 31 }, { div: 6 * H, w: 32 }, { div: 12 * H, w: 33 },
];
// How significant a bar's time is against the one before it: a new year, month, day, 12 hours…
function weightOf(cur: Date, prev: Date): number {
  if (cur.getUTCFullYear() !== prev.getUTCFullYear()) return 70;
  if (cur.getUTCMonth() !== prev.getUTCMonth()) return 60;
  if (cur.getUTCDate() !== prev.getUTCDate()) return 50;
  for (let i = INTRADAY.length - 1; i >= 0; i--) {
    const d = INTRADAY[i].div * 1000;
    if (Math.floor(prev.getTime() / d) !== Math.floor(cur.getTime() / d)) return INTRADAY[i].w;
  }
  return 0;
}
export function tickTypeOf(weight: number, timeVisible: boolean, secondsVisible: boolean): TickMarkType {
  if (weight >= 70) return TickMarkType.Year;
  if (weight >= 60) return TickMarkType.Month;
  if (weight >= 50) return TickMarkType.DayOfMonth;
  if (weight >= 20) return timeVisible ? TickMarkType.Time : TickMarkType.DayOfMonth;
  return timeVisible ? (secondsVisible ? TickMarkType.TimeWithSeconds : TickMarkType.Time) : TickMarkType.DayOfMonth;
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");
export function defaultTickLabel(t: number, type: TickMarkType): string {
  const d = new Date(t * 1000);
  switch (type) {
    case TickMarkType.Year: return String(d.getUTCFullYear());
    case TickMarkType.Month: return MONTHS[d.getUTCMonth()];
    case TickMarkType.DayOfMonth: return String(d.getUTCDate());
    case TickMarkType.TimeWithSeconds: return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
    default: return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  }
}
export function defaultTimeLabel(t: number, timeVisible: boolean, secondsVisible: boolean): string {
  const d = new Date(t * 1000);
  const date = `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()]} ${pad(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} '${String(d.getUTCFullYear()).slice(-2)}`;
  if (!timeVisible) return date;
  return `${date}  ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}${secondsVisible ? ":" + pad(d.getUTCSeconds()) : ""}`;
}

export const TIME_SCALE_DEFAULTS = {
  rightOffset: 0, rightOffsetPixels: undefined as number | undefined, barSpacing: 6, minBarSpacing: 0.5, maxBarSpacing: 0,
  fixLeftEdge: false, fixRightEdge: false, lockVisibleTimeRangeOnResize: false, rightBarStaysOnScroll: false,
  borderVisible: true, borderColor: "#2B2B43", visible: true, timeVisible: false, secondsVisible: true,
  shiftVisibleRangeOnNewBar: true, allowShiftVisibleRangeOnWhitespaceReplacement: false, ticksVisible: false,
  tickMarkMaxCharacterLength: undefined as number | undefined, uniformDistribution: false, minimumHeight: 0,
  allowBoldLabels: true, ignoreWhitespaceIndices: false, enableConflation: false,
  tickMarkFormatter: undefined as ((t: Time, type: TickMarkType, locale: string) => string | null) | undefined,
};
export type TimeScaleOptions = typeof TIME_SCALE_DEFAULTS;

export class TimeScaleModel {
  points: TimePoint[] = [];
  private index = new Map<number, number>();
  width = 0;
  barSpacing: number;
  rightOffset: number;
  private marksByWeight = new Map<number, Mark[]>();
  private markCache: { per: number; marks: Mark[] } | null = null;
  readonly rangeChanged = new Delegate<[]>();
  readonly sizeChanged = new Delegate<[number, number]>();
  private lastRange: string = "";

  constructor(public options: TimeScaleOptions) {
    this.barSpacing = options.barSpacing;
    this.rightOffset = options.rightOffset;
  }

  // ---- the bars' times
  setPoints(times: number[], originals: Map<number, Time>) {
    const prev = this.points;
    // (the first changed bar: weights and marks are rebuilt from there on)
    let first = 0;
    while (first < prev.length && first < times.length && prev[first].time === times[first]) first++;
    if (first === prev.length && first === times.length) return { firstChanged: -1 };
    const pts: TimePoint[] = prev.slice(0, first);
    for (let i = first; i < times.length; i++) pts.push({ time: times[i], original: originals.get(times[i]) ?? (times[i] as any), weight: 0 });
    // weights
    let total = 0;
    for (let i = Math.max(1, first); i < pts.length; i++) {
      pts[i].weight = weightOf(new Date(pts[i].time * 1000), new Date(pts[i - 1].time * 1000));
    }
    if (first === 0 && pts.length > 1) {
      for (let i = 1; i < pts.length; i++) total += pts[i].time - pts[i - 1].time;
      const avg = Math.ceil(total / (pts.length - 1));
      pts[0].weight = weightOf(new Date(pts[0].time * 1000), new Date((pts[0].time - avg) * 1000));
    } else if (pts.length === 1) pts[0].weight = 70;
    this.points = pts;
    this.index.clear();
    pts.forEach((p, i) => this.index.set(p.time, i));
    // tick marks by weight, from the first changed bar
    if (first === 0) this.marksByWeight.clear();
    else this.marksByWeight.forEach((list, w) => { const k = list.findIndex(m => m.index >= first - 1); if (k >= 0) list.length = k; if (!list.length) this.marksByWeight.delete(w); });
    for (let i = first === 0 ? 0 : first - 1; i < pts.length; i++) {
      const p = pts[i];
      let list = this.marksByWeight.get(p.weight);
      if (!list) { list = []; this.marksByWeight.set(p.weight, list); }
      if (!list.length || list[list.length - 1].index < i) list.push({ index: i, weight: p.weight, time: p.time, original: p.original });
    }
    this.markCache = null;
    return { firstChanged: first };
  }
  isEmpty() { return this.points.length === 0; }
  // The newest bar WITH DATA (empty future times after it — whitespace — don't move the view's anchor)
  dataBase: number | null = null;
  baseIndex() { return this.dataBase ?? Math.max(0, this.points.length - 1); }
  timeToIndex(t: number, findNearest: boolean): number | null {
    const hit = this.index.get(t);
    if (hit !== undefined) return hit;
    if (!findNearest || !this.points.length) return null;
    // the first bar at or after it (the last one past the end)
    let lo = 0, hi = this.points.length - 1;
    if (t > this.points[hi].time) return hi;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (this.points[mid].time < t) lo = mid + 1; else hi = mid; }
    return lo;
  }

  // ---- geometry (lightweight-charts' formulas, so the app's index math is unchanged)
  indexToCoordinate(index: number) {
    if (this.isEmpty()) return 0;
    const deltaFromRight = this.baseIndex() + this.rightOffset - index;
    return this.width - (deltaFromRight + 0.5) * this.barSpacing - 1;
  }
  coordinateToFloatIndex(x: number) {
    const deltaFromRight = (this.width - 1 - x) / this.barSpacing;
    const index = this.baseIndex() + this.rightOffset - deltaFromRight;
    return Math.round(index * 1e6) / 1e6;
  }
  coordinateToIndex(x: number) { return Math.ceil(this.coordinateToFloatIndex(x)); }
  visibleLogicalRange(): { from: number; to: number } | null {
    if (this.isEmpty() || this.width <= 0) return null;
    const right = this.rightOffset + this.baseIndex();
    return { from: right - this.width / this.barSpacing + 1, to: right };
  }
  visibleStrictRange(): { from: number; to: number } | null {
    const r = this.visibleLogicalRange();
    return r ? { from: Math.floor(r.from), to: Math.ceil(r.to) } : null;
  }

  setWidth(w: number) {
    if (!isFinite(w) || w <= 0 || w === this.width) return;
    const prev = this.visibleLogicalRange();
    const old = this.width;
    this.width = w;
    if (this.options.lockVisibleTimeRangeOnResize && old) this.barSpacing = this.barSpacing * w / old;
    if (this.options.fixLeftEdge && prev && prev.from <= 0) this.rightOffset -= Math.round((old - w) / this.barSpacing) + 1;
    this.correctBarSpacing();
    this.correctOffset();
    this.notify();
  }
  private maxBarSpacing() { return this.options.maxBarSpacing > 0 ? this.options.maxBarSpacing : this.width * 0.5; }
  private minBarSpacing() {
    if (this.options.fixLeftEdge && this.options.fixRightEdge && this.points.length) return this.width / this.points.length;
    return this.options.minBarSpacing;
  }
  private correctBarSpacing() { this.barSpacing = clamp(this.barSpacing, this.minBarSpacing(), Math.max(this.minBarSpacing(), this.maxBarSpacing())); }
  private correctOffset() {
    if (!this.points.length || !this.width) return;
    const minBars = Math.min(2, this.points.length);
    const est = this.options.fixLeftEdge ? this.width / this.barSpacing : minBars;
    const minOff = 0 - this.baseIndex() - 1 + est;
    if (this.rightOffset < minOff) this.rightOffset = minOff;
    const maxOff = this.options.fixRightEdge ? 0 : this.width / this.barSpacing - minBars;
    if (this.rightOffset > maxOff) this.rightOffset = maxOff;
  }
  setBarSpacing(s: number) {
    const old = this.barSpacing;
    this.barSpacing = s;
    this.correctBarSpacing();
    if (this.options.rightOffsetPixels !== undefined && old) this.rightOffset = this.rightOffset * old / this.barSpacing;
    this.correctOffset();
    this.markCache = null;
    this.notify();
  }
  setRightOffset(o: number) { this.rightOffset = o; this.correctOffset(); this.notify(); }
  setLogicalRange(from: number, to: number, applyDefaultOffset = false) {
    const count = to - from + 1;
    if (!(count > 0) || !this.width) return;
    const px = (applyDefaultOffset && this.options.rightOffsetPixels) || 0;
    this.barSpacing = (this.width - px) / count;
    this.correctBarSpacing();
    this.rightOffset = to - this.baseIndex();
    if (applyDefaultOffset) this.rightOffset = px ? px / this.barSpacing : this.options.rightOffset;
    this.correctOffset();
    this.markCache = null;
    this.notify();
  }
  fitContent() {
    if (!this.points.length) return;
    const extra = (!this.options.rightOffsetPixels && this.options.rightOffset) || 0;
    this.setLogicalRange(0, this.points.length - 1 + extra, true);
  }
  resetTimeScale() {
    this.barSpacing = this.options.barSpacing;
    this.rightOffset = this.options.rightOffsetPixels !== undefined ? this.options.rightOffsetPixels / this.barSpacing : this.options.rightOffset;
    this.correctBarSpacing();
    this.correctOffset();
    this.markCache = null;
    this.notify();
  }
  // Zoom around a point on the scale (x), by a factor (> 0 in, < 0 out), keeping that bar under it
  zoom(x: number, scale: number) {
    const at = this.coordinateToFloatIndex(x);
    const old = this.barSpacing;
    const next = old + scale * (old / 10);
    this.barSpacing = next;
    this.correctBarSpacing();
    if (!this.options.rightBarStaysOnScroll) this.rightOffset += at - this.coordinateToFloatIndex(x);
    this.correctOffset();
    this.markCache = null;
    this.notify();
  }
  // Data added at the right: the view follows the newest bar (when it was at it)
  onNewBars(added: number, wasEmpty: boolean) {
    if (wasEmpty) { this.resetTimeScale(); return; }
    if (added > 0 && !this.options.shiftVisibleRangeOnNewBar) { this.rightOffset -= added; this.correctOffset(); }
    // (with shiftVisibleRangeOnNewBar, rightOffset — bars after the newest — stays as it was)
    if (added > 0 && this.options.shiftVisibleRangeOnNewBar && this.rightOffset < 0) { this.rightOffset -= added; this.correctOffset(); }
    this.notify();
  }
  notify() {
    const r = this.visibleLogicalRange();
    const key = r ? `${r.from.toFixed(6)}|${r.to.toFixed(6)}` : "";
    if (key !== this.lastRange) { this.lastRange = key; this.rangeChanged.fire(); }
  }

  // ---- the time axis' tick marks: the heaviest times first, as many as fit (lightweight-charts' rule)
  marks(maxLabelWidth: number): Mark[] {
    if (!this.points.length || !this.width) return [];
    const per = Math.ceil(maxLabelWidth / this.barSpacing);
    if (this.markCache && this.markCache.per === per) return this.markCache.marks;
    let marks: Mark[] = [];
    for (const w of Array.from(this.marksByWeight.keys()).sort((a, b) => b - a)) {
      const prev = marks, cur = this.marksByWeight.get(w)!;
      marks = [];
      let p = 0, right = Infinity, left = -Infinity;
      for (const m of cur) {
        while (p < prev.length) {
          if (prev[p].index < m.index) { marks.push(prev[p]); left = prev[p].index; right = Infinity; p++; }
          else { right = prev[p].index; break; }
        }
        if (right - m.index >= per && m.index - left >= per) { marks.push(m); left = m.index; }
        else if (this.options.uniformDistribution) { marks = prev; p = prev.length; break; }
      }
      for (; p < prev.length; p++) marks.push(prev[p]);
    }
    this.markCache = { per, marks };
    return marks;
  }
}
