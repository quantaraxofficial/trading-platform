"use client";

// The weekly recap's toast (lib/weeklyRecap): on any page, once a week when last week had closed
// trades, a toast in the bottom-right corner; clicking it opens the report (/recap). It closes by
// itself after 20 seconds, or with ✕, and is not shown again for that week.
import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { markRecapSeen, recapSeen, weeklyRecap } from "../lib/weeklyRecap";

export default function WeeklyRecapToast() {
  const { user } = useAuth();
  const path = usePathname();
  const [toast, setToast] = useState<{ key: string; net: number; trades: number; winRate: number } | null>(null);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!user || path?.startsWith("/recap")) return;
    // (a few seconds in, so it doesn't land on top of the page loading)
    const t = setTimeout(() => {
      const r = weeklyRecap();
      if (!r.week.trades || recapSeen(r.weekKey)) return;
      setToast({ key: r.weekKey, net: r.week.net, trades: r.week.trades, winRate: r.week.winRate });
    }, 4000);
    return () => clearTimeout(t);
  }, [user, path]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => close(), 20000);
    return () => clearTimeout(t);
  }, [toast]);   // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => { if (!toast) return; markRecapSeen(toast.key); setLeaving(true); setTimeout(() => { setToast(null); setLeaving(false); }, 250); };
  if (!toast) return null;
  const up = toast.net >= 0;
  return (
    <div role="status" data-testid="weekly-recap-toast"
      style={{ position: "fixed", right: 18, bottom: 18, zIndex: 9000, width: 340, maxWidth: "calc(100vw - 36px)", borderRadius: 12, overflow: "hidden",
        background: "#160c26", color: "#fff", border: "1px solid rgba(180,180,190,.5)", boxShadow: "0 14px 40px rgba(0,0,0,.5)",
        transform: leaving ? "translateY(20px)" : "none", opacity: leaving ? 0 : 1, transition: "all .25s", animation: "tpRecapIn .35s ease-out" }}>
      <style>{`@keyframes tpRecapIn { from { transform: translateY(30px); opacity: 0 } to { transform: none; opacity: 1 } } @keyframes tpRecapBar { from { width: 100% } to { width: 0 } }`}</style>
      <button type="button" onClick={() => { markRecapSeen(toast.key); window.location.href = "/recap"; }}
        style={{ display: "flex", gap: 12, alignItems: "center", width: "100%", padding: "14px 40px 14px 14px", background: "none", border: 0, color: "inherit", textAlign: "left", cursor: "pointer" }}>
        <span aria-hidden style={{ fontSize: 26 }}>📊</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <b style={{ display: "block", fontSize: 14 }}>Your weekly recap is ready</b>
          <span style={{ fontSize: 13, color: "var(--tv-color-accent-soft)" }}>
            {toast.trades} trade{toast.trades === 1 ? "" : "s"} · <span style={{ color: up ? "#34d399" : "#f87171" }}>{up ? "+" : "-"}${Math.abs(toast.net).toLocaleString(undefined, { maximumFractionDigits: 2 })}</span> · {toast.winRate.toFixed(0)}% won — see the full analysis
          </span>
        </span>
      </button>
      <button type="button" aria-label="Close" onClick={close} style={{ position: "absolute", top: 8, right: 8, background: "none", border: 0, color: "var(--tv-color-accent-soft)", fontSize: 18, cursor: "pointer" }}>×</button>
      <div aria-hidden style={{ height: 3, background: "var(--tv-color-accent)", animation: "tpRecapBar 20s linear forwards" }} />
    </div>
  );
}
