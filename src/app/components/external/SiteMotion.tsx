"use client";

// Scroll-in motion for every site page but the home page (which has its own), as TradingView's pages
// do: each heading, paragraph block, card and section of the page's main content fades and lifts in
// as it's scrolled to, siblings a little after each other; links, buttons and cards lift on hover.
// Mounted once from SiteNav. One IntersectionObserver; only opacity and transform change (no layout,
// light on the PC); content that appears later (a list loading) is picked up too; nothing moves for
// people whose system asks for reduced motion, and nothing is hidden if scripts are slow.
import { useEffect } from "react";

const PICK = [
  "h1", "h2", "h3", "main > section", "main > div > section", "main > article", "section", "details",
  "p", "ul", "ol", "table", "form",
  "[class*='rounded-xl']", "[class*='rounded-2xl']", "[class*='rounded-3xl']",
].map(s => `[data-site-page] ${s}`).join(",");
// (the download page animates itself; the chat box and anything marked data-no-motion stay put)
const SKIP = ".tp-reveal, [data-no-motion], [data-theme], .tv-co-panel-head, nav, footer, [role=dialog], [role=menu]";

const CSS = `
.tp-m { opacity: 0; transform: translate3d(0, 28px, 0); transition: opacity .7s cubic-bezier(.2,.7,.2,1), transform .7s cubic-bezier(.2,.7,.2,1); }
.tp-m.tp-m-in { opacity: 1; transform: none; }
[data-site-page] a[class*='rounded']:not(nav a), [data-site-page] button[class*='rounded']:not(nav button) { transition: transform .2s, filter .2s, box-shadow .2s; }
[data-site-page] a[class*='rounded']:not(nav a):hover, [data-site-page] button[class*='rounded']:not(nav button):hover { transform: translateY(-2px); filter: brightness(1.08); }
@media (prefers-reduced-motion: reduce) { .tp-m, .tp-m.tp-m-in { opacity: 1; transform: none; transition: none; } }
`;

export default function SiteMotion() {
  useEffect(() => {
    if (location.pathname === "/" || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const root = document.querySelector("[data-site-page]");
    if (!root) return;
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);

    const io = new IntersectionObserver(es => {
      // the ones arriving together come in one after another
      let k = 0;
      for (const e of es) {
        if (!e.isIntersecting) continue;
        const el = e.target as HTMLElement;
        el.style.transitionDelay = `${Math.min(k++, 6) * 70}ms`;
        el.classList.add("tp-m-in");
        io.unobserve(el);
        // (the delay is dropped afterwards, so hovers and later changes aren't slowed)
        window.setTimeout(() => { el.style.transitionDelay = ""; }, 1300);
      }
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });

    const seen = new WeakSet<Element>();
    const scan = () => {
      root.querySelectorAll(PICK).forEach(el => {
        if (seen.has(el)) return;
        seen.add(el);
        if (el.closest(SKIP)) return;
        // only the outermost picked element moves (not a card and every line inside it)
        const outer = el.parentElement?.closest(".tp-m");
        if (outer && root.contains(outer)) return;
        el.classList.add("tp-m");
        io.observe(el);
      });
    };
    scan();
    let t = 0;
    const mo = new MutationObserver(() => { window.clearTimeout(t); t = window.setTimeout(scan, 120); });
    mo.observe(root, { childList: true, subtree: true });
    return () => {
      mo.disconnect(); io.disconnect(); window.clearTimeout(t); style.remove();
      root.querySelectorAll(".tp-m").forEach(el => el.classList.remove("tp-m", "tp-m-in"));
    };
  }, []);
  return null;
}
