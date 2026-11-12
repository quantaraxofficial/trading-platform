import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "TradePilot | Professional Trading Platform",
    template: "%s | TradePilot",
  },
  description: "Advanced charting, real-time analysis, and intelligent risk management for serious traders.",
};

import { AuthProvider } from "@/context/AuthContext";
import LockedFeatureDialog from "./components/LockedFeatureDialog";
import DeviceLimitDialog from "./components/DeviceLimitDialog";
import { AlertsProvider } from "@/context/AlertsContext";
import { PaperTradingProvider } from "@/context/PaperTradingContext";
import CloudSync from "./components/CloudSync";
import PresencePing from "./components/PresencePing";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* The saved theme, before the first paint (no light flash on a dark reload) */}
        <script dangerouslySetInnerHTML={{ __html: `try{var t=localStorage.getItem('tv:theme');if(t==='dark'||t==='light')document.documentElement.setAttribute('data-theme',t)}catch(e){}` }} />
      </head>
      <body>
        <AuthProvider>
          <CloudSync />
          <PresencePing />
          <LockedFeatureDialog />
          <DeviceLimitDialog />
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
