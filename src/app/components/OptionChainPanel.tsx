"use client";

// NSE option chain (premium with live replay), on NIFTY 50 / BANKNIFTY / FINNIFTY charts: the nearest
// expiry's strikes around the index — calls on the left, puts on the right: open interest and its
// change since the day's start, volume, last price and its change, best bid / ask — the at-the-money
// strike marked, in-the-money sides shaded, the put/call ratio and max pain. From Angel One's market
// data, refreshed every minute in market hours (pipeline/marketdata/angel_one.py option-chain →
// core/market.py option_chain); the panel asks every 30 s while it's open.

import { useEffect, useState } from "react";
import { BACKEND_URL } from "@/lib/backend";
import { hasExtras } from "@/lib/access";
import { useEscapeClose } from "@/app/lib/useEscapeClose";
import { registerVoiceFunctions, VoiceQuestion } from "@/app/lib/voice/registry";

type Side = { ltp?: number; chg?: number; vol?: number; oi?: number; oiChg?: number; bid?: number; ask?: number } | null;
type Chain = { symbol: string; expiry: string; spot: number; t: number; rows: { strike: number; ce: Side; pe: Side }[] };

const UNDERLYING: Record<string, string> = { NIFTY50: "NIFTY", BANKNIFTY: "BANKNIFTY", FINNIFTY: "FINNIFTY" };
export const optionChainUnderlying = (symbol: string) => UNDERLYING[(symbol || "").replace(/[^A-Z0-9]/gi, "").toUpperCase()] || null;

const n = (v?: number, d = 0) => (v == null || !isFinite(v) ? "–" : v.toLocaleString("en-IN", { maximumFractionDigits: d, minimumFractionDigits: d }));
const k = (v?: number) => (v == null ? "–" : Math.abs(v) >= 1e7 ? `${(v / 1e7).toFixed(2)}Cr` : Math.abs(v) >= 1e5 ? `${(v / 1e5).toFixed(2)}L` : Math.abs(v) >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : String(v));

export default function OptionChainPanel({ symbol, dark }: { symbol: string; dark: boolean }) {
  const under = optionChainUnderlying(symbol);
  const [open, setOpen] = useState(false);
  const [chain, setChain] = useState<Chain | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const allowed = !!under && hasExtras();
  // Esc closes it (the site's shared Esc stack: the topmost open thing closes first)
  useEscapeClose(() => setOpen(false), open);

  useEffect(() => {
    if (!open || !under) return;
    let gone = false;
    const load = () => fetch(`${BACKEND_URL}/api/users/option-chain/?symbol=${under}`, { cache: "no-store" })
      .then(r => r.json().then(d => ({ ok: r.ok, d })))
      .then(({ ok, d }) => { if (gone) return; if (ok) { setChain(d); setErr(null); } else setErr(d?.error || "No option chain yet"); }, () => { if (!gone) setErr("The option chain couldn't be reached"); });
    load();
    const iv = setInterval(load, 30_000);
    return () => { gone = true; clearInterval(iv); };
  }, [open, under]);

  // voice: "open the option chain"
  useEffect(() => {
    registerVoiceFunctions("option-chain", [{
      name: "option_chain",
      signature: "option_chain(open?) opens (or closes, open false) the NSE option chain on a NIFTY 50 / BANKNIFTY / FINNIFTY chart",
      run: (a: any) => {
        if (!hasExtras()) throw new VoiceQuestion("The option chain comes with premium with live replay.");
        if (!optionChainUnderlying(symbol)) throw new VoiceQuestion("The option chain is for NIFTY 50, BANKNIFTY and FINNIFTY charts. Shall I open NIFTY 50?");
        const on = a.open === undefined ? true : a.open === true || /^(true|yes|open|on|1)$/i.test(String(a.open));
        setOpen(on);
        return on ? "The option chain is open." : "Option chain closed.";
      },
    }]);
    return () => registerVoiceFunctions("option-chain", null);
  }, [symbol]);

  if (!allowed) return null;
  const bg = dark ? "#1e222d" : "#ffffff", fg = dark ? "#d1d4dc" : "#131722", line = dark ? "#363a45" : "#e0e3eb", sub = dark ? "#787b86" : "#6a6d78";
  const itm = dark ? "rgba(255,193,7,0.07)" : "rgba(255,193,7,0.12)";

  const body = () => {
    if (err && !chain) return <div style={{ padding: 16, color: sub }}>{err}</div>;
    if (!chain) return <div style={{ padding: 16, color: sub }}>Loading…</div>;
    const rows = chain.rows;
    const atm = rows.reduce((b, r) => (Math.abs(r.strike - chain.spot) < Math.abs(b.strike - chain.spot) ? r : b), rows[0]);
    const ceOI = rows.reduce((a, r) => a + (r.ce?.oi || 0), 0), peOI = rows.reduce((a, r) => a + (r.pe?.oi || 0), 0);
    // max pain: the strike where option buyers lose the most (writers pay the least)
    let pain = rows[0]?.strike, best = Infinity;
    for (const x of rows) {
      let paid = 0;
      for (const r of rows) { paid += Math.max(0, x.strike - r.strike) * (r.ce?.oi || 0) + Math.max(0, r.strike - x.strike) * (r.pe?.oi || 0); }
      if (paid < best) { best = paid; pain = x.strike; }
    }
    const maxOI = Math.max(1, ...rows.map(r => Math.max(r.ce?.oi || 0, r.pe?.oi || 0)));
    const oiCell = (v: number | undefined, call: boolean, shade?: string) => (
      <td style={{ padding: "3px 6px", textAlign: "right", position: "relative", background: shade }}>
        <div style={{ position: "absolute", top: 3, bottom: 3, [call ? "right" : "left"]: 0, width: `${((v || 0) / maxOI) * 100}%`, background: call ? "rgba(242,54,69,0.18)" : "rgba(8,153,129,0.18)" } as any} />
        <span style={{ position: "relative" }}>{k(v)}</span>
      </td>);
    const chgCell = (v?: number, shade?: string) => <td style={{ padding: "3px 6px", textAlign: "right", background: shade, color: (v || 0) > 0 ? "#089981" : (v || 0) < 0 ? "#F23645" : sub }}>{v ? (v > 0 ? "+" : "") + k(v) : "–"}</td>;
    const cell = (v: React.ReactNode, shade?: string, extra?: React.CSSProperties) => <td style={{ padding: "3px 6px", textAlign: "right", background: shade, ...extra }}>{v}</td>;
    return (<>
      <div style={{ display: "flex", gap: 16, padding: "8px 12px", borderBottom: `1px solid ${line}`, fontSize: 12, flexWrap: "wrap" }}>
        <span>{chain.symbol} <b>{n(chain.spot, 2)}</b></span>
        <span style={{ color: sub }}>Expiry <b style={{ color: fg }}>{new Date(chain.expiry).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</b></span>
        <span style={{ color: sub }}>PCR <b style={{ color: fg }}>{ceOI ? (peOI / ceOI).toFixed(2) : "–"}</b></span>
        <span style={{ color: sub }}>Max pain <b style={{ color: fg }}>{n(pain)}</b></span>
        <span style={{ color: sub, marginLeft: "auto" }}>Updated {new Date(chain.t).toLocaleTimeString("en-IN")}</span>
      </div>
      <div style={{ overflow: "auto", flex: 1 }}>
        <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 12, fontVariantNumeric: "tabular-nums" }}>
          <thead style={{ position: "sticky", top: 0, background: bg }}>
            <tr style={{ color: sub }}><th colSpan={6} style={{ padding: 4, color: "#F23645" }}>CALLS</th><th /><th colSpan={6} style={{ padding: 4, color: "#089981" }}>PUTS</th></tr>
            <tr style={{ color: sub, borderBottom: `1px solid ${line}` }}>
              {["OI", "Chg OI", "Volume", "Bid", "Ask", "LTP"].map(h => <th key={"c" + h} style={{ padding: "3px 6px", textAlign: "right", fontWeight: 500 }}>{h}</th>)}
              <th style={{ padding: "3px 6px" }}>Strike</th>
              {["LTP", "Bid", "Ask", "Volume", "Chg OI", "OI"].map(h => <th key={"p" + h} style={{ padding: "3px 6px", textAlign: "right", fontWeight: 500 }}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map(r => {
              const cItm = r.strike < chain.spot, pItm = r.strike > chain.spot, isAtm = r === atm;
              return (
                <tr key={r.strike} style={{ borderBottom: `1px solid ${line}`, outline: isAtm ? "1px solid #2962FF" : undefined }}>
                  {oiCell(r.ce?.oi, true, cItm ? itm : undefined)}{chgCell(r.ce?.oiChg, cItm ? itm : undefined)}{cell(k(r.ce?.vol), cItm ? itm : undefined)}
                  {cell(n(r.ce?.bid, 2), cItm ? itm : undefined)}{cell(n(r.ce?.ask, 2), cItm ? itm : undefined)}
                  {cell(<b>{n(r.ce?.ltp, 2)}</b>, cItm ? itm : undefined, { color: (r.ce?.chg || 0) >= 0 ? "#089981" : "#F23645" })}
                  <td style={{ padding: "3px 10px", textAlign: "center", fontWeight: 700, background: isAtm ? "rgba(41,98,255,0.15)" : dark ? "#2a2e39" : "#f0f3fa" }}>{n(r.strike)}</td>
                  {cell(<b>{n(r.pe?.ltp, 2)}</b>, pItm ? itm : undefined, { color: (r.pe?.chg || 0) >= 0 ? "#089981" : "#F23645" })}
                  {cell(n(r.pe?.bid, 2), pItm ? itm : undefined)}{cell(n(r.pe?.ask, 2), pItm ? itm : undefined)}{cell(k(r.pe?.vol), pItm ? itm : undefined)}
                  {chgCell(r.pe?.oiChg, pItm ? itm : undefined)}{oiCell(r.pe?.oi, false, pItm ? itm : undefined)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{ padding: "4px 12px", fontSize: 11, color: sub, borderTop: `1px solid ${line}` }}>Angel One market data · OI change since the day's first reading · refreshed every minute in market hours</div>
    </>);
  };

  return (<>
    <button type="button" data-name="option-chain-button" onClick={() => setOpen(o => !o)} onMouseDown={e => e.stopPropagation()}
      style={{ position: "absolute", top: 6, right: 160, zIndex: 20, fontSize: 12, padding: "3px 8px", borderRadius: 4, cursor: "pointer", border: `1px solid ${line}`, background: open ? "#2962FF" : bg, color: open ? "#fff" : fg }}>Option chain</button>
    {open && (
      <div data-name="option-chain-panel" onMouseDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}
        style={{ position: "absolute", top: 36, right: 70, bottom: 36, width: "min(980px, calc(100% - 90px))", zIndex: 21, display: "flex", flexDirection: "column", background: bg, color: fg, border: `1px solid ${line}`, borderRadius: 6, boxShadow: "0 8px 24px rgba(0,0,0,0.3)" }}>
        <div style={{ display: "flex", alignItems: "center", padding: "8px 12px", borderBottom: `1px solid ${line}` }}>
          <b style={{ flex: 1 }}>Option chain · {under}</b>
          <button type="button" aria-label="Close" onClick={() => setOpen(false)} style={{ background: "none", border: "none", color: sub, cursor: "pointer", fontSize: 16 }}>✕</button>
        </div>
        {body()}
      </div>
    )}
  </>);
}
