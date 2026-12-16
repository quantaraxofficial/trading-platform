// Central sink for "a request the user made did not come back successfully".
//
// Two paths feed the Django admin's "Failed requests" table (core.models.FailedRequest):
//   1. Backend /api/users/* failures are recorded authoritatively by Django's
//      FailedRequestMiddleware (it has the real HTTP status + reason). We do NOT re-log
//      those here — that would be a duplicate of the same event.
//   2. Failures the middleware never sees — the Next.js /api/* data routes (TwelveData
//      proxy) and the cloud-sync raw-fetch misses — are reported by the browser/Node via
//      reportFailure() / reportServerFailure() below, which POST to /api/users/track-failure/.
//
// Both are fire-and-forget: never awaited, never retried, never throwing, one small POST,
// so a report can't block the user or lag the machine (per the no-PC-lag constraint).

// (on the server BACKEND_URL; in the browser the public one, as src/lib/backend.ts)
const REPORT_URL =
  ((typeof window === "undefined" && process.env.BACKEND_URL) || process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000")
    .replace(/\/$/, "") + "/api/users/track-failure/";

function sessionKeyOf(): string {
  try { return typeof localStorage !== "undefined" ? (localStorage.getItem("tv_session_key") || "") : ""; }
  catch { return ""; }
}

export interface FailureReport {
  details?: string;   // longer text kept with the record (a Pine script's code)
  path: string;          // e.g. /api/stock-data
  method?: string;       // GET / POST
  status_code?: number;  // the HTTP status the user saw
  reason_code: string;   // stable tag, e.g. "twelve_data_error", "cloud_sync_failed"
  reason_message?: string;
}

// Browser-side (cloudSync, any client code). Skips the whole call when the browser is offline.
export function reportFailure(r: FailureReport): void {
  try {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    const key = sessionKeyOf();
    const url = key ? `${REPORT_URL}?session_key=${encodeURIComponent(key)}` : REPORT_URL;
    void fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...r, source: "frontend" }),
    }).catch(() => { /* a failed report must not log itself recursively */ });
  } catch { /* ignore */ }
}

// Server-side (imported by Next.js route files, which run in Node with global fetch and no
// localStorage). No session query — the backend attributes user=None, which still records the
// path / status / reason for the admin.
export function reportServerFailure(r: FailureReport): void {
  try {
    void fetch(REPORT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...r, source: "frontend" }),
    }).catch(() => { /* ignore */ });
  } catch { /* ignore */ }
}

// A strategy put on the chart (saved or not), kept for the admin's "Strategies users ran".
// Fire-and-forget like reportFailure; signed out it isn't sent.
export function reportStrategyRun(r: { code: string; name?: string; language?: string; saved?: boolean; symbol?: string; interval?: string }): void {
  try {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    const key = sessionKeyOf();
    if (!key) return;
    void fetch(REPORT_URL.replace(/track-failure\/$/, "strategy-run/") + `?session_key=${encodeURIComponent(key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(r),
    }).catch(() => { /* ignore */ });
  } catch { /* ignore */ }
}

