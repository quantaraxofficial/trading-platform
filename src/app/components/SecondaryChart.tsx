"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { createChart, CandlestickSeries, HistogramSeries, LineSeries, BarSeries, AreaSeries, BaselineSeries, ColorType, type IChartApi, type ISeriesApi } from "@/app/lib/chart-engine";
import { fetchStockData, legendIntervalLabel, remapDrawingPoints } from "./ChartContainer";
import DrawingLayer from "./drawing/DrawingLayer";
import { useDrawing } from "./drawing/core/DrawingContext";
import { chartSettings } from "../lib/chartSettings";
import { applyScaleSide, paneGeometry, sideOfPlacement } from "../lib/priceScaleSide";
import { volumeHistogram } from "../utils/volume";
import { detectPrecision } from "../utils/pricePrecision";
import { attachLayoutSync } from "../lib/layoutSync";
import { useSymbolInfo } from "../utils/symbolInfo";
import { StyleLayer, styleBars, overlayKind, overlayOptions, overlayPoint, labelColor, styleOf } from "./chartPrimitives/ChartStyles";
import { DRAWN_TYPES, BRICK_TYPES, type ChartType } from "../lib/chartType";
import { buildBricks } from "../lib/bricks";
import { quietChartUpdates } from "./drawing/core/chartFrame";
import { mainScaleSide } from "../lib/priceScaleSide";

// seconds in an interval ("15min", "1h", "1day"…)
const intervalSeconds = (iv: string) => { const m = /^(\d+)(min|h|day|week|month)$/.exec(iv); if (!m) return 60; return +m[1] * ({ min: 60, h: 3600, day: 86400, week: 604800, month: 2592000 } as any)[m[2]]; };

// A chart in a multi-chart layout that isn't the active one: its own symbol and interval, candles
// and volume, legend, pan / zoom and the layout's sync. Clicking it makes it the active chart
// (which then gets the full toolbar, drawings, indicators and trading). Drawings are synced in the
// layout: a chart showing the active chart's symbol shows its drawings too (read-only here).

type Bar = { time: number; open: number; high: number; low: number; close: number; volume?: number };

// The last bars fetched per symbol and timeframe (a few), for drawing a pane at once
const BAR_CACHE = new Map<string, Bar[]>();
function remember(key: string, bars: Bar[]) {
  BAR_CACHE.delete(key);
  BAR_CACHE.set(key, bars);
  while (BAR_CACHE.size > 12) BAR_CACHE.delete(BAR_CACHE.keys().next().value as string);
}

export default function SecondaryChart({ index, symbol, intervalLabel, interval, theme, onActivate, showVolume = false, chartType = "candle" }: {
  index: number; symbol: string; interval: string; intervalLabel: string; theme: string; onActivate: (index: number) => void; showVolume?: boolean;
  chartType?: ChartType;   // this chart's own type (each chart of a layout keeps its own, as on TradingView)
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const barsRef = useRef<Bar[]>([]);          // the bars shown (built ones for Renko etc.)
  const rawRef = useRef<Bar[]>([]);           // the time bars
  const volumeRef = useRef<any>(null);
  const layerRef = useRef<StyleLayer | null>(null);
  const overlayRef = useRef<{ kind: string; api: any; baseLine?: any } | null>(null);
  const [rawVersion, setRawVersion] = useState(0);
  const seriesStyles = chartSettings.useValue().series;
  const [hover, setHover] = useState<Bar | null>(null);
  const [last, setLast] = useState<Bar | null>(null);
  const [prec, setPrec] = useState(2);
  const [status, setStatus] = useState<"loading" | "ready" | "empty">("loading");
  const info = useSymbolInfo(symbol);
  const [api, setApi] = useState<{ chart: IChartApi; series: ISeriesApi<"Candlestick"> } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [barsVersion, setBarsVersion] = useState(0);
  const settings = chartSettings.useValue();
  const side = sideOfPlacement(settings.scalesPlacement);
  const { drawings, symbol: drawingSymbol } = useDrawing();
  // The layout's replay: its current time (the active chart's replay bar, or the live replay's
  // clock); this chart then shows its candles only up to it, as on TradingView. null: no replay
  const replayCut = () => { const w = window as any; return w.__replayLive && typeof w.__replayNow === "number" && w.__replayCutTime != null ? w.__replayNow : (w.__replayCutTime ?? null); };
  const [cut, setCut] = useState<number | null>(() => (typeof window === "undefined" ? null : replayCut()));
  useEffect(() => {
    const read = () => setCut(c => { const n = replayCut(); return n === c ? c : n; });
    window.addEventListener("tv:replay-cut", read);
    const t = setInterval(read, 1000);   // (a live replay's clock moves without the event)
    return () => { window.removeEventListener("tv:replay-cut", read); clearInterval(t); };
  }, []);
  const fullRef = useRef<Bar[]>([]);
  const showRef = useRef<((data: Bar[]) => void) | null>(null);         // all the bars fetched (the replay shows a part of them)
  const historyFor = useRef<string>("");      // the replay date whose history was fetched
  useEffect(() => {
    try { api?.series.priceScale().applyOptions({ scaleMargins: { top: settings.marginTop / 100, bottom: settings.marginBottom / 100 } }); } catch { /* chart removed */ }
  }, [api, settings.marginTop, settings.marginBottom]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const dark = theme === "dark";
    const colors = (window as any).__chartColors || {};
    const canvas = colors.canvas || {};
    const candle = colors.candle || {};
    const chart = createChart(el, {
      layout: { background: { type: ColorType.Solid, color: canvas.background || (dark ? "#0f0f0f" : "#ffffff") }, textColor: canvas.text || (dark ? "#dbdbdb" : "#131722"), attributionLogo: false },
      grid: { vertLines: { color: canvas.gridVert || (dark ? "#1a1a1a" : "#f0f3fa") }, horzLines: { color: canvas.gridHorz || (dark ? "#1a1a1a" : "#f0f3fa") } },
      width: el.clientWidth, height: el.clientHeight,
      timeScale: { timeVisible: true, secondsVisible: false, borderColor: canvas.lines || (dark ? "#2e2e2e" : "#e0e3eb") },
      rightPriceScale: { borderColor: canvas.lines || (dark ? "#2e2e2e" : "#e0e3eb") },
      crosshair: { mode: 0 },
    });
    const series = chart.addSeries(CandlestickSeries, {
      upColor: candle.upColor || "#089981", downColor: candle.downColor || "#f23645",
      borderUpColor: candle.borderUpColor || candle.upColor || "#089981", borderDownColor: candle.borderDownColor || candle.downColor || "#f23645",
      wickUpColor: candle.wickUpColor || candle.upColor || "#089981", wickDownColor: candle.wickDownColor || candle.downColor || "#f23645",
    });
    // the price margins of Settings → Canvas, as the full chart has them (or a pane switch would
    // stretch the candles vertically when the full chart takes the pane over)
    const st = chartSettings.get();
    series.priceScale().applyOptions({ scaleMargins: { top: st.marginTop / 100, bottom: st.marginBottom / 100 } });
    // Volume (when the Volume indicator is on), as the main chart draws it: an overlay in the bottom fifth
    const volume = showVolume ? chart.addSeries(HistogramSeries, { priceScaleId: "", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false }) : null;
    volume?.priceScale().applyOptions({ scaleMargins: { top: 0.75, bottom: 0 } });   // the bottom quarter, as on TradingView
    volumeRef.current = volume;
    const layer = new StyleLayer(() => barsRef.current as any, () => undefined);
    series.attachPrimitive(layer as any);
    layerRef.current = layer;
    overlayRef.current = null;
    let alive = true;
    const key = `${symbol}|${interval}`;
    const show = (data: Bar[]) => {
      const all = [...data].sort((a, b) => a.time - b.time).filter((b, i, a) => i === 0 || b.time !== a[i - 1].time);
      fullRef.current = all;
      const c = replayCut();
      const bars = c != null ? all.filter(b => b.time <= c) : all;
      rawRef.current = bars;
      barsRef.current = bars;
      if (!bars.length) { setStatus(all.length ? "ready" : "empty"); return; }
      const p = detectPrecision(bars, symbol);
      setPrec(p);
      series.applyOptions({ priceFormat: { type: "price", precision: p, minMove: Math.pow(10, -p) } });
      setStatus("ready");
      setRawVersion(v => v + 1);   // drawn per the chart type below
      // the view this pane had (or the full chart's, when this pane was the active one)
      const v = (window as any).__paneViews?.[index >= 100 ? index - 100 : index];
      if (v) setTimeout(() => { if (alive) { try { const n = barsRef.current.length; chart.timeScale().setVisibleLogicalRange({ from: n - 1 - v.fromEnd, to: n - 1 - v.toEnd }); } catch { /* no chart */ } } }, 30);
    };
    // Bars already here (the full chart's own, when this pane was the active one a moment ago, or
    // a recent fetch) are drawn at once, so switching the active chart doesn't blank this pane;
    // the fetch then brings it up to date
    const w = window as any;
    const ready = w.__chartDataKey === key && Array.isArray(w.__chartFullData) && w.__chartFullData.length ? w.__chartFullData.slice() : BAR_CACHE.get(key);
    if (ready?.length) show(ready); else setStatus("loading");
    fetchStockData(symbol, interval).then((data: Bar[]) => {
      if (!alive) return;
      if (data?.length) remember(key, data);
      if (data?.length || !ready?.length) show(data || []);
    }).catch(() => { if (alive && !ready?.length) setStatus("empty"); });
    chart.subscribeCrosshairMove((param: any) => {
      const d = param?.seriesData?.get?.(series);
      setHover(d && typeof d.open === "number" ? d : null);
    });
    showRef.current = show;
    historyFor.current = "";
    const detach = attachLayoutSync(chart, series, () => barsRef.current, `cell-${index}`);
    // read-only, for checks (like window.__chartInstance)
    const reg = ((window as any).__secondaryCharts ||= {});
    reg[index] = { chart, series, bars: () => barsRef.current.length };
    const ro = new ResizeObserver(() => { chart.applyOptions({ width: el.clientWidth, height: el.clientHeight }); setSize({ width: el.clientWidth, height: el.clientHeight }); });
    ro.observe(el);
    setApi({ chart, series });
    // (removed a tick later: the drawings shown on it unsubscribe from it in their own cleanups,
    // which React runs after this one)
    return () => { alive = false; detach(); ro.disconnect(); setApi(null); if (reg[index]?.chart === chart) delete reg[index]; setTimeout(() => chart.remove(), 0); };
  }, [symbol, interval, theme, index, showVolume]);

  // The replay moved (or started / ended): the bars up to its time, fetched around it when the
  // live bars don't reach back that far, and the view on its last bar
  useEffect(() => {
    if (!api) return;
    const all = fullRef.current;
    if (cut == null) {
      if (rawRef.current.length !== all.length && all.length) showRef.current?.(all);
      return;
    }
    const iv = intervalSeconds(interval);
    const covered = all.length && all[0].time <= cut - 300 * iv;
    const day = new Date(Math.min(Date.now(), (cut + 2500 * iv) * 1000)).toISOString().slice(0, 10);
    if (!covered && historyFor.current !== day) {
      historyFor.current = day;
      fetchStockData(symbol, interval, day).then((data: Bar[]) => { if (data?.length) { showRef.current?.([...all, ...data]); try { api.chart.timeScale().scrollToRealTime(); } catch { /* removed */ } } }).catch(() => {});
    }
    const before = rawRef.current.length;
    const bars = all.filter(b => b.time <= cut);
    if (bars.length === before && rawRef.current[before - 1]?.time === bars[bars.length - 1]?.time) return;
    const jumped = Math.abs(bars.length - before) > 50;
    rawRef.current = bars;
    if (bars.length) setStatus("ready");
    setRawVersion(v => v + 1);
    if (jumped) setTimeout(() => { try { api.chart.timeScale().scrollToRealTime(); } catch { /* removed */ } }, 30);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, cut]);

  // This chart's type, drawn as the active chart draws it (chartPrimitives/ChartStyles): the bars
  // reshaped or built, an extra series where the type needs one, the style layer
  const styleKey = JSON.stringify(styleOf(seriesStyles, chartType));
  useEffect(() => quietChartUpdates(() => {
    if (!api || !rawRef.current.length) return;
    const { chart, series } = api;
    const type = DRAWN_TYPES.has(chartType) ? chartType : "candle";
    const st = styleOf(seriesStyles, type);
    const raw = rawRef.current;
    const last = raw[raw.length - 1];
    const lastOpen = Date.now() / 1000 < last.time + intervalSeconds(interval);
    const shown: Bar[] = BRICK_TYPES.has(type) ? buildBricks(type, raw, Math.pow(10, -prec), st, lastOpen) : raw;
    barsRef.current = shown;
    series.setData(styleBars(type, st, shown) as any);
    volumeRef.current?.setData(volumeHistogram(shown, "rgba(8, 153, 129, 0.5)", "rgba(242, 54, 69, 0.5)") as any);
    // the extra series
    const kind = overlayKind(type, st);
    if (overlayRef.current && overlayRef.current.kind !== kind) { try { chart.removeSeries(overlayRef.current.api); } catch { /* gone */ } overlayRef.current = null; }
    if (kind && !overlayRef.current) {
      const Ctor: any = kind === "bar" ? BarSeries : kind === "area" ? AreaSeries : kind === "baseline" ? BaselineSeries : LineSeries;
      overlayRef.current = { kind, api: chart.addSeries(Ctor, { priceScaleId: mainScaleSide(chart), priceFormat: series.options().priceFormat } as any) };
    }
    const o = overlayRef.current;
    if (o) {
      o.api.applyOptions(overlayOptions(type, st));
      o.api.setData(shown.map((b, i) => overlayPoint(type, st, b, i > 0 ? shown[i - 1] : null)));
      if (kind === "label") o.api.applyOptions({ color: labelColor(type, st, shown[shown.length - 1], shown[shown.length - 2]) });
    }
    const clear = "transparent";
    const candle = ((window as any).__chartColors || {}).candle || {};
    if (o && type !== "ha") series.applyOptions({ upColor: clear, downColor: clear, borderUpColor: clear, borderDownColor: clear, wickUpColor: clear, wickDownColor: clear, lastValueVisible: false, priceLineVisible: false });
    else series.applyOptions({
      upColor: candle.upColor || "#089981", downColor: candle.downColor || "#f23645",
      borderUpColor: candle.borderUpColor || candle.upColor || "#089981", borderDownColor: candle.borderDownColor || candle.downColor || "#f23645",
      wickUpColor: candle.wickUpColor || candle.upColor || "#089981", wickDownColor: candle.wickDownColor || candle.downColor || "#f23645",
      lastValueVisible: !o, priceLineVisible: !o,
    });
    layerRef.current?.setType(type, st);
    setLast(shown[shown.length - 1] || null);
    setBarsVersion(v => v + 1);
    // Baseline: the base level at its percentage of the visible prices
    if (type !== "baseline" || !o) return;
    let raf = 0;
    const place = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const vr = series.priceScale().getVisibleRange?.() ?? null;
        if (!vr) return;
        const base = vr.from + (vr.to - vr.from) * ((st.level ?? 50) / 100);
        o.api.applyOptions({ baseValue: { type: "price", price: base } });
        if (o.baseLine) o.api.removePriceLine(o.baseLine);
        o.baseLine = o.api.createPriceLine({ price: base, color: "#8C8C8C", lineWidth: 1, lineStyle: 2, axisLabelVisible: false });
      });
    };
    place();
    chart.timeScale().subscribeVisibleLogicalRangeChange(place);
    return () => { cancelAnimationFrame(raf); try { chart.timeScale().unsubscribeVisibleLogicalRangeChange(place); } catch { /* removed */ } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [api, chartType, styleKey, rawVersion, prec]);

  // The price scale's side follows Scales placement, as on the active chart
  const [, setLaidOut] = useState(0);
  useEffect(() => {
    if (!api) return;
    applyScaleSide(api.chart, side);
    const raf = requestAnimationFrame(() => setLaidOut(n => n + 1));
    return () => cancelAnimationFrame(raf);
  }, [api, side]);
  const leftScaleW = side === "left" && api ? paneGeometry(api.chart).scaleW : 0;

  // The active chart's drawings, when this chart shows the same symbol — placed by their times on
  // this chart's own bars (its interval may differ)
  const mirrored = useMemo(() => {
    if (symbol !== drawingSymbol || !drawings.length || !barsRef.current.length) return null;
    return remapDrawingPoints(drawings, barsRef.current, symbol, (window as any).__chartFullData || []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawings, drawingSymbol, symbol, barsVersion]);

  const bar = hover || last;
  const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: prec, maximumFractionDigits: prec });
  const up = bar ? bar.close >= bar.open : true;
  const valColor = up ? "#089981" : "#f23645";
  const ink = theme === "dark" ? "#d1d4dc" : "#131722";
  return (
    // Made active once the click is over (this chart is replaced by the full one then; doing it on
    // mousedown removed it while lightweight-charts was still handling that mousedown)
    <div onClickCapture={() => setTimeout(() => onActivate(index), 0)} style={{ position: "absolute", inset: 0 }} data-secondary-chart={index}>
      <div ref={boxRef} style={{ position: "absolute", inset: 0 }} />
      {api && mirrored && size.width > 0 && (
        <DrawingLayer chart={api.chart} series={api.series} width={size.width} height={size.height} theme={theme}
          readOnly drawingsOverride={mirrored} barsOf={() => barsRef.current} />
      )}
      <div style={{ position: "absolute", left: 10 + leftScaleW, top: 6, zIndex: 11, display: "flex", gap: 8, alignItems: "baseline", fontSize: 13, color: ink, pointerEvents: "none", whiteSpace: "nowrap" }}>
        <span style={{ fontWeight: 600 }}>{info.description || symbol}</span>
        <span>· {legendIntervalLabel(interval)}{info.exchange ? ` · ${info.exchange}` : ""}</span>
        {bar && (
          <span style={{ fontSize: 12 }}>
            O<span style={{ color: valColor }}>{fmt(bar.open)}</span> H<span style={{ color: valColor }}>{fmt(bar.high)}</span>{" "}
            L<span style={{ color: valColor }}>{fmt(bar.low)}</span> C<span style={{ color: valColor }}>{fmt(bar.close)}</span>
          </span>
        )}
      </div>
      {status !== "ready" && (
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--tv-color-text-muted)", fontSize: 13, pointerEvents: "none" }}>
          {status === "loading" ? "Loading…" : "No data"}
        </div>
      )}
    </div>
  );
}
