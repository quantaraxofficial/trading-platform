"use client";

// After signing in (once per sign-in, in whichever tab comes first), on any page: a toast when messages came while you were
// away — in private chats, groups (lib/collab/dms: dms/ and groups/) and your collabs' group chats
// (backend core/chat_unread). Clicking it opens them: the Chats panel, or the collab itself.
// Closes by itself after 15 seconds, or with ✕. Private chats and groups are premium (extras).
import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { usePremiumExtras } from "@/lib/access";
import { collabApi } from "../lib/collab/session";
import { sessionKey } from "@/lib/backend";

type Unread = { chats: number; groups: number; collabs: { token: string; name: string; unread: number; last?: { author_name: string; text: string } }[]; who: string[] };
const SEEN = "tv:unreadToastShown";

export default function UnreadChatsToast() {
  const { user } = useAuth();
  const extras = usePremiumExtras();
  const path = usePathname();
  const [u, setU] = useState<Unread | null>(null);
  const [leaving, setLeaving] = useState(false);
  const uid = (user as any)?.uid as string | undefined;

  useEffect(() => {
    if (!uid || path?.startsWith("/login")) return;
    const signIn = `${uid}:${sessionKey() || ""}`;
    try { if (localStorage.getItem(SEEN) === signIn) return; } catch { /* storage blocked: shown anyway */ }
    let gone = false;
    const t = setTimeout(async () => {
      const [dms, groups, rooms] = await Promise.all([
        extras ? collabApi<any>(uid, "dms/").catch(() => null) : null,
        extras ? collabApi<any>(uid, "groups/").catch(() => null) : null,
        collabApi<any>(uid, "chats/unread/").catch(() => null),
      ]);
      if (gone) return;
      try { localStorage.setItem(SEEN, signIn); } catch { /* ignore */ }
      const convs = (dms?.conversations || []).filter((c: any) => c.unread > 0);
      const grps = (groups?.groups || []).filter((g: any) => g.unread > 0);
      const next: Unread = {
        chats: convs.reduce((s: number, c: any) => s + c.unread, 0),
        groups: grps.reduce((s: number, g: any) => s + g.unread, 0),
        collabs: rooms?.collabs || [],
        who: [...convs.map((c: any) => c.partner?.name), ...grps.map((g: any) => g.name), ...(rooms?.collabs || []).map((c: any) => c.name)].filter(Boolean),
      };
      if (next.chats + next.groups + next.collabs.length) setU(next);
    }, 2500);   // (a moment in, after the page has loaded)
    return () => { gone = true; clearTimeout(t); };
  }, [uid, extras, path]);

  useEffect(() => {
    if (!u) return;
    const t = setTimeout(() => close(), 15000);
    return () => clearTimeout(t);
  }, [u]);   // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => { setLeaving(true); setTimeout(() => { setU(null); setLeaving(false); }, 250); };
  if (!u) return null;

  const roomN = u.collabs.reduce((s, c) => s + c.unread, 0);
  const parts = [
    u.chats && `${u.chats} in private chats`,
    u.groups && `${u.groups} in groups`,
    roomN && `${roomN} in ${u.collabs.length === 1 ? u.collabs[0].name : `${u.collabs.length} collabs`}`,
  ].filter(Boolean);
  const total = u.chats + u.groups + roomN;
  const from = u.who.slice(0, 3).join(", ") + (u.who.length > 3 ? ` and ${u.who.length - 3} more` : "");
  const open = () => {
    // Only a collab's messages: straight into that collab; otherwise the Chats panel
    const onlyRoom = !u.chats && !u.groups && u.collabs.length === 1;
    const onChart = path === "/chart" || path?.startsWith("/chart");
    if (onlyRoom) window.location.href = `/chart?collab=${encodeURIComponent(u.collabs[0].token)}`;
    else if (onChart) { window.dispatchEvent(new CustomEvent("tv:open-sidebar-panel", { detail: "chats" })); close(); }
    else window.location.href = "/chart?chats=1";
  };
  return (
    <div role="status" data-testid="unread-chats-toast"
      style={{ position: "fixed", right: 18, top: 64, zIndex: 9001, width: 340, maxWidth: "calc(100vw - 36px)", borderRadius: 12, overflow: "hidden",
        background: "#160c26", color: "#fff", border: "1px solid rgba(180,180,190,.5)", boxShadow: "0 14px 40px rgba(0,0,0,.5)",
        transform: leaving ? "translateY(-20px)" : "none", opacity: leaving ? 0 : 1, transition: "all .25s", animation: "tpUnreadIn .35s ease-out" }}>
      <style>{`@keyframes tpUnreadIn { from { transform: translateY(-30px); opacity: 0 } to { transform: none; opacity: 1 } } @keyframes tpUnreadBar { from { width: 100% } to { width: 0 } }`}</style>
      <button type="button" onClick={open}
        style={{ display: "flex", gap: 12, alignItems: "center", width: "100%", padding: "14px 40px 14px 14px", background: "none", border: 0, color: "inherit", textAlign: "left", cursor: "pointer" }}>
        <span aria-hidden style={{ fontSize: 26 }}>💬</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <b style={{ display: "block", fontSize: 14 }}>{total} new message{total === 1 ? "" : "s"} while you were away</b>
          <span style={{ fontSize: 13, color: "var(--tv-color-accent-soft)" }}>{parts.join(" · ")}{from ? ` — from ${from}` : ""}</span>
        </span>
      </button>
      <button type="button" aria-label="Close" onClick={close} style={{ position: "absolute", top: 8, right: 8, background: "none", border: 0, color: "var(--tv-color-accent-soft)", fontSize: 18, cursor: "pointer" }}>×</button>
      <div aria-hidden style={{ height: 3, background: "var(--tv-color-accent)", animation: "tpUnreadBar 15s linear forwards" }} />
    </div>
  );
}
