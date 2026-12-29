// node upgrade.js <nouvelle> <ancienne> : installe la nouvelle version, la fait démarrer, et remet l'ancienne si elle ne répond pas.
// Un processus à part : il survit au moteur qu'il remplace. Tout est chargé d'emblée, ses propres fichiers vont changer.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DIR } from "./home.js";
import { ping } from "./client.js";
import { npm, REGISTRY } from "./npm.js";

const [next, before] = process.argv.slice(2), ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), DRAH = path.join(ROOT, "bin", "drah.js");
const log = (text) => console.log(new Date().toISOString(), "[update]", text);
// Aucun script d'installation n'est lancé : nos paquets n'en ont pas besoin.
const put = (version) => npm(["install", "-g", `drah-work@${version}`, "--ignore-scripts", "--no-audit", "--no-fund", `--registry=${REGISTRY}`], 5 * 60_000);
const drah = (...args) => spawnSync(process.execPath, [DRAH, ...args], { cwd: DIR, encoding: "utf8", windowsHide: true, timeout: 60_000 });
// `drah start` attend déjà une dizaine de secondes : s'il renonce, l'équipe ne reste pas arrêtée beaucoup plus longtemps.
const runs = async (version) => { const end = Date.now() + (drah("start").status === 0 ? 15_000 : 4000); while ((await ping())?.version !== version) { if (Date.now() > end) return false; await new Promise((r) => setTimeout(r, 300)); } return true; };

let why = "";
try {
  await put(next);
  if (drah("version").stdout?.trim() !== next) why = "it doesn't start";
} catch (e) { why = e.message; }
if (!why && (await runs(next))) { log(`${next} is running`); process.exit(0); }
fs.writeFileSync(path.join(DIR, "update.json"), JSON.stringify({ version: next, at: Date.now() }));
log(`${next} failed (${why || "its engine doesn't answer"}), back to ${before}`);
try { if (drah("version").stdout?.trim() !== before) await put(before); } catch (e) { log(e.message); }
if (!(await ping())) drah("start");
process.exit(1);
