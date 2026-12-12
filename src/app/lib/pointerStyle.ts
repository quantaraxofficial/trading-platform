// The pointer tools' own styles (left toolbar → Tool settings → Cursors): what TradingView doesn't
// let you change. Cross: its size and colour; Dot: its size and colour; Arrow: an arrow, a big
// arrow or a hand; Demonstration: the spot (colour, size, how strong), its crosshair lines, and the
// Alt + drag highlighter (colour, width, how strong, how long it stays); Eraser: its size.
// Read by chartCursor (the cursors) and ChartContainer (the highlighter); follows the account like
// the other tv: settings.

import { makeStore } from "../trading/settings";

export type PointerStyle = {
  crossSize: number;          // px, the pointer's arms
  crossColor: string;         // "" = TradingView's (black with a white edge)
  dotSize: number;            // px across
  dotColor: string;           // "" = the theme's ink
  arrowStyle: "arrow" | "large" | "hand" | "custom";
  arrowImage: string;         // custom: the uploaded picture, a PNG data URL already at arrowSize
  arrowSize: number;          // custom: px across (browsers take up to 128; 32 is the usual cursor)
  arrowHotspot: "tip" | "centre";   // custom: where it clicks: the top-left corner or the middle
  demoColor: string;
  demoSize: number;           // px across
  demoOpacity: number;        // 0..1
  demoLines: boolean;         // the crosshair lines through the spot
  inkColor: string;
  inkWidth: number;           // px
  inkOpacity: number;         // 0..1
  inkSeconds: number;         // how long a stroke stays after the release (then fades)
  eraserSize: "normal" | "large";
};

export const POINTER_DEFAULTS: PointerStyle = {
  crossSize: 21, crossColor: "",
  dotSize: 4, dotColor: "",
  arrowStyle: "arrow", arrowImage: "", arrowSize: 32, arrowHotspot: "tip",
  demoColor: "#F77C80", demoSize: 36, demoOpacity: 0.45, demoLines: true,
  inkColor: "#F23645", inkWidth: 28, inkOpacity: 0.2, inkSeconds: 4,
  eraserSize: "normal",
};

export const pointerStyle = makeStore<PointerStyle>("tv:pointerStyle2", POINTER_DEFAULTS);
