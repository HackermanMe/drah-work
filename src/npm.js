// npm, lancé sans terminal et sans dépendre du PATH : celui qui accompagne le Node.js en cours.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

export const REGISTRY = process.env.DRAH_NPM_REGISTRY || "https://registry.npmjs.org"; // autre adresse : les tests
const CLI = path.join("node_modules", "npm", "bin", "npm-cli.js");
function cli() {
  if (process.env.DRAH_NPM_CLI) return process.env.DRAH_NPM_CLI;
  const here = path.dirname(fs.realpathSync(process.execPath)), near = [here, path.join(here, "..", "lib"), path.join(here, "..", "libexec", "lib"), path.dirname(process.execPath), path.join(path.dirname(process.execPath), "..", "lib")].map((d) => path.join(d, CLI)).find((f) => fs.existsSync(f));
  if (near) return near;
  for (const d of (process.env.PATH || process.env.Path || "").split(path.delimiter)) for (const f of [path.join(d, CLI), path.join(d, "npm")]) {
    try { const real = fs.realpathSync(f); if (real.endsWith("npm-cli.js")) return real; } catch { /* pas ici */ }
  }
  throw new Error("npm not found");
}

export const npm = (args, ms) => new Promise((ok, ko) => {
  const p = spawn(process.execPath, [cli(), ...args], { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let out = "", err = "";
  const timer = setTimeout(() => p.kill(), ms);
  p.stdout.on("data", (d) => { out += d; });
  p.stderr.on("data", (d) => { err = (err + d).slice(-2000); });
  p.on("error", (e) => { clearTimeout(timer); ko(e); });
  p.on("close", (code) => { clearTimeout(timer); code === 0 ? ok({ out }) : ko(new Error(err.trim() || `npm: code ${code}`)); });
});
