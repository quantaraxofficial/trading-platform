"use client";

// Buy / sell messages to Telegram (premium with the extras): every executed order of the real
// accounts (not a replay or backtest) goes to the linked Telegram chat, through the site's alerts bot
// (lib/telegramAlerts, backend core/telegram_alerts.py): side, symbol, quantity, the fill price and,
// for an entry, its stop loss and take profit. On / off in the Telegram dialog.
import { useEffect, useRef } from "react";
import { engine } from "./store";
import { positionViews, type TradeNotice } from "./engine";
import { formatPrice, formatQty } from "./instruments";
import { sentToast, telegramSend, telegramStatus } from "../lib/telegramAlerts";
import { useAuth } from "@/context/AuthContext";
import { usePremiumExtras } from "@/lib/access";
import { registerVoiceCommands } from "../lib/voice/registry";
import { setSignalsUser, symbolAllowed, tradeToSite } from "../lib/messageFilters";

const KEY = "tv:tgTrades";
export const tradesToTelegram = () => { try { return localStorage.getItem(KEY) !== "0"; } catch { return true; } };
export const setTradesToTelegram = (on: boolean) => { try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* storage off */ } };

const GAP_MS = 2100;   // (the bot takes one message per user every 2 s: a burst of fills waits its turn)

export function tradeMessage(n: TradeNotice): { title: string; text: string } {
  const p = (v?: number) => (v === undefined || !isFinite(v) ? "—" : formatPrice(v, n.precision));
  const side = n.side === "buy" ? "Buy" : "Sell";
  const exit = n.orderLabel === "Take Profit" || n.orderLabel === "Stop Loss";
  if (exit) {
    return { title: `${n.orderLabel} hit: ${n.symbol}`, text: `${side} ${formatQty(n.qty)} ${n.symbol} closed at ${p(n.price)}` };
  }
  // its exits: the position's stop loss and take profit orders, attached as it filled
  const pos = positionViews(engine.getState()).find(v => v.symbol === n.symbol);
  // a fill against the position (none left, or the other side): a close, not an entry
  if (!pos || pos.side !== n.side) {
    return { title: `Closed: ${n.symbol}`, text: `${side} ${formatQty(n.qty)} ${n.symbol} closed at ${p(n.price)}${pos ? ` (${formatQty(pos.qty)} still open)` : ""}` };
  }
  const lines = [`${side} ${formatQty(n.qty)} ${n.symbol} (${n.orderLabel.toLowerCase()} order)`, `Entry: ${p(n.price)}`];
  const sl = pos?.slOrders.map(o => o.stopPrice ?? o.limitPrice).filter((v): v is number => v !== undefined) ?? [];
  const tp = pos?.tpOrders.map(o => o.limitPrice ?? o.stopPrice).filter((v): v is number => v !== undefined) ?? [];
  lines.push(`SL: ${sl.length ? sl.map(p).join(", ") : "none"}`);
  lines.push(`TP: ${tp.length ? tp.map(p).join(", ") : "none"}`);
  return { title: `${side} ${n.symbol}`, text: lines.join("\n") };
}

export function useTelegramTrades() {
  const { user } = useAuth();
  const premium = usePremiumExtras();
  const uidRef = useRef<string | undefined>(undefined);
  uidRef.current = premium ? user?.uid : undefined;
  const premiumRef = useRef(premium);
  premiumRef.current = premium;
  useEffect(() => { setSignalsUser(premium ? user?.uid ?? null : null); }, [premium, user?.uid]);
  // voice: "send my buys and sells to Telegram" / "stop trade messages on Telegram"
  useEffect(() => {
    if (!premium) return;
    registerVoiceCommands("telegram-trades", [
      { id: "telegram-buy-sell-messages-on", run: () => setTradesToTelegram(true) },
      { id: "telegram-buy-sell-messages-off", run: () => setTradesToTelegram(false) },
    ]);
    return () => registerVoiceCommands("telegram-trades", null);
  }, [premium]);
  // (whether Telegram is set up at all: asked once a session, not from this browser's memory — linking
  // on another address of the site left it unknown here)
  const ready = useRef(false);
  useEffect(() => {
    ready.current = false;
    const uid = premium ? user?.uid : undefined;
    if (!uid) return;
    telegramStatus(uid).then(st => {
      ready.current = st.configured && (st.linked || !!st.trades_chat);
      if (st.blocked) sentToast("Telegram disconnected: the bot was blocked or the chat deleted. Link it again from the Telegram button.");
    }).catch(() => {});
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
      telegramSend(uid, { symbol: n.symbol, title: m.title, text: m.text, price: n.price, dest: "trades" });
      if (queue.length) timer = setTimeout(flush, GAP_MS);
    };
    const off = engine.onNotice(n => {
      if (n.kind !== "executed" || engine.inReplay() || !uidRef.current || !symbolAllowed(n.symbol)) return;
      // (to the chosen chats on this site too, lib/messageFilters)
      if (premiumRef.current) { const m = tradeMessage(n); tradeToSite(uidRef.current, n.symbol, m.title, m.text, n.side); }
      if (!ready.current || !tradesToTelegram()) return;
      queue.push(n);
      // (after the fill's exits are attached: the same tick)
      if (!timer) timer = setTimeout(flush, Math.max(50, GAP_MS - (Date.now() - last)));
    });
    return () => { off(); if (timer) clearTimeout(timer); };
  }, []);
}
