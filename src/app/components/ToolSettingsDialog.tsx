"use client";

// Left toolbar → Tool settings (the gear at its foot): every left-toolbar tool's settings in one
// place. Drawing tools: the style new drawings get (the same "default" their own settings' Template →
// Save as default writes, synced to the account). Cursors: styles TradingView doesn't have
// (lib/pointerStyle): the Cross's size and colour, the Dot's, the Arrow's look, the Demonstration
// spot and its Alt + drag highlighter, the Eraser's size.

import React, { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useEscapeClose } from "../lib/useEscapeClose";
import { useDrawing, type DrawingType, type BaseDrawing } from "./drawing/core/DrawingContext";
import { DRAWING_TOOLS } from "./drawing/toolCatalog";
import { PaletteInput } from "./drawing/ui/PaletteInput";
// the palette button draws nothing itself: a swatch of the colour
function Swatch(props: React.ComponentProps<typeof PaletteInput>) {
  return <PaletteInput {...props} style={{ width: 28, height: 28, borderRadius: 4, border: "1px solid var(--tv-border, #d1d4dc)", background: props.value || "#000000", cursor: "pointer" }} />;
}
import TvSelect from "./ui/TvSelect";
import { pointerStyle, POINTER_DEFAULTS, type PointerStyle } from "../lib/pointerStyle";

const CURSORS: DrawingType[] = ["cross", "dot", "arrow_cursor", "demonstration", "eraser"] as DrawingType[];

// The groups of the left toolbar, by the tools' types
function groupOf(type: string): string {
  if (CURSORS.includes(type as DrawingType)) return "Cursors";
  if (/fib|gann|pitch/.test(type)) return "Fibonacci and Gann";
  if (/pattern|elliott|head_and/.test(type)) return "Patterns";
  if (/position|forecast|range|measure|vwap|profile|projection|bars_pattern|ghost|cycl|sine/.test(type)) return "Forecasting and measurement";
  if (/line|ray|angle/.test(type)) return "Lines";
  if (/text|note|callout|comment|price_label|flag|sign|balloon/.test(type)) return "Text and notes";
  return "Shapes and brushes";
}
const GROUPS = ["Cursors", "Lines", "Fibonacci and Gann", "Patterns", "Forecasting and measurement", "Shapes and brushes", "Text and notes"];

const S = {
  label: { fontSize: 13, color: "var(--tv-color-text)", flex: "0 0 150px" } as React.CSSProperties,
  row: { display: "flex", alignItems: "center", gap: 12, minHeight: 36 } as React.CSSProperties,
  input: { height: 30, padding: "0 8px", borderRadius: 6, border: "1px solid var(--tv-color-border)", background: "var(--tv-color-pane-bg)", color: "var(--tv-color-text)", fontSize: 13, width: 80 } as React.CSSProperties,
  btn: { height: 30, padding: "0 12px", borderRadius: 6, border: "1px solid var(--tv-color-border)", background: "transparent", color: "var(--tv-color-text)", fontSize: 13, cursor: "pointer" } as React.CSSProperties,
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <label style={S.row}><span style={S.label}>{label}</span>{children}</label>;
}
function Num({ value, min, max, step = 1, onChange, suffix }: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void; suffix?: string }) {
  return <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
    <input type="number" style={S.input} value={value} min={min} max={max} step={step}
      onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(Math.max(min, Math.min(max, v))); }} />
    {suffix && <span style={{ fontSize: 12, color: "var(--tv-color-text-muted)" }}>{suffix}</span>}
  </span>;
}

function CursorSettings({ type }: { type: DrawingType }) {
  const p = pointerStyle.useValue();
  const set = (patch: Partial<PointerStyle>) => pointerStyle.set(patch);
  const pct = (v: number) => Math.round(v * 100);
  const keys: (keyof PointerStyle)[] = type === "cross" ? ["crossSize", "crossColor"] : type === "dot" ? ["dotSize", "dotColor"]
    : type === "arrow_cursor" ? ["arrowStyle", "arrowImage", "arrowSize", "arrowHotspot"] : type === "eraser" ? ["eraserSize"]
    : ["demoColor", "demoSize", "demoOpacity", "demoLines", "inkColor", "inkWidth", "inkOpacity", "inkSeconds"];
  const reset = () => set(Object.fromEntries(keys.map(k => [k, POINTER_DEFAULTS[k]])) as Partial<PointerStyle>);
  return <div data-name="tool-settings-cursor">
    {type === "cross" && <>
      <Row label="Pointer size"><Num value={p.crossSize} min={11} max={61} step={2} onChange={v => set({ crossSize: v })} suffix="px" /></Row>
      <Row label="Pointer colour"><Swatch value={p.crossColor || "#000000"} onChange={e => set({ crossColor: e.target.value })} aria-label="Cross pointer colour" /></Row>
      <p style={{ fontSize: 12, color: "var(--tv-color-text-muted)" }}>The crosshair lines&apos; colour, width and style are in Settings → Canvas → Crosshair.</p>
    </>}
    {type === "dot" && <>
      <Row label="Dot size"><Num value={p.dotSize} min={2} max={20} onChange={v => set({ dotSize: v })} suffix="px" /></Row>
      <Row label="Dot colour"><Swatch value={p.dotColor || "#131722"} onChange={e => set({ dotColor: e.target.value })} aria-label="Dot colour" /></Row>
    </>}
    {type === "arrow_cursor" && <Row label="Pointer">
      <TvSelect value={p.arrowStyle} onChange={e => set({ arrowStyle: e.target.value as PointerStyle["arrowStyle"] })} aria-label="Arrow pointer">
        <option value="arrow">Arrow</option><option value="large">Large arrow</option><option value="hand">Hand</option><option value="custom">Custom image</option>
      </TvSelect></Row>}
    {type === "arrow_cursor" && p.arrowStyle === "custom" && <CustomCursor p={p} set={set} />}
    {type === "eraser" && <Row label="Pointer size">
      <TvSelect value={p.eraserSize} onChange={e => set({ eraserSize: e.target.value as PointerStyle["eraserSize"] })} aria-label="Eraser size">
        <option value="normal">Normal</option><option value="large">Large</option>
      </TvSelect></Row>}
    {type === "demonstration" && <>
      <div style={{ fontWeight: 600, fontSize: 13, margin: "4px 0 6px" }}>Spot</div>
      <Row label="Colour"><Swatch value={p.demoColor} onChange={e => set({ demoColor: e.target.value })} aria-label="Spot colour" /></Row>
      <Row label="Size"><Num value={p.demoSize} min={12} max={76} step={2} onChange={v => set({ demoSize: v })} suffix="px" /></Row>
      <Row label="Strength"><Num value={pct(p.demoOpacity)} min={5} max={90} step={5} onChange={v => set({ demoOpacity: v / 100 })} suffix="%" /></Row>
      <label style={S.row}><input type="checkbox" checked={p.demoLines} onChange={e => set({ demoLines: e.target.checked })} /><span style={{ fontSize: 13 }}>Crosshair lines through the spot</span></label>
      <div style={{ fontWeight: 600, fontSize: 13, margin: "12px 0 6px" }}>Highlighter (hold Alt and drag)</div>
      <Row label="Colour"><Swatch value={p.inkColor} onChange={e => set({ inkColor: e.target.value })} aria-label="Highlighter colour" /></Row>
      <Row label="Strength"><Num value={pct(p.inkOpacity)} min={5} max={90} step={5} onChange={v => set({ inkOpacity: v / 100 })} suffix="%" /></Row>
      <Row label="Fades away over"><Num value={p.inkSeconds} min={1} max={30} onChange={v => set({ inkSeconds: v })} suffix="seconds" /></Row>
    </>}
    <button type="button" style={{ ...S.btn, marginTop: 12 }} onClick={reset} data-name="tool-settings-reset">Reset to the default</button>
  </div>;
}

function DrawingSettings({ type }: { type: DrawingType }) {
  const { defaultSettings, updateDefaultSettings } = useDrawing();
  const d = (defaultSettings[type] || {}) as Partial<BaseDrawing>;
  const set = (patch: Partial<BaseDrawing>) => updateDefaultSettings(type, patch);
  const reset = () => window.dispatchEvent(new CustomEvent("tv:set-tool-defaults", { detail: { defaults: { [type]: null }, replace: true } }));
  return <div data-name="tool-settings-drawing">
    <p style={{ fontSize: 12, color: "var(--tv-color-text-muted)", margin: "0 0 10px" }}>New drawings with this tool start with this style (as its settings&apos; Template → Save as default). Drawings already on the chart don&apos;t change.</p>
    <Row label="Line colour"><Swatch value={d.stroke || "#2962FF"} onChange={e => set({ stroke: e.target.value })} aria-label="Line colour" /></Row>
    <Row label="Line width"><TvSelect value={String(d.strokeWidth ?? 2)} onChange={e => set({ strokeWidth: Number(e.target.value) })} aria-label="Line width">
      {[1, 2, 3, 4].map(w => <option key={w} value={w}>{w}px</option>)}</TvSelect></Row>
    <Row label="Line style"><TvSelect value={d.lineStyle || "solid"} onChange={e => set({ lineStyle: e.target.value as BaseDrawing["lineStyle"] })} aria-label="Line style">
      <option value="solid">Solid</option><option value="dashed">Dashed</option><option value="dotted">Dotted</option></TvSelect></Row>
    <Row label="Background"><Swatch value={d.backgroundColor || "#2962FF"} onChange={e => set({ backgroundColor: e.target.value })} aria-label="Background colour" />
      <Num value={Math.round((d.backgroundOpacity ?? 0.2) * 100)} min={0} max={100} step={5} onChange={v => set({ backgroundOpacity: v / 100 })} suffix="% strong" /></Row>
    <Row label="Text colour"><Swatch value={d.textColor || "#2962FF"} onChange={e => set({ textColor: e.target.value })} aria-label="Text colour" /></Row>
    <Row label="Text size"><Num value={d.fontSize ?? 14} min={8} max={60} onChange={v => set({ fontSize: v })} suffix="px" /></Row>
    <button type="button" style={{ ...S.btn, marginTop: 12 }} onClick={reset} data-name="tool-settings-reset">Reset to the tool&apos;s own style</button>
  </div>;
}

export default function ToolSettingsDialog({ onClose, initial }: { onClose: () => void; initial?: string }) {
  useEscapeClose(onClose);
  const tools = useMemo(() => DRAWING_TOOLS.filter(t => t.type !== "magic"), []);
  const [sel, setSel] = useState<string>(initial && tools.some(t => t.type === initial) ? initial : "cross");
  const [q, setQ] = useState("");
  const shown = tools.filter(t => !q.trim() || t.label.toLowerCase().includes(q.trim().toLowerCase()));
  const cur = tools.find(t => t.type === sel)!;
  return createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 10050, background: "rgba(0,0,0,.45)", display: "flex", alignItems: "center", justifyContent: "center" }}
      onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="Tool settings" data-name="tool-settings-dialog"
        style={{ width: 720, maxWidth: "calc(100vw - 24px)", height: 560, maxHeight: "calc(100vh - 24px)", display: "flex", flexDirection: "column", background: "var(--tv-color-pane-bg)", color: "var(--tv-color-text)", borderRadius: 8, boxShadow: "0 8px 32px rgba(0,0,0,.3)", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", padding: "14px 18px", borderBottom: "1px solid var(--tv-color-border)" }}>
          <b style={{ fontSize: 18, flex: 1 }}>Tool settings</b>
          <button type="button" aria-label="Close" onClick={onClose} style={{ background: "none", border: "none", color: "inherit", cursor: "pointer" }}><X size={20} /></button>
        </div>
        <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
          <div style={{ width: 240, borderRight: "1px solid var(--tv-color-border)", display: "flex", flexDirection: "column", minHeight: 0 }}>
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search tools" aria-label="Search tools" style={{ ...S.input, width: "auto", margin: 10 }} />
            <div style={{ overflowY: "auto", flex: 1, paddingBottom: 8 }}>
              {GROUPS.map(g => {
                const list = shown.filter(t => groupOf(t.type) === g);
                if (!list.length) return null;
                return <div key={g}>
                  <div style={{ fontSize: 11, fontWeight: 600, textTransform: "uppercase", letterSpacing: ".5px", color: "var(--tv-color-text-muted)", padding: "10px 14px 4px" }}>{g}</div>
                  {list.map(t => (
                    <button key={t.type} type="button" onClick={() => setSel(t.type)} data-name={`tool-settings-${t.type}`}
                      style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "4px 14px", border: "none", cursor: "pointer", textAlign: "left", fontSize: 13, color: "inherit",
                        background: sel === t.type ? "var(--tv-color-accent-bg, rgba(41,98,255,.15))" : "transparent" }}>
                      <span style={{ width: 28, height: 28, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{t.icon()}</span>{t.label}
                    </button>
                  ))}
                </div>;
              })}
            </div>
          </div>
          <div style={{ flex: 1, minWidth: 0, overflowY: "auto", padding: "16px 20px" }}>
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 12 }}>{cur.label}</div>
            {CURSORS.includes(cur.type) ? <CursorSettings type={cur.type} /> : <DrawingSettings type={cur.type} />}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

// Arrow → Custom image: a picture of yours as the pointer. It's drawn at cursor size here (a PNG kept in
// this browser), so a big photo costs nothing on every move.
function cursorImage(file: File, size: number): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) { reject(new Error("Choose an image (PNG, JPG, GIF, SVG or WebP)")); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(size / img.naturalWidth, size / img.naturalHeight);
      const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
      const c = document.createElement("canvas"); c.width = w; c.height = h;
      const g = c.getContext("2d")!; g.imageSmoothingQuality = "high"; g.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url); resolve(c.toDataURL("image/png"));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That image couldn't be read")); };
    img.src = url;
  });
}

function CustomCursor({ p, set }: { p: PointerStyle; set: (v: Partial<PointerStyle>) => void }) {
  const [err, setErr] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const load = (f: File | null, size = p.arrowSize) => {
    if (!f) return;
    setErr(""); setFile(f);
    cursorImage(f, size).then(arrowImage => set({ arrowImage, arrowSize: size })).catch(e => setErr(e.message));
  };
  return <>
    <Row label="Image">
      <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
        {p.arrowImage
          ? <img src={p.arrowImage} alt="Your pointer" style={{ width: p.arrowSize, height: p.arrowSize, objectFit: "contain", border: "1px dashed var(--tv-border, #d1d4dc)", borderRadius: 4 }} />
          : <span style={{ fontSize: 12, opacity: 0.7 }}>None yet</span>}
        <label style={{ padding: "5px 12px", border: "1px solid var(--tv-border, #d1d4dc)", borderRadius: 6, cursor: "pointer", fontSize: 13 }}>
          Upload…
          <input type="file" accept="image/*" data-testid="cursor-image-upload" style={{ display: "none" }} onChange={e => load(e.target.files?.[0] ?? null)} />
        </label>
        {p.arrowImage && <button type="button" onClick={() => set({ arrowImage: "" })} style={{ padding: "5px 10px", border: "1px solid var(--tv-border, #d1d4dc)", borderRadius: 6, background: "transparent", color: "inherit", cursor: "pointer", fontSize: 13 }}>Remove</button>}
      </span>
    </Row>
    <Row label="Size">
      <TvSelect value={String(p.arrowSize)} aria-label="Custom pointer size" onChange={e => {
        const size = Number(e.target.value);
        if (file) load(file, size); else set({ arrowSize: size });
      }}>
        <option value="24">Small (24 px)</option><option value="32">Normal (32 px)</option><option value="48">Large (48 px)</option><option value="64">Huge (64 px)</option>
      </TvSelect>
    </Row>
    <Row label="Clicks at">
      <TvSelect value={p.arrowHotspot} aria-label="Where the custom pointer clicks" onChange={e => set({ arrowHotspot: e.target.value as PointerStyle["arrowHotspot"] })}>
        <option value="tip">Top-left corner (like an arrow)</option><option value="centre">The middle</option>
      </TvSelect>
    </Row>
    {err && <div role="alert" style={{ color: "#F23645", fontSize: 12, marginTop: 4 }}>{err}</div>}
    {!p.arrowImage && !err && <div style={{ fontSize: 12, opacity: 0.7, marginTop: 4 }}>Until you upload one, the normal arrow shows.</div>}
  </>;
}
