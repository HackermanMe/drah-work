// Vocal reçu de Telegram : une fenêtre d'Agent Bridge ouverte sur l'ordinateur l'écoute et l'écrit, avec la dictée que l'utilisateur a déjà acceptée.
// Aucun modèle n'est chargé ici : sans fenêtre pour écouter, le pont demande le texte.
import { EventEmitter } from "node:events";

export const events = new EventEmitter();
const OFFER_MS = Number(process.env.BRIDGE_HEAR_MS) || 2500; // le temps qu'une fenêtre se propose
const jobs = new Map();
let last = Date.now();

// → { text, peaks } ou null si personne n'a pu l'écrire.
export function transcribe({ file, seconds = 0 }) {
  return new Promise((resolve) => {
    const id = ++last, end = (r) => { clearTimeout(jobs.get(id)?.timer); jobs.delete(id); resolve(r?.text?.trim() ? r : null); };
    jobs.set(id, { end, seconds, taken: false, timer: setTimeout(end, OFFER_MS) });
    events.emit("listen", { id, file, seconds });
  });
}

// La première fenêtre qui se propose écoute ; les autres laissent faire.
export function take(id) {
  const j = jobs.get(Number(id));
  if (!j || j.taken) return false;
  clearTimeout(j.timer);
  Object.assign(j, { taken: true, timer: setTimeout(j.end, (j.seconds * 1.5 + 20) * 1000) });
  return true;
}
export const done = (id, result) => jobs.get(Number(id))?.end(result);
