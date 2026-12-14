import ProfileSetup from "./components/ProfileSetup";
import MaintenanceBanner from "./components/MaintenanceBanner";
import type { Metadata } from "next";
import "./globals.css";
import { SITE_URL } from "./lib/site";

const DESCRIPTION = "Professional trading charts with drawing tools and indicators, bar replay and backtesting, paper trading, live collab, a voice assistant and analytics of every trade.";

// Search engines and shared links (Google, WhatsApp, X…): the title, description and preview
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "VelorisCharts | Professional Trading Platform",
    template: "%s | VelorisCharts",
  },
  description: DESCRIPTION,
  applicationName: "VelorisCharts",
  keywords: ["trading charts", "technical analysis", "bar replay", "backtesting", "paper trading", "trading journal", "forex charts", "gold chart", "smart money concepts", "order blocks", "trading platform"],
  openGraph: { type: "website", siteName: "VelorisCharts", title: "VelorisCharts | Professional Trading Platform", description: DESCRIPTION, url: "/" },
  twitter: { card: "summary", title: "VelorisCharts | Professional Trading Platform", description: DESCRIPTION },
  robots: { index: true, follow: true },
};

import { AuthProvider } from "@/context/AuthContext";
import LockedFeatureDialog from "./components/LockedFeatureDialog";
import DeviceLimitDialog from "./components/DeviceLimitDialog";
import { AlertsProvider } from "@/context/AlertsContext";
import { PaperTradingProvider } from "@/context/PaperTradingContext";
import CloudSync from "./components/CloudSync";
import GameTabGuard from "./components/games/GameTabGuard";
import VisitPing from "./components/VisitPing";
import LagReporter from "./components/LagReporter";
import PresencePing from "./components/PresencePing";
import SiteThemeVars from "./components/SiteThemeVars";
import FeatureTour from "./components/FeatureTour";
import WeeklyRecapToast from "./components/WeeklyRecapToast";
import UnreadChatsToast from "./components/UnreadChatsToast";
import SiteTranslator from "./components/SiteTranslator";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* The saved theme, before the first paint (no light flash on a dark reload) */}
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem('tv:theme');if(t==='dark'||t==='light')document.documentElement.setAttribute('data-theme',t);var v=JSON.parse(localStorage.getItem('tv:siteThemeVars')||'null');if(v)for(var k in v)document.documentElement.style.setProperty(k,v[k])}catch(e){}` }} />
        {/* The live site writes nothing to the browser console: the libraries' messages (charts, sign-in…)
            silenced too, before any of them loads (the site's own are left out of the build: next.config.js) */}
        {process.env.NODE_ENV === "production" && (
          <script dangerouslySetInnerHTML={{ __html: `(function(){var n=function(){};['log','info','warn','error','debug','trace','table','dir','dirxml','group','groupCollapsed','groupEnd','time','timeEnd','timeLog','count','countReset','assert','profile','profileEnd'].forEach(function(k){try{console[k]=n}catch(e){}})})()` }} />
        )}
      </head>
      <body>
        <AuthProvider>
          <CloudSync />
          <GameTabGuard />
          <PresencePing />
          <VisitPing />
          <LagReporter />
          <SiteThemeVars />
          <SiteTranslator />
          <LockedFeatureDialog />
          {/* the guided tours of the site's features, each shown once (lib/tours) */}
          <FeatureTour />
          <DeviceLimitDialog />
          <ProfileSetup />
          {/* the weekly recap of their trades: a toast on any page, once a week (lib/weeklyRecap) */}
          <MaintenanceBanner />
          <WeeklyRecapToast />
          <UnreadChatsToast />
          <PaperTradingProvider>
            <AlertsProvider>
              {children}
            </AlertsProvider>
          </PaperTradingProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
