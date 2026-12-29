// La première ouverture sur un ordinateur sans Claude : dossiers proposés, outils et modèles, réglages par outil, agent branché à la main.
// Par le serveur de l'interface, comme elle. Faux agent, stockage et dossier personnel isolés.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";

const fake = path.join(path.dirname(fileURLToPath(import.meta.url)), "fake", "acp.mjs"), tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(process.platform === "win32" ? os.tmpdir() : "/var/tmp", "drah-accueil-"))) /* rien de ce qui est dans /tmp n'est proposé */, at = (...p) => path.join(tmp, ...p);
process.on("exit", () => { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* encore ouvert */ } });
const home = at("maison"), apps = process.platform === "win32" ? at("maison", "AppData", "Roaming") : process.platform === "darwin" ? path.join(home, "Library", "Application Support") : path.join(home, ".config");
Object.assign(process.env, { DRAH_DIR: at("data"), DRAH_NO_SCOPE: "1", DRAH_NO_TELEGRAM: "1", DRAH_NO_DAEMON: "1", DRAH_PORT: String(20000 + (process.pid % 20000)), DRAH_GRACE_MS: "0", FAKE_OUT: at("appels.jsonl"), DRAH_OPENCODE_BIN: fake,
  HOME: home, USERPROFILE: home, APPDATA: apps, LOCALAPPDATA: at("vide"), CODEX_HOME: at("maison", ".codex"), CLAUDE_CONFIG_DIR: "", PATH: at("bin") });
for (const k of Object.keys(process.env)) if (/^DRAH_(CLAUDE|CODEX|ANTIGRAVITY|GEMINI|REVIEW)_BIN$|^CLAUDE_CONFIG_DIR$/.test(k)) delete process.env[k];
for (const e of ["CLAUDE", "CODEX", "ANTIGRAVITY", "GEMINI"]) process.env[`DRAH_${e}_BIN`] = at("absent"); // même installés pour tout l'ordinateur (/usr/local/bin)
for (const k of ["TEMP", "TMP", "TMPDIR"]) process.env[k] = at("tmp"); // ses projets ne doivent pas passer pour des dossiers d'essai, jamais proposés
const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); }, dir = (...p) => { fs.mkdirSync(path.join(home, ...p), { recursive: true }); return path.join(home, ...p); };

// Ce que les autres outils savent déjà de ses projets.
const site = dir("projets", "site"), api = dir("projets", "api"), jeu = dir("projets", "jeu"), essai = at("tmp", "essai");
dir("projets", ".cache"); dir("projets", "node_modules"); fs.mkdirSync(essai, { recursive: true });
put(path.join(site, "package.json"), JSON.stringify({ scripts: { test: "node --test" } }));
put(path.join(home, ".codex", "config.toml"), `model = "x"\n${[`'${site}'`, JSON.stringify(path.join(home, "projets", "effacé")), `'${essai}'`, JSON.stringify(home)].map((k) => `[projects.${k}]\ntrust_level = "trusted"\n`).join("")}`);
put(path.join(apps, "Cursor", "User", "globalStorage", "storage.json"), JSON.stringify({ profileAssociations: { workspaces: { [pathToFileURL(api).href]: "a", [pathToFileURL(site).href]: "a", "vscode-remote://ssh-remote%2Bserveur/home/x": "a" } } }));

const store = await import("../src/store.js"), runtime = await import("../src/runtime.js"), { startHub } = await import("../src/hub.js"), { call } = await import("../src/client.js");
await startHub();
runtime.startDelivery();
const until = async (what, fn, ms = 10_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 40)); } throw new Error(`délai dépassé : ${what}`); };
const refused = async (p) => { try { await p; } catch (e) { return e.message; } return null; };

// ---- Ce que l'interface reçoit : l'outil présent d'abord, et rien qui suppose Claude
let s = await call("/api/state");
assert.equal(s.usualEngine, "opencode");
assert.deepEqual([s.roles.lead.engine, s.roles.review.engine], ["opencode", "opencode"], "chef et relecteur avec l'outil présent");
assert.deepEqual(s.engines.filter((e) => e.installed).map((e) => e.id), ["opencode"]);
assert.deepEqual(Object.keys(s.engineModels).sort(), ["claude", "opencode"]);
assert.ok(s.engines.length > 15 && s.engines.every((e) => e.name && e.label && (e.install || e.site || e.login)), "chaque agent connu dit comment l'installer");

// ---- Ses modèles, demandés quand il le choisit ; une panne se dit avant le premier message
assert.deepEqual(await call("/api/models", { engine: "opencode" }), {});
s = await call("/api/state");
assert.deepEqual(s.engineModels.opencode.map((m) => m.label), ["Par défaut (Grand)", "Grand", "Petit"]);
assert.deepEqual([s.starts.opencode[""], s.starts.opencode.strong], [{ model: "", effort: "" }, { model: "", effort: "high" }]);

// ---- Dossiers proposés : ceux de Codex et des éditeurs, une fois chacun, sans ceux qui n'existent plus, les distants, les dossiers d'essai ni le dossier personnel
const cards = (l) => l.map((f) => f.path).sort();
assert.deepEqual(cards(await call("/api/folders")), [api, site].sort());
const walk = await call("/api/folders?in="), projects = await call(`/api/folders?in=${encodeURIComponent(path.join(home, "projets"))}`);
assert.equal(walk.path, home, "sans rien demander : le dossier personnel");
assert.deepEqual([projects.up, cards(projects.folders)], [home, [api, jeu, site].sort()], "ni dossier caché, ni node_modules");
if (process.platform === "win32") assert.ok(walk.disks.includes("C:\\"));
const short = await call(`/api/folders?in=${encodeURIComponent("~/projets/site")}`);
assert.deepEqual([short.path, short.verify, projects.verify], [site, "npm test", ""], "« ~ » accepté ; la vérification proposée vient des tests que le dossier déclare");
assert.match(await refused(call(`/api/folders?in=${encodeURIComponent(at("nulle-part"))}`)), /ne s'ouvre pas/);

// ---- Réglage de départ de chaque outil, puis un agent installé sans rien choisir
await call("/api/settings", { others: { opencode: { model: "petit", effort: "low" }, inconnu: { model: "x" } } });
assert.deepEqual(store.settings().others, { opencode: { model: "petit", effort: "low" } });
const { name } = await call("/api/agents/launch", { cwd: "~/projets/site", project: "boutique", verify: short.verify });
let a = store.agent(name);
assert.deepEqual([a.cwd, a.verify, a.engine, a.model, a.effort], [site, "npm test", "opencode", "petit", "low"], "l'outil présent, avec son réglage de départ");
await call("/api/send", { to: name, text: "Corrige le panier" });
await until("réponse", () => store.allMessages().some((m) => m.from === name && /corrigé/.test(m.text)));

// ---- Un agent que Drah Work ne connaît pas : un nom et une commande suffisent
const command = `"${process.execPath}" "${fake}" --acp`;
assert.match(await refused(call("/api/settings", { tools: [{ name: "Maison", command: " " }] })), /un nom à cet agent/);
await call("/api/settings", { tools: [{ name: "Maison", command }, { name: "Maison", command }] });
assert.deepEqual(store.settings().tools.map((t) => t.id), ["x-maison", "x-maison-2"], "deux agents de même nom restent deux agents");
await call("/api/settings", { tools: store.settings().tools.slice(0, 1) });
s = await call("/api/state");
assert.deepEqual(s.engines.filter((e) => e.own).map((e) => [e.id, e.name, e.installed]), [["x-maison", "Maison", true]]);
const mine = (await call("/api/agents/launch", { cwd: api, project: "boutique", engine: "x-maison", job: "architect" })).name;
assert.deepEqual([store.agent(mine).engine, store.agent(mine).job], ["x-maison", "architect"]);
await call("/api/send", { to: mine, text: "Bonjour" });
await until("réponse de l'agent branché", () => store.allMessages().some((m) => m.from === mine && /corrigé/.test(m.text)));
assert.match(await refused(call("/api/settings", { tools: [] })), new RegExp(`${mine} s'en sert encore`), "on ne débranche pas un outil dont un agent se sert");

// ---- Changer d'outil garde le niveau que demande le métier
await until("au calme", () => !runtime.get(mine).proc);
await call("/api/models", { engine: "x-maison" });
await call("/api/agents/control", { name: mine, action: "engine", engine: "opencode" });
await until("outil changé", () => store.agent(mine).engine === "opencode");
a = store.agent(mine);
assert.deepEqual([a.model, a.effort], ["petit", "low"], "« petit » n'a pas de niveau haut : le réglage choisi pour cet outil reste, sans effort refusé d'avance");
await call("/api/settings", { others: { opencode: { model: "grand", effort: "" } } });
store.upsertAgent(mine, { kept: {} });
await call("/api/agents/control", { name: mine, action: "engine", engine: "x-maison" });
store.upsertAgent(mine, { kept: {} });
await call("/api/agents/control", { name: mine, action: "engine", engine: "opencode" });
a = store.agent(mine);
assert.deepEqual([a.model, a.effort], ["grand", "high"], "un architecte part avec plus de réflexion, quel que soit l'outil");

// ---- L'outil n'est pas connecté : la raison et la commande, tout de suite
Object.assign(process.env, { FAKE_ACP: "ferme", FAKE_STUBBORN: "1" });
await call("/api/settings", { tools: [...store.settings().tools, { name: "Fermé", command }] });
assert.match((await call("/api/models", { engine: "x-ferme" })).error, /connect/i);
const { pid } = JSON.parse(fs.readFileSync(process.env.FAKE_OUT, "utf8").trim().split("\n").at(-1)), alive = () => { try { return process.kill(pid, 0); } catch { return false; } };
await until("un outil qui ne sort pas de lui-même est arrêté", () => !alive());

runtime.stopAll();
console.log("✓ accueil OK");
setTimeout(() => process.exit(0), 200);
