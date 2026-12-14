'use client';

// TradingView's chart Settings dialog: Symbol, Status line, Scales and lines, Canvas, Trading,
// Alerts and Events. Every change shows on the chart at once; Cancel (or Escape / ✕) puts
// everything back as it was when the dialog opened; Ok keeps it. Template: Apply defaults,
// Save as…, and the saved templates (each with rename and trash buttons on hover). Beside it,
// Download settings saves all of the account's settings to a file, and Import loads such a file
// (e.g. on another computer) and reloads with them; the imported settings also become a template. Canvas → Background image puts a photo behind the
// candles.

import { useVolumeColors, volumeColors } from "../lib/volumeColors";
import { withAlpha } from "../lib/chartBackgroundImage";
import { trackFeature } from "@/app/lib/featureUse";
import { usePremiumExtras } from '@/lib/access';
import SharedSettingsDialog from './SharedSettingsDialog';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/context/AuthContext';
import { useEscapeClose } from '../lib/useEscapeClose';
import { statusLine, type LegendTitleMode, type StatusLineSettings } from '../lib/statusLine';
import { tradingSettings, type TradingSettings, type PnlMode } from '@/app/trading/settings';
import { EXECUTION_SOUNDS, playExecutionSound } from '@/app/trading/sounds';
import { ColorPickerPopup } from './drawing/ui/ColorPickerPopup';
import { Tip } from '../trading/ui';
import { useChartType, chartTypeInfo, DRAWN_TYPES } from '../lib/chartType';
import { PRICE_SOURCES, BOX_METHODS } from '../lib/seriesStyles';
import { styleOf } from './chartPrimitives/ChartStyles';
import {
  chartSettings, themeCanvas, takeSnapshot, applySnapshot, defaultSnapshot, chartTemplates, saveTemplate, removeTemplate, renameTemplate, syncTemplatesFromAccount, applyTemplate,
  VISIBILITY3, DATE_FORMATS, PRECISIONS, FONT_SIZES, WHEEL_SPEED_MIN, WHEEL_SPEED_MAX, DEFAULT_CHART_SETTINGS, type ChartSettings, type ColorLine, type ChartSettingsSnapshot,
} from '../lib/chartSettings';
import { hasExtras } from '@/lib/access';
import { REMOVABLE, setWidgetRemoved } from '../lib/widgetLayout';
import { chartBgImage, readImageFile, BG_IMAGE_FITS } from '../lib/chartBackgroundImage';
import { FONTS, FONT_KEYS } from '../lib/fonts';
import { downloadSettings, readSettingsFile, applySettingsFile, type SettingsFile } from '../lib/settingsTransfer';
import { SITE_THEMES, CLASSIC_ID, CLASSIC_PREVIEW, themeSettings, type SiteThemeBase } from '../lib/siteThemes';
import { startRedesign, WIDGETS, widgetLayout, widgetLayoutTemplates, type WidgetLayout } from '../lib/widgetLayout';

export interface CandleColors {
  upColor: string; downColor: string; borderUpColor: string; borderDownColor: string; wickUpColor: string; wickDownColor: string;
  borderVisible: boolean; wickVisible: boolean; bodyVisible: boolean;
}
export interface CanvasColors { background: string; gridVert: string; gridHorz: string; crosshair: string; text: string; lines: string }

interface Props {
  theme: string;
  onClose: () => void;
  initialTab?: string;
  timezones: { label: string; tz: string }[];
  timezone: string;
  onTimezone: (tz: string) => void;
  onCommit?: () => void;        // Ok: the settings are final (e.g. save them to the account)
}

const TABS = [
  { id: 'symbol', label: 'Symbol' }, { id: 'legend', label: 'Status line' }, { id: 'scales', label: 'Scales and lines' },
  { id: 'canvas', label: 'Canvas' }, { id: 'layout', label: 'Layout' }, { id: 'trading', label: 'Trading' }, { id: 'alerts', label: 'Alerts' }, { id: 'events', label: 'Events' },
] as const;
const TAB_ALIASES: Record<string, string> = { status: 'legend', appearance: 'canvas' };

function TabIcon({ id }: { id: string }) {
  const p = { width: 28, height: 28, viewBox: '0 0 28 28', fill: 'none', stroke: 'currentColor', strokeWidth: 1, 'aria-hidden': true } as const;
  switch (id) {
    case 'symbol': return <svg {...p}><path d="M10 7v14M18 7v14" /><rect x="7.5" y="10.5" width="5" height="7" rx="1" /><rect x="15.5" y="12.5" width="5" height="5" rx="1" fill="currentColor" /></svg>;
    case 'legend': return <svg {...p}><path d="M7 9.5h14M7 13.5h14M7 17.5h9" /></svg>;
    case 'scales': return <svg {...p}><path d="M8.5 6v15.5H24" /><path d="M6 8.5l2.5-2.5L11 8.5M21.5 19L24 21.5 21.5 24" /><circle cx="8.5" cy="21.5" r="1.5" /></svg>;
    case 'canvas': return <svg {...p}><path d="M18.5 7.5l2 2L11 19l-3 1 1-3 9.5-9.5z" /><path d="M16.5 9.5l2 2" /></svg>;
    case 'layout': return <svg {...p}><rect x="6.5" y="6.5" width="15" height="15" rx="1.5" /><path d="M6.5 11h15M11 11v10.5" /></svg>;
    case 'trading': return <svg {...p}><path d="M6 19l5-5 4 3 7-7" /><path d="M18 10h4v4" /><path d="M6 22h16" /></svg>;
    case 'alerts': return <svg {...p}><circle cx="14" cy="15" r="7" /><path d="M14 11v4l2.5 2M8 8l2-2M20 8l-2-2" /></svg>;
    default: return <svg {...p}><rect x="7.5" y="8.5" width="13" height="12" rx="1.5" /><path d="M7.5 12.5h13M11 6.5v4M17 6.5v4" /></svg>;
  }
}

// ---- small controls ------------------------------------------------------
type Colors = { text: string; muted: string; border: string; field: string; hover: string; panel: string; checkOn: string; checkMark: string; disabledBg: string };

function Check({ c, checked, onChange, label, disabled, after }: { c: Colors; checked: boolean; onChange: (v: boolean) => void; label: React.ReactNode; disabled?: boolean; after?: React.ReactNode }) {
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.45 : 1, userSelect: 'none', minHeight: 34 }}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} style={{ position: 'absolute', opacity: 0, width: 0, height: 0 }} />
      <span aria-hidden style={{ width: 18, height: 18, borderRadius: 4, boxSizing: 'border-box', flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        border: checked ? 'none' : `1px solid ${c.muted}`, background: checked ? c.checkOn : 'transparent' }}>
        {checked && <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke={c.checkMark} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 6.2l2.4 2.4 4.6-5" /></svg>}
      </span>
      <span style={{ fontSize: 14 }}>{label}</span>
      {after}
    </label>
  );
}

function Help({ c, text, mark = '?' }: { c: Colors; text: string; mark?: string }) {
  return (
    <Tip text={text} placement="top" maxWidth={280}>
      <span aria-label={text} style={{ width: 16, height: 16, borderRadius: '50%', background: c.muted, color: c.panel, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, cursor: 'default' }}>{mark}</span>
    </Tip>
  );
}

const chevron = (open: boolean, color: string) => (
  <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke={color} strokeWidth="1.3" style={{ transform: open ? 'rotate(180deg)' : undefined, flexShrink: 0 }} aria-hidden><path d="M5 7.5l4 4 4-4" /></svg>
);

// TradingView's dropdowns: a button with a list under it (one choice, or several ticks)
function Dropdown({ c, label, value, options, onChange, width = 150, disabled, multi, display }: {
  c: Colors; label: string; value: string; options: readonly (string | { value: string; label: string })[]; onChange: (v: string) => void; width?: number; disabled?: boolean;
  multi?: { checked: Record<string, boolean>; toggle: (k: string) => void }; display?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, maxH: 300, up: false });
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const opts = options.map(o => (typeof o === 'string' ? { value: o, label: o } : o));
  useEscapeClose(() => setOpen(false), open);   // Escape closes just the list
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!btn.current?.contains(e.target as Node) && !list.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDown, true);
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    return () => { document.removeEventListener('mousedown', onDown, true); };
  }, [open]);
  const toggleOpen = () => {
    if (disabled) return;
    if (!open && btn.current) {
      const r = btn.current.getBoundingClientRect();
      const below = window.innerHeight - r.bottom - 12, above = r.top - 12;
      const up = below < 200 && above > below;
      setPos({ top: up ? r.top - 4 : r.bottom + 4, left: r.left, maxH: Math.min(360, up ? above : below), up });
    }
    setOpen(o => !o);
  };
  const shown = display ?? opts.find(o => o.value === value)?.label ?? value;
  return (
    <>
      <button ref={btn} type="button" role="combobox" aria-label={label} aria-expanded={open} aria-haspopup="listbox" aria-disabled={disabled} onClick={toggleOpen}
        style={{ width, height: 34, boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: 6, padding: '0 8px', borderRadius: 6, fontSize: 14, cursor: disabled ? 'default' : 'pointer',
          border: `1px solid ${open ? 'var(--tv-color-accent)' : c.border}`, background: disabled ? c.disabledBg : 'transparent', color: c.text, opacity: disabled ? 0.5 : 1, fontFamily: 'inherit', textAlign: 'left' }}>
        <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{shown}</span>
        {chevron(open, c.text)}
      </button>
      {open && createPortal(
        <div ref={list} role="listbox" aria-label={label} aria-multiselectable={!!multi}
          style={{ position: 'fixed', left: pos.left, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }), minWidth: width, maxHeight: pos.maxH, overflowY: 'auto',
            background: c.panel, color: c.text, borderRadius: 6, boxShadow: '0 2px 12px rgba(0,0,0,0.25)', padding: '4px 0', zIndex: 100002, fontSize: 14 }}>
          {opts.map(o => {
            const sel = multi ? !!multi.checked[o.value] : o.value === value;
            return (
              <div key={o.value} role="option" aria-selected={sel} onClick={() => { if (multi) multi.toggle(o.value); else { onChange(o.value); setOpen(false); } }}
                onMouseEnter={e => (e.currentTarget.style.background = c.hover)} onMouseLeave={e => (e.currentTarget.style.background = !multi && sel ? c.hover : 'transparent')}
                style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 12px', cursor: 'pointer', whiteSpace: 'nowrap', background: !multi && sel ? c.hover : 'transparent' }}>
                {multi && <span aria-hidden style={{ width: 18, height: 18, borderRadius: 4, boxSizing: 'border-box', border: sel ? 'none' : `1px solid ${c.muted}`, background: sel ? c.checkOn : 'transparent', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                  {sel && <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke={c.checkMark} strokeWidth="2" strokeLinecap="round"><path d="M2.5 6.2l2.4 2.4 4.6-5" /></svg>}
                </span>}
                {o.label}
              </div>
            );
          })}
        </div>, document.body)}
    </>
  );
}
const multiText = (labels: string[]) => (labels.length ? labels.map((l, i) => (i ? l.toLowerCase() : l)).join(', ') : 'Hidden');

// Colour swatches: a plain colour, or a colour with its line (thickness / style)
// The volume bars' colours (lib/volumeColors): the candles' (following the theme) until picked here
function VolumeColorControls({ c, up, down }: { c: any; up?: string; down?: string }) {
  const v = useVolumeColors();
  const upC = v.custom ? v.upColor : withAlpha(up || "#089981", 0.5), downC = v.custom ? v.downColor : withAlpha(down || "#f23645", 0.5);
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
      <Swatch c={c} label="Volume up color" color={upC} onChange={col => volumeColors.set({ custom: true, upColor: col, downColor: downC })} />
      <Swatch c={c} label="Volume down color" color={downC} onChange={col => volumeColors.set({ custom: true, upColor: upC, downColor: col })} />
      {v.custom
        ? <button type="button" onClick={() => volumeColors.matchCandles()} style={{ background: "none", border: 0, padding: 0, color: c.muted, textDecoration: "underline", cursor: "pointer", fontSize: 13 }}>Match candles</button>
        : <span style={{ fontSize: 12, color: c.muted }}>Following the candles</span>}
    </span>
  );
}

function Swatch({ c, color, onChange, label, disabled, line, onLine, wide, split }: {
  c: Colors; color: string; onChange: (v: string) => void; label: string; disabled?: boolean; wide?: boolean;
  line?: { width: number; style: string }; onLine?: (l: { width?: number; style?: string }) => void; split?: [string, string];
}) {
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pos) return;
    const onDown = (e: MouseEvent) => { if (!btn.current?.contains(e.target as Node) && !pop.current?.contains(e.target as Node)) setPos(null); };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [pos]);
  const open = () => {
    if (disabled) return;
    if (pos) { setPos(null); return; }
    const r = btn.current!.getBoundingClientRect();
    setPos({ top: Math.max(8, Math.min(r.bottom + 4, window.innerHeight - 440)), left: Math.min(r.left, window.innerWidth - 290) });
  };
  const checker = 'repeating-conic-gradient(#808080 0% 25%, transparent 0% 50%) 50% / 8px 8px';
  const box = split
    ? <span style={{ width: 22, height: 22, borderRadius: 4, background: `linear-gradient(135deg, ${split[0]} 50%, ${split[1]} 50%)` }} />
    : <span style={{ position: 'relative', width: wide ? 22 : 22, height: 22, borderRadius: 4, overflow: 'hidden', background: checker }}><span style={{ position: 'absolute', inset: 0, background: color || 'transparent' }} /></span>;
  return (
    <>
      <button ref={btn} type="button" aria-label={label} onClick={open} disabled={disabled}
        style={{ height: 34, minWidth: 34, boxSizing: 'border-box', padding: '0 5px', display: 'inline-flex', alignItems: 'center', gap: 8, borderRadius: 6, cursor: disabled ? 'default' : 'pointer',
          border: `1px solid ${pos ? 'var(--tv-color-accent)' : c.border}`, background: disabled ? c.disabledBg : 'transparent', opacity: disabled ? 0.5 : 1, width: line || wide ? 75 : 34 }}>
        {box}
        {line && <svg width="30" height="6" viewBox="0 0 30 6" aria-hidden><line x1="0" y1="3" x2="30" y2="3" stroke={c.text} strokeWidth={line.width} strokeDasharray={line.style === 'Dashed' ? '4 3' : line.style === 'Dotted' ? `${line.width} ${line.width * 2}` : undefined} /></svg>}
      </button>
      {pos && createPortal(
        <div ref={pop}>
          <ColorPickerPopup colorStr={color || '#2962ff'} onChange={onChange} onClose={() => setPos(null)}
            {...(line && onLine ? { thickness: line.width, onThicknessChange: (w: number) => onLine({ width: w }), lineStyle: line.style, onLineStyleChange: (s: string) => onLine({ style: s }) } : {})}
            style={{ position: 'fixed', top: pos.top, left: pos.left, zIndex: 100002 }} />
        </div>, document.body)}
    </>
  );
}

function NumberInput({ c, value, onChange, label, width = 100, disabled, min }: { c: Colors; value: number; onChange: (v: number) => void; label: string; width?: number; disabled?: boolean; min?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(t => (Number(t) === value ? t : String(value))); }, [value]);
  return (
    <input type="text" inputMode="decimal" aria-label={label} value={text} disabled={disabled}
      onChange={e => { setText(e.target.value); const n = Number(e.target.value); if (e.target.value.trim() !== '' && isFinite(n) && (min === undefined || n >= min)) onChange(n); }}
      onBlur={() => setText(String(value))} onKeyDown={e => { if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur(); }}
      style={{ width, height: 34, boxSizing: 'border-box', borderRadius: 6, border: `1px solid ${c.border}`, padding: '0 8px', fontSize: 14, outline: 'none',
        background: disabled ? c.disabledBg : 'transparent', color: disabled ? c.muted : c.text }} />
  );
}

// A site theme's card (Canvas → Site theme): a small chart in its colours, its name under it
function ThemeCard({ c, name, bg, panel, text, accent, up, down, selected, onPick }: {
  c: Colors; name: string; bg: string; panel: string; text: string; accent: string; up: string; down: string; selected: boolean; onPick: () => void;
}) {
  // (rising and falling candles, as [body top, body height, wick top, wick height] in px)
  const bars: [number, number, number, number, boolean][] = [[26, 14, 22, 22, false], [20, 12, 16, 20, true], [14, 12, 10, 20, true], [18, 10, 14, 18, false], [10, 14, 6, 22, true], [6, 10, 3, 16, true]];
  return (
    <button type="button" role="radio" aria-checked={selected} aria-label={`${name} theme`} data-name="site-theme" data-value={name} onClick={onPick}
      style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6, padding: 4, borderRadius: 8, cursor: 'pointer', fontFamily: 'inherit',
        border: `2px solid ${selected ? 'var(--tv-color-accent)' : 'transparent'}`, background: 'transparent', color: c.text }}>
      <span aria-hidden style={{ position: 'relative', display: 'block', width: 112, height: 66, borderRadius: 5, overflow: 'hidden', background: bg, border: `1px solid ${c.border}` }}>
        <span style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 9, background: panel }} />
        <span style={{ position: 'absolute', left: 6, top: 3, width: 18, height: 3, borderRadius: 2, background: text, opacity: 0.6 }} />
        <span style={{ position: 'absolute', right: 6, top: 2, width: 14, height: 5, borderRadius: 3, background: accent }} />
        {bars.map(([top, h, wt, wh, rise], i) => (
          <React.Fragment key={i}>
            <span style={{ position: 'absolute', left: 14 + i * 15 + 3, top: 12 + wt, width: 1, height: wh, background: rise ? up : down }} />
            <span style={{ position: 'absolute', left: 14 + i * 15, top: 12 + top, width: 7, height: h, borderRadius: 1, background: rise ? up : down }} />
          </React.Fragment>
        ))}
      </span>
      <span style={{ fontSize: 13, textAlign: 'center', fontWeight: selected ? 600 : 400 }}>{name}</span>
    </button>
  );
}

// ---- the dialog ----------------------------------------------------------
export default function ChartSettingsModal({ theme, onClose, initialTab, timezones, timezone, onTimezone, onCommit }: Props) {
  const isDark = theme === 'dark';
  const c: Colors = isDark
    ? { text: '#dbdbdb', muted: '#8c8c8c', border: '#4a4a4a', field: '#1e1e1e', hover: '#2e2e2e', panel: '#1e1e1e', checkOn: '#dbdbdb', checkMark: '#1e1e1e', disabledBg: '#2a2a2a' }
    : { text: '#131722', muted: '#787b86', border: '#d1d4dc', field: '#ffffff', hover: '#f0f3fa', panel: '#ffffff', checkOn: '#131722', checkMark: '#ffffff', disabledBg: '#f0f3fa' };
  const [tab, setTab] = useState<string>(() => TAB_ALIASES[initialTab || ''] || initialTab || 'symbol');
  const s = chartSettings.useValue();
  const sl = statusLine.useValue();
  const tr = tradingSettings.useValue();
  const { user } = useAuth();
  const set = (patch: Partial<ChartSettings>) => chartSettings.set(patch);
  const setSl = (patch: Partial<StatusLineSettings>) => statusLine.set(patch);
  const setTr = (patch: Partial<TradingSettings>) => tradingSettings.set(patch);

  // What Cancel restores
  // The merge branch's site fonts, themes and layout: premium with the extras
  const extras = usePremiumExtras();
  const snapRef = useRef<{ snap: ChartSettingsSnapshot; tz: string; bg: { data: string; name: string }; layout: WidgetLayout } | null>(null);
  if (!snapRef.current) snapRef.current = { snap: takeSnapshot(), tz: timezone, bg: chartBgImage.get(), layout: widgetLayout.get() };
  const cancel = () => {
    applySnapshot(snapRef.current!.snap);
    onTimezone(snapRef.current!.tz);
    if (chartBgImage.get().data !== snapRef.current!.bg.data) chartBgImage.set(snapRef.current!.bg);
    // (set over what's there: a field the old layout didn't have, like removed components, is put back too)
    if (widgetLayout.get() !== snapRef.current!.layout) widgetLayout.set({ ...snapRef.current!.layout, removed: snapRef.current!.layout.removed || {} });
    onClose();
  };
  const ok = () => { onCommit?.(); onClose(); };
  const [subDialog, setSubDialog] = useState(false);
  useEscapeClose(cancel, !subDialog);

  useEffect(() => { if (user?.uid) syncTemplatesFromAccount(user.uid); }, [user?.uid]);

  // Dragging by the title
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const startDrag = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const r = boxRef.current!.getBoundingClientRect();
    const dx = e.clientX - r.left, dy = e.clientY - r.top;
    const move = (ev: MouseEvent) => setPos({ x: Math.max(0, Math.min(window.innerWidth - 100, ev.clientX - dx)), y: Math.max(0, Math.min(window.innerHeight - 60, ev.clientY - dy)) });
    const up = () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
    window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
  };

  const section = (t: string, first = false) => <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: 0.4, textTransform: 'uppercase', color: c.muted, margin: first ? '0 0 6px' : '22px 0 6px' }}>{t}</div>;
  const row = (labelW: number, label: React.ReactNode, ...controls: React.ReactNode[]) => (
    <div style={{ display: 'flex', alignItems: 'center', minHeight: 50, gap: 8 }}>
      <div style={{ width: labelW, flexShrink: 0, fontSize: 14 }}>{label}</div>
      {controls}
    </div>
  );
  const line = (children: React.ReactNode, indent = 0, h = 50) => <div style={{ display: 'flex', alignItems: 'center', minHeight: h, gap: 8, paddingLeft: indent }}>{children}</div>;
  const desc = (t: string, indent = 0) => <div style={{ fontSize: 13, color: c.muted, margin: '-14px 0 10px', paddingLeft: indent, lineHeight: '18px', maxWidth: 400 }}>{t}</div>;
  const colorLine = (key: keyof ChartSettings, label: string, disabled?: boolean) => {
    const v = s[key] as ColorLine;
    return <Swatch c={c} label={label} disabled={disabled} color={v.color} onChange={col => set({ [key]: { ...v, color: col } } as any)}
      line={{ width: v.width, style: v.style }} onLine={l => set({ [key]: { ...v, ...(l.width ? { width: l.width } : {}), ...(l.style ? { style: l.style } : {}) } } as any)} />;
  };
  const candleRow = (label: string, vis: 'bodyVisible' | 'borderVisible' | 'wickVisible', up: 'upColor' | 'borderUpColor' | 'wickUpColor', down: 'downColor' | 'borderDownColor' | 'wickDownColor') =>
    line(<>
      <div style={{ width: 85 }}><Check c={c} label={label} checked={s.candle[vis]} onChange={v => set({ candle: { ...s.candle, [vis]: v } })} /></div>
      <Swatch c={c} label={`${label} up color`} color={s.candle[up]} onChange={col => set({ candle: { ...s.candle, [up]: col } })} />
      <Swatch c={c} label={`${label} down color`} color={s.candle[down]} onChange={col => set({ candle: { ...s.candle, [down]: col } })} />
    </>);

  // Weekend candles: Saturday's and Sunday's bars in their own up / down colours (premium with live replay)
  const wk = s.weekendCandles ?? DEFAULT_CHART_SETTINGS.weekendCandles;
  const weekendRow = hasExtras() ? <div data-name="settings-weekend-candles">
    {line(<>
      <div style={{ width: 85 }}><Check c={c} label="Weekend" checked={wk.enabled} onChange={v => set({ weekendCandles: { ...wk, enabled: v } })} /></div>
      <Swatch c={c} label="Weekend up color" disabled={!wk.enabled} color={wk.upColor} onChange={col => set({ weekendCandles: { ...wk, upColor: col } })} />
      <Swatch c={c} label="Weekend down color" disabled={!wk.enabled} color={wk.downColor} onChange={col => set({ weekendCandles: { ...wk, downColor: col } })} />
    </>)}
    {desc("Saturday's and Sunday's candles (UTC) in their own colors: when mostly crypto trades")}
  </div> : null;
  const eventsRow = hasExtras() ? <div data-name="settings-event-marks">
    {line(<Check c={c} label="Earnings and dividends" checked={s.eventMarks !== false} onChange={v => set({ eventMarks: v })} />)}
    {desc("E and D marks under a stock's bars: E green when earnings beat the estimate, red when they missed")}
  </div> : null;

  const titleModes: { value: LegendTitleMode; label: string }[] = [{ value: 'Description', label: 'Name' }, { value: 'Ticker', label: 'Symbol' }, { value: 'Ticker and description', label: 'Symbol and name' }];
  const pnlModes: { value: PnlMode; label: string }[] = [{ value: 'Money', label: 'Money' }, { value: 'Ticks', label: 'Ticks' }, { value: 'Percentage', label: '%' }];

  // ── Symbol: the current chart type's own section (TradingView shows only that one) ──
  const chartType = useChartType();
  const st: any = styleOf(s.series, chartType);
  const setSt = (patch: any) => set({ series: { ...s.series, [chartType]: { ...st, ...patch } } });
  const LW = 200;   // the label column, as TradingView's
  const sw = (label: string, color: string, onChange: (v: string) => void) => <Swatch key={label} c={c} label={label} color={color} onChange={onChange} />;
  const swLine = (label: string, v: { color: string; width: number; style: string }, onChange: (v: any) => void) =>
    <Swatch key={label} c={c} label={label} color={v.color} onChange={col => onChange({ ...v, color: col })} line={{ width: v.width, style: v.style }} onLine={l => onChange({ ...v, ...l })} />;
  const check = (label: string, on: boolean, onChange: (v: boolean) => void) => <Check c={c} label={label} checked={on} onChange={onChange} />;
  const checkRow = (label: string, on: boolean, onChange: (v: boolean) => void, ...controls: React.ReactNode[]) =>
    line(<><div style={{ width: LW - 8 }}>{check(label, on, onChange)}</div>{controls}</>);
  const upDownRow = (label: string, key: 'body' | 'border' | 'wick') =>
    checkRow(label, st[key].on, v => setSt({ [key]: { ...st[key], on: v } }), sw(`${label} up color`, st[key].up, col => setSt({ [key]: { ...st[key], up: col } })), sw(`${label} down color`, st[key].down, col => setSt({ [key]: { ...st[key], down: col } })));
  const bodyBorder = (label: string, key: string) => row(LW, label, sw(`${label} body`, st[key].body, col => setSt({ [key]: { ...st[key], body: col } })), sw(`${label} border`, st[key].border, col => setSt({ [key]: { ...st[key], border: col } })));
  const single = (label: string, key: string) => row(LW, label, sw(label, st[key], col => setSt({ [key]: col })));
  const source = () => row(LW, 'Price source', <Dropdown key="src" c={c} label="Price source" value={st.source} options={PRICE_SOURCES} onChange={v => setSt({ source: v })} />);
  const num = (label: string, key: string, unit?: string, min = 0) => row(LW, label, <NumberInput key={key} c={c} label={label} value={st[key]} min={min} onChange={v => setSt({ [key]: v })} />, unit ? <span key="u" style={{ fontSize: 14 }}>{unit}</span> : null);
  const method = (fixedLabel: string, fixedKey: string) => <>
    {row(LW, 'Box size assignment method', <Dropdown key="m" c={c} label="Box size assignment method" value={st.method} options={BOX_METHODS} onChange={v => setSt({ method: v })} />)}
    {st.method === 'ATR' ? num('ATR length', 'atrLength', undefined, 1) : st.method === 'Traditional' ? num(fixedLabel, fixedKey) : num('Percentage', 'percentage', '%')}
  </>;
  const lineSection = () => <>
    {source()}
    {row(LW, 'Line', <Dropdown key="ct" c={c} label="Line color type" value={st.colorType} options={['Solid', 'Gradient']} width={110} onChange={v => setSt({ colorType: v })} />,
      ...(st.colorType === 'Gradient'
        ? [sw('Gradient start color', st.gradStart, col => setSt({ gradStart: col })), <Swatch key="ge" c={c} label="Gradient end color" color={st.gradEnd} onChange={col => setSt({ gradEnd: col })} line={{ width: st.width, style: st.style }} onLine={l => setSt(l)} />]
        : [<Swatch key="lc" c={c} label="Line color" color={st.color} onChange={col => setSt({ color: col })} line={{ width: st.width, style: st.style }} onLine={l => setSt(l)} />]))}
  </>;
  const typeSection = (() => {
    switch (chartType) {
      case 'bar': return <>
        {line(check('Color bars based on previous close', st.prevClose, v => setSt({ prevClose: v })))}
        {line(check('HLC bars', st.hlc, v => setSt({ hlc: v })))}
        {single('Up color', 'up')}{single('Down color', 'down')}
        {line(check('Thin bars', st.thin, v => setSt({ thin: v })))}
      </>;
      case 'hollowCandle': return <>{upDownRow('Body', 'body')}{upDownRow('Borders', 'border')}{upDownRow('Wick', 'wick')}</>;
      case 'volCandles': return <>
        {line(check('Color bars based on previous close', st.prevClose, v => setSt({ prevClose: v })))}
        {upDownRow('Body', 'body')}{upDownRow('Borders', 'border')}{upDownRow('Wick', 'wick')}
      </>;
      case 'line': case 'lineWithMarkers': case 'stepline': return lineSection();
      case 'area': return <>
        {source()}
        {row(LW, 'Line', swLine('Line color', st.line, v => setSt({ line: v })))}
        {row(LW, 'Fill', sw('Fill top color', st.fillTop, col => setSt({ fillTop: col })), sw('Fill bottom color', st.fillBottom, col => setSt({ fillBottom: col })))}
      </>;
      case 'hlcArea': return <>
        {checkRow('High line', st.high.on, v => setSt({ high: { ...st.high, on: v } }), swLine('High line color', st.high, v => setSt({ high: v })))}
        {checkRow('Low line', st.low.on, v => setSt({ low: { ...st.low, on: v } }), swLine('Low line color', st.low, v => setSt({ low: v })))}
        {row(LW, 'Close line', swLine('Close line color', st.close, v => setSt({ close: v })))}
        {row(LW, 'Fill', sw('High fill color', st.fillHigh, col => setSt({ fillHigh: col })), sw('Low fill color', st.fillLow, col => setSt({ fillLow: col })))}
      </>;
      case 'baseline': return <>
        {source()}
        {row(LW, 'Top line', swLine('Top line color', st.top, v => setSt({ top: v })))}
        {row(LW, 'Bottom line', swLine('Bottom line color', st.bottom, v => setSt({ bottom: v })))}
        {row(LW, 'Fill top area', sw('Fill top area color 1', st.fillTop1, col => setSt({ fillTop1: col })), sw('Fill top area color 2', st.fillTop2, col => setSt({ fillTop2: col })))}
        {row(LW, 'Fill bottom area', sw('Fill bottom area color 1', st.fillBottom1, col => setSt({ fillBottom1: col })), sw('Fill bottom area color 2', st.fillBottom2, col => setSt({ fillBottom2: col })))}
        {num('Base level', 'level', '%')}
      </>;
      case 'column': return <>
        {source()}
        {line(check('Color bars based on previous close', st.prevClose, v => setSt({ prevClose: v })))}
        {single('Up color', 'up')}{single('Down color', 'down')}
      </>;
      case 'hilo': return <>
        {checkRow('Body', st.body.on, v => setSt({ body: { ...st.body, on: v } }), sw('Body color', st.body.color, col => setSt({ body: { ...st.body, color: col } })))}
        {checkRow('Borders', st.border.on, v => setSt({ border: { ...st.border, on: v } }), sw('Borders color', st.border.color, col => setSt({ border: { ...st.border, color: col } })))}
        {checkRow('Labels', st.labels.on, v => setSt({ labels: { ...st.labels, on: v } }), sw('Labels color', st.labels.color, col => setSt({ labels: { ...st.labels, color: col } })))}
      </>;
      case 'ha': return <>
        {line(check('Real prices on price scale (instead of Heikin-Ashi price)', st.realPrices, v => setSt({ realPrices: v })))}
        {line(check('Color bars based on previous close', st.prevClose, v => setSt({ prevClose: v })))}
        {upDownRow('Body', 'body')}{upDownRow('Borders', 'border')}{upDownRow('Wick', 'wick')}
      </>;
      case 'renko': return <>
        {bodyBorder('Up bars', 'up')}{bodyBorder('Down bars', 'down')}{bodyBorder('Projection up bars', 'projUp')}{bodyBorder('Projection down bars', 'projDown')}
        {upDownRow('Wick', 'wick')}
        {row(LW, 'Source', <Dropdown key="rs" c={c} label="Source" value={st.source} options={['Close', 'OHLC']} width={100} onChange={v => setSt({ source: v })} />)}
        {method('Box size', 'boxSize')}
      </>;
      case 'pb': return <>
        {bodyBorder('Up bars', 'up')}{bodyBorder('Down bars', 'down')}{bodyBorder('Projection up bars', 'projUp')}{bodyBorder('Projection down bars', 'projDown')}
        {num('Number of line', 'lines', undefined, 1)}
      </>;
      case 'kagi': return <>
        {single('Up bars', 'up')}{single('Down bars', 'down')}{single('Projection up bars', 'projUp')}{single('Projection down bars', 'projDown')}
        {method('Reversal amount', 'reversal')}
      </>;
      case 'pnf': return <>
        {single('Up bars', 'up')}{single('Down bars', 'down')}{single('Projection up bars', 'projUp')}{single('Projection down bars', 'projDown')}
        {row(LW, 'Source', <Dropdown key="ps" c={c} label="Source" value={st.source} options={['HL', 'Close']} width={100} onChange={v => setSt({ source: v })} />)}
        {method('Box size', 'boxSize')}
        {num('Reversal amount', 'reversal', undefined, 1)}
        {line(check('One step back building', st.oneStepBack, v => setSt({ oneStepBack: v })))}
      </>;
      case 'range': return <>
        {row(LW, 'Style', <Dropdown key="rst" c={c} label="Style" value={st.style} options={['Bars', 'Candles']} width={110} onChange={v => setSt({ style: v })} />)}
        {single('Up bars', 'up')}{single('Down bars', 'down')}{single('Projection up bars', 'projUp')}{single('Projection down bars', 'projDown')}
        {line(check('Thin bars', st.thin, v => setSt({ thin: v })))}
        {line(check('Phantom bars', st.phantom, v => setSt({ phantom: v })))}
      </>;
      default: return <>
        {line(<Check c={c} label="Color bars based on previous close" checked={s.colorBarsOnPrevClose} onChange={v => set({ colorBarsOnPrevClose: v })} />)}
        {candleRow('Body', 'bodyVisible', 'upColor', 'downColor')}
        {candleRow('Borders', 'borderVisible', 'borderUpColor', 'borderDownColor')}
        {candleRow('Wick', 'wickVisible', 'wickUpColor', 'wickDownColor')}
        {weekendRow}
        {eventsRow}
      </>;
    }
  })();
  const symbolTab = (<>
    {section(DRAWN_TYPES.has(chartType) ? chartTypeInfo(chartType).name : 'Candles', true)}
    {typeSection}
    {section('Data modification')}
    {row(93, 'Precision', <Dropdown key="p" c={c} label="Precision" value={s.precision} options={PRECISIONS} onChange={v => set({ precision: v })} />)}
    {row(93, 'Timezone', <Dropdown key="tz" c={c} label="Timezone" value={timezone} options={timezones.map(t => ({ value: t.tz, label: t.label }))} onChange={onTimezone} />)}
  </>);

  const legendTab = (<>
    {section('Instrument', true)}
    {line(<Check c={c} label="Logo" checked={sl.logo} onChange={v => setSl({ logo: v })} />)}
    {line(<><div style={{ width: 110 }}><Check c={c} label="Title" checked={sl.title} onChange={v => setSl({ title: v })} /></div>
      <Dropdown c={c} label="Title" value={sl.titleMode} options={titleModes} disabled={!sl.title} onChange={v => setSl({ titleMode: v as LegendTitleMode })} /></>)}
    {line(<Check c={c} label="Open market status" checked={sl.marketStatus} onChange={v => setSl({ marketStatus: v })} />)}
    {line(<Check c={c} label="Chart values" checked={sl.chartValues} onChange={v => setSl({ chartValues: v })} />)}
    {line(<Check c={c} label="Bar change values" checked={sl.barChange} onChange={v => setSl({ barChange: v })} />)}
    {line(<Check c={c} label="Volume" checked={sl.volume} onChange={v => setSl({ volume: v })} />)}
    {line(<Check c={c} label="Last day change values" checked={sl.lastDayChange} onChange={v => setSl({ lastDayChange: v })} />)}
    {line(<Check c={c} label="Buy/sell buttons" checked={tr.buySellButtons} onChange={v => setTr({ buySellButtons: v })} />)}
    {desc('Displays buy and sell buttons directly on the chart')}
    {section('Indicators')}
    {line(<Check c={c} label="Titles" checked={sl.indTitles} onChange={v => setSl({ indTitles: v })} />, 0, 42)}
    {line(<Check c={c} label="Inputs" checked={sl.indInputs} disabled={!sl.indTitles} onChange={v => setSl({ indInputs: v })} />, 26, 42)}
    {line(<Check c={c} label="Values" checked={sl.indValues} onChange={v => setSl({ indValues: v })} />)}
    {line(<><div style={{ width: 110 }}><Check c={c} label="Background" checked={sl.indBackground} onChange={v => setSl({ indBackground: v })} /></div>
      <input type="range" min={0} max={100} aria-label="Background opacity" value={sl.indBackgroundOpacity} disabled={!sl.indBackground}
        onChange={e => setSl({ indBackgroundOpacity: Number(e.target.value), backgroundOpacity: Number(e.target.value) })}
        style={{ width: 150, accentColor: 'var(--tv-color-accent)', opacity: sl.indBackground ? 1 : 0.45 }} /></>, 0, 64)}
  </>);

  const vis3 = (key: 'currencyUnit' | 'scaleModes' | 'navButtons' | 'paneButtons', label: string, w = 180) =>
    <Dropdown key={key} c={c} label={label} value={s[key]} options={VISIBILITY3} width={w} onChange={v => set({ [key]: v } as any)} />;
  const pair = (label: string, value: 'symbolValue' | 'prevCloseValue' | 'highLowValue' | 'bidAskValue', lineK: 'symbolLine' | 'prevCloseLine' | 'highLowLine' | 'bidAskLine', nameK?: 'symbolName') => {
    const opts = [...(nameK ? [{ value: 'name', label: 'Name' }] : []), { value: 'value', label: 'Value' }, { value: 'line', label: 'Line' }];
    const checked: Record<string, boolean> = { name: nameK ? !!s[nameK] : false, value: !!s[value], line: !!s[lineK] };
    return <Dropdown key={label} c={c} label={label} value="" options={opts} width={180} display={multiText(opts.filter(o => checked[o.value]).map(o => o.label))}
      onChange={() => {}} multi={{ checked, toggle: k => set(k === 'name' ? { [nameK!]: !checked.name } as any : k === 'value' ? { [value]: !checked.value } as any : { [lineK]: !checked.line } as any) }} />;
  };
  const scalesTab = (<>
    {section('Price scale', true)}
    {row(187, 'Currency and Unit', vis3('currencyUnit', 'Currency and Unit'))}
    {row(187, 'Scale modes (A and L)', vis3('scaleModes', 'Scale modes (A and L)'))}
    {line(<><div style={{ width: 179 }}><Check c={c} label="Lock price to bar ratio" checked={s.lockPriceToBarRatio} onChange={v => set({ lockPriceToBarRatio: v })} /></div>
      <NumberInput c={c} label="Price to bar ratio" width={150} value={s.lockPriceToBarRatio ? s.priceToBarRatio : ((globalThis as any).__priceToBarRatioNow?.() ?? s.priceToBarRatio)} min={0.0000001} disabled={!s.lockPriceToBarRatio} onChange={v => set({ priceToBarRatio: v })} /></>)}
    {row(187, 'Scales placement', <Dropdown key="sp" c={c} label="Scales placement" value={s.scalesPlacement} options={['Stack on the left', 'Stack on the right', 'Auto']} onChange={v => set({ scalesPlacement: v as any })} />)}
    {section('Price labels & lines')}
    {line(<Check c={c} label="No overlapping labels" checked={s.noOverlappingLabels} onChange={v => set({ noOverlappingLabels: v })} />)}
    {line(<Check c={c} label="Plus button" checked={s.plusButton} onChange={v => set({ plusButton: v })} after={<Help c={c} text="Shows a + button on the price scale at the crosshair price, to add an alert, order or horizontal line there" />} />)}
    {line(<Check c={c} label="Countdown to bar close" checked={s.countdown} onChange={v => set({ countdown: v })} />)}
    {row(187, 'Symbol', pair('Symbol', 'symbolValue', 'symbolLine', 'symbolName'),
      <Swatch key="sw" c={c} label="Symbol line color" color={s.symbolLineStyle.color} split={s.symbolLineStyle.color ? undefined : [s.candle.upColor, s.candle.downColor]}
        onChange={col => set({ symbolLineStyle: { ...s.symbolLineStyle, color: col } })} line={{ width: s.symbolLineStyle.width, style: 'Solid' }} onLine={l => l.width && set({ symbolLineStyle: { ...s.symbolLineStyle, width: l.width } })} />)}
    {line(<><div style={{ width: 187 }} /><Dropdown c={c} label="Symbol value" value={s.symbolValueMode} width={180} options={['Price and percentage value', 'Value according to scale']} onChange={v => set({ symbolValueMode: v as any })} /></>, 0, 42)}
    {row(187, 'Previous day close', pair('Previous day close', 'prevCloseValue', 'prevCloseLine'), <span key="pc">{colorLine('prevCloseStyle', 'Previous day close line', !s.prevCloseValue && !s.prevCloseLine)}</span>)}
    {row(187, 'Indicators and financials', (() => {
      const checked: Record<string, boolean> = { name: s.indicatorsName, value: s.indicatorsValue };
      const opts = [{ value: 'name', label: 'Name' }, { value: 'value', label: 'Value' }];
      return <Dropdown key="ind" c={c} label="Indicators and financials" value="" options={opts} width={180} onChange={() => {}} display={multiText(opts.filter(o => checked[o.value]).map(o => o.label))}
        multi={{ checked, toggle: k => set(k === 'name' ? { indicatorsName: !s.indicatorsName } : { indicatorsValue: !s.indicatorsValue }) }} />;
    })())}
    {row(187, 'High and low', pair('High and low', 'highLowValue', 'highLowLine'),
      <Swatch key="hl" c={c} label="High and low line color" disabled={!s.highLowValue && !s.highLowLine} color={s.highLowStyle.color} split={s.highLowStyle.color ? undefined : [s.candle.upColor, s.candle.downColor]}
        onChange={col => set({ highLowStyle: { ...s.highLowStyle, color: col } })} line={{ width: s.highLowStyle.width, style: s.highLowStyle.style }}
        onLine={l => set({ highLowStyle: { ...s.highLowStyle, ...(l.width ? { width: l.width } : {}), ...(l.style ? { style: l.style as any } : {}) } })} />)}
    {row(187, 'Bid and ask', pair('Bid and ask', 'bidAskValue', 'bidAskLine'),
      <Swatch key="bid" c={c} label="Bid line color" disabled={!s.bidAskValue && !s.bidAskLine} color={s.bidColor} onChange={col => set({ bidColor: col })} />,
      <Swatch key="ask" c={c} label="Ask line color" disabled={!s.bidAskValue && !s.bidAskLine} color={s.askColor} onChange={col => set({ askColor: col })} />)}
    {section('Time scale')}
    {line(<Check c={c} label="Day of week on labels" checked={s.dayOfWeek} onChange={v => set({ dayOfWeek: v })} />)}
    {row(187, 'Date format', <Dropdown key="df" c={c} label="Date format" value={s.dateFormat} options={DATE_FORMATS.map(f => ({ value: f, label: s.dayOfWeek ? f : f.replace(/^Mon /, '') }))} onChange={v => set({ dateFormat: v })} />)}
    {row(187, 'Time hours format', <Dropdown key="tf" c={c} label="Time hours format" value={s.timeFormat} width={100} options={['24-hours', '12-hours']} onChange={v => set({ timeFormat: v as any })} />)}
    {line(<Check c={c} label="Save chart left edge position when changing interval" checked={s.saveLeftEdge} onChange={v => set({ saveLeftEdge: v })} />)}
    {section('Mouse wheel')}
    {row(187, 'Scroll speed', <input key="ws" type="range" min={WHEEL_SPEED_MIN} max={WHEEL_SPEED_MAX} step={0.25} aria-label="Mouse wheel scroll speed"
      value={s.wheelSpeed ?? 1} onChange={e => set({ wheelSpeed: Number(e.target.value) })} style={{ width: 150, accentColor: 'var(--tv-color-accent)' }} data-name="wheel-speed" />,
      <span key="wsv" style={{ fontSize: 14, width: 44 }}>{(s.wheelSpeed ?? 1).toFixed(2).replace(/\.?0+$/, '')}×</span>,
      (s.wheelSpeed ?? 1) !== 1 ? <button key="wsr" type="button" onClick={() => set({ wheelSpeed: 1 })} data-name="wheel-speed-reset"
        style={{ border: `1px solid ${c.border}`, background: 'transparent', color: c.text, borderRadius: 4, padding: '3px 8px', fontSize: 13, cursor: 'pointer' }}>Reset</button> : null)}
    {desc("How far one turn of the wheel zooms the chart and the price scale, and how far Shift + wheel scrolls it. 1× is TradingView's speed.")}
  </>);

  // Background image: pick a photo (shrunk to fit a setting), how strongly it shows, how it's fitted
  const bgImg = chartBgImage.useValue();
  const imgInput = useRef<HTMLInputElement>(null);
  const [imgBusy, setImgBusy] = useState(false);
  const [imgError, setImgError] = useState<string | null>(null);
  const pickImage = () => { trackFeature("background_image"); setImgError(null); imgInput.current?.click(); };
  const onImageFile = async (file: File | undefined) => {
    if (!file) return;
    setImgBusy(true);
    setImgError(null);
    try {
      chartBgImage.set({ data: await readImageFile(file), name: file.name });
      set({ bgImage: true });
    } catch (e: any) {
      setImgError(e?.message || "Couldn't use that image");
    } finally {
      setImgBusy(false);
      if (imgInput.current) imgInput.current.value = '';
    }
  };
  const smallBtn: React.CSSProperties = { height: 34, padding: '0 12px', borderRadius: 6, border: `1px solid ${c.border}`, background: 'transparent', color: c.text, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' };
  const bgImageRows = (<>
    {line(<>
      <div style={{ width: 165 }}><Check c={c} label="Background image" checked={s.bgImage && !!bgImg.data} onChange={v => (v && !bgImg.data ? pickImage() : set({ bgImage: v }))} /></div>
      {bgImg.data && (
        <span title={bgImg.name} data-name="bg-image-preview" style={{ width: 52, height: 34, borderRadius: 6, border: `1px solid ${c.border}`, flexShrink: 0, opacity: s.bgImage ? 1 : 0.5,
          backgroundImage: `url("${bgImg.data}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
      )}
      <button type="button" style={smallBtn} onClick={pickImage} disabled={imgBusy} data-name="bg-image-choose">{imgBusy ? 'Loading…' : bgImg.data ? 'Change…' : 'Choose image…'}</button>
      {bgImg.data && <button type="button" style={smallBtn} onClick={() => { chartBgImage.set({ data: '', name: '' }); set({ bgImage: false }); }} data-name="bg-image-remove">Remove</button>}
      <input ref={imgInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp" style={{ display: 'none' }} aria-label="Background image file"
        onChange={e => onImageFile(e.target.files?.[0])} />
    </>)}
    {imgError && <div role="alert" style={{ fontSize: 13, color: '#f23645', margin: '-10px 0 10px' }}>{imgError}</div>}
    {s.bgImage && bgImg.data && <>
      {row(173, 'Image strength', <input key="op" type="range" min={5} max={100} aria-label="Background image strength" value={s.bgImageOpacity}
        onChange={e => set({ bgImageOpacity: Number(e.target.value) })} style={{ width: 150, accentColor: 'var(--tv-color-accent)' }} />,
        <span key="opv" style={{ fontSize: 14, width: 40 }}>{s.bgImageOpacity}%</span>)}
      {desc('Lower lets more of the background color through, so candles stand out')}
      {row(173, 'Image fit', <Dropdown key="fit" c={c} label="Background image fit" value={s.bgImageFit} width={110} options={BG_IMAGE_FITS} onChange={v => set({ bgImageFit: v as any })} />)}
    </>}
  </>);

  const wm = s.watermark;
  const wmOpts = [{ value: 'ticker', label: 'Ticker' }, { value: 'interval', label: 'Interval' }, { value: 'description', label: 'Description' }, { value: 'replay', label: 'Replay mode' }];
  const canvasTab = (<>
    {section('Chart basic styles', true)}
    {row(173, 'Background', <Dropdown key="bt" c={c} label="Background" value={s.backgroundType} options={['Solid', 'Gradient']} onChange={v => set({ backgroundType: v as any })} />,
      <Swatch key="bg1" c={c} label="Background color" color={s.background} onChange={col => set({ background: col })} />,
      s.backgroundType === 'Gradient' ? <Swatch key="bg2" c={c} label="Background bottom color" color={s.background2} onChange={col => set({ background2: col })} /> : null)}
    {bgImageRows}
    {line(<><div style={{ width: 165 }}><Check c={c} label="Vertical grid lines" checked={s.vertGrid} onChange={v => set({ vertGrid: v })} /></div>
      <Swatch c={c} wide label="Vertical grid lines color" disabled={!s.vertGrid} color={s.gridVert} onChange={col => set({ gridVert: col })} /></>)}
    {line(<><div style={{ width: 165 }}><Check c={c} label="Horizontal grid lines" checked={s.horzGrid} onChange={v => set({ horzGrid: v })} /></div>
      <Swatch c={c} wide label="Horizontal grid lines color" disabled={!s.horzGrid} color={s.gridHorz} onChange={col => set({ gridHorz: col })} /></>)}
    {row(173, 'Crosshair', <span key="ch">{colorLine('crosshair', 'Crosshair color and line')}</span>)}
    {row(173, 'Watermark', <Dropdown key="wm" c={c} label="Watermark" value="" width={180} options={wmOpts} onChange={() => {}}
      display={multiText(wmOpts.filter(o => (wm as any)[o.value]).map(o => o.label)).replace(/^Hidden$/, 'Hidden')}
      multi={{ checked: wm as any, toggle: k => set({ watermark: { ...wm, [k]: !(wm as any)[k] } }) }} />,
      <Swatch key="wmc" c={c} label="Watermark color" color={s.watermarkColor} onChange={col => set({ watermarkColor: col })} />)}
    {row(173, 'Volume', <VolumeColorControls key="vol" c={c} up={s.candle?.upColor} down={s.candle?.downColor} />)}
    {extras && <PageComponents c={c} />}
    {extras && <>
    {section('Font')}
    {row(173, 'Site font', <Dropdown key="sf" c={c} label="Site font" value={s.siteFont || 'default'} width={180}
      options={FONT_KEYS.map(k => ({ value: k, label: FONTS[k].label }))} onChange={v => set({ siteFont: v })} />,
      <span key="sfp" data-name="site-font-sample" style={{ fontFamily: FONTS[(s.siteFont || 'default') as keyof typeof FONTS]?.css || undefined, fontSize: 14, color: c.muted }}>Aa 123</span>)}
    {desc('Changes the font of the whole site: the chart and its scales, panels, menus and dialogs (the Pine Editor\'s code keeps its own)')}
    </>}
    {section('Scales')}
    {row(173, 'Text', <Swatch key="tc" c={c} label="Scales text color" color={s.text} onChange={col => set({ text: col })} />,
      <Dropdown key="fs" c={c} label="Scales font size" value={String(s.fontSize)} width={100} options={FONT_SIZES.map(String)} onChange={v => set({ fontSize: Number(v) })} />)}
    {row(173, 'Lines', <Swatch key="lc" c={c} label="Scales lines color" color={s.lines} onChange={col => set({ lines: col })} />)}
    {section('Buttons')}
    {row(173, 'Navigation', vis3('navButtons', 'Navigation'))}
    {row(173, 'Pane', vis3('paneButtons', 'Pane'))}
    {section('Margins')}
    {row(173, 'Top', <NumberInput key="mt" c={c} label="Top margin" value={s.marginTop} min={0} onChange={v => set({ marginTop: Math.min(80, v) })} />, <span key="u1" style={{ fontSize: 14 }}>%</span>)}
    {row(173, 'Bottom', <NumberInput key="mb" c={c} label="Bottom margin" value={s.marginBottom} min={0} onChange={v => set({ marginBottom: Math.min(80, v) })} />, <span key="u2" style={{ fontSize: 14 }}>%</span>)}
    {row(173, 'Right', <NumberInput key="mr" c={c} label="Right margin" value={s.marginRight} min={0} onChange={v => set({ marginRight: Math.round(v) })} />, <span key="u3" style={{ fontSize: 14 }}>bars</span>)}
    {section('Site theme')}
    <div style={{ fontSize: 13, color: c.muted, margin: '0 0 8px', lineHeight: '18px', maxWidth: 420 }}>Colours for the whole site: panels, toolbars, the chart canvas and the candles. Any colour can still be changed above after picking one</div>
    <div role="radiogroup" aria-label="Site theme" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(124px, 1fr))', gap: 4, marginTop: 4 }}>
      {(['light', 'dark'] as SiteThemeBase[]).map(base => {
        const v = CLASSIC_PREVIEW[base];
        const on = (!s.siteTheme || s.siteTheme === CLASSIC_ID) && s.colorsTheme === base;
        return <ThemeCard key={base} c={c} {...v} selected={on} onPick={() => set(themeSettings(CLASSIC_ID, base, chartSettings.get(), themeCanvas))} />;
      })}
      {extras && SITE_THEMES.map(t => (
        <ThemeCard key={t.id} c={c} name={t.name} bg={t.palette.bg} panel={t.palette.panel} text={t.palette.text} accent={t.palette.accent}
          up={t.candle.up} down={t.candle.down} selected={s.siteTheme === t.id} onPick={() => set(themeSettings(t.id, t.base, chartSettings.get(), themeCanvas))} />
      ))}
    </div>
  </>);

  const tradingTab = (<>
    {section('General', true)}
    {line(<Check c={c} label="Buy/sell buttons" checked={tr.buySellButtons} onChange={v => setTr({ buySellButtons: v })} />)}
    {desc('Displays buy and sell buttons directly on the chart')}
    {line(<Check c={c} label="One-click trading" checked={tr.oneClickTrading} onChange={v => setTr({ oneClickTrading: v })} after={<Help c={c} text="Place, edit and cancel orders and close positions without a confirmation" />} />)}
    {desc('Instantly place, edit, cancel orders, or close positions without confirmation')}
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, minHeight: 92 }}>
      <div style={{ width: 196, paddingTop: 8 }}><Check c={c} label="Execution sound" checked={tr.executionSound} onChange={v => setTr({ executionSound: v })} /></div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 34, opacity: tr.executionSound ? 1 : 0.45 }}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke={c.text} strokeWidth="1.2" aria-hidden><path d="M3 7h3l4-3v10l-4-3H3z" />{tr.executionSoundVolume === 0 && <path d="M12 6l4 6M16 6l-4 6" />}{tr.executionSoundVolume > 0 && <path d="M12.5 6.5a3.5 3.5 0 010 5" />}</svg>
          <input type="range" min={0} max={100} aria-label="Execution sound volume" value={tr.executionSoundVolume} disabled={!tr.executionSound}
            onChange={e => setTr({ executionSoundVolume: Number(e.target.value) })} onMouseUp={() => tr.executionSound && playExecutionSound(tr.executionSoundName, tr.executionSoundVolume)}
            style={{ width: 136, accentColor: c.text }} />
        </div>
        <Dropdown c={c} label="Execution sound" value={tr.executionSoundName} options={EXECUTION_SOUNDS} disabled={!tr.executionSound}
          onChange={v => { setTr({ executionSoundName: v }); playExecutionSound(v, tr.executionSoundVolume); }} />
      </div>
    </div>
    {line(<Check c={c} label="Show only rejection notifications" checked={tr.onlyRejectionNotifications} onChange={v => setTr({ onlyRejectionNotifications: v })} />)}
    {hasExtras() && line(<Check c={c} label="Animate take profit / stop loss hits" checked={tr.exitFx !== false} onChange={v => setTr({ exitFx: v })} />)}
    {section('Appearance')}
    {line(<Check c={c} label="Positions and orders" checked={tr.positionsAndOrders} onChange={v => setTr({ positionsAndOrders: v })} after={<Help c={c} mark="i" text="Shows your positions and orders on the chart" />} />, 0, 42)}
    {line(<Check c={c} label="Reverse position button" checked={tr.reversePositionButton} disabled={!tr.positionsAndOrders} onChange={v => setTr({ reversePositionButton: v })} />, 26, 42)}
    {desc('Adds the reverse button next to the open position on the chart', 26)}
    {line(<Check c={c} label="Project order for market orders" checked={tr.projectOrderForMarket} onChange={v => setTr({ projectOrderForMarket: v })} />)}
    {desc('Shows a project order on the chart before sending a market order')}
    {line(<Check c={c} label="Profit and loss value" checked={tr.pnlValue} onChange={v => setTr({ pnlValue: v })} after={<Help c={c} text="Shows the profit or loss of positions and brackets on the chart" />} />, 0, 42)}
    {([['Positions', 'pnlPositions', 'pnlPositionsMode'], ['Brackets', 'pnlBrackets', 'pnlBracketsMode']] as const).map(([label, k, mk]) => (
      <div key={k}>{line(<><div style={{ width: 178 }}><Check c={c} label={label} checked={tr[k]} disabled={!tr.pnlValue} onChange={v => setTr({ [k]: v } as any)} /></div>
        <Dropdown c={c} label={`${label} profit and loss`} value={tr[mk]} width={100} options={pnlModes} disabled={!tr.pnlValue || !tr[k]} onChange={v => setTr({ [mk]: v } as any)} /></>, 26, 42)}</div>
    ))}
    {line(<Check c={c} label="Execution marks" checked={tr.executionMarks} onChange={v => setTr({ executionMarks: v })} after={<Help c={c} mark="i" text="Shows arrows on the bars where your orders were filled" />} />, 0, 42)}
    {line(<Check c={c} label="Execution labels" checked={tr.executionLabels} disabled={!tr.executionMarks} onChange={v => setTr({ executionLabels: v })} />, 26, 42)}
    {line(<Check c={c} label="Extended price lines across the entire chart width" checked={tr.extendedPriceLines} onChange={v => setTr({ extendedPriceLines: v })} />)}
    {row(204, 'Order and position alignment', <Dropdown key="al" c={c} label="Order and position alignment" value={tr.alignment} width={100} options={['Left', 'Center', 'Right']} onChange={v => setTr({ alignment: v as any })} />)}
    {line(<Check c={c} label="Orders, executions, and positions in chart snapshots" checked={tr.tradesInSnapshots} onChange={v => setTr({ tradesInSnapshots: v })} />)}
    {desc('Shows your trades on the chart in snapshots')}
  </>);

  const alertsTab = (<>
    {section('Chart line visibility', true)}
    {line(<><Check c={c} label="Alert lines" checked={s.alertLines} onChange={v => set({ alertLines: v })} />
      <Swatch c={c} label="Alert lines color" disabled={!s.alertLines} color={s.alertLineColor} onChange={col => set({ alertLineColor: col })} /></>)}
    {line(<Check c={c} label="Only active alerts" checked={s.onlyActiveAlerts} disabled={!s.alertLines} onChange={v => set({ onlyActiveAlerts: v })} />)}
    {section('Notifications')}
    {line(<Check c={c} label="Automatically hide toasts" checked={s.autoHideToasts} onChange={v => set({ autoHideToasts: v })} after={<Help c={c} text="Alert toasts close by themselves after a few seconds instead of staying until you close them" />} />)}
  </>);

  const eventsTab = (<>
    {section('Events', true)}
    {line(<><div style={{ width: 150 }}><Check c={c} label="Ideas" checked={s.ideas} onChange={v => set({ ideas: v })} /></div>
      <Dropdown c={c} label="Ideas" value={s.ideasMode} width={100} disabled={!s.ideas} options={['All ideas', 'Following', 'Private']} onChange={v => set({ ideasMode: v })} />
      <Help c={c} text="Shows published ideas for this symbol on the chart" /></>)}
    {line(<><div style={{ width: 150 }}><Check c={c} label="Session breaks" checked={s.sessionBreaks} onChange={v => set({ sessionBreaks: v })} /></div>{colorLine('sessionBreaksStyle', 'Session breaks line', !s.sessionBreaks)}</>)}
    {line(<Check c={c} label="Economic events" checked={s.economicEvents} onChange={v => set({ economicEvents: v })} />, 0, 42)}
    {line(<span data-tour="news-countdown-setting"><Check c={c} label="Countdown to the next news" checked={s.newsCountdown !== false} disabled={!s.economicEvents} onChange={v => set({ newsCountdown: v })} /></span>, 26, 42)}
    {line(<Check c={c} label="Only future events" checked={s.onlyFutureEvents} disabled={!s.economicEvents} onChange={v => set({ onlyFutureEvents: v })} />, 26, 42)}
    {line(<><div style={{ width: 124 }}><Check c={c} label="Events breaks" checked={s.eventsBreaks} disabled={!s.economicEvents} onChange={v => set({ eventsBreaks: v })} /></div>{colorLine('eventsBreaksStyle', 'Events breaks line', !s.economicEvents || !s.eventsBreaks)}</>, 26, 42)}
    {line(<Check c={c} label="Latest news" checked={s.latestNews} onChange={v => set({ latestNews: v })} />)}
    {line(<Check c={c} label="News notification" checked={s.newsNotification} onChange={v => set({ newsNotification: v })} />)}
  </>);

  // -- Layout: the site's widgets (the default grid, or where Redesign put them), templates, colours --
  const layoutTab = <LayoutTab c={c} section={section} line={line} desc={desc} onRedesign={() => { ok(); setTimeout(startRedesign, 0); }} />;

  const content: Record<string, React.ReactNode> = { symbol: symbolTab, legend: legendTab, scales: scalesTab, canvas: canvasTab, layout: layoutTab, trading: tradingTab, alerts: alertsTab, events: eventsTab };

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' }}>
      <div ref={boxRef} role="dialog" aria-label="Settings" data-name="series-properties-dialog"
        style={{ ...(pos ? { position: 'fixed', left: pos.x, top: pos.y } : {}), width: 750, maxWidth: 'calc(100vw - 32px)', maxHeight: 'calc(100vh - 40px)', display: 'flex', flexDirection: 'column',
          background: c.panel, color: c.text, borderRadius: 8, boxShadow: '0 2px 24px rgba(0,0,0,0.3)', pointerEvents: 'auto',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif' }}>
        <div onMouseDown={startDrag} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '20px 20px 12px', cursor: 'default' }}>
          <div style={{ fontSize: 20, fontWeight: 600 }}>Settings</div>
          <button type="button" aria-label="Close menu" onClick={cancel} style={{ width: 34, height: 34, border: 'none', background: 'transparent', color: c.text, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 6 }}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M3 3l12 12M15 3L3 15" /></svg>
          </button>
        </div>
        <div className="cs-body" style={{ display: 'flex', flex: 1, minHeight: 0 }}>
          <div className="cs-tabs" role="tablist" aria-orientation="vertical" style={{ width: 206, flexShrink: 0, padding: '8px 0 20px 20px', display: 'flex', flexDirection: 'column', gap: 0 }}>
            {TABS.filter(t => extras || t.id !== 'layout').map(t => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} data-value={t.id} onClick={() => setTab(t.id)}
                onMouseEnter={e => { if (tab !== t.id) e.currentTarget.style.background = c.hover; }} onMouseLeave={e => { if (tab !== t.id) e.currentTarget.style.background = 'transparent'; }}
                style={{ display: 'flex', alignItems: 'center', gap: 4, height: 40, padding: '0 10px 0 12px', border: 'none', borderRadius: 6, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
                  background: tab === t.id ? c.hover : 'transparent', color: c.text, fontSize: 14, fontWeight: tab === t.id ? 600 : 400 }}>
                <TabIcon id={t.id} /><span>{t.label}</span>
              </button>
            ))}
          </div>
          <div style={{ flex: 1, minWidth: 0, overflowY: 'auto', padding: '14px 20px 24px 20px' }}>{content[tab]}</div>
        </div>
        <div className="cs-foot" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderTop: `1px solid ${c.border}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <TemplateMenu c={c} isDark={isDark} uid={user?.uid} onDialog={setSubDialog} />
            <SettingsFileButtons c={c} account={user ? { name: user.displayName, email: user.email } : undefined} uid={user?.uid} onDialog={setSubDialog} />
          </div>
          <div style={{ display: 'flex', gap: 12 }}>
            <button type="button" onClick={cancel} style={{ height: 34, padding: '0 12px', borderRadius: 6, border: `1px solid ${c.text}`, background: 'transparent', color: c.text, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit' }}>Cancel</button>
            <button type="button" onClick={ok} style={{ height: 34, padding: '0 12px', minWidth: 44, borderRadius: 6, border: 'none', background: c.text, color: c.panel, fontSize: 15, cursor: 'pointer', fontFamily: 'inherit' }}>Ok</button>
          </div>
        </div>
      </div>
    </div>
  , document.body);
}

// Settings → Layout: default grid or the redesigned layout, its templates, each widget's colour
// (applied live; the dialog's Cancel puts the layout back as it was)
function LayoutTab({ c, section, line, desc, onRedesign }: {
  c: Colors; section: (t: string, first?: boolean) => React.ReactNode; line: (children: React.ReactNode, indent?: number, h?: number) => React.ReactNode;
  desc: (t: string, indent?: number) => React.ReactNode; onRedesign: () => void;
}) {
  const lay = widgetLayout.useValue();
  const { items } = widgetLayoutTemplates.useValue();
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const hasCustom = Object.keys(lay.rects).length > 0;
  const btn: React.CSSProperties = { height: 30, padding: '0 10px', borderRadius: 6, border: `1px solid ${c.border}`, background: 'transparent', color: c.text, fontSize: 13, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' };
  const input: React.CSSProperties = { height: 30, boxSizing: 'border-box', borderRadius: 6, border: `1px solid ${c.border}`, padding: '0 8px', fontSize: 14, outline: 'none', background: 'transparent', color: c.text, fontFamily: 'inherit' };
  const radio = (on: boolean, label: React.ReactNode, onPick: () => void, disabled?: boolean, testId?: string) => (
    <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1 }}>
      <input type="radio" checked={on} disabled={disabled} onChange={onPick} data-testid={testId} style={{ width: 16, height: 16, accentColor: c.text }} />{label}
    </label>
  );
  const themeBg = typeof window !== 'undefined' ? (getComputedStyle(document.documentElement).getPropertyValue('--tv-color-bg').trim() || '#ffffff') : '#ffffff';
  const save = () => {
    const n = name.trim();
    if (!n) return;
    widgetLayoutTemplates.set(t => ({ items: [...t.items, { id: `lt${Date.now()}`, name: n, layout: { ...lay }, createdAt: Date.now() }] }));
    setName('');
  };
  const rename = (id: string, value: string) => {
    if (!value.trim()) return;
    widgetLayoutTemplates.set(x => ({ items: x.items.map(i => (i.id === id ? { ...i, name: value.trim() } : i)) }));
    setRenaming(null);
  };
  return (
    <div data-testid="layout-tab">
      {section('Layout', true)}
      {line(radio(!lay.custom, "Default: TradingView's grid", () => widgetLayout.set({ custom: false }), false, 'layout-default'), 0, 38)}
      {line(radio(lay.custom, 'Custom: the widgets where you put them', () => widgetLayout.set({ custom: true }), !hasCustom, 'layout-custom'), 0, 38)}
      {desc(hasCustom ? 'Custom layouts apply on screens at least 900 px wide; smaller ones use the default grid.' : 'Arrange the widgets with Redesign first.')}
      {line(<button type="button" style={{ ...btn, borderColor: 'var(--tv-color-accent)', color: 'var(--tv-color-accent)' }} onClick={onRedesign} data-testid="layout-redesign">Redesign…</button>, 0, 40)}

      {section('Templates')}
      {items.length === 0 && <div style={{ fontSize: 13, color: c.muted, margin: '4px 0 8px' }}>No layout templates yet.</div>}
      {items.map(t => (
        <div key={t.id} data-testid="layout-template" style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 40 }}>
          {renaming?.id === t.id ? (
            <input autoFocus value={renaming.name} onChange={e => setRenaming({ id: t.id, name: e.target.value })} style={{ ...input, flex: 1 }}
              onKeyDown={e => {
                if (e.key === 'Enter') rename(t.id, renaming.name);
                if (e.key === 'Escape') { e.stopPropagation(); setRenaming(null); }
              }} />
          ) : (
            <span style={{ flex: 1, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.name}
              <span style={{ color: c.muted, fontSize: 12, marginLeft: 8 }}>{t.layout.custom ? 'custom' : 'default grid'}{Object.keys(t.layout.colors || {}).length ? ' · colours' : ''}</span></span>
          )}
          <button type="button" style={btn} onClick={() => widgetLayout.set({ ...t.layout })} data-testid="layout-template-apply">Apply</button>
          <button type="button" style={btn} onClick={() => setRenaming({ id: t.id, name: t.name })}>Rename</button>
          <button type="button" style={btn} aria-label={`Delete ${t.name}`} onClick={() => widgetLayoutTemplates.set(x => ({ items: x.items.filter(i => i.id !== t.id) }))}>Delete</button>
        </div>
      ))}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Template name" data-testid="layout-template-name" style={{ ...input, flex: 1 }}
          onKeyDown={e => { if (e.key === 'Enter') save(); }} />
        <button type="button" style={btn} onClick={save} disabled={!name.trim()} data-testid="layout-template-save">Save current layout</button>
      </div>

      {section('Widget colours')}
      {WIDGETS.filter(w => w.id !== "chart").map(w => (
        <div key={w.id} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 44 }} data-testid={`layout-color-${w.id}`}>
          <div style={{ width: 180, fontSize: 14 }}>{w.label}<div style={{ fontSize: 12, color: c.muted }}>{w.hint}</div></div>
          <Swatch c={c} label={`${w.label} colour`} color={lay.colors[w.id] || themeBg} onChange={col => widgetLayout.set({ colors: { ...lay.colors, [w.id]: col } })} />
          {lay.colors[w.id] && <button type="button" style={btn} onClick={() => { const next = { ...lay.colors }; delete next[w.id]; widgetLayout.set({ colors: next }); }}>Default</button>}
        </div>
      ))}
    </div>
  );
}

// Download settings: every setting that follows the account, as a JSON file. Import: reads such a
// file (asks first), puts its settings in place for this account, and reloads with them.
function SettingsFileButtons({ c, account, uid, onDialog }: { c: Colors; account?: { name?: string | null; email?: string | null }; uid?: string | null; onDialog: (open: boolean) => void }) {
  const signedIn = !!uid;
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<SettingsFile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  // Shared settings: premium with the extras (components/SharedSettingsDialog)
  const extras = usePremiumExtras();
  const [sharing, setSharing] = useState(false);
  useEffect(() => { onDialog(!!pending || !!error || sharing); }, [pending, error, sharing]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => { if (!busy) { setPending(null); setError(null); } };
  const btn: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, height: 34, padding: '0 10px', borderRadius: 6, border: `1px solid ${c.border}`, background: 'transparent', color: c.text, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap' };
  const download = async () => {
    trackFeature("settings_file");
    await downloadSettings(account, uid);
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  };
  const onFile = async (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    try { setPending(await readSettingsFile(file)); }
    catch (e: any) { setError(e?.message || "Couldn't read that file"); }
  };
  const apply = async () => {
    trackFeature("settings_file");
    if (!pending) return;
    setBusy(true);
    try { await applySettingsFile(pending, uid); }
    catch (e: any) { setBusy(false); setPending(null); setError(e?.message || "Couldn't import the settings"); }
  };
  const count = pending ? Object.keys(pending.settings).length : 0;
  const toolCount = pending ? new Set((pending.drawing_templates || []).map(t => t.tool_type)).size : 0;
  const from = pending?.account?.name || pending?.account?.email;
  return (
    <>
      <Tip text="Download all your settings as a file, to import them on another computer" placement="top" maxWidth={260}>
        <button type="button" style={btn} onClick={download} aria-label="Download settings" data-name="settings-download">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden><path d="M9 2.5v9M5.5 8 9 11.5 12.5 8M3 13v2.5h12V13" /></svg>
          {saved ? 'Downloaded' : 'Download settings'}
        </button>
      </Tip>
      <Tip text="Import a settings file downloaded from this site" placement="top" maxWidth={260}>
        <button type="button" style={btn} onClick={() => input.current?.click()} aria-label="Import settings" data-name="settings-import">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden><path d="M9 11.5v-9M5.5 6 9 2.5 12.5 6M3 13v2.5h12V13" /></svg>
          Import
        </button>
      </Tip>
      {extras && signedIn && (
        <Tip text="Share your settings on your account, or use another trader's" placement="top" maxWidth={260}>
          <button type="button" style={btn} onClick={() => setSharing(true)} aria-label="Shared settings" data-name="settings-shared">
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden><circle cx="13" cy="4" r="2" /><circle cx="5" cy="9" r="2" /><circle cx="13" cy="14" r="2" /><path d="M6.8 8 11.2 5M6.8 10l4.4 3" /></svg>
            Shared
          </button>
        </Tip>
      )}
      {sharing && uid && <SharedSettingsDialog c={c} uid={uid} accountName={account?.name} onClose={() => setSharing(false)} />}
      <input ref={input} type="file" accept=".json,application/json" style={{ display: 'none' }} aria-label="Settings file" onChange={e => onFile(e.target.files?.[0])} />
      {(pending || error) && <ImportDialog c={c} onClose={close}>
        {error ? <>
          <div style={{ fontSize: 20, fontWeight: 600, marginBottom: 14 }}>Couldn&apos;t import</div>
          <div style={{ fontSize: 14, lineHeight: '21px' }}>{error}</div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 24 }}>
            <button type="button" onClick={close} style={{ height: 34, padding: '0 14px', borderRadius: 6, border: 'none', background: c.text, color: c.panel, fontSize: 15, cursor: 'pointer' }}>Ok</button>
          </div>
        </> : <>
          <div style={{ fontSize: 20, fontWeight: 600, marginBottom: 14 }}>Import settings</div>
          <div style={{ fontSize: 14, lineHeight: '21px' }} data-name="settings-import-summary">
            {count} setting{count === 1 ? '' : 's'}{from ? <> from <b>{from}</b></> : ''}{pending?.exported_at ? `, saved ${new Date(pending.exported_at).toLocaleString()}` : ''}:
            layouts, watchlists, chart settings and templates, favorites and the rest replace the ones here{signedIn ? ' and in the account you\'re signed in to' : ' (in this browser; sign in to keep them in an account)'}.
            {toolCount > 0 && <> Also the styles and templates of {toolCount} drawing tool{toolCount === 1 ? '' : 's'}{signedIn ? '' : " (sign in to bring these: they're kept in the account)"}.</>}
            {' '}Each part is also added to its Template menu, marked Imported, to apply again on its own or rename: the chart settings under Template here, each drawing tool&apos;s style in that tool&apos;s Template menu, indicator templates among Indicator templates. The page reloads to apply them.
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 24 }}>
            <button type="button" onClick={close} disabled={busy} style={{ height: 34, padding: '0 12px', borderRadius: 6, border: `1px solid ${c.text}`, background: 'transparent', color: c.text, fontSize: 15, cursor: 'pointer' }}>Cancel</button>
            <button type="button" onClick={apply} disabled={busy} data-name="settings-import-apply" style={{ height: 34, padding: '0 14px', borderRadius: 6, border: 'none', background: c.text, color: c.panel, fontSize: 15, cursor: busy ? 'default' : 'pointer' }}>{busy ? 'Importing…' : 'Import and reload'}</button>
          </div>
        </>}
      </ImportDialog>}
    </>
  );
}

function ImportDialog({ c, onClose, children }: { c: Colors; onClose: () => void; children: React.ReactNode }) {
  useEscapeClose(onClose);
  return createPortal(
    <div onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }} style={{ position: 'fixed', inset: 0, zIndex: 100003, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.25)' }}>
      <div role="dialog" aria-label="Import settings" data-name="settings-import-dialog" style={{ position: 'relative', width: 460, maxWidth: 'calc(100vw - 32px)', background: c.panel, color: c.text, borderRadius: 8, boxShadow: '0 2px 24px rgba(0,0,0,0.35)', padding: '28px 32px 24px',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif' }}>
        <button type="button" aria-label="close" onClick={onClose} style={{ position: 'absolute', top: 14, right: 14, width: 34, height: 34, border: 'none', background: 'transparent', color: c.text, cursor: 'pointer' }}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M3 3l12 12M15 3L3 15" /></svg>
        </button>
        {children}
      </div>
    </div>, document.body);
}

// Template ▾ : Apply defaults, Save as…, then the saved templates (trash can on hover)
function TemplateMenu({ c, isDark, uid, onDialog }: { c: Colors; isDark: boolean; uid?: string | null; onDialog: (open: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const list = chartTemplates.useValue().list;
  const ref = useRef<HTMLDivElement>(null);
  useEscapeClose(() => setOpen(false), open);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => { document.removeEventListener('mousedown', onDown); };
  }, [open]);
  useEffect(() => { onDialog(saving || !!renaming); }, [saving, renaming]); // eslint-disable-line react-hooks/exhaustive-deps
  const item = (key: string, label: React.ReactNode, onClick: () => void, extra?: React.ReactNode) => (
    <div key={key} role="menuitem" tabIndex={-1} onClick={onClick} className="tv-tmpl-item"
      onMouseEnter={e => { e.currentTarget.style.background = c.hover; e.currentTarget.querySelectorAll<HTMLElement>('[data-trash]').forEach(t => { t.style.visibility = 'visible'; }); }}
      onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.querySelectorAll<HTMLElement>('[data-trash]').forEach(t => { t.style.visibility = 'hidden'; }); }}
      style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 32, padding: '0 8px 0 14px', margin: '0 4px', borderRadius: 6, cursor: 'pointer', whiteSpace: 'nowrap', fontSize: 14 }}>
      <span style={{ flex: 1 }}>{label}</span>{extra}
    </div>
  );
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={e => {
        // opens downward, or upward when the window has no room below
        const r = e.currentTarget.getBoundingClientRect();
        setUp(window.innerHeight - r.bottom < 24 + 32 * (2 + list.length) + 12);
        setOpen(o => !o);
      }}
        style={{ display: 'flex', alignItems: 'center', gap: 6, height: 34, padding: '0 8px 0 12px', borderRadius: 6, border: `1px solid ${open ? 'var(--tv-color-accent)' : c.border}`, background: 'transparent', color: c.text, fontSize: 14, cursor: 'pointer', fontFamily: 'inherit' }}>
        Template {chevron(open, c.text)}
      </button>
      {open && (
        <div role="menu" aria-label="Template" style={{ position: 'absolute', left: 0, ...(up ? { bottom: 'calc(100% + 4px)' } : { top: 'calc(100% + 4px)' }), minWidth: 118, background: c.panel, borderRadius: 6, boxShadow: '0 2px 12px rgba(0,0,0,0.3)', padding: '4px 0', zIndex: 5 }}>
          {item('defaults', 'Apply defaults', () => { applySnapshot(defaultSnapshot(isDark)); setOpen(false); })}
          {item('saveas', 'Save as…', () => { setOpen(false); setSaving(true); })}
          {list.length > 0 && <div style={{ height: 1, background: c.border, margin: '4px 6px' }} />}
          {list.map(t => item(`t:${t.name}`,
            t.settings?.imported
              ? <span style={{ display: 'flex', flexDirection: 'column', padding: '4px 0' }} data-name="template-imported">
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>{t.name}
                    <span style={{ fontSize: 11, lineHeight: '16px', padding: '0 6px', borderRadius: 4, background: c.hover, color: c.muted, border: `1px solid ${c.border}` }}>Imported</span></span>
                  <span style={{ fontSize: 12, color: c.muted }}>{t.settings.imported.from}{t.settings.imported.at ? ` · ${new Date(t.settings.imported.at).toLocaleDateString()}` : ''}</span>
                </span>
              : t.name,
            () => { applyTemplate(t); setOpen(false); },
            <span style={{ display: 'flex' }}>
              <button type="button" data-trash aria-label={`Rename ${t.name}`} title="Rename" onClick={e => { e.stopPropagation(); setOpen(false); setRenaming(t.name); }}
                style={{ visibility: 'hidden', border: 'none', background: 'transparent', color: c.muted, cursor: 'pointer', display: 'flex', padding: 4 }}>
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.2"><path d="M11.5 3.5l3 3L6 15H3v-3l8.5-8.5zM10 5l3 3" /></svg>
              </button>
              <button type="button" data-trash aria-label={`Remove ${t.name}`} title="Remove" onClick={e => { e.stopPropagation(); removeTemplate(t.name, uid); }}
                style={{ visibility: 'hidden', border: 'none', background: 'transparent', color: c.muted, cursor: 'pointer', display: 'flex', padding: 4 }}>
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.2"><path d="M4 5.5h10M7.5 5.5V4h3v1.5M5.5 5.5l.7 9h5.6l.7-9" /></svg>
              </button>
            </span>))}
        </div>
      )}
      {saving && <SaveTemplateDialog c={c} names={list.map(t => t.name)} onClose={() => setSaving(false)} onSave={name => { saveTemplate(name, uid); setSaving(false); }} />}
      {renaming && <SaveTemplateDialog c={c} title="Rename template" initial={renaming} names={list.map(t => t.name).filter(n => n !== renaming)} onClose={() => setRenaming(null)}
        onSave={name => { if (name !== renaming) renameTemplate(renaming, name, uid); setRenaming(null); }} />}
    </div>
  );
}

function SaveTemplateDialog({ c, names, onClose, onSave, title = 'Save template as', initial = '' }: { c: Colors; names: string[]; onClose: () => void; onSave: (name: string) => void; title?: string; initial?: string }) {
  const [name, setName] = useState(initial);
  const [listOpen, setListOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useEscapeClose(onClose);
  useEffect(() => { const t = setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select(); }, 30); return () => clearTimeout(t); }, []);
  const trimmed = name.trim();
  const submit = () => { if (!trimmed) return; if (names.includes(trimmed) && !confirm) { setConfirm(true); return; } onSave(trimmed); };
  return createPortal(
    <div onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }} style={{ position: 'fixed', inset: 0, zIndex: 100003, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div role="dialog" aria-label={title} style={{ position: 'relative', width: 480, maxWidth: 'calc(100vw - 32px)', background: c.panel, color: c.text, borderRadius: 8, boxShadow: '0 2px 24px rgba(0,0,0,0.35)', padding: '30px 40px 28px',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif' }}>
        <button type="button" aria-label="close" onClick={onClose} style={{ position: 'absolute', top: 14, right: 14, width: 34, height: 34, border: 'none', background: 'transparent', color: c.text, cursor: 'pointer' }}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M3 3l12 12M15 3L3 15" /></svg>
        </button>
        <div style={{ fontSize: 20, fontWeight: 600, marginBottom: 18 }}>{title}</div>
        <div style={{ fontSize: 14, color: c.muted, marginBottom: 6 }}>Template name:</div>
        <div style={{ position: 'relative' }}>
          <input ref={inputRef} aria-label="Template name" value={name} onChange={e => { setName(e.target.value); setConfirm(false); }} onKeyDown={e => { if (e.key === 'Enter') submit(); }}
            style={{ width: '100%', boxSizing: 'border-box', height: 34, borderRadius: 6, border: '1px solid var(--tv-color-accent)', padding: '0 34px 0 10px', fontSize: 14, outline: 'none', background: 'transparent', color: c.text }} />
          {names.length > 0 && (
            <button type="button" aria-label="Saved templates" onClick={() => setListOpen(o => !o)} style={{ position: 'absolute', right: 4, top: 4, width: 26, height: 26, border: 'none', background: 'transparent', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              {chevron(listOpen, c.text)}
            </button>
          )}
          {listOpen && (
            <div role="listbox" style={{ position: 'absolute', left: 0, right: 0, top: 38, background: c.panel, borderRadius: 6, boxShadow: '0 2px 12px rgba(0,0,0,0.3)', padding: '4px 0', zIndex: 2, maxHeight: 200, overflowY: 'auto' }}>
              {names.map(n => (
                <div key={n} role="option" aria-selected={n === trimmed} onClick={() => { setName(n); setListOpen(false); setConfirm(false); }}
                  onMouseEnter={e => (e.currentTarget.style.background = c.hover)} onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  style={{ padding: '6px 12px', cursor: 'pointer', fontSize: 14 }}>{n}</div>
              ))}
            </div>
          )}
        </div>
        {confirm && <div style={{ fontSize: 13, color: c.muted, marginTop: 10 }}>Template "{trimmed}" already exists. Do you really want to replace it?</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 24 }}>
          <button type="button" onClick={onClose} style={{ height: 34, padding: '0 12px', borderRadius: 6, border: `1px solid ${c.text}`, background: 'transparent', color: c.text, fontSize: 15, cursor: 'pointer' }}>Cancel</button>
          <button type="button" disabled={!trimmed} onClick={submit} style={{ height: 34, padding: '0 14px', borderRadius: 6, border: 'none', background: trimmed ? c.text : c.disabledBg, color: trimmed ? c.panel : c.muted, fontSize: 15, cursor: trimmed ? 'pointer' : 'default' }}>{confirm ? 'Replace' : title === 'Rename template' ? 'Rename' : 'Save'}</button>
        </div>
      </div>
    </div>, document.body);
}

// The page's components (lib/widgetLayout): untick to remove one from the page, tick to bring it back
function PageComponents({ c }: { c: any }) {
  const lay = widgetLayout.useValue();
  return (
    <div data-name="settings-page-components" style={{ margin: '16px 0 8px' }}>
      <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: '.4px', textTransform: 'uppercase', color: c.muted, marginBottom: 8 }}>Page components</div>
      {REMOVABLE.map(id => {
        const w = WIDGETS.find(x => x.id === id)!;
        return (
          <div key={id} style={{ margin: '6px 0' }}>
            <Check c={c} label={`${w.label} — ${w.hint}`} checked={!lay.removed?.[id]} onChange={v => setWidgetRemoved(id, !v)} />
          </div>
        );
      })}
    </div>
  );
}
