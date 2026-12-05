// Earnings and dividends for a stock (the chart's E / D marks, premium with live replay), from
// TwelveData's /earnings and /dividends. Kept a day per symbol in this server's memory, since each
// costs several of the plan's credits. When the plan doesn't include them the answer says so
// (`limited`) and the chart simply shows no marks.

import { NextResponse } from 'next/server';
import { reportServerFailure } from '@/lib/requestTracker';

type Events = { earnings: { date: string; time?: string; epsEstimate?: number | null; epsActual?: number | null }[]; dividends: { date: string; amount: number }[]; limited?: boolean };
const cache = new Map<string, { at: number; v: Events }>();
const DAY = 86_400_000;
const PLAN = /available starting with|upgrad(e|ing)|pricing/i;

export async function GET(request: Request) {
  const symbol = (new URL(request.url).searchParams.get('symbol') || '').toUpperCase().trim();
  if (!/^[A-Z0-9.\-]{1,12}$/.test(symbol)) return NextResponse.json({ earnings: [], dividends: [] });
  const hit = cache.get(symbol);
  if (hit && Date.now() - hit.at < (hit.v.limited ? DAY / 4 : DAY)) return NextResponse.json(hit.v);
  const apikey = process.env.TWELVEDATA_API_KEY;
  if (!apikey) return NextResponse.json({ earnings: [], dividends: [], limited: true });
  const from = new Date(Date.now() - 5 * 365 * DAY).toISOString().slice(0, 10);
  const get = async (path: string) => {
    try {
      const r = await fetch(`https://api.twelvedata.com/${path}?symbol=${encodeURIComponent(symbol)}&start_date=${from}&apikey=${apikey}`);
      return await r.json();
    } catch { return { status: 'error', message: 'connection failed' }; }
  };
  const [e, d] = await Promise.all([get('earnings'), get('dividends')]);
  const v: Events = { earnings: [], dividends: [] };
  if (Array.isArray(e?.earnings)) v.earnings = e.earnings.map((x: any) => ({ date: x.date, time: x.time, epsEstimate: x.eps_estimate ?? null, epsActual: x.eps_actual ?? null }));
  if (Array.isArray(d?.dividends)) v.dividends = d.dividends.map((x: any) => ({ date: x.ex_date || x.payment_date, amount: Number(x.amount) })).filter((x: any) => x.date);
  for (const x of [e, d]) {
    if (x?.status === 'error' || x?.code) {
      if (PLAN.test(String(x.message))) v.limited = true;
      else if (!/not found|invalid/i.test(String(x.message))) reportServerFailure({ path: '/api/corporate-events', method: 'GET', status_code: 400, reason_code: 'twelve_data_error', reason_message: `${symbol}: ${x.message}` });
    }
  }
  cache.set(symbol, { at: Date.now(), v });
  return NextResponse.json(v);
}
