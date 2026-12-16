"use client";
// A referral free-trial link (/claim/<code>, made in admin in someone's name): whose link it is, then,
// signed in, a click claims the trial (2 months of Premium), once per account (backend core/referrals.py)
import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { BACKEND_URL, backendFetch } from "@/lib/backend";
import { setAccess } from "@/lib/access";
import { VcBrand } from "@/app/components/VcLogo";

type Info = { valid: boolean; expired?: boolean; name?: string; days?: number };

export default function ClaimTrial() {
  const { code } = useParams<{ code: string }>();
  const { user, loading } = useAuth();
  const [info, setInfo] = useState<Info | null>(null);
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    fetch(`${BACKEND_URL}/api/users/referral/${encodeURIComponent(code)}/`)
      .then(r => r.json()).then(d => setInfo(d?.valid ? d : { valid: false, expired: !!d?.expired, name: d?.name })).catch(() => setInfo({ valid: false }));
  }, [code]);

  const claim = async () => {
    if (!user) return;
    setState("busy");
    try {
      const r = await backendFetch(`${BACKEND_URL}/api/users/${encodeURIComponent(user.uid)}/referral/claim/`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }),
      });
      const d = await r.json().catch(() => ({}));
      if (d?.access) setAccess(d.access);
      if (r.ok) { setState("done"); return; }
      setState("error"); setMsg(d?.error || "Couldn't claim the trial. Try again.");
    } catch { setState("error"); setMsg("Couldn't reach the server. Try again."); }
  };

  const months = info?.days ? Math.round(info.days / 30) : 2;
  const btn: React.CSSProperties = { display: "inline-flex", alignItems: "center", justifyContent: "center", height: 44, padding: "0 22px", borderRadius: 10, fontSize: 15, fontWeight: 600, textDecoration: "none", cursor: "pointer", border: "none" };
  const primary: React.CSSProperties = { ...btn, background: "#ffffff", color: "#0b0b0d" };
  const secondary: React.CSSProperties = { ...btn, background: "transparent", color: "#f4f4f5", border: "1px solid #3f3f46" };

  return (
    <div data-site-page data-name="claim-trial" style={{ minHeight: "100vh", background: "#0b0b0d", color: "#f4f4f5", display: "flex", flexDirection: "column", alignItems: "center", padding: "32px 20px" }}>
      <a href="/" style={{ textDecoration: "none", color: "inherit", marginBottom: 48 }}><VcBrand /></a>
      <div style={{ width: 460, maxWidth: "100%", background: "#141417", border: "1px solid #27272a", borderRadius: 16, padding: 32, textAlign: "center" }}>
        {!info ? <div style={{ opacity: 0.6 }}>Loading…</div>
          : !info.valid ? (
            <>
              <h1 style={{ fontSize: 22, margin: "0 0 10px" }}>{info.expired ? "This trial link has expired" : "This link isn\u2019t valid"}</h1>
              <p style={{ opacity: 0.7, margin: "0 0 22px", lineHeight: 1.6 }}>{info.expired ? `${info.name ? `${info.name}\u2019s free-trial link` : "This free-trial link"} can\u2019t be claimed any more.` : "The free-trial link was typed wrong or doesn\u2019t exist."}</p>
              <a href="/chart" style={primary}>Open the chart</a>
            </>
          ) : state === "done" ? (
            <>
              <h1 style={{ fontSize: 24, margin: "0 0 10px" }}>Your free trial is on 🎉</h1>
              <p style={{ opacity: 0.75, margin: "0 0 22px", lineHeight: 1.6 }}>{months} months of VelorisCharts Premium: the voice assistant, collabs, prop-firm tools, trading games and more.</p>
              <a href="/chart" style={primary}>Open the chart</a>
            </>
          ) : (
            <>
              <div style={{ fontSize: 13, letterSpacing: "0.08em", textTransform: "uppercase", opacity: 0.6, marginBottom: 10 }}>Invited by {info.name}</div>
              <h1 style={{ fontSize: 26, margin: "0 0 12px", lineHeight: 1.25 }}>Claim {months} months of VelorisCharts Premium, free</h1>
              <p style={{ opacity: 0.75, margin: "0 0 24px", lineHeight: 1.6 }}>The voice assistant, collabs and chats, prop-firm tools, trading games, Flow Radar and more. One free trial per account.</p>
              {loading ? <div style={{ opacity: 0.6 }}>…</div>
                : !user ? (
                  <>
                    <a href={`/login?next=${encodeURIComponent(`/claim/${code}`)}`} style={primary}>Log in to claim</a>
                    <p style={{ fontSize: 13, opacity: 0.6, marginTop: 14 }}>No account yet? Sign up on the same page, then come back here.</p>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={claim} disabled={state === "busy"} style={{ ...primary, opacity: state === "busy" ? 0.6 : 1 }}>{state === "busy" ? "Claiming…" : "Claim my free trial"}</button>
                    {state === "error" && <p role="alert" style={{ color: "#f87171", marginTop: 14 }}>{msg}</p>}
                    <p style={{ fontSize: 13, opacity: 0.6, marginTop: 14 }}>Signed in as {user.email || user.displayName}</p>
                    {state === "error" && <a href="/chart" style={{ ...secondary, marginTop: 6 }}>Open the chart</a>}
                  </>
                )}
            </>
          )}
      </div>
    </div>
  );
}
