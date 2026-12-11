"use client";

// While a trading game is played in one tab, every other TradePilot tab in the browser is locked
// (no second chart to look ahead on), and the game is told one was opened (counted for the
// organiser). Other websites can't be seen by any site: leaving the game window is counted by the
// game tab itself (components/games/GamePlayer).

import { useEffect, useState } from "react";
import { gamePlay } from "@/app/lib/games";

export default function GameTabGuard() {
  const [game, setGame] = useState<string | null>(null);
  useEffect(() => {
    let bc: BroadcastChannel | null = null;
    try { bc = new BroadcastChannel("tp-game"); } catch { return; }
    let last = 0, told = false;
    bc.onmessage = ev => {
      const m = ev.data || {};
      // (the tab playing the game is never locked)
      if (gamePlay.get().phase === "playing") return;
      if (m.type === "playing") {
        last = Date.now();
        setGame(m.name || "A trading game");
        if (!told) { told = true; bc?.postMessage({ type: "other-tab" }); }
      } else if (m.type === "ended") { setGame(null); told = false; }
    };
    // (the game tab closed without saying: unlocked a few seconds later)
    const t = setInterval(() => { if (last && Date.now() - last > 6000) { last = 0; told = false; setGame(null); } }, 2000);
    return () => { clearInterval(t); bc?.close(); };
  }, []);
  if (!game) return null;
  return (
    <div role="dialog" aria-label="Locked while a game is played" data-name="game-tab-lock"
      style={{ position: "fixed", inset: 0, zIndex: 100000, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(10,12,18,.96)", color: "#e6e9f0", fontFamily: "inherit" }}>
      <div style={{ textAlign: "center", maxWidth: 420, padding: 24 }}>
        <div style={{ fontSize: 44 }} aria-hidden>🔒</div>
        <div style={{ fontSize: 20, fontWeight: 700, margin: "10px 0 6px" }}>{game} is being played in another tab</div>
        <div style={{ color: "#8f96a8", fontSize: 14 }}>Other TradePilot tabs are locked until the game ends. Opening this one was noted for the organiser. Go back to the game's tab to carry on.</div>
      </div>
    </div>
  );
}
