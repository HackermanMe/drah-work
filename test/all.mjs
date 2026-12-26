// Toutes les suites en parallèle : chacune a son stockage et son port, elles ne se gênent pas.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const suites = fs.readdirSync(dir).filter((f) => f.endsWith(".mjs") && !["all.mjs", "live.mjs"].includes(f));
const results = await Promise.all(suites.map((f) => new Promise((done) => {
  const t = Date.now(), p = spawn(process.execPath, [path.join(dir, f)], { windowsHide: true, env: { ...process.env, DRAH_LANG: "fr" } });
  let out = "";
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => { out += d; });
  p.on("exit", (code) => { console.log(`${code ? "✗" : "✓"} ${f.replace(".mjs", "")} (${Math.round((Date.now() - t) / 1000)} s)${code ? `\n${out.trim()}\n` : ""}`); done(code || 0); });
})));
process.exit(results.some(Boolean) ? 1 : 0);
