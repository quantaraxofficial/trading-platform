"use client";

// A strict game (restrict.strict), while it's played:
//  - full screen: the chart is covered until the player goes full screen (a click: browsers allow
//    full screen only on one), and the replay can't move;
//  - Esc and F11 are locked (Chrome's Keyboard Lock: Esc then has to be held for 2 s to leave full
//    screen — no site can take that away; F11 is swallowed);
//  - leaving full screen anyway: 10 seconds to come back, else disqualified (core/games.py game_play
//    disqualifies on fs_out); leaving the window or tab: disqualified at once (GamePlayer counts it);
//  - the internet going: not held against them; the chart is covered and the replay frozen until it's
//    back, and the time offline is reported to the organiser.

import { useEffect, useRef, useState } from "react";
import { gameRules } from "@/app/lib/games";

export type StrictCounts = { fs_out: number; offline: number; offline_seconds: number };
const GRACE_S = 10;

export default function GameStrict({ counts, onChange, frozenByGame }: { counts: React.MutableRefObject<StrictCounts>; onChange: () => void; frozenByGame: boolean }) {
  const [full, setFull] = useState(() => !!document.fullscreenElement);
  const [entered, setEntered] = useState(false);       // (they went full screen once)
  const [online, setOnline] = useState(() => navigator.onLine);
  const [left, setLeft] = useState<number | null>(null);   // seconds left to come back
  const offSince = useRef<number | null>(null);

  // full screen, and the keys locked while in it
  useEffect(() => {
    const onFs = () => {
      const now = !!document.fullscreenElement;
      setFull(now);
      if (now) {
        setEntered(true); setLeft(null);
        try { void (navigator as any).keyboard?.lock?.(["Escape", "F11"]); } catch { /* not Chrome */ }
      }
    };
    const keys = (e: KeyboardEvent) => {
      if (e.key === "F11" || (e.key === "Escape" && document.fullscreenElement)) { e.preventDefault(); e.stopPropagation(); }
    };
    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("keydown", keys, true);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      window.removeEventListener("keydown", keys, true);
      try { (navigator as any).keyboard?.unlock?.(); } catch { /* */ }
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    };
  }, []);

  // left full screen after being in it: the countdown, then out
  useEffect(() => {
    if (!entered || full || !online) { setLeft(null); return; }
    setLeft(GRACE_S);
    const t = setInterval(() => setLeft(s => {
      if (s === null) return s;
      if (s <= 1) { clearInterval(t); counts.current = { ...counts.current, fs_out: counts.current.fs_out + 1 }; onChange(); return 0; }
      return s - 1;
    }), 1000);
    return () => clearInterval(t);
  }, [entered, full, online]);   // eslint-disable-line react-hooks/exhaustive-deps

  // the internet: paused while it's gone
  useEffect(() => {
    const off = () => { setOnline(false); if (offSince.current === null) { offSince.current = Date.now(); counts.current = { ...counts.current, offline: counts.current.offline + 1 }; } };
    const on = () => {
      setOnline(true);
      if (offSince.current !== null) { counts.current = { ...counts.current, offline_seconds: counts.current.offline_seconds + Math.round((Date.now() - offSince.current) / 1000) }; offSince.current = null; }
      onChange();
    };
    if (!navigator.onLine) off();
    window.addEventListener("offline", off); window.addEventListener("online", on);
    return () => { window.removeEventListener("offline", off); window.removeEventListener("online", on); };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const blocked = !online || !full;
  useEffect(() => { gameRules.freezeReplay(frozenByGame || blocked); }, [blocked, frozenByGame]);
  useEffect(() => () => gameRules.freezeReplay(frozenByGame), []);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!blocked) return null;
  const goFull = () => { void document.documentElement.requestFullscreen({ navigationUI: "hide" } as any).catch(() => {}); };
  return (
    <div data-name="game-strict-cover" style={{ position: "fixed", inset: 0, zIndex: 2147483000, background: "rgba(10,12,18,.94)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", padding: 24 }}>
      <div style={{ maxWidth: 440 }}>
        {!online ? <>
          <div style={{ fontSize: 40 }}>📡</div>
          <h2 style={{ margin: "8px 0" }}>Connection lost</h2>
          <p style={{ opacity: .8 }}>Your game is paused and this doesn't count against you. It carries on when you're back online.</p>
        </> : left !== null ? <>
          <div style={{ fontSize: 56, fontWeight: 700, color: left <= 3 ? "#f23645" : "#ffb74d" }}>{left}</div>
          <h2 style={{ margin: "8px 0" }}>Back to full screen</h2>
          <p style={{ opacity: .8 }}>This is a strict game: leaving full screen disqualifies you in {left} second{left === 1 ? "" : "s"}.</p>
          <button type="button" onClick={goFull} data-name="game-strict-full" style={{ marginTop: 10, background: "#2962ff", color: "#fff", border: "none", borderRadius: 8, padding: "10px 20px", fontSize: 15, cursor: "pointer" }}>Go back to full screen</button>
        </> : <>
          <div style={{ fontSize: 40 }}>🔒</div>
          <h2 style={{ margin: "8px 0" }}>Strict game: full screen</h2>
          <p style={{ opacity: .8 }}>This game is played in full screen. Esc and F11 are locked. Leaving full screen, the window or this tab disqualifies you. Losing the internet doesn't: the game pauses until it's back.</p>
          <button type="button" onClick={goFull} data-name="game-strict-full" style={{ marginTop: 10, background: "#2962ff", color: "#fff", border: "none", borderRadius: 8, padding: "10px 20px", fontSize: 15, cursor: "pointer" }}>Go full screen and play</button>
        </>}
      </div>
    </div>
  );
}
