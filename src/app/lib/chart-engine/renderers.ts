// Drawing: each series type on a pane's canvas, and the canvas "target" plugins draw on. Bars are
// drawn in device pixels (bitmap space) so bodies and wicks land on whole pixels and stay crisp.
import type { BitmapScope, CanvasRenderingTarget2D, MediaScope } from "./types";
import { LineType } from "./types";
import type { SeriesModel } from "./series";
import type { TimeScaleModel } from "./timeScale";
import type { PriceScaleModel } from "./priceScale";
import { dashOf, isTransparent } from "./util";

export class Target implements CanvasRenderingTarget2D {
  constructor(public ctx: CanvasRenderingContext2D, public width: number, public height: number, public hpr: number, public vpr: number) {}
  useMediaCoordinateSpace<T>(f: (s: MediaScope) => T): T {
    const c = this.ctx;
    c.save();
    c.setTransform(this.hpr, 0, 0, this.vpr, 0, 0);
    try { return f({ context: c, mediaSize: { width: this.width, height: this.height } }); } finally { c.restore(); }
  }
  useBitmapCoordinateSpace<T>(f: (s: BitmapScope) => T): T {
    const c = this.ctx;
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    try {
      return f({ context: c, mediaSize: { width: this.width, height: this.height }, bitmapSize: { width: Math.round(this.width * this.hpr), height: Math.round(this.height * this.vpr) }, horizontalPixelRatio: this.hpr, verticalPixelRatio: this.vpr });
    } finally { c.restore(); }
  }
}

// lightweight-charts' candle widths: about 80% of a bar's space, 3 device pixels for tight spacing
export function candleWidth(barSpacing: number, pr: number): number {
  if (barSpacing >= 2.5 && barSpacing <= 4) return Math.floor(3 * pr);
  const coeff = 1 - 0.2 * Math.atan(Math.max(4, barSpacing) - 4) / (Math.PI * 0.5);
  const res = Math.floor(barSpacing * coeff * pr);
  return Math.max(Math.floor(pr), Math.min(res, Math.floor(barSpacing * pr)));
}

export type View = { ts: TimeScaleModel; ps: PriceScaleModel; from: number; to: number; width: number; height: number };

export function drawSeries(t: Target, s: SeriesModel, v: View) {
  if (!s.visible() || !s.items.length || v.ps.isEmpty()) return;
  const [a, b] = s.visibleSlice(v.from - 1, v.to + 1);
  if (a >= b) return;
  switch (s.type) {
    case "Candlestick": return drawCandles(t, s, v, a, b);
    case "Bar": return drawBars(t, s, v, a, b);
    case "Histogram": return drawHistogram(t, s, v, a, b);
    case "Area": return drawArea(t, s, v, a, b);
    case "Baseline": return drawBaseline(t, s, v, a, b);
    default: return drawLine(t, s, v, a, b, s.options.color, s.options.lineWidth, s.options.lineStyle, s.options.lineType);
  }
}

function drawCandles(t: Target, s: SeriesModel, v: View, a: number, b: number) {
  const o = s.options, { hpr, vpr } = t, c = t.ctx;
  c.setTransform(1, 0, 0, 1, 0, 0);
  let bodyW = candleWidth(v.ts.barSpacing, hpr);
  const wickW = Math.max(1, Math.floor(hpr));
  if (bodyW >= 2 && (bodyW - wickW) % 2) bodyW--;
  const borderW = o.borderVisible && bodyW > 2 * Math.floor(hpr) ? Math.max(1, Math.floor(hpr)) : 0;
  const ps = v.ps;
  for (let i = a; i < b; i++) {
    const it = s.items[i];
    if (it.whitespace) continue;
    const d = it.original, up = it.close! >= it.open!;
    const x = Math.round(v.ts.indexToCoordinate(s.idx[i]) * hpr);
    const yO = ps.priceToCoordinate(it.open!) * vpr, yC = ps.priceToCoordinate(it.close!) * vpr;
    const yH = ps.priceToCoordinate(it.high!) * vpr, yL = ps.priceToCoordinate(it.low!) * vpr;
    let top = Math.round(Math.min(yO, yC)), bottom = Math.round(Math.max(yO, yC));
    if (bottom - top < 1) bottom = top + 1;
    // wick
    if (o.wickVisible) {
      const wc = d.wickColor || (up ? o.wickUpColor : o.wickDownColor) || o.wickColor;
      if (!isTransparent(wc)) {
        c.fillStyle = wc;
        const wx = x - Math.floor(wickW / 2);
        const wt = Math.round(yH), wb = Math.round(yL);
        if (bodyW > 2 * wickW && !isTransparent(d.color || (up ? o.upColor : o.downColor))) {
          c.fillRect(wx, wt, wickW, top - wt);
          c.fillRect(wx, bottom, wickW, wb - bottom + 1);
        } else c.fillRect(wx, wt, wickW, Math.max(1, wb - wt + 1));
      }
    }
    const left = x - Math.floor(bodyW / 2);
    const fill = d.color || (up ? o.upColor : o.downColor);
    const border = d.borderColor || (up ? o.borderUpColor : o.borderDownColor) || o.borderColor;
    if (borderW && !isTransparent(border)) {
      c.fillStyle = border;
      c.fillRect(left, top, bodyW, bottom - top);
      if (!isTransparent(fill) && bodyW > 2 * borderW && bottom - top > 2 * borderW) {
        c.fillStyle = fill;
        c.fillRect(left + borderW, top + borderW, bodyW - 2 * borderW, bottom - top - 2 * borderW);
      } else if (isTransparent(fill) && bottom - top > 2 * borderW) {
        c.clearRect(left + borderW, top + borderW, bodyW - 2 * borderW, bottom - top - 2 * borderW);
        // (a hollow candle: the pane's background shows through — redrawn under by the pane)
      }
    } else if (!isTransparent(fill)) {
      c.fillStyle = fill;
      c.fillRect(left, top, bodyW, bottom - top);
    }
  }
}

function drawBars(t: Target, s: SeriesModel, v: View, a: number, b: number) {
  const o = s.options, { hpr, vpr } = t, c = t.ctx;
  c.setTransform(1, 0, 0, 1, 0, 0);
  const lineW = o.thinBars ? Math.max(1, Math.floor(hpr)) : Math.max(1, Math.floor(Math.min(v.ts.barSpacing * 0.3, 12) * hpr / 2) * 2 - (Math.floor(hpr) % 2 ? 1 : 0));
  const tick = Math.max(Math.floor(hpr), Math.floor(v.ts.barSpacing * hpr * 0.35));
  for (let i = a; i < b; i++) {
    const it = s.items[i];
    if (it.whitespace) continue;
    const up = it.close! >= it.open!;
    c.fillStyle = it.original.color || (up ? o.upColor : o.downColor);
    const x = Math.round(v.ts.indexToCoordinate(s.idx[i]) * hpr) - Math.floor(lineW / 2);
    const yH = Math.round(v.ps.priceToCoordinate(it.high!) * vpr), yL = Math.round(v.ps.priceToCoordinate(it.low!) * vpr);
    c.fillRect(x, yH, lineW, Math.max(lineW, yL - yH + 1));
    if (v.ts.barSpacing * hpr > 2 * lineW) {
      const yO = Math.round(v.ps.priceToCoordinate(it.open!) * vpr) - Math.floor(lineW / 2);
      const yC = Math.round(v.ps.priceToCoordinate(it.close!) * vpr) - Math.floor(lineW / 2);
      if (o.openVisible) c.fillRect(x - tick, yO, tick, lineW);
      c.fillRect(x + lineW, yC, tick, lineW);
    }
  }
}

function drawHistogram(t: Target, s: SeriesModel, v: View, a: number, b: number) {
  const o = s.options, { hpr, vpr } = t, c = t.ctx;
  c.setTransform(1, 0, 0, 1, 0, 0);
  const full = v.ts.barSpacing * hpr;
  const gap = full > 2.5 ? Math.max(1, Math.floor(hpr)) : 0;
  const w = Math.max(1, Math.floor(full) - gap);
  const yBase = Math.round(v.ps.priceToCoordinate(o.base ?? 0) * vpr);
  for (let i = a; i < b; i++) {
    const it = s.items[i];
    if (it.whitespace) continue;
    const col = it.original.color || o.color;
    if (isTransparent(col)) continue;
    c.fillStyle = col;
    const x = Math.round(v.ts.indexToCoordinate(s.idx[i]) * hpr - w / 2);
    const y = Math.round(v.ps.priceToCoordinate(it.value!) * vpr);
    c.fillRect(x, Math.min(y, yBase), w, Math.max(1, Math.abs(yBase - y)));
  }
}

// A line through the points (in media space), with its style and type (steps, curved)
function pathOf(c: CanvasRenderingContext2D, pts: [number, number][], type: number) {
  if (!pts.length) return;
  c.moveTo(pts[0][0], pts[0][1]);
  if (type === LineType.WithSteps) {
    for (let i = 1; i < pts.length; i++) { c.lineTo(pts[i][0], pts[i - 1][1]); c.lineTo(pts[i][0], pts[i][1]); }
  } else if (type === LineType.Curved && pts.length > 2) {
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      const k = 1 / 6;
      c.bezierCurveTo(p1[0] + (p2[0] - p0[0]) * k, p1[1] + (p2[1] - p0[1]) * k, p2[0] - (p3[0] - p1[0]) * k, p2[1] - (p3[1] - p1[1]) * k, p2[0], p2[1]);
    }
  } else for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
}
// Runs of points (a whitespace item breaks the line), each point's own colour honoured by segment
function runsOf(s: SeriesModel, v: View, a: number, b: number): { pts: [number, number][]; colors: (string | undefined)[] }[] {
  const runs: { pts: [number, number][]; colors: (string | undefined)[] }[] = [];
  let cur: { pts: [number, number][]; colors: (string | undefined)[] } | null = null;
  for (let i = a; i < b; i++) {
    const it = s.items[i];
    const val = s.barValue(it);
    if (it.whitespace || val === undefined) { cur = null; continue; }
    if (!cur) { cur = { pts: [], colors: [] }; runs.push(cur); }
    cur.pts.push([v.ts.indexToCoordinate(s.idx[i]), v.ps.priceToCoordinate(val)]);
    cur.colors.push(it.original.color || it.original.lineColor);
  }
  return runs;
}

export function drawLine(t: Target, s: SeriesModel, v: View, a: number, b: number, color: string, width: number, style: number, type: number) {
  if (s.options.lineVisible === false) return drawPointMarkers(t, s, v, a, b, color);
  t.useMediaCoordinateSpace(({ context: c }) => {
    c.lineWidth = width;
    c.lineCap = "butt"; c.lineJoin = "round";
    c.setLineDash(dashOf(style, width));
    for (const run of runsOf(s, v, a, b)) {
      if (run.pts.length === 1) { c.fillStyle = run.colors[0] || color; c.beginPath(); c.arc(run.pts[0][0], run.pts[0][1], width / 2 + 0.5, 0, Math.PI * 2); c.fill(); continue; }
      // one colour: one path; per-point colours: segment by segment (each takes its end point's colour)
      if (run.colors.every(x => !x)) {
        c.strokeStyle = color; c.beginPath(); pathOf(c, run.pts, type); c.stroke();
      } else {
        for (let i = 1; i < run.pts.length; i++) {
          c.strokeStyle = run.colors[i] || color;
          c.beginPath(); pathOf(c, [run.pts[i - 1], run.pts[i]], type === LineType.Curved ? LineType.Simple : type); c.stroke();
        }
      }
    }
  });
  if (s.options.pointMarkersVisible) drawPointMarkers(t, s, v, a, b, color);
}
function drawPointMarkers(t: Target, s: SeriesModel, v: View, a: number, b: number, color: string) {
  if (!s.options.pointMarkersVisible) return;
  const r = s.options.pointMarkersRadius ?? (s.options.lineWidth || 2) / 2 + 2;
  t.useMediaCoordinateSpace(({ context: c }) => {
    for (const run of runsOf(s, v, a, b)) run.pts.forEach((p, i) => { c.fillStyle = run.colors[i] || color; c.beginPath(); c.arc(p[0], p[1], r, 0, Math.PI * 2); c.fill(); });
  });
}

function drawArea(t: Target, s: SeriesModel, v: View, a: number, b: number) {
  const o = s.options;
  t.useMediaCoordinateSpace(({ context: c }) => {
    for (const run of runsOf(s, v, a, b)) {
      if (run.pts.length < 2) continue;
      const top = o.relativeGradient ? Math.min(...run.pts.map(p => p[1])) : 0;
      const baseY = o.invertFilledArea ? 0 : v.height;
      const g = c.createLinearGradient(0, o.invertFilledArea ? v.height : top, 0, o.invertFilledArea ? top : v.height);
      g.addColorStop(0, o.topColor); g.addColorStop(1, o.bottomColor);
      c.fillStyle = g;
      c.beginPath();
      pathOf(c, run.pts, o.lineType);
      c.lineTo(run.pts[run.pts.length - 1][0], baseY);
      c.lineTo(run.pts[0][0], baseY);
      c.closePath();
      c.fill();
    }
  });
  drawLine(t, s, v, a, b, o.lineColor, o.lineWidth, o.lineStyle, o.lineType);
}

function drawBaseline(t: Target, s: SeriesModel, v: View, a: number, b: number) {
  const o = s.options;
  const baseY = v.ps.priceToCoordinate(o.baseValue?.price ?? 0);
  t.useMediaCoordinateSpace(({ context: c }) => {
    for (const run of runsOf(s, v, a, b)) {
      if (run.pts.length < 2) continue;
      for (const above of [true, false]) {
        c.save();
        c.beginPath();
        if (above) c.rect(0, 0, v.width, Math.max(0, baseY)); else c.rect(0, baseY, v.width, v.height - baseY);
        c.clip();
        const g = c.createLinearGradient(0, above ? 0 : baseY, 0, above ? baseY : v.height);
        g.addColorStop(0, above ? o.topFillColor1 : o.bottomFillColor1);
        g.addColorStop(1, above ? o.topFillColor2 : o.bottomFillColor2);
        c.fillStyle = g;
        c.beginPath();
        pathOf(c, run.pts, o.lineType);
        c.lineTo(run.pts[run.pts.length - 1][0], baseY);
        c.lineTo(run.pts[0][0], baseY);
        c.closePath();
        c.fill();
        if (o.lineVisible !== false) {
          c.strokeStyle = above ? o.topLineColor : o.bottomLineColor;
          c.lineWidth = o.lineWidth; c.setLineDash(dashOf(o.lineStyle, o.lineWidth)); c.lineJoin = "round";
          c.beginPath(); pathOf(c, run.pts, o.lineType); c.stroke();
        }
        c.restore();
      }
    }
  });
}

// A horizontal line across the pane (price lines, the last price's line, the crosshair)
export function hLine(c: CanvasRenderingContext2D, y: number, width: number, color: string, lineWidth: number, style: number, hpr: number, vpr: number) {
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  const w = Math.max(1, Math.floor(lineWidth * vpr));
  const yy = Math.round(y * vpr) - Math.floor(w / 2);
  c.fillStyle = color;
  const dash = dashOf(style, lineWidth).map(d => d * hpr);
  if (!dash.length) c.fillRect(0, yy, Math.round(width * hpr), w);
  else for (let x = 0; x < width * hpr; x += dash[0] + dash[1]) c.fillRect(Math.round(x), yy, Math.max(1, Math.round(dash[0])), w);
  c.restore();
}
export function vLine(c: CanvasRenderingContext2D, x: number, height: number, color: string, lineWidth: number, style: number, hpr: number, vpr: number) {
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  const w = Math.max(1, Math.floor(lineWidth * hpr));
  const xx = Math.round(x * hpr) - Math.floor(w / 2);
  c.fillStyle = color;
  const dash = dashOf(style, lineWidth).map(d => d * vpr);
  if (!dash.length) c.fillRect(xx, 0, w, Math.round(height * vpr));
  else for (let y = 0; y < height * vpr; y += dash[0] + dash[1]) c.fillRect(xx, Math.round(y), w, Math.max(1, Math.round(dash[0])));
  c.restore();
}
