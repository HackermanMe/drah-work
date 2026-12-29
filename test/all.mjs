// Les suites en parallèle : chacune a son stockage et son port, elles ne se gênent pas.
// Une pour deux processeurs : chacune lance elle-même des agents, git ou un navigateur ; plus nombreuses, elles se voleraient le temps qu'elles mesurent.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const only = process.argv.slice(2); // node test/all.mjs peers discussion : seulement ces suites
const suites = fs.readdirSync(dir).filter((f) => f.endsWith(".mjs") && !["all.mjs", "live.mjs"].includes(f) && (!only.length || only.includes(f.slice(0, -4))));
const LONG = ["branches.mjs", "croisees.mjs", "separation.mjs", "copies.mjs", "flux.mjs"]; // d'abord : partie en dernier, une longue tournerait seule à la fin
suites.sort((a, b) => LONG.includes(b) - LONG.includes(a));
const kept = fs.mkdtempSync(path.join(os.tmpdir(), "drah-tests-")), tmp = `${kept}-lien`; // tout ce que les suites écrivent, effacé à la fin
fs.symlinkSync(kept, tmp, "junction"); // atteint par un lien, comme le dossier temporaire de macOS
const run = (f) => new Promise((done) => {
  const t = Date.now(), p = spawn(process.execPath, [path.join(dir, f)], { windowsHide: true, env: { ...process.env, DRAH_NO_UPDATE: "1", DRAH_LANG: "fr", TEMP: tmp, TMP: tmp, TMPDIR: tmp } });
  let out = "";
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => { out += d; });
  const limit = setTimeout(() => { out += "\nbloquée : arrêtée au bout de 4 minutes"; p.kill(); }, 240_000); // une suite qui attend sans fin se voit, au lieu de figer tout le reste
  p.on("exit", (code, signal) => { clearTimeout(limit); code ??= signal ? 1 : 0; console.log(`${code ? "✗" : "✓"} ${f.replace(".mjs", "")} (${Math.round((Date.now() - t) / 1000)} s)${code ? `\n${out.trim()}\n` : ""}`); done(code || 0); });
});
let failed = false;
await Promise.all(Array.from({ length: Math.min(suites.length, Math.max(2, os.availableParallelism() >> 1)) }, async () => { while (suites.length) if (await run(suites.shift())) failed = true; }));
try { fs.unlinkSync(tmp); fs.rmSync(kept, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* encore ouvert quelque part */ }
process.exit(failed ? 1 : 0);
