// VelorisCharts's own chart engine — public types and enums. The shapes follow the API the app was
// written against (lightweight-charts v5), so the app's code runs on this engine unchanged.

export type UTCTimestamp = number & { readonly __utc?: true };
export type BusinessDay = { year: number; month: number; day: number };
export type Time = UTCTimestamp | BusinessDay | string;
export type Logical = number & { readonly __logical?: true };
export type Coordinate = number & { readonly __coordinate?: true };
export type Range<T> = { from: T; to: T };
export type LogicalRange = Range<Logical>;
export type IRange<T> = Range<T>;

export const ColorType = { Solid: "solid", VerticalGradient: "gradient" } as const;
export type ColorType = typeof ColorType[keyof typeof ColorType];
export enum LineStyle { Solid = 0, Dotted = 1, Dashed = 2, LargeDashed = 3, SparseDotted = 4 }
export enum LineType { Simple = 0, WithSteps = 1, Curved = 2 }
export enum CrosshairMode { Normal = 0, Magnet = 1, Hidden = 2, MagnetOHLC = 3 }
export enum PriceScaleMode { Normal = 0, Logarithmic = 1, Percentage = 2, IndexedTo100 = 3 }
export enum TickMarkType { Year = 0, Month = 1, DayOfMonth = 2, Time = 3, TimeWithSeconds = 4 }
export enum MismatchDirection { NearestLeft = -1, None = 0, NearestRight = 1 }
export enum LastPriceAnimationMode { Disabled = 0, Continuous = 1, OnDataUpdate = 2 }
export enum PriceLineSource { LastBar = 0, LastVisible = 1 }
export enum TrackingModeExitMode { OnTouchEnd = 0, OnNextTap = 1 }

export type SeriesType = "Candlestick" | "Bar" | "Line" | "Area" | "Baseline" | "Histogram" | "Custom";
export type SeriesDefinition<T extends SeriesType = SeriesType> = { readonly type: T; readonly defaults: Record<string, any> };

export type MouseEventParams = {
  time?: Time;
  logical?: Logical;
  point?: { x: Coordinate; y: Coordinate };
  paneIndex?: number;
  seriesData: Map<any, any>;
  hoveredSeries?: any;
  hoveredObjectId?: unknown;
  sourceEvent?: { clientX: number; clientY: number; pageX: number; pageY: number; screenX: number; screenY: number; localX: number; localY: number; ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean };
};
export type MouseEventHandler = (param: MouseEventParams) => void;

export type AutoscaleInfo = { priceRange: { minValue: number; maxValue: number } | null; margins?: { above: number; below: number } } | null;

// The canvas a plugin draws on (the shape lightweight-charts' plugins get, from fancy-canvas)
export type MediaScope = { context: CanvasRenderingContext2D; mediaSize: { width: number; height: number } };
export type BitmapScope = {
  context: CanvasRenderingContext2D; mediaSize: { width: number; height: number }; bitmapSize: { width: number; height: number };
  horizontalPixelRatio: number; verticalPixelRatio: number;
};
export interface CanvasRenderingTarget2D {
  useMediaCoordinateSpace<T>(f: (scope: MediaScope) => T): T;
  useBitmapCoordinateSpace<T>(f: (scope: BitmapScope) => T): T;
}
export interface IPrimitivePaneRenderer { draw(target: CanvasRenderingTarget2D, utils?: any): void; drawBackground?(target: CanvasRenderingTarget2D, utils?: any): void }
export type PrimitivePaneViewZOrder = "bottom" | "normal" | "top";
export interface IPrimitivePaneView { renderer(): IPrimitivePaneRenderer | null; zOrder?(): PrimitivePaneViewZOrder }
export interface ISeriesPrimitiveAxisView { coordinate(): number; text(): string; textColor(): string; backColor(): string; visible?(): boolean; tickVisible?(): boolean; fixedCoordinate?(): number | undefined }
export type PrimitiveHoveredItem = { cursorStyle?: string; externalId: string; zOrder: PrimitivePaneViewZOrder; isBackground?: boolean };
export interface ISeriesPrimitive<HorzScaleItem = Time> {
  updateAllViews?(): void;
  priceAxisViews?(): readonly ISeriesPrimitiveAxisView[];
  timeAxisViews?(): readonly ISeriesPrimitiveAxisView[];
  paneViews?(): readonly IPrimitivePaneView[];
  priceAxisPaneViews?(): readonly IPrimitivePaneView[];
  timeAxisPaneViews?(): readonly IPrimitivePaneView[];
  autoscaleInfo?(startTimePoint: Logical, endTimePoint: Logical): AutoscaleInfo;
  attached?(param: SeriesAttachedParameter<HorzScaleItem>): void;
  detached?(): void;
  hitTest?(x: number, y: number): PrimitiveHoveredItem | null;
}
export type IPanePrimitive<T = Time> = ISeriesPrimitive<T>;
export type SeriesAttachedParameter<HorzScaleItem = Time> = { chart: any; series: any; requestUpdate: () => void; horzScaleBehavior?: any };
export type PaneAttachedParameter<HorzScaleItem = Time> = { chart: any; requestUpdate: () => void };

export type SeriesMarker<T = Time> = {
  time: T; position: "aboveBar" | "belowBar" | "inBar" | "atPriceTop" | "atPriceBottom" | "atPriceMiddle";
  shape: "circle" | "square" | "arrowUp" | "arrowDown"; color: string; id?: string; text?: string; size?: number; price?: number;
};

// Anything the app imports by name as a type; kept loose on purpose
export type IChartApi = import("./chart").ChartApi;
export type ISeriesApi<T extends SeriesType = SeriesType, H = Time, D = any, O = any, P = any> = import("./series").SeriesApi;
export type IPaneApi<T = Time> = import("./chart").PaneApi;
export type ITimeScaleApi<T = Time> = import("./chart").TimeScaleApi;
export type IPriceScaleApi = import("./chart").PriceScaleApi;
export type IPriceLine = import("./series").PriceLine;
export type ISeriesMarkersPluginApi<T = Time> = import("./plugins").SeriesMarkersApi;
export type CandlestickData<T = Time> = { time: T; open: number; high: number; low: number; close: number; color?: string; borderColor?: string; wickColor?: string; customValues?: Record<string, unknown> };
export type BarData<T = Time> = CandlestickData<T>;
export type OhlcData<T = Time> = CandlestickData<T>;
export type LineData<T = Time> = { time: T; value: number; color?: string; customValues?: Record<string, unknown> };
export type SingleValueData<T = Time> = LineData<T>;
export type HistogramData<T = Time> = LineData<T>;
export type AreaData<T = Time> = LineData<T> & { lineColor?: string; topColor?: string; bottomColor?: string };
export type BaselineData<T = Time> = LineData<T> & { topLineColor?: string; topFillColor1?: string; topFillColor2?: string; bottomLineColor?: string; bottomFillColor1?: string; bottomFillColor2?: string };
export type WhitespaceData<T = Time> = { time: T; customValues?: Record<string, unknown> };
export type SeriesDataItemTypeMap<T = Time> = any;
export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };
export type ChartOptions = Record<string, any>;
export type DeepPartialChartOptions = Record<string, any>;
export type SeriesOptionsMap = Record<string, any>;
export type SeriesPartialOptionsMap = Record<string, any>;
export type CandlestickSeriesOptions = Record<string, any>;
export type LineSeriesOptions = Record<string, any>;
export type LineWidth = number;
export type PriceFormat = { type: "price" | "volume" | "percent" | "custom"; precision?: number; minMove?: number; formatter?: (p: number) => string; tickmarksFormatter?: (p: number[]) => string[]; base?: number };
export type PriceFormatterFn = (price: number) => string;
export type TickMarkFormatter = (time: Time, tickMarkType: TickMarkType, locale: string) => string | null;
export type HorzAlign = "left" | "center" | "right";
export type VertAlign = "top" | "center" | "bottom";
export type CreatePriceLineOptions = Record<string, any>;
export type PriceLineOptions = Record<string, any>;
export type BarPrice = number;
export type Point = { x: Coordinate; y: Coordinate };
export type ISeriesPrimitivePaneView = IPrimitivePaneView;
export type ISeriesPrimitivePaneRenderer = IPrimitivePaneRenderer;
export type IPanePrimitivePaneView = IPrimitivePaneView;
export type ITimeScalePrimitive = ISeriesPrimitive;
export type ISeriesPrimitiveBase<T = any> = ISeriesPrimitive;
export type DataChangedScope = "full" | "update";
export type Background = { type: ColorType; color?: string; topColor?: string; bottomColor?: string };
