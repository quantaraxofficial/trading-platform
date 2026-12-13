"use client";

// TradingView's news flash: a purple ⚡ on the time axis at the live candle, moving with it as the chart
// scrolls, zooms and new candles print; over it, a dashed purple line up the pane; a click opens the
// symbol's latest headlines (the same news as the watchlist's, components/watchlist/News).

import { useEffect, useRef, useState } from "react";
import type { IChartApi } from "@/app/lib/chart-engine";
import { ago, useSymbolNews } from "./watchlist/News";

export default function LiveNewsMarker({ chart, symbol, bars, dark }: { chart: IChartApi | null; symbol: string; bars: () => { time: number }[]; dark: boolean }) {
  const [x, setX] = useState<number | null>(null);
  const [axisH, setAxisH] = useState(26);
  const [paneH, setPaneH] = useState(0);
  const [hover, setHover] = useState(false);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const news = useSymbolNews(symbol);

  // where the live candle is: on scroll / zoom at once, and every second for new candles
  useEffect(() => {
    if (!chart) return;
    let raf = 0;
    const place = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        try {
          const n = bars().length;
          const ts = chart.timeScale();
          const px = n ? ts.logicalToCoordinate((n - 1) as any) : null;
          const w = ts.width();
          setX(px == null || px < 0 || px > w ? null : Math.round(px));
          setAxisH(ts.height());
          setPaneH(chart.panes()[0]?.getHeight() ?? 0);
        } catch { setX(null); }
      });
    };
    place();
    chart.timeScale().subscribeVisibleLogicalRangeChange(place);
    const iv = setInterval(place, 1000);
    return () => { cancelAnimationFrame(raf); clearInterval(iv); try { chart.timeScale().unsubscribeVisibleLogicalRangeChange(place); } catch { /* gone */ } };
  }, [chart, bars]);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const out = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", esc);
    window.addEventListener("mousedown", out);
    return () => { window.removeEventListener("keydown", esc); window.removeEventListener("mousedown", out); };
  }, [open]);

  if (!chart || x == null) return null;
  // (the left price scale's width, when there is one, puts the pane further right)
  let left = x;
  try { const ls = chart.priceScale("left").width(); if (ls) left += ls; } catch { /* none */ }
  const bg = dark ? "#1e222d" : "#ffffff", fg = dark ? "#d1d4dc" : "#131722", line = dark ? "#363a45" : "#e0e3eb", sub = dark ? "#787b86" : "#6a6d78";
  return (
    <div ref={boxRef}>
      {(hover || open) && <div aria-hidden style={{ position: "absolute", left, top: 0, height: paneH, borderLeft: "1px dashed var(--tv-color-accent)", pointerEvents: "none", zIndex: 6 }} />}
      <button type="button" data-name="live-news-flash" title="News flash" aria-label="News flash"
        onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)} onMouseDown={e => e.stopPropagation()} onClick={() => setOpen(o => !o)}
        style={{ position: "absolute", left: left - 10, bottom: axisH + 4, width: 20, height: 20, borderRadius: "50%", padding: 0, border: "1.5px solid var(--tv-color-accent)", background: bg, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", zIndex: 30 }}>
        <svg width="11" height="11" viewBox="0 0 24 24" fill="var(--tv-color-accent)" stroke="var(--tv-color-accent)" strokeWidth="1.5" strokeLinejoin="round" aria-hidden><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" /></svg>
      </button>
      {open && (
        <div data-name="live-news-popup" onMouseDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}
          style={{ position: "absolute", left: Math.max(8, left - 330), bottom: axisH + 30, width: 340, maxHeight: 360, overflowY: "auto", background: bg, color: fg, border: `1px solid ${line}`, borderRadius: 8, boxShadow: "0 8px 24px rgba(0,0,0,.3)", zIndex: 40, fontSize: 13 }}>
          <div style={{ padding: "10px 12px", borderBottom: `1px solid ${line}`, fontWeight: 600 }}>News flash · {symbol.replace("/", "")}</div>
          {news === null ? <div style={{ padding: 12, color: sub }}>Loading…</div>
            : news.length === 0 ? <div style={{ padding: 12, color: sub }}>No recent news for this symbol.</div>
            : news.slice(0, 10).map(n => (
              <a key={n.id} href={n.link} target="_blank" rel="noopener noreferrer" style={{ display: "block", padding: "8px 12px", borderBottom: `1px solid ${line}`, color: fg, textDecoration: "none" }}>
                <div style={{ fontSize: 11, color: sub }}>{ago(n.at)} · {n.source}</div>
                <div style={{ fontWeight: 600, lineHeight: 1.35 }}>{n.title}</div>
              </a>
            ))}
        </div>
      )}
    </div>
  );
}
