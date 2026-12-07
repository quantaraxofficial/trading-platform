"use client";

// The Message center (premium with the extras): every private chat and group on a page of its own —
// the list on the left, the open conversation on the right. The same chats as the chart's Chats panel.
import React, { useState } from "react";
import ExtrasGate from "../components/ExtrasGate";
import SiteNav from "../components/external/SiteNav";
import ChatsPanel, { type OpenChat } from "../components/collab/ChatsPanel";

const VARS: React.CSSProperties = {
  ["--tv-color-pane-bg" as any]: "#131722", ["--tv-color-bg" as any]: "#131722", ["--tv-color-text" as any]: "#d1d4dc",
  ["--tv-color-text-muted" as any]: "#868993", ["--tv-color-border" as any]: "#2a2e39", ["--tv-color-item-hover" as any]: "#2a2e39",
};

function MessageCenter() {
  const [open, setOpen] = useState<OpenChat | null>(() => {
    // (?chat=<token>: that conversation open)
    if (typeof window === "undefined") return null;
    const t = new URLSearchParams(window.location.search).get("chat");
    return t ? { token: t } : null;
  });
  return (
    <div data-site-page className="min-h-screen bg-gradient-to-br from-black via-purple-950 to-black text-white" style={{ fontFamily: "Inter, sans-serif" }}>
      <SiteNav />
      <main className="max-w-7xl mx-auto px-4 pt-28 pb-8">
        <h1 className="text-3xl font-bold mb-6 bg-gradient-to-r from-purple-300 to-indigo-300 bg-clip-text text-transparent">Message center</h1>
        <div data-theme="dark" className="flex rounded-2xl overflow-hidden border border-purple-800/60 shadow-2xl shadow-purple-950/50" style={{ ...VARS, height: "calc(100vh - 13rem)", minHeight: 420, background: "#131722", fontSize: 14 }}>
          <section aria-label="Chats and groups" className="w-full md:w-[360px] md:flex-none border-r border-purple-900/50" style={{ display: open ? undefined : "block" }} data-testid="messages-list">
            <div className={open ? "hidden md:block h-full" : "h-full"}>
              <ChatsPanel open={null} onOpen={setOpen} />
            </div>
          </section>
          <section aria-label="Conversation" className={open ? "flex-1 min-w-0" : "hidden md:flex flex-1 items-center justify-center text-purple-300/70"} data-testid="messages-conversation">
            {open
              ? <ChatsPanel key={open.token} open={open} onOpen={setOpen} />
              : <span>Pick a chat or a group, or start a new one.</span>}
          </section>
        </div>
      </main>
    </div>
  );
}

export default function MessagesPage() {
  return <ExtrasGate><MessageCenter /></ExtrasGate>;
}
