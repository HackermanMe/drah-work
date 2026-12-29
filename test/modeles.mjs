// Modèles, mémoire et abonnements : la vraie liste de chaque outil, un autre fournisseur dans Claude Code, une conversation qui ne grossit pas
// sans fin, le relais automatique et une équipe sans Claude. Faux CLI, stockage isolé.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const fake = (n) => path.join(path.dirname(fileURLToPath(import.meta.url)), "fake", n), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-modeles-")), at = (...p) => path.join(tmp, ...p);
Object.assign(process.env, { DRAH_DIR: at("data"), DRAH_NO_SCOPE: "1", DRAH_NO_TELEGRAM: "1", DRAH_NO_DAEMON: "1", DRAH_PORT: String(20000 + (process.pid % 20000)), DRAH_GRACE_MS: "0", CODEX_HOME: at("codex"), CLAUDE_CONFIG_DIR: at("claude"), FAKE_OUT: at("appels.jsonl"), FAKE_LIMIT: at("limite"),
  DRAH_CLAUDE_BIN: fake("claude.mjs"), DRAH_ANTIGRAVITY_BIN: fake("agy.mjs"), DRAH_CODEX_BIN: fake("codex.mjs"), DRAH_GEMINI_BIN: fake("gemini.mjs") });
delete process.env.ANTHROPIC_BASE_URL; delete process.env.ANTHROPIC_DEFAULT_OPUS_MODEL;
for (const d of ["claude", "codex"]) fs.mkdirSync(at(d));
// Un autre fournisseur, configuré comme le font ses modes d'emploi.
fs.writeFileSync(at("claude", "settings.json"), JSON.stringify({ model: "opus", apiKeyHelper: "donne-la-cle", env: { ANTHROPIC_BASE_URL: "https://modeles.exemple", ANTHROPIC_DEFAULT_OPUS_MODEL: "glm-5" }, enabledPlugins: { lourd: true } }));
fs.writeFileSync(at("codex", "models_cache.json"), JSON.stringify({ models: [{ slug: "gpt-5.6-luna", display_name: "GPT-5.6-Luna", visibility: "list", priority: 4, supported_reasoning_levels: [{ effort: "low" }] }, { slug: "codex-auto-review", display_name: "Revue", visibility: "hide", priority: 1 }, { slug: "gpt-6-luna", display_name: "GPT-6-Luna", description: "Rapide", visibility: "list", priority: 2, supported_reasoning_levels: [{ effort: "low" }, { effort: "ultra" }] }] }));

const store = await import("../src/store.js"), runtime = await import("../src/runtime.js"), models = await import("../src/models.js"), usage = await import("../src/usage.js"), { pickOf, reviewCommand } = await import("../src/engines.js");
const calls = () => (fs.existsSync(process.env.FAKE_OUT) ? fs.readFileSync(process.env.FAKE_OUT, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const until = async (what, fn, ms = 30_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); } throw new Error(`délai dépassé : ${what}`); };
const said = (name) => store.allMessages().filter((m) => m.from === name && m.to.includes("user"));
const calm = (name) => runtime.get(name).state === "idle" && (!runtime.get(name).turnMode || !runtime.get(name).proc);
const write = (name, text) => { store.send({ from: "user", to: [name], text }); runtime.flushQueue(name); };
async function ask(name, text) { const n = said(name).length; write(name, text); await until(`réponse de ${name} à « ${text} »`, () => said(name).length > n && calm(name)); return said(name).at(-1); }
const repo = (n) => { fs.mkdirSync(at(n)); return at(n); }, opt = (c, n) => { const i = c.args.indexOf(n); return i < 0 ? null : c.args[i + 1]; };

// ---- Un modèle refusé se reconnaît, quel que soit le fournisseur : l'agent continue alors avec celui par défaut
for (const t of ["There's an issue with the selected model (claude-x). It may not exist or you may not have access to it.", 'API Error: 400 {"error":{"message":"foo/bar is not a valid model ID","code":400}}', "API Error: 404 No endpoints found for foo/bar.",
  'API Error: 404 {"type":"error","error":{"type":"not_found_error","message":"model: claude-x"}}', "The model `gpt-9.5` does not exist or you do not have access to it.", "No endpoints found that support tool use"]) assert.ok(runtime.explain("claude", t).model, t);
for (const t of ["The file model.py was not found.", "API Error: 500 Internal server error", "API Error: 401 No auth credentials found"]) assert.ok(!runtime.explain("claude", t).model, t);

// ---- La vraie liste de chaque outil, gardée pour le prochain démarrage
assert.deepEqual(models.list("claude"), [{ id: "", label: "Default model" }], "avant la première réponse : rien d'inventé");
let changed = 0;
await models.refresh(undefined, () => changed++);
assert.equal(changed, 4);
assert.deepEqual(models.list("claude").map((m) => [m.id, m.label, m.full, m.real]), [["", "Default model", "glm-5", "glm-5"], ["opus", "glm-5", "glm-5", undefined], ["claude-opus-5-5", "Opus 5.5", "claude-opus-5-5", undefined]], "le modèle de l'autre fournisseur et les anciens encore servis");
assert.deepEqual(models.list("codex").map((m) => m.id), ["", "gpt-6-luna", "gpt-5.6-luna"], "sans ceux que Codex cache");
assert.deepEqual(models.list("claude").map((m) => m.efforts), [undefined, undefined, ["low", "high", "max"]], "les efforts viennent de l'outil, modèle par modèle");
assert.deepEqual(models.list("codex").map((m) => m.efforts), [["low"], ["low", "ultra"], ["low"]], "par défaut : ce que tous acceptent");
assert.deepEqual(models.list("antigravity").slice(1), [{ id: "gemini-4-neon-high", label: "Gemini Neon", ids: { high: "gemini-4-neon-high", low: "gemini-4-neon-low" }, efforts: ["low", "high"] }, { id: "gemini-pro-orchestrator", label: "Orchestrator (Carbon)" }], "un modèle par ligne, ses niveaux à part");
const levels = (...l) => models.group(l.map((x) => ({ id: `opus-${x}`, label: `Opus (${x})` })))[0].id;
assert.equal(levels("low", "medium", "high"), "opus-medium", "jamais le plus faible par défaut");
assert.equal(levels("high", "low", "medium"), "opus-high", "sinon, le premier que donne l'outil");
assert.deepEqual(models.list("gemini").map((m) => m.id), ["", "gemini-3.5-flash"]);
await models.refresh(undefined, () => changed++);
assert.equal(changed, 4, "relue seulement de temps en temps");
assert.equal(JSON.parse(fs.readFileSync(at("data", "models.json"), "utf8")).codex.list.length, 3);

// ---- Un choix peut désigner n'importe quel outil : chef, relecteur
assert.deepEqual([pickOf("claude-opus-5-5"), pickOf("antigravity"), pickOf("codex:gpt-6-luna"), pickOf("")], [{ engine: "claude", model: "claude-opus-5-5" }, { engine: "antigravity", model: "" }, { engine: "codex", model: "gpt-6-luna" }, { engine: "claude", model: "" }]);
const relit = (choice, effort) => reviewCommand({ ...pickOf(choice), effort }, { schema: {} }), second = relit("codex:gpt-6-luna");
assert.deepEqual([second.engine, opt(second, "-m")], ["codex", "gpt-6-luna"]);
const first = relit("glm-5");
assert.deepEqual([opt(first, "--model"), JSON.parse(opt(first, "--settings")).apiKeyHelper, first.env.ANTHROPIC_BASE_URL], ["glm-5", "donne-la-cle", "https://modeles.exemple"], "le relecteur garde le fournisseur");
assert.deepEqual([opt(relit("sonnet", "low"), "--effort"), relit("codex", "low").args.includes('model_reasoning_effort="low"')], ["low", true]);
store.saveSettings({ leadModel: "antigravity:gemini-4-neon-high" });
const chief = store.agent(runtime.ensureLead("autre"));
assert.deepEqual([chief.engine, chief.model], ["antigravity", "gemini-4-neon-high"]);

// ---- Profil léger : ni plugins ni hooks, mais toujours l'accès au modèle, sans clé sur la ligne de commande
const light = runtime.launch({ cwd: repo("leger"), light: true, model: "sonnet", effort: "xhigh" }), full = runtime.launch({ cwd: repo("complet"), autocompact: 200_000 });
const [a, b] = await until("deux sessions", () => { const c = calls().filter((x) => x.args); return c.length >= 2 && [c.find((x) => opt(x, "--name") === light), c.find((x) => opt(x, "--name") === full)]; });
assert.equal(a.key, "https://modeles.exemple");
assert.deepEqual([opt(a, "--model"), opt(a, "--effort")], ["sonnet", "xhigh"], "un raccourci : le fournisseur dit lui-même quel modèle il désigne");
assert.deepEqual(JSON.parse(opt(a, "--settings")), { model: "opus", apiKeyHelper: "donne-la-cle" });
assert.ok(!a.args.join(" ").includes("modeles.exemple"), "les variables ne se lisent pas dans la liste des processus");
assert.deepEqual([opt(a, "--autocompact"), opt(b, "--autocompact")], ["150000", "200000"], "la conversation a toujours une limite");
assert.ok(!b.args.includes("--settings"), "profil complet : Claude Code lit lui-même les réglages");

// ---- Codex : même limite, et l'effort choisi
const gpt = runtime.launch({ cwd: repo("gpt"), engine: "codex", effort: "low" });
await ask(gpt, "Bonjour");
assert.ok(["model_auto_compact_token_limit=150000", 'model_reasoning_effort="low"'].every((x) => calls().at(-1).args.includes(x)));

// ---- Antigravity ne résume pas : trop longue, la conversation continue dans une neuve, entre deux tâches si possible
const web = runtime.launch({ cwd: repo("web"), project: "shop", engine: "antigravity" });
await ask(web, "Bonjour");
await ask(web, "Encore");
assert.equal(opt(calls().at(-1), "--conversation"), "agy-conv-1");
const t = store.addTask("shop", { title: "Page panier", assignee: web, created_by: "user", status: "doing" });
store.upsertAgent(web, { context: 180_000 });
await ask(web, "Suite");
assert.equal(opt(calls().at(-1), "--conversation"), "agy-conv-1", "au milieu d'une tâche, elle attend un peu");
store.upsertAgent(web, { context: 310_000 });
await ask(web, "Fin");
let c = calls().at(-1);
assert.equal(opt(c, "--conversation"), null);
assert.match(c.prompt, /agent hosted by Drah Work[\s\S]*had grown too long[\s\S]*Page panier[\s\S]*Suite[\s\S]*---[\s\S]*Fin/, "elle sait où elle en est");
store.updateTask("shop", t.id, { status: "done" });
store.upsertAgent(web, { context: 160_000 });
await ask(web, "Autre sujet");
assert.equal(opt(calls().at(-1), "--conversation"), null, "sans tâche en cours, dès la limite");
// Sa durée est mesurée ici : l'outil donne celle de toute la conversation.
assert.ok(store.activity(web).filter((e) => e.kind === "turn").every((e) => e.ms > 0 && e.ms !== 1500));

// ---- Relais automatique : réglage éteint par défaut ; allumé, un autre abonnement prend la suite et rend la place
runtime.startDelivery();
const api = runtime.launch({ cwd: repo("api") }), stop = Math.floor(Date.now() / 1000) + 3600;
await until("api prêt", () => calm(api));
fs.writeFileSync(process.env.FAKE_LIMIT, String(stop));
write(api, "Un");
await until("limite", () => runtime.subscriptions().limits.length && calm(api));
await new Promise((r) => setTimeout(r, 150));
assert.equal(store.agent(api).engine, "claude", "sans le réglage, l'utilisateur décide");
fs.rmSync(process.env.FAKE_LIMIT);
usage.lift("claude");
await until("reprise", () => said(api).length === 1 && calm(api));
store.saveSettings({ relay: true });
usage.set("codex", [{ id: "24 h", used: 0.9, until: Date.now() + 36e5 }]);
usage.set("antigravity", [{ id: "five_hour", used: 0.1, until: Date.now() + 36e5 }]);
fs.writeFileSync(process.env.FAKE_LIMIT, String(stop));
write(api, "Deux");
await until("relais", () => said(api).length === 2 && calm(api));
assert.equal(store.agent(api).engine, "antigravity", "celui à qui il reste le plus");
fs.rmSync(process.env.FAKE_LIMIT);
usage.lift("claude");
await until("retour", () => store.agent(api).engine === "claude" && calm(api));

runtime.stopAll();
console.log("✓ modèles OK");
setTimeout(() => process.exit(0), 300);
