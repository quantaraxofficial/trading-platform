"use client";

import { createPortal } from "react-dom";
import React, { useState, useEffect, useRef, useCallback } from "react";
import { Search, X } from "lucide-react";
import { useEscapeClose } from "../lib/useEscapeClose";
import { displaySymbol } from "@/app/lib/symbolDisplay";
import { CRYPTO_PAIRS, isCryptoSymbol } from "@/app/lib/cryptoSymbols";
import { NSE_INDICES } from "@/app/lib/nseSymbols";
import { hasExtras } from "@/lib/access";
import { OWN_DATA_ONLY, isOwnSymbol } from "@/app/lib/ownData";
import { VANTAGE_SYMBOLS } from "@/app/lib/vantageFeed";

interface SymbolItem {
  symbol: string;
  name: string;
  type: string;
  exchange: string;
  icon?: string;
  color?: string;
}

// Futures codes (no futures data yet: Enter on one says so)
const FUTURES_ROOTS = new Set(["nq", "es", "ym", "rty", "mnq", "mes", "cl", "gc", "si", "hg", "ng", "zb", "zn", "zc", "zs", "zw", "6e", "6j", "6b"]);

const SYMBOLS: SymbolItem[] = [
  { symbol: "XAU/USD", name: "Gold", type: "commodity cfd", exchange: "", color: "#f7b500" },   // (no exchange name: the prices are Vantage's)
  { symbol: "AAPL", name: "Apple Inc.", type: "stock", exchange: "NASDAQ", color: "#000000" },
  { symbol: "TSLA", name: "Tesla, Inc.", type: "stock", exchange: "NASDAQ", color: "#e31d1a" },
  { symbol: "SPY", name: "SPDR S&P 500 ETF TRUST", type: "fund etf", exchange: "NYSE Arca", color: "#000000" },
  { symbol: "NVDA", name: "NVIDIA Corporation", type: "stock", exchange: "NASDAQ", color: "#76b900" },
  { symbol: "MSFT", name: "Microsoft Corporation", type: "stock", exchange: "NASDAQ", color: "#00a4ef" },
  { symbol: "AMZN", name: "Amazon.com, Inc.", type: "stock", exchange: "NASDAQ", color: "#ff9900" },
  { symbol: "GOOGL", name: "Alphabet Inc.", type: "stock", exchange: "NASDAQ", color: "#4285f4" },
];
// Our Binance pairs (lib/cryptoFeed: our own 1-second data, live from Binance). The first two show in
// the starting list, all of them under Crypto and when searched for
// NSE indices, live from Angel One into our own store (lib/nseSymbols): premium with live replay
const NSE_ITEMS: SymbolItem[] = NSE_INDICES.map(i => ({ symbol: i.symbol, name: i.name, type: "index", exchange: "NSE", color: "#1d4ed8" }));
// Gold's Dukascopy prices, a chart of their own beside our Vantage gold (premium with live replay)
const DUKAS_ITEMS: SymbolItem[] = [{ symbol: "XAUUSD.DUKAS", name: "Gold · Dukascopy", type: "commodity cfd", exchange: "Dukascopy", color: "#f7b500" }];
// Our own forex and metals (VelorisCharts lists only these besides crypto, NSE and Dukascopy gold)
const OWN_FX_ITEMS: SymbolItem[] = Array.from(VANTAGE_SYMBOLS).filter(s => /^[A-Z]{6}$/.test(s) && s !== "XAUUSD")
  .map(s => ({ symbol: `${s.slice(0, 3)}/${s.slice(3)}`, name: `${s.slice(0, 3)} / ${s.slice(3)}`, type: /^XA[GU]/.test(s) ? "commodity cfd" : "physical currency", exchange: "", color: "#9598a1" }));
const CRYPTO_ITEMS: SymbolItem[] = CRYPTO_PAIRS.map(p => ({ symbol: p.symbol, name: p.name, type: "spot crypto", exchange: "Binance", color: "#f0b90b" }));

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
// The provider's instrument types, as the dialog's categories
function categoryOf(type: string): string {
  const t = type.toLowerCase();
  if (/etf|fund|trust/.test(t)) return "Funds";
  if (/stock|share|depositary|reit/.test(t)) return "Stocks";
  if (/future/.test(t)) return "Futures";
  if (/currency|forex|precious metal|commodity/.test(t)) return "Forex";
  if (/digital|crypto/.test(t)) return "Crypto";
  if (/index/.test(t)) return "Indices";
  if (/bond/.test(t)) return "Bonds";
  if (/option/.test(t)) return "Options";
  return "All";
}

const CATEGORIES = ["All", "Stocks", "Funds", "Futures", "Forex", "Crypto", "Indices", "Bonds", "Economy", "Options"];

interface SymbolSearchProps {
  onClose: () => void;
  onSelect: (symbol: string) => void;
  initialSearch?: string;
}

export default function SymbolSearch({ onClose, onSelect, initialSearch = "" }: SymbolSearchProps) {
  useEscapeClose(onClose);
  const [search, setSearch] = useState(initialSearch);
  const [activeCategory, setActiveCategory] = useState("All");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    // Move cursor to end of initial text
    const len = initialSearch.length;
    if (len > 0) {
      setTimeout(() => inputRef.current?.setSelectionRange(len, len), 0);
    }
  }, []);

  // Matching ignores "/", spaces and case: "xauusd" finds XAU/USD, "eur usd" EUR/USD
  const q = search.trim();
  const nq = norm(q);
  const local = [...(OWN_DATA_ONLY ? [...SYMBOLS.filter(x => isOwnSymbol(x.symbol)), ...OWN_FX_ITEMS] : SYMBOLS), ...(hasExtras() ? [...DUKAS_ITEMS, ...NSE_ITEMS] : []), ...(nq || activeCategory === "Crypto" ? CRYPTO_ITEMS : CRYPTO_ITEMS.slice(0, 2))]
    .map(s => ({ s, rank: !nq ? 2 : norm(s.symbol) === nq ? 0 : norm(s.symbol).startsWith(nq) ? 1 : norm(s.symbol).includes(nq) || s.name.toLowerCase().includes(q.toLowerCase()) ? 2 : -1 }))
    .filter(x => x.rank >= 0).sort((a, b) => a.rank - b.rank).map(x => x.s);
  // …plus everything the data provider knows (any symbol), fetched as you type
  const [remote, setRemote] = useState<{ q: string; items: SymbolItem[] }>({ q: "", items: [] });
  const searchRemote = useCallback(async (query: string): Promise<SymbolItem[]> => {
    try {
      const d = await (await fetch(`/api/symbol-search?q=${encodeURIComponent(query)}`)).json();
      // (crypto only from our own Binance data: the provider's crypto results are left out)
      const items: SymbolItem[] = (d.data || []).map((h: any) => ({ symbol: h.symbol, name: h.name, type: String(h.type || "").toLowerCase(), exchange: h.exchange }))
        .filter((h: SymbolItem) => categoryOf(h.type) !== "Crypto" && !isCryptoSymbol(h.symbol));
      setRemote({ q: query, items });
      return items;
    } catch { return []; }
  }, []);
  useEffect(() => {
    if (!q || OWN_DATA_ONLY) { setRemote({ q: "", items: [] }); return; }
    const t = setTimeout(() => { searchRemote(q); }, 250);
    return () => clearTimeout(t);
  }, [q, searchRemote]);
  const merged = [...local, ...(remote.q === q && !OWN_DATA_ONLY ? remote.items.filter(r => !local.some(l => norm(l.symbol) === norm(r.symbol))) : [])];
  const filteredSymbols = merged.filter(s => activeCategory === "All" || categoryOf(s.type) === activeCategory);

  // ↑ / ↓ move the highlight, Enter opens it — with nothing listed yet, the provider's best match
  const [active, setActive] = useState(0);
  useEffect(() => { setActive(0); }, [q, activeCategory]);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" }); }, [active]);
  const onKeyDown = async (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(i => Math.min(filteredSymbols.length - 1, i + 1)); return; }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive(i => Math.max(0, i - 1)); return; }
    if (e.key !== "Enter" || !q) return;
    e.preventDefault();
    const noMarket = () => window.dispatchEvent(new CustomEvent("tv:toast", { detail: { text: `No market called "${q.toUpperCase()}" is available. Futures (NQ, ES, CL…) aren't offered yet: try the index or an ETF, e.g. QQQ for the Nasdaq 100.` } }));
    // (a futures code typed and Enter, not one picked from the list: said, not a fund that merely starts with it)
    if (active === 0 && FUTURES_ROOTS.has(nq) && !merged.some(s => norm(s.symbol) === nq)) { noMarket(); return; }
    const pick = filteredSymbols[active] && (active > 0 || norm(filteredSymbols[active].symbol) === nq || remote.q === q) ? filteredSymbols[active] : null;
    if (pick) { onSelect(pick.symbol); return; }
    const exact = merged.find(s => norm(s.symbol) === nq);
    if (exact) { onSelect(exact.symbol); return; }
    const items = OWN_DATA_ONLY ? [] : await searchRemote(q);
    const best = items.find(s => norm(s.symbol) === nq) || items[0] || filteredSymbols[0];
    // nothing the data provider knows (futures such as NQ or ES, a typo): said, not opened as an
    // empty chart that waits for candles that never come
    if (!best) { noMarket(); return; }
    onSelect(best.symbol);
  };

  // As TradingView's (measured on TV Desktop): no title or footer, a translucent blurred 840 px panel
  // with 20 px corners over an undimmed page, a borderless 16 px field with Clear, 28 px pill tabs,
  // two-line 58 px rows (symbol; name + type badge) with the typed letters in blue, exchange right
  const dark = typeof document === "undefined" || document.documentElement.getAttribute("data-theme") !== "light";
  const C = dark
    ? { panel: "rgba(19,19,19,.85)", text: "#dbdbdb", sub: "#b8b8b8", muted: "#707070", tab: "#222", tabOn: "#f2f2f2", tabOnText: "#000", hover: "rgba(255,255,255,.06)", icon: "#222", iconText: "#636363", badge: "rgba(184,184,184,.2)" }
    : { panel: "rgba(255,255,255,.88)", text: "#0f0f0f", sub: "#4a4a4a", muted: "#8c8c8c", tab: "#f0f0f0", tabOn: "#0f0f0f", tabOnText: "#fff", hover: "rgba(0,0,0,.05)", icon: "#f0f0f0", iconText: "#8c8c8c", badge: "rgba(74,74,74,.12)" };
  const hl = (text: string) => {
    const t = String(text || ""), k = search.trim();
    const at = k ? t.toLowerCase().indexOf(k.toLowerCase()) : -1;
    if (at < 0) return t;
    return <>{t.slice(0, at)}<em style={{ fontStyle: "normal", color: "#2962ff" }}>{t.slice(at, at + k.length)}</em>{t.slice(at + k.length)}</>;
  };

  // (in document.body, so panels with their own layers, like the Pine Editor, can't cover it)
  return createPortal(
    <div style={{ position: "fixed", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", zIndex: 10000 }} onClick={onClose}>
      <div data-name="symbol-search-dialog" role="dialog" aria-label="Symbol search"
        style={{
          width: "min(840px, calc(100vw - 16px))", height: "min(680px, calc(100vh - 32px))",
          background: C.panel, backdropFilter: "blur(15px) saturate(.75)", WebkitBackdropFilter: "blur(15px) saturate(.75)",
          borderRadius: 20, display: "flex", flexDirection: "column", overflow: "hidden", color: C.sub, fontSize: 14,
          boxShadow: "inset 0 0 0 1px rgba(140,140,140,.1), 0 0 2px #000, 0 8px 32px rgba(0,0,0,.45)",
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Search field */}
        <div style={{ padding: "16px 20px 4px", display: "flex", alignItems: "center", gap: 10, height: 60, boxSizing: "border-box" }}>
          <Search size={20} color={C.sub} />
          <input
            ref={inputRef}
            type="text"
            placeholder="Symbol, ISIN, or CUSIP"
            value={search}
            onChange={e => setSearch(e.target.value)}
            onKeyDown={onKeyDown}
            aria-label="Symbol search"
            style={{ flex: 1, minWidth: 0, height: 24, border: "none", outline: "none", background: "transparent", padding: 0, fontSize: 16, color: C.text }}
          />
          {search && (
            <button type="button" onClick={() => { setSearch(""); inputRef.current?.focus(); }}
              style={{ background: "none", border: "none", cursor: "pointer", color: C.muted, fontSize: 14, padding: "0 4px" }}>Clear</button>
          )}
          <button type="button" onClick={onClose} aria-label="Close"
            style={{ background: "none", border: "none", cursor: "pointer", color: C.muted, display: "flex", padding: 4 }}>
            <X size={18} />
          </button>
        </div>

        {/* Categories */}
        <div style={{ padding: "12px 20px", display: "flex", gap: 8, overflowX: "auto", whiteSpace: "nowrap", scrollbarWidth: "none", flexShrink: 0 }}>
          {CATEGORIES.map(cat => {
            const on = activeCategory === cat;
            return (
              <button key={cat} type="button" onClick={() => setActiveCategory(cat)}
                style={{
                  height: 28, padding: "0 11px", borderRadius: 14, fontSize: 14, fontWeight: 400, cursor: "pointer",
                  border: `1px solid ${on ? C.tabOn : C.tab}`, background: on ? C.tabOn : C.tab, color: on ? C.tabOnText : C.sub,
                }}>
                {cat}
              </button>
            );
          })}
        </div>

        {/* Results */}
        <div ref={listRef} role="listbox" aria-label="Symbols" style={{ flex: 1, overflowY: "auto", paddingBottom: 8 }}>
          {filteredSymbols.length === 0 && q && (
            <div style={{ padding: "24px 20px", textAlign: "center", color: C.muted, fontSize: 14 }}>
              {remote.q === q ? "No symbols match your criteria" : "Searching…"}
            </div>
          )}
          {filteredSymbols.map((s, i) => (
            <div
              key={s.symbol + s.exchange + i}
              role="option"
              aria-selected={i === active}
              data-index={i}
              onClick={() => onSelect(s.symbol)}
              style={{ display: "flex", alignItems: "center", gap: 16, minHeight: 58, padding: "8px 20px", boxSizing: "border-box", cursor: "pointer", background: i === active ? C.hover : "transparent" }}
              onMouseEnter={() => setActive(i)}
            >
              <div style={{
                width: 36, height: 36, borderRadius: "50%", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
                background: s.color || C.icon, color: s.color ? "#fff" : C.iconText, fontWeight: 700, fontSize: 13,
              }}>
                {s.symbol.substring(0, 2)}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 16, color: C.text, lineHeight: "19px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{hl(displaySymbol(s.symbol))}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, lineHeight: "15px", marginTop: 2, color: C.sub, minWidth: 0 }}>
                  <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{hl(s.name)}</span>
                  {s.type && <span style={{ flexShrink: 0, fontSize: 8, fontWeight: 700, lineHeight: "10px", padding: "1px 4px", borderRadius: 3, letterSpacing: ".5px", textTransform: "uppercase", background: C.badge, color: C.sub }}>{s.type}</span>}
                </div>
              </div>
              {s.exchange && <span style={{ flexShrink: 0, fontSize: 13, color: C.sub }}>{s.exchange}</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  , document.body);
}
