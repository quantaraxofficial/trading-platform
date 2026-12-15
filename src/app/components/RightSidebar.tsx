"use client";

import { setScreenerDock, toggleScreenerDock, useScreenerDock } from "./ScreenerDock";
import { TOURS, startTour } from "../lib/tours";
import { FLOAT_EVENT } from "../lib/floatingPanels";
import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Wallet, Keyboard, Mail, Info, Tag, MessageCircle, BarChart3, Users, Compass, Trophy, Filter } from "lucide-react";
import {
  TVPineIcon,
  TVWatchlistIcon,
  TVAlertsIcon,
  TVObjectTreeIcon,
  TVHelpIcon,
  TVProductsIcon,
  TVIndicatorsIcon,
  TVReplayIcon,
  TVCalendarIcon,
} from "./icons/TVIcons";
import { useEscapeClose } from "../lib/useEscapeClose";
import { useAlerts } from "@/context/AlertsContext";
import { useCollab } from "../lib/collab/session";
import { CollabIcon } from "./collab/icons";
import { useDms } from "../lib/collab/dms";
import { useNotifications } from "../community/NotificationsPanel";
import { BacktestSessionsIcon } from "./BacktestSessionsPanel";
import { calendarDock, toggleCalendar } from "../lib/economicCalendar";
import { VoiceAssistantIcon } from "./VoicePanel";
import { useVoice, setVoiceUser } from "../lib/voice/assistant";
import { useExtra, usePremiumExtras, useAccess, featureOff } from "@/lib/access";
import { useAuth } from "@/context/AuthContext";

// Trading Agent — a small chat-bubble glyph (1px lines like the TradingView icons)
function TVAgentIcon({ size = 28, ...props }: any) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" {...props}>
      <path d="M4 5h16v10H9l-4 4v-4H4Z" vectorEffect="non-scaling-stroke" />
      <circle cx="9" cy="10" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="12" cy="10" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="15" cy="10" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

type MenuItem = { icon: React.ReactNode; label: string; hint?: string; onClick: () => void } | "divider";

interface RightSidebarProps {
  // The panel shown beside the toolbar, or null when that panel is collapsed
  activePanel: string | null;
  onPanelChange: (panelId: string) => void;
  onOpenPineEditor?: () => void;
  onOpenReplay?: () => void;
  onOpenShortcuts?: () => void;
  // Pine Editor is open (its button shows as selected, and clicking it closes the editor)
  pineOpen?: boolean;
}

// TradingView's right toolbar: the panel switches at the top (Watchlist, Alerts, Object
// tree), the tools anchored at the bottom (Pine, our Trading Agent, Products) and Help
// Center in the corner. Clicking the open panel's button again collapses the panel.
export default function RightSidebar({ activePanel, onPanelChange, onOpenPineEditor, onOpenReplay, onOpenShortcuts, pineOpen = false }: RightSidebarProps) {
  const router = useRouter();
  const [menu, setMenu] = useState<"products" | "help" | null>(null);
  // Unread triggered alerts, as a red count on the Alerts button
  const { unread } = useAlerts();
  // While a collab chart is open, its group panel (chat + voice) gets a button, with unread
  // messages as a count and a green dot while anyone is in the voice call
  const collabState = useCollab();
  const dms = useDms();
  const notices = useNotifications();
  const inCollab = !!collabState.room && collabState.status !== "idle" && collabState.status !== "ended" && collabState.status !== "error";
  const voiceLive = collabState.peers.some(p => p.voice);
  const productsRef = useRef<HTMLButtonElement>(null);
  const helpRef = useRef<HTMLButtonElement>(null);

  // Calendars (below Pine, where TradingView keeps it) opens the Calendar window: lit while it's open
  const calendar = calendarDock.useValue();
  const calendarOn = calendar.open && !calendar.collapsed;
  const isActive = (id: string) => activePanel === id;
  // The voice assistant (premium accounts): a red dot while it's listening (it carries on with its panel closed)
  const voiceState = useVoice();
  const voiceAllowed = useExtra("voice");
  const { user: voiceUser } = useAuth();
  useEffect(() => { setVoiceUser(voiceAllowed ? voiceUser?.uid ?? null : null); }, [voiceUser?.uid, voiceAllowed]);
  // The merge branch's chats, notifications and community: premium with the extras
  const extras = usePremiumExtras();
  const dock = useScreenerDock();
  // Features switched off for this account in admin: their buttons aren't shown
  useAccess();
  const PANEL_FEATURE: Record<string, string> = { alerts: "alerts", collab: "collab", chats: "chats", prop_guard: "prop", prop_challenge: "prop", games: "games", backtest_sessions: "backtest_sessions", voice: "voice" };
  const panels = ([
    { id: "watchlist", icon: <TVWatchlistIcon size={28} />, tooltip: "Watchlist, details and news" },
    { id: "alerts", icon: <TVAlertsIcon size={28} />, tooltip: "Alerts" },
    { id: "object_tree", icon: <TVObjectTreeIcon size={28} />, tooltip: "Object tree" },
    // Collabs: the Pro plan (premium with live replay). Inside a collab, its chat and voice; otherwise the list of your collabs
    ...(extras ? [{ id: "collab", icon: <CollabIcon size={28} />, tooltip: inCollab ? "Collab: group chat and voice" : "Collabs" }] : []),
    ...(extras ? [
    // Private chats with people in your collabs
      { id: "chats", icon: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width={28} height={28} fill="none" stroke="currentColor" aria-hidden><path d="M6.5 7.5h15a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4.5 3.5v-3.5h-2.5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z" /><path d="M10 12h8M10 15h5" /></svg>, tooltip: "Chats" },
      // New scripts from people you follow, followers, shared scripts, collab invites (community/NotificationsPanel)
      { id: "notifications", icon: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width={28} height={28} fill="none" stroke="currentColor" aria-hidden><path d="M14 6.5a5 5 0 0 0-5 5v3.5l-1.5 3h13l-1.5-3v-3.5a5 5 0 0 0-5-5Z" /><path d="M12 20.5a2 2 0 0 0 4 0" /></svg>, tooltip: "Notifications" },
    ] : []),
    // Prop firm rule guard: trade under a prop firm's challenge rules (components/PropGuardPanel)
    // (premium with the extras, like the merge branch's features)
    ...(extras ? [{ id: "prop_guard", icon: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width={28} height={28} fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden><path d="M14 5.5 7.5 8v5.5c0 4 2.8 7.4 6.5 8.5 3.7-1.1 6.5-4.5 6.5-8.5V8L14 5.5Z" /><path d="m11 14 2.2 2.2L17.5 12" /></svg>, tooltip: "Prop firm rule guard" }] : []),
    // Prop challenge simulator: a firm-style challenge on a demo account, phase by phase (premium)
    ...(extras ? [{ id: "prop_challenge", icon: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width={28} height={28} fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden><path d="M9 6.5h10v4a5 5 0 0 1-10 0v-4Z" /><path d="M9 8H6.5a2.5 2.5 0 0 0 2.6 3.5M19 8h2.5a2.5 2.5 0 0 1-2.6 3.5M14 15.5V19M10.5 21.5h7M11.5 19h5" /></svg>, tooltip: "Prop challenge simulator" }] : []),
    // Trading games: everyone trades the same chart from the same bar; ranked (components/games, premium)
    ...(extras ? [{ id: "games", icon: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width={28} height={28} fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden><path d="M8.5 6.5v15" /><path d="M8.5 7h11l-2.2 3.2 2.2 3.3h-11" /><path d="M6.5 21.5h4" /></svg>, tooltip: "Trading games" }] : []),
    // Your backtest sessions: one clicked opens in a new tab, carrying on where it was left
    { id: "backtest_sessions", icon: <BacktestSessionsIcon size={28} />, tooltip: "Backtest sessions" },
    // Talk to the site (premium accounts): spoken commands, answered aloud with subtitles (lib/voice/assistant)
    ...(voiceAllowed ? [{ id: "voice", icon: <VoiceAssistantIcon size={28} />, tooltip: voiceState.listening ? "Voice assistant (listening)" : "Voice assistant" }] : []),
  ] as any[]).filter(p => !(PANEL_FEATURE[p.id] && featureOff(PANEL_FEATURE[p.id])));

  const i18 = { size: 18, strokeWidth: 1.5 };
  const productItems: MenuItem[] = [
    ...(featureOff("indicators") ? [] : [{ icon: <TVIndicatorsIcon size={28} />, label: "Indicators, metrics, and strategies", hint: "/", onClick: () => window.dispatchEvent(new CustomEvent("tv:open-indicators")) }]),
    ...(featureOff("pine_editor") ? [] : [{ icon: <TVPineIcon size={28} />, label: "Pine Editor", onClick: () => { if (!pineOpen) onOpenPineEditor?.(); } }]),
    ...(featureOff("replay") ? [] : [{ icon: <TVReplayIcon size={28} />, label: "Bar replay", onClick: () => onOpenReplay?.() }]),
    ...(featureOff("trading") ? [] : [{ icon: <Wallet {...i18} />, label: "Paper trading", onClick: () => window.dispatchEvent(new CustomEvent("tv:open-trading-panel")) }]),
    { icon: <BarChart3 {...i18} />, label: "Analytics", onClick: () => window.open("/analytics", "_blank") },
    { icon: <Filter {...i18} />, label: "Screener", onClick: () => window.open("/screener", "_blank") },
    { icon: <Filter {...i18} />, label: "Pine Screener", onClick: () => window.open("/screener?mode=pine", "_blank") },
    ...(extras ? [{ icon: <Users {...i18} />, label: "Community: people and scripts", onClick: () => window.open("/community", "_blank") }] : []),
    ...(extras ? [{ icon: <Trophy {...i18} />, label: "Leaderboard and people search", onClick: () => window.open("/leaderboard", "_blank") }] : []),
    "divider",
  ];
  const helpItems: MenuItem[] = [
    { icon: <Keyboard {...i18} />, label: "Keyboard shortcuts", hint: "Ctrl + /", onClick: () => onOpenShortcuts?.() },
    // the guided tours (lib/tours), to see one again
    ...TOURS.filter(t => t.page === "chart").map(t => ({ icon: <Compass {...i18} />, label: `Tour: ${t.title}`, onClick: () => startTour(t.id) })),
  ];

  // The strip scrolls when the window is short, which would clip a tooltip beside it: the hovered
  // button's tooltip is fixed to the window instead
  const placeTip = (e: React.MouseEvent) => {
    const box = (e.target as HTMLElement).closest<HTMLElement>(".tv-tooltip-container");
    const tip = box?.querySelector<HTMLElement>(".tv-tooltip");
    if (!box || !tip) return;
    const r = box.getBoundingClientRect();
    Object.assign(tip.style, { position: "fixed", top: `${r.top + r.height / 2}px`, left: `${r.left - 6}px`, right: "auto", marginRight: "0", transform: "translate(-100%, -50%)" });
  };
  const tooltip = (text: string, hidden = false) => !hidden && (
    <div className="tv-tooltip" style={{ right: "100%", top: "50%", transform: "translateY(-50%)", marginRight: "6px" }}>{text}</div>
  );

  return (
    <div onMouseOver={placeTip} style={{ display: "flex", flexDirection: "column", alignItems: "center", width: "100%", minHeight: "100%", flexShrink: 0, padding: "2px 0", boxSizing: "border-box" }}>
      {/* (a window too short for every button: the whole bar scrolls, top and bottom groups together,
          in the sidebar with its thin scrollbar: page.module.css .rightSidebar) */}
      <div className="tv-rt-scroll" data-reorder="right" style={{ display: "flex", flexDirection: "column", gap: "2px", flex: "none" }}>
        {panels.map(p => (
          <div key={p.id} className="tv-tooltip-container">
            <button className={`tv-rt-btn ${isActive(p.id) ? "active" : ""}`} onClick={() => { setScreenerDock(null); onPanelChange(p.id); }}
              onDoubleClick={extras ? () => window.dispatchEvent(new CustomEvent(FLOAT_EVENT, { detail: { id: p.id } })) : undefined} aria-label={p.tooltip} aria-pressed={isActive(p.id)} data-name={`right-toolbar-${p.id}`} style={{ position: "relative" }}>
              {p.icon}
              {p.id === "alerts" && unread > 0 && (
                <span data-testid="alerts-badge" style={{ position: "absolute", top: 3, right: 3, minWidth: 16, height: 16, padding: "0 4px", boxSizing: "border-box", borderRadius: 8, background: "#f23645", color: "#fff", fontSize: 11, lineHeight: "16px", fontWeight: 600, pointerEvents: "none" }}>{unread > 99 ? "99+" : unread}</span>
              )}
              {p.id === "voice" && voiceState.listening && (
                <span data-testid="voice-listening" aria-hidden style={{ position: "absolute", bottom: 5, right: 5, width: 8, height: 8, borderRadius: "50%", background: "#f23645", boxShadow: "0 0 0 2px var(--tv-color-pane-bg)", pointerEvents: "none" }} />
              )}
              {p.id === "collab" && collabState.unread > 0 && (
                <span data-testid="collab-badge" style={{ position: "absolute", top: 3, right: 3, minWidth: 16, height: 16, padding: "0 4px", boxSizing: "border-box", borderRadius: 8, background: "#f23645", color: "#fff", fontSize: 11, lineHeight: "16px", fontWeight: 600, pointerEvents: "none" }}>{collabState.unread > 99 ? "99+" : collabState.unread}</span>
              )}
              {p.id === "notifications" && notices.unread > 0 && (
                <span data-testid="notifications-badge" style={{ position: "absolute", top: 3, right: 3, minWidth: 16, height: 16, padding: "0 4px", boxSizing: "border-box", borderRadius: 8, background: "#f23645", color: "#fff", fontSize: 11, lineHeight: "16px", fontWeight: 600, pointerEvents: "none" }}>{notices.unread > 99 ? "99+" : notices.unread}</span>
              )}
              {p.id === "chats" && dms.unread > 0 && (
                <span data-testid="chats-badge" style={{ position: "absolute", top: 3, right: 3, minWidth: 16, height: 16, padding: "0 4px", boxSizing: "border-box", borderRadius: 8, background: "#f23645", color: "#fff", fontSize: 11, lineHeight: "16px", fontWeight: 600, pointerEvents: "none" }}>{dms.unread > 99 ? "99+" : dms.unread}</span>
              )}
              {p.id === "voice" && voiceState.listening && (
                <span data-testid="voice-listening" aria-hidden style={{ position: "absolute", bottom: 5, right: 5, width: 8, height: 8, borderRadius: "50%", background: "#f23645", boxShadow: "0 0 0 2px var(--tv-color-pane-bg)", pointerEvents: "none" }} />
              )}
              {p.id === "collab" && voiceLive && (
                <span aria-hidden style={{ position: "absolute", bottom: 5, right: 5, width: 8, height: 8, borderRadius: "50%", background: "#089981", boxShadow: "0 0 0 2px var(--tv-color-pane-bg)", pointerEvents: "none" }} />
              )}
            </button>
            {tooltip(p.tooltip)}
          </div>
        ))}
      </div>

      <div style={{ flex: "1 0 4px" }} />

      <div style={{ display: "flex", flexDirection: "column", gap: "0px", flex: "none" }}>
        {/* Screeners and Pine Screener, right above Pine (TradingView's order and icons): a panel over the chart's right half (ScreenerDock) */}
        {!featureOff("screener") && <>
        <div className="tv-tooltip-container">
          <button className={`tv-rt-btn ${dock === "screener" ? "active" : ""}`} onClick={() => toggleScreenerDock("screener")} aria-label="Screeners" aria-pressed={dock === "screener"} data-name="right-toolbar-screeners">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="8 8 28 28" width={28} height={28} fill="currentColor" aria-hidden><path fillRule="evenodd" clipRule="evenodd" d="M22 8a14 14 0 1 0 0 28 14 14 0 0 0 0-28ZM9 22a13 13 0 0 1 22.03-9.35L27.5 16.2a8 8 0 1 0 .68.73l3.55-3.55A13 13 0 1 1 9 22Zm17.79-5.1a7 7 0 1 0 .68.74l-3.62 3.6A2 2 0 0 1 22 24a2 2 0 1 1 1.25-3.56l3.54-3.54Z" /></svg>
          </button>
          {tooltip("Screeners")}
        </div>
        <div className="tv-tooltip-container">
          <button className={`tv-rt-btn ${dock === "pine" ? "active" : ""}`} onClick={() => toggleScreenerDock("pine")} aria-label="Pine Screener" aria-pressed={dock === "pine"} data-name="right-toolbar-pine-screener">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="8 8 28 28" width={28} height={28} fill="none" aria-hidden><path fill="currentColor" d="M28.834 23.009A6.5 6.5 0 0 1 35 29.5l-.007.334A6.5 6.5 0 0 1 28.5 36l-.334-.008a6.5 6.5 0 0 1-6.158-6.158L22 29.501A6.5 6.5 0 0 1 28.5 23zM28.5 24a5.502 5.502 0 0 0 0 11.001 5.5 5.5 0 0 0 4.226-9.02l-1.424 1.423a3.5 3.5 0 1 1-.706-.707l1.423-1.423A5.48 5.48 0 0 0 28.5 24m-14.454 2.293.404.296L10.486 32h10.942q.183.52.438 1H9.5a.502.502 0 0 1-.403-.796l4.545-6.207zm14.453.706a2.5 2.5 0 1 0 2.084 1.124l-1.873 1.874-.353-.353-.354-.355 1.874-1.874a2.5 2.5 0 0 0-1.378-.416M21.986 10a.5.5 0 0 1 .395.178l9.498 11.25a.5.5 0 0 1-.115.745l-.539.34a7.5 7.5 0 0 0-1.284-.373l.804-.507-8.726-10.334-8.113 10.678 5.552-1.949.064-.017a.5.5 0 0 1 .425.106l4.034 3.398q-.406.306-.767.663l-3.694-3.113-6.854 2.407a.501.501 0 0 1-.564-.775l9.499-12.5.077-.08a.5.5 0 0 1 .308-.117" /></svg>
          </button>
          {tooltip("Pine Screener")}
        </div>
        </>}
        <div className="tv-tooltip-container">
          <button className={`tv-rt-btn ${pineOpen ? "active" : ""}`} onClick={() => { setScreenerDock(null); onOpenPineEditor?.(); }} aria-label="Pine" aria-pressed={pineOpen}><TVPineIcon size={28} /></button>
          {tooltip("Pine")}
        </div>
        <div className="tv-tooltip-container">
          <button className={`tv-rt-btn ${calendarOn ? "active" : ""}`} onClick={() => { setScreenerDock(null); toggleCalendar(); }} aria-label="Calendars" aria-pressed={calendarOn}><TVCalendarIcon size={28} /></button>
          {tooltip("Calendars")}
        </div>
        <div className="tv-tooltip-container">
          <button className="tv-rt-btn" onClick={() => { setScreenerDock(null); window.dispatchEvent(new CustomEvent("tv:open-feedback")); }} aria-label="Send feedback"><TVAgentIcon size={28} /></button>
          {tooltip("Send feedback / report a bug")}
        </div>
        <div className="tv-tooltip-container">
          <button ref={productsRef} className={`tv-rt-btn ${menu === "products" ? "active" : ""}`} onClick={() => { setScreenerDock(null); setMenu(m => (m === "products" ? null : "products")); }} aria-label="Products">
            <TVProductsIcon size={36} />
          </button>
          {tooltip("Products", menu === "products")}
        </div>
      </div>

      <div className="tv-tooltip-container" style={{ marginTop: "13px" }}>
        <button ref={helpRef} className={`tv-rt-btn ${menu === "help" ? "active" : ""}`} onClick={() => { setScreenerDock(null); setMenu(m => (m === "help" ? null : "help")); }} aria-label="Help Center">
          <TVHelpIcon size={28} />
        </button>
        {tooltip("Help Center", menu === "help")}
      </div>

      {menu && (
        <SidebarMenu
          title={menu === "products" ? "Products" : "Help Center"}
          anchor={menu === "products" ? productsRef.current : helpRef.current}
          items={menu === "products" ? productItems : helpItems}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

// Opens to the left of its toolbar button, bottom-aligned with it (these buttons sit at
// the bottom of the window)
function SidebarMenu({ title, anchor, items, onClose }: { title: string; anchor: HTMLElement | null; items: MenuItem[]; onClose: () => void }) {
  useEscapeClose(onClose);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current?.contains(e.target as Node) || anchor?.contains(e.target as Node)) return;
      onClose();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [anchor, onClose]);
  const a = anchor?.getBoundingClientRect();
  return (
    <div ref={ref} role="menu" style={{
      position: "fixed", zIndex: 10005, width: "280px", maxHeight: "calc(100vh - 16px)", overflowY: "auto",
      right: a ? window.innerWidth - a.left + 6 : 60,
      bottom: a ? Math.max(8, window.innerHeight - a.bottom) : 8,
      backgroundColor: "var(--tv-color-pane-bg)", color: "var(--tv-color-text)", border: "1px solid var(--tv-color-border)",
      borderRadius: "8px", boxShadow: "0 4px 20px rgba(0,0,0,0.18)", padding: "6px 0",
    }}>
      <div style={{ padding: "8px 16px 6px", fontSize: "11px", letterSpacing: "0.4px", fontWeight: 600, color: "var(--tv-color-text-muted)", textTransform: "uppercase" }}>{title}</div>
      {items.map((item, i) => item === "divider" ? (
        <div key={`d${i}`} style={{ height: "1px", backgroundColor: "var(--tv-color-border)", margin: "6px 0" }} />
      ) : (
        <button
          key={item.label}
          role="menuitem"
          onClick={() => { onClose(); item.onClick(); }}
          style={{ display: "flex", alignItems: "center", gap: "10px", width: "100%", minHeight: "40px", padding: "0 16px 0 10px", border: "none", background: "transparent", color: "inherit", cursor: "pointer", fontSize: "14px", textAlign: "left" }}
          onMouseEnter={e => e.currentTarget.style.backgroundColor = "var(--tv-color-item-hover)"}
          onMouseLeave={e => e.currentTarget.style.backgroundColor = "transparent"}
        >
          <span style={{ width: "28px", display: "flex", justifyContent: "center", flexShrink: 0 }}>{item.icon}</span>
          <span style={{ flex: 1 }}>{item.label}</span>
          {item.hint && <span style={{ fontSize: "12px", color: "var(--tv-color-text-muted)" }}>{item.hint}</span>}
        </button>
      ))}
    </div>
  );
}
