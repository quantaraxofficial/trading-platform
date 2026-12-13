'use client';
import React, { useState, useEffect } from 'react';
import { useDrawing, useSettingsSession } from '../core/DrawingContext';
import { DualRangeSlider } from './DualRangeSlider';
import { useAuth } from '@/context/AuthContext';
import SaveTemplateModal from '../../SaveTemplateModal';
import { isImported, renameDrawingTemplate } from './drawingTemplates';
import { ColorPickerPopup, stopAll } from './ColorPickerPopup';
import { useEscapeClose } from "../../../lib/useEscapeClose";
import { PaletteInput } from "./PaletteInput";
import { backendFetch, BACKEND_URL } from "@/lib/backend";
import TvSelect from "@/app/components/ui/TvSelect";

interface FibonacciSettingsModalProps {
  onClose: () => void;
  initialPosition?: { x: number, y: number };
}

function CheckBox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div
      onClick={() => onChange(!checked)}
      style={{
        width: '18px', height: '18px', borderRadius: '3px',
        border: checked ? 'none' : '1px solid var(--tv-sub-muted)',
        backgroundColor: checked ? 'var(--tv-sub-text)' : 'var(--tv-sub-bg)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        cursor: 'pointer', flexShrink: 0,
      }}
    >
      {checked && (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="var(--tv-sub-bg)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <polyline points="20 6 9 17 4 12" />
        </svg>
      )}
    </div>
  );
}


function lineDash(style: string) {
  return style === 'dashed' ? '5,4' : style === 'dotted' ? '1,3' : undefined;
}


// Compact icon-preview button + vertical dropdown for line thickness only (no color)
function LineThicknessDropdown({ value, onChange, isOpen, onToggle }: { value: number; onChange: (w: number) => void; isOpen: boolean; onToggle: () => void }) {
  return (
    <div style={{ position: 'relative' }}>
      <div onClick={e => { stopAll(e); onToggle(); }}
        style={{ width: '48px', height: '32px', border: isOpen ? '1px solid var(--tv-color-accent)' : '1px solid var(--tv-sub-border)', borderRadius: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
        <div style={{ width: '24px', height: `${value}px`, backgroundColor: '#131722' }} />
      </div>
      {isOpen && (
        <div onClick={stopAll}
          style={{ position: 'absolute', top: '36px', left: 0, backgroundColor: 'var(--tv-sub-bg)', border: '1px solid var(--tv-sub-border)', borderRadius: '6px', boxShadow: '0 4px 12px rgba(0,0,0,0.15)', zIndex: 100000, padding: '4px', width: '56px' }}>
          {[1, 2, 3, 4].map(w => (
            <div key={w} onClick={() => onChange(w)}
              style={{ height: '28px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '4px', cursor: 'pointer', backgroundColor: value === w ? 'var(--tv-sub-text)' : 'transparent' }}>
              <div style={{ width: '24px', height: `${w}px`, backgroundColor: value === w ? '#ffffff' : 'var(--tv-sub-text)' }} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Compact icon-preview button + vertical dropdown for line style, with text labels
function LineStyleMiniDropdown({ value, onChange, isOpen, onToggle }: { value: string; onChange: (s: string) => void; isOpen: boolean; onToggle: () => void }) {
  const options = [
    { key: 'solid', label: 'Line' },
    { key: 'dashed', label: 'Dashed line' },
    { key: 'dotted', label: 'Dotted line' },
  ];
  return (
    <div style={{ position: 'relative' }}>
      <div onClick={e => { stopAll(e); onToggle(); }}
        style={{ width: '48px', height: '32px', border: isOpen ? '1px solid var(--tv-color-accent)' : '1px solid var(--tv-sub-border)', borderRadius: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
        <svg width="24" height="2" viewBox="0 0 24 2"><line x1="0" y1="1" x2="24" y2="1" stroke="var(--tv-sub-text)" strokeWidth="2" strokeDasharray={lineDash(value)} /></svg>
      </div>
      {isOpen && (
        <div onClick={stopAll}
          style={{ position: 'absolute', top: '36px', left: 0, backgroundColor: 'var(--tv-sub-bg)', border: '1px solid var(--tv-sub-border)', borderRadius: '6px', boxShadow: '0 4px 12px rgba(0,0,0,0.15)', zIndex: 100000, padding: '4px', width: '140px' }}>
          {options.map(opt => (
            <div key={opt.key} onClick={() => onChange(opt.key)}
              style={{
                height: '32px', display: 'flex', alignItems: 'center', gap: '10px', padding: '0 10px',
                borderRadius: '4px', cursor: 'pointer', fontSize: '13px',
                backgroundColor: value === opt.key ? 'var(--tv-sub-text)' : 'transparent', color: value === opt.key ? '#ffffff' : 'var(--tv-sub-text)',
              }}>
              <svg width="20" height="2" viewBox="0 0 20 2" style={{ flexShrink: 0 }}>
                <line x1="0" y1="1" x2="20" y2="1" stroke={value === opt.key ? '#ffffff' : 'var(--tv-sub-text)'} strokeWidth="2" strokeDasharray={lineDash(opt.key)} />
              </svg>
              {opt.label}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Multi-select checkbox dropdown for "Extend lines left" / "Extend lines right"
function ExtendDropdown({ left, right, onChange, isOpen, onToggle }: { left: boolean; right: boolean; onChange: (updates: { extendLeft?: boolean; extendRight?: boolean }) => void; isOpen: boolean; onToggle: () => void }) {
  const label = left && right ? 'Extend lines left, right' : left ? 'Extend lines left' : right ? 'Extend lines right' : "Don't extend";
  return (
    <div style={{ position: 'relative', flex: 1 }}>
      <div onClick={e => { stopAll(e); onToggle(); }}
        style={{
          height: '32px', border: isOpen ? '1px solid var(--tv-color-accent)' : '1px solid var(--tv-sub-border)', borderRadius: '4px',
          padding: '0 8px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', cursor: 'pointer',
        }}>
        <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#787b86" strokeWidth="2" style={{ flexShrink: 0, transform: isOpen ? 'rotate(180deg)' : undefined }}>
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </div>
      {isOpen && (
        <div onClick={stopAll}
          style={{ position: 'absolute', top: '36px', left: 0, right: 0, backgroundColor: 'var(--tv-sub-bg)', border: '1px solid var(--tv-sub-border)', borderRadius: '6px', boxShadow: '0 4px 12px rgba(0,0,0,0.15)', zIndex: 100000, padding: '6px' }}>
          <div onClick={() => onChange({ extendLeft: !left })}
            style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px', borderRadius: '4px', cursor: 'pointer' }}
            onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--tv-sub-hover)'} onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
            <CheckBox checked={left} onChange={() => onChange({ extendLeft: !left })} />
            <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)' }}>Extend lines left</span>
          </div>
          <div onClick={() => onChange({ extendRight: !right })}
            style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px', borderRadius: '4px', cursor: 'pointer' }}
            onMouseEnter={e => e.currentTarget.style.backgroundColor = 'var(--tv-sub-hover)'} onMouseLeave={e => e.currentTarget.style.backgroundColor = 'transparent'}>
            <CheckBox checked={right} onChange={() => onChange({ extendRight: !right })} />
            <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)' }}>Extend lines right</span>
          </div>
        </div>
      )}
    </div>
  );
}

function ColorSwatchButton({ color, size = 28, onClick }: { color: string; size?: number; onClick: () => void }) {
  return (
    <div onClick={e => { stopAll(e); onClick(); }} style={{ position: 'relative', width: `${size}px`, height: `${size}px`, border: '1px solid var(--tv-sub-border)', borderRadius: '4px', padding: '3px', cursor: 'pointer' }}>
      <div style={{ width: '100%', height: '100%', backgroundColor: color, borderRadius: '2px' }} />
    </div>
  );
}

function LocalNumberInput({ value, onChange, style }: { value: string; onChange?: (val: string) => void; style?: React.CSSProperties }) {
  const [localVal, setLocalVal] = useState(value);
  useEffect(() => { setLocalVal(value); }, [value]);
  const handleBlur = () => { if (onChange && localVal !== value) onChange(localVal); };
  const handleKeyDown = (e: React.KeyboardEvent) => { if (e.key === 'Enter') e.currentTarget.blur(); };
  return (
    <input type="text" value={localVal} onChange={(e) => setLocalVal(e.target.value)} onBlur={handleBlur} onKeyDown={handleKeyDown}
      style={{ width: '60px', height: '32px', border: '1px solid var(--tv-sub-border)', borderRadius: '4px', padding: '0 8px', fontSize: '13px', color: 'var(--tv-sub-text)', outline: 'none', ...style }}
    />
  );
}

// TradingView's Fib retracement as it comes: 0 … 4.236 shown, the extension levels hidden, each
// level in its own colour. Left/right column pairs, interleaved so the 2-column grid (row-major)
// lays out as TradingView's dialog does:
//   left  = 0, 0.382, 0.618, 1, 2.618, 4.236, 1.414, 2.414, 3, 3.414, 4.272, 4.618
//   right = 0.236, 0.5, 0.786, 1.618, 3.618, 1.272, 2.272, 2, 3.272, 4, 4.414, 4.764
export const DEFAULT_FIB_LEVELS = [
  { id: '0', enabled: true, value: 0, color: '#787b86' },
  { id: '0.236', enabled: true, value: 0.236, color: '#f23645' },
  { id: '0.382', enabled: true, value: 0.382, color: '#ff9800' },
  { id: '0.5', enabled: true, value: 0.5, color: '#4caf50' },
  { id: '0.618', enabled: true, value: 0.618, color: '#089981' },
  { id: '0.786', enabled: true, value: 0.786, color: '#00bcd4' },
  { id: '1', enabled: true, value: 1, color: '#787b86' },
  { id: '1.618', enabled: true, value: 1.618, color: 'var(--tv-color-accent)' },
  { id: '2.618', enabled: true, value: 2.618, color: '#f23645' },
  { id: '3.618', enabled: true, value: 3.618, color: '#9c27b0' },
  { id: '4.236', enabled: true, value: 4.236, color: '#e91e63' },
  { id: '1.272', enabled: false, value: 1.272, color: '#ff9800' },
  { id: '1.414', enabled: false, value: 1.414, color: '#f23645' },
  { id: '2.272', enabled: false, value: 2.272, color: '#ff9800' },
  { id: '2.414', enabled: false, value: 2.414, color: '#4caf50' },
  { id: '2', enabled: false, value: 2, color: '#089981' },
  { id: '3', enabled: false, value: 3, color: '#00bcd4' },
  { id: '3.272', enabled: false, value: 3.272, color: '#787b86' },
  { id: '3.414', enabled: false, value: 3.414, color: 'var(--tv-color-accent)' },
  { id: '4', enabled: false, value: 4, color: '#f23645' },
  { id: '4.272', enabled: false, value: 4.272, color: '#9c27b0' },
  { id: '4.414', enabled: false, value: 4.414, color: '#e91e63' },
  { id: '4.618', enabled: false, value: 4.618, color: '#ff9800' },
  { id: '4.764', enabled: false, value: 4.764, color: '#089981' },
];

// The whole default style of a new Fib (what "Apply Default Drawing Template" puts back): the
// grey dashed trend line, 1px levels in their own colours with the background between them, and
// "level (price)" labels on the left
export const DEFAULT_FIB_STYLE = {
  fibLevels: DEFAULT_FIB_LEVELS,
  showTrendLine: true, trendLineColor: '#787b86', trendLineStyle: 'dashed' as const, trendLineWidth: 1,
  levelsLineWidth: 1, levelsLineStyle: 'solid' as const, useOneColor: false,
  showBackground: true, backgroundOpacity: 0.2, extendLeft: false, extendRight: false, fibReverse: false,
  fibShowLevels: true, fibLevelFormat: 'Values' as const, fibPrices: true, fibShowText: true,
  fibLabelHAlign: 'Left' as const, fibLabelVAlign: 'Middle' as const,
};

// TradingView's coordinate box: 100x34, selects its text on focus, applies on Enter or on
// leaving the field (a value that isn't a number is dropped)
function CoordInput({ value, onCommit, autoFocus, ariaLabel }: { value: string; onCommit: (t: string) => void; autoFocus?: boolean; ariaLabel: string }) {
  const [text, setText] = useState(value);
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(value); }, [value, focused]);
  return (
    <input
      aria-label={ariaLabel}
      autoFocus={autoFocus}
      value={focused ? text : value}
      onFocus={e => { setText(value); setFocused(true); e.currentTarget.select(); }}
      onChange={e => setText(e.target.value)}
      onBlur={() => { setFocused(false); if (text !== value) onCommit(text); }}
      onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      style={{ width: 100, height: 34, boxSizing: 'border-box', border: `1px solid ${focused ? 'var(--tv-color-accent)' : 'var(--tv-sub-border)'}`, borderRadius: 6, padding: '0 12px', fontSize: 14, color: '#0f0f0f', outline: 'none', background: 'var(--tv-sub-bg)' }}
    />
  );
}

export function FibonacciSettingsModal({ onClose, initialPosition }: FibonacciSettingsModalProps) {
  const cancelEdit = useSettingsSession(onClose);
  useEscapeClose(cancelEdit);
  const { drawings, updateDrawing, selectedShapeId } = useDrawing();
  const drawing = drawings.find((d: any) => d.id === selectedShapeId);

  // Coordinates tab: a point's price, or its bar (the time follows the bar, so the point
  // stays put across timeframe changes)
  const setPoint = (idx: number, field: 'price' | 'bar', text: string) => {
    if (!drawing) return;
    const v = parseFloat(text);
    if (!isFinite(v)) return;
    const pts = drawing.points.map((q: any) => ({ ...q }));
    if (field === 'price') {
      pts[idx].price = v;
    } else {
      const bar = Math.round(v);
      const data: any[] = (window as any).__chartFullData || [];
      const n = data.length;
      const spacing = n > 1 ? (data[n - 1].time - data[0].time) / (n - 1) : 0;
      pts[idx].logical = bar;
      pts[idx].time = bar >= 0 && bar < n ? data[bar].time : n ? (bar < 0 ? data[0].time + bar * spacing : data[n - 1].time + (bar - (n - 1)) * spacing) : pts[idx].time;
    }
    updateDrawing(drawing.id, { points: pts });
  };

  const [position, setPosition] = useState(initialPosition || { 
    x: typeof window !== 'undefined' ? window.innerWidth / 2 - 200 : 0, 
    y: typeof window !== 'undefined' ? window.innerHeight / 2 - 300 : 0 
  });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [activeTab, setActiveTab] = useState('Style');
  const [colorPickerOpen, setColorPickerOpen] = useState('');

  useEffect(() => {
    if (!colorPickerOpen) return;
    const handleClick = () => setColorPickerOpen('');
    document.addEventListener('click', handleClick);
    return () => document.removeEventListener('click', handleClick);
  }, [colorPickerOpen]);

  const { user } = useAuth();
  const [showTemplateDropdown, setShowTemplateDropdown] = useState(false);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [templates, setTemplates] = useState<any[]>([]);

  useEffect(() => {
    if (user && drawing) {
      backendFetch(`${BACKEND_URL}/api/users/templates/${user.uid}/?tool_type=${drawing.type}`)
        .then(res => res.json())
        .then(data => {
          if (Array.isArray(data)) setTemplates(data.filter(t => t.name !== 'default'));
        })
        .catch(e => console.error("Failed to load templates:", e));
    }
  }, [user, drawing]);

  const applyTemplate = (t: any) => {
    if (t.settings && drawing) {
      updateDrawing(drawing.id, t.settings);
    }
    setShowTemplateDropdown(false);
  };
  // Renaming a template in place (the imported ones especially)
  const [renamingId, setRenamingId] = useState<string | number | null>(null);
  const reloadTemplates = () => {
    if (!user || !drawing) return;
    backendFetch(`${BACKEND_URL}/api/users/templates/${user.uid}/?tool_type=${drawing.type}`)
      .then(res => res.json())
      .then(data => { if (Array.isArray(data)) setTemplates(data.filter((t: any) => t.name !== 'default')); })
      .catch(() => {});
  };
  const commitRename = async (t: any, name: string) => {
    setRenamingId(null);
    if (!user || !name.trim() || name.trim() === t.name) return;
    try { await renameDrawingTemplate(user.uid, t, name); } catch (e) { console.error("Failed to rename template:", e); }
    reloadTemplates();
  };

  const [visibility, setVisibility] = useState(drawing?.visibility || {
    ticks: { enabled: true, from: 1, to: 1000 },
    seconds: { enabled: true, from: 1, to: 59 },
    minutes: { enabled: true, from: 1, to: 59 },
    hours: { enabled: true, from: 1, to: 24 },
    days: { enabled: true, from: 1, to: 366 },
    weeks: { enabled: true, from: 1, to: 52 },
    months: { enabled: true, from: 1, to: 12 },
    ranges: { enabled: true }
  });

  const updateVisibility = (key: string, updates: any) => {
    const newVisibility = { ...visibility, [key]: { ...visibility[key], ...updates } };
    setVisibility(newVisibility);
    if (selectedShapeId) updateDrawing(selectedShapeId, { visibility: newVisibility });
  };

  const updateProp = (key: string, val: any) => {
    if (selectedShapeId) updateDrawing(selectedShapeId, { [key]: val });
  };

  useEffect(() => {
    if (drawing?.visibility) setVisibility(drawing.visibility);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedShapeId]);

  // Debug: log position changes
  useEffect(() => {
    console.log(`[FibSettingsModal] Position changed → x: ${position.x}, y: ${position.y}`);
  }, [position]);

  useEffect(() => {
    if (!isDragging) return;
    const onMove = (e: MouseEvent) => {
      setPosition(p => ({ x: p.x + e.clientX - dragStart.x, y: p.y + e.clientY - dragStart.y }));
      setDragStart({ x: e.clientX, y: e.clientY });
    };
    const onUp = () => setIsDragging(false);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
  }, [isDragging, dragStart]);

  if (!drawing) return null;

  const tabs = ['Style', 'Coordinates', 'Visibility'];
  const fibLevels = drawing.fibLevels || DEFAULT_FIB_LEVELS;

  const updateFibLevel = (index: number, updates: any) => {
    const newLevels = [...fibLevels];
    const merged = { ...newLevels[index], ...updates };
    // When value changes, sync the id (used as label text on the chart)
    if ('value' in updates) {
      merged.id = String(updates.value);
    }
    newLevels[index] = merged;
    updateDrawing(drawing.id, { fibLevels: newLevels });
  };

  return (
    <div data-tv-settings-dialog 
      style={{
        position: 'fixed', left: position.x, top: position.y, width: '400px',
        backgroundColor: 'var(--tv-sub-bg)', borderRadius: '8px',
        boxShadow: '0 4px 12px rgba(0,0,0,0.15), 0 0 0 1px rgba(0,0,0,0.05)',
        zIndex: 2000, display: 'flex', flexDirection: 'column',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Trebuchet MS", Roboto, Ubuntu, sans-serif',
        userSelect: 'none',
      }}
      onClick={e => {
        // A click on the color picker popup itself never reaches here — it calls
        // stopAll on its own root first. So any click that DOES reach this handler
        // is inside the modal but outside the picker, which is exactly when an open
        // picker should close. Without this, the modal's own stopAll below silently
        // swallowed those clicks before they could ever reach the picker's separate
        // document-level "click outside" listener, so it looked permanently stuck open.
        if (colorPickerOpen) setColorPickerOpen('');
        stopAll(e);
      }}
      onMouseDown={e => e.stopPropagation()}
      onPointerDown={e => e.stopPropagation()}
    >
      {/* Header */}
      <div 
        onMouseDown={e => { e.stopPropagation(); setIsDragging(true); setDragStart({ x: e.clientX, y: e.clientY }); }}
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', cursor: 'grab' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '18px', fontWeight: 600, color: 'var(--tv-sub-text)' }}>Fib retracement</span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--tv-sub-text)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" />
          </svg>
        </div>
        <button onClick={cancelEdit} style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: '4px', borderRadius: '4px' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', padding: '0 20px', borderBottom: '1px solid var(--tv-sub-border)', gap: '20px' }}>
        {tabs.map(tab => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            style={{ padding: '8px 0', fontSize: '14px', fontWeight: activeTab === tab ? 600 : 400, color: 'var(--tv-sub-text)', background: 'transparent', border: 'none', borderBottom: activeTab === tab ? '2px solid #131722' : '2px solid transparent', cursor: 'pointer' }}
          >{tab}</button>
        ))}
      </div>

      {/* Content */}
      <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px', maxHeight: '500px', overflowY: 'auto' }}>
        {activeTab === 'Style' && (
          <>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <div style={{ width: '120px', display: 'flex', alignItems: 'center' }}>
                <CheckBox checked={!!drawing.showTrendLine} onChange={v => updateProp('showTrendLine', v)} />
                <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)', marginLeft: '8px' }}>Trend line</span>
              </div>
              <div style={{ position: 'relative' }}>
                <div
                  onClick={e => { stopAll(e); setColorPickerOpen(colorPickerOpen === 'trend' ? '' : 'trend'); }}
                  style={{ width: '48px', height: '32px', border: '1px solid var(--tv-sub-border)', borderRadius: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', backgroundColor: '#f8f9fd' }}
                >
                  <svg width="28" height="2" viewBox="0 0 28 2">
                    <line x1="0" y1="1" x2="28" y2="1" stroke={drawing.trendLineColor || '#787b86'} strokeWidth="2"
                      strokeDasharray={(drawing.trendLineStyle || 'dashed') === 'dashed' ? '5,4' : drawing.trendLineStyle === 'dotted' ? '1,3' : undefined} />
                  </svg>
                </div>
                {colorPickerOpen === 'trend' && (
                  <ColorPickerPopup
                    colorStr={drawing.trendLineColor || '#787b86'}
                    onChange={c => updateProp('trendLineColor', c)}
                    onClose={() => setColorPickerOpen('')}
                    thickness={drawing.trendLineWidth || 1}
                    onThicknessChange={w => updateProp('trendLineWidth', w)}
                    lineStyle={drawing.trendLineStyle ? drawing.trendLineStyle[0].toUpperCase() + drawing.trendLineStyle.slice(1) : 'Dashed'}
                    onLineStyleChange={s => updateProp('trendLineStyle', s.toLowerCase())}
                    style={{ top: '38px', left: 0 }}
                  />
                )}
              </div>
            </div>

            {/* Levels line */}
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <div style={{ width: '120px' }}>
                <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)' }}>Levels line</span>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <LineStyleMiniDropdown
                  value={drawing.levelsLineStyle || 'solid'}
                  onChange={s => { updateProp('levelsLineStyle', s); setColorPickerOpen(''); }}
                  isOpen={colorPickerOpen === 'levels-style'}
                  onToggle={() => setColorPickerOpen(colorPickerOpen === 'levels-style' ? '' : 'levels-style')}
                />
                <LineThicknessDropdown
                  value={drawing.levelsLineWidth || 1}
                  onChange={w => { updateProp('levelsLineWidth', w); setColorPickerOpen(''); }}
                  isOpen={colorPickerOpen === 'levels-width'}
                  onToggle={() => setColorPickerOpen(colorPickerOpen === 'levels-width' ? '' : 'levels-width')}
                />
              </div>
            </div>

            {/* Extend */}
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <div style={{ width: '120px' }}>
                <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)' }}>Extend</span>
              </div>
              <ExtendDropdown
                left={!!drawing.extendLeft}
                right={!!drawing.extendRight}
                onChange={updates => updateDrawing(drawing.id, updates)}
                isOpen={colorPickerOpen === 'extend'}
                onToggle={() => setColorPickerOpen(colorPickerOpen === 'extend' ? '' : 'extend')}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: '16px', rowGap: '12px' }}>
              {fibLevels.map((lvl: any, i: number) => {
                const pickerId = `level-${i}`;
                return (
                  <div key={lvl.id} style={{ display: 'flex', alignItems: 'center', opacity: lvl.enabled ? 1 : 0.4 }}>
                    <CheckBox checked={lvl.enabled} onChange={v => updateFibLevel(i, { enabled: v })} />
                    <LocalNumberInput value={lvl.value.toString()} onChange={v => updateFibLevel(i, { value: parseFloat(v) || 0 })} style={{ width: '72px', marginLeft: '8px', marginRight: '8px' }} />
                    <div style={{ position: 'relative', pointerEvents: lvl.enabled ? 'auto' : 'none' }}>
                      <ColorSwatchButton color={lvl.color} onClick={() => setColorPickerOpen(colorPickerOpen === pickerId ? '' : pickerId)} />
                      {colorPickerOpen === pickerId && (
                        <ColorPickerPopup
                          colorStr={lvl.color}
                          onChange={c => updateFibLevel(i, { color: c })}
                          onClose={() => setColorPickerOpen('')}
                          style={i % 2 === 0 ? { top: '34px', left: 0 } : { top: '34px', right: 0 }}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Separator */}
            <div style={{ height: '1px', backgroundColor: 'var(--tv-sub-border)', margin: '8px 0' }} />

            {/* Use one color */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)' }}>Use one color</span>
              <div style={{ position: 'relative', width: '32px', height: '32px', border: '1px solid var(--tv-sub-border)', borderRadius: '4px', overflow: 'hidden' }}>
                <div style={{ width: '100%', height: '100%', background: `linear-gradient(135deg, ${drawing.fibOneColor || '#ef5350'} 50%, ${drawing.fibOneColorAlt || '#26a69a'} 50%)` }} />
                <PaletteInput value={drawing.fibOneColor || '#ef5350'} onChange={e => updateProp('fibOneColor', e.target.value)} style={{ position: 'absolute', inset: 0, opacity: 0, cursor: 'pointer' }} />
              </div>
            </div>

            {/* Background */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <CheckBox checked={drawing.showBackground !== false} onChange={v => updateProp('showBackground', v)} />
              <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)', width: '80px' }}>Background</span>
              <div style={{ flex: 1, position: 'relative', height: '8px', borderRadius: '4px', background: 'linear-gradient(to right, transparent, var(--tv-color-accent-soft))', cursor: 'pointer' }}>
                <input type="range" min="0" max="100" value={Math.round((drawing.backgroundOpacity ?? 0.2) * 100)}
                  onChange={e => updateProp('backgroundOpacity', parseInt(e.target.value) / 100)}
                  style={{ position: 'absolute', inset: 0, width: '100%', opacity: 0, cursor: 'pointer', margin: 0 }}
                />
                <div style={{
                  position: 'absolute', top: '50%', transform: 'translateY(-50%)',
                  left: `${Math.round((drawing.backgroundOpacity ?? 0.2) * 100)}%`, width: '14px', height: '14px',
                  borderRadius: '50%', backgroundColor: 'var(--tv-sub-bg)', border: '2px solid var(--tv-color-accent-soft)',
                  pointerEvents: 'none', marginLeft: '-7px'
                }} />
              </div>
            </div>

            {/* Reverse */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <CheckBox checked={!!drawing.fibReverse} onChange={v => updateProp('fibReverse', v)} />
              <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)' }}>Reverse</span>
            </div>

            {/* Prices */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <CheckBox checked={drawing.fibPrices !== false} onChange={v => updateProp('fibPrices', v)} />
              <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)' }}>Prices</span>
            </div>

            {/* Levels */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <CheckBox checked={drawing.fibShowLevels !== false} onChange={v => updateProp('fibShowLevels', v)} />
              <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)', width: '80px' }}>Levels</span>
              <TvSelect value={drawing.fibLevelFormat || 'Values'} onChange={e => updateProp('fibLevelFormat', e.target.value)}
                style={{ height: '32px', border: '1px solid var(--tv-sub-border)', borderRadius: '4px', padding: '0 8px', fontSize: '13px', color: 'var(--tv-sub-text)', background: 'var(--tv-sub-bg)', cursor: 'pointer', minWidth: '100px' }}>
                <option value="Values">Values</option>
                <option value="Percent">Percent</option>
                <option value="Values & Percent">Values & Percent</option>
              </TvSelect>
            </div>

            {/* Labels */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)', width: '96px' }}>Labels</span>
              <TvSelect value={drawing.fibLabelHAlign || 'Left'} onChange={e => updateProp('fibLabelHAlign', e.target.value)}
                style={{ height: '32px', border: '1px solid var(--tv-sub-border)', borderRadius: '4px', padding: '0 8px', fontSize: '13px', color: 'var(--tv-sub-text)', background: 'var(--tv-sub-bg)', cursor: 'pointer', flex: 1 }}>
                <option value="Left">Left</option>
                <option value="Center">Center</option>
                <option value="Right">Right</option>
              </TvSelect>
              <TvSelect value={drawing.fibLabelVAlign || 'Middle'} onChange={e => updateProp('fibLabelVAlign', e.target.value)}
                style={{ height: '32px', border: '1px solid var(--tv-sub-border)', borderRadius: '4px', padding: '0 8px', fontSize: '13px', color: 'var(--tv-sub-text)', background: 'var(--tv-sub-bg)', cursor: 'pointer', flex: 1 }}>
                <option value="Top">Top</option>
                <option value="Middle">Middle</option>
                <option value="Bottom">Bottom</option>
              </TvSelect>
            </div>

            {/* Text */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <CheckBox checked={drawing.fibShowText !== false} onChange={v => updateProp('fibShowText', v)} />
              <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)', width: '80px' }}>Text</span>
              <TvSelect value={drawing.fibTextHAlign || 'Center'} onChange={e => updateProp('fibTextHAlign', e.target.value)}
                style={{ height: '32px', border: '1px solid var(--tv-sub-border)', borderRadius: '4px', padding: '0 8px', fontSize: '13px', color: 'var(--tv-sub-text)', background: 'var(--tv-sub-bg)', cursor: 'pointer', flex: 1 }}>
                <option value="Left">Left</option>
                <option value="Center">Center</option>
                <option value="Right">Right</option>
              </TvSelect>
              <TvSelect value={drawing.fibTextVAlign || 'Middle'} onChange={e => updateProp('fibTextVAlign', e.target.value)}
                style={{ height: '32px', border: '1px solid var(--tv-sub-border)', borderRadius: '4px', padding: '0 8px', fontSize: '13px', color: 'var(--tv-sub-text)', background: 'var(--tv-sub-bg)', cursor: 'pointer', flex: 1 }}>
                <option value="Top">Top</option>
                <option value="Middle">Middle</option>
                <option value="Bottom">Bottom</option>
              </TvSelect>
            </div>

            {/* Font size */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)', width: '96px' }}>Font size</span>
              <TvSelect value={drawing.fibFontSize || 11} onChange={e => updateProp('fibFontSize', parseInt(e.target.value))}
                style={{ height: '32px', border: '1px solid var(--tv-sub-border)', borderRadius: '4px', padding: '0 8px', fontSize: '13px', color: 'var(--tv-sub-text)', background: 'var(--tv-sub-bg)', cursor: 'pointer', minWidth: '80px' }}>
                {[8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32].map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </TvSelect>
            </div>

            {/* Fib levels based on log scale */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <CheckBox checked={!!drawing.fibLogScale} onChange={v => updateProp('fibLogScale', v)} />
              <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)' }}>Fib levels based on log scale</span>
            </div>
          </>
        )}

        {activeTab === 'Coordinates' && drawing && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, padding: '4px 0' }}>
            {drawing.points.map((p: any, idx: number) => (
              <div key={idx} style={{ display: 'flex', alignItems: 'center' }}>
                <span style={{ width: 110, fontSize: 14, color: 'var(--tv-sub-text)' }}>#{idx + 1} (price, bar)</span>
                <CoordInput ariaLabel={`Point ${idx + 1} price`} autoFocus={idx === 0}
                  value={p.price.toFixed((window as any).__pricePrecision ?? 2)}
                  onCommit={t => setPoint(idx, 'price', t)} />
                <span style={{ width: 9 }} />
                <CoordInput ariaLabel={`Point ${idx + 1} bar`} value={String(Math.round(p.logical))} onCommit={t => setPoint(idx, 'bar', t)} />
              </div>
            ))}
          </div>
        )}

        {activeTab === 'Visibility' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <CheckBox checked={!!visibility.ticks?.enabled} onChange={(v) => updateVisibility('ticks', { enabled: v })} />
              <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)', marginLeft: '8px' }}>Ticks</span>
            </div>
            
            {[
              { id: 'seconds', label: 'Seconds', min: 1, max: 59 },
              { id: 'minutes', label: 'Minutes', min: 1, max: 59 },
              { id: 'hours', label: 'Hours', min: 1, max: 24 },
              { id: 'days', label: 'Days', min: 1, max: 366 },
              { id: 'weeks', label: 'Weeks', min: 1, max: 52 },
              { id: 'months', label: 'Months', min: 1, max: 12 },
            ].map(row => (
              <div key={row.id} style={{ display: 'flex', alignItems: 'center', opacity: !!visibility[row.id]?.enabled ? 1 : 0.4, pointerEvents: !!visibility[row.id]?.enabled ? 'auto' : 'none' }}>
                <div style={{ width: '100px', display: 'flex', alignItems: 'center' }}>
                  <CheckBox checked={!!visibility[row.id]?.enabled} onChange={(v) => updateVisibility(row.id, { enabled: v })} />
                  <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)', marginLeft: '8px' }}>{row.label}</span>
                </div>
                
                <div style={{ display: 'flex', gap: '12px', flex: 1, alignItems: 'center' }}>
                  <LocalNumberInput 
                    value={(visibility[row.id]?.from || row.min).toString()} 
                    onChange={(v) => updateVisibility(row.id, { from: parseInt(v) || row.min })}
                    style={{ width: '60px' }} 
                  />
                  <DualRangeSlider 
                    min={row.min} max={row.max} 
                    from={visibility[row.id]?.from || row.min} to={visibility[row.id]?.to || row.max} 
                    onChange={(from, to) => updateVisibility(row.id, { from, to })} 
                  />
                  <LocalNumberInput 
                    value={(visibility[row.id]?.to || row.max).toString()} 
                    onChange={(v) => updateVisibility(row.id, { to: parseInt(v) || row.max })}
                    style={{ width: '60px' }} 
                  />
                </div>
              </div>
            ))}
            
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <CheckBox checked={!!visibility.ranges?.enabled} onChange={(v) => updateVisibility('ranges', { enabled: v })} />
              <span style={{ fontSize: '13px', color: 'var(--tv-sub-text)', marginLeft: '8px' }}>Ranges</span>
            </div>
          </div>
        )}
      </div>

      {/* Footer */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderTop: '1px solid var(--tv-sub-border)' }}>
        <div style={{ position: 'relative' }}>
          <div 
            onClick={() => setShowTemplateDropdown(!showTemplateDropdown)}
            style={{ height: '34px', border: '1px solid var(--tv-sub-border)', borderRadius: '4px', display: 'flex', alignItems: 'center', padding: '0 12px', gap: '6px', fontSize: '13px', color: 'var(--tv-sub-text)', cursor: 'pointer' }}>
            Template <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><polyline points="6 9 12 15 18 9"/></svg>
          </div>
          {showTemplateDropdown && (
            <div style={{
              position: 'absolute', bottom: '100%', left: 0, marginBottom: '4px',
              backgroundColor: 'var(--tv-sub-bg)', border: `1px solid var(--tv-sub-border)`, borderRadius: '6px',
              boxShadow: '0 4px 12px rgba(0,0,0,0.15)', minWidth: '240px', overflow: 'hidden',
              display: 'flex', flexDirection: 'column', zIndex: 100001
            }}>
              <button onClick={() => { setShowTemplateDropdown(false); setShowSaveModal(true); }} style={{ padding: '10px 16px', background: 'transparent', border: 'none', color: 'var(--tv-sub-text)', cursor: 'pointer', textAlign: 'left', fontSize: '14px' }} onMouseEnter={(e) => e.currentTarget.style.background = 'var(--tv-sub-hover)'} onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}>
                Save As...
              </button>
              <button onClick={() => { updateDrawing(drawing.id, DEFAULT_FIB_STYLE as any); setShowTemplateDropdown(false); }} style={{ padding: '10px 16px', background: 'transparent', border: 'none', color: 'var(--tv-sub-text)', cursor: 'pointer', textAlign: 'left', fontSize: '14px' }} onMouseEnter={(e) => e.currentTarget.style.background = 'var(--tv-sub-hover)'} onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}>
                Apply Default Drawing Template
              </button>
              {templates.length > 0 && <div style={{ height: '1px', backgroundColor: 'var(--tv-sub-border)', margin: '4px 0' }} />}
              {templates.map(t => (
                <div key={t.id} data-name="drawing-template-row" style={{ display: 'flex', alignItems: 'center', paddingRight: 6 }}>
                  {renamingId === t.id ? (
                  <input autoFocus defaultValue={t.name} aria-label="Template name" data-name="template-rename-input"
                    onKeyDown={e => {
                      e.stopPropagation();
                      if (e.key === 'Enter') commitRename(t, (e.target as HTMLInputElement).value);
                      else if (e.key === 'Escape') { e.preventDefault(); setRenamingId(null); }
                    }}
                    onBlur={e => commitRename(t, e.target.value)}
                    style={{ flex: 1, margin: '4px 8px 4px 12px', height: 30, padding: '0 8px', fontSize: 14, borderRadius: 4, border: '1px solid var(--tv-color-accent)', outline: 'none', background: 'transparent', color: 'var(--tv-sub-text)' }} />
                ) : (
                  <button onClick={() => applyTemplate(t)} style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', background: 'transparent', border: 'none', color: 'var(--tv-sub-text)', cursor: 'pointer', textAlign: 'left', fontSize: '14px', minWidth: 0 }} onMouseEnter={(e) => e.currentTarget.style.background = 'var(--tv-sub-hover)'} onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.name}</span>
                    {isImported(t) && <span style={{ fontSize: 11, lineHeight: '16px', padding: '0 6px', borderRadius: 4, border: '1px solid var(--tv-sub-border)', color: 'var(--tv-sub-muted, #787b86)', flexShrink: 0 }}>Imported</span>}
                  </button>)}
                  <button onClick={e => { e.stopPropagation(); setRenamingId(t.id); }} title="Rename template" aria-label={`Rename ${t.name}`}
                    style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--tv-sub-muted)', padding: 4, display: 'flex' }}>
                    <svg width="14" height="14" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.4"><path d="M11.5 3.5l3 3L6 15H3v-3l8.5-8.5zM10 5l3 3" /></svg>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button onClick={cancelEdit} style={{ padding: '0 16px', height: '34px', background: 'var(--tv-sub-bg)', border: '1px solid #131722', borderRadius: '4px', fontSize: '14px', fontWeight: 500, cursor: 'pointer' }}>Cancel</button>
          <button onClick={onClose} style={{ padding: '0 24px', height: '34px', background: 'var(--tv-sub-text)', border: 'none', borderRadius: '4px', color: 'var(--tv-sub-bg)', fontSize: '14px', fontWeight: 500, cursor: 'pointer' }}>Ok</button>
        </div>
      </div>
      
      {showSaveModal && (
        <SaveTemplateModal 
          onClose={(saved) => {
            setShowSaveModal(false);
            if (saved && user && drawing) {
              backendFetch(`${BACKEND_URL}/api/users/templates/${user.uid}/?tool_type=${drawing.type}`)
                .then(res => res.json())
                .then(data => { if (Array.isArray(data)) setTemplates(data.filter((t: any) => t.name !== 'default')); });
            }
          }}
          settingsToSave={(() => {
             const s = { ...drawing };
             delete s.id; delete s.type; delete s.points; delete s.visible; delete s.locked;
             return s;
          })()}
        />
      )}
    </div>
  );
}
