"use client";

import React, { useEffect, useState } from "react";
import { useEscapeClose } from "../lib/useEscapeClose";

// "Signed in on another device": one device per account (core/views.py sync_user). Opened by
// AuthContext (tv:device-limit) when a sign-in is refused because the account is in use elsewhere.
export default function DeviceLimitDialog() {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    // (the server's own reason: one device, or an account's limit of several)
    const on = (e: Event) => { setMessage(String((e as CustomEvent).detail?.message || "")); setOpen(true); };
    window.addEventListener("tv:device-limit", on);
    return () => window.removeEventListener("tv:device-limit", on);
  }, []);
  if (!open) return null;
  return <Dialog message={message} onClose={() => setOpen(false)} />;
}

function Dialog({ message, onClose }: { message: string; onClose: () => void }) {
  useEscapeClose(onClose);
  const p: React.CSSProperties = { fontSize: 15, lineHeight: "22px", margin: "0 0 10px" };
  return (
    <div onMouseDown={onClose} style={{ position: "fixed", inset: 0, zIndex: 10060, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.15)", padding: 16 }}>
      <div
        role="dialog"
        aria-label="Signed in on another device"
        onMouseDown={e => e.stopPropagation()}
        style={{
          position: "relative", width: 460, maxWidth: "100%", maxHeight: "100%", overflowY: "auto", boxSizing: "border-box", padding: "36px 36px 32px", borderRadius: 8,
          background: "var(--tv-color-pane-bg, #ffffff)", color: "var(--tv-hdr-text, #131722)", boxShadow: "0 2px 12px rgba(0,0,0,0.3)",
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif",
        }}
      >
        <button type="button" aria-label="Close" onClick={onClose}
          style={{ position: "absolute", top: 14, right: 14, width: 34, height: 34, border: "none", background: "transparent", color: "inherit", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 6 }}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M1 1l16 16M17 1L1 17" /></svg>
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 20, fontWeight: 700, lineHeight: "28px", marginBottom: 14, paddingRight: 30 }}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden style={{ flexShrink: 0 }}>
            <rect x="2.5" y="4" width="13" height="10" rx="1.5" /><path d="M6 18h6M9 14v4" /><rect x="17" y="8" width="5" height="11" rx="1" />
          </svg>
          Signed in on another device
        </div>
        {message
          ? <p style={p}>{message}</p>
          : <><p style={p}>This account is already signed in on another device. Only <b>one device</b> can use an account at a time.</p>
              <p style={p}>To use it here, sign out on the other device first (account menu → Sign out), then sign in again.</p></>}
        <p style={{ ...p, marginBottom: 0, color: "var(--tv-legend-args, #787b86)" }}>Don&apos;t have the other device any more? Contact us and we&apos;ll sign it out for you.</p>
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 28 }}>
          <button type="button" onClick={onClose} autoFocus
            style={{ height: 34, padding: "0 18px", borderRadius: 6, fontSize: 15, fontWeight: 500, cursor: "pointer", border: "none", background: "var(--tv-hdr-text, #131722)", color: "var(--tv-color-pane-bg, #ffffff)" }}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
