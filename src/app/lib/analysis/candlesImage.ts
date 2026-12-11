// Candles read from a chart screenshot (any site, any colours: green / red, black / white, hollow /
// filled). Pure: pixels in, candles (in the picture's pixel rows) out.
//  1. the background: the commonest colour; "ink" is anything clearly different from it
//  2. the plot: grid lines (rows / columns mostly ink across the picture) are ignored; the price scale
//     and the time axis are cut off at the long vertical / horizontal line separating them, if any
//  3. candles: runs of neighbouring columns with ink; the wick is the run's whole height, the body the
//     rows where the ink fills most of the run's width
//  4. which way: two body colours (green / red…), or hollow vs filled; which of the two is up is the
//     one that makes the candles join (each opening about where the one before closed); one colour
//     only: each candle's way from how it joins its neighbours

export type Pixels = { width: number; height: number; data: Uint8ClampedArray | Uint8Array };
export type ImageCandle = { x: number; top: number; bottom: number; bodyTop: number; bodyBottom: number; up: boolean };

type RGB = [number, number, number];
const dist = (a: RGB, b: RGB) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

export function readImageCandles(img: Pixels): { candles: ImageCandle[]; plot: { x0: number; x1: number; y0: number; y1: number } } | null {
  const { width: W, height: H, data } = img;
  if (W < 60 || H < 40) return null;
  const at = (x: number, y: number): RGB => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  // 1. background
  const counts = new Map<number, number>();
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const c = at(x, y); const k = ((c[0] >> 3) << 10) | ((c[1] >> 3) << 5) | (c[2] >> 3); counts.set(k, (counts.get(k) ?? 0) + 1); }
  let bgK = 0, bgN = -1;
  counts.forEach((n, k) => { if (n > bgN) { bgN = n; bgK = k; } });
  const bg: RGB = [((bgK >> 10) & 31) * 8 + 4, ((bgK >> 5) & 31) * 8 + 4, (bgK & 31) * 8 + 4];
  const TOL = 40;
  const ink = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) ink[y * W + x] = dist(at(x, y), bg) > TOL ? 1 : 0;
  // 2. the plot: separating lines (long straight ink runs) and grid lines
  const rowInk = new Float32Array(H), colInk = new Float32Array(W);
  for (let y = 0; y < H; y++) { let n = 0; for (let x = 0; x < W; x++) n += ink[y * W + x]; rowInk[y] = n / W; }
  for (let x = 0; x < W; x++) { let n = 0; for (let y = 0; y < H; y++) n += ink[y * W + x]; colInk[x] = n / H; }
  let x0 = 0, x1 = W - 1, y0 = 0, y1 = H - 1;
  for (let x = W - 1; x > W * 0.6; x--) if (colInk[x] > 0.85) { x1 = x - 1; break; }
  for (let x = 0; x < W * 0.25; x++) if (colInk[x] > 0.85) x0 = x + 1;
  for (let y = H - 1; y > H * 0.6; y--) if (rowInk[y] > 0.85) { y1 = y - 1; break; }
  for (let y = 0; y < H * 0.25; y++) if (rowInk[y] > 0.85) y0 = y + 1;
  const pw = x1 - x0 + 1;
  const gridRow = new Uint8Array(H);
  for (let y = y0; y <= y1; y++) { let n = 0; for (let x = x0; x <= x1; x++) n += ink[y * W + x]; gridRow[y] = n / pw > 0.45 ? 1 : 0; }
  const gridCol = new Uint8Array(W);
  for (let x = x0; x <= x1; x++) { let n = 0; for (let y = y0; y <= y1; y++) n += ink[y * W + x]; gridCol[x] = n / (y1 - y0 + 1) > 0.7 ? 1 : 0; }
  const on = (x: number, y: number) => !gridRow[y] && !gridCol[x] && ink[y * W + x] === 1;
  // 3. candles: connected shapes of ink (a wick and its body, a hollow body's outline, are one)
  const label = new Int32Array(W * H).fill(-1);
  type Comp = { a: number; b: number; top: number; bottom: number; n: number; rows: Map<number, [number, number, number]> };
  const comps: Comp[] = [];
  const stack: number[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    if (!on(x, y) || label[y * W + x] >= 0) continue;
    const c: Comp = { a: x, b: x, top: y, bottom: y, n: 0, rows: new Map() };
    const id = comps.length; comps.push(c);
    label[y * W + x] = id; stack.push(x, y);
    while (stack.length) {
      const py = stack.pop()!, px = stack.pop()!;
      c.n++; c.a = Math.min(c.a, px); c.b = Math.max(c.b, px); c.top = Math.min(c.top, py); c.bottom = Math.max(c.bottom, py);
      const r = c.rows.get(py); if (r) { r[0] = Math.min(r[0], px); r[1] = Math.max(r[1], px); r[2]++; } else c.rows.set(py, [px, px, 1]);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        // (a grid line through a candle doesn't cut it: step over one masked row)
        let nx = px + dx, ny = py + dy;
        if (nx < x0 || nx > x1 || ny < y0 || ny > y1) continue;
        if (gridRow[ny] && dx === 0 && ny + dy >= y0 && ny + dy <= y1 && on(nx, ny + dy)) ny += dy;
        if (!on(nx, ny) || label[ny * W + nx] >= 0) continue;
        label[ny * W + nx] = id; stack.push(nx, ny);
      }
    }
  }
  let cands = comps.filter(c => c.bottom - c.top >= 1 && c.b - c.a <= 60 && c.n >= 2);
  if (cands.length < 10) return null;
  const widths = cands.map(c => c.b - c.a + 1).sort((a, b) => a - b);
  const medW = widths[Math.floor(widths.length * 0.75)];
  cands = cands.filter(c => c.b - c.a + 1 <= Math.max(4, medW * 2));
  // (two shapes over the same columns: the taller is the candle, the other a label / a piece of it)
  cands.sort((p, q) => (q.bottom - q.top) - (p.bottom - p.top));
  const taken: Comp[] = [];
  for (const c of cands) if (!taken.some(t => c.a <= t.b && c.b >= t.a && Math.min(c.b, t.b) - Math.max(c.a, t.a) + 1 >= Math.min(c.b - c.a + 1, t.b - t.a + 1) * 0.5)) taken.push(c);
  taken.sort((p, q) => p.a - q.a);
  type Raw = { x: number; top: number; bottom: number; bodyTop: number; bodyBottom: number; color: RGB; hollow: boolean };
  const raw: Raw[] = [];
  for (const c of taken) {
    const w = c.b - c.a + 1;
    let bt = -1, bb = -1;
    if (w >= 3) c.rows.forEach(([a, b], y) => { if (b - a + 1 >= Math.ceil(w * 0.6)) { if (bt < 0 || y < bt) bt = y; if (y > bb) bb = y; } });
    if (bt < 0) { bt = c.top; bb = c.bottom; }
    const mid = Math.round((c.a + c.b) / 2), my = Math.round((bt + bb) / 2);
    const hollow = w >= 5 && bb - bt >= 4 && dist(at(mid, my), bg) <= TOL;
    raw.push({ x: (c.a + c.b) / 2, top: c.top, bottom: c.bottom, bodyTop: bt, bodyBottom: bb, color: hollow ? at(c.a, my) : at(mid, my), hollow });
  }
  // (the chart: the longest row of shapes at about the usual spacing; toolbars, panels and scales
  // around it are cut off by a gap)
  if (raw.length >= 10) {
    const gaps = raw.slice(1).map((r, i) => r.x - raw[i].x).sort((a, b) => a - b);
    const step = gaps[Math.floor(gaps.length / 2)] || 6;
    let best: Raw[] = [], cur: Raw[] = [raw[0]];
    for (let i = 1; i <= raw.length; i++) {
      if (i < raw.length && raw[i].x - raw[i - 1].x <= step * 3.5) cur.push(raw[i]);
      else { if (cur.length > best.length) best = cur; if (i < raw.length) cur = [raw[i]]; }
    }
    raw.splice(0, raw.length, ...best);
  }
  // (a shape far above or below its neighbours is a label, a button or an icon, not a candle)
  for (let pass = 0; pass < 3; pass++) {
    const hs = raw.map(r => r.bottom - r.top + 1).sort((a, b) => a - b);
    const medH = hs[Math.floor(hs.length / 2)] || 4;
    const keep = raw.filter((r, i) => {
      const near = raw.slice(Math.max(0, i - 4), i).concat(raw.slice(i + 1, i + 5));
      if (near.length < 2) return true;
      const med = (v: number[]) => v.sort((a, b) => a - b)[Math.floor(v.length / 2)];
      const lo = med(near.map(n => n.top)), hi = med(near.map(n => n.bottom));
      return r.bottom >= lo - 3 * medH && r.top <= hi + 3 * medH;
    });
    raw.splice(0, raw.length, ...keep);
  }
  if (raw.length < 10) return null;
  // 4. which way
  const anyHollow = raw.some(r => r.hollow), anyFilled = raw.some(r => !r.hollow && r.bodyBottom - r.bodyTop >= 3);
  let cls: number[];
  if (anyHollow && anyFilled) cls = raw.map(r => (r.hollow ? 0 : 1));
  else {
    // two colours (2-means on the body colour)
    let c0 = raw[0].color, c1 = raw.reduce((far, r) => (dist(r.color, c0) > dist(far, c0) ? r.color : far), raw[0].color);
    for (let it = 0; it < 6; it++) {
      const s0: number[] = [0, 0, 0, 0], s1: number[] = [0, 0, 0, 0];
      for (const r of raw) { const s = dist(r.color, c0) <= dist(r.color, c1) ? s0 : s1; s[0] += r.color[0]; s[1] += r.color[1]; s[2] += r.color[2]; s[3]++; }
      if (s0[3]) c0 = [s0[0] / s0[3], s0[1] / s0[3], s0[2] / s0[3]];
      if (s1[3]) c1 = [s1[0] / s1[3], s1[1] / s1[3], s1[2] / s1[3]];
    }
    cls = dist(c0, c1) >= 45 ? raw.map(r => (dist(r.color, c0) <= dist(r.color, c1) ? 0 : 1)) : [];
  }
  // (open / close in pixel rows for a direction; how well the candles join for a choice of up)
  const oc = (r: Raw, up: boolean) => (up ? [r.bodyBottom, r.bodyTop] : [r.bodyTop, r.bodyBottom]);
  let ups: boolean[];
  if (cls.length) {
    const cost = (zeroUp: boolean) => { let c = 0; for (let i = 1; i < raw.length; i++) c += Math.abs(oc(raw[i], (cls[i] === 0) === zeroUp)[0] - oc(raw[i - 1], (cls[i - 1] === 0) === zeroUp)[1]); return c; };
    const zeroUp = cost(true) <= cost(false);
    ups = cls.map(c => (c === 0) === zeroUp);
  } else {
    // one colour: each candle the way that joins it best to the one before (its open near that close)
    ups = [true];
    for (let i = 1; i < raw.length; i++) {
      const prevClose = oc(raw[i - 1], ups[i - 1])[1];
      ups.push(Math.abs(raw[i].bodyBottom - prevClose) <= Math.abs(raw[i].bodyTop - prevClose));
    }
  }
  return { candles: raw.map((r, i) => ({ x: r.x, top: r.top, bottom: r.bottom, bodyTop: r.bodyTop, bodyBottom: r.bodyBottom, up: ups[i] })), plot: { x0, x1, y0, y1 } };
}
