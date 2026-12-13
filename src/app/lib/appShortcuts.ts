"use client";

// Shortcuts for VelorisCharts's own features (AI range, news guard, prop guard, Telegram, layout lock,
// chats, Message center…), on every system: written here as Alt + Shift + a letter, which is
// Option + Shift on a Mac (matched by the physical key, e.code, since Option changes the character).
// The Keyboard shortcuts dialog lists these from FEATURE_SHORTCUTS, so the list and the keys stay one.
import { armAiRange, disarmAiRange } from "./aiRange";
import { newsGuard } from "./newsGuard";
import { setLayoutLocked } from "../components/PanelResizer";

export type FeatureShortcut = { label: string; keys: string[]; code: string; premium?: boolean; run: (ctx: { uid: string | null }) => void };

const panel = (id: string) => () => window.dispatchEvent(new CustomEvent("tv:open-panel", { detail: { id } }));
let aiArmed = false;
let lockOn = (() => { try { return localStorage.getItem("tv:layoutLocked") === "1"; } catch { return false; } })();

export const FEATURE_SHORTCUTS: FeatureShortcut[] = [
  { label: "AI range (select a range to ask about)", keys: ["Alt", "Shift", "A"], code: "KeyA",
    run: ({ uid }) => { if (aiArmed) disarmAiRange(); else armAiRange(uid); aiArmed = !aiArmed; } },
  { label: "News guard on / off", keys: ["Alt", "Shift", "N"], code: "KeyN", run: () => newsGuard.set({ on: !newsGuard.get().on }) },
  { label: "Prop firm rule guard", keys: ["Alt", "Shift", "P"], code: "KeyP", premium: true, run: panel("prop_guard") },
  { label: "Telegram alerts", keys: ["Alt", "Shift", "T"], code: "KeyT", run: () => window.dispatchEvent(new CustomEvent("tv:open-telegram")) },
  { label: "Backtest sessions", keys: ["Alt", "Shift", "K"], code: "KeyK", run: panel("backtest_sessions") },
  { label: "Screener", keys: ["Alt", "Shift", "X"], code: "KeyX", run: () => window.dispatchEvent(new CustomEvent("tv:toggle-screener")) },
  { label: "Voice assistant", keys: ["Alt", "Shift", "V"], code: "KeyV", run: panel("voice") },
  { label: "Chats", keys: ["Alt", "Shift", "C"], code: "KeyC", premium: true, run: panel("chats") },
  { label: "Notifications", keys: ["Alt", "Shift", "O"], code: "KeyO", premium: true, run: panel("notifications") },
  { label: "Message center", keys: ["Alt", "Shift", "M"], code: "KeyM", premium: true, run: () => window.open("/messages", "_blank") },
  { label: "Leaderboard and people search", keys: ["Alt", "Shift", "E"], code: "KeyE", premium: true, run: () => window.open("/leaderboard", "_blank") },
  { label: "Lock / unlock the layout's sizes", keys: ["Alt", "Shift", "L"], code: "KeyL", premium: true,
    run: () => { lockOn = !lockOn; setLayoutLocked(lockOn); } },
  { label: "Redesign the layout", keys: ["Alt", "Shift", "D"], code: "KeyD", premium: true, run: () => window.dispatchEvent(new CustomEvent("tv:redesign")) },
];

// The page's handler (ChartApp): Alt / Option + Shift + the letter, not while typing
export function installFeatureShortcuts(get: () => { uid: string | null; extras: boolean }) {
  const onKey = (e: KeyboardEvent) => {
    if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.repeat) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest?.(".monaco-editor"))) return;
    const s = FEATURE_SHORTCUTS.find(x => x.code === e.code);
    if (!s) return;
    const { uid, extras } = get();
    if (s.premium && !extras) return;
    e.preventDefault();
    e.stopPropagation();
    // (the lock's state as it is now, it may have been clicked)
    try { lockOn = localStorage.getItem("tv:layoutLocked") === "1"; } catch { /* storage off */ }
    s.run({ uid });
  };
  window.addEventListener("keydown", onKey, true);
  return () => window.removeEventListener("keydown", onKey, true);
}

// ⌘ ⌥ ⇧ on a Mac, Ctrl / Alt / Shift elsewhere
export const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
export const keyLabel = (k: string) => (isMac() ? ({ Ctrl: "⌘", Alt: "⌥", Shift: "⇧", Delete: "⌫", Esc: "esc" } as Record<string, string>)[k] ?? k : k);
