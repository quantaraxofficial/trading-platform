// VelorisCharts' mark (VC-logo-pack.pdf): the slanted V with its dot and the notched C, in one colour
export const VC_PATHS = {
  v: "M235 402H358L477 689H354Z",
  c: "M729 402H853L801 491H729A55 55 0 0 0 729 601H801L853 689H729A143.5 143.5 0 0 1 729 402Z",
};
export function VcMark({ size = 18, color = "currentColor" }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size * 287 / 618} viewBox="235 402 618 287" fill={color} aria-hidden style={{ display: "block" }}>
      <path d={VC_PATHS.v} /><circle cx="470.5" cy="463.5" r="61.5" /><path d={VC_PATHS.c} />
    </svg>
  );
}
// The badge: black with a white mark in the light theme, white with a black mark in the dark one
export function VcBadge({ size = 24, round = false }: { size?: number; round?: boolean }) {
  return (
    <span style={{ width: size, height: size, borderRadius: round ? "50%" : size * 0.2, background: "var(--tv-color-accent, #131722)", color: "var(--tv-color-on-accent, #fff)",
      display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <VcMark size={size * 0.62} />
    </span>
  );
}
// The name as in the brand sheet: "Veloris" bold, "Charts" light, then a dot
export function VcWordmark({ size = 20, color = "currentColor" }: { size?: number; color?: string }) {
  return (
    <span style={{ fontSize: size, lineHeight: 1, color, letterSpacing: "-0.035em", whiteSpace: "nowrap", fontFamily: "'Poppins','Inter','Segoe UI',system-ui,sans-serif" }}>
      <span style={{ fontWeight: 700 }}>Veloris</span><span style={{ fontWeight: 400 }}>Charts</span><span style={{ fontWeight: 700 }}>.</span>
    </span>
  );
}
// Logo + name for the dark site pages (home, login, community, analytics): white badge, white name
export function VcBrand({ badge = 40, text = 22 }: { badge?: number; text?: number }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: badge * 0.28 }}>
      <span style={{ width: badge, height: badge, borderRadius: badge * 0.22, background: "#fff", color: "#000", display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <VcMark size={badge * 0.62} />
      </span>
      <VcWordmark size={text} color="#fff" />
    </span>
  );
}

// The loading spinner: the round VC badge turning
export function VcSpinner({ size = 48 }: { size?: number }) {
  return (
    <span role="status" aria-label="Loading" style={{ display: "inline-flex", animation: "vc-spin 1.2s linear infinite" }}>
      <VcBadge size={size} round />
      <style>{`@keyframes vc-spin { 100% { transform: rotate(360deg); } }`}</style>
    </span>
  );
}
