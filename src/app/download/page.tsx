import { Metadata } from 'next';
import SiteNav from '../components/external/SiteNav';
import SiteFooter from '../components/external/SiteFooter';
import Reveal from './Reveal';

// VelorisCharts Desktop: where people get the app (laid out like TradingView's /desktop/ page: a hero
// with the downloads and the app rising into view, then what the app adds, each section sliding in as
// it's scrolled to, then "on any device"). The installers and their auto-update files are served from
// /desktop/ (deploy/data/caddy/Caddyfile, files in /srv/desktop).

export const metadata: Metadata = {
  title: 'VelorisCharts Desktop',
  description: 'VelorisCharts for Windows and Linux: chart tabs in the title bar, several windows across your monitors, your workspace restored as you left it, and automatic updates.',
  alternates: { canonical: '/download' },
};

const INSTALLER = '/desktop/TradePilot-Setup.exe';
const APPIMAGE = '/desktop/TradePilot.AppImage';
const DEB = '/desktop/tradepilot.deb';
const APK = '/desktop/TradePilot.apk';
// The Android app is built (public/desktop/TradePilot.apk) but not offered yet: true shows its
// download and install notes
const SHOW_ANDROID = false;
const grad = { background: 'linear-gradient(90deg, var(--tv-color-accent-soft), #e4e4e7, var(--tv-color-accent-soft))', backgroundSize: '200% auto', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', animation: 'tp-shine 6s linear infinite' } as const;

const WinIcon = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden><path d="M1 3.2 8.2 2.2v7.1H1V3.2Zm8.1-1.1L19 .7v8.6H9.1V2.1ZM1 10.4h7.2v7.1L1 16.5v-6.1Zm8.1 0H19V19l-9.9-1.4v-7.2Z" /></svg>
);
const LinuxIcon = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden><path d="M10 1.5c-2 0-3.2 1.7-3.2 4 0 1.3.3 2.1-.4 3.3-.9 1.4-2.6 3.5-2.6 5.9 0 .7.2 1.2.5 1.6-.7.4-1.3.9-1.1 1.6.3.9 2 .6 3.4 1 1.1.3 1.8.6 2.4.1.4.2.7.2 1 .2s.6 0 1-.2c.6.5 1.3.2 2.4-.1 1.4-.4 3.1-.1 3.4-1 .2-.7-.4-1.2-1.1-1.6.3-.4.5-.9.5-1.6 0-2.4-1.7-4.5-2.6-5.9-.7-1.2-.4-2-.4-3.3 0-2.3-1.2-4-3.2-4Zm-1.3 3.3c.4 0 .7.5.7 1.1s-.3 1-.7 1-.7-.4-.7-1 .3-1.1.7-1.1Zm2.6 0c.4 0 .7.5.7 1.1s-.3 1-.7 1-.7-.4-.7-1 .3-1.1.7-1.1ZM10 7.6c.8 0 1.8.5 1.8.9 0 .3-1 1-1.8 1s-1.8-.7-1.8-1c0-.4 1-.9 1.8-.9Z" /></svg>
);
const AndroidIcon = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden><path d="M5.5 7.5h9v7.2c0 .6-.4 1-1 1h-.8v2.3a1 1 0 1 1-2 0v-2.3H9.3v2.3a1 1 0 1 1-2 0v-2.3h-.8c-.6 0-1-.4-1-1V7.5Zm-2 0a1 1 0 0 1 1 1v4a1 1 0 1 1-2 0v-4a1 1 0 0 1 1-1Zm13 0a1 1 0 0 1 1 1v4a1 1 0 1 1-2 0v-4a1 1 0 0 1 1-1ZM5.6 6.7C5.9 4.6 7.8 3 10 3s4.1 1.6 4.4 3.7H5.6Z" /></svg>
);

// A candle chart drawn in SVG, its line drawing itself in (the hero's app window and the feature art)
function MiniChart({ seed = 1, color = '#22c55e', h = 150 }: { seed?: number; color?: string; h?: number }) {
  const n = 34;
  let p = 60;
  const bars = Array.from({ length: n }, (_, i) => {
    const o = p;
    p += Math.sin(i * 0.55 + seed) * 6 + Math.cos(i * 1.3 * seed) * 4 + (seed === 1 ? -0.9 : 0.7);
    const c = p;
    return { o, c, hi: Math.min(o, c) - 3 - ((i * 7 * seed) % 5), lo: Math.max(o, c) + 3 + ((i * 5) % 4) };
  });
  const all = bars.flatMap(b => [b.hi, b.lo]);
  const mn = Math.min(...all), mx = Math.max(...all);
  const y = (v: number) => 8 + ((v - mn) / (mx - mn || 1)) * (h - 16);
  const w = 320 / n;
  const line = bars.map((b, i) => `${(i + 0.5) * w},${y((b.o + b.c) / 2)}`).join(' ');
  return (
    <svg viewBox={`0 0 320 ${h}`} width="100%" height="100%" preserveAspectRatio="none" aria-hidden>
      {bars.map((b, i) => {
        const up = b.c < b.o;
        const col = up ? '#22c55e' : '#ef4444';
        return (
          <g key={i} className="tp-candle" style={{ animationDelay: `${300 + i * 35}ms` }}>
            <line x1={(i + 0.5) * w} x2={(i + 0.5) * w} y1={y(b.hi)} y2={y(b.lo)} stroke={col} strokeWidth="1" />
            <rect x={i * w + w * 0.2} width={w * 0.6} y={y(Math.min(b.o, b.c))} height={Math.max(1.5, Math.abs(y(b.o) - y(b.c)))} fill={col} rx="0.6" />
          </g>
        );
      })}
      <polyline className="tp-draw" points={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" pathLength={1} />
    </svg>
  );
}

const FEATURES: { title: string; body: string; tag: string; art: React.ReactNode }[] = [
  {
    tag: 'Tabs',
    title: 'Chart tabs in the title bar',
    body: 'Every chart is a tab showing its symbol, price and change. Drag tabs to reorder them, Ctrl+1…9 to jump, Ctrl+T for a new one, Ctrl+Shift+T to bring back the one you just closed.',
    art: (
      <div className="tp-float flex gap-1.5 p-2 rounded-xl" style={{ background: '#131722', border: '1px solid #2a2e39', boxShadow: '0 20px 50px rgba(0,0,0,.45)' }}>
        {[['XAU/USD', '+0.42%', '#22c55e'], ['EUR/USD', '−0.18%', '#ef4444'], ['BTCUSDT', '+1.95%', '#22c55e']].map(([s, c, col], i) => (
          <div key={s} className="tp-tab flex items-center gap-2 px-3 py-1.5 rounded-md text-xs" style={{ background: i === 0 ? '#2a2e39' : 'transparent', color: '#d1d4dc', animationDelay: `${i * 160}ms` }}>
            <b>{s}</b><span style={{ color: col }}>{c}</span>
          </div>
        ))}
        <div className="px-2 py-1.5 text-xs" style={{ color: '#787b86' }}>+</div>
      </div>
    ),
  },
  {
    tag: 'Monitors',
    title: 'Native multi-monitor workspaces',
    body: 'Open as many windows as you have screens, move a tab into its own window, and spread your charts across monitors without browser limits.',
    art: (
      <div className="flex gap-4 items-end">
        {[1, 2].map(n => (
          <div key={n} className="tp-float rounded-lg overflow-hidden" style={{ width: 170, height: 110, background: '#131722', border: '1px solid #2a2e39', padding: 8, animationDelay: `${n * 700}ms`, boxShadow: '0 20px 50px rgba(0,0,0,.45)' }}>
            <MiniChart seed={n} color={n === 1 ? 'var(--tv-color-accent-soft)' : '#e4e4e7'} h={94} />
          </div>
        ))}
      </div>
    ),
  },
  {
    tag: 'Workspace',
    title: 'Your workspace, restored',
    body: 'Tabs and windows come back exactly where they were, at the same size and place. Start with Windows if you like, and open tradepilot:// links straight in the app.',
    art: (
      <div className="relative flex items-center justify-center" style={{ width: 150, height: 150 }}>
        <div className="tp-spin absolute inset-0 rounded-full" style={{ border: '2px dashed rgba(180, 180, 190,.45)' }} />
        <div className="tp-pulse absolute rounded-full" style={{ inset: 28, background: 'radial-gradient(circle, rgba(180, 180, 190,.35), transparent 70%)' }} />
        <div className="text-5xl" aria-hidden>↺</div>
      </div>
    ),
  },
  {
    tag: 'Speed',
    title: 'Light on your PC, always up to date',
    body: 'Charts in background tabs are throttled so many charts stay light. New versions download and install themselves; the voice assistant, alerts and notifications work as on the site.',
    art: (
      <div className="w-56 space-y-3">
        {[['CPU', 18], ['Memory', 34], ['Update', 100]].map(([k, v], i) => (
          <div key={k as string}>
            <div className="flex justify-between text-xs text-slate-400 mb-1"><span>{k}</span><span>{k === 'Update' ? 'up to date' : `${v}%`}</span></div>
            <div className="h-2 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,.08)' }}>
              <div className="tp-bar h-full rounded-full" style={{ width: `${v}%`, background: 'linear-gradient(90deg,var(--tv-color-accent),#e4e4e7)', animationDelay: `${300 + i * 200}ms` }} />
            </div>
          </div>
        ))}
      </div>
    ),
  },
];

const btnPrimary = 'tp-btn inline-flex items-center gap-2.5 px-7 py-3.5 rounded-xl font-semibold text-white';
const btnLight = 'tp-btn inline-flex items-center gap-2.5 px-7 py-3.5 rounded-xl font-semibold';
const btnGhost = 'tp-btn inline-flex items-center gap-2 px-7 py-3.5 rounded-xl font-semibold text-slate-200';

export default function DownloadPage() {
  return (
    <div data-site-page className="min-h-screen relative text-white" style={{ backgroundColor: '#0b1020', overflow: 'clip', fontFamily: 'Inter, sans-serif' }}>
      <style>{CSS}</style>
      {/* drifting glows behind everything */}
      <div className="tp-glow" style={{ top: '-12%', left: '-8%', background: 'color-mix(in srgb, var(--tv-color-accent) 35%, transparent)' }} />
      <div className="tp-glow" style={{ top: '28%', right: '-12%', background: 'rgba(180,180,190, 0.25)', animationDelay: '-6s' }} />
      <div className="tp-glow" style={{ top: '70%', left: '20%', background: 'rgba(180,180,190, 0.18)', animationDelay: '-12s' }} />
      <div className="tp-grid" aria-hidden />
      <SiteNav />

      <header className="relative mx-auto max-w-5xl px-6 pt-28 pb-10 text-center" style={{ zIndex: 10 }}>
        <Reveal><span className="inline-block text-xs font-semibold tracking-widest uppercase px-3 py-1 rounded-full mb-6" style={{ color: 'var(--tv-color-accent-soft)', background: 'color-mix(in srgb, var(--tv-color-accent) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--tv-color-accent) 35%, transparent)' }}>Windows · Linux</span></Reveal>
        <Reveal delay={80}><h1 className="text-5xl sm:text-7xl font-extrabold tracking-tight">VelorisCharts <span style={grad}>Desktop</span></h1></Reveal>
        <Reveal delay={180}><p className="mt-6 text-lg sm:text-xl text-slate-300 max-w-2xl mx-auto">Everything you use on the site, in its own fast app: chart tabs, several windows across your monitors, and your workspace just as you left it.</p></Reveal>
        <Reveal delay={280}>
          <div className="mt-10 flex flex-wrap gap-3 justify-center">
            <a href={INSTALLER} download data-name="download-windows" className={btnPrimary} style={{ background: 'var(--tv-color-accent)', boxShadow: '0 10px 30px rgba(180,180,190,.4)' }}><WinIcon /> Download for Windows</a>
            <a href={APPIMAGE} download data-name="download-linux" className={btnLight} style={{ background: '#fff', color: '#111113' }}><LinuxIcon /> Download for Linux</a>
            {SHOW_ANDROID && <a href={APK} download data-name="download-android" className={btnLight} style={{ background: '#fff', color: '#111113' }}><AndroidIcon /> Android</a>}
            <a href="/chart" className={btnGhost} style={{ border: '1px solid rgba(255,255,255,.18)' }}>Launch in browser</a>
          </div>
          <p className="relative z-10 mt-4 inline-block rounded-md bg-black/70 px-3 py-1 text-sm text-slate-400">Windows 10 or 11, 64-bit · Linux 64-bit (AppImage, or <a href={DEB} download className="underline hover:text-white">.deb for Ubuntu / Debian</a>) · macOS coming later</p>
        </Reveal>

        {/* the app, rising into view: a window with tabs and a chart drawing itself */}
        <Reveal delay={380} from="zoom" className="mt-16">
          <div className="tp-window mx-auto rounded-2xl overflow-hidden text-left" style={{ maxWidth: 880, background: '#131722', border: '1px solid #2a2e39', boxShadow: '0 40px 120px rgba(40,40,45,.45), 0 0 0 1px rgba(255,255,255,.03)' }}>
            <div className="flex items-center gap-2 px-3 py-2" style={{ background: '#0f131c', borderBottom: '1px solid #2a2e39' }}>
              <span className="w-3 h-3 rounded-full" style={{ background: '#ef4444' }} /><span className="w-3 h-3 rounded-full" style={{ background: '#f59e0b' }} /><span className="w-3 h-3 rounded-full" style={{ background: '#22c55e' }} />
              {[['XAU/USD', '+0.42%', '#22c55e'], ['BTCUSDT', '+1.95%', '#22c55e'], ['EUR/USD', '−0.18%', '#ef4444']].map(([s, c, col], i) => (
                <div key={s} className="tp-tab ml-2 flex items-center gap-2 px-3 py-1 rounded-md text-xs" style={{ background: i === 0 ? '#2a2e39' : 'transparent', color: '#d1d4dc', animationDelay: `${700 + i * 150}ms` }}>
                  <b>{s}</b><span style={{ color: col }}>{c}</span>
                </div>
              ))}
            </div>
            <div className="flex">
              <div className="hidden sm:flex flex-col gap-3 p-3" style={{ borderRight: '1px solid #2a2e39' }}>
                {Array.from({ length: 7 }, (_, i) => <span key={i} className="w-5 h-5 rounded" style={{ background: 'rgba(255,255,255,.07)' }} />)}
              </div>
              <div className="flex-1 p-4" style={{ height: 300 }}><MiniChart seed={1} color="var(--tv-color-accent-soft)" h={270} /></div>
            </div>
          </div>
        </Reveal>
      </header>

      <main className="relative mx-auto max-w-5xl px-6 pb-24 pt-10 space-y-8" style={{ zIndex: 10 }}>
        {FEATURES.map((f, i) => (
          <Reveal key={f.title} from={i % 2 ? 'right' : 'left'}>
            <section className={`tp-card flex flex-col ${i % 2 ? 'md:flex-row-reverse' : 'md:flex-row'} items-center gap-10 p-10 rounded-3xl`}>
              <div className="flex-1">
                <div className="text-xs font-semibold tracking-widest uppercase mb-3" style={{ color: 'var(--tv-color-accent-soft)' }}>{f.tag}</div>
                <h2 className="text-2xl sm:text-3xl font-bold">{f.title}</h2>
                <p className="mt-4 text-slate-300 leading-relaxed">{f.body}</p>
              </div>
              <div className="flex-1 flex justify-center">{f.art}</div>
            </section>
          </Reveal>
        ))}

        <section className="text-center pt-16">
          <Reveal><h2 className="text-4xl font-bold">On <span style={grad}>any device</span></h2></Reveal>
          <Reveal delay={120}><p className="mt-4 text-slate-300 max-w-xl mx-auto">Your layouts, watchlists, drawings and settings follow your account: the desktop app, the site and your phone show the same charts.</p></Reveal>
          <Reveal delay={240}>
            <div className="mt-9 flex flex-wrap gap-3 justify-center">
              <a href={INSTALLER} download className={btnLight} style={{ background: '#fff', color: '#111113' }}><WinIcon /> Windows</a>
              <a href={APPIMAGE} download className={btnLight} style={{ background: '#fff', color: '#111113' }}><LinuxIcon /> Linux</a>
              {SHOW_ANDROID
                ? <a href={APK} download data-name="download-android" className={btnLight} style={{ background: '#fff', color: '#111113' }}><AndroidIcon /> Android</a>
                : <a href="/m" className={btnGhost} style={{ border: '1px solid rgba(255,255,255,.18)' }}>Phone</a>}
              <a href="/chart" className={btnGhost} style={{ border: '1px solid rgba(255,255,255,.18)' }}>Browser</a>
            </div>
          </Reveal>
        </section>

        <Reveal>
          <section className="tp-card mx-auto max-w-3xl mt-16 p-8 rounded-3xl text-sm text-slate-400 space-y-2">
            <h3 className="text-base font-semibold text-slate-200">Installing on Windows</h3>
            <p>Run <b>VelorisCharts-Setup.exe</b>: it installs for your Windows user in a few seconds (no admin rights) and opens the app, with a desktop and Start menu shortcut.</p>
            <p>Windows SmartScreen may say it doesn&apos;t recognise the app while our installer isn&apos;t code-signed yet: choose <b>More info → Run anyway</b>.</p>
            <p>Uninstall it any time from Settings → Apps.</p>
            {SHOW_ANDROID && <>
              <h3 className="text-base font-semibold text-slate-200 pt-4">Android</h3>
              <p>Open <b>VelorisCharts.apk</b> on your phone and allow installing from your browser when Android asks (it isn&apos;t on Google Play yet). It connects to VelorisCharts online: sign in with your email and password.</p>
            </>}
            <h3 className="text-base font-semibold text-slate-200 pt-4">Linux</h3>
            <p><b>AppImage</b> (any distribution): make it runnable — right-click → Properties → Allow executing as program, or <code>chmod +x VelorisCharts.AppImage</code> — then open it. It updates itself. Some distributions need <code>libfuse2</code> first (<code>sudo apt install libfuse2</code>).</p>
            <p><b>.deb</b> (Ubuntu, Debian, Mint): <code>sudo apt install ./tradepilot.deb</code>, then open VelorisCharts from your apps.</p>
          </section>
        </Reveal>
      </main>
      <SiteFooter />
    </div>
  );
}

// The page's motion: compositor-only (opacity / transform), so it stays light; none for reduced motion
const CSS = `
.tp-reveal { opacity: 0; transition: opacity .8s cubic-bezier(.2,.7,.2,1), transform .8s cubic-bezier(.2,.7,.2,1); will-change: opacity, transform; }
.tp-from-up { transform: translate3d(0, 36px, 0); }
.tp-from-left { transform: translate3d(-48px, 0, 0); }
.tp-from-right { transform: translate3d(48px, 0, 0); }
.tp-from-zoom { transform: translate3d(0, 60px, 0) scale(.94); }
.tp-reveal.tp-shown { opacity: 1; transform: none; }
.tp-shown .tp-draw { animation: tp-draw 2.2s ease-out .4s both; }
.tp-draw { stroke-dasharray: 1; stroke-dashoffset: 1; }
.tp-shown .tp-candle { animation: tp-candle .5s ease-out both; }
.tp-candle { transform-box: fill-box; transform-origin: center bottom; }
.tp-shown .tp-tab { animation: tp-tab .5s ease-out both; }
.tp-shown .tp-bar { animation: tp-bar 1.4s cubic-bezier(.2,.7,.2,1) both; transform-origin: left; }
.tp-float { animation: tp-float 6s ease-in-out infinite; }
.tp-spin { animation: tp-spin 14s linear infinite; }
.tp-pulse { animation: tp-pulse 3s ease-in-out infinite; }
.tp-glow { position: absolute; width: 42%; height: 42%; filter: blur(120px); border-radius: 50%; pointer-events: none; animation: tp-drift 18s ease-in-out infinite; }
.tp-grid { position: absolute; inset: 0; pointer-events: none; background-image: linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px); background-size: 56px 56px; mask-image: radial-gradient(ellipse at 50% 0%, #000 20%, transparent 70%); -webkit-mask-image: radial-gradient(ellipse at 50% 0%, #000 20%, transparent 70%); }
.tp-card { background: linear-gradient(180deg, rgba(30,41,59,.6), rgba(30,41,59,.35)); border: 1px solid rgba(255,255,255,.07); transition: border-color .3s, transform .3s, box-shadow .3s; }
.tp-card:hover { border-color: rgba(180, 180, 190,.35); transform: translateY(-4px); box-shadow: 0 24px 60px rgba(40,40,45,.25); }
.tp-btn { transition: transform .2s, box-shadow .2s, filter .2s; }
.tp-btn:hover { transform: translateY(-2px); filter: brightness(1.08); }
.tp-window { transition: transform .6s; }
@keyframes tp-draw { to { stroke-dashoffset: 0; } }
@keyframes tp-candle { from { opacity: 0; transform: scaleY(.2); } to { opacity: 1; transform: none; } }
@keyframes tp-tab { from { opacity: 0; transform: translate3d(0, -8px, 0); } to { opacity: 1; transform: none; } }
@keyframes tp-bar { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes tp-float { 0%, 100% { transform: translate3d(0, 0, 0); } 50% { transform: translate3d(0, -10px, 0); } }
@keyframes tp-spin { to { transform: rotate(360deg); } }
@keyframes tp-pulse { 0%, 100% { opacity: .6; transform: scale(.92); } 50% { opacity: 1; transform: scale(1.05); } }
@keyframes tp-drift { 0%, 100% { transform: translate3d(0, 0, 0); } 50% { transform: translate3d(6%, 8%, 0); } }
@keyframes tp-shine { to { background-position: 200% center; } }
@media (prefers-reduced-motion: reduce) {
  .tp-reveal, .tp-reveal.tp-shown { opacity: 1; transform: none; transition: none; }
  .tp-draw { stroke-dashoffset: 0; }
  .tp-float, .tp-spin, .tp-pulse, .tp-glow, .tp-shown .tp-draw, .tp-shown .tp-candle, .tp-shown .tp-tab, .tp-shown .tp-bar { animation: none !important; }
  [style*="tp-shine"] { animation: none !important; }
}
`;
