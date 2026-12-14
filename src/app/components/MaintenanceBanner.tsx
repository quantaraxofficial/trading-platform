"use client";
// The maintenance notice (backend core/models.Maintenance): shown while the main price feed is being
// fixed (automatically while the MT5 account is refused, or switched on in the admin). Checked on
// load and every 2 minutes; the ✕ hides it for this message until the page reloads.
import { useEffect, useState } from "react";
import { BACKEND_URL } from "@/lib/backend";

export default function MaintenanceBanner() {
  const [msg, setMsg] = useState("");
  const [hidden, setHidden] = useState("");
  useEffect(() => {
    let alive = true;
    const check = () => fetch(`${BACKEND_URL}/api/users/maintenance/`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => { if (alive && d) setMsg(d.on ? String(d.message || "") : ""); })
      .catch(() => {});
    check();
    const id = setInterval(() => { if (!document.hidden) check(); }, 120000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  if (!msg || hidden === msg) return null;
  return (
    <div role="status" data-name="maintenance-banner"
      style={{ position: "fixed", top: 8, left: "50%", transform: "translateX(-50%)", zIndex: 10000, maxWidth: "min(720px, calc(100vw - 16px))",
        display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", borderRadius: 8, background: "#2a2e39", color: "#f0f3fa",
        border: "1px solid #f7a600", boxShadow: "0 6px 20px rgba(0,0,0,.4)", fontSize: 13, lineHeight: 1.4 }}>
      <span aria-hidden style={{ color: "#f7a600", fontSize: 16 }}>⚠</span>
      <span>{msg}</span>
      <button type="button" aria-label="Hide" onClick={() => setHidden(msg)}
        style={{ marginLeft: 4, border: 0, background: "transparent", color: "#b2b5be", cursor: "pointer", fontSize: 14, padding: 2 }}>✕</button>
    </div>
  );
}
