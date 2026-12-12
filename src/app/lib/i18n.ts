"use client";

// The site in other languages (account menu → Language; premium with the extras). The page is written
// in English; in another language the interface's text is swapped for its translation as it shows,
// and kept translated as the page changes (a MutationObserver). Translations come from our backend
// (core/translate.py: Google Cloud Translation, each string translated once and kept), and are kept in
// this browser too, so a page seen before is translated at once.
//
// Left in English: what people type (inputs, text areas, editable text), code, the chart's own canvas,
// anything marked data-no-translate, and text that's only symbols / numbers / prices (XAUUSD, 3,731.80).
// aria-labels stay English (the app finds its own buttons by them); placeholders and tooltips change.
import { BACKEND_URL, sessionKey } from "@/lib/backend";

export const LANGUAGES: { code: string; name: string }[] = [
  { code: "en", name: "English" },
  { code: "hi", name: "हिन्दी" },
  { code: "de", name: "Deutsch" },
  { code: "fr", name: "Français" },
  { code: "es", name: "Español" },
  { code: "it", name: "Italiano" },
  { code: "pl", name: "Polski" },
  { code: "tr", name: "Türkçe" },
  { code: "ru", name: "Русский" },
  { code: "pt", name: "Português" },
  { code: "id", name: "Bahasa Indonesia" },
  { code: "ms", name: "Bahasa Melayu" },
  { code: "th", name: "ภาษาไทย" },
  { code: "vi", name: "Tiếng Việt" },
  { code: "ja", name: "日本語" },
  { code: "ko", name: "한국어" },
  { code: "zh-CN", name: "简体中文" },
  { code: "zh-TW", name: "繁體中文" },
  { code: "ar", name: "العربية" },
  { code: "he", name: "עברית" },
];

const KEY = "tv:lang";
export const currentLanguage = () => { try { return localStorage.getItem(KEY) || "en"; } catch { return "en"; } };
// A new language: the page reloads in it (as TradingView's), so nothing half-translated stays
export function setLanguage(code: string) {
  try { if (code === "en") localStorage.removeItem(KEY); else localStorage.setItem(KEY, code); } catch { /* storage off */ }
  window.location.reload();
}

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "OPTION", "CODE", "PRE", "CANVAS", "SVG", "KBD"]);
const LETTERS = new RegExp("\\p{L}{2,}", "u");
const ONLY_SYMBOLS = new RegExp("^[\\p{Lu}\\d\\s/.:_\\-+%$€£¥₹#@&|·•,()\\[\\]]+$", "u");   // tickers, prices, codes
const STORE_MAX = 6000;

// (attributes only: isContentEditable would make the browser work out styles on every text change)
const skipCache = new WeakMap<Element, boolean>();
function skipped(el: Element | null): boolean {
  if (!el) return false;
  const known = skipCache.get(el);
  if (known !== undefined) return known;
  const v = SKIP_TAGS.has(el.tagName.toUpperCase()) || el.hasAttribute("data-no-translate")
    || (el.hasAttribute("contenteditable") && el.getAttribute("contenteditable") !== "false") || skipped(el.parentElement);
  skipCache.set(el, v);
  return v;
}
const wanted = (s: string) => { const t = s.trim(); return t.length >= 2 && t.length <= 500 && LETTERS.test(t) && !ONLY_SYMBOLS.test(t); };

export function startTranslator(lang: string, uid: string): () => void {
  const storeKey = `tv:i18n:${lang}`;
  const dict = new Map<string, string>();
  try { for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem(storeKey) || "{}") as Record<string, string>)) dict.set(k, v); } catch { /* none yet */ }
  document.documentElement.lang = lang;

  const shown = new WeakMap<Node, string>();          // what we last put in a text node (React may replace it)
  const shownAttr = new WeakMap<Element, Record<string, string>>();
  const waiting = new Map<string, Set<() => void>>();   // English → what to do when it's translated
  const asked = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let failed = 0;

  const save = () => {
    try {
      const entries = Array.from(dict.entries()).slice(-STORE_MAX);
      localStorage.setItem(storeKey, JSON.stringify(Object.fromEntries(entries)));
    } catch { /* full: kept for this visit only */ }
  };
  const flush = async () => {
    timer = undefined;
    const batch = Array.from(waiting.keys()).filter(t => !asked.has(t)).slice(0, 200);
    if (!batch.length || stopped) return;
    batch.forEach(t => asked.add(t));
    try {
      const r = await fetch(`${BACKEND_URL}/api/users/translate/${encodeURIComponent(uid)}/?session_key=${encodeURIComponent(sessionKey())}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang, texts: batch }),
      });
      const d = await r.json().catch(() => ({}));
      for (const [src, out] of Object.entries((d.translations || {}) as Record<string, string>)) {
        dict.set(src, out);
        waiting.get(src)?.forEach(f => f());
        waiting.delete(src);
      }
      save();
      if (!r.ok) failed++;
    } catch { failed++; }
    // what didn't come back stays English; the rest of the queue goes next (not after repeated failures)
    batch.forEach(t => { if (!dict.has(t)) waiting.delete(t); });
    if (waiting.size && failed < 3) timer = setTimeout(flush, 50);
  };
  const want = (src: string, apply: () => void) => {
    const set = waiting.get(src) ?? new Set();
    set.add(apply); waiting.set(src, set);
    if (!timer) timer = setTimeout(flush, 120);
  };

  const doText = (n: Text) => {
    const now = n.data;
    if (shown.get(n) === now || !wanted(now) || skipped(n.parentElement)) return;
    const src = now.trim();
    const put = () => {
      const out = dict.get(src);
      if (out === undefined || n.data !== now) return;   // (changed meanwhile: it'll come round again)
      const t = now.replace(src, out);
      shown.set(n, t); n.data = t;
    };
    if (dict.has(src)) put(); else if (!asked.has(src)) want(src, put);
  };
  const doAttrs = (el: Element) => {
    for (const a of ["placeholder", "title"]) {
      const now = el.getAttribute(a);
      if (!now || shownAttr.get(el)?.[a] === now || !wanted(now)) continue;
      const src = now.trim();
      const put = () => {
        const out = dict.get(src);
        if (out === undefined || el.getAttribute(a) !== now) return;
        shownAttr.set(el, { ...(shownAttr.get(el) || {}), [a]: out });
        el.setAttribute(a, out);
      };
      if (dict.has(src)) put(); else if (!asked.has(src)) want(src, put);
    }
  };
  const walk = (root: Node) => {
    if (root.nodeType === Node.TEXT_NODE) { doText(root as Text); return; }
    if (root.nodeType !== Node.ELEMENT_NODE || skipped(root as Element)) return;
    doAttrs(root as Element);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode: n => (n.nodeType === Node.ELEMENT_NODE && SKIP_TAGS.has((n as Element).tagName.toUpperCase()) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (n.nodeType === Node.TEXT_NODE) doText(n as Text); else doAttrs(n as Element);
    }
  };

  // Changes are gathered and handled once a frame (a live price ticking many times a second costs
  // one quick check each: numbers are passed over at once)
  let pending: Node[] = [];
  let frame = 0;
  const run = () => { frame = 0; const list = pending; pending = []; for (const n of list) if (n.isConnected) walk(n); };
  const obs = new MutationObserver(muts => {
    for (const m of muts) {
      // (a ticking price is passed over here, before any other work)
      if (m.type === "characterData") { const d = (m.target as Text).data; if (shown.get(m.target) !== d && wanted(d)) pending.push(m.target); }
      else if (m.type === "attributes") pending.push(m.target);
      else m.addedNodes.forEach(n => pending.push(n));
    }
    if (pending.length && !frame) frame = requestAnimationFrame(run);
  });
  walk(document.body);
  obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["placeholder", "title"] });
  return () => { stopped = true; obs.disconnect(); if (timer) clearTimeout(timer); if (frame) cancelAnimationFrame(frame); };
}
