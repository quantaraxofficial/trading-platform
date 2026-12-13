// VelorisCharts: the premium extras' buttons stay on the chart for everyone. Without the plan (or a
// referral free trial) a click opens the premium prompt (components/PremiumPrompt) instead.
export const SHOW_EXTRAS_TEASERS = true;
export const PREMIUM_PROMPT_EVENT = "tv:premium-prompt";
export function askPremium(feature: string) {
  window.dispatchEvent(new CustomEvent(PREMIUM_PROMPT_EVENT, { detail: { feature } }));
}
