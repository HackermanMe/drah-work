// Un seul guetteur par processus : prévient dès qu'un fichier de l'équipe change (message, agent, tâche, contrat, réglage).
// Un passage régulier prend le relais là où le système de fichiers ne prévient pas (disque réseau, Linux ancien).
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { DIR } from "./store.js";

const BACKUP_MS = 3000;
export const changes = new EventEmitter();
changes.setMaxListeners(100);

let timer = null, started = false;
const soon = () => { timer ??= setTimeout(() => { timer = null; changes.emit("change"); }, 15); };

export function watch() {
  if (started) return;
  started = true;
  for (const [dir, deep] of [[".", false], ["agents", false], ["cursors", false], ["tasks", false], ["notes", true]]) {
    try {
      fs.watch(path.join(DIR, dir), { recursive: deep }, (_, f) => { if (!/\.(lock|tmp|log)$/.test(f || "")) soon(); })
        .on("error", () => { /* dossier supprimé ou surveillance refusée : le passage régulier suffit */ }).unref();
    } catch { /* idem */ }
  }
  setInterval(soon, BACKUP_MS).unref();
}
