// A trading game's chart look (set by its organiser: theme, candle colours, background, grid, a
// clean layout) put on the player's chart while they play, and their own settings put back
// after. A copy of their own is kept in this browser until then, so a closed tab mid-game still
// gets them back on the next visit.

import { chartSettings, themeCanvas } from "./chartSettings";
import type { GameLook } from "./games";

const BACKUP_KEY = "tv:gameLookBackup";

export function applyGameLook(look: GameLook) {
  const touches = !!(look.theme || look.up || look.down || look.background || look.grid !== undefined);
  if (touches && !localStorage.getItem(BACKUP_KEY)) {
    try { localStorage.setItem(BACKUP_KEY, JSON.stringify(chartSettings.get())); } catch { /* full */ }
  }
  const cs = chartSettings.get();
  const patch: Record<string, any> = {};
  if (look.theme) Object.assign(patch, themeCanvas(look.theme === "dark"), { colorsTheme: look.theme });
  if (look.up || look.down) {
    const up = look.up || cs.candle.upColor, down = look.down || cs.candle.downColor;
    patch.candle = { ...cs.candle, upColor: up, downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down };
  }
  if (look.background) Object.assign(patch, { backgroundType: "Solid", background: look.background, background2: look.background });
  if (look.grid !== undefined) Object.assign(patch, { vertGrid: look.grid, horzGrid: look.grid });
  if (Object.keys(patch).length) chartSettings.set(patch as any);
  if (look.clean) window.dispatchEvent(new CustomEvent("tv:game-layout", { detail: { clean: true } }));
}

// The player's own settings back (also on the next page load after a game left unfinished)
export function restoreGameLook() {
  window.dispatchEvent(new CustomEvent("tv:game-layout", { detail: { clean: false } }));
  const saved = localStorage.getItem(BACKUP_KEY);
  if (!saved) return;
  localStorage.removeItem(BACKUP_KEY);
  try { chartSettings.set(JSON.parse(saved)); } catch { /* broken copy: keep what's there */ }
}
