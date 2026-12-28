// Dossiers partagés par tous les processus. Une équipe créée avant le changement de nom garde le sien :
// ses messages citent des fichiers par leur chemin complet, et ses sessions encore ouvertes y écrivent.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const before = path.join(os.homedir(), ".agent-bridge");
export const DIR = process.env.DRAH_DIR || (fs.existsSync(path.join(before, "agents")) ? before : path.join(os.homedir(), ".drah-work"));

// Configuration de Claude Code, déplaçable par l'utilisateur.
const moved = process.env.CLAUDE_CONFIG_DIR;
export const CLAUDE_DIR = moved || path.join(os.homedir(), ".claude");
export const CLAUDE_JSON = path.join(moved || os.homedir(), ".claude.json");

// Copies git des agents qui partagent un dossier (copies.js).
export const COPIES = path.join(DIR, "copies");
export const isCopy = (cwd) => trueName(cwd).startsWith(path.join(trueName(DIR), "copies") + path.sep); // git donne le vrai chemin, DIR peut passer par un lien

// Le même dossier peut avoir deux chemins : un lien symbolique (/tmp sous macOS), un nom court de Windows.
const names = new Map();
export function trueName(p) {
  const k = path.resolve(p);
  if (!names.has(k)) {
    let real = k;
    try { real = fs.realpathSync.native(k); } catch { /* dossier absent */ }
    names.set(k, real.toLowerCase());
  }
  return names.get(k);
}
export const samePath = (a, b) => !!a && !!b && trueName(a) === trueName(b);

// Arrête un programme et tout ce qu'il a lancé : sous Windows, tuer un lanceur (npm, codex.js…) laisse tourner ce qu'il y a derrière.
// Ailleurs, un programme lancé avec « detached » est arrêté avec son groupe.
export function killTree(p) {
  if (!p?.pid || p.exitCode !== null) return;
  if (process.platform === "win32") spawn("taskkill", ["/PID", String(p.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => p.kill());
  else try { process.kill(-p.pid, "SIGKILL"); } catch { p.kill(); }
}
