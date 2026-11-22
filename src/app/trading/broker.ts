// The linked broker account (MetaTrader 5). This site has no MT5 account connecting (left out of the
// merge branch's features, as its backend routes are): no account is ever linked, so the trading
// panel, the order buttons and the bottom panel always use Paper Trading. The shape stays for the
// code that asks (BottomPanel, the trading store).
import { useSyncExternalStore } from "react";

export interface Mt5Linked { platform: "mt5"; login: number; server: string; name: string; company: string; currency: string; leverage: number; mode: string }
interface BrokerState { uid: string | null; linked: Mt5Linked | null; loaded: boolean; active: boolean; live: null; error: string | null }

const state: BrokerState = { uid: null, linked: null, loaded: true, active: false, live: null, error: null };

export function useBroker(): BrokerState {
  return useSyncExternalStore(() => () => {}, () => state, () => state);
}
export const getBroker = () => state;
export function subscribeBroker(_f: () => void) { return () => {}; }
export async function setBrokerUser(_uid: string | null) {}
