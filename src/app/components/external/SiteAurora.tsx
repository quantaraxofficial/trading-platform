"use client";

// The moving scene behind the site pages (not the home page, which has its own), after TradingView's
// referral and brokers pages — but markets instead of space: soft violet / indigo / pink glows drifting,
// orbit rings around a glow at the top with coins and markets riding them (₿, Ξ, gold, ₹, NIFTY…), small
// green and red candles rising slowly where TradingView has stars, and a faint price line running
// along the bottom. One canvas, 30 frames a second at most, stopped while the tab is hidden, drawn once
// and still for people whose system asks for reduced motion. It sits behind the page's content
// (cards, text and buttons pass over it) and is screen-blended, so it only ever lightens the dark page.
import { useEffect, useRef } from "react";

const GLOWS = [
  { r: 124, g: 58, b: 237, size: 0.42, x: 0.15, y: 0.1, ax: 0.16, ay: 0.10, speed: 0.16, phase: 0 },
  { r: 79, g: 70, b: 229, size: 0.38, x: 0.85, y: 0.3, ax: 0.12, ay: 0.14, speed: 0.12, phase: 2 },
  { r: 217, g: 70, b: 239, size: 0.3, x: 0.55, y: 0.02, ax: 0.22, ay: 0.06, speed: 0.14, phase: 4 },
  { r: 59, g: 130, b: 246, size: 0.34, x: 0.3, y: 0.85, ax: 0.18, ay: 0.08, speed: 0.10, phase: 1 },
];
// the markets riding the orbits: label, colour, which ring, where on it, how fast (+ = clockwise)
const COINS: [string, string, number, number, number][] = [
  ["₿", "#f7931a", 1, 0.3, 0.05], ["Ξ", "#8c8cff", 1, 2.4, 0.05], ["SOL", "#14f195", 2, 1.1, -0.035],
  ["Au", "#f5c542", 2, 3.6, -0.035], ["EUR", "#60a5fa", 3, 0.6, 0.025], ["$", "#22c55e", 3, 2.2, 0.025],
  ["₹", "#fb923c", 3, 4.4, 0.025], ["NIFTY", "#a78bfa", 4, 1.6, -0.018], ["XRP", "#cbd5e1", 4, 3.4, -0.018],
  ["Ð", "#c2a633", 4, 5.3, -0.018], ["BNB", "#f0b90b", 2, 5.6, -0.035], ["Ag", "#d1d5db", 1, 4.6, 0.05],
  ["ADA", "#3b82f6", 5, 0.4, 0.012], ["GBP", "#f472b6", 5, 1.9, 0.012], ["¥", "#f87171", 5, 3.1, 0.012],
  ["OIL", "#94a3b8", 5, 4.3, 0.012], ["AAPL", "#e5e7eb", 6, 0.9, -0.009], ["TSLA", "#ef4444", 6, 2.7, -0.009],
  ["LTC", "#a5b4fc", 6, 4.1, -0.009], ["SENSEX", "#fdba74", 6, 5.4, -0.009],
];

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

      // candles rising (where TradingView has stars)
      for (const c of candles) {
        c.y -= c.speed * dt;
        if (c.y < -30) { c.y = H + 20; c.x = Math.random() * W; }
        const col = c.up ? `rgba(34,197,94,${c.a})` : `rgba(239,68,68,${c.a})`;
        ctx.fillStyle = col;
        ctx.fillRect(c.x - 0.5, c.y - c.h / 2, 1, c.h);
        ctx.fillRect(c.x - 3, c.y - c.body / 2, 6, c.body);
      }

      // orbit rings around a glow at the top, the markets riding them
      const ox = W / 2, oy = -H * 0.05, base = Math.min(W, H * 1.4) * 0.17;
      ctx.lineWidth = 1;
      for (let k = 1; k <= 6; k++) {
        ctx.strokeStyle = `rgba(167,139,250,${0.26 - k * 0.025})`;
        ctx.beginPath(); ctx.arc(ox, oy, base * k, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      for (const [label, color, ring, at, speed] of COINS) {
        const ang = at + t * speed;
        const x = ox + Math.cos(ang) * base * ring, y = oy + Math.sin(ang) * base * ring;
        if (y < -30 || y > H + 30 || x < -30 || x > W + 30) continue;
        const r = label.length > 4 ? 26 : label.length > 2 ? 23 : 20;
        ctx.fillStyle = "rgba(15,15,30,0.85)";
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.9;
        ctx.stroke();
        ctx.lineWidth = 1; ctx.globalAlpha = 1;
        ctx.fillStyle = color;
        ctx.font = `700 ${label.length > 4 ? 10 : label.length > 3 ? 11 : label.length > 1 ? 12 : 17}px Inter, system-ui, sans-serif`;
        ctx.fillText(label, x, y + 0.5);
        ctx.globalAlpha = 1;
      }

      // a faint price line running along the bottom
      ctx.strokeStyle = "rgba(129,140,248,0.4)"; ctx.lineWidth = 2;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 8) {
        const v = Math.sin(x / 90 + t * 0.6) * 18 + Math.sin(x / 33 + t * 1.1) * 7 + Math.sin(x / 210 - t * 0.3) * 26;
        const y = H * 0.86 + v;
        if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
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
