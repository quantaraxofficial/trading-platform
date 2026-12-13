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
