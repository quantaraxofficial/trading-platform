import { pointerStyle, POINTER_DEFAULTS } from "../lib/pointerStyle";
// The chart's cursor for the selected cursor mode / tool (left toolbar), shared by the chart
// panes and the drawing layer above them so both show the same one. Crosshair visibility
// goes with it: TradingView hides its crosshair lines in the Arrow, Eraser and Demonstration modes.
// The crosshair pointer as an image, not the system 'crosshair': Chrome leaves the system
// crosshair out of a shared tab's video (Google Meet "share this tab"), so viewers saw no
// pointer over the chart, while an image pointer is drawn into it. Drawn like the system one:
// a thin dark cross with a light edge so it shows on light and dark charts.
export const CROSSHAIR_CURSOR = `url('data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="21" height="21" shape-rendering="crispEdges">'
  + '<path d="M10.5 0v21M0 10.5h21" stroke="#ffffff" stroke-width="3"/>'
  + '<path d="M10.5 0v21M0 10.5h21" stroke="#000000" stroke-width="1"/></svg>',
)}') 10 10, crosshair`;

const demoCursor = (opacity: number, color = '#F23645', size = 40) => {
  const r = size / 2;
  return `url('data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">`
    + `<circle cx="${r}" cy="${r}" r="${r - 2}" fill="${color}" fill-opacity="${opacity}"/>`
    + `<path d="M${r} ${r - 6}v12M${r - 6} ${r}h12" stroke="#ffffff" stroke-width="3" shape-rendering="crispEdges"/>`
    + `<path d="M${r} ${r - 6}v12M${r - 6} ${r}h12" stroke="#000000" stroke-width="1" shape-rendering="crispEdges"/></svg>`,
  )}') ${Math.round(r)} ${Math.round(r)}, crosshair`;
};
// TradingView's spot: a quarter opaque; after an Alt + click, darker (about 0.42) until the mouse moves
export const DEMO_CURSOR = demoCursor(0.25);
export const DEMO_CURSOR_PRESSED = demoCursor(0.42);
// …as Tool settings → Cursors has it (lib/pointerStyle)
export function demoCursorNow(pressed = false) {
  const p = pointerStyle.get();
  const size = Math.max(16, Math.min(80, Math.round(p.demoSize + 4)));
  // the spot itself is drawn on the page (ChartContainer), so screenshots show it: the cursor is only its cross
  void pressed;
  return demoCursor(0, p.demoColor || '#F23645', size);
}
const crossCursor = (size: number, color: string) => {
  const n = Math.max(11, Math.min(61, Math.round(size) | 1)), c = n / 2;
  return `url('data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}" shape-rendering="crispEdges">`
    + `<path d="M${c} 0v${n}M0 ${c}h${n}" stroke="#ffffff" stroke-width="3"/>`
    + `<path d="M${c} 0v${n}M0 ${c}h${n}" stroke="${color || '#000000'}" stroke-width="1"/></svg>`,
  )}') ${Math.floor(c)} ${Math.floor(c)}, crosshair`;
};
// A big arrow (Tool settings → Cursors → Arrow: Large)
const LARGE_ARROW = `url('data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path d="M3 2 L3 26 L9.5 20 L14 30 L18 28 L13.5 18.5 L22 18.5 Z" fill="#000" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>',
)}') 3 2, default`;

export function chartModeCursor(activeTool: string | null, theme: string): { cursor: string; crosshairMode: number } {
  const ink = theme === 'dark' ? '#d1d4dc' : '#131722';
  const ps = pointerStyle.get();
  const changed = (k: keyof typeof POINTER_DEFAULTS) => ps[k] !== POINTER_DEFAULTS[k];
  const svg = (body: string, attrs = `fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`) =>
    `url('data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" ${attrs}>${body}</svg>`)}')`;
  switch (activeTool) {
    case 'arrow_cursor':
      if (ps.arrowStyle === 'custom' && ps.arrowImage) {
        const h = ps.arrowHotspot === 'centre' ? Math.floor(ps.arrowSize / 2) : 0;
        return { cursor: `url('${ps.arrowImage}') ${h} ${h}, default`, crosshairMode: 2 };
      }
      return { cursor: ps.arrowStyle === 'hand' ? 'pointer' : ps.arrowStyle === 'large' ? LARGE_ARROW : 'default', crosshairMode: 2 };
    case 'eraser':
      if (ps.eraserSize === 'large') return { cursor: `${svg('<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>').replace('width%3D%2224%22%20height%3D%2224%22', 'width%3D%2236%22%20height%3D%2236%22')} 0 36, auto`, crosshairMode: 2 };
      return { cursor: `${svg('<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>')} 0 24, auto`, crosshairMode: 2 };
    case 'magic':
      return { cursor: `${svg('<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72Z"/><path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/>')} 0 0, auto`, crosshairMode: 0 };
    case 'demonstration':
      // TradingView's: a translucent red spot with the pointer (a small cross) at its centre; the
      // crosshair lines show as in the Cross mode (as TradingView Desktop draws them); Alt + click
      // darkens the spot (ChartContainer)
      return { cursor: demoCursorNow(), crosshairMode: ps.demoLines ? 0 : 2 };
    case 'dot':
      return { cursor: `${svg(`<circle cx="12" cy="12" r="${Math.max(1, Math.min(10, ps.dotSize / 2))}"/>`, `fill="${ps.dotColor || ink}"`)} 12 12, crosshair`, crosshairMode: 0 };
    case 'zoom_in':
      return { cursor: 'zoom-in', crosshairMode: 0 };
    case 'cross':
    default:
      return { cursor: changed('crossSize') || changed('crossColor') ? crossCursor(ps.crossSize, ps.crossColor) : CROSSHAIR_CURSOR, crosshairMode: 0 };
  }
}
