"use client";

// The voice assistant's conversations: several, each kept (its messages' text, not pictures) in
// "tv:voiceChats" (synced with the account), named after its first question until renamed. The open one
// follows the assistant as it talks (saveCurrent); the history button lists them to open, rename,
// delete, start a new one, or export (Markdown, JSON, or copied as plain text for another AI).
import { useSyncExternalStore } from "react";
import type { VoiceMessage } from "./assistant";

export type ChatMsg = { from: "user" | "assistant"; text: string; at: number };
export type VoiceChat = { id: string; title: string; renamed?: boolean; createdAt: number; updatedAt: number; messages: ChatMsg[] };
type Store = { chats: VoiceChat[]; currentId: string | null };

const KEY = "tv:voiceChats";
const MAX_CHATS = 50, MAX_MSGS = 200;
const read = (): Store => {
  try { const v = JSON.parse(localStorage.getItem(KEY) || "{}"); return Array.isArray(v?.chats) ? { chats: v.chats, currentId: v.currentId ?? null } : { chats: [], currentId: null }; }
  catch { return { chats: [], currentId: null }; }
};
let store: Store = typeof window === "undefined" ? { chats: [], currentId: null } : read();
const subs = new Set<() => void>();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { /* full */ } subs.forEach(f => f()); };
if (typeof window !== "undefined") window.addEventListener("storage", e => { if (e.key === KEY) { store = read(); subs.forEach(f => f()); } });

const NONE: Store = { chats: [], currentId: null };
export const useVoiceChats = (): Store => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => store, () => NONE);
export const currentChat = () => store.chats.find(c => c.id === store.currentId) || null;

const titleOf = (msgs: ChatMsg[]) => {
  const first = msgs.find(m => m.from === "user")?.text.trim() || "New chat";
  return first.length > 48 ? `${first.slice(0, 47)}…` : first;
};

// The assistant's messages changed: the open chat keeps them (a new one is made for the first message)
export function saveCurrent(messages: VoiceMessage[]) {
  const msgs: ChatMsg[] = messages.filter(m => m.text?.trim()).slice(-MAX_MSGS).map(m => ({ from: m.from, text: m.text, at: Date.now() }));
  if (!msgs.length) return;
  const now = Date.now();
  let cur = currentChat();
  if (!cur) {
    cur = { id: `vc${now.toString(36)}${Math.random().toString(36).slice(2, 5)}`, title: titleOf(msgs), createdAt: now, updatedAt: now, messages: [] };
    store = { chats: [cur, ...store.chats].slice(0, MAX_CHATS), currentId: cur.id };
  }
  // (times kept for messages already saved)
  const merged = msgs.map((m, i) => ({ ...m, at: cur!.messages[i]?.text === m.text ? cur!.messages[i].at : m.at }));
  if (JSON.stringify(merged.map(m => [m.from, m.text])) === JSON.stringify(cur.messages.map(m => [m.from, m.text]))) return;
  const next: VoiceChat = { ...cur, messages: merged, updatedAt: now, title: cur.renamed ? cur.title : titleOf(merged) };
  store = { ...store, chats: [next, ...store.chats.filter(c => c.id !== cur!.id)] };
  save();
}

export function newChat() { store = { ...store, currentId: null }; save(); }
export function openChat(id: string): VoiceChat | null { const c = store.chats.find(x => x.id === id) || null; if (c) { store = { ...store, currentId: id }; save(); } return c; }
export function renameChat(id: string, title: string) {
  const t = title.trim().slice(0, 80);
  if (!t) return;
  store = { ...store, chats: store.chats.map(c => (c.id === id ? { ...c, title: t, renamed: true } : c)) }; save();
}
export function deleteChat(id: string) {
  store = { chats: store.chats.filter(c => c.id !== id), currentId: store.currentId === id ? null : store.currentId }; save();
}

// ---- export
export function chatAsMarkdown(c: VoiceChat): string {
  const head = `# ${c.title}\n\n_VelorisCharts voice assistant · ${new Date(c.createdAt).toLocaleString()}_\n\n`;
  return head + c.messages.map(m => `**${m.from === "user" ? "You" : "Assistant"}:** ${m.text}`).join("\n\n") + "\n";
}
export function chatAsText(c: VoiceChat): string {
  return `${c.title}\n\n` + c.messages.map(m => `${m.from === "user" ? "User" : "Assistant"}: ${m.text}`).join("\n\n");
}
export function chatAsJson(c: VoiceChat): string {
  // (the role / content shape most AI tools import)
  return JSON.stringify({ title: c.title, created: new Date(c.createdAt).toISOString(),
    messages: c.messages.map(m => ({ role: m.from === "user" ? "user" : "assistant", content: m.text })) }, null, 2);
}
export function downloadChat(c: VoiceChat, kind: "md" | "json") {
  const body = kind === "md" ? chatAsMarkdown(c) : chatAsJson(c);
  const blob = new Blob([body], { type: kind === "md" ? "text/markdown" : "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${c.title.replace(/[^\w\- ]+/g, "").trim().slice(0, 40) || "voice-chat"}.${kind}`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
