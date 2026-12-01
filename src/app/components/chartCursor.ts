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

export const DEMO_CURSOR = `url('data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40">'
  + '<circle cx="20" cy="20" r="18" fill="#F23645" fill-opacity="0.28"/>'
  + '<path d="M20 14v12M14 20h12" stroke="#ffffff" stroke-width="3" shape-rendering="crispEdges"/>'
  + '<path d="M20 14v12M14 20h12" stroke="#000000" stroke-width="1" shape-rendering="crispEdges"/></svg>',
)}') 20 20, crosshair`;

export function chartModeCursor(activeTool: string | null, theme: string): { cursor: string; crosshairMode: number } {
  const ink = theme === 'dark' ? '#d1d4dc' : '#131722';
  const svg = (body: string, attrs = `fill="none" stroke="${ink}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`) =>
    `url('data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" ${attrs}>${body}</svg>`)}')`;
  switch (activeTool) {
    case 'arrow_cursor':
      return { cursor: 'default', crosshairMode: 2 };
    case 'eraser':
      return { cursor: `${svg('<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/>')} 0 24, auto`, crosshairMode: 2 };
    case 'magic':
      return { cursor: `${svg('<path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72Z"/><path d="m14 7 3 3"/><path d="M5 6v4"/><path d="M19 14v4"/><path d="M10 2v2"/><path d="M7 8H3"/><path d="M21 16h-4"/><path d="M11 3H9"/>')} 0 0, auto`, crosshairMode: 0 };
    case 'demonstration':
      // TradingView's: a translucent red spot with the pointer (a small cross) at its centre; the
      // crosshair lines show while Alt is held (ChartContainer)
      return { cursor: DEMO_CURSOR, crosshairMode: 2 };
    case 'dot':
      return { cursor: `${svg('<circle cx="12" cy="12" r="2"/>', `fill="${ink}"`)} 12 12, crosshair`, crosshairMode: 0 };
    case 'zoom_in':
      return { cursor: 'zoom-in', crosshairMode: 0 };
    case 'cross':
    default:
      return { cursor: CROSSHAIR_CURSOR, crosshairMode: 0 };
  }
}
