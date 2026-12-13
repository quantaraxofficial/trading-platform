"use client";

// Buy / sell messages to Discord (premium with the extras): every executed order of the real accounts
// (not a replay or backtest) posted as a card (green buy, red sell) in the user's Discord channel
// (lib/discordAlerts, backend core/discord_alerts.py). The same wording as Telegram's (tradeMessage).
// On / off in the Discord dialog.
import { useEffect, useRef } from "react";
import { engine } from "./store";
import type { TradeNotice } from "./engine";
import { tradeMessage } from "./telegramTrades";
import { discordSend, discordStatus, setTradesToDiscord, tradesToDiscord } from "../lib/discordAlerts";
import { useAuth } from "@/context/AuthContext";
import { usePremiumExtras } from "@/lib/access";
import { registerVoiceCommands } from "../lib/voice/registry";
import { symbolAllowed } from "../lib/messageFilters";

const GAP_MS = 2100;   // (the server takes one message per channel every 2 s: a burst of fills waits its turn)

export function useDiscordTrades() {
  const { user } = useAuth();
  const premium = usePremiumExtras();
  const uidRef = useRef<string | undefined>(undefined);
  uidRef.current = premium ? user?.uid : undefined;
  useEffect(() => {
    if (!premium) return;
    registerVoiceCommands("discord-trades", [
      { id: "discord-buy-sell-messages-on", run: () => setTradesToDiscord(true) },
      { id: "discord-buy-sell-messages-off", run: () => setTradesToDiscord(false) },
    ]);
    return () => registerVoiceCommands("discord-trades", null);
  }, [premium]);
  // (a channel set up at all: asked once a session)
  const ready = useRef(false);
  useEffect(() => {
    ready.current = false;
    const uid = premium ? user?.uid : undefined;
    if (!uid) return;
    discordStatus(uid).then(st => { ready.current = !!(st.trades || st.alerts); }).catch(() => {});
  }, [premium, user?.uid]);
  useEffect(() => {
    let queue: TradeNotice[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = 0;
    const flush = () => {
      timer = undefined;
      const n = queue.shift();
      const uid = uidRef.current;
      if (!n || !uid) { queue = []; return; }
      last = Date.now();
      const m = tradeMessage(n);
      discordSend(uid, { symbol: n.symbol, title: m.title, text: m.text, price: n.price, dest: "trades", side: n.side });
      if (queue.length) timer = setTimeout(flush, GAP_MS);
    };
    const off = engine.onNotice(n => {
      if (n.kind !== "executed" || engine.inReplay() || !uidRef.current || !ready.current || !tradesToDiscord() || !symbolAllowed(n.symbol)) return;
      queue.push(n);
      if (!timer) timer = setTimeout(flush, Math.max(50, GAP_MS - (Date.now() - last)));
    });
    return () => { off(); if (timer) clearTimeout(timer); };
  }, []);
}
