"use client";

// The moving light behind the site pages (not the home page, which has its own), as TradingView's
// pages have: a few large soft glows — violet, indigo, pink — drifting slowly over the dark page, brighter
// at the top, with the page's content above. Drawn on a small canvas (a fifth of the screen's size,
// stretched: the glows are blurry anyway) at most 30 times a second, stopped while the tab is hidden,
// and drawn once, still, for people whose system asks for reduced motion. Screen-blended, so it only
// ever lightens the dark background and never covers text.
import { useEffect, useRef } from "react";

const GLOWS = [
  { r: 124, g: 58, b: 237, size: 0.42, x: 0.15, y: 0.1, ax: 0.16, ay: 0.10, speed: 0.16, phase: 0 },
  { r: 79, g: 70, b: 229, size: 0.38, x: 0.85, y: 0.3, ax: 0.12, ay: 0.14, speed: 0.12, phase: 2 },
  { r: 217, g: 70, b: 239, size: 0.3, x: 0.55, y: 0.02, ax: 0.22, ay: 0.06, speed: 0.14, phase: 4 },
  { r: 59, g: 130, b: 246, size: 0.34, x: 0.3, y: 0.85, ax: 0.18, ay: 0.08, speed: 0.10, phase: 1 },
];

export default function SiteAurora() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const size = () => { cv.width = Math.max(64, Math.round(innerWidth / 5)); cv.height = Math.max(64, Math.round(innerHeight / 5)); };
    size();
    const draw = (t: number) => {
      const w = cv.width, h = cv.height, s = Math.max(w, h);
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      for (const g of GLOWS) {
        const a = t * g.speed + g.phase;
        const cx = (g.x + Math.sin(a) * g.ax) * w, cy = (g.y + Math.cos(a * 0.8) * g.ay) * h;
        const rad = g.size * s * (0.9 + 0.1 * Math.sin(a * 1.3));
        const grd = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        grd.addColorStop(0, `rgba(${g.r},${g.g},${g.b},0.30)`);
        grd.addColorStop(0.5, `rgba(${g.r},${g.g},${g.b},0.06)`);
        grd.addColorStop(1, `rgba(${g.r},${g.g},${g.b},0)`);
        ctx.fillStyle = grd;
        ctx.fillRect(0, 0, w, h);
      }
    };
    let raf = 0, last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 33) return;   // (30 a second is plenty for light this slow)
      last = now;
      draw(now / 1000);
    };
    const start = () => { if (!raf && !still && !document.hidden) raf = requestAnimationFrame(loop); };
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };
    const onVis = () => (document.hidden ? stop() : start());
    const onSize = () => { size(); draw(performance.now() / 1000); };
    draw(0);
    start();
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("resize", onSize);
    return () => { stop(); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("resize", onSize); };
  }, []);
  return (
    <canvas ref={ref} aria-hidden data-name="site-aurora"
      style={{ position: "fixed", inset: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 1, mixBlendMode: "screen", opacity: 0.75 }} />
  );
}
