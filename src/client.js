// Accès au moteur Drah Work (hub + superviseur) depuis les serveurs MCP et la CLI.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { DIR } from "./store.js";

export const VERSION = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "package.json"), "utf8")).version;
export const PORT = Number(process.env.DRAH_PORT) || 7777;
export const HUB_URL = `http://localhost:${PORT}`;

const TOKEN_FILE = path.join(DIR, "token");
export const TOKEN = fs.existsSync(TOKEN_FILE) ? fs.readFileSync(TOKEN_FILE, "utf8").trim()
  : (() => { const t = crypto.randomBytes(24).toString("hex"); fs.writeFileSync(TOKEN_FILE, t); return t; })();

export async function call(route, body, timeoutMs = 10_000) {
  const r = await fetch(`http://127.0.0.1:${PORT}${route}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { connection: "close", "content-type": "application/json", "x-bridge-token": TOKEN },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

// Repère du code présent sur le disque : un moteur lancé avant une mise à jour porte parfois le même numéro de version (dépôt cloné, version pas encore sortie).
export function codeMark() {
  const dir = path.dirname(fileURLToPath(import.meta.url)), h = crypto.createHash("sha1");
  for (const f of fs.readdirSync(dir).sort()) h.update(fs.readFileSync(path.join(dir, f)));
  return h.digest("hex").slice(0, 12);
}

// Une version finale est plus récente que ses essais : 5.0.0 après 5.0.0-rc.1, ce qu'un simple tri de textes ne voit pas.
export function newer(a, b) {
  const [[x, pre], [y, other]] = [a, b].map((v) => { const [n, ...rest] = String(v).split("-"); return [n.split(".").map(Number), rest.join("-")]; });
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return pre && other ? pre.localeCompare(other, "en", { numeric: true }) > 0 : !pre && !!other;
}

export async function ping() {
  try { return await call("/api/ping", undefined, 1500); } catch { return null; }
}

// Démarre le moteur en arrière-plan s'il ne tourne pas, ou remplace une version plus ancienne. Jamais l'inverse : une session
// ouverte avant une mise à jour a encore l'ancien code en mémoire, et redémarrerait toute l'équipe à chaque question.
// code : celui que la commande `drah` vient de lire ; à version égale, un moteur qui tourne avec un autre est remplacé aussi.
export async function ensureDaemon({ wait = true, code = "" } = {}) {
  let p = await ping();
  if (p && (newer(VERSION, p.version) || (code && p.version === VERSION && p.code !== code))) {
    try { await call("/api/shutdown", { version: VERSION }, 3000); } catch { /* déjà arrêté */ }
    for (let i = 0; i < 30 && (await ping()); i++) await new Promise((r) => setTimeout(r, 200));
    p = null;
  }
  if (p) return true;
  const daemon = path.join(path.dirname(fileURLToPath(import.meta.url)), "daemon.js");
  fs.mkdirSync(path.join(DIR, "logs"), { recursive: true });
  const out = fs.openSync(path.join(DIR, "logs", "hub.log"), "a");
  const env = { ...process.env };
  for (const k of ["DRAH_HOSTED", "DRAH_AGENT", "DRAH_CHANNELS", "DRAH_FORK"]) delete env[k];
  spawn(process.execPath, [daemon], { detached: true, stdio: ["ignore", out, out], windowsHide: true, env }).unref();
  if (!wait) return true;
  for (let i = 0; i < 50; i++) { if (await ping()) return true; await new Promise((r) => setTimeout(r, 200)); }
  return false;
}
