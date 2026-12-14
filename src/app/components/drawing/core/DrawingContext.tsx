"use client";

import { gameRules, useGamePlay, useGameWatching } from "@/app/lib/games";
import { positionDrawingAdded, positionDrawingChanged, positionDrawingDeleted, setLinkedPositionSymbols, syncAwaitingEnter } from "@/app/lib/positionOrders";
import { trackFeature } from "@/app/lib/featureUse";
import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useSyncExternalStore } from 'react';
import { registerVoiceCommands, registerToolPicker } from '@/app/lib/voice/registry';

export type DrawingType =
  | 'trendline' | 'horizontal_line' | 'horizontal_ray' | 'text' | 'rectangle' | 'fibonacci'
  | 'ray' | 'info_line' | 'extended_line' | 'trend_angle' | 'vertical_line' | 'cross_line'
  // Fibonacci & Gann, patterns, Elliott waves, cycles, forecasting, volume-based and measurers
  // (drawn by tools/advanced — see its registry)
  | 'fib_trend_ext' | 'fib_channel' | 'fib_timezone' | 'fib_speed_resist_fan' | 'fib_trend_time' | 'fib_circles'
  | 'fib_spiral' | 'fib_speed_resist_arcs' | 'fib_wedge' | 'pitchfan'
  | 'gannbox' | 'gannbox_fixed' | 'gannbox_square' | 'gannbox_fan'
  | 'xabcd_pattern' | 'cypher_pattern' | 'head_and_shoulders' | 'abcd_pattern' | 'triangle_pattern' | 'three_drives_pattern'
  | 'elliott_impulse_wave' | 'elliott_correction' | 'elliott_triangle_wave' | 'elliott_double_combo' | 'elliott_triple_combo'
  | 'cyclic_lines' | 'time_cycles' | 'sine_line'
  | 'forecast' | 'bars_pattern' | 'ghost_feed' | 'projection'
  | 'anchored_vwap' | 'fixed_range_volume_profile' | 'anchored_volume_profile'
  | 'price_range' | 'date_range' | 'date_and_price_range'
  | 'parallel_channel' | 'regression_trend' | 'flat_bottom' | 'disjoint_angle'
  | 'pitchfork' | 'schiff_pitchfork' | 'schiff_pitchfork_modified' | 'inside_pitchfork'
  | 'text_note' | 'price_note' | 'note' | 'table' | 'callout' | 'comment' | 'price_label' | 'signpost' | 'flag'
  | 'image' | 'tweet' | 'idea'
  | 'brush' | 'highlighter' | 'arrow_marker' | 'arrow' | 'arrow_mark_up' | 'arrow_mark_down'
  | 'rotated_rectangle' | 'path' | 'circle' | 'ellipse' | 'polyline' | 'triangle' 
  | 'arc' | 'curve' | 'double_curve' | 'measure' | 'long_position' | 'short_position' | 'emoji'
  | 'cross' | 'dot' | 'arrow_cursor' | 'eraser' | 'magic' | 'demonstration' | 'zoom_in';

export interface BaseDrawing {
  id: string;
  type: DrawingType;
  visible: boolean;
  locked: boolean;
  // The Object tree's group this drawing is in (members share the id and name), and when it
  // was last changed (the tree's "Modified: …" tooltip)
  group?: { id: string; name: string };
  modifiedAt?: number;
  stroke: string;
  strokeWidth: number;
  points: any[];
  emojiChar?: string;
  scaleX?: number;
  scaleY?: number;
  rotation?: number;
  initialBarWidth?: number;
  text?: string;
  textColor?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  // Trendline specific
  lineStyle?: 'solid' | 'dashed' | 'dotted';
  extendLeft?: boolean;
  extendRight?: boolean;
  showPriceLabels?: boolean;
  showMiddlePoint?: boolean;
  showStats?: boolean;
  statsPosition?: 'Left' | 'Center' | 'Right';
  visibility?: {
    ticks?: { enabled: boolean; from: number; to: number };
    seconds?: { enabled: boolean; from: number; to: number };
    minutes?: { enabled: boolean; from: number; to: number };
    hours?: { enabled: boolean; from: number; to: number };
    days?: { enabled: boolean; from: number; to: number };
    weeks?: { enabled: boolean; from: number; to: number };
    months?: { enabled: boolean; from: number; to: number };
    ranges?: { enabled: boolean };
  };
  // Fibonacci specific
  showTrendLine?: boolean;
  trendLineColor?: string;
  trendLineStyle?: 'solid' | 'dashed' | 'dotted';
  fibLevels?: { id: string; enabled: boolean; value: number; color: string }[];
  useOneColor?: boolean;
  oneColor?: string;
  extendLeft?: boolean;
  extendRight?: boolean;
  levelsLineWidth?: number;
  levelsLineStyle?: 'solid' | 'dashed' | 'dotted';
  showBackground?: boolean;
  backgroundColor?: string;
  backgroundOpacity?: number; // 0 to 1
  showBorder?: boolean;
  borderColor?: string;
  textWrap?: boolean;
  // Horizontal Ray specific
  priceLabel?: boolean;
  textVAlign?: 'Top' | 'Middle' | 'Bottom';
  textHAlign?: 'Left' | 'Center' | 'Right';
  // Long Position specific
  accountSize?: number;
  accountSizeCurrency?: string;
  lotSize?: number;
  risk?: number;
  riskType?: '%' | 'Cash';
  entryPrice?: number;
  leverage?: number;
  profitTicks?: number;
  profitPrice?: number;
  stopTicks?: number;
  stopPrice?: number;
  qtyPrecision?: string;
  stopFillColor?: string;
  targetFillColor?: string;
  statsMode?: string;
  compactStatsMode?: boolean;
  alwaysShowStats?: boolean;
}

interface DrawingContextType {
  activeTool: DrawingType | null;
  setActiveTool: (tool: DrawingType | null) => void;
  activeEmoji: string | null;
  setActiveEmoji: (emoji: string | null) => void;
  drawings: BaseDrawing[];
  setDrawings: React.Dispatch<React.SetStateAction<BaseDrawing[]>>;
  // Replaces the drawings as one undoable step (reordering, grouping… from the Object tree)
  applyDrawings: (next: BaseDrawing[]) => void;
  // A change someone else made in a collab chart: applied to the drawings and to every undo step
  // (so undo only takes back this user's own changes); `reset` starts the history afresh
  applyRemoteDrawings: (fn: (list: BaseDrawing[]) => BaseDrawing[], reset?: boolean) => void;
  addDrawing: (drawing: BaseDrawing) => void;
  updateDrawing: (id: string, updates: Partial<BaseDrawing>) => void;
  updateMultipleDrawings: (ids: string[], updates: Partial<BaseDrawing>) => void;
  deleteDrawing: (id: string) => void;
  deleteMultipleDrawings: (ids: string[]) => void;
  clearDrawings: () => void;
  selectedShapeId: string | null;
  setSelectedShapeId: (id: string | null) => void;
  // Multi-select
  selectedShapeIds: Set<string>;
  setSelectedShapeIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  addToSelection: (id: string) => void;
  removeFromSelection: (id: string) => void;
  clearSelection: () => void;
  // History for Undo/Redo
  undo: () => void;
  // A settings dialog's edits: begin when it opens; cancel puts the drawings and the undo
  // history back as they were (its live changes leave nothing behind)
  beginEditSession: () => EditSession;
  cancelEditSession: (s: EditSession) => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  shiftDrawings: (shift: number) => void;
  symbol: string;
  setSymbol: (symbol: string) => void;
  favoriteTools: DrawingType[];
  toggleFavoriteTool: (tool: DrawingType) => void;
  reorderFavoriteTools: (next: DrawingType[]) => void;
  isFavoritesToolbarVisible: boolean;
  setIsFavoritesToolbarVisible: (visible: boolean) => void;
  magnetMode: 'off' | 'weak' | 'strong';
  setMagnetMode: (mode: 'off' | 'weak' | 'strong') => void;
  // "Keep drawing": the tool stays active after a drawing is finished
  keepDrawing: boolean;
  setKeepDrawing: (on: boolean) => void;
  defaultSettings: Partial<Record<DrawingType, Partial<BaseDrawing>>>;
  updateDefaultSettings: (type: DrawingType, settings: Partial<BaseDrawing>) => void;
  allDrawingsLocked: boolean;
  toggleLockAllDrawings: () => void;
  allDrawingsHidden: boolean;
  toggleHideAllDrawings: () => void;
}

import { useAuth } from '@/context/AuthContext';
import { isTypingTarget } from '../../../lib/isTypingTarget';
import { writeDrawingIndex } from '../../../lib/drawingIndex';
import { backendFetch, BACKEND_URL } from "@/lib/backend";
import { cleanDrawings } from '../../../lib/drawingData';
import { expectEffect } from '@/lib/actionWatch';
import { reportFailure } from "@/lib/requestTracker";
import { useCollabChartActive } from '../../../lib/collab/session';
import { getDrawingSession, getSessionDrawings, registerDrawingsGetter, saveSessionDrawings, subscribeDrawingSession } from '@/app/analytics/sessions';

const DrawingContext = createContext<DrawingContextType | undefined>(undefined);

export function DrawingProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  // Telemetry (action logging to the bot backend) was cut from this branch — keep the
  // call sites but route them to a no-op so nothing else needs to change
  const logAction = (_action: string, _data: unknown) => {};
  // In a collab chart the drawings are the room's (CollabDrawingSync), not this user's saved ones
  // (a collab chart, or the organiser watching a game player: drawings that aren't this user's to load or save)
  const watchingGame = useGameWatching();
  const inCollab = useCollabChartActive() || watchingGame;
  // (playing a trading game: the chart draws into the game's own drawings, kept only while it's
  // played; the symbol's saved drawings aren't shown, changed or saved over, and come back after)
  const gp = useGamePlay();
  const gameScope = gp.token && (gp.phase === "waiting" || gp.phase === "starting" || gp.phase === "playing") ? gp.token : null;
  const [symbol, setSymbol] = useState<string>('');
  const [activeTool, setActiveToolState] = useState<DrawingType | null>(null);
  // (a trading game that switches drawing off: no drawing tools)
  const setActiveTool = useCallback((t: React.SetStateAction<DrawingType | null>) => {
    if (typeof t !== "function" && t && !gameRules.allowTool(t)) return;
    setActiveToolState(t);
  }, []);
  const [activeEmoji, setActiveEmoji] = useState<string | null>(null);
  const [drawings, setDrawings] = useState<BaseDrawing[]>([]);
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [selectedShapeIds, setSelectedShapeIds] = useState<Set<string>>(new Set());
  // Read-only view for debugging and automated checks, like window.__chartFullData
  useEffect(() => { (window as any).__drawings = drawings; }, [drawings]);
  useEffect(() => { (window as any).__selectedDrawingId = selectedShapeId; }, [selectedShapeId]);
  useEffect(() => { (window as any).__selectedDrawingIds = Array.from(selectedShapeIds); }, [selectedShapeIds]);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [favoriteTools, setFavoriteTools] = useState<DrawingType[]>([]);
  const [isFavoritesToolbarVisible, setIsFavoritesToolbarVisible] = useState(true);
  const [magnetMode, setMagnetMode] = useState<'off' | 'weak' | 'strong'>('off');
  const [keepDrawing, setKeepDrawingState] = useState(false);
  useEffect(() => {
    try { setKeepDrawingState(localStorage.getItem('tv:keepDrawing') === '1'); } catch { /* ignore */ }
  }, []);
  const setKeepDrawing = useCallback((on: boolean) => {
    setKeepDrawingState(on);
    try { localStorage.setItem('tv:keepDrawing', on ? '1' : '0'); } catch { /* ignore */ }
  }, []);
  
  const [history, setHistory] = useState<BaseDrawing[][]>([[]]);
  const [historyIndex, setHistoryIndex] = useState(0);
  // The latest drawings / history position, for functions called from long-lived listeners
  // (e.g. the window middle-click delete): building the next list from a stale `drawings`
  // would bring back shapes deleted since that listener was registered. Written straight
  // away on each change so two edits before the next render still chain.
  const drawingsRef = useRef(drawings);
  // (which symbols' trades a Long / Short drawing drives: their own lines aren't drawn too, lib/positionOrders)
  useEffect(() => {
    setLinkedPositionSymbols(drawings.filter((d: any) => d.orderId && d.orderSymbol && (d.type === 'long_position' || d.type === 'short_position')).map((d: any) => d.orderSymbol));
    syncAwaitingEnter(drawings as any);
  }, [drawings]);
  drawingsRef.current = drawings;
  const historyIndexRef = useRef(historyIndex);
  historyIndexRef.current = historyIndex;
  const commitDrawings = (next: BaseDrawing[]) => {
    drawingsRef.current = next;
    setDrawings(next);
  };

  const [defaultSettings, setDefaultSettings] = useState<Partial<Record<DrawingType, Partial<BaseDrawing>>>>({});

  // Load default settings from backend
  useEffect(() => {
    if (user) {
      const loadDefaultSettings = async () => {
        try {
          const res = await backendFetch(`${BACKEND_URL}/api/users/templates/${user.uid}/`);
          if (res.ok) {
            const data = await res.json();
            const defaults: Partial<Record<DrawingType, Partial<BaseDrawing>>> = {};
            data.forEach((t: any) => {
              if (t.name === 'default') {
                defaults[t.tool_type as DrawingType] = t.settings;
              }
            });
            setDefaultSettings(defaults);
          }
        } catch (error) {
          console.error("Error loading default settings:", error);
        }
      };
      loadDefaultSettings();
    }
  }, [user]);

  // The tool's whole last-used style is saved, not just the change: the server replaces the
  // "default" template's settings, so sending one change wiped the others (after a reload only the
  // last thing changed was kept). Saved a moment after the last change, so typing in a settings
  // field doesn't send one request per key.
  const defaultSettingsRef = useRef(defaultSettings);
  defaultSettingsRef.current = defaultSettings;
  const defaultSaveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const updateDefaultSettings = (type: DrawingType, newSettings: Partial<BaseDrawing>) => {
    const settingsToSave: any = { ...(defaultSettingsRef.current[type] || {}), ...newSettings };
    for (const k of ['id', 'type', 'points', 'visible', 'locked', 'modifiedAt', 'group', 'text']) delete settingsToSave[k];
    defaultSettingsRef.current = { ...defaultSettingsRef.current, [type]: settingsToSave };
    setDefaultSettings(prev => ({ ...prev, [type]: settingsToSave }));

    if (user) {
      const uid = user.uid;
      clearTimeout(defaultSaveTimers.current[type]);
      defaultSaveTimers.current[type] = setTimeout(() => {
        delete defaultSaveTimers.current[type];
        backendFetch(`${BACKEND_URL}/api/users/templates/${uid}/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'default', tool_type: type, settings: defaultSettingsRef.current[type] || settingsToSave }),
        }).catch(err => console.warn("Failed to save default settings", err));
      }, 600);
    }
  };
  // Tools' default styles set from outside (the voice assistant copying a picture's drawings' look,
  // lib/voice/imageDrawings): tv:set-tool-defaults { defaults: { [tool]: style | null }, replace? }
  // merges each into the tool's default (replace: puts exactly that back, null: none). The
  // current ones are readable as window.__drawingDefaults (to put them back)
  const updateDefaultsRef = useRef(updateDefaultSettings);
  updateDefaultsRef.current = updateDefaultSettings;
  useEffect(() => { (window as any).__drawingDefaults = defaultSettings; }, [defaultSettings]);
  useEffect(() => {
    const onSet = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      if (!d.defaults || typeof d.defaults !== 'object') return;
      for (const [type, style] of Object.entries(d.defaults as Record<string, Partial<BaseDrawing> | null>)) {
        if (d.replace) {
          // (exactly as given: what's not in it is no longer part of the default)
          const t = type as DrawingType;
          defaultSettingsRef.current = { ...defaultSettingsRef.current, [t]: {} };
          setDefaultSettings(prev => ({ ...prev, [t]: {} }));
          updateDefaultsRef.current(t, style || {});
        } else if (style) updateDefaultsRef.current(type as DrawingType, style);
      }
    };
    window.addEventListener('tv:set-tool-defaults', onSet);
    return () => window.removeEventListener('tv:set-tool-defaults', onSet);
  }, []);

  // (a save still waiting when the page goes is sent at once)
  useEffect(() => {
    const flush = () => {
      if (!user) return;
      for (const [type, t] of Object.entries(defaultSaveTimers.current)) {
        clearTimeout(t);
        delete defaultSaveTimers.current[type];
        backendFetch(`${BACKEND_URL}/api/users/templates/${user.uid}/`, {
          method: 'POST', keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'default', tool_type: type, settings: defaultSettingsRef.current[type as DrawingType] || {} }),
        }).catch(() => {});
      }
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [user]);

  // Load favorites: from backend if logged in, else from localStorage
  useEffect(() => {
    const loadFavorites = async () => {
      if (user) {
        try {
          const res = await backendFetch(`${BACKEND_URL}/api/users/favorites/${user.uid}/`);
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data) && data.length > 0) {
              setFavoriteTools(data);
              localStorage.setItem('tv_favorite_tools', JSON.stringify(data));
              return;
            }
          }
        } catch (e) {
          console.warn("Failed to load favorites from backend, using localStorage", e);
        }
      }
      // Fallback to localStorage
      try {
        const stored = localStorage.getItem('tv_favorite_tools');
        if (stored) {
          setFavoriteTools(JSON.parse(stored));
        }
      } catch (e) {
        console.warn("Failed to load favorite tools from localStorage", e);
      }
    };
    loadFavorites();
  }, [user]);

  const toggleFavoriteTool = (tool: DrawingType) => {
    setFavoriteTools(prev => {
      const newFavs = prev.includes(tool) 
        ? prev.filter(t => t !== tool)
        : [...prev, tool];
      saveFavorites(newFavs);
      return newFavs;
    });
  };
  // Kept in this browser and, signed in, in the account (in their order)
  const saveFavorites = (newFavs: DrawingType[]) => {
    try { localStorage.setItem('tv_favorite_tools', JSON.stringify(newFavs)); } catch { /* full */ }
    if (user) {
      backendFetch(`${BACKEND_URL}/api/users/favorites/${user.uid}/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ favorites: newFavs })
      }).catch(err => console.warn("Failed to save favorites to backend", err));
    }
  };
  // The favourites in a new order (dragged in the favourites toolbar)
  const reorderFavoriteTools = (next: DrawingType[]) => {
    setFavoriteTools(next);
    saveFavorites(next);
  };

  // Whose drawings the chart shows: the symbol's, or — while a backtest session is open — that
  // session's own (analytics/sessions.ts), so sessions on the same symbol never mix their drawings
  const drawingSession = useSyncExternalStore(subscribeDrawingSession, getDrawingSession, () => null);
  const scopeKey = drawingSession ? `session:${drawingSession}` : `symbol:${symbol}`;
  // The scope whose drawings are in state: nothing is saved anywhere until they've loaded
  const loadedScopeRef = useRef<string | null>(null);
  const loadedAtRef = useRef(0);
  const scopeKeyRef = useRef(scopeKey);
  scopeKeyRef.current = scopeKey;
  const drawingsNowRef = useRef(drawings);
  drawingsNowRef.current = drawings;
  useEffect(() => { registerDrawingsGetter(() => drawingsNowRef.current); }, []);

  // Load drawings when the user, symbol or backtest session changes
  useEffect(() => {
    if (inCollab) return;
    if (gameScope) {
      // (a symbol save still waiting goes first)
      const pending = pendingSaveRef.current;
      if (pending) pending.run(true);
      loadedScopeRef.current = `game:${gameScope}`;
      commitDrawings([]); setHistory([[]]); setHistoryIndex(0);
      return;
    }
    loadedScopeRef.current = null;
    let gone = false;
    // Couldn't load them: an empty chart rather than the previous symbol's (or session's) drawings,
    // and nothing saved over the real ones (the scope stays "not loaded")
    const clearShown = () => { setDrawings([]); setHistory([[]]); setHistoryIndex(0); };
    const show = (data: BaseDrawing[], key: string) => {
      if (gone) return;
      loadedScopeRef.current = key;
      loadedAtRef.current = Date.now();
      setDrawings(data);
      setHistory([data]);
      setHistoryIndex(0);
    };
    if (user && drawingSession) {
      const key = `session:${drawingSession}`;
      getSessionDrawings(user.uid, drawingSession)
        .then(d => show(cleanDrawings<BaseDrawing>(d), key))
        .catch(error => { console.error("Error loading the session's drawings:", error); if (!gone) clearShown(); })
        .finally(() => { if (!gone) setIsInitialLoad(false); });
    } else if (user && symbol) {
      // A failed load (the server refusing a session key not issued yet, the network) is tried
      // again a few times: until it loads the chart stays empty and nothing is saved over the
      // real ones
      const loadDrawings = async () => {
        for (const wait of [0, 1500, 4000, 10000]) {
          if (wait) await new Promise(r => setTimeout(r, wait));
          if (gone) return;
          try {
            const res = await backendFetch(`${BACKEND_URL}/api/users/drawings/${user.uid}/?symbol=${encodeURIComponent(symbol)}`);
            if (res.ok) {
              const loaded = cleanDrawings<BaseDrawing>(await res.json());
              // (anything drawn while it was still loading is kept, and saved with them)
              const drawnMeanwhile = wait ? drawingsNowRef.current.filter(d => !loaded.some(x => x.id === d.id)) : [];
              show([...loaded, ...drawnMeanwhile], `symbol:${symbol}`);
              if (!gone) setIsInitialLoad(false);
              return;
            }
            console.warn(`[Drawings] load refused (${res.status}); trying again`);
          } catch (error) {
            console.error("Error loading drawings:", error);
          }
          if (!gone && !wait) { clearShown(); setIsInitialLoad(false); }
        }
      };
      loadDrawings();
    } else {
      show([], `symbol:${symbol}`);
    }
    return () => { gone = true; };
  }, [user, symbol, inCollab, drawingSession, gameScope]);

  // The local per-symbol index of drawings (Manage layout drawings), once this symbol's are loaded
  // (a backtest session's drawings aren't the symbol's)
  useEffect(() => {
    if (!symbol || (user && isInitialLoad) || inCollab || drawingSession || gameScope) return;
    const t = setTimeout(() => writeDrawingIndex(symbol, drawings), 300);
    return () => clearTimeout(t);
  }, [drawings, symbol, user, isInitialLoad, inCollab, drawingSession, gameScope]);

  // Save drawings when they change (debounced), to the symbol or to the open backtest session; a
  // save still waiting when the session closes (or the page goes) is sent at once
  const pendingSaveRef = useRef<{ key: string; run: (keepalive?: boolean) => void } | null>(null);
  useEffect(() => {
    if (!user || inCollab || gameScope || isInitialLoad || loadedScopeRef.current !== scopeKey) return;
    if (!drawingSession && !symbol) return;
    const uid = user.uid, sid = drawingSession, sym = symbol, list = drawings, key = scopeKey;
    const run = (keepalive = false) => {
      if (pendingSaveRef.current?.key === key) pendingSaveRef.current = null;
      if (sid) { saveSessionDrawings(uid, sid, list, keepalive).catch(error => console.error("Error saving the session's drawings:", error)); return; }
      backendFetch(`${BACKEND_URL}/api/users/drawings/${uid}/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ symbol: sym, drawings: list }),
      }).catch(error => console.error("Error saving drawings:", error));
    };
    pendingSaveRef.current = { key, run };
    const timer = setTimeout(() => run(), 1000); // Debounce save
    return () => clearTimeout(timer);
  }, [drawings, user, symbol, isInitialLoad, inCollab, drawingSession, scopeKey, gameScope]);
  useEffect(() => {
    const key = scopeKey;
    const flush = () => { const p = pendingSaveRef.current; if (p && p.key === key) p.run(true); };
    window.addEventListener('pagehide', flush);
    return () => { window.removeEventListener('pagehide', flush); flush(); };
  }, [scopeKey]);

  // Drawings added or removed from outside the chart's tools, each as one undo step (the voice
  // assistant's marks, lib/voice/marks): tv:add-drawings { drawings, replaceGroup? } adds them
  // (first removing the drawings of group `replaceGroup`); tv:remove-drawings { groupPrefix }
  // removes the drawings whose group id starts with it
  const externalEditRef = useRef<(next: BaseDrawing[]) => void>(() => {});
  externalEditRef.current = (next: BaseDrawing[]) => { commitDrawings(next); pushToHistory(next); };
  useEffect(() => {
    const onAdd = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      const add: BaseDrawing[] = Array.isArray(d.drawings) ? d.drawings : [];
      const keep = typeof d.replaceGroup === "string" ? drawingsRef.current.filter(x => x.group?.id !== d.replaceGroup) : drawingsRef.current;
      // (a single position placed this way, not a group of analysis marks, places its order too)
      externalEditRef.current([...keep, ...add.map(x => ({ ...x, modifiedAt: Date.now(), ...(x.group ? {} : positionDrawingAdded(x as any) || {}) }))]);
    };
    const onRemove = (e: Event) => {
      // (or { ids }: those drawings)
      const prefix = (e as CustomEvent).detail?.groupPrefix;
      const ids: string[] = Array.isArray((e as CustomEvent).detail?.ids) ? (e as CustomEvent).detail.ids : [];
      if ((typeof prefix !== "string" || !prefix) && !ids.length) return;
      const next = drawingsRef.current.filter(x => !(prefix && x.group?.id?.startsWith(prefix)) && !ids.includes(x.id));
      if (next.length !== drawingsRef.current.length) externalEditRef.current(next);
    };
    window.addEventListener("tv:add-drawings", onAdd);
    window.addEventListener("tv:remove-drawings", onRemove);
    return () => { window.removeEventListener("tv:add-drawings", onAdd); window.removeEventListener("tv:remove-drawings", onRemove); };
  }, []);

  // Push to history when drawings change meaningfully (refs written at once, so an undo
  // straight after sees the entry)
  const historyRef = useRef(history);
  historyRef.current = history;
  const pushToHistory = (newDrawings: BaseDrawing[]) => {
    historyPendingRef.current = false;   // this entry covers any edit waiting to be recorded
    const index = historyIndexRef.current;
    const cur = historyRef.current[index];
    if (cur && JSON.stringify(cur) === JSON.stringify(newDrawings)) return;   // nothing changed
    const newHistory = historyRef.current.slice(0, index + 1);
    // Shallow copy is sufficient because we treat drawing objects as immutable
    newHistory.push([...newDrawings]);
    if (newHistory.length > 50) newHistory.shift();
    const nextIndex = newHistory.length - 1;
    historyRef.current = newHistory;
    historyIndexRef.current = nextIndex;
    setHistory(newHistory);
    setHistoryIndex(nextIndex);
  };

  // Edits (moving, resizing, restyling, locking, hiding…) are undoable too. They're recorded
  // once things settle: after the mouse button is released (a drag is one step, not one per
  // frame), and a moment after the last change otherwise (typing in a settings field)
  const historyPendingRef = useRef(false);
  const historyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerHeldRef = useRef(false);
  const flushHistory = () => {
    if (historyTimerRef.current) { clearTimeout(historyTimerRef.current); historyTimerRef.current = null; }
    if (!historyPendingRef.current) return;
    historyPendingRef.current = false;
    pushToHistory(drawingsRef.current);
  };
  const flushHistoryRef = useRef(flushHistory);
  flushHistoryRef.current = flushHistory;
  const markEdited = () => {
    historyPendingRef.current = true;
    if (historyTimerRef.current) clearTimeout(historyTimerRef.current);
    historyTimerRef.current = setTimeout(() => { historyTimerRef.current = null; if (!pointerHeldRef.current) flushHistoryRef.current(); }, 300);
  };
  useEffect(() => {
    const down = () => { pointerHeldRef.current = true; };
    const up = () => {
      pointerHeldRef.current = false;
      // after the release's own handlers have committed the drag
      if (historyPendingRef.current) setTimeout(() => { if (!pointerHeldRef.current) flushHistoryRef.current(); }, 0);
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    window.addEventListener('blur', up);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
      window.removeEventListener('blur', up);
    };
  }, []);

  const addDrawing = (drawing: BaseDrawing) => {
    // (a trading game's limits: a tool kept selected can't draw past them)
    if (!gameRules.allowTool(drawing.type)) { setActiveToolState(null); return; }
    gameRules.usedTool(drawing.type);
    trackFeature("drawing");
    const toolDefaults = defaultSettings[drawing.type] || {};
    const newDrawing = { 
      ...drawing, 
      ...toolDefaults, 
      // Ensure these core properties are not overwritten by defaults
      id: drawing.id, 
      type: drawing.type, 
      points: drawing.points,
      visible: drawing.visible,
      locked: drawing.locked,
      group: drawing.group,
      modifiedAt: Date.now(),
    };
    // (a Long / Short Position in a session that takes them as orders: placed, its order id kept)
    Object.assign(newDrawing, positionDrawingAdded(newDrawing as any) || {});
    const newDrawings = [...drawingsRef.current, newDrawing];
    commitDrawings(newDrawings);
    pushToHistory(newDrawings);
    logAction('DRAWING_ADDED', { id: drawing.id, type: drawing.type, points: drawing.points });
    // (who's waiting for a drawing, e.g. the AI range tool for its date range)
    window.dispatchEvent(new CustomEvent('tv:drawing-added', { detail: newDrawing }));
  };

  // Shapes whose background, until one is picked, is their border colour faded (the tools draw it
  // as stroke + '33'): a border change keeps the background they showed, as on TradingView, instead
  // of recolouring the whole shape (the fallback colour is each tool's own)
  const DERIVED_FILL: Record<string, string> = { rectangle: '#9b59b6', circle: '#9b59b6', ellipse: '#2962ff', arc: '#2962ff', rotated_rectangle: '#4caf50' };
  const keepFill = (d: BaseDrawing, updates: Partial<BaseDrawing>): Partial<BaseDrawing> =>
    'stroke' in updates && !('fill' in updates) && DERIVED_FILL[d.type] && !(d as any).fill
      ? { fill: ((d as any).stroke || DERIVED_FILL[d.type]) + '33' } as any
      : {};

  // (a Long / Short entered with its Enter button: it takes its order's id — lib/positionOrders)
  const updateDrawingRef = useRef<(id: string, u: Partial<BaseDrawing>) => void>(() => {});
  useEffect(() => {
    const f = (e: Event) => { const { id, patch } = (e as CustomEvent).detail || {}; if (id) updateDrawingRef.current(id, patch); };
    window.addEventListener('tv:position-entered', f);
    return () => window.removeEventListener('tv:position-entered', f);
  }, []);
  const updateDrawing = (id: string, updates: Partial<BaseDrawing>) => {
    markEdited();
    setDrawings(prev => prev.map(d => {
      if (d.id === id) {
        const newDrawing = { ...d, ...keepFill(d, updates), ...updates, modifiedAt: Date.now() };
        positionDrawingChanged(newDrawing as any);
        // Intercept style updates to save as new default
        const nonStyleKeys = ['id', 'type', 'points', 'visible', 'locked', 'scaleX', 'scaleY', 'rotation', 'text', 'group', 'modifiedAt'];
        const styleKeysChanged = Object.keys(updates).filter(k => !nonStyleKeys.includes(k));
        
        if (styleKeysChanged.length > 0) {
          const styleUpdates: any = {};
          styleKeysChanged.forEach(k => styleUpdates[k] = (updates as any)[k]);
          updateDefaultSettings(newDrawing.type, styleUpdates);
        }
        
        return newDrawing;
      }
      return d;
    }));
    logAction('DRAWING_MODIFIED', { id, updates });
  };

  const updateMultipleDrawings = (ids: string[], updates: Partial<BaseDrawing>) => {
    markEdited();
    setDrawings(prev => prev.map(d => ids.includes(d.id) ? { ...d, ...keepFill(d, updates), ...updates, modifiedAt: Date.now() } : d));
    logAction('DRAWINGS_BATCH_MODIFIED', { ids, updates });
  };

  const applyDrawings = (next: BaseDrawing[]) => {
    commitDrawings(next);
    pushToHistory(next);
  };

  const applyRemoteDrawings = useCallback((fn: (list: BaseDrawing[]) => BaseDrawing[], reset = false) => {
    const next = fn(drawingsRef.current);
    commitDrawings(next);
    const history = reset ? [next] : historyRef.current.map(fn);
    const index = reset ? 0 : historyIndexRef.current;
    historyRef.current = history;
    historyIndexRef.current = index;
    setHistory(history);
    setHistoryIndex(index);
  }, []);

  updateDrawingRef.current = updateDrawing;
  const deleteDrawing = (id: string) => {
    positionDrawingDeleted(drawingsRef.current.find(d => d.id === id) as any);
    const newDrawings = drawingsRef.current.filter(d => d.id !== id);
    commitDrawings(newDrawings);
    if (selectedShapeId === id) setSelectedShapeId(null);
    setSelectedShapeIds(prev => { const next = new Set(prev); next.delete(id); return next; });
    pushToHistory(newDrawings);
    logAction('DRAWING_DELETED', { id });
  };

  const deleteMultipleDrawings = (ids: string[]) => {
    const idSet = new Set(ids);
    for (const d of drawingsRef.current) if (idSet.has(d.id)) positionDrawingDeleted(d as any);
    const newDrawings = drawingsRef.current.filter(d => !idSet.has(d.id));
    commitDrawings(newDrawings);
    if (selectedShapeId && idSet.has(selectedShapeId)) setSelectedShapeId(null);
    setSelectedShapeIds(new Set());
    pushToHistory(newDrawings);
    logAction('DRAWINGS_BATCH_DELETED', { ids });
  };

  const clearDrawings = () => {
    commitDrawings([]);
    setSelectedShapeId(null);
    setSelectedShapeIds(new Set());
    pushToHistory([]);
  };

  const allDrawingsLocked = drawings.length > 0 && drawings.every(d => d.locked);

  const toggleLockAllDrawings = () => {
    const nextLocked = !allDrawingsLocked;
    markEdited();
    setDrawings(prev => prev.map(d => ({ ...d, locked: nextLocked })));
    logAction('DRAWINGS_LOCK_TOGGLED', { locked: nextLocked });
  };

  const allDrawingsHidden = drawings.length > 0 && drawings.every(d => d.visible === false);

  const toggleHideAllDrawings = () => {
    const nextHidden = !allDrawingsHidden;
    markEdited();
    setDrawings(prev => prev.map(d => ({ ...d, visible: !nextHidden })));
    logAction('DRAWINGS_VISIBILITY_TOGGLED', { hidden: nextHidden });
  };

  const addToSelection = (id: string) => {
    setSelectedShapeIds(prev => new Set(prev).add(id));
    setSelectedShapeId(null); // Clear single selection when multi-selecting
  };

  const removeFromSelection = (id: string) => {
    setSelectedShapeIds(prev => { const next = new Set(prev); next.delete(id); return next; });
  };

  const clearSelection = () => {
    setSelectedShapeIds(new Set());
  };

  const beginEditSession = (): EditSession => {
    flushHistory();
    return { drawings: drawingsRef.current, history: historyRef.current, index: historyIndexRef.current };
  };
  const cancelEditSession = (sess: EditSession) => {
    if (historyTimerRef.current) { clearTimeout(historyTimerRef.current); historyTimerRef.current = null; }
    historyPendingRef.current = false;
    commitDrawings(sess.drawings);
    historyRef.current = sess.history;
    historyIndexRef.current = sess.index;
    setHistory(sess.history);
    setHistoryIndex(sess.index);
  };

  // (returns whether a step that differs from the chart was there to undo)
  const undo = (): boolean => {
    flushHistory();   // an edit not yet recorded is the step being undone
    let i = historyIndexRef.current;
    // (steps identical to what's on the chart, e.g. an edit that changed nothing, are passed over: one
    // Ctrl+Z always undoes something visible)
    const now = JSON.stringify(drawingsRef.current);
    while (i > 1 && JSON.stringify(historyRef.current[i - 1]) === now) i--;
    if (i > 0) {
      const before = drawingsRef.current.length, after = historyRef.current[i - 1]?.length ?? 0;
      // (a user saw one undo clear every drawing, rarely: reported with the history around it)
      if (before >= 2 && after === 0) {
        reportFailure({
          path: "/chart/undo", method: "UNDO", reason_code: "undo_cleared_drawings",
          reason_message: `one undo took ${before} drawings to 0 (${scopeKeyRef.current})`,
          details: JSON.stringify({
            scope: scopeKeyRef.current, index: i, steps: historyRef.current.map(h => h.length),
            inCollab, msSinceLoad: Date.now() - loadedAtRef.current, types: drawingsRef.current.map(d => d.type),
          }),
        });
      }
      const differs = JSON.stringify(historyRef.current[i - 1]) !== now;
      commitDrawings(JSON.parse(JSON.stringify(historyRef.current[i - 1])));
      historyIndexRef.current = i - 1;
      setHistoryIndex(i - 1);
      return differs;
    }
    return false;
  };

  const redo = (): boolean => {
    flushHistory();
    let i = historyIndexRef.current;
    const now = JSON.stringify(drawingsRef.current);
    while (i < historyRef.current.length - 2 && JSON.stringify(historyRef.current[i + 1]) === now) i++;
    if (i < historyRef.current.length - 1) {
      const differs = JSON.stringify(historyRef.current[i + 1]) !== now;
      commitDrawings(JSON.parse(JSON.stringify(historyRef.current[i + 1])));
      historyIndexRef.current = i + 1;
      setHistoryIndex(i + 1);
      return differs;
    }
    return false;
  };
  
  // The voice assistant can do these (lib/voice/registry; re-registered every render, so they
  // use the latest drawings)
  useEffect(() => {
    registerVoiceCommands("drawings", [
      { id: "drawings-undo", run: undo },
      { id: "drawings-redo", run: redo },
      { id: "drawings-remove-all", run: clearDrawings,
        confirm: () => (drawings.length ? `Remove all ${drawings.length} drawings from the chart? Say yes or no.` : null) },
      { id: "drawings-lock-all", run: () => { if (!allDrawingsLocked) toggleLockAllDrawings(); } },
      { id: "drawings-unlock-all", run: () => { if (allDrawingsLocked) toggleLockAllDrawings(); } },
      { id: "drawings-hide-all", run: () => { if (!allDrawingsHidden) toggleHideAllDrawings(); } },
      { id: "drawings-show-all", run: () => { if (allDrawingsHidden) toggleHideAllDrawings(); } },
      { id: "magnet-weak", run: () => setMagnetMode("weak") },
      { id: "magnet-strong", run: () => setMagnetMode("strong") },
      { id: "magnet-off", run: () => setMagnetMode("off") },
    ]);
    registerToolPicker(t => setActiveTool(t as DrawingType));
  });
  // (a drawing tool's own shortcut, lib/shortcuts)
  useEffect(() => {
    const onPick = (e: Event) => { const t = (e as CustomEvent).detail?.type; if (typeof t === 'string') setActiveTool(t as DrawingType); };
    window.addEventListener('tv:select-tool', onPick);
    return () => window.removeEventListener('tv:select-tool', onPick);
  }, []);
  useEffect(() => () => { registerVoiceCommands("drawings", null); registerToolPicker(null); }, []);

  const shiftDrawings = (shift: number) => {
    if (shift === 0) return;
    setDrawings(prev => prev.map(d => ({
      ...d,
      points: d.points.map(p => ({
        ...p,
        logical: p.logical + shift
      }))
    })));
  };

  // Keyboard shortcuts
  useEffect(() => {
    // Paste the drawing clipboard (Ctrl+C, or a drawing's More → Copy), a few bars to the
    // right of the originals; also run by the chart's right-click "Paste"
    const pasteCopiedDrawings = () => {
      const copied = (window as any).__copiedDrawings;
      if (!copied || !Array.isArray(copied) || copied.length === 0) return false;
      const newDrawings = copied.map((d: any) => ({
        ...d,
        id: Math.random().toString(36).substring(2, 9),
        group: undefined, modifiedAt: Date.now(),
        points: d.points.map((p: any) => ({ ...p, logical: p.logical + 5, price: p.price }))
      }));
      const next = [...drawingsRef.current, ...newDrawings];
      commitDrawings(next);
      // Select the pasted drawings
      setSelectedShapeIds(new Set(newDrawings.map((d: any) => d.id)));
      setSelectedShapeId(null);
      pushToHistory(next);
      return true;
    };
    const handlePasteRequest = () => { pasteCopiedDrawings(); };
    window.addEventListener('tv:paste-drawings', handlePasteRequest);

    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if user is typing in an input, textarea, or a contenteditable
      // area (e.g. the CodeMirror-based Pine Editor)
      const target = e.target as HTMLElement;
      if (isTypingTarget(target)) return;

      // --- Ctrl/Cmd shortcuts ---
      if (e.ctrlKey || e.metaKey) {
        // Ctrl+Z = Undo
        if (e.key === 'z' && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          // (with something to undo, the drawings must change: else it's recorded, lib/actionWatch)
          // (only when a step differing from the chart was there: an edit that changed nothing,
          // e.g. a click on a drawing, leaves no visible step, so nothing to undo isn't a failure)
          const before = JSON.stringify(drawingsRef.current);
          const could = undo();
          if (could) expectEffect("Undo (Ctrl+Z)", () => JSON.stringify(drawingsRef.current) !== before, "the drawings didn't change");
          return;
        }
        // Ctrl+Y or Ctrl+Shift+Z = Redo
        if (e.key === 'y' || (e.key === 'z' && e.shiftKey)) {
          e.preventDefault();
          const before = JSON.stringify(drawingsRef.current);
          const could = redo();
          if (could) expectEffect("Redo (Ctrl+Y)", () => JSON.stringify(drawingsRef.current) !== before, "the drawings didn't change");
          return;
        }
        // Ctrl+A does nothing on the chart, as on TradingView (it doesn't select the drawings,
        // and the page's text mustn't get highlighted either)
        if (e.key === 'a' || e.key === 'A') {
          e.preventDefault();
          return;
        }
        // Ctrl+Alt+H = Hide all drawings (toggle visibility)
        if (e.altKey && (e.code === 'KeyH' || e.key === 'h' || e.key === 'H')) {
          e.preventDefault();
          toggleHideAllDrawings();
          return;
        }
        // Ctrl+C = Copy selected drawings
        if (e.key === 'c' && !e.altKey) {
          if (selectedShapeId || selectedShapeIds.size > 0) {
            const ids = selectedShapeIds.size > 0 ? Array.from(selectedShapeIds) : (selectedShapeId ? [selectedShapeId] : []);
            const toCopy = drawings.filter(d => ids.includes(d.id));
            if (toCopy.length > 0) {
              (window as any).__copiedDrawings = JSON.parse(JSON.stringify(toCopy));
            }
          }
          return;
        }
        // Ctrl+V = Paste copied drawings
        if (e.key === 'v' && !e.altKey) {
          if (pasteCopiedDrawings()) e.preventDefault();
          return;
        }
        return;
      }

      // --- Alt shortcuts (Drawing tools) ---
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const key = /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();   // (the key itself: on a Mac Option changes e.key, ⌥T = †)
        
        // Alt+T = Trend Line
        if (key === 't' && !e.shiftKey) { e.preventDefault(); setActiveTool('trendline'); return; }
        // Alt+H = Horizontal Line
        if (key === 'h' && !e.shiftKey) { e.preventDefault(); setActiveTool('horizontal_line'); return; }
        // Alt+J = Horizontal Ray
        if (key === 'j' && !e.shiftKey) { e.preventDefault(); setActiveTool('horizontal_ray'); return; }
        // Alt+V = Vertical Line
        if (key === 'v' && !e.shiftKey) { e.preventDefault(); setActiveTool('vertical_line'); return; }
        // Alt+C = Crossline
        if (key === 'c' && !e.shiftKey) { e.preventDefault(); setActiveTool('cross_line'); return; }
        // Alt+F = Fibonacci Retracement
        if (key === 'f' && !e.shiftKey) { e.preventDefault(); setActiveTool('fibonacci'); return; }
        // Alt+E = Eraser
        if (key === 'e' && !e.shiftKey) { e.preventDefault(); setActiveTool('eraser'); return; }
        // Alt+B = Brush
        if (key === 'b' && !e.shiftKey) { e.preventDefault(); setActiveTool('brush'); return; }
        // Alt+Shift+R = Rectangle
        if (key === 'r' && e.shiftKey) { e.preventDefault(); setActiveTool('rectangle'); return; }
        return;
      }

      // --- Simple key shortcuts ---
      // Delete / Backspace = Delete selected
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const gone = selectedShapeIds.size > 0 ? Array.from(selectedShapeIds) : selectedShapeId ? [selectedShapeId] : [];
        if (gone.length) expectEffect(`Delete key (${gone.length} drawing${gone.length > 1 ? "s" : ""})`,
          () => !drawingsRef.current.some(d => gone.includes(d.id)), "the selected drawing is still there");
        if (selectedShapeIds.size > 0) {
          deleteMultipleDrawings(Array.from(selectedShapeIds));
        } else if (selectedShapeId) {
          deleteDrawing(selectedShapeId);
        }
        return;
      }
      // Escape = Cancel tool / deselect, and dismiss a finished measurement (it's temporary)
      if (e.key === 'Escape') {
        setActiveTool(null);
        setSelectedShapeId(null);
        setSelectedShapeIds(new Set());
        if (drawings.some(d => d.type === 'measure')) setDrawings(prev => prev.filter(d => d.type !== 'measure'));
        return;
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('tv:paste-drawings', handlePasteRequest);
    };
  }, [historyIndex, history, selectedShapeId, selectedShapeIds, drawings]);

  const contextValue = React.useMemo(() => ({
    activeTool, setActiveTool,
    activeEmoji, setActiveEmoji,
    drawings, setDrawings, applyDrawings, applyRemoteDrawings, addDrawing, updateDrawing, updateMultipleDrawings, deleteDrawing, deleteMultipleDrawings, clearDrawings,
    selectedShapeId, setSelectedShapeId,
    selectedShapeIds, setSelectedShapeIds, addToSelection, removeFromSelection, clearSelection,
    beginEditSession, cancelEditSession,
    undo, redo, canUndo: historyIndex > 0, canRedo: historyIndex < history.length - 1,
    shiftDrawings,
    symbol, setSymbol,
    favoriteTools, toggleFavoriteTool, reorderFavoriteTools,
    isFavoritesToolbarVisible, setIsFavoritesToolbarVisible,
    magnetMode, setMagnetMode,
    keepDrawing, setKeepDrawing,
    defaultSettings, updateDefaultSettings,
    allDrawingsLocked, toggleLockAllDrawings,
    allDrawingsHidden, toggleHideAllDrawings
  }), [activeTool, activeEmoji, drawings, selectedShapeId, selectedShapeIds, historyIndex, history, symbol, favoriteTools, isFavoritesToolbarVisible, magnetMode, keepDrawing, setKeepDrawing, defaultSettings, allDrawingsLocked, allDrawingsHidden]);

  return (
    <DrawingContext.Provider value={contextValue}>
      {children}
    </DrawingContext.Provider>
  );
}

export type EditSession = { drawings: BaseDrawing[]; history: BaseDrawing[][]; index: number };

// For a drawing's settings dialog: returns the function its Cancel / Escape / close button runs
export function useSettingsSession(onClose: () => void) {
  const ctx = useDrawing();
  const sessRef = React.useRef<EditSession | null>(null);
  if (!sessRef.current) sessRef.current = ctx.beginEditSession();
  return () => { if (sessRef.current) ctx.cancelEditSession(sessRef.current); onClose(); };
}

export function useDrawing() {
  const context = useContext(DrawingContext);
  if (context === undefined) {
    throw new Error('useDrawing must be used within a DrawingProvider');
  }
  return context;
}
