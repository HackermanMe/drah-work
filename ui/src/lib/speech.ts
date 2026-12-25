// La voix : dicter (sur l'appareil quand c'est possible) et se faire lire un message.
interface Result { isFinal: boolean; 0: { transcript: string } }
interface Recognition extends EventTarget {
  lang: string; continuous: boolean; interimResults: boolean; processLocally?: boolean;
  start: (track?: MediaStreamTrack) => void; stop: () => void; abort: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<Result> }) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
}
type Where = { langs: string[]; processLocally: boolean; quality?: string };
interface Ctor { new (): Recognition; available?: (o: Where) => Promise<string>; install?: (o: Where) => Promise<boolean> }
const Speech = (window as unknown as { SpeechRecognition?: Ctor; webkitSpeechRecognition?: Ctor }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: Ctor }).webkitSpeechRecognition;
const here: Where = { langs: ["fr-FR"], processLocally: true, quality: "dictation" };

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
  Object.assign(r, { lang: "fr-FR", continuous: true, interimResults: true });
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

// ---------- Lecture à voix haute, avec les voix du système ----------
export const speaking = () => "speechSynthesis" in window && speechSynthesis.speaking;
export function speak(text: string) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  if (!text) return;
  const u = new SpeechSynthesisUtterance(text.slice(0, 4000));
  u.lang = "fr-FR";
  u.voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith("fr") && v.localService) ?? null; // une voix de l'appareil : le texte ne part nulle part
  speechSynthesis.speak(u);
}
