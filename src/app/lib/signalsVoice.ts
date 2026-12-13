"use client";

// Voice for Signals and filters (premium; lib/messageFilters): which symbols, where strategy signals
// go, which strategies send, which chats on the site get them, which tab sends. Each says what it did.
import { useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { usePremiumExtras } from "@/lib/access";
import { registerVoiceFunctions, VoiceQuestion, type VoiceArgs } from "./voice/registry";
import { getMessagePrefs, parseSymbols, setMessagePrefs, thisTabId, signalTabsNow, type SiteTarget } from "./messageFilters";
import { collabApi } from "./collab/session";
import { sentToast } from "./telegramAlerts";

const yes = (v: VoiceArgs[string]) => v === true || /^(on|yes|true|1|enable|start)$/i.test(String(v ?? "").trim());
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// The chats on the site, as Signals and filters lists them
async function siteChats(uid: string): Promise<SiteTarget[]> {
  const [groups, rooms, dms] = await Promise.all([
    collabApi<{ groups: { token: string; name: string }[] }>(uid, "groups/").then(d => d.groups || []).catch(() => []),
    collabApi<{ rooms: { token: string; name: string; pending?: boolean }[] }>(uid, "rooms/").then(d => (d.rooms || []).filter(r => !r.pending)).catch(() => []),
    collabApi<{ conversations: { token: string; partner: { uid: string; name: string } }[] }>(uid, "dms/").then(d => d.conversations || []).catch(() => []),
  ]);
  return [
    ...groups.map(g => ({ kind: "group" as const, token: g.token, name: g.name })),
    ...rooms.map(r => ({ kind: "collab" as const, token: r.token, name: r.name || "Collab" })),
    ...dms.map(c => ({ kind: "dm" as const, token: c.token, partner: c.partner.uid, name: c.partner.name })),
  ];
}

export function useSignalsVoice() {
  const { user } = useAuth();
  const premium = usePremiumExtras();
  useEffect(() => {
    const uid = user?.uid;
    if (!premium || !uid) return;
    registerVoiceFunctions("signals", [
      {
        name: "signals_symbols",
        signature: "signals_symbols(mode, symbols?) which symbols' buy / sell messages and strategy signals are sent: mode all | only | except, symbols comma separated (\"only send gold and bitcoin signals\", \"send everything except EURUSD\", \"all symbols\")",
        run: a => {
          const mode = String(a.mode || "all").toLowerCase();
          if (mode === "all") { setMessagePrefs({ mode: "all" }); return "Signals and trade messages are sent for every symbol."; }
          if (mode !== "only" && mode !== "except") throw new VoiceQuestion("Only some symbols, or all except some?");
          const list = parseSymbols(String(a.symbols || ""));
          if (!list.length) throw new VoiceQuestion(mode === "only" ? "Which symbols should send?" : "Which symbols should be left out?");
          setMessagePrefs({ mode, symbols: list });
          return mode === "only" ? `Only ${list.join(", ")} send now.` : `Everything except ${list.join(", ")} sends now.`;
        },
      },
      {
        name: "signals_destination",
        signature: "signals_destination(place, on) strategy signals to telegram | discord | both on or off (\"send strategy signals to Telegram and Discord\", \"stop signals on Discord\")",
        run: a => {
          const place = String(a.place || "").toLowerCase();
          const on = yes(a.on ?? true);
          const tg = place.includes("telegram") || place === "both";
          const dc = place.includes("discord") || place === "both";
          if (!tg && !dc) throw new VoiceQuestion("Telegram, Discord or both?");
          setMessagePrefs({ ...(tg ? { signalsTelegram: on } : {}), ...(dc ? { signalsDiscord: on } : {}) });
          const where = [tg && "Telegram", dc && "Discord"].filter(Boolean).join(" and ");
          sentToast(`Strategy signals ${on ? "on" : "off"} for ${where}`);
          return `Strategy signals ${on ? "go to" : "no longer go to"} ${where}.`;
        },
      },
      {
        name: "signals_strategy",
        signature: "signals_strategy(name, on) whether one strategy's signals are sent (\"stop signals from MACD Strategy\", \"send signals from RSI strategy again\")",
        run: a => {
          const p = getMessagePrefs();
          const q = norm(String(a.name || ""));
          const name = p.strategies.find(n => norm(n) === q) || p.strategies.find(n => norm(n).includes(q) || q.includes(norm(n)));
          if (!name) throw new VoiceQuestion(p.strategies.length ? `Which strategy? ${p.strategies.slice(0, 6).join(", ")}.` : "No strategy has run on your charts yet.");
          const on = yes(a.on ?? true);
          setMessagePrefs({ mutedStrategies: on ? p.mutedStrategies.filter(n => n !== name) : Array.from(new Set([...p.mutedStrategies, name])) });
          return `${name} ${on ? "sends its signals" : "won't send signals"} now.`;
        },
      },
      {
        name: "signals_chat",
        signature: "signals_chat(name, on) post strategy signals in a group chat, collab or private chat on the site, or stop (\"send signals to XAUUSD analysis\", \"stop signals in my trading group\")",
        run: async a => {
          const q = norm(String(a.name || ""));
          if (!q) throw new VoiceQuestion("Which chat?");
          const chats = await siteChats(uid);
          const hits = chats.filter(c => norm(c.name) === q);
          const found = hits.length ? hits : chats.filter(c => norm(c.name).includes(q));
          if (!found.length) throw new VoiceQuestion(`I can't find a chat called ${a.name}.`);
          const t = found[0];
          const on = yes(a.on ?? true);
          const p = getMessagePrefs();
          const same = (x: SiteTarget) => x.kind === t.kind && x.token === t.token && x.partner === t.partner;
          setMessagePrefs({ siteTargets: on ? [...p.siteTargets.filter(x => !same(x)), t] : p.siteTargets.filter(x => !same(x)) });
          sentToast(on ? `Connected: signals will be posted in ${t.name}` : `Disconnected: nothing more is posted in ${t.name}`);
          return on ? `Signals will be posted in ${t.name}.` : `Signals stop in ${t.name}.`;
        },
      },
      {
        name: "signals_chats_content",
        signature: "signals_chats_content(signals?, trades?) what the site's chats get: strategy signals and / or buy and sell messages, each on or off (\"post my buys and sells in the chats too\")",
        run: a => {
          const patch: { siteSignals?: boolean; siteTrades?: boolean } = {};
          if (a.signals !== undefined) patch.siteSignals = yes(a.signals);
          if (a.trades !== undefined) patch.siteTrades = yes(a.trades);
          if (!Object.keys(patch).length) throw new VoiceQuestion("Strategy signals, buy and sell messages, or both?");
          setMessagePrefs(patch);
          const p = getMessagePrefs();
          return `Chats get ${[p.siteSignals && "strategy signals", p.siteTrades && "buy and sell messages"].filter(Boolean).join(" and ") || "nothing"}.`;
        },
      },
      {
        name: "signals_tab",
        signature: "signals_tab(which) which open chart tab sends strategy signals: every | this | a tab number | a symbol shown in a tab (\"only this tab sends signals\", \"signals from every tab\", \"signals from the gold tab\")",
        run: a => {
          const w = String(a.which ?? "every").toLowerCase().trim();
          if (!w || w === "every" || w === "all") { setMessagePrefs({ signalTab: null }); return "Every tab sends signals."; }
          if (w === "this" || w === "current") { setMessagePrefs({ signalTab: thisTabId() }); return "Only this tab sends signals now; if it's closed, its signals stop."; }
          const tabs = signalTabsNow();
          const n = Number(w);
          const t = Number.isInteger(n) && n >= 1 ? tabs[n - 1] : tabs.find(x => norm(x.label).includes(norm(w)) || (w.includes("gold") && /XAU/i.test(x.label)));
          if (!t) throw new VoiceQuestion(`Which tab? ${tabs.map((x, i) => `tab ${i + 1}, ${x.label}`).join("; ")}.`);
          setMessagePrefs({ signalTab: t.id });
          return `Only the ${t.label} tab sends signals now.`;
        },
      },
    ]);
    return () => registerVoiceFunctions("signals", null);
  }, [premium, user?.uid]);
}
