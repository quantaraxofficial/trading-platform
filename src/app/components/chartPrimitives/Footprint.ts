// Volume footprint for crypto (chart type "Volume footprint"): each candle's traded volume per price
// row, split into what takers sold (left, red) and bought (right, green), from Binance's real trades
// (lib/footprintData). Wide candles show the numbers "sold × bought" in a box, rows shaded by volume,
// the busiest row (point of control) outlined and 3:1 diagonal imbalances in bold; narrow candles show
// each row as a split bar. Rows are a round price step, about 15 px tall with numbers (3 px without).

import type { IChartApi, ISeriesApi, SeriesAttachedParameter, SeriesType, Time } from '@/app/lib/chart-engine';
import { acquireFootprint, releaseFootprint, type Feed } from '@/app/lib/footprintData';
import { cryptoNorm, isCryptoSymbol } from '@/app/lib/cryptoSymbols';

type FBar = { time: number; open: number; high: number; low: number; close: number };
const fmt = (v: number) => (v <= 0 ? "0" : v >= 1000 ? `${(v / 1000).toFixed(1)}K` : v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v.toFixed(3));
function niceStep(raw: number): number {
  const p = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) if (raw <= m * p) return m * p;
  return 10 * p;
}

export class Footprint {
  private _chart: IChartApi | null = null;
  private _series: ISeriesApi<SeriesType> | null = null;
  private _req: (() => void) | null = null;
  private _feed: Feed | null = null;
  private _key = '';
  private _onData = () => this._req?.();

  constructor(private _symbol: () => string, private _bars: () => FBar[], private _allowed: () => boolean) {}

  attached(p: SeriesAttachedParameter<Time>) { this._chart = p.chart as IChartApi; this._series = p.series as ISeriesApi<SeriesType>; this._req = p.requestUpdate; this.follow(); }
  detached() { this.release(); this._chart = null; this._series = null; this._req = null; }
  updateAllViews() { this.follow(); }
  paneViews() { return [{ zOrder: () => 'top' as const, renderer: () => ({ draw: (t: any) => this._draw(t) }) }]; }

  private barSec(): number {
    const b = this._bars();
    return b.length > 1 ? b[b.length - 1].time - b[b.length - 2].time : 0;
  }
  // The feed follows the chart's pair and candle length (crypto, premium with live replay)
  private follow() {
    const sym = this._symbol(), sec = this.barSec();
    const pair = sym && isCryptoSymbol(sym) && this._allowed() && sec > 0 ? cryptoNorm(sym) : null;
    const key = pair ? `${pair}|${sec}` : '';
    if (key === this._key) return;
    this.release();
    this._key = key;
    if (pair) { this._feed = acquireFootprint(pair, sec); this._feed.listeners.add(this._onData); }
  }
  private release() {
    if (this._feed) { this._feed.listeners.delete(this._onData); releaseFootprint(this._feed.pair, this._feed.barSec); }
    this._feed = null; this._key = '';
  }

  private _draw(target: any) {
    const chart = this._chart, series = this._series, feed = this._feed;
    if (!chart || !series || !feed) return;
    const bars = this._bars();
    const ts = chart.timeScale();
    const r = ts.getVisibleLogicalRange();
    if (!r || !bars.length) return;
    const from = Math.max(0, Math.floor(r.from)), to = Math.min(bars.length - 1, Math.ceil(r.to));
    const shown = bars.slice(from, to + 1);
    feed.want(shown.map(b => b.time));
    const x0 = ts.logicalToCoordinate(0 as any), x1 = ts.logicalToCoordinate(1 as any);
    if (x0 == null || x1 == null) return;
    const spacing = x1 - x0;
    const wide = spacing >= 64;
    // a price's height in pixels → the row step
    const yA = series.priceToCoordinate(shown[0].close), yB = series.priceToCoordinate(shown[0].close * 1.001);
    if (yA == null || yB == null) return;
    const pxPerPrice = Math.abs(yA - yB) / (shown[0].close * 0.001);
    if (!(pxPerPrice > 0)) return;
    const step = niceStep((wide ? 15 : 3) / pxPerPrice);
    target.useMediaCoordinateSpace(({ context: c }: any) => {
      c.save();
      c.font = '11px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, sans-serif';
      c.textBaseline = 'middle';
      for (let i = from; i <= to; i++) {
        const bar = bars[i], lv = feed.bars.get(bar.time);
        if (!lv || !lv.size) continue;
        const x = ts.logicalToCoordinate(i as any);
        if (x == null) continue;
        // rows: price step -> [bought, sold]
        const rows = new Map<number, [number, number]>();
        lv.forEach(([b, s], p) => { const k = Math.floor(p / step); const e = rows.get(k); if (e) { e[0] += b; e[1] += s; } else rows.set(k, [b, s]); });
        let maxRow = 0, poc = 0, maxSide = 0;
        rows.forEach(([b, s], k) => { if (b + s > maxRow) { maxRow = b + s; poc = k; } maxSide = Math.max(maxSide, b, s); });
        const half = spacing * 0.45;
        if (wide) {
          const ks = Array.from(rows.keys());
          const top = series.priceToCoordinate((Math.max(...ks) + 1) * step), bot = series.priceToCoordinate(Math.min(...ks) * step);
          if (top == null || bot == null) continue;
          c.fillStyle = 'rgba(19, 23, 34, 0.92)';
          c.fillRect(x - half, top, half * 2, bot - top);
          rows.forEach(([b, s], k) => {
            const yt = series.priceToCoordinate((k + 1) * step), yb = series.priceToCoordinate(k * step);
            if (yt == null || yb == null) return;
            const h = yb - yt, ym = yt + h / 2;
            c.fillStyle = `rgba(242, 54, 69, ${0.12 + 0.55 * (s / maxSide)})`;
            c.fillRect(x - half, yt, half, h);
            c.fillStyle = `rgba(8, 153, 129, ${0.12 + 0.55 * (b / maxSide)})`;
            c.fillRect(x, yt, half, h);
            // diagonal imbalance: bought here vs sold a row below (and the other way)
            const below = rows.get(k - 1), above = rows.get(k + 1);
            const buyImb = below && below[1] > 0 && b >= 3 * below[1];
            const sellImb = above && above[0] > 0 && s >= 3 * above[0];
            c.textAlign = 'right';
            c.fillStyle = sellImb ? '#ff6b76' : '#e8eaed';
            c.font = `${sellImb ? 'bold ' : ''}11px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, sans-serif`;
            c.fillText(fmt(s), x - 4, ym);
            c.textAlign = 'left';
            c.fillStyle = buyImb ? '#2ee6b6' : '#e8eaed';
            c.font = `${buyImb ? 'bold ' : ''}11px -apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, sans-serif`;
            c.fillText(fmt(b), x + 4, ym);
            if (k === poc) { c.strokeStyle = '#ffd400'; c.lineWidth = 1; c.strokeRect(x - half + 0.5, yt + 0.5, half * 2 - 1, h - 1); }
          });
          // the candle's open-close as a thin bar at the box's left edge
          const yo = series.priceToCoordinate(bar.open), yc = series.priceToCoordinate(bar.close);
          if (yo != null && yc != null) { c.fillStyle = bar.close >= bar.open ? '#089981' : '#F23645'; c.fillRect(x - half - 3, Math.min(yo, yc), 3, Math.max(1, Math.abs(yc - yo))); }
        } else {
          rows.forEach(([b, s], k) => {
            const yt = series.priceToCoordinate((k + 1) * step), yb = series.priceToCoordinate(k * step);
            if (yt == null || yb == null) return;
            const h = Math.max(1, yb - yt - (yb - yt > 3 ? 1 : 0));
            c.fillStyle = k === poc ? 'rgba(255, 212, 0, 0.9)' : 'rgba(242, 54, 69, 0.8)';
            c.fillRect(x - half * (s / maxSide), yt, half * (s / maxSide), h);
            c.fillStyle = k === poc ? 'rgba(255, 212, 0, 0.9)' : 'rgba(8, 153, 129, 0.8)';
            c.fillRect(x, yt, half * (b / maxSide), h);
          });
        }
      }
      c.restore();
    });
  }
}
