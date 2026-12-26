// Part utilisée des abonnements ChatGPT et Gemini. Claude Code la donne de lui-même à chaque session ; les deux autres se lisent :
// Codex l'écrit dans ses fichiers de session, Antigravity répond à « agy usage --json ». Aucun appel de modèle, aucun jeton lu.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { checkAgy, resolveBin } from "./engines.js";
import * as store from "./store.js";
import * as usage from "./usage.js";
import { tr } from "./i18n.js";

const WIN = process.platform === "win32";
const share = (n) => Math.round(Math.min(1, Math.max(0, n)) * 1e4) / 1e4;

// ---------- ChatGPT ----------
const CODEX_SPAN = { 5: "five_hour", 168: "seven_day", 720: "month" }; // durée en heures
const codexWindow = (w) => { const h = Math.round(w.window_minutes / 60); return { id: CODEX_SPAN[h] || `${h} h`, used: share(w.used_percent / 100), until: w.resets_at ? w.resets_at * 1000 : null }; };

// Le dernier relevé est vers la fin du fichier. Les limites propres à un modèle s'écrivent au même endroit, sous un autre nom.
async function lastReading(file) {
  const h = await fs.open(file);
  let text;
  try {
    const { size } = await h.stat(), buf = Buffer.alloc(Math.min(size, 1024 * 1024));
    await h.read(buf, 0, buf.length, size - buf.length);
    text = buf.toString("utf8");
  } finally { await h.close(); }
  for (const line of text.split("\n").reverse()) {
    if (!line.includes('"rate_limits"')) continue;
    let e; try { e = JSON.parse(line); } catch { continue; } // première ligne, coupée
    const l = e.payload?.rate_limits;
    if ((l?.primary || l?.secondary) && (l.limit_id ?? "codex") === "codex") return { at: Date.parse(e.timestamp) || 0, windows: [l.primary, l.secondary].filter(Boolean).map(codexWindow) };
  }
  return null;
}

async function codex() {
  const root = path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "sessions");
  const names = (await fs.readdir(root, { recursive: true }).catch(() => [])).filter((n) => /rollout-[^\\/]*\.jsonl$/.test(n));
  // Une session reprise continue dans son fichier d'origine : on se fie à la date d'écriture, pas au nom.
  const files = await Promise.all(names.map(async (n) => { const file = path.join(root, n); return { file, at: (await fs.stat(file).catch(() => null))?.mtimeMs || 0 }; }));
  const found = await Promise.all(files.sort((a, b) => b.at - a.at).slice(0, 8).map((f) => lastReading(f.file).catch(() => null)));
  const windows = found.filter(Boolean).sort((a, b) => b.at - a.at)[0]?.windows || [];
  return windows.some((w) => !w.until || w.until > Date.now()) ? windows : []; // tout est reparti de zéro depuis : ce relevé ne dit plus rien
}

// ---------- Gemini ----------
const AGY_SPAN = { "5h": "five_hour", weekly: "seven_day", monthly: "month" }, ORDER = ["five_hour", "seven_day", "month"];

// Antigravity compte à part les modèles Claude et GPT qu'il sert aussi : on ne les montre que s'ils sont entamés.
function agyWindows(j) {
  const groups = j.command?.data?.groups || j.data?.groups || j.groups || [], main = groups.find((g) => /^gemini( models?)?$/i.test(g.name)) || groups[0];
  return groups.flatMap((g) => (g.buckets || []).flatMap((b) => {
    const left = b.remaining_fraction ?? b.remainingFraction, used = share(1 - left);
    if (b.disabled || left == null || (g !== main && used < 0.01)) return []; // valeur absente : inconnue, pas zéro
    return [{ id: AGY_SPAN[b.window] || b.window || b.id, used, until: Date.parse(b.reset_time ?? b.resetTime) || null, ...(g === main ? {} : { group: String(g.name).replace(/\s+models?$/i, "").replace(/\s+and\s+/gi, tr(" and ")) }) }];
  })).sort((a, b) => !!a.group - !!b.group || ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
}

function killTree(p) {
  if (!p.pid || p.exitCode !== null) return;
  if (WIN) spawn("taskkill", ["/PID", String(p.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => p.kill());
  else try { process.kill(-p.pid, "SIGKILL"); } catch { p.kill("SIGKILL"); }
}

// La commande démarre les serveurs MCP configurés, les laisse ouverts, et met des secondes à sortir une fois la réponse écrite :
// lancée depuis notre dossier de données (aucun serveur de projet), elle est fermée avec tout ce qu'elle a ouvert dès que la réponse est complète.
function antigravity() {
  const bin = resolveBin("antigravity");
  checkAgy(bin); // trop ancien : lève
  return new Promise((done) => {
    const p = spawn(bin.cmd, [...bin.pre, "usage", "--json"], { cwd: store.DIR, env: { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: "true" }, stdio: ["ignore", "pipe", "ignore"], windowsHide: true, detached: !WIN });
    const end = (v) => { clearTimeout(timer); done(v); killTree(p); }, timer = setTimeout(end, 20_000, null);
    let out = "";
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (d) => { out += d; let j; try { j = JSON.parse(out); } catch { return; } end(agyWindows(j)); }); // illisible : la suite arrive
    p.on("error", () => end(null));
    p.on("close", () => end([])); // rien d'écrit : compte non connecté, ou clé d'API, qui n'a pas de limite à montrer
  });
}

// ---------- Relevé ----------
const READ = { codex, antigravity }, busy = {};
let agyAt = 0;
async function read(id) {
  if (id === "antigravity") agyAt = Date.now();
  const windows = await READ[id]();
  if (windows) usage.set(id, windows); // null : pas de réponse, on garde ce qu'on savait
}
// Lire Codex ne coûte rien. Antigravity prend quatre secondes et peut faire clignoter une console sous Windows : pas plus d'une fois par `gap`.
export const refresh = (engines = Object.keys(READ), gap = 10 * 60_000) => Promise.all(engines
  .filter((id) => READ[id] && resolveBin(id).found && (id !== "antigravity" || busy[id] || Date.now() - agyAt >= gap))
  .map((id) => (busy[id] ??= read(id).catch(() => {}).finally(() => { busy[id] = null; }))));
