// La voix : dicter (sur l'appareil quand c'est possible), écrire un vocal reçu de Telegram, se faire lire un message.
import { toast } from "sonner";
import { actions, fileUrl, hooks, type Listen } from "./api";
import { store, stored } from "./util";
import { LANG, LOCALE, tr } from "@/lib/i18n";

interface Result { isFinal: boolean; 0: { transcript: string } }
interface Recognition extends EventTarget {
  lang: string; continuous: boolean; interimResults: boolean; processLocally?: boolean;
  start: (track?: MediaStreamTrack) => void; stop: () => void; abort: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<Result> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
}
type Where = { langs: string[]; processLocally: boolean; quality?: string };
interface Ctor { new (): Recognition; available?: (o: Where) => Promise<string>; install?: (o: Where) => Promise<boolean> }
const Speech = (window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: Ctor }).webkitSpeechRecognition;
const here: Where = { langs: [LOCALE], processLocally: true, quality: "dictation" };

// "local" : la voix ne quitte pas l'ordinateur ; "download" : le modèle du navigateur reste à installer ; "cloud" : elle passe par le service du navigateur.
export type Mode = "local" | "download" | "cloud" | "none";
export async function speechMode(): Promise<Mode> {
  if (!Speech) return "none";
  if (!Speech.available) return "cloud";
  const s = await Speech.available(here).catch(() => "unavailable");
  return s === "available" ? "local" : s === "unavailable" || !Speech.install ? "cloud" : "download";
}
export const installSpeech = () => Speech?.install?.(here).catch(() => false) ?? Promise.resolve(false);

// Écoute en continu : `on` reçoit tout le texte compris jusqu'ici. Le navigateur coupe après un silence, on relance tant que l'enregistrement dure.
export function listen(local: boolean, on: (text: string) => void, failed: (why: string) => void) {
  if (!Speech) return () => {};
  const r = new Speech();
  let done = "", live = true;
  Object.assign(r, { lang: LOCALE, continuous: true, interimResults: true });
  if (local) r.processLocally = true;
  r.onresult = (e) => {
    let now = "";
    for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) done = `${done} ${t}`.trim(); else now += t; }
    on(`${done} ${now}`.replace(/\s+/g, " ").trim());
  };
  r.onerror = (e) => { if (e.error !== "no-speech" && e.error !== "aborted") { live = false; failed(e.error); } };
  r.onend = () => { if (live) try { r.start(); } catch { /* déjà relancé */ } };
  try { r.start(); } catch { live = false; }
  return () => { live = false; r.stop(); };
}

// ---------- Vocal reçu de Telegram : cette fenêtre l'écoute sans bruit et l'écrit ----------
// Les navigateurs qui savent dire ce que leur dictée permet (available) savent aussi écouter un enregistrement.
export const canWriteVoices = () => typeof Speech?.available === "function";
export async function writesVoices(): Promise<"local" | "cloud" | null> {
  if (!canWriteVoices() || stored("dictation") === "off") return null;
  return (await speechMode()) === "local" ? "local" : stored("dictation") === "cloud" ? "cloud" : null;
}
// Le service en ligne n'est retenu que si c'est lui qui est proposé au moment du choix.
export async function keepWriting(on: boolean) {
  const mode = on ? await speechMode() : "none";
  if (mode === "download") await installSpeech();
  store("dictation", !on ? "off" : mode === "cloud" ? "cloud" : "local");
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function onListen({ id, file, seconds }: Listen) {
  const how = await writesVoices();
  if (!how || !Speech) return;
  const ctx = new AudioContext();
  if (ctx.state !== "running") await Promise.race([ctx.resume(), wait(800)]); // une page où l'on n'a encore rien fait n'a pas le droit au son
  if (ctx.state !== "running" || !(await actions.takeVoice(id).catch(() => null))?.ok) return void ctx.close(); // une autre fenêtre s'en charge
  const say = toast.loading(tr("Writing out a voice note from Telegram…"));
  let text = "", peaks: number[] = [];
  try {
    const sound = await ctx.decodeAudioData(await (await fetch(fileUrl(file))).arrayBuffer()), data = sound.getChannelData(0), n = 44, size = Math.ceil(data.length / n);
    const tops = Array.from({ length: n }, (_, i) => { let top = 0; for (let k = i * size; k < Math.min(data.length, (i + 1) * size); k += 16) top = Math.max(top, Math.abs(data[k])); return top; }), max = Math.max(0.01, ...tops);
    peaks = tops.map((t) => Math.round((t / max) * 100));
    const out = ctx.createMediaStreamDestination(), src = ctx.createBufferSource(), r = new Speech();
    src.buffer = sound;
    src.connect(out);
    Object.assign(r, { lang: LOCALE, continuous: true, interimResults: true, ...(how === "local" ? { processLocally: true } : {}) });
    await Promise.race([wait((Math.max(seconds, sound.duration) + 12) * 1000), new Promise<void>((done) => {
      r.onresult = (e) => { text = Array.from(e.results, (x) => x[0].transcript).join(" "); };
      r.onend = () => done();
      src.onended = () => setTimeout(() => r.stop(), 800); // les derniers mots arrivent après la fin du son
      r.start(out.stream.getAudioTracks()[0]);
      src.start();
    })]);
  } catch { /* format illisible : le bot demandera le texte */ }
  ctx.close();
  toast.dismiss(say);
  await actions.heardVoice(id, text.replace(/\s+/g, " ").trim(), peaks).catch(() => {});
}
export const startListening = () => { hooks.listen.add((job) => void onListen(job)); };

// ---------- Lecture à voix haute, avec les voix du système ----------
export const speaking = () => "speechSynthesis" in window && speechSynthesis.speaking;
export function speak(text: string) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  if (!text) return;
  const u = new SpeechSynthesisUtterance(text.slice(0, 4000));
  u.lang = LOCALE;
  u.voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith(LANG) && v.localService) ?? null; // une voix de l'appareil : le texte ne part nulle part
  speechSynthesis.speak(u);
}
