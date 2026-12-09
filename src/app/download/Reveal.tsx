"use client";

// Fades and lifts its content in as it scrolls into view (once), as TradingView's pages do; `delay`
// staggers siblings. One shared IntersectionObserver, no work after it's shown, and no motion at all
// for people who ask their system for less (prefers-reduced-motion: the CSS below).
import React, { useEffect, useRef, useState } from "react";

let io: IntersectionObserver | null = null;
const shows = new WeakMap<Element, () => void>();
function observer() {
  if (!io) io = new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return;
    shows.get(e.target)?.();
    io!.unobserve(e.target);
  }), { rootMargin: "0px 0px -12% 0px", threshold: 0.12 });
  return io;
}

export default function Reveal({ children, delay = 0, from = "up", className = "", style }: {
  children: React.ReactNode; delay?: number; from?: "up" | "left" | "right" | "zoom"; className?: string; style?: React.CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setShown(true); return; }
    shows.set(el, () => setShown(true));
    observer().observe(el);
    return () => { io?.unobserve(el); };
  }, []);
  return (
    <div ref={ref} className={`tp-reveal tp-from-${from} ${shown ? "tp-shown" : ""} ${className}`} style={{ ...style, transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}
