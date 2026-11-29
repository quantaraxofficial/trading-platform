// Liquidity heatmap (Bookmap style) for crypto: the order book's resting quantity at each price over
// time, behind the candles (dark blue little → cyan → white → yellow → orange most, scaled to the
// biggest orders in view), and each moment's trades as bubbles at their average price, sized by
// volume, green where takers bought more, red where they sold more. Recorded live in the browser
// (lib/liquidityBook): it starts when the heatmap is opened.

import type { IChartApi, ISeriesApi, SeriesAttachedParameter, SeriesType, Time } from '@/app/lib/chart-engine';
import { acquireBook, releaseBook, type Recorder } from '@/app/lib/liquidityBook';
import { cryptoNorm, isCryptoSymbol } from '@/app/lib/cryptoSymbols';

type HBar = { time: number };

// The colour scale: 0 transparent … 1 hottest
const STOPS: [number, [number, number, number]][] = [[0, [10, 30, 70]], [0.25, [20, 90, 170]], [0.5, [40, 170, 220]], [0.7, [230, 245, 255]], [0.85, [255, 215, 0]], [1, [255, 120, 0]]];
const LUT = (() => {
  const out = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    let k = 0; while (k < STOPS.length - 2 && v > STOPS[k + 1][0]) k++;
    const [v0, c0] = STOPS[k], [v1, c1] = STOPS[k + 1];
    const f = Math.min(1, Math.max(0, (v - v0) / (v1 - v0)));
    for (let j = 0; j < 3; j++) out[i * 4 + j] = Math.round(c0[j] + (c1[j] - c0[j]) * f);
    out[i * 4 + 3] = v < 0.02 ? 0 : Math.round(255 * (0.35 + 0.6 * Math.sqrt(v)));
  }
  return out;
})();

export class LiquidityHeatmap {
  private _chart: IChartApi | null = null;
  private _series: ISeriesApi<SeriesType> | null = null;
  private _visible = true;
  private _pair: string | null = null;
  private _book: Recorder | null = null;
  private _req: (() => void) | null = null;
  private _onCol = () => this._req?.();
  private _canvas: HTMLCanvasElement | null = null;
  private _key = '';

  constructor(private _symbol: () => string, private _bars: () => HBar[]) {}

  attached(p: SeriesAttachedParameter<Time>) { this._chart = p.chart as IChartApi; this._series = p.series as ISeriesApi<SeriesType>; this._req = p.requestUpdate; this.follow(); }
  detached() { this.release(); this._chart = null; this._series = null; this._req = null; }
  setVisible(v: boolean) { this._visible = v; this._req?.(); }
  updateAllViews() { this.follow(); }
  paneViews() { return [{ zOrder: () => 'bottom' as const, renderer: () => ({ draw: (t: any) => this._draw(t) }) }]; }

  // The chart's pair (crypto only): recording follows the symbol
  private follow() {
    const sym = this._symbol();
    const pair = sym && isCryptoSymbol(sym) ? cryptoNorm(sym) : null;
    if (pair === this._pair) return;
    this.release();
    this._pair = pair;
    if (pair) { this._book = acquireBook(pair); this._book.listeners.add(this._onCol); }
  }
  private release() {
    if (this._book && this._pair) { this._book.listeners.delete(this._onCol); releaseBook(this._pair); }
    this._book = null; this._pair = null;
  }

  private _draw(target: any) {
    const chart = this._chart, series = this._series, book = this._book;
    if (!this._visible || !chart || !series || !book || !book.grain || !book.columns.length) return;
    const bars = this._bars();
    if (bars.length < 2) return;
    const ts = chart.timeScale();
    // time → x: the newest bar's place, the bar spacing and the bar length (crypto bars are continuous)
    const last = bars[bars.length - 1];
    const barSec = last.time - bars[bars.length - 2].time;
    const xLast = ts.timeToCoordinate(last.time as any);
    const x0 = ts.logicalToCoordinate(0 as any), x1 = ts.logicalToCoordinate(1 as any);
    if (xLast == null || x0 == null || x1 == null || !(barSec > 0)) return;
    const spacing = x1 - x0;
    const xOf = (t: number) => xLast + ((t - last.time) / barSec - 0.5) * spacing;
    target.useMediaCoordinateSpace(({ context: c, mediaSize }: any) => {
      const W = Math.floor(mediaSize.width), H = Math.floor(mediaSize.height);
      if (W < 2 || H < 2) return;
      const pTop = series.coordinateToPrice(0), pBot = series.coordinateToPrice(H);
      if (pTop == null || pBot == null) return;
      const g = book.grain;
      const cols = book.columns;
      const secW = spacing / barSec;     // a second's width in pixels
      // ---- the heatmap image (rebuilt when a column arrives or the view moves)
      const key = `${W}x${H}|${cols.length}|${cols[cols.length - 1].t}|${xLast.toFixed(1)}|${spacing.toFixed(3)}|${(+pTop).toFixed(6)}|${(+pBot).toFixed(6)}`;
      if (key !== this._key || !this._canvas) {
        this._key = key;
        const cv = this._canvas || (this._canvas = document.createElement('canvas'));
        cv.width = W; cv.height = H;
        const cx = cv.getContext('2d')!;
        const img = cx.createImageData(W, H);
        // each pixel row's bin range
        const binLo = new Int32Array(H), binHi = new Int32Array(H);
        for (let y = 0; y < H; y++) {
          const a = +pTop + (+pBot - +pTop) * (y / H), b = +pTop + (+pBot - +pTop) * ((y + 1) / H);
          binLo[y] = Math.floor(Math.min(a, b) / g); binHi[y] = Math.max(binLo[y], Math.floor(Math.max(a, b) / g));
        }
        // the scale: the 97th percentile of what's in view (so a few huge orders don't wash out the rest)
        const sample: number[] = [];
        const visible = cols.filter(col => { const x = xOf(col.t); return x + secW >= 0 && x <= W; });
        for (let i = 0; i < visible.length; i += Math.max(1, Math.floor(visible.length / 200))) {
          const col = visible[i];
          for (let y = 0; y < H; y += 4) { const k = binLo[y] - col.base; if (k >= 0 && k < col.q.length && col.q[k] > 0) sample.push(col.q[k]); }
        }
        sample.sort((a, b) => a - b);
        const norm = sample.length ? sample[Math.floor(sample.length * 0.97)] || sample[sample.length - 1] : 1;
        const d = img.data;
        for (const col of visible) {
          const xa = Math.max(0, Math.floor(xOf(col.t))), xb = Math.min(W, Math.max(xa + 1, Math.ceil(xOf(col.t) + secW)));
          for (let y = 0; y < H; y++) {
            let q = 0;
            for (let k = binLo[y]; k <= binHi[y]; k++) { const v = col.q[k - col.base]; if (v > q) q = v; }
            if (!q) continue;
            const li = Math.min(255, Math.round(255 * Math.min(1, q / norm))) * 4;
            if (!LUT[li + 3]) continue;
            for (let x = xa; x < xb; x++) {
              const o = (y * W + x) * 4;
              d[o] = LUT[li]; d[o + 1] = LUT[li + 1]; d[o + 2] = LUT[li + 2]; d[o + 3] = LUT[li + 3];
            }
          }
        }
        cx.putImageData(img, 0, 0);
      }
      c.save();
      c.imageSmoothingEnabled = false;
      c.drawImage(this._canvas!, 0, 0, W, H);
      // ---- trade bubbles: a bar's worth of seconds together when they'd overlap
      const per = Math.max(1, Math.round(10 / Math.max(secW, 0.01)));
      const groups: { t: number; buy: number; sell: number; pv: number }[] = [];
      for (const col of cols) {
        const vol = col.buy + col.sell;
        if (!vol) continue;
        const k = Math.floor(col.t / per) * per, gr = groups[groups.length - 1];
        if (gr && gr.t === k) { gr.buy += col.buy; gr.sell += col.sell; gr.pv += col.vwap * vol; }
        else groups.push({ t: k, buy: col.buy, sell: col.sell, pv: col.vwap * vol });
      }
      const vis = groups.filter(gr => { const x = xOf(gr.t + per / 2); return x >= -20 && x <= W + 20; });
      const maxV = Math.max(1e-12, ...vis.map(gr => gr.buy + gr.sell));
      for (const gr of vis) {
        const vol = gr.buy + gr.sell;
        if (vol < maxV * 0.08) continue;
        const y = series.priceToCoordinate(gr.pv / vol);
        if (y == null) continue;
        const r = 2.5 + 11 * Math.sqrt(vol / maxV);
        c.beginPath();
        c.arc(xOf(gr.t + per / 2), y, r, 0, Math.PI * 2);
        c.fillStyle = gr.buy >= gr.sell ? 'rgba(8, 153, 129, 0.75)' : 'rgba(242, 54, 69, 0.75)';
        c.strokeStyle = gr.buy >= gr.sell ? '#056656' : '#9c1b25';
        c.lineWidth = 1;
        c.fill(); c.stroke();
      }
      c.restore();
    });
  }
}
