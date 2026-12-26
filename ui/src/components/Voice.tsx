// Notes vocales : on parle, l'ordinateur écrit, on relit et on envoie. Les agents lisent le texte ; l'audio reste à écouter ici.
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { Check, Pause, Play, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { actions, fileUrl, type Voice } from "@/lib/api";
import { installSpeech, listen, speechMode } from "@/lib/speech";
import { clock, store, stored } from "@/lib/util";
import { IconAction, toast } from "./shared";
import { LOCALE, tr } from "@/lib/i18n";

// ---------- Écouter ----------
let playing: HTMLAudioElement | null = null; // une seule voix à la fois
export function VoicePlayer({ v, src }: { v: Voice; src?: string }) {
  const audio = useRef<HTMLAudioElement>(null), raf = useRef(0);
  const [on, setOn] = useState(false), [at, setAt] = useState(0), [rate, setRate] = useState(1);
  const total = v.seconds || 1, bars = v.peaks.length ? v.peaks : Array(40).fill(20);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const follow = () => { const a = audio.current; if (!a) return; setAt(Math.min(a.currentTime, total)); if (!a.paused) raf.current = requestAnimationFrame(follow); };
  const toggle = async () => {
    const a = audio.current!;
    if (!a.paused) return a.pause();
    if (playing !== a) playing?.pause();
    playing = a;
    if (a.ended || at >= total - 0.05) a.currentTime = 0;
    a.playbackRate = rate;
    await a.play().catch(() => toast(tr("This browser can't play this recording."), "error"));
  };
  return (
    <div className="flex items-center gap-2.5 py-0.5">
      <audio ref={audio} src={src ?? fileUrl(v.file)} preload="none" onPlay={() => { setOn(true); follow(); }} onPause={() => setOn(false)} onEnded={() => { setOn(false); setAt(0); }} />
      <button onClick={toggle} aria-label={on ? tr("Pause") : tr("Play the voice note")} className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-transform active:scale-95">{on ? <Pause size={16} fill="currentColor" strokeWidth={0} /> : <Play size={16} fill="currentColor" strokeWidth={0} className="ml-0.5" />}</button>
      <span className="relative flex h-7 items-center gap-[2px]">
        {bars.map((p, i) => <i key={i} className={cn("w-[3px] rounded-full bg-primary transition-opacity", i / bars.length > at / total && "opacity-35")} style={{ height: `${Math.max(12, p)}%` }} />)}
        <input type="range" min={0} max={total} step={0.1} value={at} aria-label={tr("Position in the voice note")} onChange={(e) => { const t = Number(e.target.value); setAt(t); audio.current!.currentTime = t; }} className="absolute inset-0 w-full cursor-pointer opacity-0" />
      </span>
      <span className="min-w-8 text-[12px] text-muted-foreground">{clock(on || at ? at : v.seconds)}</span>
      {on && <button onClick={() => { const r = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1; setRate(r); audio.current!.playbackRate = r; }} aria-label={tr("Playback speed")} className="rounded-full bg-background/70 px-1.5 text-[12px] font-medium">×{rate.toLocaleString(LOCALE)}</button>}
    </div>
  );
}

// ---------- Enregistrer ----------
export interface Take { voice: Voice; url: string; text: string }
const MAX = 15 * 60;
const FORMATS: [string, string][] = [["audio/webm;codecs=opus", ".weba"], ["audio/mp4", ".m4a"], ["audio/ogg;codecs=opus", ".ogg"]];
type Consent = "ask-cloud" | "ask-install" | null;

export function Recorder({ onDone, onCancel }: { onDone: (t: Take, send: boolean) => void; onCancel: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), stop = useRef<(keep: boolean, send?: boolean) => void>(() => onCancel()), heard = useRef("");
  const [text, setText] = useState(""), [seconds, setSeconds] = useState(0), [ask, setAsk] = useState<Consent>(null), [note, setNote] = useState(""), [saving, setSaving] = useState(false), [installing, setInstalling] = useState(false);

  const start = useCallback(async (how: "local" | "cloud" | "none") => {
    setAsk(null);
    const mic = await navigator.mediaDevices?.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).catch(() => null);
    if (!mic) { toast(tr("Microphone unavailable: allow it for this page in the browser."), "error"); return onCancel(); }
    const [mime, ext] = FORMATS.find(([m]) => MediaRecorder.isTypeSupported(m)) ?? ["", ".weba"], rec = new MediaRecorder(mic, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 32_000 }), parts: Blob[] = [], levels: number[] = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    const ctx = new AudioContext(), node = ctx.createAnalyser(), data = new Uint8Array(512);
    node.fftSize = 512;
    ctx.createMediaStreamSource(mic).connect(node);
    const hush = how === "none" ? () => {} : listen(how === "local", (t) => { heard.current = t; setText(t); }, () => setNote(tr("Dictation stopped: you can type the rest.")));
    if (how === "none") setNote(tr("Without dictation: you'll write in a few words what you said."));
    rec.start();
    const began = Date.now();
    let raf = 0, tick = 0;
    // Onde en direct : une barre toutes les 70 ms, la plus récente à droite.
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const now = Date.now();
      if (now - tick < 70) return;
      tick = now;
      node.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += ((v - 128) / 128) ** 2;
      levels.push(Math.min(1, Math.sqrt(sum / data.length) * 4.5));
      const s = (now - began) / 1000, c = canvas.current;
      setSeconds(Math.floor(s));
      if (s > MAX) return stop.current(true);
      if (!c) return;
      const r = devicePixelRatio, w = (c.width = c.clientWidth * r), h = (c.height = c.clientHeight * r), x = c.getContext("2d")!;
      x.fillStyle = getComputedStyle(c).color;
      for (let i = 0; i * 5 * r < w; i++) { const v = levels[levels.length - 1 - i] ?? 0, H = Math.max(2 * r, v * h); x.beginPath(); x.roundRect(w - (i + 1) * 5 * r, (h - H) / 2, 3 * r, H, 1.5 * r); x.fill(); }
    };
    draw();
    stop.current = (keep, send = false) => {
      stop.current = () => {};
      cancelAnimationFrame(raf);
      hush();
      rec.onstop = async () => {
        mic.getTracks().forEach((t) => t.stop());
        ctx.close();
        if (!keep) return;
        const blob = new Blob(parts, { type: mime || "audio/webm" }), length = Math.max(1, Math.round((Date.now() - began) / 1000)), n = 44, top = Math.max(0.05, ...levels);
        const peaks = Array.from({ length: n }, (_, i) => { const part = levels.slice(Math.floor((i * levels.length) / n), Math.max(1, Math.floor(((i + 1) * levels.length) / n))); return Math.round((Math.max(0, ...part) / top) * 100); });
        setSaving(true);
        try {
          const [{ path }] = await Promise.all([actions.upload(new File([blob], `voice${ext}`, { type: blob.type })), new Promise((r) => setTimeout(r, how === "none" ? 0 : 450))]); // les derniers mots arrivent juste après l'arrêt
          onDone({ voice: { file: path, seconds: length, peaks }, url: URL.createObjectURL(blob), text: heard.current }, send);
        } catch (e) { toast((e as Error).message, "error"); onCancel(); }
      };
      rec.stop();
      if (!keep) onCancel();
    };
  }, [onCancel, onDone]);

  const began = useRef(false);
  useEffect(() => {
    if (began.current) return;
    began.current = true;
    speechMode().then((m) => {
      const choice = stored("dictation");
      if (m === "local" || m === "none") start(m);
      else if (choice && choice !== "local") start(choice === "cloud" ? "cloud" : "none");
      else setAsk(m === "download" ? "ask-install" : "ask-cloud");
    });
  }, [start]);
  useEffect(() => () => stop.current(false), []); // la discussion est quittée : le micro se coupe
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); stop.current(false); } else if (e.key === "Enter" && !ask) { e.preventDefault(); stop.current(true, true); } };
    addEventListener("keydown", h, true);
    return () => removeEventListener("keydown", h, true);
  }, [ask]);

  const choose = (v: "cloud" | "off") => { store("dictation", v); start(v === "cloud" ? "cloud" : "none"); };
  if (ask) return (
    <div className="arrive grid gap-2.5 px-3 py-2.5 text-[13.5px]">
      <p className="text-pretty">{ask === "ask-install" ? tr("Your browser can write down what you say without sending it anywhere. It first has to install its dictation, just once.") : tr("To write down what you say, your browser sends your voice to its online service. The recording itself stays on this computer.")}</p>
      <div className="flex flex-wrap gap-2">
        {ask === "ask-install" ? <Button size="sm" disabled={installing} onClick={async () => { setInstalling(true); const ok = await installSpeech(); setInstalling(false); if (ok) start("local"); else { toast(tr("Dictation couldn't be installed."), "error"); setAsk("ask-cloud"); } }}>{installing ? tr("Installing…") : tr("Install dictation")}</Button> : <Button size="sm" onClick={() => choose("cloud")}>{tr("Use this service")}</Button>}
        <Button size="sm" variant="outline" onClick={() => choose("off")}>{tr("Record without dictation")}</Button><Button size="sm" variant="ghost" onClick={onCancel}>{tr("Cancel")}</Button>
      </div>
    </div>
  );
  return (
    <div className="arrive px-1.5 py-1.5">
      <div className="flex items-center gap-2">
        <IconAction label={tr("Discard")} keys={tr("Esc")} onClick={() => stop.current(false)} disabled={saving}><Trash2 /></IconAction>
        <span className="flex items-center gap-1.5 text-[13px] font-medium"><i className="working size-2 rounded-full bg-destructive" />{clock(seconds)}</span>
        <canvas ref={canvas} className="h-8 min-w-0 flex-1 text-primary" aria-hidden="true" />
        <Button size="sm" variant="outline" disabled={saving} onClick={() => stop.current(true)}><Check />{tr("Check it")}</Button>
        <Button size="sm" className="rounded-full px-4" disabled={saving} onClick={() => stop.current(true, true)}>{tr("Send")}</Button>
      </div>
      <p className="max-h-24 overflow-y-auto px-2 pt-1.5 pb-1 text-[13.5px]" aria-live="polite">{text || <span className="text-muted-foreground">{note || tr("I'm listening…")}</span>}{text && note && <span className="block text-[12.5px] text-muted-foreground">{note}</span>}</p>
    </div>
  );
}
