"use client";

// A page switched off for this account in admin (analytics, community, leaderboard, screener): a notice
// over it instead (lib/access featureOff; the server keeps the list, core/features.py)
import Link from "next/link";
import { usePathname } from "next/navigation";
import { featureLabel, useFeatureOn } from "@/lib/access";

const PAGES: [string, string][] = [["/analytics", "analytics"], ["/community", "community"], ["/leaderboard", "leaderboard"], ["/screener", "screener"]];

export default function FeaturePageGuard() {
  const path = usePathname() || "";
  const key = PAGES.find(([p]) => path === p || path.startsWith(p + "/"))?.[1] || "";
  const on = useFeatureOn(key || "-");
  if (!key || on) return null;
  return (
    <div data-name="feature-off-page" style={{ position: "fixed", inset: 0, zIndex: 10050, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--tv-color-pane-bg, #131722)", color: "var(--tv-hdr-text, #d1d4dc)", padding: 24, textAlign: "center" }}>
      <div>
        <div style={{ fontSize: 22, fontWeight: 700, marginBottom: 10 }}>Not on your account</div>
        <div style={{ fontSize: 15, marginBottom: 22 }}>{featureLabel(key)} isn&apos;t included on your account. Contact support to have it added.</div>
        <Link href="/chart" style={{ color: "#2962ff", fontSize: 15 }}>Back to the chart</Link>
      </div>
    </div>
  );
}
