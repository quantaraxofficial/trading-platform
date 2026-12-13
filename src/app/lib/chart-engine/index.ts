// VelorisCharts's own chart engine (in place of lightweight-charts): the same API, our own code.
export * from "./types";
export { createChart } from "./chart";
export type { ChartApi, PaneApi, TimeScaleApi, PriceScaleApi } from "./chart";
export type { SeriesApi } from "./series";
export { createSeriesMarkers, createTextWatermark } from "./plugins";
import type { SeriesDefinition } from "./types";

// Series types, passed to chart.addSeries(…)
export const CandlestickSeries: SeriesDefinition<"Candlestick"> = { type: "Candlestick", defaults: {} };
export const BarSeries: SeriesDefinition<"Bar"> = { type: "Bar", defaults: {} };
export const LineSeries: SeriesDefinition<"Line"> = { type: "Line", defaults: {} };
export const AreaSeries: SeriesDefinition<"Area"> = { type: "Area", defaults: {} };
export const BaselineSeries: SeriesDefinition<"Baseline"> = { type: "Baseline", defaults: {} };
export const HistogramSeries: SeriesDefinition<"Histogram"> = { type: "Histogram", defaults: {} };

export const version = () => "tradepilot-1.0";
export const isUTCTimestamp = (t: unknown): t is number => typeof t === "number";
export const isBusinessDay = (t: unknown): t is { year: number; month: number; day: number } => !!t && typeof t === "object" && "year" in (t as any);
