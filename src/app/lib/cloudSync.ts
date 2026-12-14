// Cloud sync of the app's settings that otherwise live only in this browser: saved chart layouts,
// watchlists, chart settings and their templates, indicator templates, favorites, theme… While a
// user is signed in, every change to one of these keys is sent to the backend (debounced), and on
// sign-in / when the tab comes back into view the newer copies are fetched. Per key, the most
// recent change wins.

import { BACKEND_URL } from "@/lib/backend";
import { reloadStore } from "../trading/settings";
import { reportFailure } from "@/lib/requestTracker";

const API = `${BACKEND_URL}/api/users/settings/`;

// What follows the user between devices. (Per-device things — panel sizes and docks, open
// tabs, caches — stay local.)
export const SYNCED_KEYS = [
  "tv:layouts", "tv:watchlists", "tv:chartSettings", "tv:chartSettingsTemplates", "tv:chartType", "tv:statusLine",
  "tv:tradingSettings", "tv:indicatorTemplates", "tv:emaDefaults", "tv:favoriteIndicators", "tv:favoriteIntervals",
  "tv_favorite_tools", "tv:customColors", "tv:savedReplays", "tv:theme", "tv:chartTimezone", "tv:pineEditorSettings",
  "tv:alert-notify", "tv:indicators", "tv:customIntervals", "tv:intervalMenuSections", "tv:chartBgImage", "tv:collabChatThemes",
  "tv:widgetLayout", "tv:widgetLayoutTemplates", "tv:floatingPanels", "tv:panelWidths", "tv:layoutLocked", "tv:newsGuard", "tv:propGuards", "tv:volumeColors", "tv:sessionRiskPct", "tv:sessionRiskBase", "tv:voiceChats", "tv:scriptTemplates", "tv:toursSeen", "tv:onboarding",
];
const SYNCED = new Set(SYNCED_KEYS);
const META_KEY = "tv:syncMeta"; // key -> time of its last change here (ms)

let uid: string | null = null;
let applying = false;
const dirty = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;
let hooked = false;

function readMeta(): Record<string, number> {
  try { return JSON.parse(localStorage.getItem(META_KEY) || "{}") || {}; } catch { return {}; }
}
function writeMeta(key: string, t: number) {
  const m = readMeta();
  m[key] = t;
  try { localStorage.setItem(META_KEY, JSON.stringify(m)); } catch { /* full */ }
}
const sessionKey = () => { try { return localStorage.getItem("tv_session_key") || ""; } catch { return ""; } };
// The session key travels in the query (a custom header would need a CORS preflight the backend doesn't allow)
const url = () => `${API}${encodeURIComponent(uid || "")}/?session_key=${encodeURIComponent(sessionKey())}`;

// Notices every write to a synced key, however the app makes it
function installHook() {
  if (hooked || typeof window === "undefined") return;
  hooked = true;
  const setItem = Storage.prototype.setItem;
  const removeItem = Storage.prototype.removeItem;
  Storage.prototype.setItem = function (key: string, value: string) {
    setItem.call(this, key, value);
    if (this === window.localStorage && SYNCED.has(key) && !applying) changed(key);
  };
  Storage.prototype.removeItem = function (key: string) {
    removeItem.call(this, key);
    if (this === window.localStorage && SYNCED.has(key) && !applying) changed(key);
  };
}

function changed(key: string) {
  writeMeta(key, Date.now());
  if (!uid) return;
  dirty.add(key);
  if (refused()) return;      // (goes up once the session is back)
  if (timer) clearTimeout(timer);
  timer = setTimeout(push, 1500);
}

// Writes a copy that came from the server, without sending it straight back
function applyRemote(key: string, value: string, updatedAt: number) {
  applying = true;
  try { localStorage.setItem(key, value); } catch { /* full */ } finally { applying = false; }
  writeMeta(key, updatedAt);
  reloadStore(key);
}

// No connection yet (offline, or the device just woke from sleep and hasn't reconnected: the tab
// turning visible pulls at once): wait for it and try again a few times before giving up, so a
// moment without a network isn't a failure (Django Admin's failed requests)
const RETRY_WAITS_MS = [2000, 6000, 15000];
const offline = () => typeof navigator !== "undefined" && navigator.onLine === false;
const whenOnline = (): Promise<void> => offline()
  ? new Promise(resolve => window.addEventListener("online", () => resolve(), { once: true }))
  : Promise.resolve();
async function fetchRetrying(input: string, init?: RequestInit): Promise<Response> {
  for (let i = 0; ; i++) {
    await whenOnline();
    try { return await fetch(input, init); }
    catch (err) {
      if (i >= RETRY_WAITS_MS.length) throw err;
      await new Promise(r => setTimeout(r, RETRY_WAITS_MS[i]));
    }
  }
}

// The server refused this browser's session (401 / 403: it expired, or the account signed in on
// another device): no more calls until the session changes (signing in again gives a new key); the
// changes wait and go up then. Without this a tab left open retried every few seconds for hours,
// thousands of failed requests in the admin.
let refusedFor: string | null = null;
const refused = () => refusedFor !== null && refusedFor === sessionKey();
function markRefused(status: number, method: string) {
  const first = !refused();
  refusedFor = sessionKey();
  if (first) reportFailure({ path: `${API}${encodeURIComponent(uid || "")}/`, method, status_code: status, reason_code: "cloud_sync_failed", reason_message: `settings sync paused: the session was refused (${status}); resumes after signing in again` });
}

// A failed upload (server busy, offline) is tried again shortly
function retryLater(keys: string[]) {
  keys.forEach((k) => dirty.add(k));
  if (!timer) timer = setTimeout(push, 5000);
}

async function push() {
  timer = null;
  if (!uid || !dirty.size || refused()) return;
  const keys = Array.from(dirty);
  dirty.clear();
  const meta = readMeta();
  const settings: Record<string, { value: string; updated_at: number }> = {};
  for (const k of keys) {
    const v = localStorage.getItem(k);
    if (v !== null) settings[k] = { value: v, updated_at: meta[k] || Date.now() };
  }
  if (!Object.keys(settings).length) return;
  try {
    const res = await fetchRetrying(url(), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ settings }) });
    if (res.status === 401 || res.status === 403) {
      keys.forEach((k) => dirty.add(k));   // (kept for when the session is back)
      markRefused(res.status, "POST"); return;
    }
    if (!res.ok) {
      reportFailure({ path: `${API}${encodeURIComponent(uid || "")}/`, method: "POST", status_code: res.status, reason_code: "cloud_sync_failed", reason_message: `settings upload failed (${res.status})` });
      retryLater(keys); return;
    }
    // The server keeps a newer copy (changed on another device meanwhile): take that one
    const kept = await res.json();
    const applied: string[] = [];
    for (const [k, item] of Object.entries<any>(kept || {})) {
      if (item && item.updated_at > (settings[k]?.updated_at ?? 0)) { applyRemote(k, item.value, item.updated_at); applied.push(k); }
    }
    if (applied.length) window.dispatchEvent(new CustomEvent("tv:cloud-sync", { detail: { keys: applied } }));
  } catch (err: any) {
    reportFailure({ path: `${API}${encodeURIComponent(uid || "")}/`, method: "POST", status_code: 0, reason_code: "cloud_sync_failed", reason_message: `settings upload threw: ${String(err?.message || err)}` });
    retryLater(keys); // offline or the server busy
  }
}

// Uploads what's waiting now (e.g. before a reload), instead of after the usual pause
export async function flushCloudSync() {
  if (timer) { clearTimeout(timer); timer = null; }
  await push();
}

// Fetches the server's copies; newer ones replace this browser's, and keys this browser changed
// more recently go up
// (one at a time: the tab turning visible again while one waits for the network joins it)
let pulling: Promise<string[]> | null = null;
export function pullAndMerge(): Promise<string[]> {
  if (!pulling) pulling = pull().finally(() => { pulling = null; });
  return pulling;
}

async function pull(): Promise<string[]> {
  if (!uid || refused()) return [];
  const forUid = uid;
  let remote: Record<string, { value: string; updated_at: number }> = {};
  try {
    const res = await fetchRetrying(url());
    if (uid !== forUid) return [];   // (signed out or switched while it waited)
    if (res.status === 401 || res.status === 403) { markRefused(res.status, "GET"); return []; }
    if (!res.ok) {
      reportFailure({ path: `${API}${encodeURIComponent(uid || "")}/`, method: "GET", status_code: res.status, reason_code: "cloud_sync_failed", reason_message: `settings pull failed (${res.status})` });
      return [];
    }
    remote = await res.json();
  } catch (err: any) {
    reportFailure({ path: `${API}${encodeURIComponent(uid || "")}/`, method: "GET", status_code: 0, reason_code: "cloud_sync_failed", reason_message: `settings pull threw: ${String(err?.message || err)}` });
    return [];
  }
  const meta = readMeta();
  const applied: string[] = [];
  for (const key of SYNCED_KEYS) {
    const r = remote[key];
    const local = localStorage.getItem(key);
    const lt = meta[key] || 0;
    if (r && r.updated_at > lt) { if (r.value !== local) { applyRemote(key, r.value, r.updated_at); applied.push(key); } else writeMeta(key, r.updated_at); }
    else if (local !== null && (!r || lt > r.updated_at)) { if (!lt) writeMeta(key, Date.now()); dirty.add(key); }
  }
  if (dirty.size) await push();
  if (applied.length) window.dispatchEvent(new CustomEvent("tv:cloud-sync", { detail: { keys: applied } }));
  return applied;
}

// Signed in: start syncing as this user; signed out: stop (this browser keeps its copies)
export function setCloudSyncUser(nextUid: string | null) {
  installHook();
  if (nextUid === uid) return;
  uid = nextUid;
  dirty.clear();
  if (uid) ready = pullAndMerge().then(() => undefined, () => undefined);
}

// Resolves once the signed-in account's copies have come down (or failed to): e.g. the guided tours
// wait for it, so a tour seen on another device isn't shown again
let ready: Promise<void> = Promise.resolve();
export const cloudSyncReady = () => ready;

// Another device may have changed something while this tab was in the background
if (typeof window !== "undefined") {
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && uid) pullAndMerge(); });
}

// Changes made before sign-in still get their time stamped
if (typeof window !== "undefined") installHook();
