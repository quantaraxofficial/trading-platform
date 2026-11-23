"use client";

// Find a trader by name or @username (premium accounts with the extras: the search is theirs on the
// server too, core/social.py search): their profile opens from the result
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import { usePremiumExtras } from "@/lib/access";
import { initials, profileUrl, searchPeople, type SearchPerson } from "../community/social";

export default function PeopleSearch() {
  const { user } = useAuth();
  const extras = usePremiumExtras();
  const [q, setQ] = useState("");
  const [people, setPeople] = useState<SearchPerson[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!user?.uid || !extras || !q.trim()) { setPeople(null); return; }
    let gone = false;
    const t = setTimeout(() => searchPeople(user.uid, q.trim()).then(p => { if (!gone) { setPeople(p); setError(null); } }, e => !gone && setError(e.message)), 250);
    return () => { gone = true; clearTimeout(t); };
  }, [q, user?.uid, extras]);
  if (!user || !extras) return null;
  return (
    <div className="relative max-w-md mx-auto mb-6" data-name="lb-people-search">
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a trader by name or @username" aria-label="Find a trader"
        className="w-full bg-slate-900/70 border border-slate-700/60 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-purple-500" />
      {q.trim() && (
        <div className="absolute z-20 left-0 right-0 mt-2 rounded-xl bg-slate-900 border border-slate-700/60 shadow-2xl max-h-80 overflow-y-auto">
          {error ? <div className="p-3 text-sm text-rose-400">{error}</div>
            : people === null ? <div className="p-3 text-sm text-slate-400">Searching…</div>
            : people.length === 0 ? <div className="p-3 text-sm text-slate-400">No one matches</div>
            : people.map(p => (
              <Link key={p.username} href={profileUrl(p.username)} className="flex items-center gap-3 px-3 py-2.5 hover:bg-slate-800 no-underline text-white" data-username={p.username}>
                <span className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold shrink-0" style={{ background: "linear-gradient(135deg,#8b5cf6,#4f46e5)" }}>{initials(p.name || p.username)}</span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium truncate">{p.name}</span>
                  <span className="block text-xs text-slate-400">@{p.username} · {p.followers} followers · {p.scripts} scripts</span>
                </span>
              </Link>
            ))}
        </div>
      )}
    </div>
  );
}
