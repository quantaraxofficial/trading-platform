"use client";

// Google sign-in for the phone apps, opened in the phone's browser (Google refuses it inside an app's
// WebView): the visitor picks their Google account here, and the browser hands Google's token back to
// the app (velorischarts://auth), which signs its chart page in with it (AuthContext signInWithGoogle).
import { useEffect, useState } from "react";
import { signInWithPopup, signOut, GoogleAuthProvider } from "firebase/auth";
import { auth, googleProvider } from "@/lib/firebase";
import { reportFailure } from "@/lib/requestTracker";

export default function AppGoogle() {
  const [state, setState] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const s = new URLSearchParams(location.search).get("state") || "";
    setState(/^[A-Za-z0-9-]{8,64}$/.test(s) ? s : "");
  }, []);

  const go = async () => {
    setBusy(true); setMsg("");
    try {
      const res = await signInWithPopup(auth, googleProvider);
      const token = GoogleAuthProvider.credentialFromResult(res)?.idToken;
      await signOut(auth).catch(() => {});   // (only the app stays signed in)
      if (!token) throw new Error("Google didn't send a sign-in token");
      setMsg("Signed in. Going back to the app…");
      location.href = `velorischarts://auth?state=${encodeURIComponent(state)}&token=${encodeURIComponent(token)}`;
    } catch (e: any) {
      reportFailure({ path: "/app-google", method: "UI", status_code: 0,
        reason_code: e?.code === "auth/popup-closed-by-user" ? "app_google_popup_closed" : e?.code === "auth/popup-blocked" ? "app_google_popup_blocked" : "app_google_failed",
        reason_message: `Google sign-in for the app (phone's browser): ${e?.code || e?.message || "error"}` });
      setMsg(e?.code === "auth/popup-closed-by-user" ? "The Google window was closed. Try again." : (e?.message || "Couldn't sign in"));
    } finally { setBusy(false); }
  };

  return (
    <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", background: "#0b0b12", color: "#e5e7eb", padding: 24, fontFamily: "system-ui, sans-serif" }}>
      <div style={{ width: 360, maxWidth: "100%", textAlign: "center" }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 8 }}>Sign in to the app</h1>
        {state ? <>
          <p style={{ fontSize: 15, color: "#a1a1aa", marginBottom: 22 }}>Choose your Google account. You&apos;ll go straight back to the app.</p>
          <button type="button" onClick={go} disabled={busy} data-name="app-google-continue"
            style={{ width: "100%", height: 48, borderRadius: 10, border: "1px solid #3f3f46", background: "#18181b", color: "#fff", fontSize: 16, fontWeight: 600, cursor: "pointer" }}>
            {busy ? "Signing in…" : "Continue with Google"}
          </button>
        </> : <p style={{ fontSize: 15, color: "#a1a1aa" }}>Open this from the app&apos;s sign-in page.</p>}
        {msg && <p style={{ marginTop: 16, fontSize: 14 }}>{msg}</p>}
      </div>
    </div>
  );
}
