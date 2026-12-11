"use client";

// The account page's Trading games tab: every finished game this person was in (core/game_history.py
// keeps a snapshot of each for good, even after the organiser deletes the game), with their place and
// numbers, and each game's final leaderboard.

import { useEffect, useState } from "react";
import { fmtTook, formatScore, gamesApi } from "@/app/lib/games";

type Row = { uid: string; name: string; username?: string | null; team?: string; rank?: number | null; ranked?: boolean; reason?: string; score?: number; took_s?: number | null; stats?: Record<string, number> };
type Past = {
  token: string; name: string; owner_name: string; finished_at: string | null; role: string; plays: boolean; rank: number | null; players?: number;
  kind?: string; scoring_label?: string; score_kind?: string; me?: Row | null;
  charts?: { symbol: string; interval_label?: string; custom?: boolean; name?: string; live?: boolean; sim?: boolean }[];
};
type Detail = { name: string; owner_name: string; finished_at: string | null; info: any; leaderboard: Row[] };

const money = (v?: number) => (v == null ? "—" : `${v < 0 ? "-" : ""}$${Math.abs(v).toLocaleString(undefined, { maximumFractionDigits: 2 })}`);
const when = (v: string | null) => (v ? new Date(v).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");
const chartsText = (c?: Past["charts"]) =>
  (c || []).map(x => `${x.live ? "📡 " : x.sim ? "⚡ " : ""}${x.custom ? x.name || "Own candles" : x.symbol}${x.interval_label ? ` ${x.interval_label}` : ""}`).join(", ");
const KIND: Record<string, string> = { trade: "Trading", predict: "Prediction", algo: "Algo", live: "Live market" };

export default function PastGames({ uid }: { uid: string | null | undefined }) {
  const [list, setList] = useState<Past[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);

  useEffect(() => {
    if (!uid) return;
    gamesApi<{ games: Past[] }>(uid, "history/").then(d => setList(d.games)).catch(e => setError(e?.message || "Couldn't load your games"));
  }, [uid]);
  useEffect(() => {
    setDetail(null);
    if (!uid || !open) return;
    gamesApi<Detail>(uid, `history/${encodeURIComponent(open)}/`).then(setDetail).catch(e => setError(e?.message || "Couldn't load the game"));
  }, [uid, open]);

  if (!uid) return null;
  const played = (list || []).filter(g => g.plays);
  const wins = played.filter(g => g.rank === 1).length;
  const podiums = played.filter(g => g.rank != null && g.rank <= 3).length;
  const net = played.reduce((a, g) => a + (g.me?.stats?.net ?? 0), 0);

  return (
    <div data-name="profile-games">
      <section className="bg-black/50 border border-purple-800/40 rounded-2xl grid grid-cols-2 lg:grid-cols-4 mb-6 overflow-hidden">
        {[["Games played", String(played.length)], ["Wins", String(wins)], ["Top 3", String(podiums)], ["Total P&L", money(net)]].map(([k, v]) => (
          <div key={k} className="p-4">
            <div className="text-xs text-gray-400">{k}</div>
            <div className={`text-xl font-semibold ${k === "Total P&L" ? (net >= 0 ? "text-emerald-400" : "text-red-400") : "text-white"}`}>{v}</div>
          </div>
        ))}
      </section>
      {error && <div className="text-red-400 text-sm mb-3">{error}</div>}
      {!list ? <div className="text-gray-400 text-sm">Loading your games…</div>
        : !list.length ? <div className="text-gray-400 text-sm">No finished games yet. Games you play or organise show here once they end.</div>
        : <div className="flex flex-col gap-2">
          {list.map(g => (
            <div key={g.token} className="bg-black/40 border border-purple-800/30 rounded-xl" data-name="profile-game">
              <button type="button" onClick={() => setOpen(o => (o === g.token ? null : g.token))} className="w-full text-left p-4 flex flex-wrap items-center gap-3">
                <span className="text-2xl w-10 text-center">{g.rank === 1 ? "🏆" : g.rank === 2 ? "🥈" : g.rank === 3 ? "🥉" : g.rank ? `#${g.rank}` : "—"}</span>
                <span className="flex-1 min-w-[12rem]">
                  <span className="text-white font-medium">{g.name}</span>
                  <span className="block text-xs text-gray-400">
                    {when(g.finished_at)} · {KIND[g.kind || "trade"] || "Trading"} · {chartsText(g.charts)} · {g.players ?? "?"} players · by {g.owner_name}
                    {!g.plays ? ` · you ${g.role === "owner" ? "organised it" : "watched"}` : ""}
                  </span>
                </span>
                {g.plays && g.me && <span className="text-right text-sm">
                  <span className={(g.me.stats?.net ?? 0) >= 0 ? "text-emerald-400" : "text-red-400"}>{money(g.me.stats?.net)}</span>
                  <span className="block text-xs text-gray-400">{g.me.stats?.trades ?? 0} trades · {fmtTook(g.me.took_s)}{g.me.reason ? ` · ${g.me.reason}` : ""}</span>
                </span>}
              </button>
              {open === g.token && <div className="px-4 pb-4 overflow-x-auto" data-name="profile-game-board">
                {!detail ? <div className="text-gray-400 text-sm">Loading the leaderboard…</div> : <>
                  <div className="text-xs text-gray-400 mb-2">
                    Winner by: {detail.info?.scoring_label || "—"} · starting balance {money(Number(detail.info?.starting_balance || 0))}{detail.info?.prize ? ` · prize: ${detail.info.prize}` : ""}
                  </div>
                  <table className="w-full text-sm">
                    <thead><tr className="text-xs text-gray-400 text-right">
                      <th className="text-left p-1">#</th><th className="text-left p-1">Player</th><th className="p-1">Score</th><th className="p-1">P&amp;L</th>
                      <th className="p-1">Trades</th><th className="p-1">Win rate</th><th className="p-1">Time</th>
                    </tr></thead>
                    <tbody>{detail.leaderboard.map(r => (
                      <tr key={r.uid} className={`border-t border-purple-800/20 text-right ${r.uid === uid ? "bg-purple-900/30" : ""}`}>
                        <td className="text-left p-1">{r.rank ?? "–"}</td>
                        <td className="text-left p-1">
                          {r.username ? <a href={`/u/${encodeURIComponent(r.username)}`} className="underline decoration-dotted">{r.name}</a> : r.name}
                          {r.team ? <span className="text-gray-400"> · {r.team}</span> : null}
                          {!r.ranked && r.reason ? <span className="block text-xs text-gray-500">{r.reason}</span> : null}
                        </td>
                        <td className="p-1">{r.ranked && r.score != null ? formatScore(detail.info?.score_kind || "net_pnl", r.score) : "–"}</td>
                        <td className={`p-1 ${(r.stats?.net ?? 0) >= 0 ? "text-emerald-400" : "text-red-400"}`}>{money(r.stats?.net)}</td>
                        <td className="p-1">{r.stats?.trades ?? 0}</td>
                        <td className="p-1">{r.stats?.trades ? `${Math.round(((r.stats?.wins ?? 0) / r.stats.trades) * 100)}%` : "–"}</td>
                        <td className="p-1">{fmtTook(r.took_s)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </>}
              </div>}
            </div>
          ))}
        </div>}
    </div>
  );
}
