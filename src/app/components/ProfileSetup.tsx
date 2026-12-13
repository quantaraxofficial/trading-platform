"use client";

// Profile setup after the first sign-in (Google or email), as students asked (like TradeFXBook's
// onboarding): four steps — profile, how they found us, their trading, their markets — with a live
// preview of their card on the left and "Finish later" on every step. What they pick is real:
// the name goes on their account, username / bio / photo on their public profile (community/social),
// the symbols they trade into their watchlist, and the rest is kept in "tv:onboarding" (synced, so
// it isn't asked again on another device; lib/cloudSync). "Set up my profile" by voice opens it again.

import React, { useEffect, useRef, useState } from "react";
import { updateProfile } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { cloudSyncReady } from "../lib/cloudSync";
import { mySettings, updateMySettings, uploadAvatar } from "../community/social";
import { wl } from "./watchlist/store";
import { isOwnSymbol } from "../lib/ownData";
import { registerVoiceCommands } from "../lib/voice/registry";
import { useEscapeClose } from "../lib/useEscapeClose";
import { usePathname } from "next/navigation";

const KEY = "tv:onboarding";
const LATER_DAYS = 7;
type Answers = {
  country?: string; found?: string; toolNow?: string; experience?: string; results?: string; style?: string;
  markets?: string[]; symbols?: string[]; sessions?: string[];
};
type Saved = { v: 1; done?: boolean; laterUntil?: number; answers?: Answers };
const read = (): Saved | null => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };
const write = (s: Saved) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage off */ } };

const FOUND = ["YouTube", "Instagram", "X (Twitter)", "Telegram or Discord", "Google search", "ChatGPT or AI search", "Friend or mentor", "An ad", "Somewhere else"];
const TOOLS = ["TradingView", "MT4 / MT5", "cTrader", "My broker's app", "Nothing yet", "Something else"];
const EXPERIENCE: [string, string][] = [["Just starting", "Under 6 months"], ["Building", "6 to 24 months"], ["Experienced", "2 to 5 years"], ["Veteran", "5+ years"]];
const RESULTS: [string, string][] = [["Still learning", "Mostly demo or small size"], ["Not profitable yet", "Losing more than winning"], ["Around breakeven", "Close, but not consistent"], ["Consistently profitable", "Looking to scale"]];
const STYLES: [string, string][] = [["Scalper", "Minutes"], ["Day trader", "Intraday"], ["Swing", "Days to weeks"], ["Position", "Weeks or longer"]];
const MARKETS: [string, string][] = [["forex", "Forex"], ["metals", "Gold and metals"], ["indices", "Indices"], ["crypto", "Crypto"], ["stocks", "Stocks"], ["energy", "Oil and energy"]];
const SYMBOLS = ["XAU/USD", "XAG/USD", "EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD", "USD/CAD", "NZD/USD", "USD/CHF", "BTCUSDT", "ETHUSDT", "SOLUSDT"];
const SESSIONS: [string, string][] = [["Asian", "Tokyo, Sydney"], ["London", "Europe"], ["New York", "US"]];
const COUNTRIES = ["IN", "US", "GB", "AE", "SG", "AU", "CA", "DE", "FR", "NL", "ZA", "NG", "KE", "PK", "BD", "LK", "NP", "MY", "ID", "PH", "TH", "VN", "JP", "HK", "SA", "QA", "KW", "OM", "BH", "EG", "TR", "IT", "ES", "PT", "PL", "IE", "CH", "SE", "NO", "DK", "BR", "MX", "AR", "NZ"];
const countryName = (c: string) => { try { return new Intl.DisplayNames(undefined, { type: "region" }).of(c) || c; } catch { return c; } };
const STEPS = ["Profile", "Discovery", "Your trading", "Markets"];

export const openProfileSetup = () => window.dispatchEvent(new CustomEvent("tv:profile-setup"));

export default function ProfileSetup() {
  const { user, userData } = useAuth();
  const uid = user?.uid || null;
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [a, setA] = useState<Answers>({});
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);   // a preview of the picked file
  const file = useRef<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // (username, bio and photo are free for every account: the backend lets anyone set their own.
  // Not shown over the pages where they sign in or claim their trial: it waits for the next page)
  const social = true;
  const path = usePathname() || "";
  const signInPage = /^\/(login|signup|claim|forgot)/.test(path);

  // Signed in: once their synced settings are down, ask if they haven't done it (or "later" has passed)
  useEffect(() => {
    if (!uid) { setOpen(false); return; }
    if (signInPage) return;
    let gone = false;
    cloudSyncReady().then(() => {
      if (gone) return;
      const s = read();
      if (s?.done || (s?.laterUntil && s.laterUntil > Date.now())) return;
      setOpen(true);
    });
    return () => { gone = true; };
  }, [uid, signInPage]);
  useEffect(() => {
    const f = () => { if (uid) { setStep(0); setOpen(true); } };
    window.addEventListener("tv:profile-setup", f);
    registerVoiceCommands("profile-setup", [{ id: "profile-setup", run: f }]);
    return () => { window.removeEventListener("tv:profile-setup", f); registerVoiceCommands("profile-setup", null); };
  }, [uid]);
  // What they have already (their name, public profile, earlier answers)
  useEffect(() => {
    if (!open || !uid) return;
    setA(read()?.answers || {});
    setName(user?.displayName || userData?.name || "");
    if (social) mySettings(uid).then(me => { setUsername(me.username || ""); setBio(me.bio || ""); }).catch(() => { /* fine: empty */ });
  }, [open, uid, social]);   // eslint-disable-line react-hooks/exhaustive-deps

  const later = () => { write({ ...(read() || { v: 1 }), v: 1, answers: a, laterUntil: Date.now() + LATER_DAYS * 864e5 }); setOpen(false); };
  useEscapeClose(later, open);

  const toggle = (k: "markets" | "symbols" | "sessions", v: string) =>
    setA(p => { const cur = p[k] || []; return { ...p, [k]: cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v] }; });

  // Step 1 saves the profile itself (its own errors: a username taken…)
  const saveProfile = async () => {
    if (!uid) return false;
    setError(null);
    try {
      const n = name.trim();
      if (n && auth.currentUser && n !== auth.currentUser.displayName) await updateProfile(auth.currentUser, { displayName: n });
      if (social) {
        const patch: Record<string, string> = { bio: bio.trim() };
        if (username.trim()) patch.username = username.trim();
        await updateMySettings(uid, patch as any);
        if (file.current) { await uploadAvatar(uid, file.current); file.current = null; }
      }
      return true;
    } catch (e: any) { setError(e?.message || "Couldn't save the profile"); return false; }
  };
  const next = async () => {
    if (saving) return;
    setSaving(true);
    try {
      if (step === 0 && !(await saveProfile())) return;
      if (step < STEPS.length - 1) { setStep(step + 1); return; }
      // done: the symbols they trade go into their watchlist
      for (const s of a.symbols || []) { try { wl.addSymbol(s); } catch { /* already there */ } }
      write({ v: 1, done: true, answers: a });
      window.dispatchEvent(new CustomEvent("tv:toast", { detail: { text: "Profile set up. Your symbols are in your watchlist" } }));
      setOpen(false);
    } finally { setSaving(false); }
  };

  if (!open || !uid) return null;
  const shown = name.trim() || user?.email?.split("@")[0] || "Trader";
  const initials = shown.split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase()).join("");
  const avatar = photo || (userData?.avatar ? `${process.env.NEXT_PUBLIC_BACKEND_URL || ""}${userData.avatar}` : user?.photoURL) || null;

  const chip = (on: boolean, label: string, onClick: () => void, sub?: string) => (
    <button key={label} type="button" onClick={onClick} className={`ps-chip${on ? " on" : ""}`}><span>{label}</span>{sub && <small>{sub}</small>}</button>
  );
  const one = (k: keyof Answers, v: string) => setA(p => ({ ...p, [k]: p[k] === v ? undefined : v }));

  return (
    <div className="ps-backdrop" role="dialog" aria-modal="true" aria-label="Set up your profile" data-name="profile-setup">
      <div className="ps-card">
        <aside className="ps-side">
          <div className="ps-preview">
            <div className="ps-prev-head">
              {avatar ? <img src={avatar} alt="" referrerPolicy="no-referrer" /> : <span className="ps-initials">{initials}</span>}
              <div><b>{shown}</b><small>{username ? `@${username.replace(/^@/, "")}` : "@username"}</small></div>
            </div>
            {bio && <p className="ps-prev-bio">{bio}</p>}
            <div className="ps-prev-tags">
              {a.country && <span>{countryName(a.country)}</span>}
              {a.style && <span>{a.style}</span>}
              {a.experience && <span>{a.experience}</span>}
              {(a.markets || []).map(m => <span key={m}>{MARKETS.find(x => x[0] === m)?.[1]}</span>)}
            </div>
            {!!(a.symbols || []).length && <div className="ps-prev-syms">{a.symbols!.map(s => <span key={s}>{s}</span>)}</div>}
          </div>
          <div className="ps-progress">
            <small>Step {step + 1} of {STEPS.length} · {STEPS[step]}</small>
            <div className="ps-bar"><i style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} /></div>
            <small className="ps-hint">Takes about a minute. You can change all of this later.</small>
          </div>
        </aside>
        <section className="ps-main">
          <button type="button" className="ps-later" onClick={later}>Finish later</button>
          {step === 0 && (<>
            <h2>Let&apos;s set up your profile</h2>
            <p className="ps-sub">This is how other traders see you on VelorisCharts.</p>
            {social && <div className="ps-photo">
              {avatar ? <img src={avatar} alt="" referrerPolicy="no-referrer" /> : <span className="ps-initials">{initials}</span>}
              <label className="ps-link">Change photo<input type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) { file.current = f; setPhoto(URL.createObjectURL(f)); } }} /></label>
              <small>JPG or PNG</small>
            </div>}
            <div className={social ? "ps-row" : ""}>
              <label>Display name<input value={name} maxLength={60} onChange={e => setName(e.target.value)} /></label>
              {social && <label>Username<input value={username} maxLength={30} placeholder="yourname" onChange={e => setUsername(e.target.value.replace(/[^A-Za-z0-9_]/g, "").toLowerCase())} /></label>}
            </div>
            {social && <label>Bio <small>(optional)</small><textarea value={bio} maxLength={300} rows={2} placeholder="Your style, your markets, what you're working on" onChange={e => setBio(e.target.value)} /></label>}
            <label>Trading from
              <select value={a.country || ""} onChange={e => setA(p => ({ ...p, country: e.target.value || undefined }))}>
                <option value="">Choose a country</option>
                {COUNTRIES.map(c => <option key={c} value={c}>{countryName(c)}</option>)}
              </select>
            </label>
          </>)}
          {step === 1 && (<>
            <h2>How did you find VelorisCharts?</h2>
            <p className="ps-sub">One tap. It tells us where traders like you hang out.</p>
            <div className="ps-grid3">{FOUND.map(f => chip(a.found === f, f, () => one("found", f)))}</div>
            <h4>What do you chart or journal with today?</h4>
            <div className="ps-grid3">{TOOLS.map(f => chip(a.toolNow === f, f, () => one("toolNow", f)))}</div>
          </>)}
          {step === 2 && (<>
            <h2>Where are you in your trading?</h2>
            <p className="ps-sub">So tips and tours meet you at your level.</p>
            <h4>How long have you been trading?</h4>
            <div className="ps-grid4">{EXPERIENCE.map(([l, s]) => chip(a.experience === l, l, () => one("experience", l), s))}</div>
            <h4>How are your results right now?</h4>
            <div className="ps-grid2">{RESULTS.map(([l, s]) => chip(a.results === l, l, () => one("results", l), s))}</div>
            <h4>Trading style</h4>
            <div className="ps-grid4">{STYLES.map(([l, s]) => chip(a.style === l, l, () => one("style", l), s))}</div>
          </>)}
          {step === 3 && (<>
            <h2>What do you trade?</h2>
            <p className="ps-sub">The symbols you pick go into your watchlist.</p>
            <h4>Markets</h4>
            <div className="ps-grid3">{MARKETS.map(([k, l]) => chip((a.markets || []).includes(k), l, () => toggle("markets", k)))}</div>
            <h4>Your main symbols</h4>
            <div className="ps-grid4">{SYMBOLS.filter(isOwnSymbol).map(s => chip((a.symbols || []).includes(s), s, () => toggle("symbols", s)))}</div>
            <h4>Sessions you trade</h4>
            <div className="ps-grid3">{SESSIONS.map(([l, s]) => chip((a.sessions || []).includes(l), l, () => toggle("sessions", l), s))}</div>
          </>)}
          {error && <div className="ps-error" role="alert">{error}</div>}
          <div className="ps-foot">
            {step > 0 ? <button type="button" className="ps-back" onClick={() => setStep(step - 1)}>← Back</button> : <span />}
            <button type="button" className="ps-next" data-name="profile-setup-next" disabled={saving} onClick={next}>{saving ? "Saving…" : step === STEPS.length - 1 ? "Finish" : "Continue →"}</button>
          </div>
        </section>
      </div>
    </div>
  );
}
