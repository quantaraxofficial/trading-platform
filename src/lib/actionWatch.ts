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

function send(reason_code: string, what: string, detail: string, details?: string) {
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
    ...(details ? { details: details.slice(0, 100_000) } : {}),
  });
}

/** A Pine script that failed to compile or run (the Pine Editor): its name, the line, the error and that
 *  line's code — Django admin → Failed requests, reason pine_error */
export function reportPineError(script: string, line: number, message: string, codeLine: string, version: string, code = "") {
  send("pine_error", `${script || "Untitled script"} (Pine ${version || "?"})`, `line ${line}: ${message} | ${codeLine.trim().slice(0, 140)}`, code);
}

/** An alert that fired (Django admin → Failed requests, reason alert_fired): its condition, the price that
 *  fired it, the one before it and their feed — to check an alert that seemed to sound early */
export function reportAlertFired(symbol: string, condition: string, price: number, prev: number | undefined, source: string) {
  send("alert_fired", `Alert ${symbol} ${condition}`, `fired at ${price} (before: ${prev ?? "none"}, feed: ${source}, ${new Date().toISOString().slice(11, 19)} UTC)`);
}

/** After `ms`, `ok()` must hold, or the action is recorded as not having taken effect */
export function expectEffect(action: string, ok: () => boolean, failure: string | (() => string), ms = 400) {
  if (typeof window === "undefined") return;
  const started = Date.now(), hiddenAtStart = document.hidden;
  window.setTimeout(() => {
    // the computer slept or the tab was in the background (timers frozen / throttled): the action had no
    // fair chance, so it isn't judged
    if (hiddenAtStart || document.hidden || Date.now() - started > ms + 3000) return;
    let good = true;
    try { good = ok(); } catch { /* the check itself failing isn't the user's action failing */ }
    if (!good) { let f = typeof failure === "string" ? failure : ""; if (typeof failure === "function") { try { f = failure(); } catch { f = "failed"; } } send("ui_action_failed", action, f); }
  }, ms);
}

// ---- every request and live connection the browser makes: the failures nothing else records ----
// Our backend's own /api/users/* failures (its middleware records them, with the real reason) and the
// site's /api/* data routes' upstream errors (they report themselves) are left to those records; a
// request that never got an answer (offline, timeout, unreachable) is recorded whatever it went to, and
// so is any other site's (Binance…) failure. Addresses are kept without their query (no keys, no ids).
const where = (u: string) => { try { const x = new URL(u, location.href); return x.origin === location.origin ? x.pathname : `${x.host}${x.pathname}`; } catch { return String(u).split("?")[0].slice(0, 120); } };
// analytics / ads beacons (Google Analytics' /g/collect…): their failures, often an ad blocker's, aren't ours
const IGNORED_HOSTS = /(^|\.)(identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com|google-analytics\.com|googletagmanager\.com|doubleclick\.net|googlesyndication\.com|googleadservices\.com|facebook\.(com|net)|clarity\.ms|hotjar\.com|sentry\.io)$/i;
const ignored = (u: string) => { try { return IGNORED_HOSTS.test(new URL(u, location.href).hostname); } catch { return false; } };
const recordedElsewhere = (u: string) => { try { const x = new URL(u, location.href); return /\/api\/users\//.test(x.pathname) || (x.origin === location.origin && x.pathname.startsWith("/api/")); } catch { return false; } };

const refusedKeys = new Set<string>();
const sessionKeyOf = (u: string) => { try { return new URL(u, location.href).searchParams.get("session_key") || ""; } catch { return ""; } };

function installRequestWatch() {
  const orig = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (/track-failure/.test(url) || ignored(url)) return orig(input, init);   // (the reports themselves; analytics beacons)
    // A session the server refused (401: expired, or signed in on another device) isn't sent again:
    // polls (chats, presence, notifications…) left running in an open tab asked every few seconds for
    // hours, hundreds of "session expired" records in the admin. Signing in again gives a new key.
    const key = sessionKeyOf(url);
    if (key && refusedKeys.has(key)) return new Response(JSON.stringify({ error: "session expired" }), { status: 401, headers: { "Content-Type": "application/json" } });
    const method = (init?.method || (typeof input === "object" && "method" in input ? (input as Request).method : "GET") || "GET").toUpperCase();
    const t0 = performance.now();
    try {
      const r = await orig(input, init);
      if (r.status === 401 && key && /\/api\/users\//.test(url)) refusedKeys.add(key);
      // (an opaque answer — a no-cors request — has status 0 and can't be read: not a failure)
      if (!r.ok && r.status !== 304 && r.type !== "opaque" && r.status !== 0 && !recordedElsewhere(url)) {
        send("request_failed", `${method} ${where(url)}`, `HTTP ${r.status} after ${Math.round(performance.now() - t0)} ms`);
      }
      return r;
    } catch (e: any) {
      if (e?.name !== "AbortError" && navigator.onLine !== false) {
        send("request_failed", `${method} ${where(url)}`, `no answer (${e?.message || e}) after ${Math.round(performance.now() - t0)} ms`);
      }
      throw e;
    }
  };
  // Live connections (prices, order books…): one that can't open, or drops without being closed by us
  // (not while the page is being left or reloaded: the browser cuts its connections then)
  let leaving = false;
  window.addEventListener("pagehide", () => { leaving = true; });
  window.addEventListener("beforeunload", () => { leaving = true; });
  const Orig = window.WebSocket;
  const Watched = function (this: any, url: string | URL, protocols?: string | string[]) {
    const ws: WebSocket = protocols === undefined ? new Orig(url) : new Orig(url, protocols);
    const at = where(String(url));
    let opened = false;
    ws.addEventListener("open", () => { opened = true; });
    ws.addEventListener("close", ev => {
      // (offline, or a hidden tab whose connections the browser cuts on purpose: not a failure)
      if (leaving || navigator.onLine === false || document.visibilityState === "hidden") return;
      if (!opened) send("connection_failed", `WebSocket ${at}`, `couldn't connect (code ${ev.code})`);
      else if (ev.code === 1006 || ev.code >= 1011) send("connection_failed", `WebSocket ${at}`, `dropped (code ${ev.code}${ev.reason ? `, ${ev.reason}` : ""})`);
    });
    return ws;
  } as unknown as typeof WebSocket;
  Watched.prototype = Orig.prototype;
  Object.assign(Watched, { CONNECTING: Orig.CONNECTING, OPEN: Orig.OPEN, CLOSING: Orig.CLOSING, CLOSED: Orig.CLOSED });
  window.WebSocket = Watched;
}

let installed = false;
/** The page's uncaught JavaScript errors and unhandled promise rejections, recorded once each; and the
 *  failed requests and dropped live connections (installRequestWatch) */
export function installErrorWatch() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  try { installRequestWatch(); } catch { /* the page works without it */ }
  window.addEventListener("error", e => {
    // (a resource that failed to load, an image say, isn't a script error)
    if (!(e instanceof ErrorEvent) || !e.message) return;
    // (the browser's harmless "ResizeObserver loop completed with undelivered notifications" warning)
    if (/ResizeObserver loop/i.test(e.message)) return;
    const where = e.filename ? `${e.filename.split("/").pop()}:${e.lineno}:${e.colno}` : "";
    const frame = String(e.error?.stack || "").split("\n").slice(1, 4).map(s => s.trim()).join(" | ");
    // (an error without a message — "Uncaught" alone — says what was thrown: its kind and fields)
    let what = "";
    if (!e.error?.message) {
      const x: any = e.error;
      try { what = x == null ? String(x) : `${x?.constructor?.name || typeof x} ${JSON.stringify(x, Object.getOwnPropertyNames(x)).slice(0, 300)}`; } catch { what = typeof x; }
    }
    send("js_error", what ? `${e.message} [thrown: ${what}]` : e.message, [where, frame].filter(Boolean).join(" | ") || "no location");
  });
  window.addEventListener("unhandledrejection", e => {
    const r: any = e.reason;
    const msg = r?.message || String(r);
    // (network failures are recorded where the request is made)
    if (/Failed to fetch|NetworkError|Load failed|AbortError/i.test(msg)) return;
    send("js_error", `Unhandled promise: ${msg}`, String(r?.stack || "").split("\n").slice(1, 3).map((s: string) => s.trim()).join(" | ") || "no stack");
  });
}
