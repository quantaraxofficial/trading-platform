// Shared settings files (premium accounts with the extras; backend core/shared_settings.py): your
// settings file published on your account, and other people's found and applied. A shared file
// never carries private parts (the server drops them: alert delivery, replays, watchlists, chart tabs,
// tours seen, the owner's email). Applying one first keeps a copy of what it replaces, so "Restore my
// previous settings" can put them back.

import { BACKEND_URL, backendFetch } from "@/lib/backend";
import { applySettingsFile, buildSettingsFile, type SettingsFile } from "./settingsTransfer";
import { flushCloudSync } from "./cloudSync";

export interface SharedItem {
  id: number; name: string; description: string; size: number; uses: number;
  owner: { name: string; username: string | null }; created_at: string; updated_at: string;
  data?: SettingsFile;
}

const api = (uid: string, rest = "") => `${BACKEND_URL}/api/users/shared-settings/${encodeURIComponent(uid)}/${rest}`;

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await backendFetch(url, init);
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error === "premium_only" ? "Shared settings are part of the premium plan with live replay" : data?.error || "Couldn't reach the server");
  return data as T;
}

export const listShared = (uid: string, q = "") => call<{ items: SharedItem[]; mine: SharedItem[] }>(api(uid) + (q ? `?q=${encodeURIComponent(q)}` : ""));
export const getShared = (uid: string, id: number) => call<SharedItem>(api(uid, `${id}/`));
export const removeShared = (uid: string, id: number) => call<null>(api(uid, `${id}/`), { method: "DELETE" });

export async function shareMine(uid: string, name: string, description: string, account?: { name?: string | null }) {
  const data = await buildSettingsFile({ name: account?.name ?? null }, uid);
  return call<SharedItem>(api(uid), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, description, data }) });
}

// ---------------------------------------------------------------- the copy kept before applying
const BACKUP_KEY = "tv:settingsBackup";
interface Backup { at: string; from: string; values: Record<string, string | null> }

export function settingsBackup(): Backup | null {
  try { const b = JSON.parse(localStorage.getItem(BACKUP_KEY) || "null"); return b && b.values ? b : null; } catch { return null; }
}

// Applies someone's shared settings (reloads the page, as Import does), keeping this account's values
// of the settings it replaces
export async function applyShared(file: SettingsFile, from: string, uid?: string | null) {
  const values: Record<string, string | null> = {};
  for (const key of Object.keys(file.settings)) {
    try { values[key] = localStorage.getItem(key); } catch { /* storage off */ }
  }
  try { localStorage.setItem(BACKUP_KEY, JSON.stringify({ at: new Date().toISOString(), from, values })); } catch { /* full */ }
  await applySettingsFile(file, uid);
}

// Puts back what the last applied shared settings replaced, and reloads
export async function restoreBackup() {
  const b = settingsBackup();
  if (!b) return;
  for (const [key, v] of Object.entries(b.values)) {
    try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, v); } catch { /* full */ }
  }
  try { localStorage.removeItem(BACKUP_KEY); } catch { /* storage off */ }
  // (to the account first, so its copy doesn't come back on the reload)
  try { await flushCloudSync(); } catch { /* offline: kept here, synced later */ }
  window.location.reload();
}
