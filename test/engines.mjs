// Runner Gemini/Codex : faux CLI, stockage isolé. Vérifie lancement, normalisation des événements, reprise et échec.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-engines-"));
process.env.DRAH_DIR = path.join(tmp, "data");
process.env.DRAH_NO_SCOPE = "1";
process.env.DRAH_GEMINI_BIN = path.join(here, "fake", "gemini.mjs");
process.env.DRAH_CODEX_BIN = path.join(here, "fake", "codex.mjs");
process.env.DRAH_CLAUDE_BIN = path.join(here, "fake", "claude.mjs");
process.env.FAKE_OUT = path.join(tmp, "calls.jsonl");

const store = await import("../src/store.js");
const runtime = await import("../src/runtime.js");
const calls = () => (fs.existsSync(process.env.FAKE_OUT) ? fs.readFileSync(process.env.FAKE_OUT, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const until = async (fn, ms = 30_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } throw new Error("délai dépassé"); };
const answers = (name) => store.readFrom(0).msgs.filter((m) => m.from === name && m.type === "answer");

async function ask(name, text, files = []) {
  const before = answers(name).length;
  store.send({ from: "user", to: [name], text, type: "request", files });
  runtime.flushQueue(name);
  await until(() => answers(name).length > before && runtime.get(name).state === "idle" && !runtime.get(name).proc);
  return answers(name).at(-1);
}

const mk = (n) => { const d = path.join(tmp, n); fs.mkdirSync(d); return d; };

// ---- Gemini
const g = runtime.launch({ cwd: mk("front"), engine: "gemini", permissionMode: "auto", model: "gemini-2.5-flash" });
assert.equal(store.agent(g).engine, "gemini");
const a1 = await ask(g, "Ajoute la page de connexion");
assert.equal(a1.text, "Tout est prêt.", "la réponse finale est le texte après le dernier outil");
let c = calls();
assert.ok(c[0].args.includes("stream-json") && c[0].args.includes("--skip-trust"));
assert.equal(c[0].args[c[0].args.indexOf("--approval-mode") + 1], "yolo", "Auto autorise le shell");
assert.equal(c[0].args[c[0].args.indexOf("-m") + 1], "gemini-2.5-flash");
assert.ok(!c[0].args.includes("--resume"), "première session : pas de reprise");
assert.match(c[0].prompt, /agent hosted by Drah Work/, "le prompt système est joint au premier tour");
assert.match(c[0].prompt, /Ajoute la page de connexion/);
const settings = JSON.parse(fs.readFileSync(path.join(store.agent(g).cwd, ".gemini", "settings.json"), "utf8"));
assert.equal(settings.mcpServers.drah.trust, true);
assert.deepEqual(settings.context.fileName, ["GEMINI.md", "AGENTS.md", "CLAUDE.md"], "Gemini lit aussi AGENTS.md et CLAUDE.md");
assert.equal(settings.mcpServers.drah.env.DRAH_AGENT, g);
assert.equal(store.agent(g).sessionId, "gem-session-1");
const act = store.activity?.(g) ?? [];
if (act.length) {
  const tools = act.filter((e) => e.kind === "tool").map((e) => e.summary);
  assert.ok(tools.some((t) => t.startsWith("Lit")), `outil Read normalisé : ${tools}`);
  assert.ok(tools.some((t) => /Consulte le tableau/.test(t)), `outil MCP normalisé : ${tools}`);
}
const a2 = await ask(g, "Et le bouton ?");
c = calls();
assert.ok(c[1].args.includes("--resume"), "tour suivant : session reprise");
assert.doesNotMatch(c[1].prompt, /agent hosted by Drah Work/, "le prompt système n'est pas répété");

// ---- Codex
const x = runtime.launch({ cwd: mk("back"), engine: "codex", permissionMode: "plan" });
const b1 = await ask(x, "Crée l'endpoint /videos");
assert.equal(b1.text, "Terminé côté Codex.");
c = calls().slice(2);
const cfg = c[0].args.filter((_, i, a) => a[i - 1] === "-c");
assert.ok(cfg.some((v) => v.startsWith("mcp_servers.drah.command=")));
assert.ok(cfg.includes('sandbox_mode="read-only"'), "mode plan = lecture seule");
assert.ok(cfg.includes('approval_policy="never"'));
assert.ok(cfg.includes('project_doc_fallback_filenames=["CLAUDE.md"]'), "Codex se rabat sur CLAUDE.md");
assert.ok(cfg.some((v) => v.startsWith("mcp_servers.drah.env={") && v.includes(`DRAH_AGENT="${x}"`)));
assert.equal(c[0].args.at(-1), "-", "le prompt est lu sur stdin");
assert.ok(!c[0].args.includes("resume"));
assert.equal(store.agent(x).sessionId, "codex-thread-1");
const shot = path.join(tmp, "capture.png"), log = path.join(tmp, "erreur.log");
fs.writeFileSync(shot, "png"); fs.writeFileSync(log, "trace");
await ask(x, "Merci, ajoute les tests", [shot, log]);
c = calls().slice(2);
assert.ok(c[1].args.includes(`--image=${shot}`), "l'image part comme pièce jointe Codex");
assert.ok(!c[1].args.some((v) => v.includes("erreur.log") && v.startsWith("--image")), "un document n'est pas une image");
assert.equal(c[1].args.at(-1), "-", "le prompt reste lu sur stdin");
assert.match(c[1].prompt, /erreur\.log/, "le chemin du document reste dans le message");
const i = c[1].args.indexOf("resume");
assert.ok(i > 0 && c[1].args[i + 1] === "codex-thread-1", "reprise du fil Codex");
// Le compteur : Codex donne le cumul du fil, Gemini CLI le total du tour ; un tour ne compte que ce qu'il a consommé.
const spent = (n) => store.activity(n).filter((e) => e.kind === "turn").map((e) => [e.tokens.read, e.tokens.cached, e.tokens.out]);
assert.deepEqual(spent(x), [[300, 700, 40], [300, 700, 40]]);
assert.deepEqual(spent(g), [[400, 600, 100], [400, 600, 100]]);

// ---- Échec d'authentification : l'erreur est visible, l'agent reste utilisable
fs.rmSync(process.env.FAKE_OUT, { force: true });
process.env.FAKE_FAIL = "1";
const bad = runtime.launch({ cwd: mk("ko"), engine: "gemini" });
store.send({ from: "user", to: [bad], text: "salut", type: "request" });
runtime.flushQueue(bad);
await until(() => runtime.get(bad).state === "idle" && calls().length === 1);
await until(() => store.activity?.(bad)?.some((e) => e.kind === "error" && /no longer supported/.test(e.text)) ?? true);
assert.equal(runtime.get(bad).state, "idle");

// ---- Agent teams natifs (Claude) : variable d'environnement, mode in-process et consigne, seulement si activé
delete process.env.FAKE_FAIL;
fs.rmSync(process.env.FAKE_OUT, { force: true });
const solo = runtime.launch({ cwd: mk("solo") });
const team = runtime.launch({ cwd: mk("team"), teams: true });
await until(() => calls().length === 2);
const [cs, ct] = [solo, team].map((n) => calls().find((x) => x.args.includes(n)));
assert.ok(ct.args.includes("--teammate-mode") && ct.args[ct.args.indexOf("--teammate-mode") + 1] === "in-process");
assert.equal(ct.teams, "1");
assert.match(fs.readFileSync(ct.args[ct.args.indexOf("--append-system-prompt-file") + 1], "utf8"), /agent teams/);
assert.ok(!cs.args.includes("--teammate-mode") && !cs.teams, "désactivé par défaut");
assert.equal(store.agent(runtime.launch({ cwd: mk("gem2"), engine: "gemini", teams: true, start: false })).teams, false, "réservé à Claude");
runtime.stopAll();

// ---- Au repos entre deux tours, Gemini est disponible, pas en pause ; Pause et Démarrer changent son état
const rest = runtime.launch({ cwd: mk("gem3"), engine: "gemini", start: false });
assert.equal(store.agent(rest).status, "paused");
runtime.get(rest).start();
assert.equal(store.agent(rest).status, "idle");
runtime.get(rest).stop();
assert.equal(store.agent(rest).status, "paused");

// ---- Suppression d'un projet : agents conservés, chef, tâches et contrats supprimés
const keep = runtime.launch({ cwd: mk("garde"), project: "jetable", start: false });
const lead = runtime.ensureLead("jetable");
store.addTask("jetable", { title: "x", assignee: keep, created_by: "user" });
store.noteSet("jetable", "contrat", "# c");
const del = store.deleteProject("jetable");
assert.deepEqual(del.kept, [keep]);
assert.deepEqual(del.removed, [lead]);
assert.ok(!store.projects().jetable && store.agent(keep) && !store.agent(lead));
assert.equal(store.agent(keep).project, null);
assert.equal(store.tasks("jetable").length, 0);
assert.equal(store.noteGet("jetable", "contrat"), null);

console.log("✓ engines OK");
process.exit(0);
