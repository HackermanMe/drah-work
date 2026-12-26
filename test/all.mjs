// Les suites en parallèle : chacune a son stockage et son port, elles ne se gênent pas.
// Jamais plus que de processeurs : sur une petite machine, elles se voleraient le temps qu'elles mesurent.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const suites = fs.readdirSync(dir).filter((f) => f.endsWith(".mjs") && !["all.mjs", "live.mjs"].includes(f));
const run = (f) => new Promise((done) => {
  const t = Date.now(), p = spawn(process.execPath, [path.join(dir, f)], { windowsHide: true, env: { ...process.env, DRAH_LANG: "fr" } });
  let out = "";
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => { out += d; });
  p.on("exit", (code) => { console.log(`${code ? "✗" : "✓"} ${f.replace(".mjs", "")} (${Math.round((Date.now() - t) / 1000)} s)${code ? `\n${out.trim()}\n` : ""}`); done(code || 0); });
});
let failed = false;
await Promise.all(Array.from({ length: Math.min(suites.length, os.availableParallelism()) }, async () => { while (suites.length) if (await run(suites.shift())) failed = true; }));
process.exit(failed ? 1 : 0);
