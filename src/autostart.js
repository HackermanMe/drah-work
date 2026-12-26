// Démarrage du moteur à l'ouverture de session Windows (clé Run de l'utilisateur, sans droits d'administrateur).
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tr } from "./i18n.js";

const NAME = process.env.DRAH_AUTOSTART_NAME || "DrahWork";
const BEFORE = process.env.DRAH_AUTOSTART_NAME ? `${NAME}Avant` : "AgentBridge"; // nom de l'entrée avant la version 5
const BASE = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion";
const RUN = `${BASE}\\Run`, APPROVED = `${BASE}\\Explorer\\StartupApproved\\Run`;
const reg = (...args) => spawnSync("reg", args, { encoding: "utf8", windowsHide: true });

export const supported = process.platform === "win32";
// conhost --headless : aucune fenêtre de terminal n'apparaît à l'ouverture de session.
export const command = () => `conhost.exe --headless "${process.execPath}" "${path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "bin", "drah.js")}" start`;

let cached; // l'état de l'interface est recalculé en continu : on ne relit le registre qu'au démarrage et au changement
function read(name = NAME) {
  if (!supported) return null; // null : pas proposé sur ce système
  if (reg("query", RUN, "/v", name).status !== 0) return false;
  // Désactivé depuis le Gestionnaire des tâches : l'entrée reste, mais un indicateur impair la neutralise.
  const flag = /REG_BINARY\s+([0-9A-F]{2})/i.exec(reg("query", APPROVED, "/v", name).stdout || "")?.[1];
  return !flag || parseInt(flag, 16) % 2 === 0;
}
export const enabled = () => (cached === undefined ? (cached = read()) : cached);

export function setAutostart(on) {
  if (!supported) throw new Error(tr("Starting with the computer is only available on Windows."));
  reg("delete", APPROVED, "/v", NAME, "/f"); // efface une désactivation du Gestionnaire des tâches
  const r = on ? reg("add", RUN, "/v", NAME, "/t", "REG_SZ", "/d", command(), "/f") : reg("delete", RUN, "/v", NAME, "/f");
  cached = read();
  if (cached !== !!on) throw new Error(tr("Windows refused the change: {0}", (r.stderr || "").trim() || tr("unknown reason")));
  return cached;
}

// Après une mise à jour : une entrée active doit lancer cette version-ci, d'où qu'elle vienne.
export function renew() {
  if (!supported) return;
  const was = read() || read(BEFORE);
  for (const key of [RUN, APPROVED]) reg("delete", key, "/v", BEFORE, "/f");
  if (was) setAutostart(true);
}
