// Modèles utilisables sur cet ordinateur, demandés à chaque outil : les nouveaux, les anciens encore servis, et ceux d'un autre
// fournisseur branché dans Claude Code (GLM, Bedrock, passerelle…). Aucun appel de modèle, aucun jeton lu.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { options } from "./acp.js";
import { claudeSetup, engineOf, pickOf, resolveBin } from "./engines.js";
import * as store from "./store.js";

const FILE = path.join(store.DIR, "models.json");
let S = null;
const saved = () => (S ??= (() => { try { return store.readJson(FILE, {}); } catch { return {}; } })());
// { id, label, efforts?, ids?, full?, real? } — efforts : niveaux que ce modèle accepte ; ids : quand l'outil a un nom par niveau ;
// full : nom complet derrière un raccourci (« opus ») ; real : modèle que « par défaut » désigne aujourd'hui.
// Rien n'est écrit ici à la main : tant que l'outil n'a pas répondu une première fois, seul « par défaut » est proposé.
export function list(engine) {
  const known = saved()[engine]?.list || [], l = engine !== "antigravity" || known.some((m) => m.ids) ? known : group(known); // liste gardée par une version d'avant
  return [l.find((m) => !m.id) || { id: "", label: "Default model" }, ...l.filter((m) => m.id)];
}
// Un modèle enregistré peut être un raccourci, son nom complet, ou le nom d'un de ses niveaux d'effort.
const find = (l, id) => l.find((m) => m.id === id) || l.find((m) => (m.id && m.full === id) || Object.values(m.ids || {}).includes(id));

// ---------- Les modèles que l'utilisateur permet ----------

// Outil coupé : personne ne s'en sert, même en relais.
export const off = (engine) => store.settings().allowed[engine]?.length === 0;
export function permits(engine, model) {
  const allowed = store.settings().allowed[engine];
  return !allowed || allowed.includes(find(list(engine), model)?.id ?? model);
}
// Un réglage ramené à ce qui est permis : le même, sinon celui de départ de cet outil, sinon le premier permis. « Par défaut » laisse l'outil décider :
// il devient le modèle que ce nom désigne aujourd'hui. not : ceux que cette offre vient de refuser ; null quand il ne reste rien.
export function fit(engine, { model = "", effort = "" }, not = []) {
  const allowed = store.settings().allowed[engine], l = list(engine);
  if (!allowed) return not.includes(model) ? (not.includes("") ? null : { model: "", effort: "" }) : { model, effort };
  if (permits(engine, model) && !not.includes(model)) return { model, effort };
  const s = store.settings(), main = l[0], first = (engine === "claude" ? s.defaults : s.others[engine])?.model || "", real = l.find((m) => m.id && ((main.full && m.full === main.full) || (main.real && m.label === main.real)))?.id;
  const next = [...(model ? [] : [real]), first, real, ...allowed].find((id) => id && permits(engine, id) && !not.includes(id));
  return next ? { model: next, effort: "" } : not.length ? null : { model, effort };
}
// Claude Code applique la même limite à ses propres sous-agents. Son petit modèle de service (résumés de pages…) suit aussi, s'il n'est pas permis.
export function limits() {
  const allowed = store.settings().allowed.claude;
  if (!allowed?.length) return { settings: {}, env: {} };
  const l = list("claude"), names = [...new Set(allowed.flatMap((id) => { const { full } = l.find((m) => m.id === id) || {}; return full?.startsWith("claude-") ? [full] : [id, full].filter(Boolean); }))];
  const { model } = start("claude"), small = permits("claude", "haiku") ? "" : find(l, model)?.full || model;
  return { settings: { availableModels: names, enforceAvailableModels: true }, env: small ? { ANTHROPIC_DEFAULT_HAIKU_MODEL: small } : {} };
}

// Ce qu'un métier demande à son modèle : « strong », celui des chefs d'équipe (peu de tours, mais des décisions que toute l'équipe suit) ; « high », plus de réflexion.
export const JOB_LEVEL = { architect: "strong", security: "strong", tests: "high" };
// Réglage de départ d'un agent, dans les limites de ce que son outil propose : celui que l'utilisateur a choisi pour cet outil, relevé selon le niveau demandé.
export function start(engine, level = "") {
  const s = store.settings(), l = list(engine), lead = pickOf(s.leadModel), { model = "", effort = "" } = engine === "claude" ? s.defaults : s.others[engine] || {};
  if (!level) return fit(engine, { model, effort });
  const id = level !== "strong" ? model : lead.engine === engine ? lead.model : engine === "claude" ? "opus" : model, now = find(l, id) || l[0];
  const more = LEVELS.indexOf(effort) > LEVELS.indexOf("high") ? effort : "high", leveled = now.ids ? now : !now.id && !now.efforts?.length && l.find((m) => m.ids?.[more]);
  if (leveled) return fit(engine, { model: leveled.ids[more] || id, effort: "" });
  return fit(engine, { model: id, effort: now.efforts?.includes(more) ? more : id === model ? effort : "" });
}

// Le plus petit modèle de cet outil, pour ce qui ne demande que quelques phrases.
export function light(engine) {
  if (engine === "claude") return permits(engine, "haiku") ? { model: "haiku", effort: "" } : start(engine);
  const small = list(engine).find((m) => permits(engine, m.id) && /flash|haiku|mini\b|lite|nano|luna|fast/i.test(m.id));
  if (!small) return start(engine);
  return { model: small.ids?.low || small.id, effort: small.efforts?.includes("low") && !small.ids ? "low" : "" };
}

const LEVELS = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"], LEVEL = new RegExp(`^(.+)-(${LEVELS.join("|")})$`);
// Antigravity a un nom par niveau (« …-low », « …-high ») : une seule ligne par modèle, ses niveaux à part. Le premier donné par l'outil est pris d'abord,
// sauf si c'est le plus faible : un agent ne démarre pas au plus bas sans que personne l'ait voulu.
export function group(found) {
  const out = new Map();
  for (const m of found) {
    const [, base, level] = LEVEL.exec(m.id) || [], key = base || m.id, g = out.get(key) || out.set(key, { ...m, first: m }).get(key);
    if (level) (g.ids ??= {})[level] = m.id;
  }
  return [...out.values()].map(({ first, ids, ...g }) => {
    const efforts = LEVELS.filter((l) => ids?.[l]);
    return efforts.length < 2 ? first : { ...g, id: g.id === ids[efforts[0]] && ids.medium || g.id, label: g.label.replace(/\s*\([^()]*\)$/, ""), ids, efforts };
  });
}

// Lance l'outil, lit ce qu'il écrit jusqu'à ce que `read` rende une liste, puis le ferme.
export function probe(engine, args, { input = "", env = {}, read, ms = 20_000 }) {
  const { cmd, pre, shell } = resolveBin(engine);
  return new Promise((done) => {
    const p = spawn(cmd, [...pre, ...args], { cwd: store.DIR, env: { ...process.env, ...env }, shell, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    let out = "";
    const end = (v) => { clearTimeout(timer); done(v); if (p.exitCode === null) { p.stdin.end(); setTimeout(() => { if (p.exitCode === null) p.kill(); }, 1000).unref(); } }, timer = setTimeout(end, ms, null);
    p.stdout.setEncoding("utf8");
    p.stdout.on("data", (d) => { out += d; const v = read(out, false); if (v) end(v); });
    p.stdin.on("error", () => { /* déjà fermé */ });
    p.on("error", () => end(null));
    p.on("close", () => end(read(out, true)));
    if (input) p.stdin.write(input); else p.stdin.end();
  });
}

// Claude Code donne sa liste à l'ouverture d'une session, avant tout message.
function claude() {
  const { env, settings } = claudeSetup();
  return probe("claude", ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--strict-mcp-config", "--no-session-persistence", "--settings", JSON.stringify({ ...settings, disableAllHooks: true })], {
    env, input: `${JSON.stringify({ type: "control_request", request_id: "models", request: { subtype: "initialize" } })}\n`,
    read(out) {
      for (const line of out.split("\n").slice(0, -1)) {
        let e; try { e = JSON.parse(line); } catch { continue; }
        const found = e.type === "control_response" && e.response?.response?.models;
        if (found) return found.map((m) => { const main = m.value === "default"; return { id: main ? "" : m.value, label: main ? "Default model" : m.displayName || m.value, ...(m.resolvedModel ? { full: m.resolvedModel } : {}),
          ...(main && m.resolvedModel ? { real: found.find((x) => x !== m && x.resolvedModel === m.resolvedModel)?.displayName || m.resolvedModel } : {}), ...(m.supportsEffort && m.supportedEffortLevels?.length ? { efforts: m.supportedEffortLevels } : {}) }; });
      }
      return null;
    },
  });
}

// Codex garde sa liste dans un fichier, qu'il met à jour à chaque lancement.
function codex() {
  const j = store.readJson(path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "models_cache.json"), null);
  const found = j?.models?.filter((m) => m.visibility === "list").sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99)).map((m) => ({ id: m.slug, label: m.display_name || m.slug, efforts: (m.supported_reasoning_levels || []).map((l) => l.effort) }));
  return found?.length ? [{ id: "", label: "Default model", efforts: found[0].efforts.filter((l) => found.every((m) => m.efforts.includes(l))) }, ...found] : null;
}

const antigravity = () => probe("antigravity", ["models"], {
  env: { AGY_CLI_DISABLE_AUTO_UPDATE: "true" },
  read: (out, over) => (over ? group(out.split(/\r?\n/).map((l) => l.split("\t")).filter(([id, label]) => /^[\w.:/-]+$/.test(id) && label).map(([id, label]) => ({ id, label: label.trim() }))) : null),
});

// « gemini-2.5-pro (gemini-2.5-pro) », un par ligne. « auto » est déjà « par défaut ».
const gemini = () => probe("gemini", ["--list-models"], {
  read: (out, over) => (over ? [...out.matchAll(/^([a-z][\w.-]*) \((.+)\)\r?$/gm)].filter((x) => x[1] !== "auto").map(([, id, label]) => ({ id, label })) : null),
});

function keep(id, found) {
  S = { ...saved(), [id]: { at: Date.now(), list: [...new Map(found.map((m) => [m.id, m])).values()].slice(0, 150) } };
  fs.writeFileSync(FILE, JSON.stringify(S));
}

// Un agent ACP dit ce qu'il propose à l'ouverture de chaque conversation : sa liste se remplit en travaillant. Ses niveaux d'effort dépendent
// souvent du modèle : ils sont retenus pour celui qui est en place (id ; « » : celui par défaut).
export function learn(engine, { id, models, now, efforts = [] }) {
  const old = saved()[engine]?.list || [], fine = efforts.filter((l) => /^[a-z]{1,12}$/.test(l)), levels = fine.length > 1 ? { efforts: fine } : {};
  const all = models?.length ? [{ id: "", label: "Default model", real: models.find((m) => m.id === now)?.name }, ...models.map((m) => ({ ...old.find((x) => x.id === m.id), id: m.id, label: m.name || m.id }))] : old.length ? old : [{ id: "", label: "Default model" }];
  const next = all.map((m) => (m.id === id || (!id && m.id === now) ? { ...m, ...levels } : m));
  if (JSON.stringify(next) !== JSON.stringify(old)) keep(engine, next);
}
// La même liste, demandée avant tout travail. Seulement quand l'utilisateur choisit cet outil : pas connecté, il pourrait vouloir ouvrir sa page de connexion.
export async function look(engine) {
  const { acp } = engineOf(engine), { cmd, pre, shell, found } = resolveBin(engine);
  if (!acp || !found || busy[engine] || Date.now() - (saved()[engine]?.at || 0) < 10 * 60_000) return;
  busy[engine] = true;
  try {
    const p = spawn(cmd, [...pre, ...acp], { cwd: store.DIR, shell, detached: process.platform !== "win32", stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    const said = await options(p, store.DIR);
    if (said.models.length) learn(engine, { id: "", ...said }); else keep(engine, [{ id: "", label: "Default model", fixed: true }]); // il choisit seul : Copilot gratuit, par exemple
  } finally { busy[engine] = false; }
}

const READ = { claude, codex, antigravity, gemini }, GAP = { claude: 10 * 60_000, codex: 60_000, antigravity: 12 * 36e5, gemini: 12 * 36e5 }, busy = {};
export async function refresh(engines = Object.keys(READ), onChange = () => {}) {
  await Promise.all(engines.filter((id) => READ[id] && !busy[id] && resolveBin(id).found && Date.now() - (saved()[id]?.at || 0) > GAP[id]).map(async (id) => {
    busy[id] = true;
    try {
      const found = await READ[id]();
      if (!found?.length) return;
      const before = JSON.stringify(saved()[id]?.list);
      keep(id, found);
      if (JSON.stringify(S[id].list) !== before) onChange();
    } catch { /* outil occupé ou réponse illisible : on garde ce qu'on savait */ } finally { busy[id] = false; }
  }));
}
