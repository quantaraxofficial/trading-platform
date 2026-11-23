"use client";

// The volume bars' colours. By default they follow the candles (the up / down candle colours at half
// opacity), so a theme picked in Settings → Canvas recolours them too; set by hand (the Volume
// settings, or Settings → Canvas → Volume) they stay as picked until "Match candles". Kept in
// "tv:volumeColors" (synced).
import { useSyncExternalStore } from "react";

export type VolumeColors = { custom: boolean; upColor: string; downColor: string; maColor: string };
const KEY = "tv:volumeColors";
const DEFAULT: VolumeColors = { custom: false, upColor: "rgba(38, 166, 154, 0.5)", downColor: "rgba(239, 83, 80, 0.5)", maColor: "#2962ff" };

const read = (): VolumeColors => { try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return DEFAULT; } };
let state: VolumeColors = typeof window === "undefined" ? DEFAULT : read();
const subs = new Set<() => void>();
if (typeof window !== "undefined") window.addEventListener("storage", e => { if (e.key === KEY) { state = read(); subs.forEach(f => f()); } });

export const volumeColors = {
  get: () => state,
  set(patch: Partial<VolumeColors>) {
    state = { ...state, ...patch };
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage off */ }
    subs.forEach(f => f());
  },
  // back to the candles' colours
  matchCandles() { this.set({ custom: false }); },
};
export const useVolumeColors = (): VolumeColors => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => state, () => DEFAULT);
