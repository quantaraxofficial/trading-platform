"use client";

// Moving the buttons of the chart's bars in Redesign layout mode: the left toolbar, the right toolbar,
// the top bar's two halves and the bottom bar's ranges (each marked data-reorder="<bar>"). A button can
// be dragged along its bar to another place, or into another bar.
//
// The bars' own code renders as before: the order is applied with the flex `order` property, and a
// button moved into another bar stays in its own bar's DOM (so its clicks, menus and state work as
// they always did) but is shown fixed over a placeholder of its size in the other bar.
//
// Kept per browser (localStorage): "tv:barOrder:<bar>" the bar's order (button ids), "tv:barOrder:__moved"
// which buttons sit in another bar. A button's id is its home bar and its data-reorder-key, data-name
// or aria-label (separators by their place); ones the saved order doesn't know (new buttons) keep
// their place after the known ones.

const PREFIX = "tv:barOrder:";
const MOVED = `${PREFIX}__moved`;
let editing = false;

type Item = { el: HTMLElement; id: string };

const load = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const movedMap = () => load<Record<string, string>>(MOVED, {});
const bars = () => Array.from(document.querySelectorAll<HTMLElement>("[data-reorder]"));
const barOf = (name: string) => document.querySelector<HTMLElement>(`[data-reorder="${name}"]`);

function ownKey(el: HTMLElement, sepIndex: number | undefined): string {
  const own = el.getAttribute("data-reorder-key") || el.getAttribute("data-name") || el.getAttribute("aria-label");
  if (own) return own;
  const inner = el.querySelector<HTMLElement>("[data-name], [aria-label]");
  const k = inner?.getAttribute("data-name") || inner?.getAttribute("aria-label");
  if (k) return k;
  if (sepIndex !== undefined) return `sep${sepIndex}`;
  return (el.textContent || "").trim().slice(0, 24) || "?";
}

// A bar's own buttons (moved away or not), by id
function homeItems(bar: HTMLElement): Item[] {
  const kids = Array.from(bar.children).filter(c => c instanceof HTMLElement && !c.hasAttribute("data-reorder-ph")) as HTMLElement[];
  let n = 0;
  return kids.filter(c => c.dataset.reorderMoved || getComputedStyle(c).display !== "none").map(el => {
    const sep = /sep/.test(typeof el.className === "string" ? el.className : "") || (!el.textContent && !el.querySelector("button, svg, img"));
    return { el, id: el.dataset.reorderId || (el.dataset.reorderId = `${bar.dataset.reorder}|${ownKey(el, sep ? n++ : undefined)}`) };
  });
}

// What a bar shows, in place order: its own buttons not moved away, and placeholders of buttons moved in
function shown(bar: HTMLElement): Item[] {
  const own = homeItems(bar).filter(i => !i.el.dataset.reorderMoved);
  const ph = Array.from(bar.querySelectorAll<HTMLElement>(":scope > [data-reorder-ph]")).map(el => ({ el, id: el.dataset.reorderPh! }));
  return [...own, ...ph].sort((a, b) => (+(a.el.style.order || 0)) - (+(b.el.style.order || 0)));
}

function findItem(id: string): Item | null {
  const home = barOf(id.split("|")[0]);
  return home ? homeItems(home).find(i => i.id === id) || null : null;
}

// A moved button is shown in its new bar as a live copy inside the placeholder (the bars are separate
// layers: the button itself, still in its own bar, would be drawn under the other bar). The button stays
// invisible over the copy, so its menus open there; the copy's clicks go to the button.
const pathTo = (root: Element, el: Element) => { const p: number[] = []; for (let e: Element | null = el; e && e !== root; e = e.parentElement) p.unshift(Array.prototype.indexOf.call(e.parentElement!.children, e)); return p; };
const atPath = (root: Element, p: number[]) => p.reduce<Element | null>((e, i) => e?.children[i] || null, root);
function position() {
  for (const ph of Array.from(document.querySelectorAll<HTMLElement>("[data-reorder-ph]"))) {
    const it = findItem(ph.dataset.reorderPh!);
    if (!it) continue;
    const html = it.el.innerHTML + it.el.className;
    if (ph.dataset.copyOf !== html) {
      ph.dataset.copyOf = html;
      const copy = it.el.cloneNode(true) as HTMLElement;
      copy.removeAttribute("data-reorder-id"); copy.removeAttribute("data-reorder-moved");
      for (const p of ["position", "left", "top", "width", "height", "margin", "zIndex", "opacity", "pointerEvents", "order"] as const) copy.style[p] = "";
      copy.style.width = "100%"; copy.style.height = "100%";
      copy.addEventListener("click", ev => {
        ev.stopPropagation(); ev.preventDefault();
        const t = atPath(it.el, pathTo(copy, ev.target as Element)) as HTMLElement | null;
        (t?.closest("button") as HTMLElement | null || t || it.el).click();
      });
      ph.replaceChildren(copy);
    }
    const r = ph.getBoundingClientRect();
    Object.assign(it.el.style, { position: "fixed", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: "0", opacity: "0", pointerEvents: "none" });
  }
}

function applyAll() {
  const moved = movedMap();
  // buttons back home (no longer moved): their styles undone, placeholders gone
  for (const bar of bars()) {
    for (const it of homeItems(bar)) {
      const to = moved[it.id];
      if (!to && it.el.dataset.reorderMoved) {
        delete it.el.dataset.reorderMoved;
        for (const p of ["position", "left", "top", "width", "height", "margin", "opacity", "pointerEvents"] as const) it.el.style[p] = "";
      }
      if (to && barOf(to)) {
        if (!it.el.dataset.reorderMoved) {
          const r = it.el.getBoundingClientRect();
          it.el.dataset.reorderW = String(Math.round(r.width) || 32); it.el.dataset.reorderH = String(Math.round(r.height) || 32);
        }
        it.el.dataset.reorderMoved = to;
      }
    }
    for (const ph of Array.from(bar.querySelectorAll<HTMLElement>(":scope > [data-reorder-ph]"))) if (moved[ph.dataset.reorderPh!] !== bar.dataset.reorder) ph.remove();
  }
  // placeholders in the bars buttons were moved to
  for (const [id, to] of Object.entries(moved)) {
    const bar = barOf(to), it = findItem(id);
    if (!bar || !it) continue;
    let ph = bar.querySelector<HTMLElement>(`:scope > [data-reorder-ph="${CSS.escape(id)}"]`);
    if (!ph) {
      ph = document.createElement("div");
      ph.dataset.reorderPh = id;
      ph.style.flex = "none";
      bar.appendChild(ph);
    }
    ph.style.width = `${it.el.dataset.reorderW}px`; ph.style.height = `${it.el.dataset.reorderH}px`;
  }
  // each bar's order
  for (const bar of bars()) {
    const order = load<string[]>(PREFIX + bar.dataset.reorder, []);
    const pos = new Map(order.map((k, i) => [k, i]));
    let last = -1;
    const own = homeItems(bar).filter(i => !i.el.dataset.reorderMoved);
    const ph = Array.from(bar.querySelectorAll<HTMLElement>(":scope > [data-reorder-ph]")).map(el => ({ el, id: el.dataset.reorderPh! }));
    for (const { el, id } of [...own, ...ph]) {
      const p = pos.get(id);
      if (p !== undefined) { last = p; el.style.order = String(p * 2); }
      else el.style.order = order.length ? String(last * 2 + 1) : "";
    }
  }
  position();
}

// ---- dragging (edit mode) ----
let drag: { id: string; bar: HTMLElement; moved: boolean; sx: number; sy: number } | null = null;

function onDown(e: PointerEvent) {
  if (!editing || e.button !== 0) return;
  // (the Redesign editor's boxes may lie over the bars: the button under the pointer, whatever is on top)
  const el = document.elementsFromPoint(e.clientX, e.clientY)
    .find(x => x.parentElement?.classList.contains("tp-reorder-on")) as HTMLElement | undefined;
  if (!el) return;
  const id = el.dataset.reorderId || el.dataset.reorderPh;
  if (!id) return;
  const at = movedMap()[id];
  const bar = (at && barOf(at)) || (el.parentElement as HTMLElement);
  e.preventDefault(); e.stopPropagation();
  drag = { id, bar, moved: false, sx: e.clientX, sy: e.clientY };
  findItem(id)?.el.classList.add("tp-reorder-dragging");
}

function barUnder(x: number, y: number): HTMLElement | null {
  for (const b of bars()) {
    const r = b.getBoundingClientRect(), pad = 14;
    if (x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad) return b;
  }
  return null;
}

function onMove(e: PointerEvent) {
  if (!drag) return;
  if (!drag.moved && Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) < 4) return;
  drag.moved = true;
  // into another bar?
  const over = barUnder(e.clientX, e.clientY);
  if (over && over !== drag.bar) {
    const moved = movedMap(), home = drag.id.split("|")[0];
    if (over.dataset.reorder === home) delete moved[drag.id]; else moved[drag.id] = over.dataset.reorder!;
    localStorage.setItem(MOVED, JSON.stringify(moved));
    drag.bar = over;
    applyAll();
  }
  // its place in the bar: before the first one whose middle the pointer hasn't passed
  const bar = drag.bar, vertical = getComputedStyle(bar).flexDirection.startsWith("column");
  const all = shown(bar), me = all.find(i => i.id === drag!.id);
  if (!me) return;
  const list = all.filter(i => i !== me);
  const at = vertical ? e.clientY : e.clientX;
  let idx = list.findIndex(i => { const r = i.el.getBoundingClientRect(); return at < (vertical ? r.top + r.height / 2 : r.left + r.width / 2); });
  if (idx < 0) idx = list.length;
  [...list.slice(0, idx), me, ...list.slice(idx)].forEach((i, n) => { i.el.style.order = String(n * 2); });
  position();
}

function onUp() {
  if (!drag) return;
  const { id, moved } = drag;
  findItem(id)?.el.classList.remove("tp-reorder-dragging");
  drag = null;
  if (!moved) return;
  for (const bar of bars()) localStorage.setItem(PREFIX + bar.dataset.reorder, JSON.stringify(shown(bar).map(i => i.id)));
  // (the click the release would make isn't a press of that button)
  const stop = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); };
  window.addEventListener("click", stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", stop, true), 0);
}

function stopClicks(e: MouseEvent) {
  if (!editing) return;
  const hit = document.elementsFromPoint(e.clientX, e.clientY).some(x => x.parentElement?.classList.contains("tp-reorder-on"));
  if (hit) { e.stopPropagation(); e.preventDefault(); }
}

let installed = false;
export function installBarReorder() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  (window as any).__barReorder = { setBarReorderEditing, resetBarOrders };   // (for testing from the console)
  const css = document.createElement("style");
  css.textContent = `
    .tp-reorder-on > * { outline: 1px dashed rgba(41,98,255,0.7); outline-offset: -1px; border-radius: 4px; cursor: grab !important; }
    .tp-reorder-on > [data-reorder-ph] { outline-style: dotted; }
    .tp-reorder-on > * * { pointer-events: none !important; }
    .tp-reorder-dragging { opacity: 0.55; background: rgba(41,98,255,0.18) !important; cursor: grabbing !important; }`;
  document.head.appendChild(css);
  applyAll();
  // (bars mount, unmount, re-render and resize: their order and the moved buttons are put back)
  let pending = 0;
  const later = () => {
    if (drag) return;
    clearTimeout(pending);
    pending = window.setTimeout(() => { applyAll(); watch(); if (editing) setBarReorderEditing(true); }, 250);
  };
  const ro = new ResizeObserver(() => position());
  // (a moved button's look changing — active, pressed — refreshes its copy)
  const looks = new MutationObserver(() => { if (!drag) requestAnimationFrame(position); });
  const watched = new WeakSet<Element>();
  const watch = () => bars().forEach(b => {
    ro.observe(b);
    if (!watched.has(b)) { watched.add(b); looks.observe(b, { attributes: true, subtree: true, attributeFilter: ["class", "aria-pressed", "style"] }); }
  });
  watch();
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
  window.addEventListener("resize", () => position());
  window.addEventListener("scroll", () => position(), true);
  window.addEventListener("pointerdown", onDown, true);
  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("click", stopClicks, true);
}

// Redesign layout mode on / off: the bars' buttons become draggable
export function setBarReorderEditing(on: boolean) {
  editing = on;
  bars().forEach(b => b.classList.toggle("tp-reorder-on", on));
}

// Reset (the Redesign editor's Reset): every button back in its own bar, in its own order
export function resetBarOrders() {
  for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i)!; if (k.startsWith(PREFIX)) localStorage.removeItem(k); }
  applyAll();
}

// Put the saved layout back on screen (after the saved orders were changed from outside)
export function reapplyBarOrders() { applyAll(); }
