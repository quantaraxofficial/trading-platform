import { Metadata } from 'next';
import SiteNav from '../components/external/SiteNav';
import SiteFooter from '../components/external/SiteFooter';

// TradePilot Desktop: where people get the Windows app (laid out like TradingView's /desktop/ page:
// hero with the downloads, then what the app adds, then "on any device"). The installer and its
// auto-update files are served from /desktop/ (deploy/data/caddy/Caddyfile, files in /srv/desktop).

export const metadata: Metadata = {
  title: 'TradePilot Desktop',
  description: 'TradePilot for Windows: chart tabs in the title bar, several windows across your monitors, your workspace restored as you left it, and automatic updates.',
  alternates: { canonical: '/download' },
};

const INSTALLER = '/desktop/TradePilot-Setup.exe';
const APPIMAGE = '/desktop/TradePilot.AppImage';
const DEB = '/desktop/tradepilot.deb';
const APK = '/desktop/TradePilot.apk';
const grad = { background: 'linear-gradient(to right, #a78bfa, #818cf8)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' } as const;

const WinIcon = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden><path d="M1 3.2 8.2 2.2v7.1H1V3.2Zm8.1-1.1L19 .7v8.6H9.1V2.1ZM1 10.4h7.2v7.1L1 16.5v-6.1Zm8.1 0H19V19l-9.9-1.4v-7.2Z" /></svg>
);

const LinuxIcon = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden><path d="M10 1.5c-2 0-3.2 1.7-3.2 4 0 1.3.3 2.1-.4 3.3-.9 1.4-2.6 3.5-2.6 5.9 0 .7.2 1.2.5 1.6-.7.4-1.3.9-1.1 1.6.3.9 2 .6 3.4 1 1.1.3 1.8.6 2.4.1.4.2.7.2 1 .2s.6 0 1-.2c.6.5 1.3.2 2.4-.1 1.4-.4 3.1-.1 3.4-1 .2-.7-.4-1.2-1.1-1.6.3-.4.5-.9.5-1.6 0-2.4-1.7-4.5-2.6-5.9-.7-1.2-.4-2-.4-3.3 0-2.3-1.2-4-3.2-4Zm-1.3 3.3c.4 0 .7.5.7 1.1s-.3 1-.7 1-.7-.4-.7-1 .3-1.1.7-1.1Zm2.6 0c.4 0 .7.5.7 1.1s-.3 1-.7 1-.7-.4-.7-1 .3-1.1.7-1.1ZM10 7.6c.8 0 1.8.5 1.8.9 0 .3-1 1-1.8 1s-1.8-.7-1.8-1c0-.4 1-.9 1.8-.9Z" /></svg>
);

const FEATURES: { title: string; body: string; art: React.ReactNode }[] = [
  {
    title: 'Chart tabs in the title bar',
    body: 'Every chart is a tab showing its symbol, price and change. Drag tabs to reorder them, Ctrl+1…9 to jump, Ctrl+T for a new one, Ctrl+Shift+T to bring back the one you just closed.',
    art: (
      <div className="flex gap-1.5 p-2 rounded-lg" style={{ background: '#131722', border: '1px solid #2a2e39' }}>
        {[['XAU/USD', '+0.42%', '#089981'], ['EUR/USD', '−0.18%', '#f23645'], ['BTCUSDT', '+1.95%', '#089981']].map(([s, c, col], i) => (
          <div key={s} className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs" style={{ background: i === 0 ? '#2a2e39' : 'transparent', color: '#d1d4dc' }}>
            <b>{s}</b><span style={{ color: col }}>{c}</span>
          </div>
        ))}
        <div className="px-2 py-1.5 text-xs" style={{ color: '#787b86' }}>+</div>
      </div>
    ),
  },
  {
    title: 'Native multi-monitor workspaces',
    body: 'Open as many windows as you have screens, move a tab into its own window, and spread your charts across monitors without browser limits.',
    art: (
      <div className="flex gap-3 items-end">
        {[1, 2].map(n => (
          <div key={n} className="rounded-md" style={{ width: 130, height: 84, background: '#131722', border: '1px solid #2a2e39', padding: 8 }}>
            <svg viewBox="0 0 110 60" width="100%" height="100%"><polyline fill="none" stroke={n === 1 ? '#089981' : '#818cf8'} strokeWidth="2" points={n === 1 ? '0,50 15,42 30,46 45,30 60,34 75,18 90,22 110,8' : '0,20 15,28 30,22 45,38 60,30 75,44 90,36 110,48'} /></svg>
          </div>
        ))}
      </div>
    ),
  },
  {
    title: 'Your workspace, restored',
    body: 'Tabs and windows come back exactly where they were, at the same size and place. Start with Windows if you like, and open tradepilot:// links straight in the app.',
    art: <div className="text-5xl" aria-hidden>↺</div>,
  },
  {
    title: 'Light on your PC, always up to date',
    body: 'Charts in background tabs are throttled so many charts stay light. New versions download and install themselves; the voice assistant, alerts and notifications work as on the site.',
    art: <div className="text-5xl" aria-hidden>⚡</div>,
  },
];

export default function DownloadPage() {
  return (
    <div data-site-page className="min-h-screen relative text-white" style={{ backgroundColor: '#0f172a', overflow: 'clip', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ position: 'absolute', top: '-10%', left: '-10%', width: '40%', height: '40%', backgroundColor: 'rgba(139, 92, 246, 0.3)', filter: 'blur(120px)', borderRadius: '50%', pointerEvents: 'none' }} />
      <div style={{ position: 'absolute', top: '30%', right: '-10%', width: '40%', height: '40%', backgroundColor: 'rgba(99, 102, 241, 0.22)', filter: 'blur(120px)', borderRadius: '50%', pointerEvents: 'none' }} />
      <SiteNav />

      <header className="relative mx-auto max-w-4xl px-6 pt-20 pb-16 text-center" style={{ zIndex: 10 }}>
        <h1 className="text-5xl sm:text-6xl font-extrabold tracking-tight">TradePilot <span style={grad}>Desktop</span></h1>
        <p className="mt-5 text-lg text-slate-300 max-w-2xl mx-auto">Everything you use on the site, in its own fast app: chart tabs, several windows across your monitors, and your workspace just as you left it.</p>
        <div className="mt-10 flex flex-wrap gap-3 justify-center">
          <a href={INSTALLER} download data-name="download-windows" className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-xl font-semibold text-white" style={{ background: 'linear-gradient(to right, #7c3aed, #6366f1)', boxShadow: '0 10px 30px rgba(99,102,241,.35)' }}>
            <WinIcon /> Download for Windows
          </a>
          <a href={APPIMAGE} download data-name="download-linux" className="inline-flex items-center gap-2.5 px-7 py-3.5 rounded-xl font-semibold" style={{ background: '#fff', color: '#0f172a' }}>
            <LinuxIcon /> Download for Linux
          </a>
          <a href="/chart" className="inline-flex items-center gap-2 px-7 py-3.5 rounded-xl font-semibold text-slate-200" style={{ border: '1px solid rgba(255,255,255,.18)' }}>Launch in browser</a>
        </div>
        <p className="mt-4 text-sm text-slate-400">Windows 10 or 11, 64-bit · Linux 64-bit (AppImage, or <a href={DEB} download className="underline hover:text-white">.deb for Ubuntu / Debian</a>) · macOS coming later</p>
      </header>

      <main className="relative mx-auto max-w-5xl px-6 pb-20 space-y-6" style={{ zIndex: 10 }}>
        {FEATURES.map((f, i) => (
          <section key={f.title} className={`flex flex-col ${i % 2 ? 'md:flex-row-reverse' : 'md:flex-row'} items-center gap-8 p-8 rounded-2xl`} style={{ background: 'rgba(30,41,59,.55)', border: '1px solid rgba(255,255,255,.07)' }}>
            <div className="flex-1">
              <h2 className="text-2xl font-bold">{f.title}</h2>
              <p className="mt-3 text-slate-300 leading-relaxed">{f.body}</p>
            </div>
            <div className="flex-1 flex justify-center">{f.art}</div>
          </section>
        ))}

        <section className="text-center pt-10">
          <h2 className="text-3xl font-bold">On <span style={grad}>any device</span></h2>
          <p className="mt-3 text-slate-300 max-w-xl mx-auto">Your layouts, watchlists, drawings and settings follow your account: the desktop app, the site and your phone show the same charts.</p>
          <div className="mt-8 flex flex-wrap gap-3 justify-center">
            <a href={INSTALLER} download className="inline-flex items-center gap-2.5 px-6 py-3 rounded-xl font-semibold" style={{ background: '#fff', color: '#0f172a' }}><WinIcon /> Windows</a>
            <a href={APPIMAGE} download className="inline-flex items-center gap-2.5 px-6 py-3 rounded-xl font-semibold" style={{ background: '#fff', color: '#0f172a' }}><LinuxIcon /> Linux</a>
            <a href="/chart" className="inline-flex items-center px-6 py-3 rounded-xl font-semibold text-slate-200" style={{ border: '1px solid rgba(255,255,255,.18)' }}>Browser</a>
            <a href={APK} download data-name="download-android" className="inline-flex items-center gap-2.5 px-6 py-3 rounded-xl font-semibold" style={{ background: '#fff', color: '#0f172a' }}>
              <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden><path d="M5.5 7.5h9v7.2c0 .6-.4 1-1 1h-.8v2.3a1 1 0 1 1-2 0v-2.3H9.3v2.3a1 1 0 1 1-2 0v-2.3h-.8c-.6 0-1-.4-1-1V7.5Zm-2 0a1 1 0 0 1 1 1v4a1 1 0 1 1-2 0v-4a1 1 0 0 1 1-1Zm13 0a1 1 0 0 1 1 1v4a1 1 0 1 1-2 0v-4a1 1 0 0 1 1-1ZM13 2.2l1-1.4M7 2.2 6 .8M5.6 6.7C5.9 4.6 7.8 3 10 3s4.1 1.6 4.4 3.7H5.6Zm2.6-1.8a.6.6 0 1 0 0 1.2.6.6 0 0 0 0-1.2Zm3.6 0a.6.6 0 1 0 0 1.2.6.6 0 0 0 0-1.2Z" /></svg> Android
            </a>
          </div>
        </section>

        <section className="mx-auto max-w-2xl pt-12 text-sm text-slate-400 space-y-2">
          <h3 className="text-base font-semibold text-slate-200">Installing</h3>
          <p>Run <b>TradePilot-Setup.exe</b>: it installs for your Windows user in a few seconds (no admin rights) and opens the app, with a desktop and Start menu shortcut.</p>
          <p>Windows SmartScreen may say it doesn&apos;t recognise the app while our installer isn&apos;t code-signed yet: choose <b>More info → Run anyway</b>.</p>
          <p>Uninstall it any time from Settings → Apps.</p>
          <h3 className="text-base font-semibold text-slate-200 pt-4">Android</h3>
          <p>Open <b>TradePilot.apk</b> on your phone and allow installing from your browser when Android asks (it isn&apos;t on Google Play yet). It connects to TradePilot online: sign in with your email and password.</p>
          <h3 className="text-base font-semibold text-slate-200 pt-4">Linux</h3>
          <p><b>AppImage</b> (any distribution): make it runnable — right-click → Properties → Allow executing as program, or <code>chmod +x TradePilot.AppImage</code> — then open it. It updates itself. Some distributions need <code>libfuse2</code> first (<code>sudo apt install libfuse2</code>).</p>
          <p><b>.deb</b> (Ubuntu, Debian, Mint): <code>sudo apt install ./tradepilot.deb</code>, then open TradePilot from your apps.</p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
