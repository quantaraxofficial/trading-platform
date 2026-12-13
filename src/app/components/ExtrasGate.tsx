"use client";

// The community's pages (people, posts, the community home) are for premium accounts whose
// plan includes the extras (the same plan as the replay like the live market): the server refuses
// their requests for anyone else (backend core/access.py extras_only), so the page says why instead.
import React from "react";
import { useAuth } from "@/context/AuthContext";
import { planKnown, usePremiumExtras, useAccess } from "@/lib/access";

export default function ExtrasGate({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const extras = usePremiumExtras();
  useAccess();   // (re-renders when the access arrives)
  if (extras) return <>{children}</>;
  // (still finding out who's signed in and what their plan has)
  if (loading || (user && !planKnown())) return <div data-site-page style={{ minHeight: "100vh", background: "#0b0717" }} />;
  return (
    <div data-site-page data-name="extras-gate"
      style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24,
        background: "linear-gradient(135deg,#1a0b2e,#0b0717)", color: "#e9e3f5", fontFamily: "inherit" }}>
      <div style={{ maxWidth: 440, textAlign: "center" }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, margin: "0 0 12px" }}>Part of the premium plan</h1>
        <p style={{ fontSize: 15, lineHeight: 1.6, color: "var(--tv-color-accent-soft)", margin: "0 0 20px" }}>
          {user
            ? "The community (people and posts) comes with the premium plan that includes the voice assistant and the replay like the live market."
            : "Sign in with a premium account to see the community."}
        </p>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
          {!user && <a href="/login" style={{ padding: "10px 18px", borderRadius: 8, background: "var(--tv-color-accent)", color: "var(--tv-color-on-accent)", textDecoration: "none", fontWeight: 600, whiteSpace: "nowrap" }}>Log in</a>}
          <a href="/contact" style={{ padding: "10px 18px", borderRadius: 8, border: "1px solid var(--tv-color-accent-hover)", color: "#e9e3f5", textDecoration: "none", whiteSpace: "nowrap" }}>Contact us</a>
          <a href="/chart" style={{ padding: "10px 18px", borderRadius: 8, border: "1px solid var(--tv-color-accent-hover)", color: "#e9e3f5", textDecoration: "none", whiteSpace: "nowrap" }}>Open the chart</a>
        </div>
      </div>
    </div>
  );
}
