// Plusieurs abonnements : moteur Antigravity, changement de moteur en cours de route, limite atteinte et reprise. Faux CLI, stockage isolé.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const fake = (n) => path.join(path.dirname(fileURLToPath(import.meta.url)), "fake", n), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-abos-"));
Object.assign(process.env, { BRIDGE_DIR: path.join(tmp, "data"), BRIDGE_NO_SCOPE: "1", BRIDGE_GRACE_MS: "0", FAKE_OUT: path.join(tmp, "appels.jsonl"), FAKE_LIMIT: path.join(tmp, "limite"),
  BRIDGE_CLAUDE_BIN: fake("claude.mjs"), BRIDGE_ANTIGRAVITY_BIN: fake("agy.mjs"), BRIDGE_CODEX_BIN: fake("codex.mjs"), BRIDGE_GEMINI_BIN: fake("gemini.mjs") });

const store = await import("../src/store.js"), runtime = await import("../src/runtime.js"), usage = await import("../src/usage.js");
const calls = () => (fs.existsSync(process.env.FAKE_OUT) ? fs.readFileSync(process.env.FAKE_OUT, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const until = async (what, fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); } throw new Error(`délai dépassé : ${what}`); };
const said = (name) => store.allMessages().filter((m) => m.from === name && m.to.includes("user"));
const calm = (name) => runtime.get(name).state === "idle" && (!runtime.get(name).turnMode || !runtime.get(name).proc);
const write = (name, text) => { const m = store.send({ from: "user", to: [name], text }); runtime.flushQueue(name); return m; };
async function ask(name, text) { const n = said(name).length; write(name, text); await until(`réponse de ${name} à « ${text} »`, () => said(name).length > n && calm(name)); return said(name).at(-1); }
const repo = (n) => { const d = path.join(tmp, n); fs.mkdirSync(d); return d; };
runtime.startDelivery();

// ---- Antigravity : un tour complet
const front = repo("front");
spawnSync("git", ["init", "-q"], { cwd: front });
fs.writeFileSync(path.join(front, "CLAUDE.md"), "# Consignes");
const web = runtime.launch({ cwd: front, project: "billetterie", engine: "antigravity", model: "gemini-helium-high", permissionMode: "auto" });
const drafts = [];
runtime.events.on("agent", (e) => { if (e.type === "draft" && e.text) drafts.push(e.text); });
assert.equal((await ask(web, "Corrige le panier")).text, "Le panier est corrigé.", "seul le texte écrit après le dernier outil est la réponse");
let c = calls().at(-1);
const opt = (x, n) => x.args[x.args.indexOf(n) + 1];
assert.equal(c.event, "user");
assert.equal(opt(c, "--output-format"), "stream-json");
assert.equal(opt(c, "--mode"), "auto");
assert.equal(opt(c, "--model"), "gemini-helium-high");
assert.ok(!c.args.includes("--conversation"), "première conversation");
assert.match(c.prompt, /agent hébergé par Agent Bridge[\s\S]*dans CLAUDE\.md : lis-le[\s\S]*Corrige le panier/, "consignes, fichier de consignes du dépôt, puis la demande");
assert.ok(c.settings.permissions.allow.includes("mcp(bridge/*)") && c.settings.trustedWorkspaces[0] === front, "outils d'équipe autorisés, dossier de confiance, pour ce seul lancement");
assert.equal(store.agent(web).sessionId, "agy-conv-1");
assert.equal(store.agent(web).context, 278 + 4 + 30214, "contexte relu à chaque appel");
const mcp = JSON.parse(fs.readFileSync(path.join(front, ".agents", "mcp_config.json"), "utf8")).mcpServers.bridge;
assert.equal(mcp.env.BRIDGE_AGENT, web);
assert.equal(mcp.tools.bridge_send.eager, true);
assert.doesNotMatch(spawnSync("git", ["status", "--porcelain", "-uall"], { cwd: front, encoding: "utf8" }).stdout, /mcp_config/, "le fichier du bridge n'est pas proposé au commit");
const done = store.activity(web).filter((e) => e.kind === "tool").map((e) => e.summary);
assert.deepEqual(done, ["Lit src/panier.ts", "Exécute npm test", "Consulte le tableau", "Lit les notes"]);
assert.ok(store.activity(web).some((e) => e.kind === "tool_result" && !e.ok && e.text === "denied"), "un refus se voit");
await ask(web, "Et le total ?");
c = calls().at(-1);
assert.equal(opt(c, "--conversation"), "agy-conv-1", "la conversation continue");
assert.doesNotMatch(c.prompt, /agent hébergé/, "les consignes ne sont pas répétées");
assert.ok(drafts.includes("Le panier "), "la réponse se lit pendant qu'elle s'écrit");

// ---- Conversation disparue : on repart d'une neuve, le message n'est pas perdu
store.upsertAgent(web, { sessionId: "perdue" });
assert.equal((await ask(web, "Toujours là ?")).text, "Le panier est corrigé.");
assert.equal(store.agent(web).sessionId, "agy-conv-1");

// ---- Lecture seule : interdit d'écrire, quoi que dise la configuration de l'utilisateur
store.upsertAgent(web, { permissionMode: "plan" });
await ask(web, "Regarde");
assert.deepEqual(calls().at(-1).settings.permissions.deny, ["write_file(*)", "command(*)"]);

// ---- Fichier commenté : les serveurs déjà configurés restent, et une copie garde les commentaires
const odd = repo("commente"), file = path.join(odd, ".agents", "mcp_config.json");
fs.mkdirSync(path.dirname(file));
fs.writeFileSync(file, `{ // mes serveurs\n  "mcpServers": { "docs": { "serverUrl": "https://exemple.fr/mcp//v1" /* interne */ }, },\n}`);
const doc = runtime.launch({ cwd: odd, engine: "antigravity" });
await ask(doc, "Bonjour");
const kept = JSON.parse(fs.readFileSync(file, "utf8")).mcpServers;
assert.equal(kept.docs.serverUrl, "https://exemple.fr/mcp//v1");
assert.ok(kept.bridge && fs.readFileSync(`${file}.bak`, "utf8").includes("// mes serveurs"));

// ---- Pannes : dites en français dans la discussion, avec quoi faire
assert.match((await ask(web, "[déconnecté]")).text, /Antigravity n'est pas connecté à ton compte.*agy login/s);
assert.deepEqual([said(web).at(-1).type, said(web).at(-1).down], ["bug", "antigravity"], "la discussion propose de se connecter");
assert.ok(runtime.subscriptions().refused.antigravity, "on ne propose plus un moteur qui refuse");
await ask(web, "C'est réparé");
assert.ok(!runtime.subscriptions().refused.antigravity);

// ---- Changement de moteur : le nouveau reçoit le relais, l'ancien garde sa conversation
const back = repo("back"), api = runtime.launch({ cwd: back, project: "billetterie" });
await until("api prêt", () => calm(api));
assert.equal((await ask(api, "Crée l'endpoint /panier")).text, "Fait par Claude.");
const before = store.agent(api), task = store.addTask("billetterie", { title: "Brancher le paiement", assignee: api, created_by: "user", status: "doing" });
assert.equal(runtime.subscriptions().plans.claude[0].used, 0.38, "part de l'abonnement déjà utilisée");
runtime.setEngine(api, "codex");
await until("api sur Codex", () => store.agent(api).engine === "codex" && calm(api));
assert.equal(store.agent(api).model, "");
await ask(api, "Continue");
c = calls().at(-1);
assert.match(c.prompt, /tenu jusqu'ici par Claude Code[\s\S]*git diff[\s\S]*Brancher le paiement[\s\S]*Crée l'endpoint \/panier[\s\S]*---[\s\S]*Continue/);
await ask(api, "Encore");
assert.doesNotMatch(calls().at(-1).prompt, /tenu jusqu'ici/, "le relais n'est donné qu'une fois");
runtime.setEngine(api, "claude");
await until("api de retour sur Claude", () => store.agent(api).engine === "claude" && calm(api) && runtime.get(api).proc);
await ask(api, "Tu as vu ?");
c = calls().at(-1);
assert.equal(c.session, before.sessionId, "Claude retrouve sa conversation");
assert.match(c.prompt, /Codex a travaillé à ta place/);
assert.doesNotMatch(c.prompt, /Crée l'endpoint/, "ce qu'il savait déjà n'est pas répété");
assert.ok(store.agent(api).cost < 0.03, "la reprise d'une session ne recompte pas son coût passé");
store.updateTask("billetterie", task.id, { status: "done" });

// ---- Limite d'abonnement : rien n'est publié ni perdu, tout reprend à l'heure dite
const stop = Math.floor(Date.now() / 1000) + 3600, n = said(api).length;
fs.writeFileSync(process.env.FAKE_LIMIT, String(stop));
const asked = write(api, "Ajoute la TVA");
await until("limite vue", () => runtime.subscriptions().limits.length);
await until("api au repos", () => calm(api));
let l = runtime.subscriptions().limits[0];
assert.deepEqual([l.engine, l.scope, l.waiting, l.sure], ["claude", "", [api], true]);
assert.ok(l.others.includes("codex") && l.others.includes("antigravity") && !l.others.includes("claude"));
assert.equal(said(api).length, n, "le message d'erreur n'est pas une réponse");
assert.ok(store.unread(api).some((m) => m.id === asked.id), "la demande attend");
const sent = calls().length;
runtime.flushQueue();
await new Promise((r) => setTimeout(r, 200));
assert.equal(calls().length, sent, "aucun appel tant que la limite dure");
fs.rmSync(process.env.FAKE_LIMIT);
usage.tick(l.until + 1);
await until("reprise", () => said(api).length > n && calm(api));
assert.equal(said(api).at(-1).reply_to, asked.id);

// ---- Limite, puis passage sur un autre abonnement et retour
fs.writeFileSync(process.env.FAKE_LIMIT, String(stop));
write(api, "Ajoute les frais");
await until("nouvelle limite", () => runtime.subscriptions().limits[0]?.waiting.length && calm(api));
runtime.limitAction({ engine: "claude", action: "switch", to: "codex" });
await until("Codex prend le relais", () => said(api).at(-1).text === "Terminé côté Codex." && calm(api));
assert.match(calls().at(-1).prompt, /Ajoute les frais/, "la demande en attente est partie avec le relais");
fs.rmSync(process.env.FAKE_LIMIT);
runtime.limitAction({ engine: "claude", action: "retry" });
assert.deepEqual(runtime.subscriptions().back, [{ engine: "claude", agents: [api] }]);
runtime.limitAction({ engine: "claude", action: "back" });
await until("retour sur Claude", () => store.agent(api).engine === "claude" && !runtime.subscriptions().back.length);

// ---- Un quota Google épuisé : l'heure vient du message
write(web, "[quota] encore");
await until("quota vu", () => runtime.subscriptions().limits.find((x) => x.engine === "antigravity"));
l = runtime.subscriptions().limits.find((x) => x.engine === "antigravity");
assert.ok(Math.abs(l.until - Date.now() - 150 * 60_000) < 10_000);
usage.lift("antigravity");

// ---- Version dangereuse : refusée, avec la commande de mise à jour
process.env.FAKE_AGY_VERSION = "1.5.17";
const old = path.join(tmp, "agy-ancien.mjs");
fs.copyFileSync(process.env.BRIDGE_ANTIGRAVITY_BIN, old);
process.env.BRIDGE_ANTIGRAVITY_BIN = old;
store.markRead(web, store.unread(web).map((m) => m.id));
const count = calls().length;
assert.match((await ask(web, "Salut")).text, /1\.5\.17 est trop ancien.*agy update/s);
assert.equal(calls().length, count, "l'outil n'a pas été lancé");

// ---- Sans Claude sur cet ordinateur, le chef d'équipe prend un autre abonnement
const saved = ["BRIDGE_CLAUDE_BIN", "PATH", "HOME", "USERPROFILE"].map((k) => [k, process.env[k]]);
delete process.env.BRIDGE_CLAUDE_BIN;
Object.assign(process.env, { PATH: "", HOME: tmp, USERPROFILE: tmp });
const lead = store.agent(runtime.ensureLead("sans-claude"));
for (const [k, v] of saved) if (v === undefined) delete process.env[k]; else process.env[k] = v;
assert.deepEqual([lead.lead, lead.engine, lead.model], [true, "codex", ""]);

runtime.stopAll();
console.log("✓ abonnements OK");
setTimeout(() => process.exit(0), 200);
