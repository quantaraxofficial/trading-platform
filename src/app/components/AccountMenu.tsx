"use client";

// The header avatar and its menu, laid out as TradingView's: the plan, the account (with its
// submenu: plans, profile, settings), Home and Support, the theme and drawings-panel switches,
// keyboard shortcuts, and Sign out. Every row leads somewhere real in this app.

import React, { useEffect, useRef, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { useAccess } from "@/lib/access";
import { useEscapeClose } from "../lib/useEscapeClose";
import { placeBelow, useCloseOnAnchorScroll } from "../lib/anchoredPopup";
import { Tip } from "../trading/ui";
import { readLayoutName } from "./LayoutMenu";
import { createPortal } from "react-dom";
import { WHATS_NEW, markWhatsNewSeen, useWhatsNewCount } from "../lib/whatsNew";
import { LANGUAGES, currentLanguage, setLanguage } from "../lib/i18n";
import { usePremiumExtras } from "@/lib/access";

// Deterministic per-user avatar color, same idea as the colored initials used in the watchlist
const AVATAR_COLORS = ["#8c7ae6", "#2962ff", "#00bcd4", "#e91e63", "#ff9800", "#4caf50", "#f23645", "#9c27b0"];
function getAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export default function AccountMenu({ isDark, onToggleTheme, height, drawingsPanelVisible, onToggleDrawingsPanel }: {
  isDark: boolean; onToggleTheme: () => void; height: string;
  drawingsPanelVisible?: boolean; onToggleDrawingsPanel?: () => void;
}) {
  const { user, logout } = useAuth();
  const { access, active } = useAccess();
  const [open, setOpen] = useState(false);
  const [subOpen, setSubOpen] = useState<null | "account" | "language">(null);
  const [newsOpen, setNewsOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const unread = useWhatsNewCount();
  const premium = usePremiumExtras();
  const [lang] = useState(currentLanguage);
  const langName = LANGUAGES.find(l => l.code === lang)?.name ?? "English";
  const ref = useRef<HTMLDivElement>(null);
  const subTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const close = React.useCallback(() => { setOpen(false); setSubOpen(null); setCopied(false); }, []);
  useEscapeClose(close, open);
  useCloseOnAnchorScroll(ref, open, close);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, close]);
  useEffect(() => () => clearTimeout(subTimer.current), []);

  const name = user?.displayName?.trim() || user?.email?.split("@")[0] || "";
  const letter = (name[0] || "T").toUpperCase();
  const color = getAvatarColor(user?.uid || user?.email || "guest");
  // The account's subscription (sold by hand, made in admin): how long it has left, or that it ended
  const plan: string = user && active ? "Subscribed" : user && access?.until ? "Plan ended" : "Basic";
  const fmtDate = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  const lockedNames = Object.values(access?.features || {}).join(", ");
  const planStatus: React.ReactNode = !user || !access ? null
    : active && access.unlimited ? <span>Unlimited access</span>
    : active ? <span style={{ color: access.days_left <= 7 ? "#b26a00" : undefined }}>{access.days_left} day{access.days_left === 1 ? "" : "s"} left · until {fmtDate(access.until!)}</span>
    : access.until ? <span style={{ color: "var(--tv-color-bear, #f23645)" }}>Ended on {fmtDate(access.until)}{lockedNames ? ` · ${lockedNames} locked` : ""}</span>
    : lockedNames ? <span>No subscription · {lockedNames} locked</span> : null;
  // (a full page load: from the chart, router.push fetched the page but never switched to it)
  const go = (path: string) => { close(); window.location.assign(path); };

  const showSub = (which: "account" | "language") => { clearTimeout(subTimer.current); setSubOpen(which); };
  const hideSubSoon = () => { clearTimeout(subTimer.current); subTimer.current = setTimeout(() => setSubOpen(null), 150); };
  // Refer a friend: the site's address with your code (lib/arrival notes it; sign-ups count it as your referral)
  const referLink = () => `${window.location.origin}/?ref=${encodeURIComponent((user?.uid || "").slice(0, 12))}`;
  const copyRefer = () => {
    const link = referLink();
    (navigator.clipboard?.writeText(link) ?? Promise.reject()).then(() => setCopied(true)).catch(() => { window.prompt("Your invite link", link); });
  };
  const subStyle: React.CSSProperties = {
    position: "absolute", left: "100%", top: 0, marginLeft: -6, padding: "6px 0", zIndex: 1,
    background: "var(--tv-color-pane-bg)", border: "1px solid var(--tv-color-border)", borderRadius: 8, boxShadow: "0 4px 16px rgba(0,0,0,0.15)",
  };
  const subRow = (label: React.ReactNode, onClick: () => void, extra?: React.ReactNode, accent?: boolean) => (
    <button type="button" role="menuitem" className="tv-menu-row" style={{ height: 32, color: accent ? "var(--tv-color-accent, #2962ff)" : undefined }} onClick={onClick}>
      <span style={{ flex: 1 }}>{label}</span>{extra}
    </button>
  );
  const badge = (n: number) => n > 0 ? <span style={{ minWidth: 18, height: 18, padding: "0 5px", borderRadius: 9, background: "#f23645", color: "#fff", fontSize: 11, fontWeight: 600, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{n}</span> : null;

  const row = (icon: React.ReactNode, label: React.ReactNode, onClick: () => void, extra?: React.ReactNode, opts: { danger?: boolean; hover?: () => void; leave?: () => void; active?: boolean } = {}) => (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      onMouseEnter={opts.hover}
      onMouseLeave={opts.leave}
      className="tv-menu-row"
      style={{ color: opts.danger ? "var(--tv-color-bear, #f23645)" : undefined, background: opts.active ? "var(--tv-hover-neutral)" : undefined }}
    >
      <span style={{ display: "flex", width: 24, justifyContent: "center", flexShrink: 0 }}>{icon}</span>
      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
      {extra}
    </button>
  );
  const divider = <div style={{ height: 1, background: "var(--tv-active-neutral)", margin: "6px 12px" }} />;
  const toggle = (on: boolean) => (
    <span aria-hidden style={{ width: 36, height: 20, borderRadius: 10, position: "relative", flexShrink: 0, background: on ? "var(--tv-hdr-text)" : "var(--tv-legend-muted)", transition: "background 0.15s" }}>
      <span style={{ position: "absolute", top: 3, left: on ? 19 : 3, width: 14, height: 14, borderRadius: "50%", background: "var(--tv-color-pane-bg)", transition: "left 0.15s" }} />
    </span>
  );
  const chevron = <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden style={{ opacity: 0.6 }}><path d="M6 3.5L10.5 8 6 12.5" /></svg>;
  const avatar = (size: number) => (
    <span style={{ width: size, height: size, borderRadius: "50%", backgroundColor: color, color: "#ffffff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: size * 0.5, fontWeight: 700, flexShrink: 0 }}>{letter}</span>
  );

  return (
    <div ref={ref} style={{ position: "relative" }} className="tv-wide-only">
      <Tip placement="bottom" text={(
        <span style={{ display: "block", lineHeight: "18px" }}>
          {user ? <>Logged in as <b data-no-translate>{user.displayName || user.email || "you"}</b></> : "Not signed in"}
          <br />Active layout: <b>{readLayoutName()}</b>
        </span>
      )}>
        <button className={`tv-hdr-btn ${open ? "active" : ""}`} style={{ minWidth: 38, height, padding: 0 }} onClick={() => (open ? close() : setOpen(true))} aria-label="Account" aria-expanded={open}>
          <span style={{ position: "relative", display: "inline-flex" }}>
            {avatar(26)}
            {unread > 0 && <span aria-label={`${unread} new`} style={{ position: "absolute", top: -6, right: -8, minWidth: 16, height: 16, padding: "0 4px", borderRadius: 8, background: "#f23645", color: "#fff", fontSize: 10, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center", border: "2px solid var(--tv-color-pane-bg)" }}>{unread}</span>}
          </span>
        </button>
      </Tip>
      {open && (
        <div ref={el => placeBelow(el, ref.current)} role="menu" aria-label="Account" style={{
          position: "absolute", zIndex: 9999, width: 260, padding: "4px 0 8px",
          backgroundColor: "var(--tv-color-pane-bg)", color: "var(--tv-hdr-text)", border: "1px solid var(--tv-color-border)", borderRadius: 8, boxShadow: "0 4px 16px rgba(0,0,0,0.15)",
        }}>
          {/* The plan */}
          <button type="button" aria-label={`${plan} plan`}
            style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", minHeight: 44, padding: "4px 12px", border: "none", background: "transparent", color: "inherit", cursor: "default", fontFamily: "inherit", textAlign: "left" }}>
            <BrandMark />
            <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
              <span style={{ fontSize: 19, fontWeight: 700, letterSpacing: "-0.3px" }}>{plan}</span>
              {planStatus && <span style={{ fontSize: 12, lineHeight: "16px", color: "var(--tv-legend-args, #787b86)" }}>{planStatus}</span>}
            </span>
          </button>
          {divider}

          {user ? (
            <div style={{ position: "relative" }} onMouseLeave={hideSubSoon}>
              {row(avatar(20), <b data-no-translate style={{ fontWeight: 600 }}>{name}</b>, () => (subOpen === "account" ? setSubOpen(null) : showSub("account")), chevron, { hover: () => showSub("account"), active: subOpen === "account" })}
              {subOpen === "account" && (
                <div role="menu" aria-label="Account options" onMouseEnter={() => showSub("account")} style={{ ...subStyle, width: 200 }}>
                  {subRow("Explore our plans", () => go("/contact?topic=plans"), undefined, true)}
                  {subRow("Your profile", () => go("/profile"))}
                  {subRow("Settings and billing", () => go("/profile?tab=settings"))}
                  {subRow(copied ? "Invite link copied" : "Refer a friend", copyRefer)}
                </div>
              )}
            </div>
          ) : (
            <>
              {row(<SignInIcon />, "Sign in", () => go("/login"))}
            </>
          )}
          {row(<HomeIcon />, "Home", () => go("/"), undefined, { hover: () => setSubOpen(null) })}
          {row(<HelpIcon />, "Help", () => go("/faq"))}
          {row(<SupportIcon />, "Support requests", () => { close(); window.dispatchEvent(new CustomEvent("tv:open-feedback")); })}
          {row(<NewsIcon />, "What's new", () => { close(); setNewsOpen(true); }, badge(unread))}
          {divider}
          {row(<MoonIcon />, "Dark theme", onToggleTheme, toggle(isDark))}
          {onToggleDrawingsPanel && row(<PanelIcon />, "Drawings panel", onToggleDrawingsPanel, toggle(!!drawingsPanelVisible))}
          <div style={{ position: "relative" }} onMouseLeave={hideSubSoon}>
            {row(<GlobeIcon />, "Language", () => (subOpen === "language" ? setSubOpen(null) : showSub("language")),
              <span data-no-translate style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 13, color: "var(--tv-legend-args)" }}>{langName}{chevron}</span>,
              { hover: () => showSub("language"), active: subOpen === "language" })}
            {subOpen === "language" && (
              <div role="menu" aria-label="Language" data-no-translate onMouseEnter={() => showSub("language")}
                // (level with its row, moved up just enough to stay inside the window)
                ref={el => { if (!el) return; const row = el.parentElement!.getBoundingClientRect(); const h = el.offsetHeight; el.style.top = `${Math.min(0, window.innerHeight - 8 - h - row.top)}px`; }}
                style={{ ...subStyle, width: 200, maxHeight: "calc(100vh - 16px)", overflowY: "auto" }}>
                {(premium ? LANGUAGES : LANGUAGES.slice(0, 1)).map(l => subRow(l.name, () => { if (l.code === lang) setSubOpen(null); else setLanguage(l.code); }, l.code === lang ? <span aria-hidden>✓</span> : undefined))}
                {!premium && <div style={{ padding: "6px 12px", fontSize: 12, color: "var(--tv-legend-args)" }}>Other languages are part of the premium plan with live replay.</div>}
              </div>
            )}
          </div>
          {row(<KeyboardIcon />, "Keyboard shortcuts", () => { close(); window.dispatchEvent(new CustomEvent("tv:open-shortcuts")); },
            <span style={{ fontSize: 13, color: "var(--tv-legend-args)" }}>Ctrl + /</span>, { hover: () => setSubOpen(null) })}
          {row(<DesktopIcon />, "Get desktop app", () => go("/download"))}
          {user && (
            <>
              {divider}
              {row(<SignOutIcon />, "Log out", () => { close(); logout(); }, undefined, { danger: true })}
            </>
          )}
        </div>
      )}
      {newsOpen && <WhatsNewDialog onClose={() => setNewsOpen(false)} />}
    </div>
  );
}

// What's new: the latest changes, newest first; opening it clears the red count
function WhatsNewDialog({ onClose }: { onClose: () => void }) {
  useEscapeClose(onClose);
  useEffect(() => { markWhatsNewSeen(); }, []);
  return createPortal(
    <div onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }} style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(0,0,0,0.35)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div role="dialog" aria-label="What's new" style={{ width: 460, maxWidth: "calc(100vw - 24px)", maxHeight: "80vh", display: "flex", flexDirection: "column", background: "var(--tv-color-pane-bg)", color: "var(--tv-hdr-text)", borderRadius: 8, boxShadow: "0 8px 32px rgba(0,0,0,0.3)" }}>
        <div style={{ display: "flex", alignItems: "center", padding: "16px 20px", borderBottom: "1px solid var(--tv-color-border)" }}>
          <b style={{ flex: 1, fontSize: 18 }}>What&apos;s new</b>
          <button type="button" aria-label="Close" onClick={onClose} style={{ border: "none", background: "transparent", color: "inherit", fontSize: 20, cursor: "pointer" }}>×</button>
        </div>
        <div style={{ overflowY: "auto", padding: "8px 20px 16px" }}>
          {WHATS_NEW.map(i => (
            <div key={i.id} style={{ padding: "12px 0", borderBottom: "1px solid var(--tv-active-neutral)" }}>
              <div style={{ fontSize: 12, color: "var(--tv-legend-args)" }}>{new Date(i.date).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}{i.premium ? " · Premium" : ""}</div>
              <div style={{ fontWeight: 600, margin: "2px 0 4px" }}>{i.title}</div>
              <div style={{ fontSize: 13, lineHeight: "19px" }}>{i.text}</div>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}

// Icons: thin 24px outlines, as in TradingView's menu
const ico = { width: 24, height: 24, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.1, "aria-hidden": true } as const;
const BrandMark = () => (
  <svg width="26" height="26" viewBox="0 0 36 36" fill="currentColor" aria-hidden><path d="M18 4L4 32h28L18 4zm0 8l8 16H10l8-16z" /></svg>
);
const SupportIcon = () => <svg {...ico}><path d="M4.5 10.5h15v9h-15zM4.5 10.5L12 15l7.5-4.5M7.5 10.5v-5h9v5" /></svg>;
const MoonIcon = () => <svg {...ico}><path d="M18.5 14.5A7 7 0 0 1 9.5 5.5a7 7 0 1 0 9 9z" /></svg>;
const PanelIcon = () => <svg {...ico}><path d="M4.5 5.5h15v13h-15zM9.5 5.5v13" /></svg>;
const KeyboardIcon = () => <svg {...ico}><path d="M3.5 7.5h17v10h-17zM6.5 10.5h1M9.5 10.5h1M12.5 10.5h1M15.5 10.5h1M6.5 13h1M16.5 13h1M9 15h6" /></svg>;
const SignOutIcon = () => <svg {...ico}><path d="M10.5 5.5h-5v13h5M14 8.5l3.5 3.5-3.5 3.5M17.5 12h-9" /></svg>;
const HomeIcon = () => <svg {...ico}><path d="M4.5 11L12 4.5l7.5 6.5M6.5 9.5v9h4v-5h3v5h4v-9" /></svg>;
const HelpIcon = () => <svg {...ico}><circle cx="12" cy="12" r="7.5" /><path d="M9.8 9.8a2.3 2.3 0 1 1 3.2 2.1c-.6.3-1 .8-1 1.5v.6M12 16.3v.4" /></svg>;
const NewsIcon = () => <svg {...ico}><path d="M13 3.5L6 13h5.5l-1 7.5L18 11h-5.5z" /></svg>;
const GlobeIcon = () => <svg {...ico}><circle cx="12" cy="12" r="7.5" /><path d="M4.5 12h15M12 4.5c2 2.2 3 4.7 3 7.5s-1 5.3-3 7.5c-2-2.2-3-4.7-3-7.5s1-5.3 3-7.5z" /></svg>;
const DesktopIcon = () => <svg {...ico}><path d="M4.5 5.5h15v10h-15zM9 19.5h6M12 15.5v4M7.5 12.5l3-3 2 2 4-4" /></svg>;
const SignInIcon = () => <svg {...ico}><path d="M13.5 5.5h5v13h-5M9.5 8.5L13 12l-3.5 3.5M13 12H4.5" /></svg>;
