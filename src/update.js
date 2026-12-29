// Mise à jour automatique. Le moteur demande à npm s'il existe une version plus récente, vérifie qu'elle vient de notre dépôt,
// puis attend que personne ne travaille : l'équipe s'arrête quelques secondes, garde sa mémoire et reprend. upgrade.js fait le remplacement.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";
import * as store from "./store.js";
import * as runtime from "./runtime.js";
import { reviewing } from "./review.js";
import { samePath } from "./home.js";
import { newer, VERSION } from "./client.js";
import { npm, REGISTRY } from "./npm.js";

export const events = new EventEmitter();
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), FILE = path.join(store.DIR, "update.json");
const REPO = "https://github.com/HackermanMe/drah-work", WORKFLOW = ".github/workflows/publish.yml";
const EVERY = Number(process.env.DRAH_UPDATE_MS) || 15 * 60_000, CALM = Math.min(5000, EVERY), RETRY = 6 * 36e5;
const log = (text) => console.log(new Date().toISOString(), "[update]", text);

let found = null; // { version, step: "waiting" | "installing" | "manual", command? }
export const state = () => found;
const set = (next) => { if (JSON.stringify(next) !== JSON.stringify(found)) { found = next; events.emit("change"); } };

// ---------- Une version plus récente, et vraiment de nous ----------

const get = async (url) => { const r = await fetch(url, { signal: AbortSignal.timeout(15_000) }); if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); };
// npm garde la preuve de fabrication de chaque version : elle doit sortir de notre dépôt GitHub, par le fichier qui publie. Un compte npm volé ne suffit donc pas.
async function proven(version, dist) {
  if (!dist?.attestations?.provenance) return false;
  const { attestations = [] } = await get(`${REGISTRY}/-/npm/v1/attestations/drah-work@${version}`);
  return attestations.some((a) => {
    if (a.predicateType !== "https://slsa.dev/provenance/v1") return false;
    const p = JSON.parse(Buffer.from(a.bundle.dsseEnvelope.payload, "base64").toString("utf8")), from = p.predicate?.buildDefinition?.externalParameters?.workflow;
    const sum = p.subject?.find((s) => s.name === `pkg:npm/drah-work@${version}`)?.digest?.sha512;
    return from?.repository === REPO && from.path === WORKFLOW && !!sum && dist.integrity === `sha512-${Buffer.from(sum, "hex").toString("base64")}`;
  });
}

// ---------- Comment ce Drah Work a été installé ----------

const MANAGERS = [[/[\\/]\.?volta[\\/]/i, "volta install drah-work"], [/[\\/]\.?pnpm[\\/]/i, "pnpm add -g drah-work@latest"], [/[\\/]\.bun[\\/]/i, "bun add -g drah-work@latest"], [/[\\/]yarn[\\/]/i, "yarn global add drah-work@latest"]];
// "" : rien à mettre à jour (dépôt cloné, simple essai avec npx). auto : npm peut le remplacer. Sinon, la commande que l'utilisateur doit lancer.
export async function how() {
  if (fs.existsSync(path.join(ROOT, ".git")) || /[\\/]_npx[\\/]/.test(ROOT)) return "";
  const other = MANAGERS.find(([re]) => re.test(ROOT)), plain = "npm install -g drah-work@latest";
  if (other) return other[1];
  const r = await npm(["root", "-g"], 30_000).catch(() => null), globals = r?.out.trim().split(/\r?\n/).at(-1);
  if (!globals || !samePath(path.join(globals, "drah-work"), ROOT)) return plain;
  try { for (const d of [globals, ROOT]) fs.accessSync(d, fs.constants.W_OK); } catch { return process.platform === "win32" ? plain : `sudo ${plain}`; }
  return "auto";
}

// ---------- Au bon moment ----------

const working = () => reviewing() || store.agents().some((a) => a.hosted && !a.remote && ["busy", "starting"].includes(runtime.get(a.name).state));
let way = null, calm = 0, checked = 0, looking = false, doubt = "";

async function look(now = Date.now()) {
  if (looking || found?.step === "installing") return;
  looking = true;
  try {
    way ??= await how();
    if (!way) return;
    checked = now;
    const { version, dist } = await get(`${REGISTRY}/drah-work/latest`);
    if (!/^\d+\.\d+\.\d+$/.test(version) || !newer(version, VERSION)) return set(null);
    if (found?.version === version) return;
    const failed = store.readJson(FILE, {});
    if (failed.version === version && now - failed.at < RETRY) return;
    if (!(await proven(version, dist))) { if (doubt !== version) log(`${version} ignored: npm has no proof that it was built from ${REPO}`); doubt = version; return; }
    log(`${version} found`);
    set(way === "auto" ? { version, step: "waiting" } : { version, step: "manual", command: way });
  } catch (e) { log(e.message); /* hors ligne : au prochain passage */ } finally { looking = false; }
}

// Remplacée pendant que l'équipe travaille, elle perdrait un tour ; ici, les messages qui arrivent attendent le nouveau moteur.
export function install() {
  if (found?.step !== "waiting") return;
  const { version } = found;
  set({ version, step: "installing" });
  runtime.hold(true);
  log(`installing ${version}`);
  const out = fs.openSync(path.join(store.DIR, "logs", "hub.log"), "a");
  const p = spawn(process.execPath, [path.join(ROOT, "src", "upgrade.js"), version, VERSION], { cwd: store.DIR, detached: true, stdio: ["ignore", out, out], windowsHide: true });
  const back = (why) => { store.writeJson(FILE, { version, at: Date.now() }); log(`${version} not installed: ${why}`); set(null); runtime.hold(false); };
  p.on("error", (e) => back(e.message));
  p.on("exit", (code) => back(`code ${code}`)); // réussie, c'est ce moteur-ci qui s'arrête le premier
  fs.closeSync(out);
}

const onDisk = () => store.readJson(path.join(ROOT, "package.json"), {}).version || VERSION;

export function start() {
  if (process.env.DRAH_NO_UPDATE || process.env.CI) return;
  fs.mkdirSync(path.join(store.DIR, "logs"), { recursive: true });
  const tick = async () => {
    if (Date.now() - checked >= EVERY) await look();
    const ready = found?.step === "waiting", there = way && found?.step !== "installing" && newer(onDisk(), VERSION); // installée à la main : il ne reste qu'à la faire démarrer
    calm = (ready || there) && !working() ? calm + 1 : 0;
    if (calm < 2) return; // deux fois de suite : pas entre deux messages d'un même travail
    calm = 0;
    if (there) spawn(process.execPath, [path.join(ROOT, "bin", "drah.js"), "start"], { cwd: store.DIR, detached: true, stdio: "ignore", windowsHide: true }).unref();
    else install();
  };
  setInterval(() => void tick().catch((e) => log(e.message)), CALM).unref();
}
