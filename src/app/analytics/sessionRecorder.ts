"use client";

// A video of a backtest session (asked for on creating it: account.recordVideo): while the session
// runs, the chart is recorded — the chart's canvases (candles, indicators, drawings, positions) drawn
// together a few times a second onto one canvas, recorded as WebM — and sent to the server in pieces
// every 30 s (core/analytics session_recordings), so a closed tab loses at most the last piece. Each
// run of the session is one video; the session's card lists them for download, the admin shows them.
// Light on the machine: 4 frames a second at most 1280 px wide, about 300 kbit/s.

import { BACKEND } from "../lib/collab/session";
import { sessionKey } from "@/lib/backend";

const FPS = 4;
const MAX_W = 1280;
const PIECE_MS = 30_000;

const base = (uid: string, sid: number) => `${BACKEND}/api/users/analytics/${encodeURIComponent(uid)}/sessions/${sid}/recordings/`;
const key = () => `session_key=${encodeURIComponent(sessionKey())}`;

export type SessionVideo = { id: number; size: number; seconds: number; mime: string; created_at: number };
export async function listSessionVideos(uid: string, sid: number): Promise<SessionVideo[]> {
  const r = await fetch(`${base(uid, sid)}?${key()}`);
  if (!r.ok) return [];
  return (await r.json()).recordings || [];
}
export const sessionVideoUrl = (uid: string, sid: number, vid: number) => `${base(uid, sid)}${vid}/?${key()}`;
export async function deleteSessionVideo(uid: string, sid: number, vid: number) { await fetch(`${base(uid, sid)}${vid}/?${key()}`, { method: "DELETE" }); }

export class SessionRecorder {
  private rec: MediaRecorder | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private vid: number | null = null;
  private seq = 0;
  private queue: Blob[] = [];
  private sending = false;
  private started = 0;
  private stopped = false;

  constructor(private uid: string, private sid: number, private root: () => HTMLElement | null) {}

  async start() {
    if (typeof MediaRecorder === "undefined") return;
    const mime = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find(m => MediaRecorder.isTypeSupported(m));
    if (!mime) return;
    const out = document.createElement("canvas");
    const ctx = out.getContext("2d");
    if (!ctx) return;
    try {
      const r = await fetch(`${base(this.uid, this.sid)}?${key()}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mime: "video/webm" }) });
      if (!r.ok) return;
      this.vid = (await r.json()).recording.id;
    } catch { return; }
    if (this.stopped) return;
    // the frame: every canvas inside the chart, where it is on screen
    const draw = () => {
      const el = this.root();
      if (!el) return;
      const box = el.getBoundingClientRect();
      if (!box.width || !box.height) return;
      const scale = Math.min(1, MAX_W / box.width);
      const w = Math.round(box.width * scale), h = Math.round(box.height * scale);
      if (out.width !== w || out.height !== h) { out.width = w; out.height = h; }
      ctx.fillStyle = getComputedStyle(el).backgroundColor && getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)" ? getComputedStyle(el).backgroundColor : "#131722";
      ctx.fillRect(0, 0, w, h);
      el.querySelectorAll("canvas").forEach(c => {
        const b = c.getBoundingClientRect();
        if (!b.width || !b.height || getComputedStyle(c).visibility === "hidden") return;
        try { ctx.drawImage(c, (b.left - box.left) * scale, (b.top - box.top) * scale, b.width * scale, b.height * scale); } catch { /* a tainted canvas */ }
      });
    };
    draw();
    this.timer = setInterval(draw, 1000 / FPS);
    const stream = (out as HTMLCanvasElement).captureStream(FPS);
    this.rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 300_000 });
    this.rec.ondataavailable = e => { if (e.data && e.data.size) { this.queue.push(e.data); void this.send(); } };
    this.started = Date.now();
    this.rec.start(PIECE_MS);
  }

  private async send() {
    if (this.sending || this.vid == null) return;
    this.sending = true;
    try {
      while (this.queue.length) {
        const piece = this.queue[0];
        const secs = Math.round((Date.now() - this.started) / 1000);
        const r = await fetch(`${base(this.uid, this.sid)}${this.vid}/piece/?${key()}&seq=${this.seq}&seconds=${secs}`, { method: "POST", body: piece, keepalive: piece.size < 60_000 });
        if (!r.ok && r.status !== 409) { await new Promise(res => setTimeout(res, 5000)); continue; }
        this.queue.shift();
        this.seq++;
      }
    } catch { setTimeout(() => { this.sending = false; void this.send(); }, 5000); return; }
    this.sending = false;
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    try { if (this.rec && this.rec.state !== "inactive") this.rec.stop(); } catch { /* stopped */ }
  }
}
