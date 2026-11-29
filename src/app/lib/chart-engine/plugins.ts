// The two built-in plugins the app uses: markers on a series (arrows, circles, squares with text)
// and a pane's text watermark.
import type { CanvasRenderingTarget2D, ISeriesPrimitive, SeriesMarker, Time } from "./types";
import type { SeriesApi } from "./series";
import type { PaneApi } from "./chart";
import { DEFAULT_FONT, makeFont, toSeconds } from "./util";

const SIZE = (barSpacing: number, k = 1) => Math.min(Math.max(barSpacing, 12), 30) * 0.5 * k;   // a marker's size from the bar spacing

class MarkersPrimitive implements ISeriesPrimitive {
  series!: SeriesApi;
  chart: any;
  requestUpdate: () => void = () => {};
  constructor(public markers: SeriesMarker<Time>[], public options: { autoScale: boolean; zOrder: "normal" | "top" | "bottom" }) {}
  attached(p: { chart: any; series: any; requestUpdate: () => void }) { this.chart = p.chart; this.series = p.series; this.requestUpdate = p.requestUpdate; }
  detached() {}
  autoscaleInfo(): any {
    if (!this.options.autoScale || !this.markers.length) return null;
    const bs = this.chart?.timeScale().options().barSpacing ?? 6;
    const m = SIZE(this.chart?.model?.timeScale.barSpacing ?? bs) * 2 + 4;
    const above = this.markers.some(x => x.position === "aboveBar") ? m : 0, below = this.markers.some(x => x.position === "belowBar") ? m : 0;
    return { priceRange: null, margins: { above, below } };
  }
  paneViews() {
    const self = this;
    return [{
      zOrder: () => self.options.zOrder,
      renderer: () => ({
        draw(t: CanvasRenderingTarget2D) {
          const m = (self.series as any).m;
          const model = m.chart;
          const ts = model.timeScale, ps = model.scaleFor(m);
          if (!ps || ps.isEmpty()) return;
          const r = ts.visibleStrictRange();
          if (!r) return;
          t.useMediaCoordinateSpace(({ context: c }) => {
            const size = SIZE(ts.barSpacing);
            // markers on the same bar stack up
            const stack = new Map<string, number>();
            for (const mk of self.markers) {
              const idx = ts.timeToIndex(toSeconds(mk.time), false);
              if (idx === null || idx < r.from - 1 || idx > r.to + 1) continue;
              const ii = m.itemIndexAtLogical(idx);
              const it = ii >= 0 ? m.items[ii] : null;
              const x = ts.indexToCoordinate(idx);
              const sz = size * (mk.size ?? 1);
              const hi = it && !it.whitespace ? (it.high ?? it.value) : mk.price, lo = it && !it.whitespace ? (it.low ?? it.value) : mk.price;
              let y: number;
              const key = `${idx}|${mk.position}`;
              const n = stack.get(key) || 0;
              stack.set(key, n + 1);
              const gap = sz * 0.5 + n * (sz + 4);
              if (mk.position === "aboveBar") y = ps.priceToCoordinate(hi) - sz / 2 - 4 - gap;
              else if (mk.position === "belowBar") y = ps.priceToCoordinate(lo) + sz / 2 + 4 + gap;
              else if (mk.price !== undefined) y = ps.priceToCoordinate(mk.price) + (mk.position === "atPriceTop" ? -sz / 2 : mk.position === "atPriceBottom" ? sz / 2 : 0);
              else y = ps.priceToCoordinate(it?.close ?? it?.value ?? 0);
              c.fillStyle = mk.color;
              c.beginPath();
              if (mk.shape === "circle") c.arc(x, y, sz / 2, 0, Math.PI * 2);
              else if (mk.shape === "square") c.rect(x - sz / 2, y - sz / 2, sz, sz);
              else {
                const up = mk.shape === "arrowUp", h = sz, w = sz;
                const dir = up ? 1 : -1;
                c.moveTo(x, y - dir * h / 2);
                c.lineTo(x + w / 2, y);
                c.lineTo(x + w / 6, y);
                c.lineTo(x + w / 6, y + dir * h / 2);
                c.lineTo(x - w / 6, y + dir * h / 2);
                c.lineTo(x - w / 6, y);
                c.lineTo(x - w / 2, y);
                c.closePath();
              }
              c.fill();
              if (mk.text) {
                c.font = makeFont(12, DEFAULT_FONT);
                c.textAlign = "center";
                c.textBaseline = mk.position === "belowBar" ? "top" : "bottom";
                c.fillText(mk.text, x, mk.position === "belowBar" ? y + sz / 2 + 2 : y - sz / 2 - 2);
              }
            }
          });
        },
      }),
    }];
  }
}

export type SeriesMarkersApi = {
  setMarkers(m: SeriesMarker<Time>[]): void; markers(): readonly SeriesMarker<Time>[]; detach(): void; getSeries(): SeriesApi; applyOptions(o: Record<string, any>): void;
};
export function createSeriesMarkers(series: SeriesApi, markers: SeriesMarker<Time>[] = [], options: Record<string, any> = {}): SeriesMarkersApi {
  const p = new MarkersPrimitive(markers.slice().sort((a, b) => toSeconds(a.time) - toSeconds(b.time)), { autoScale: true, zOrder: "normal", ...options });
  series.attachPrimitive(p);
  return {
    setMarkers: m => { p.markers = (m || []).slice().sort((a, b) => toSeconds(a.time) - toSeconds(b.time)); p.requestUpdate(); },
    markers: () => p.markers,
    detach: () => series.detachPrimitive(p),
    getSeries: () => series,
    applyOptions: o => { Object.assign(p.options, o); p.requestUpdate(); },
  };
}

type WatermarkLine = { text: string; color?: string; fontSize?: number; fontFamily?: string; fontStyle?: string; lineHeight?: number };
export function createTextWatermark(pane: PaneApi, options: { visible?: boolean; horzAlign?: "left" | "center" | "right"; vertAlign?: "top" | "center" | "bottom"; lines?: WatermarkLine[] }) {
  const o = { visible: true, horzAlign: "center", vertAlign: "center", lines: [] as WatermarkLine[], ...options };
  let update = () => {};
  const prim: ISeriesPrimitive = {
    attached: (p: any) => { update = p.requestUpdate; },
    paneViews: () => [{
      zOrder: () => "bottom",
      renderer: () => ({
        draw: (t: CanvasRenderingTarget2D) => t.useMediaCoordinateSpace(({ context: c, mediaSize }) => {
          if (!o.visible || !o.lines.length) return;
          const lines = o.lines.map(l => ({ ...l, size: l.fontSize ?? 48, lh: l.lineHeight ?? (l.fontSize ?? 48) * 1.2 }));
          const total = lines.reduce((s, l) => s + l.lh, 0);
          let y = o.vertAlign === "top" ? 0 : o.vertAlign === "bottom" ? mediaSize.height - total : (mediaSize.height - total) / 2;
          for (const l of lines) {
            c.font = makeFont(l.size, l.fontFamily || DEFAULT_FONT, l.fontStyle || "");
            c.fillStyle = l.color || "rgba(0, 0, 0, 0.5)";
            c.textBaseline = "middle";
            c.textAlign = o.horzAlign as CanvasTextAlign;
            const x = o.horzAlign === "left" ? 0 : o.horzAlign === "right" ? mediaSize.width : mediaSize.width / 2;
            c.fillText(l.text, x, y + l.lh / 2);
            y += l.lh;
          }
        }),
      }),
    }],
  };
  pane.attachPrimitive(prim);
  return {
    applyOptions: (x: Record<string, any>) => { Object.assign(o, x); update(); },
    detach: () => pane.detachPrimitive(prim),
  };
}
