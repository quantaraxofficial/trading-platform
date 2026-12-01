// Watches what the user does on the chart and records the actions that didn't take effect (Ctrl+Z
// with something to undo but the drawings unchanged, Delete with a drawing selected that stays, a click
// on empty chart that leaves the drawing selected, a drag that doesn't move the chart, a symbol or
// timeframe whose candles never come), plus the page's uncaught JavaScript errors. They go to the
// Django admin's "Failed requests" (reason ui_action_failed / js_error), like the failed data requests.
//
// Light on the machine: a check is one comparison some milliseconds later; the same report is sent once
// a minute at most, and at most a few a minute in all.

import { reportFailure } from "./requestTracker";

const SAME_MS = 60_000;
const MAX_PER_MIN = 6;
const sent = new Map<string, number>();
let windowStart = 0, inWindow = 0;

function send(reason_code: string, what: string, detail: string) {
  const now = Date.now();
  const key = `${reason_code}|${what}|${detail}`;
  if (now - (sent.get(key) ?? 0) < SAME_MS) return;
  if (now - windowStart > 60_000) { windowStart = now; inWindow = 0; }
  if (++inWindow > MAX_PER_MIN) return;
  sent.set(key, now);
  if (sent.size > 200) sent.clear();
  const sym = typeof window !== "undefined" ? String((window as any).__chartSymbol || "") : "";
  reportFailure({
    path: typeof location !== "undefined" ? location.pathname : "/chart",
    method: "UI",
    status_code: 0,
    reason_code,
    reason_message: `${what}: ${detail}${sym ? ` (${sym})` : ""}`.slice(0, 480),
  });
}

/** After `ms`, `ok()` must hold, or the action is recorded as not having taken effect */
export function expectEffect(action: string, ok: () => boolean, failure: string, ms = 400) {
  if (typeof window === "undefined") return;
  window.setTimeout(() => {
    let good = true;
    try { good = ok(); } catch { /* the check itself failing isn't the user's action failing */ }
    if (!good) send("ui_action_failed", action, failure);
  }, ms);
}

let installed = false;
/** The page's uncaught JavaScript errors and unhandled promise rejections, recorded once each */
export function installErrorWatch() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  window.addEventListener("error", e => {
    // (a resource that failed to load, an image say, isn't a script error)
    if (!(e instanceof ErrorEvent) || !e.message) return;
    const where = e.filename ? `${e.filename.split("/").pop()}:${e.lineno}:${e.colno}` : "";
    const frame = String(e.error?.stack || "").split("\n").slice(1, 3).map(s => s.trim()).join(" | ");
    send("js_error", e.message, [where, frame].filter(Boolean).join(" | ") || "no location");
  });
  window.addEventListener("unhandledrejection", e => {
    const r: any = e.reason;
    const msg = r?.message || String(r);
    // (network failures are recorded where the request is made)
    if (/Failed to fetch|NetworkError|Load failed|AbortError/i.test(msg)) return;
    send("js_error", `Unhandled promise: ${msg}`, String(r?.stack || "").split("\n").slice(1, 3).map((s: string) => s.trim()).join(" | ") || "no stack");
  });
}
