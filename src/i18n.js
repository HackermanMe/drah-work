// Les textes sont en anglais dans le code et en français dans fr.js. Langue : celle des réglages, sinon celle de l'ordinateur.
import fs from "node:fs";
import path from "node:path";
import { DIR } from "./home.js";
import FR from "./fr.js";

const SYSTEM = Intl.DateTimeFormat().resolvedOptions().locale;
let at = 0, choice = "";
export function lang() {
  if (Date.now() - at > 1000) { // relue souvent : la commande, le moteur et chaque session d'agent sont des processus différents
    at = Date.now();
    try { choice = JSON.parse(fs.readFileSync(path.join(DIR, "settings.json"), "utf8")).language || ""; } catch { choice = ""; }
  }
  return choice || process.env.DRAH_LANG || (SYSTEM.startsWith("fr") ? "fr" : "en");
}
export const reread = () => { at = 0; }; // le réglage vient de changer
export const locale = () => (lang() === "fr" ? "fr-FR" : SYSTEM.startsWith("en") ? SYSTEM : "en-US");
export const inFrench = () => lang() === "fr";
export const language = () => (inFrench() ? "French" : "English"); // pour les consignes des agents, écrites en anglais

export const tr = (text, ...args) => ((inFrench() && FR[text]) || text).replace(/\{(\d)\}/g, (_, i) => args[i] ?? "");
export const trn = (n, one, many, ...args) => tr((inFrench() ? n > 1 : n !== 1) ? many : one, n, ...args);
export const quoted = (text) => (inFrench() ? `« ${text} »` : `“${text}”`);

const clock = (d) => new Date(d).toLocaleTimeString(locale(), { hour: inFrench() ? "2-digit" : "numeric", minute: "2-digit" });
export const when = (d) => `${new Date(d).toDateString() === new Date().toDateString() ? "" : `${new Date(d).toLocaleDateString(locale(), { weekday: "long" })} `}${inFrench() ? "à" : "at"} ${clock(d)}`;
