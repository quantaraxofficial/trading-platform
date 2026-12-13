"use client";

// The moving scene behind the site pages (not the home page, which has its own), after TradingView's
// referral and brokers pages — but markets instead of space: soft violet / indigo / pink glows drifting,
// orbit rings around a glow at the top with coins and markets riding them (₿, Ξ, gold, ₹, NIFTY…), small
// green and red candles rising slowly where TradingView has stars, and a faint price line running
// along the bottom. One canvas, 30 frames a second at most, stopped while the tab is hidden, drawn once
// and still for people whose system asks for reduced motion. It sits behind the page's content
// (cards, text and buttons pass over it) and is screen-blended, so it only ever lightens the dark page.
import { currencyFlagImage } from "../../trading/symbolLogos";
import { useEffect, useRef } from "react";

const GLOWS = [
  { r: 120, g: 120, b: 128, size: 0.42, x: 0.15, y: 0.1, ax: 0.16, ay: 0.10, speed: 0.16, phase: 0 },
  { r: 120, g: 120, b: 128, size: 0.38, x: 0.85, y: 0.3, ax: 0.12, ay: 0.14, speed: 0.12, phase: 2 },
  { r: 120, g: 120, b: 128, size: 0.3, x: 0.55, y: 0.02, ax: 0.22, ay: 0.06, speed: 0.14, phase: 4 },
  { r: 120, g: 120, b: 128, size: 0.34, x: 0.3, y: 0.85, ax: 0.18, ay: 0.08, speed: 0.10, phase: 1 },
];
// the markets riding the orbits: label, colour, which ring, where on it, how fast (+ = clockwise)
const COINS: [string, string, number, number, number][] = [
  ["BTC", "#f7931a", 1, 0.3, 0.05], ["ETH", "#8c8cff", 1, 2.4, 0.05], ["SOL", "#14f195", 2, 1.1, -0.035],
  ["GOLD", "#f5c542", 2, 3.6, -0.035], ["EUR", "#60a5fa", 3, 0.6, 0.025], ["USD", "#22c55e", 3, 2.2, 0.025],
  ["NIFTY", "#b2b5be", 4, 1.6, -0.018], ["XRP", "#cbd5e1", 4, 3.4, -0.018],
  ["DOGE", "#c2a633", 4, 5.3, -0.018], ["BNB", "#f0b90b", 2, 5.6, -0.035], ["SILVER", "#d1d5db", 1, 4.6, 0.05],
  ["ADA", "#3b82f6", 5, 0.4, 0.012], ["GBP", "#f472b6", 5, 1.9, 0.012], ["JPY", "#f87171", 5, 3.1, 0.012],
  ["OIL", "#94a3b8", 5, 4.3, 0.012], ["AAPL", "#e5e7eb", 6, 0.9, -0.009], ["TSLA", "#ef4444", 6, 2.7, -0.009],
  ["LTC", "#a5b4fc", 6, 4.1, -0.009], ["SENSEX", "#fdba74", 6, 5.4, -0.009], ["NVDA", "#76b900", 4, 0.2, -0.018],
];

// real logos (public/logos: coins CC0 cryptocurrency-icons, companies CC0 simple-icons drawn white on
// the brand colour, flags MIT flag-icons); the rest stay lettered coins
const LOGOS: Record<string, { src: string; mono?: string }> = {
  BTC: { src: "btc" }, ETH: { src: "eth" }, SOL: { src: "sol" }, XRP: { src: "xrp" }, DOGE: { src: "doge" },
  BNB: { src: "bnb" }, ADA: { src: "ada" }, LTC: { src: "ltc" },
  AAPL: { src: "apple", mono: "#1f2937" }, TSLA: { src: "tesla", mono: "#cc0000" }, NVDA: { src: "nvidia", mono: "#76b900" },
};
// forex and metals: the very flags and coins the chart's symbol logos use (trading/symbolLogos)
const CHART_ART: Record<string, string> = { USD: "USD", EUR: "EUR", GBP: "GBP", JPY: "JPY", GOLD: "XAU", SILVER: "XAG" };
const logoImages = new Map<string, HTMLImageElement>();
function loadLogos() {
  if (logoImages.size || typeof window === "undefined") return;
  for (const [k, { src, mono }] of Object.entries(LOGOS)) {
    const img = new Image();
    if (!mono) { img.src = `/logos/${src}.svg`; logoImages.set(k, img); continue; }
    logoImages.set(k, img);
    // a one-colour company mark: painted white so it reads on its brand-coloured disc
    fetch(`/logos/${src}.svg`).then(r => r.text()).then(t => {
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(t.replace("<svg ", '<svg fill="#ffffff" '))}`;
    }).catch(() => {});
  }
}

type Candle = { x: number; y: number; h: number; body: number; up: boolean; speed: number; a: number };

export default function SiteAurora() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    // behind the page's content, above its background: the page becomes a stacking context and the
    // canvas sits at its bottom (z-index -1), so cards, text and buttons pass over the scene
    const root = cv.closest("[data-site-page]") as HTMLElement | null;
    const prevIso = root?.style.isolation ?? "";
    if (root) root.style.isolation = "isolate";
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let W = 0, H = 0, dpr = 1;
    let candles: Candle[] = [];
    const seedCandles = () => {
      const n = Math.round((W * H) / 20000);
      candles = Array.from({ length: n }, () => ({
        x: Math.random() * W, y: Math.random() * H, h: 10 + Math.random() * 22, body: 0, up: Math.random() > 0.45,
        speed: 4 + Math.random() * 10, a: 0.22 + Math.random() * 0.35,
      }));
      candles.forEach(c => { c.body = c.h * (0.35 + Math.random() * 0.4); });
    };
    const size = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);   // (crisp enough; a 4K screen at 3x would be wasted work)
      W = innerWidth; H = innerHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seedCandles();
    };
    size();

    // ---- the scenes: each page has its own ----
    const path = location.pathname;
    // (?scene=footprint etc. previews a scene on any page)
    const asked = new URLSearchParams(location.search).get("scene") as keyof typeof SCENES | null;
    const scene: keyof typeof SCENES = asked && ["orbits", "network", "tape", "rain", "climb", "chart", "bubbles", "calm", "heatmap", "indicators", "footprint", "orderflow", "iceberg"].includes(asked) ? asked :
      path.startsWith("/contact") ? "network"
      : path.startsWith("/messages") ? "footprint"
      : path.startsWith("/download") ? "tape"
      : path.startsWith("/screener") ? "rain"
      : path.startsWith("/leaderboard") ? "iceberg"
      : path.startsWith("/recap") ? "chart"
      : path.startsWith("/profile") || path.startsWith("/u/") ? "orderflow"
      : path.startsWith("/privacy") ? "heatmap"
      : path.startsWith("/terms") ? "indicators"
      : "orbits";
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
    loadLogos();
    const coin = (label: string, color: string, x: number, y: number, r: number, alpha = 1) => {
      ctx.globalAlpha = alpha;
      const art = CHART_ART[label];
      const img = art ? currencyFlagImage(art, 64, () => {}) ?? undefined : logoImages.get(label), logo = LOGOS[label] ?? {};
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.save();
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.clip();
        if (logo.mono) {
          ctx.fillStyle = logo.mono; ctx.fillRect(x - r, y - r, r * 2, r * 2);
          const s = r * 1.1; ctx.drawImage(img, x - s / 2, y - s / 2, s, s);
        } else ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
        ctx.restore();
        ctx.strokeStyle = "rgba(255,255,255,0.25)"; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
        return;
      }
      ctx.fillStyle = "rgba(15,15,15,0.85)";
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.stroke(); ctx.lineWidth = 1;
      ctx.fillStyle = color; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.font = `700 ${Math.round(r * (label.length > 4 ? 0.36 : label.length > 2 ? 0.5 : label.length > 1 ? 0.58 : 0.85))}px Inter, system-ui, sans-serif`;
      ctx.fillText(label, x, y + 0.5);
      ctx.globalAlpha = 1;
    };
    const candleAt = (x: number, y: number, h: number, body: number, up: boolean, a: number, w = 6) => {
      ctx.fillStyle = up ? `rgba(34,197,94,${a})` : `rgba(239,68,68,${a})`;
      ctx.fillRect(x - 0.5, y - h / 2, 1, h);
      ctx.fillRect(x - w / 2, y - body / 2, w, body);
    };
    const risingCandles = (dt: number, scale = 1) => {
      for (const c of candles) {
        c.y -= c.speed * dt * scale;
        if (c.y < -30) { c.y = H + 20; c.x = Math.random() * W; }
        candleAt(c.x, c.y, c.h, c.body, c.up, c.a);
      }
    };
    const TICKERS = COINS.map(c => c[0]).concat(["MSFT", "BANKNIFTY", "US30", "NAS100", "XAUUSD", "EURUSD", "BTCUSDT"]);
    // (network) nodes joined by lines, messages travelling along them
    const nodes = COINS.slice(0, 10).map(([l, c]) => ({ l, c, x: rnd(0.05, 0.95), y: rnd(0.08, 0.92), vx: rnd(-0.012, 0.012), vy: rnd(-0.01, 0.01) }));
    const pulses: { a: number; b: number; p: number; v: number }[] = [];
    // (tape) rows of prices scrolling, alternate directions
    const tapes = Array.from({ length: 6 }, (_, i) => ({
      y: 0.12 + i * 0.15, v: (i % 2 ? -1 : 1) * rnd(18, 34),
      items: Array.from({ length: 14 }, () => { const ch = rnd(-3.5, 3.5); return { s: pick(TICKERS), ch }; }),
      off: rnd(0, 400),
    }));
    // (rain) columns of tickers and changes falling
    const drops = Array.from({ length: 34 }, () => ({ x: rnd(0, 1), y: rnd(-1, 1), v: rnd(0.04, 0.12), s: pick(TICKERS), ch: rnd(-6, 6) }));
    // (climb) equity curves going up, trophies rising
    const curves = Array.from({ length: 5 }, (_, i) => ({ seed: rnd(0, 100), color: ["#b2b5be", "#22c55e", "#e4e4e7", "#2962ff", "#f5c542"][i], base: 0.9 - i * 0.04 }));
    const medals = Array.from({ length: 9 }, () => ({ x: rnd(0.05, 0.95), y: rnd(0, 1.2), v: rnd(0.02, 0.05), l: pick(["🏆", "🥇", "🥈", "🥉", "★"]) }));
    // (bubbles) coins floating up, bouncing off the sides
    const bubbles = COINS.map(([l, c]) => ({ l, c, x: rnd(0.05, 0.95), y: rnd(0, 1.2), r: rnd(18, 38), vx: rnd(-0.01, 0.01), vy: rnd(0.015, 0.04), ph: rnd(0, 6) }));

    const priceLine = (t: number, at: number) => {
      ctx.strokeStyle = "rgba(200,200,210,0.4)"; ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 8) {
        const v = Math.sin(x / 90 + t * 0.6) * 18 + Math.sin(x / 33 + t * 1.1) * 7 + Math.sin(x / 210 - t * 0.3) * 26;
        if (x === 0) ctx.moveTo(x, H * at + v); else ctx.lineTo(x, H * at + v);
      }
      ctx.stroke(); ctx.lineWidth = 1;
    };
    type HM = { cv: HTMLCanvasElement; cx: CanvasRenderingContext2D; cols: number; rows: number; price: number; vel: number; acc: number;
      walls: Map<number, number>; trail: number[]; bubbles: { age: number; y: number; r: number; buy: boolean }[] };
    let hm: HM | null = null;
    const HM_STOPS: [number, number[]][] = [[0, [10, 30, 70]], [0.25, [20, 90, 170]], [0.5, [40, 170, 220]], [0.7, [230, 245, 255]], [0.85, [255, 215, 0]], [1, [255, 120, 0]]];
    const hmColor = (v: number) => {
      v = Math.max(0, Math.min(1, v));
      let i = 0; while (i < HM_STOPS.length - 2 && v > HM_STOPS[i + 1][0]) i++;
      const [a, ca] = HM_STOPS[i], [b, cb] = HM_STOPS[i + 1], f = (v - a) / (b - a || 1);
      return [0, 1, 2].map(k => Math.round(ca[k] + (cb[k] - ca[k]) * f));
    };
    // one new column of the book at the right: shift the image left a pixel and paint the column
    const hmStep = (h: HM, quiet: boolean) => {
      h.vel = h.vel * 0.92 + rnd(-0.35, 0.35); h.price = Math.max(h.rows * 0.15, Math.min(h.rows * 0.85, h.price + h.vel));
      const pr = Math.round(h.price);
      // walls: the price eats the one it reaches; new ones appear now and then; they swell and fade
      for (const [row, q] of Array.from(h.walls)) {
        if (Math.abs(row - pr) <= 1) { h.walls.delete(row); if (!quiet) h.bubbles.push({ age: 0, y: row, r: 6 + q * 9, buy: row < pr }); continue; }
        h.walls.set(row, Math.max(0.2, Math.min(1, q + rnd(-0.02, 0.025))));
      }
      if (h.walls.size < 16 && Math.random() < 0.12) { const r = Math.floor(rnd(0, h.rows)); if (Math.abs(r - pr) > 4) h.walls.set(r, rnd(0.4, 0.8)); }
      h.cx.globalCompositeOperation = "copy"; h.cx.drawImage(h.cv, -1, 0); h.cx.globalCompositeOperation = "source-over";
      const img = h.cx.createImageData(1, h.rows), d = img.data;
      for (let r = 0; r < h.rows; r++) {
        const dist = Math.abs(r - h.price);
        let v = dist < 1.5 ? 0 : Math.min(0.3, 0.02 + dist * 0.002) * (0.3 + Math.random() * 0.9) + Math.exp(-dist / 5) * 0.3;
        const w = h.walls.get(r) ?? 0, wn = Math.max(h.walls.get(r - 1) ?? 0, h.walls.get(r + 1) ?? 0) * 0.6;
        v = Math.max(v, w, wn);
        const [cr, cg, cb] = hmColor(v), o = r * 4;
        d[o] = cr; d[o + 1] = cg; d[o + 2] = cb; d[o + 3] = Math.round(255 * Math.min(1, v * v * 2.2));
      }
      h.cx.putImageData(img, h.cols - 1, 0);
      h.trail.push(h.price); if (h.trail.length > h.cols) h.trail.shift();
      for (const bb of h.bubbles) bb.age++;
      h.bubbles = h.bubbles.filter(bb => bb.age < h.cols + 10);
      if (!quiet && Math.random() < 0.18) h.bubbles.push({ age: 0, y: h.price, r: rnd(2.5, 8), buy: h.vel < 0 });
    };
    // (footprint) volume footprint candles, as the chart's Volume footprint chart type draws them
    type FC = { open: number; close: number; lo: number; hi: number; sell: number[]; buy: number[] };
    const FP_DUR = 3.2;
    const fpMake = (open: number): FC => {
      const close = open + Math.round(rnd(-4.4, 4.4));
      const lo = Math.min(open, close) - Math.round(rnd(0, 2.4)), hi = Math.max(open, close) + Math.round(rnd(0, 2.4));
      const n = hi - lo + 1, poc = Math.floor(rnd(0, n)), up = close >= open;
      const sell: number[] = [], buy: number[] = [];
      for (let i = 0; i < n; i++) {
        const v = 40 + 420 * Math.exp(-((i - poc) ** 2) / 6) * rnd(0.6, 1.2);
        const tilt = up ? rnd(0.4, 0.75) : rnd(0.25, 0.6);
        buy.push(Math.round(v * tilt)); sell.push(Math.round(v * (1 - tilt)));
      }
      // now and then a 3:1 imbalance
      const k = Math.floor(rnd(1, n)); if (n > 2) { if (up) buy[k] = Math.max(buy[k], sell[k - 1] * 3 + 5); else sell[k - 1] = Math.max(sell[k - 1], buy[k] * 3 + 5); }
      return { open, close, lo, hi, sell, buy };
    };
    const fp = { cands: [] as FC[], start: 0, view: 0 };
    { let o = 0; for (let i = 0; i < 14; i++) { const c = fpMake(o); fp.cands.push(c); o = c.close; } fp.view = fp.cands[fp.cands.length - 1].close; }
    // (iceberg) a hidden order at one price: the book shows a little, takers keep filling it, it refills
    const ice = { price: 0, vel: 0, trail: [] as number[], row: 6, buyer: false, shown: 40, done: 0, size: 2400, flash: 0, broken: -1, acc: 0, view: 0,
      prints: [] as { age: number; row: number; q: number; buy: boolean; ice: boolean }[], marks: [] as { age: number; row: number; filled: number }[] };
    const iceNew = () => {
      ice.buyer = Math.random() < 0.5; ice.row = Math.round(ice.price) + (ice.buyer ? -1 : 1) * Math.round(rnd(5, 10));
      ice.shown = Math.round(rnd(20, 60)); ice.done = 0; ice.size = Math.round(rnd(1800, 4200)); ice.broken = -1;
    };
    iceNew();
    const iceStep = () => {
      const target = ice.broken < 0 ? ice.row + (ice.buyer ? 0.6 : -0.6) : ice.price + (ice.buyer ? -1 : 1) * 0.4;
      ice.vel = ice.vel * 0.88 + (target - ice.price) * 0.018 + rnd(-0.32, 0.32);
      let np = ice.price + ice.vel;
      if (ice.broken < 0) {
        // it holds: the price can't get through the level while it's standing
        if (ice.buyer ? np < ice.row + 0.15 : np > ice.row - 0.15) {
          np = ice.row + (ice.buyer ? 0.15 : -0.15); ice.vel = (ice.buyer ? 1 : -1) * rnd(0.5, 1.3);
          const q = Math.round(rnd(30, 160)); ice.done += q; ice.flash = 1;
          ice.prints.push({ age: 0, row: ice.row, q, buy: !ice.buyer, ice: true });
          if (Math.random() < 0.25) ice.marks.push({ age: 0, row: ice.row, filled: ice.done });
          if (ice.done >= ice.size) { ice.broken = 0; ice.vel = (ice.buyer ? -1 : 1) * 0.9; }
        } else if (Math.random() < 0.12) ice.prints.push({ age: 0, row: np, q: Math.round(rnd(5, 60)), buy: ice.vel > 0, ice: false });
      } else if (++ice.broken > 90) iceNew();
      ice.price = np;
      ice.trail.push(np); if (ice.trail.length > 600) ice.trail.shift();
      for (const pr of ice.prints) pr.age++; ice.prints = ice.prints.filter(pr => pr.age < 600);
      for (const m of ice.marks) m.age++; ice.marks = ice.marks.filter(m => m.age < 600);
      ice.flash *= 0.85;
    };
    // (orderflow) the chart's order-flow tools: big trades as bubbles on the candles, each bar's delta,
    // the cumulative delta line and the smart tape
    const of = { price: 0, vel: 0, acc: 0, bars: [] as { o: number; h: number; l: number; c: number; d: number }[], cur: null as null | { o: number; h: number; l: number; c: number; d: number; n: number },
      big: [] as { bar: number; p: number; q: number; buy: boolean }[], tape: [] as { q: number; p: number; buy: boolean; big: boolean; age: number }[], cvd: 0, cvdHist: [] as number[] };
    const ofStep = () => {
      of.vel = of.vel * 0.9 + rnd(-0.22, 0.22); of.price += of.vel;
      const buy = of.vel > 0 ? Math.random() < 0.7 : Math.random() < 0.3;
      const bigOne = Math.random() < 0.022, q = bigOne ? Math.round(rnd(60, 220)) : Math.round(rnd(1, 25));
      if (!of.cur) of.cur = { o: of.price, h: of.price, l: of.price, c: of.price, d: 0, n: 0 };
      const c = of.cur; c.h = Math.max(c.h, of.price); c.l = Math.min(c.l, of.price); c.c = of.price; c.d += buy ? q : -q; c.n++;
      of.cvd += buy ? q : -q;
      if (bigOne) of.big.push({ bar: of.bars.length, p: of.price, q, buy });
      of.tape.unshift({ q, p: of.price, buy, big: bigOne, age: 0 }); if (of.tape.length > 40) of.tape.pop();
      if (c.n >= 16) { of.bars.push(c); of.cvdHist.push(of.cvd); of.cur = null; if (of.bars.length > 120) { of.bars.shift(); of.cvdHist.shift(); of.big = of.big.map(b => ({ ...b, bar: b.bar - 1 })).filter(b => b.bar >= 0); } }
    };
    for (let i = 0; i < 16 * 70; i++) ofStep();
    const SCENES = {
      orbits(t: number, dt: number) {
        risingCandles(dt);
        const ox = W / 2, oy = -H * 0.05, base = Math.min(W, H * 1.4) * 0.17;
        for (let k = 1; k <= 6; k++) {
          ctx.strokeStyle = `rgba(200,200,210,${0.26 - k * 0.025})`;
          ctx.beginPath(); ctx.arc(ox, oy, base * k, 0, Math.PI * 2); ctx.stroke();
        }
        for (const [label, color, ring, at, speed] of COINS) {
          const ang = at + t * speed;
          const x = ox + Math.cos(ang) * base * ring, y = oy + Math.sin(ang) * base * ring;
          if (y < -30 || y > H + 30 || x < -30 || x > W + 30) continue;
          coin(label, color, x, y, label.length > 4 ? 26 : label.length > 2 ? 23 : 20);
        }
        priceLine(t, 0.86);
      },
      network(t: number, dt: number) {
        for (const n of nodes) {
          n.x += n.vx * dt; n.y += n.vy * dt;
          if (n.x < 0.04 || n.x > 0.96) n.vx *= -1;
          if (n.y < 0.06 || n.y > 0.94) n.vy *= -1;
        }
        const near: [number, number][] = [];
        for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
          const dx = (nodes[i].x - nodes[j].x) * W, dy = (nodes[i].y - nodes[j].y) * H, d = Math.hypot(dx, dy);
          if (d < Math.max(W, H) * 0.32) {
            near.push([i, j]);
            ctx.strokeStyle = `rgba(200,200,210,${0.28 * (1 - d / (Math.max(W, H) * 0.32))})`;
            ctx.beginPath(); ctx.moveTo(nodes[i].x * W, nodes[i].y * H); ctx.lineTo(nodes[j].x * W, nodes[j].y * H); ctx.stroke();
          }
        }
        if (near.length && pulses.length < 14 && Math.random() < 0.08) { const [a, b] = pick(near); pulses.push(Math.random() < 0.5 ? { a, b, p: 0, v: rnd(0.3, 0.6) } : { a: b, b: a, p: 0, v: rnd(0.3, 0.6) }); }
        for (let k = pulses.length - 1; k >= 0; k--) {
          const q = pulses[k]; q.p += q.v * dt;
          if (q.p >= 1) { pulses.splice(k, 1); continue; }
          const A = nodes[q.a], B = nodes[q.b];
          const x = (A.x + (B.x - A.x) * q.p) * W, y = (A.y + (B.y - A.y) * q.p) * H;
          ctx.fillStyle = "rgba(230,230,235,0.9)";
          ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "rgba(230,230,235,0.25)";
          ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill();
        }
        for (const n of nodes) coin(n.l, n.c, n.x * W, n.y * H, n.l.length > 2 ? 24 : 21);
      },
      tape(t: number, dt: number) {
        ctx.font = "600 13px Inter, system-ui, sans-serif"; ctx.textBaseline = "middle"; ctx.textAlign = "left";
        for (const r of tapes) {
          r.off += r.v * dt;
          const y = r.y * H;
          ctx.fillStyle = "rgba(255,255,255,0.03)"; ctx.fillRect(0, y - 14, W, 28);
          const widths = r.items.map(it => ctx.measureText(`${it.s}  ${it.ch >= 0 ? "▲" : "▼"} ${Math.abs(it.ch).toFixed(2)}%`).width + 48);
          const total = widths.reduce((a, b) => a + b, 0);
          let x = ((r.off % total) + total) % total - total;
          while (x < W) {
            r.items.forEach((it, i) => {
              if (x > -widths[i] && x < W) {
                ctx.fillStyle = "rgba(226,232,240,0.55)"; ctx.fillText(it.s, x, y);
                const sw = ctx.measureText(`${it.s}  `).width;
                ctx.fillStyle = it.ch >= 0 ? "rgba(34,197,94,0.8)" : "rgba(239,68,68,0.8)";
                ctx.fillText(`${it.ch >= 0 ? "▲" : "▼"} ${Math.abs(it.ch).toFixed(2)}%`, x + sw, y);
              }
              x += widths[i];
            });
          }
          // (now and then a price ticks)
          if (Math.random() < 0.05) { const it = pick(r.items); it.ch = Math.max(-9, Math.min(9, it.ch + rnd(-0.3, 0.3))); }
        }
      },
      rain(t: number, dt: number) {
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        for (const d of drops) {
          d.y += d.v * dt;
          if (d.y > 1.1) { d.y = rnd(-0.3, -0.05); d.x = rnd(0, 1); d.s = pick(TICKERS); d.ch = rnd(-6, 6); }
          const x = d.x * W, y = d.y * H;
          for (let k = 0; k < 5; k++) {
            const a = (1 - k / 5) * 0.55;
            ctx.font = k ? "500 11px Inter, system-ui, sans-serif" : "700 12px Inter, system-ui, sans-serif";
            ctx.fillStyle = k === 0 ? `rgba(226,232,240,${a + 0.2})` : d.ch >= 0 ? `rgba(34,197,94,${a})` : `rgba(239,68,68,${a})`;
            ctx.fillText(k === 0 ? d.s : `${d.ch >= 0 ? "+" : ""}${(d.ch * (1 - k * 0.17)).toFixed(2)}%`, x, y - k * 18);
          }
        }
      },
      climb(t: number, dt: number) {
        for (const c of curves) {
          ctx.strokeStyle = c.color; ctx.globalAlpha = 0.45; ctx.lineWidth = 2;
          ctx.beginPath();
          const span = (t * 0.08 + c.seed) % 1.4;   // each curve draws itself left to right, then again
          for (let x = 0; x <= W * Math.min(1, span); x += 6) {
            const f = x / W;
            const y = H * (c.base - f * 0.55) + Math.sin(f * 14 + c.seed) * 22 + Math.sin(f * 37 + c.seed * 2) * 8;
            if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.stroke(); ctx.globalAlpha = 1; ctx.lineWidth = 1;
        }
        ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "22px system-ui, sans-serif";
        for (const m of medals) {
          m.y -= m.v * dt;
          if (m.y < -0.1) { m.y = 1.1; m.x = rnd(0.05, 0.95); }
          ctx.globalAlpha = 0.5; ctx.fillStyle = "#f5c542"; ctx.fillText(m.l, m.x * W, m.y * H); ctx.globalAlpha = 1;
        }
      },
      chart(t: number) {
        const n = 60, w = W / n, cyc = 12, p = (t % cyc) / cyc;
        const shown = Math.floor(n * Math.min(1, p * 1.25));
        let v = 0.55;
        const pts: [number, number][] = [];
        for (let i = 0; i < n; i++) {
          const o = v; v += Math.sin(i * 0.47 + Math.floor(t / cyc)) * 0.025 + Math.cos(i * 1.7) * 0.012;
          const c = v, hi = Math.min(o, c) - 0.015 - (i % 3) * 0.005, lo = Math.max(o, c) + 0.015 + (i % 4) * 0.004;
          pts.push([(i + 0.5) * w, ((o + c) / 2) * H]);
          if (i >= shown) continue;
          const up = c < o, a = p > 0.9 ? (1 - p) * 4.5 : 0.45;
          ctx.fillStyle = up ? `rgba(34,197,94,${a})` : `rgba(239,68,68,${a})`;
          ctx.fillRect((i + 0.5) * w - 0.5, hi * H, 1, (lo - hi) * H);
          ctx.fillRect(i * w + w * 0.2, Math.min(o, c) * H, w * 0.6, Math.max(2, Math.abs(c - o) * H));
        }
        ctx.strokeStyle = `rgba(200,200,210,${p > 0.9 ? (1 - p) * 5 : 0.55})`; ctx.lineWidth = 2;
        ctx.beginPath(); pts.slice(0, shown).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); ctx.lineWidth = 1;
      },
      bubbles(t: number, dt: number) {
        for (const b of bubbles) {
          b.y -= b.vy * dt; b.x += (b.vx + Math.sin(t * 0.8 + b.ph) * 0.004) * dt;
          if (b.x < 0.03 || b.x > 0.97) b.vx *= -1;
          if (b.y < -0.1) { b.y = 1.1; b.x = rnd(0.05, 0.95); }
          coin(b.l, b.c, b.x * W, b.y * H, b.r, 0.85);
        }
      },
      // volume footprint: each candle's volume per price row, sold x bought, rows shaded by volume,
      // the point of control outlined, 3:1 imbalances in bold, the delta underneath; the last one live
      footprint(t: number) {
        if (!fp.start) fp.start = t;
        let p = (t - fp.start) / FP_DUR;
        while (p >= 1) { fp.start += FP_DUR; p -= 1; fp.cands.push(fpMake(fp.cands[fp.cands.length - 1].close)); if (fp.cands.length > 16) fp.cands.shift(); }
        const live = fp.cands[fp.cands.length - 1];
        const liveClose = live.open + (live.close - live.open) * Math.min(1, p * 1.3);
        fp.view += (liveClose - fp.view) * 0.03;
        const RH = 17, CW = 104, GAP = 26, step = CW + GAP;
        const Y = (r: number) => H * 0.42 - (r - fp.view) * RH;
        ctx.save(); ctx.globalCompositeOperation = "source-over";
        ctx.textBaseline = "middle";
        fp.cands.forEach((c, idx) => {
          const age = fp.cands.length - 1 - idx;
          const x = W * 0.86 - age * step + (1 - Math.min(1, p * 4)) * step * (age === 0 ? 0.3 : 0) - p * 18;
          if (x + CW < 0 || x > W) return;
          const f = age === 0 ? Math.min(1, 0.15 + p) : 1;
          const n = c.hi - c.lo + 1;
          let max = 1, poc = 0;
          for (let i = 0; i < n; i++) { const v = c.sell[i] + c.buy[i]; if (v > max) { max = v; poc = i; } }
          const up = c.close >= c.open;
          // the body bar at the left
          const yo = Y(c.open), yc = Y(age === 0 ? liveClose : c.close);
          ctx.fillStyle = up ? "rgba(34,197,94,0.45)" : "rgba(239,68,68,0.45)";
          ctx.fillRect(x - 6, Math.min(yo, yc) - RH / 2, 4, Math.abs(yo - yc) + RH);
          ctx.fillStyle = "rgba(255,255,255,0.18)"; ctx.fillRect(x - 4.5, Y(c.hi) - RH / 2, 1, Y(c.lo) - Y(c.hi) + RH);
          for (let i = 0; i < n; i++) {
            const r = c.lo + i, y = Y(r);
            if (y < -RH || y > H + RH) continue;
            const sv = Math.round(c.sell[i] * f), bv = Math.round(c.buy[i] * f), sh = (c.sell[i] + c.buy[i]) / max;
            ctx.fillStyle = `rgba(${bv >= sv ? "38,166,154" : "239,83,80"},${0.05 + sh * 0.2})`;
            ctx.fillRect(x, y - RH / 2 + 0.5, CW, RH - 1);
            if (i === poc) { ctx.strokeStyle = "rgba(250,204,21,0.6)"; ctx.strokeRect(x + 0.5, y - RH / 2 + 0.5, CW - 1, RH - 1); }
            const impB = i > 0 && c.buy[i] >= c.sell[i - 1] * 3, impS = i < n - 1 && c.sell[i] >= c.buy[i + 1] * 3;
            ctx.font = `${impS ? 700 : 500} 11px Inter, system-ui, sans-serif`;
            ctx.textAlign = "right"; ctx.fillStyle = impS ? "rgba(255,120,120,0.85)" : "rgba(255,255,255,0.42)";
            ctx.fillText(String(sv), x + CW / 2 - 6, y);
            ctx.textAlign = "center"; ctx.fillStyle = "rgba(255,255,255,0.25)"; ctx.fillText("×", x + CW / 2, y);
            ctx.font = `${impB ? 700 : 500} 11px Inter, system-ui, sans-serif`;
            ctx.textAlign = "left"; ctx.fillStyle = impB ? "rgba(110,231,160,0.9)" : "rgba(255,255,255,0.42)";
            ctx.fillText(String(bv), x + CW / 2 + 6, y);
          }
          // delta
          let d = 0; for (let i = 0; i < n; i++) d += c.buy[i] - c.sell[i];
          d = Math.round(d * f);
          ctx.textAlign = "center"; ctx.font = "600 11px Inter, system-ui, sans-serif";
          ctx.fillStyle = d >= 0 ? "rgba(110,231,160,0.6)" : "rgba(255,120,120,0.6)";
          ctx.fillText(`Δ ${d >= 0 ? "+" : ""}${d}`, x + CW / 2, Y(c.lo) + RH * 1.3);
        });
        ctx.restore();
      },
      orderflow(t: number, dt: number) {
        of.acc += dt;
        while (of.acc > 0.05) { of.acc -= 0.05; ofStep(); }
        const bars = of.cur ? [...of.bars, of.cur] : of.bars;
        const BW = 14, right = W * 0.78, n = Math.min(bars.length, Math.ceil(right / BW));
        const vis = bars.slice(-n);
        let hi = -Infinity, lo = Infinity; for (const b of vis) { hi = Math.max(hi, b.h); lo = Math.min(lo, b.l); }
        const top = H * 0.1, bot = H * 0.6, Y = (v: number) => bot - ((v - lo) / (hi - lo || 1)) * (bot - top);
        const X = (i: number) => right - (vis.length - 1 - i) * BW;
        ctx.save(); ctx.globalCompositeOperation = "source-over";
        vis.forEach((b, i) => {
          const x = X(i), up = b.c >= b.o;
          ctx.fillStyle = up ? "rgba(34,197,94,0.4)" : "rgba(239,68,68,0.4)";
          ctx.fillRect(x - 0.5, Y(b.h), 1, Y(b.l) - Y(b.h));
          ctx.fillRect(x - 4.5, Math.min(Y(b.o), Y(b.c)), 9, Math.max(1.5, Math.abs(Y(b.o) - Y(b.c))));
        });
        // big trades
        const off = bars.length - vis.length;
        for (const bg of of.big) {
          const i = bg.bar - off; if (i < 0) continue;
          const x = X(i), y = Y(bg.p), r = 4 + 5 * Math.sqrt(bg.q / 60);
          ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fillStyle = bg.buy ? "rgba(8,153,129,0.35)" : "rgba(242,54,69,0.35)"; ctx.fill();
          ctx.strokeStyle = bg.buy ? "rgba(38,166,154,0.8)" : "rgba(239,83,80,0.8)"; ctx.stroke();
          if (r >= 10) { ctx.fillStyle = "rgba(255,255,255,0.75)"; ctx.font = "600 10px Inter, system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(String(bg.q), x, y); }
        }
        // delta bars
        const dTop = H * 0.68, dH = H * 0.1, maxD = Math.max(1, ...vis.map(b => Math.abs(b.d)));
        ctx.strokeStyle = "rgba(255,255,255,0.08)"; ctx.beginPath(); ctx.moveTo(0, dTop + dH / 2); ctx.lineTo(right + 10, dTop + dH / 2); ctx.stroke();
        vis.forEach((b, i) => { const h = (b.d / maxD) * dH / 2; ctx.fillStyle = b.d >= 0 ? "rgba(38,166,154,0.45)" : "rgba(239,83,80,0.45)"; ctx.fillRect(X(i) - 4.5, h >= 0 ? dTop + dH / 2 - h : dTop + dH / 2, 9, Math.abs(h)); });
        // cumulative delta
        const cv = of.cur ? [...of.cvdHist, of.cvd] : of.cvdHist, cvis = cv.slice(-n);
        const cHi = Math.max(...cvis), cLo = Math.min(...cvis), cTop = H * 0.82, cH = H * 0.12;
        ctx.strokeStyle = "rgba(41,98,255,0.6)"; ctx.lineWidth = 1.5; ctx.beginPath();
        cvis.forEach((v, i) => { const y = cTop + cH - ((v - cLo) / (cHi - cLo || 1)) * cH; i ? ctx.lineTo(X(i), y) : ctx.moveTo(X(i), y); });
        ctx.stroke(); ctx.lineWidth = 1;
        // smart tape
        const tx = right + 40; ctx.font = "500 11px Inter, system-ui, sans-serif"; ctx.textBaseline = "middle";
        of.tape.forEach((tr, i) => {
          const y = H * 0.12 + i * 17; if (y > H) return;
          const a = Math.max(0, 0.75 - i * 0.018);
          if (tr.big) { ctx.fillStyle = tr.buy ? `rgba(8,153,129,${a * 0.35})` : `rgba(242,54,69,${a * 0.35})`; ctx.fillRect(tx - 6, y - 8, 150, 16); }
          ctx.fillStyle = tr.buy ? `rgba(110,231,160,${a})` : `rgba(255,120,120,${a})`;
          ctx.textAlign = "left"; ctx.fillText((100000 + tr.p * 7).toFixed(1), tx, y);
          ctx.textAlign = "right"; ctx.font = `${tr.big ? 700 : 500} 11px Inter, system-ui, sans-serif`; ctx.fillText(String(tr.q), tx + 138, y);
          ctx.font = "500 11px Inter, system-ui, sans-serif";
        });
        ctx.restore();
      },
      // an iceberg: the price keeps running into one level, takers fill far more there than the book
      // ever shows (it refills), the filled size climbs under the diamonds until the order is used up
      // and the price breaks through; then another one appears elsewhere. The book ladder on the right
      iceberg(t: number, dt: number) {
        ice.acc += dt;
        while (ice.acc > 0.06) { ice.acc -= 0.06; iceStep(); }
        ice.view += (ice.price - ice.view) * 0.04;
        const RH = 20, X0 = W * 0.82, SX = 2.2;
        const Y = (r: number) => H * 0.6 - (r - ice.view) * RH;
        const X = (age: number) => X0 - age * SX;
        ctx.save(); ctx.globalCompositeOperation = "source-over";
        // the level
        if (ice.broken < 0 || ice.broken < 40) {
          const y = Y(ice.row), a = ice.broken < 0 ? 0.5 : 0.5 * (1 - ice.broken / 40);
          ctx.strokeStyle = `rgba(0,188,212,${a})`; ctx.setLineDash([6, 5]);
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(X0, y); ctx.stroke(); ctx.setLineDash([]);
        }
        // candles from the trail (12 ticks each)
        const T = ice.trail, per = 12;
        for (let e = T.length; e - per >= 0; e -= per) {
          const seg = T.slice(e - per, e), o = seg[0], c = seg[seg.length - 1];
          const age = T.length - e + per / 2, x = X(age);
          if (x < -10) break;
          const hi = Math.max(...seg), lo = Math.min(...seg), up = c >= o;
          ctx.fillStyle = up ? "rgba(34,197,94,0.45)" : "rgba(239,68,68,0.45)";
          ctx.fillRect(x - 0.5, Y(hi), 1, Y(lo) - Y(hi));
          ctx.fillRect(x - 8, Math.min(Y(o), Y(c)), 16, Math.max(1.5, Math.abs(Y(o) - Y(c))));
        }
        // prints
        for (const pr of ice.prints) {
          const x = X(pr.age), y = Y(pr.row), r = 2 + Math.sqrt(pr.q) * (pr.ice ? 0.55 : 0.4);
          if (x < -20) continue;
          ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fillStyle = pr.buy ? "rgba(8,153,129,0.4)" : "rgba(242,54,69,0.4)"; ctx.fill();
        }
        // iceberg diamonds with the filled size, as the chart's Icebergs tool marks them
        ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = "600 11px Inter, system-ui, sans-serif";
        for (const m of ice.marks) {
          const x = X(m.age), y = Y(m.row), z = 7;
          if (x < -20) continue;
          ctx.beginPath(); ctx.moveTo(x, y - z); ctx.lineTo(x + z, y); ctx.lineTo(x, y + z); ctx.lineTo(x - z, y); ctx.closePath();
          ctx.fillStyle = "rgba(0,188,212,0.75)"; ctx.fill(); ctx.strokeStyle = "rgba(255,255,255,0.7)"; ctx.stroke();
          ctx.fillStyle = "rgba(0,188,212,0.8)"; ctx.fillText(`ICE ${m.filled >= 1000 ? (m.filled / 1000).toFixed(1) + "K" : m.filled}`, x, y - z - 8);
        }
        // the book ladder
        const lx = X0 + 18, lw = Math.min(150, W - lx - 10), pr0 = Math.round(ice.price);
        for (let r = Math.round(ice.view) - 16; r <= Math.round(ice.view) + 16; r++) {
          const y = Y(r); if (y < -RH || y > H + RH) continue;
          const ask = r > ice.price;
          let q = 30 + ((((r * 7919) % 97) + 97) % 97) * 1.6 + Math.sin(t * 0.7 + r) * 12;
          if (Math.abs(r - pr0) < 1) q *= 0.4;
          const isIce = ice.broken < 0 && r === ice.row;
          if (isIce) q = ice.shown * (0.35 + 0.65 * (1 - ice.flash));
          ctx.fillStyle = ask ? "rgba(239,68,68,0.2)" : "rgba(34,197,94,0.2)";
          const bw = Math.min(lw, (q / 200) * lw);
          ctx.fillRect(lx, y - RH / 2 + 1, bw, RH - 2);
          if (isIce) {
            // what's really there: dashed outline of the hidden size, lit up as it refills
            ctx.strokeStyle = `rgba(0,188,212,${0.5 + ice.flash * 0.5})`; ctx.setLineDash([3, 3]);
            ctx.strokeRect(lx + 0.5, y - RH / 2 + 1.5, lw - 1, RH - 3); ctx.setLineDash([]);
            ctx.fillStyle = "rgba(0,188,212,0.85)"; ctx.textAlign = "right";
            ctx.fillText(`${ice.shown} shown · ${ice.done >= 1000 ? (ice.done / 1000).toFixed(1) + "K" : ice.done} filled`, lx - 6, y - RH);
          }
        }
        // the price
        const py = Y(ice.price);
        ctx.fillStyle = "rgba(255,255,255,0.6)"; ctx.fillRect(lx - 4, py - 0.5, lw + 4, 1);
        ctx.restore();
      },
      // the liquidity heatmap, as our crypto one draws it (Bookmap style): the order book's resting
      // orders as bands scrolling left (dark blue little -> cyan -> white -> yellow -> orange most),
      // big walls that sit and get eaten when the price runs into them, the price line weaving through
      // and the trades as green / red bubbles sized by volume
      heatmap(t: number, dt: number) {
        const CW = 3, RH = 4;
        const cols = Math.ceil(W / CW), rows = Math.ceil(H / RH);
        if (!hm || hm.cols !== cols || hm.rows !== rows) {
          const cv = document.createElement("canvas"); cv.width = cols; cv.height = rows;
          hm = { cv, cx: cv.getContext("2d")!, cols, rows, price: rows * 0.45, vel: 0, acc: 0, walls: new Map(), trail: [], bubbles: [] };
          for (let i = 0; i < 14; i++) hm.walls.set(Math.floor(rnd(0, rows)), rnd(0.5, 1));
          for (let i = 0; i < cols; i++) hmStep(hm, true);
        }
        hm.acc += dt;
        while (hm.acc > 0.06) { hm.acc -= 0.06; hmStep(hm, false); }
        ctx.save();
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 0.6;
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(hm.cv, 0, 0, cols * CW, rows * RH);
        ctx.globalAlpha = 1;
        // the price line
        ctx.strokeStyle = "rgba(255,255,255,0.5)"; ctx.lineWidth = 1.4; ctx.beginPath();
        hm.trail.forEach((y, i) => { const x = (cols - hm!.trail.length + i) * CW; i ? ctx.lineTo(x, y * RH) : ctx.moveTo(x, y * RH); });
        ctx.stroke(); ctx.lineWidth = 1;
        // trade bubbles
        for (const bb of hm.bubbles) {
          const x = (cols - bb.age) * CW;
          ctx.beginPath(); ctx.arc(x, bb.y * RH, bb.r, 0, Math.PI * 2);
          ctx.fillStyle = bb.buy ? "rgba(8,153,129,0.55)" : "rgba(242,54,69,0.55)";
          ctx.strokeStyle = bb.buy ? "rgba(5,102,86,0.8)" : "rgba(156,27,37,0.8)";
          ctx.fill(); ctx.stroke();
        }
        ctx.restore();
      },
      // TradingView-style indicators on a scrolling price: EMAs, Bollinger Bands, Supertrend, Ichimoku
      // cloud above; RSI and the MACD histogram in panes below
      indicators(t: number) {
        const step = 9, n = Math.ceil(W / step) + 60, off = (t * 14) % step, base = Math.floor(t * 14 / step);
        const price = (i: number) => { const k = i + base; return Math.sin(k * 0.045) * 60 + Math.sin(k * 0.13) * 22 + Math.sin(k * 0.017) * 90 + Math.sin(k * 1.7) * 7 + Math.sin(k * 2.9) * 4; };
        const P = Array.from({ length: n }, (_, i) => price(i - 60));
        const ema = (len: number) => { const a = 2 / (len + 1), o: number[] = []; let v = P[0]; for (const p of P) { v += a * (p - v); o.push(v); } return o; };
        const sma = (len: number) => P.map((_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - len + 1); j <= i; j++) { s += P[j]; c++; } return s / c; });
        const sd = (m: number[], len: number) => P.map((_, i) => { let s = 0, c = 0; for (let j = Math.max(0, i - len + 1); j <= i; j++) { s += (P[j] - m[i]) ** 2; c++; } return Math.sqrt(s / c); });
        const mid = H * 0.38, X = (i: number) => (i - 60) * step - off, Y = (v: number) => mid - v * (H / 700);
        const line = (vals: number[], color: string, w = 1.3, from = 60) => {
          ctx.strokeStyle = color; ctx.lineWidth = w; ctx.beginPath();
          for (let i = from; i < n; i++) i === from ? ctx.moveTo(X(i), Y(vals[i])) : ctx.lineTo(X(i), Y(vals[i]));
          ctx.stroke(); ctx.lineWidth = 1;
        };
        // Ichimoku-like cloud (two slow averages, filled between)
        const a1 = sma(26), a2 = sma(52);
        for (let i = 61; i < n; i++) {
          ctx.fillStyle = a1[i] >= a2[i] ? "rgba(34,197,94,0.06)" : "rgba(239,68,68,0.06)";
          ctx.beginPath(); ctx.moveTo(X(i - 1), Y(a1[i - 1])); ctx.lineTo(X(i), Y(a1[i])); ctx.lineTo(X(i), Y(a2[i])); ctx.lineTo(X(i - 1), Y(a2[i - 1])); ctx.fill();
        }
        // Bollinger Bands
        const bm = sma(20), bs = sd(bm, 20);
        ctx.fillStyle = "rgba(41,98,255,0.05)"; ctx.beginPath();
        for (let i = 60; i < n; i++) ctx.lineTo(X(i), Y(bm[i] + 2 * bs[i]));
        for (let i = n - 1; i >= 60; i--) ctx.lineTo(X(i), Y(bm[i] - 2 * bs[i]));
        ctx.fill();
        line(bm.map((m, i) => m + 2 * bs[i]), "rgba(41,98,255,0.35)", 1); line(bm.map((m, i) => m - 2 * bs[i]), "rgba(41,98,255,0.35)", 1);
        // candles
        for (let i = 61; i < n; i += 1) {
          const o = P[i - 1], c = P[i], up = c >= o;
          candleAt(X(i), Y((o + c) / 2), Math.abs(Y(o) - Y(c)) + 8, Math.max(1.5, Math.abs(Y(o) - Y(c))), up, 0.28, 5);
        }
        line(ema(9), "rgba(250,204,21,0.55)"); line(ema(21), "rgba(236,72,153,0.5)"); line(sma(50), "rgba(56,189,248,0.45)", 1.6);
        // Supertrend dots
        const e10 = ema(10);
        for (let i = 64; i < n; i += 3) { const e = e10[i], up = P[i] >= e; ctx.fillStyle = up ? "rgba(34,197,94,0.5)" : "rgba(239,68,68,0.5)"; ctx.fillRect(X(i) - 1.5, Y(e + (up ? -38 : 38)) - 1.5, 3, 3); }
        // RSI pane
        const rTop = H * 0.7, rH = H * 0.12;
        ctx.strokeStyle = "rgba(255,255,255,0.06)"; ctx.setLineDash([4, 4]);
        for (const lv of [30, 70]) { const y = rTop + rH * (1 - lv / 100); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(180,180,190,0.05)"; ctx.fillRect(0, rTop + rH * 0.3, W, rH * 0.4);
        const rsi = P.map((_, i) => { let g = 0, l = 0; for (let j = Math.max(1, i - 13); j <= i; j++) { const d = P[j] - P[j - 1]; if (d > 0) g += d; else l -= d; } return 100 - 100 / (1 + g / (l || 1e-6)); });
        ctx.strokeStyle = "rgba(200,200,210,0.6)"; ctx.lineWidth = 1.3; ctx.beginPath();
        for (let i = 60; i < n; i++) { const y = rTop + rH * (1 - rsi[i] / 100); i === 60 ? ctx.moveTo(X(i), y) : ctx.lineTo(X(i), y); }
        ctx.stroke(); ctx.lineWidth = 1;
        // MACD histogram
        const e12 = ema(12), e26 = ema(26), macd = e12.map((v, i) => v - e26[i]);
        const sig: number[] = []; { let v = macd[0]; for (const m of macd) { v += (2 / 10) * (m - v); sig.push(v); } }
        const mY = H * 0.92;
        for (let i = 60; i < n; i++) { const h = (macd[i] - sig[i]) * 1.6; ctx.fillStyle = h >= 0 ? "rgba(38,166,154,0.4)" : "rgba(239,83,80,0.4)"; ctx.fillRect(X(i) - 3, h >= 0 ? mY - h : mY, 6, Math.abs(h)); }
        ctx.strokeStyle = "rgba(41,98,255,0.5)"; ctx.beginPath();
        for (let i = 60; i < n; i++) { const y = mY - macd[i] * 1.2; i === 60 ? ctx.moveTo(X(i), y) : ctx.lineTo(X(i), y); } ctx.stroke();
        ctx.strokeStyle = "rgba(255,152,0,0.5)"; ctx.beginPath();
        for (let i = 60; i < n; i++) { const y = mY - sig[i] * 1.2; i === 60 ? ctx.moveTo(X(i), y) : ctx.lineTo(X(i), y); } ctx.stroke();
      },
      calm(t: number, dt: number) {
        ctx.strokeStyle = "rgba(255,255,255,0.035)";
        for (let x = (t * 6) % 64; x < W; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
        for (let y = 0; y < H; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
        risingCandles(dt, 0.6);
        priceLine(t, 0.7);
      },
    };

    let lastT = 0;
    const draw = (t: number) => {
      const dt = lastT ? Math.min(0.1, t - lastT) : 0;
      lastT = t;
      ctx.clearRect(0, 0, W, H);
      ctx.globalCompositeOperation = "lighter";
      const s = Math.max(W, H);
      // glows
      for (const g of GLOWS) {
        const a = t * g.speed + g.phase;
        const cx = (g.x + Math.sin(a) * g.ax) * W, cy = (g.y + Math.cos(a * 0.8) * g.ay) * H;
        const rad = g.size * s * (0.9 + 0.1 * Math.sin(a * 1.3));
        const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        grd.addColorStop(0, `rgba(${g.r},${g.g},${g.b},0.26)`);
        grd.addColorStop(0.5, `rgba(${g.r},${g.g},${g.b},0.05)`);
        grd.addColorStop(1, `rgba(${g.r},${g.g},${g.b},0)`);
        ctx.fillStyle = grd;
        ctx.fillRect(0, 0, W, H);
      }
      ctx.globalCompositeOperation = "source-over";

      SCENES[scene](t, dt);
    };

    let raf = 0, last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 33) return;   // (30 a second is plenty)
      last = now;
      draw(now / 1000);
    };
    const start = () => { if (!raf && !still && !document.hidden) { lastT = 0; raf = requestAnimationFrame(loop); } };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    const onVis = () => (document.hidden ? stop() : start());
    const onSize = () => { size(); draw(performance.now() / 1000); };
    draw(0);
    start();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("resize", onSize);
    return () => { stop(); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("resize", onSize); if (root) root.style.isolation = prevIso; };
  }, []);
  return (
    <canvas ref={ref} aria-hidden data-name="site-aurora"
      style={{ position: "fixed", inset: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: -1, mixBlendMode: "screen", opacity: 1 }} />
  );
}
