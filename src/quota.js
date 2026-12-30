// Part utilisée des abonnements, tout compris : ce que l'utilisateur fait hors de Drah Work compte aussi. Claude Code la donne quand on la lui demande,
// Codex l'écrit dans ses fichiers de session, Antigravity répond à « agy usage --json ». Aucun appel de modèle, aucun jeton lu.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { checkAgy, claudeSetup, resolveBin } from "./engines.js";
import { killTree } from "./home.js";
import { probe } from "./models.js";
import * as store from "./store.js";
import * as usage from "./usage.js";
import { tr } from "./i18n.js";

const WIN = process.platform === "win32";
const share = (n) => Math.round(Math.min(1, Math.max(0, n)) * 1e4) / 1e4;

// ---------- Claude ----------
const CLAUDE = [["five_hour"], ["seven_day"], ["seven_day", "opus", "Opus"], ["seven_day", "sonnet", "Sonnet"]];
async function claude() {
  const { env, settings } = claudeSetup(), ask = (request_id, subtype, more) => `${JSON.stringify({ type: "control_request", request_id, request: { subtype, ...more } })}\n`;
  const r = await probe("claude", ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--strict-mcp-config", "--no-session-persistence", "--settings", JSON.stringify({ ...settings, disableAllHooks: true })], {
    env, input: ask("hello", "initialize") + ask("usage", "get_usage", { skip_behaviors: true }),
    read(out) {
      for (const line of out.split("\n").slice(0, -1)) {
        let e; try { e = JSON.parse(line).response; } catch { continue; }
        if (e?.request_id !== "usage") continue;
        const { rate_limits: l, rate_limits_available: known } = e.response ?? {};
        if (e.subtype !== "success" || (known && !l)) return { windows: null }; // version qui ne sait pas répondre : on garde ce qu'on savait
        return { windows: !known ? [] : CLAUDE.flatMap(([id, model, group]) => { const w = l[model ? `${id}_${model}` : id], n = w?.utilization_precise ?? w?.utilization; return n == null || (group && n < 1) ? [] : [{ id, used: share(n / 100), until: Date.parse(w.resets_at) || null, ...(group ? { group } : {}) }]; }) };
      }
      return null;
    },
  });
  return r?.windows ?? null;
}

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
const READ = { claude, codex, antigravity }, busy = {}, at = {}, later = {};
async function read(id) {
  at[id] = Date.now();
  const windows = await READ[id]();
  if (windows) usage.set(id, windows); // null : pas de réponse, on garde ce qu'on savait
}
// Lire Codex ne coûte rien. Les deux autres prennent quelques secondes, et Antigravity peut faire clignoter une console sous Windows : pas plus d'une fois
// par `gap`. Une demande venue trop tôt n'est pas perdue : elle est faite à la fin du délai, sinon le dernier travail manquerait au compte.
export const refresh = (engines = Object.keys(READ), gap = 5 * 60_000) => Promise.all([...new Set(engines.map((id) => id || "claude"))].filter((id) => READ[id] && resolveBin(id).found).map((id) => {
  const due = busy[id] || id === "codex" ? 0 : (at[id] || 0) + gap, wait = due - Date.now();
  if (wait > 0) {
    if (due < (later[id]?.due ?? Infinity)) { clearTimeout(later[id]?.timer); later[id] = { due, timer: setTimeout(() => { delete later[id]; void refresh([id], 0); }, wait).unref() }; }
    return null;
  }
  return (busy[id] ??= read(id).catch(() => {}).finally(() => { busy[id] = null; }));
}));
