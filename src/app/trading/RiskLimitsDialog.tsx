"use client";

// Risk limits and the kill switch (premium with live replay): opened from the trading panel's
// shield button, the "tv:risk-limits" event or voice. Limits apply as they're typed; the kill switch
// closes everything and blocks new trades until midnight (trading/riskLimits).

import { useEffect, useState } from "react";
import { riskLimits, killSwitch, releaseKillSwitch, killActive, todaysRealised } from "./riskLimits";
import { engine } from "./store";
import { hasExtras } from "@/lib/access";
import { useEscapeClose } from "@/app/lib/useEscapeClose";
import { registerVoiceFunctions, registerVoiceCommands } from "@/app/lib/voice/registry";

const num = (v: unknown) => { const n = Number(v); return isFinite(n) && n > 0 ? n : null; };

export default function RiskLimitsDialog() {
  const [open, setOpen] = useState(false);
  const r = riskLimits.useValue();
  const [, tick] = useState(0);
  useEffect(() => {
    const on = () => { if (hasExtras()) setOpen(true); };
    window.addEventListener("tv:risk-limits", on);
    registerVoiceCommands("risk-limits", [
      { id: "risk-limits-open", run: on },
      { id: "kill-switch", run: () => { killSwitch(); }, confirm: () => hasExtras() ? "Close every position, cancel all orders and block trading until tomorrow?" : null },
      { id: "kill-switch-off", run: releaseKillSwitch },
    ]);
    registerVoiceFunctions("risk-limits", [{
      name: "set_risk_limits",
      signature: "set_risk_limits(dailyLoss?, maxPositions?, maxQty?, enabled?) sets the paper trading risk limits (0 removes one)",
      run: a => {
        if (!hasExtras()) return "Risk limits are part of premium with live replay";
        const p: Record<string, unknown> = { enabled: a.enabled === undefined ? true : !!a.enabled };
        if (a.dailyLoss !== undefined) p.dailyLossLimit = num(a.dailyLoss);
        if (a.maxPositions !== undefined) p.maxOpenPositions = num(a.maxPositions);
        if (a.maxQty !== undefined) p.maxOrderQty = num(a.maxQty);
        riskLimits.set(p);
        return "Risk limits set";
      },
    }]);
    const unsub = engine.subscribe(() => tick(t => t + 1));
    return () => { window.removeEventListener("tv:risk-limits", on); registerVoiceCommands("risk-limits", null); registerVoiceFunctions("risk-limits", null); unsub(); };
  }, []);
  useEscapeClose(() => setOpen(false), open);
  if (!open) return null;
  const today = todaysRealised();
  const killed = killActive();
  const field = (label: string, key: "dailyLossLimit" | "maxOpenPositions" | "maxOrderQty", hint: string) => (
    <label style={{ display: "flex", alignItems: "center", gap: 10, margin: "8px 0" }}>
      <span style={{ flex: 1 }}>{label}<div style={{ fontSize: 11, color: "var(--tv-legend-args, #787b86)" }}>{hint}</div></span>
      <input type="number" min={0} value={r[key] ?? ""} placeholder="None" data-name={`risk-${key}`}
        onChange={e => riskLimits.set({ [key]: num(e.target.value) } as any)}
        style={{ width: 110, padding: "6px 8px", borderRadius: 6, border: "1px solid var(--tv-color-border, #363a45)", background: "transparent", color: "inherit" }} />
    </label>
  );
  return (
    <div onMouseDown={e => { if (e.target === e.currentTarget) setOpen(false); }}
      style={{ position: "fixed", inset: 0, zIndex: 3000, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,.35)" }}>
      <div role="dialog" aria-label="Risk limits" data-name="risk-limits"
        style={{ width: 400, maxWidth: "calc(100vw - 32px)", background: "var(--tv-color-pane-bg, #1e222d)", color: "var(--tv-color-text, #d1d4dc)", border: "1px solid var(--tv-color-border, #363a45)", borderRadius: 12, boxShadow: "0 12px 40px rgba(0,0,0,.4)", padding: 18, fontSize: 13 }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
          <b style={{ fontSize: 17, flex: 1 }}>Risk limits</b>
          <button type="button" aria-label="Close" onClick={() => setOpen(false)} style={{ background: "none", border: "none", color: "inherit", fontSize: 18, cursor: "pointer" }}>✕</button>
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <input type="checkbox" checked={r.enabled} onChange={e => riskLimits.set({ enabled: e.target.checked })} data-name="risk-enabled" />
          Enforce limits on paper trading orders
        </label>
        {field("Daily loss limit ($)", "dailyLossLimit", `Realised today: ${today < 0 ? "−" : ""}$${Math.abs(today).toFixed(2)}`)}
        {field("Max open positions", "maxOpenPositions", "Symbols with a position at once")}
        {field("Max order quantity", "maxOrderQty", "Units in one order")}
        <div style={{ fontSize: 11, color: "var(--tv-legend-args, #787b86)", margin: "4px 0 14px" }}>Closing and reducing positions always goes through.</div>
        {killed ? (
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <span style={{ flex: 1, color: "#F23645", fontWeight: 600 }}>Kill switch on until midnight</span>
            <button type="button" onClick={releaseKillSwitch} style={{ padding: "8px 12px", borderRadius: 6, border: "1px solid var(--tv-color-border, #363a45)", background: "transparent", color: "inherit", cursor: "pointer" }}>Turn off</button>
          </div>
        ) : (
          <button type="button" data-name="kill-switch"
            onClick={() => { if (window.confirm("Close every position, cancel all orders and block trading until tomorrow?")) killSwitch(); }}
            style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "none", background: "#F23645", color: "#fff", fontWeight: 700, cursor: "pointer" }}>
            Kill switch — close all and stop for today
          </button>
        )}
      </div>
    </div>
  );
}
