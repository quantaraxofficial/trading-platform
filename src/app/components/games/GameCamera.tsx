"use client";

// A camera game (restrict.camera), while it's played (core/game_camera.py has the server's side):
//  - the camera must be on: the chart is covered and the replay frozen until it is;
//  - switched off or covered (a dark / flat picture): 10 seconds to fix it, then disqualified;
//  - the AI (COCO-SSD, run in this browser on a frame every 2 s; its weights are served from
//    /models/coco-ssd): another person, or a phone, seen a few times running in an individual game
//    -> disqualified (restrict.camera_ai), with a snapshot;
//  - nobody in view for a while, or the picture suddenly all different (the camera moved or fell):
//    a flag with a snapshot for the organiser to look at, not disqualified;
//  - a small frame about once a second for the organiser (and the other players if shared);
//  - recorded (restrict.camera_record): 15-second pieces of low-rate video sent as they're made.
// Losing the internet isn't the camera's fault: nothing counts while offline.

import { useEffect, useRef, useState } from "react";
import { BACKEND_URL, sessionKey } from "@/lib/backend";
import { gameRules, type Game } from "@/app/lib/games";

const GRACE_S = 10;
const AI_EVERY_MS = 2000;
const NOBODY_S = 20;

type Detector = { detect: (img: HTMLVideoElement | HTMLCanvasElement, max?: number, minScore?: number) => Promise<{ class: string; score: number }[]> };
let detectorP: Promise<Detector | null> | null = null;
function detector(): Promise<Detector | null> {
  if (!detectorP) {
    detectorP = (async () => {
      try {
        const tf = await import("@tensorflow/tfjs-core");
        await import("@tensorflow/tfjs-backend-webgl");
        await import("@tensorflow/tfjs-backend-cpu");
        await import("@tensorflow/tfjs-converter");
        try { await tf.setBackend("webgl"); } catch { await tf.setBackend("cpu"); }
        await tf.ready();
        const coco = await import("@tensorflow-models/coco-ssd");
        return (await coco.load({ base: "lite_mobilenet_v2", modelUrl: "/models/coco-ssd/model.json" })) as unknown as Detector;
      } catch { detectorP = null; return null; }
    })();
  }
  return detectorP;
}

export default function GameCamera({ uid, game, frozenByGame }: { uid: string; game: Game; frozenByGame: boolean }) {
  const r = game.restrict || ({} as Game["restrict"]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [state, setState] = useState<"asking" | "on" | "denied">("asking");
  const [problem, setProblem] = useState<string | null>(null);   // off / covered: the countdown's reason
  const [left, setLeft] = useState<number | null>(null);
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [mini, setMini] = useState(false);
  const url = (p: string) => `${BACKEND_URL}/api/users/games/${encodeURIComponent(uid)}/${encodeURIComponent(game.token)}/${p}${p.includes("?") ? "&" : "?"}session_key=${encodeURIComponent(sessionKey())}`;
  const send = (body: object) => fetch(url("cam/"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);

  const start = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15 } }, audio: false });
      streamRef.current = s;
      if (videoRef.current) { videoRef.current.srcObject = s; await videoRef.current.play().catch(() => {}); }
      s.getVideoTracks().forEach(t => { t.onended = () => setProblem("The camera was switched off"); t.onmute = () => setProblem("The camera stopped sending a picture"); t.onunmute = () => setProblem(null); });
      setState("on"); setProblem(null);
    } catch { setState("denied"); }
  };
  useEffect(() => { void start(); return () => { streamRef.current?.getTracks().forEach(t => t.stop()); }; }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  // off or covered: 10 s, then out (not while offline)
  useEffect(() => {
    if (!problem || state !== "on") { setLeft(null); return; }
    setLeft(GRACE_S);
    const t = setInterval(() => setLeft(s => {
      if (s === null) return s;
      if (!navigator.onLine) return s;
      if (s <= 1) { clearInterval(t); void send({ event: { kind: "off", detail: problem }, on: false }); return 0; }
      return s - 1;
    }), 1000);
    return () => clearInterval(t);
  }, [problem, state]);   // eslint-disable-line react-hooks/exhaustive-deps

  // watching the picture: frames, covered check, the AI, a sudden change
  useEffect(() => {
    if (state !== "on") return;
    const small = document.createElement("canvas"); small.width = 160; small.height = 120;
    const sctx = small.getContext("2d", { willReadFrequently: true })!;
    const snapC = document.createElement("canvas"); snapC.width = 320; snapC.height = 240;
    const snap = () => { const v = videoRef.current; if (!v) return null; snapC.getContext("2d")!.drawImage(v, 0, 0, 320, 240); return snapC.toDataURL("image/jpeg", 0.7); };
    let prev: Uint8ClampedArray | null = null, dark = 0, people = 0, phones = 0, nobodySince: number | null = null, nobodyFlagged = false, lastAi = 0, busy = false;
    let lastMoved = 0;
    const flag = (kind: string, detail: string) => { void send({ event: { kind, detail }, snapshot: snap() }); };
    const tick = async () => {
      const v = videoRef.current;
      if (!v || v.readyState < 2) return;
      sctx.drawImage(v, 0, 0, 160, 120);
      const px = sctx.getImageData(0, 0, 160, 120).data;
      // brightness and spread: a covered lens is dark or flat
      let sum = 0, sum2 = 0, diff = 0;
      for (let i = 0; i < px.length; i += 16) { const y = (px[i] * 3 + px[i + 1] * 6 + px[i + 2]) / 10; sum += y; sum2 += y * y; if (prev) diff += Math.abs(y - (prev[i] * 3 + prev[i + 1] * 6 + prev[i + 2]) / 10); }
      const n = px.length / 16, mean = sum / n, sd = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
      dark = mean < 18 || sd < 7 ? dark + 1 : 0;
      setProblem(p => (dark >= 3 ? "The camera is covered or too dark" : p === "The camera is covered or too dark" ? null : p));
      // the whole picture different from a second ago: moved or fell (a flag, once in 30 s)
      if (prev && diff / n > 55 && Date.now() - lastMoved > 30000) { lastMoved = Date.now(); flag("moved", "The camera moved or fell"); }
      prev = new Uint8ClampedArray(px);
      void send({ frame: small.toDataURL("image/jpeg", 0.6), on: true });
      // the AI
      if (busy || Date.now() - lastAi < AI_EVERY_MS) return;
      busy = true; lastAi = Date.now();
      try {
        const d = await detector();
        setAiReady(!!d);
        if (!d) return;
        const found = await d.detect(v, 10, 0.5);
        const persons = found.filter(f => f.class === "person" && f.score > 0.6).length;
        const phone = found.some(f => (f.class === "cell phone" || f.class === "laptop" || f.class === "tv" || f.class === "remote") && f.score > 0.6);
        people = persons > 1 ? people + 1 : 0;
        phones = phone ? phones + 1 : 0;
        if (r.camera_ai && game.mode === "individual") {
          if (people >= 3) { flag("people", `${persons} people on camera`); people = -1000; }
          if (phones >= 2) { flag("phone", `${found.filter(f => f.score > 0.6).map(f => f.class).join(", ")} on camera`); phones = -1000; }
        }
        if (persons === 0) {
          nobodySince = nobodySince ?? Date.now();
          if (!nobodyFlagged && Date.now() - nobodySince > NOBODY_S * 1000) { nobodyFlagged = true; flag("away", "Nobody in view"); }
        } else { nobodySince = null; nobodyFlagged = false; }
      } catch { /* the next one */ } finally { busy = false; }
    };
    const t = setInterval(() => { void tick(); }, 1000);
    return () => clearInterval(t);
  }, [state]);   // eslint-disable-line react-hooks/exhaustive-deps

  // recorded: 15-second pieces
  useEffect(() => {
    if (state !== "on" || !r.camera_record || !streamRef.current || typeof MediaRecorder === "undefined") return;
    const session = String(Date.now());
    let seq = 0;
    const type = ["video/webm;codecs=vp8", "video/webm"].find(t => MediaRecorder.isTypeSupported(t));
    // (a new recorder per piece: each piece plays on its own)
    let rec: MediaRecorder | null = null, stopped = false;
    const piece = () => {
      if (stopped || !streamRef.current) return;
      try { rec = new MediaRecorder(streamRef.current, { mimeType: type, videoBitsPerSecond: 200_000 }); } catch { return; }
      const n = seq++;
      rec.ondataavailable = e => {
        if (e.data.size) void fetch(url(`clip/?seq=${n}&session=${session}`), { method: "POST", headers: { "Content-Type": "video/webm" }, body: e.data }).catch(() => null);
      };
      rec.onstop = () => piece();
      rec.start();
      setTimeout(() => { try { rec?.state === "recording" && rec.stop(); } catch { /* */ } }, 15000);
    };
    piece();
    return () => { stopped = true; try { rec?.stop(); } catch { /* */ } };
  }, [state]);   // eslint-disable-line react-hooks/exhaustive-deps

  const blocked = state !== "on";
  useEffect(() => { gameRules.holdReplay("camera", blocked || left !== null); }, [blocked, left]);
  useEffect(() => () => gameRules.holdReplay("camera", false), []);

  return (<>
    {/* the player's own camera, small, bottom left (it can't be hidden, only made smaller) */}
    <div data-name="game-camera-self" style={{ position: "fixed", left: 12, bottom: 40, zIndex: 2498, borderRadius: 8, overflow: "hidden", border: `2px solid ${problem ? "#f23645" : "#2962ff"}`, background: "#000", boxShadow: "0 4px 18px rgba(0,0,0,.4)" }}>
      <video ref={videoRef} muted playsInline style={{ display: "block", width: mini ? 96 : 180, height: mini ? 72 : 135, objectFit: "cover", transform: "scaleX(-1)" }} />
      <div style={{ position: "absolute", top: 3, left: 5, right: 5, display: "flex", fontSize: 10, color: "#fff", textShadow: "0 1px 2px #000" }}>
        <span style={{ flex: 1 }}>● {r.camera_record ? "REC" : "LIVE"}{r.camera_ai ? (aiReady === false ? " · AI off" : " · AI") : ""}</span>
        <button type="button" onClick={() => setMini(m => !m)} aria-label={mini ? "Bigger" : "Smaller"} style={{ background: "none", border: "none", color: "#fff", cursor: "pointer", padding: 0, fontSize: 11 }}>{mini ? "⤢" : "⤡"}</button>
      </div>
    </div>
    {(blocked || left !== null) && (
      <div data-name="game-camera-cover" style={{ position: "fixed", inset: 0, zIndex: 2147482000, background: "rgba(10,12,18,.94)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center", padding: 24 }}>
        <div style={{ maxWidth: 440 }}>
          {left !== null ? <>
            <div style={{ fontSize: 56, fontWeight: 700, color: left <= 3 ? "#f23645" : "#ffb74d" }}>{left}</div>
            <h2 style={{ margin: "8px 0" }}>{problem}</h2>
            <p style={{ opacity: .8 }}>The camera must stay on and uncovered in this game: fix it within {left} second{left === 1 ? "" : "s"} or you're disqualified. (If it fell, put it back: the organiser sees what happened.)</p>
          </> : state === "denied" ? <>
            <div style={{ fontSize: 40 }}>📷</div>
            <h2 style={{ margin: "8px 0" }}>This game needs your camera</h2>
            <p style={{ opacity: .8 }}>Allow the camera for this site (the camera icon in the address bar), then try again.</p>
            <button type="button" onClick={() => void start()} style={{ marginTop: 10, background: "#2962ff", color: "#fff", border: "none", borderRadius: 8, padding: "10px 20px", fontSize: 15, cursor: "pointer" }}>Try again</button>
          </> : <>
            <div style={{ fontSize: 40 }}>📷</div>
            <h2 style={{ margin: "8px 0" }}>Turning the camera on…</h2>
            <p style={{ opacity: .8 }}>Allow the camera when the browser asks.</p>
          </>}
        </div>
      </div>
    )}
  </>);
}

// Everyone's cameras (the organiser, or players when shared): the latest frame of each, about once a second
export function CameraGrid({ uid, token, manage, compact }: { uid: string; token: string; manage?: boolean; compact?: boolean }) {
  const [cams, setCams] = useState<{ uid: string; name: string; team: string; frame: string | null; age: number | null; flags?: { kind: string; detail: string; t: number; snap: string | null }[]; disqualified?: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    const load = () => fetch(`${BACKEND_URL}/api/users/games/${encodeURIComponent(uid)}/${encodeURIComponent(token)}/cams/?session_key=${encodeURIComponent(sessionKey())}`)
      .then(r => r.json().then(d => ({ ok: r.ok, d }))).then(({ ok, d }) => { if (stop) return; if (ok) { setCams(d.cameras || []); setError(null); } else setError(d?.error || "Couldn't load the cameras"); })
      .catch(() => {});
    void load();
    const t = setInterval(load, compact ? 2000 : 1200);
    return () => { stop = true; clearInterval(t); };
  }, [uid, token, compact]);
  if (error) return <div style={{ fontSize: 12, color: "#787b86" }}>{error}</div>;
  return (
    <div data-name="game-cameras" style={{ display: "grid", gridTemplateColumns: compact ? "1fr" : "repeat(auto-fill, minmax(140px, 1fr))", gap: 8 }}>
      {cams.filter(c => !compact || c.uid !== uid).map(c => (
        <div key={c.uid} style={{ fontSize: 11 }}>
          <div style={{ position: "relative", aspectRatio: "4 / 3", background: "#000", borderRadius: 6, overflow: "hidden", border: c.disqualified ? "2px solid #f23645" : "1px solid #363a45" }}>
            {c.frame ? <img src={c.frame} alt={`${c.name}'s camera`} style={{ width: "100%", height: "100%", objectFit: "cover", transform: "scaleX(-1)" }} />
              : <div style={{ color: "#787b86", display: "flex", alignItems: "center", justifyContent: "center", height: "100%" }}>No picture</div>}
            {c.frame && c.age !== null && c.age > 8 && <div style={{ position: "absolute", bottom: 2, left: 4, color: "#ffb74d" }}>📡 {Math.round(c.age)}s ago</div>}
          </div>
          <div style={{ display: "flex", gap: 4, marginTop: 2 }}><b style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</b>{c.team && <span style={{ color: "#787b86" }}>{c.team}</span>}</div>
          {manage && c.disqualified && <div style={{ color: "#f23645" }}>{c.disqualified}</div>}
          {manage && !!c.flags?.length && <div style={{ color: "#f7a600" }}>⚠ {c.flags.length} camera flag{c.flags.length > 1 ? "s" : ""}: {c.flags[c.flags.length - 1].detail || c.flags[c.flags.length - 1].kind}</div>}
        </div>
      ))}
    </div>
  );
}

// The organiser: a player's camera flags, snapshots and recording
export function CameraReview({ uid, token, member }: { uid: string; token: string; member: string }) {
  const [files, setFiles] = useState<{ name: string; size: number }[] | null>(null);
  const [open, setOpen] = useState<{ name: string; src: string } | null>(null);
  const base = `${BACKEND_URL}/api/users/games/${encodeURIComponent(uid)}/${encodeURIComponent(token)}/recordings/?member=${encodeURIComponent(member)}&session_key=${encodeURIComponent(sessionKey())}`;
  useEffect(() => { fetch(base).then(r => r.json()).then(d => setFiles(d.files || [])).catch(() => setFiles([])); }, [base]);
  const show = async (name: string) => {
    const b = await fetch(`${base}&name=${encodeURIComponent(name)}`).then(r => r.blob());
    setOpen(o => { if (o) URL.revokeObjectURL(o.src); return { name, src: URL.createObjectURL(b) }; });
  };
  useEffect(() => () => { if (open) URL.revokeObjectURL(open.src); }, [open]);
  if (!files) return <div style={{ fontSize: 12, color: "#787b86" }}>Loading…</div>;
  const snaps = files.filter(f => f.name.startsWith("snap-")), clips = files.filter(f => f.name.startsWith("clip-"));
  const when = (n: string) => { const m = n.match(/snap-(\d+)-(\w+)/); return m ? `${new Date(Number(m[1])).toLocaleTimeString()} · ${m[2]}` : n; };
  return (
    <div data-name="game-camera-review" style={{ fontSize: 12 }}>
      {!files.length && <div style={{ color: "#787b86" }}>No snapshots or recording.</div>}
      {snaps.length > 0 && <div><b>Snapshots</b>{snaps.map(f => <div key={f.name}><button type="button" onClick={() => void show(f.name)} style={{ background: "none", border: "none", color: "#2962ff", cursor: "pointer", padding: 0 }}>{when(f.name)}</button></div>)}</div>}
      {clips.length > 0 && <div style={{ marginTop: 6 }}><b>Recording</b> ({clips.length} × 15 s, {(clips.reduce((a, f) => a + f.size, 0) / 1e6).toFixed(1)} MB)
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>{clips.map((f, i) => <button key={f.name} type="button" onClick={() => void show(f.name)} style={{ fontSize: 11, padding: "1px 6px", cursor: "pointer" }}>{Math.floor(i * 15 / 60)}:{String((i * 15) % 60).padStart(2, "0")}</button>)}</div></div>}
      {open && (open.name.endsWith(".jpg")
        ? <img src={open.src} alt="Snapshot" style={{ width: "100%", marginTop: 6, borderRadius: 6 }} />
        : <video src={open.src} controls autoPlay style={{ width: "100%", marginTop: 6, borderRadius: 6 }} />)}
    </div>
  );
}
