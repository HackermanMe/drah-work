// Runner Gemini/Codex : faux CLI, stockage isolé. Vérifie lancement, normalisation des événements, reprise et échec.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-engines-"));
process.env.BRIDGE_DIR = path.join(tmp, "data");
process.env.BRIDGE_NO_SCOPE = "1";
process.env.BRIDGE_GEMINI_BIN = path.join(here, "fake", "gemini.mjs");
process.env.BRIDGE_CODEX_BIN = path.join(here, "fake", "codex.mjs");
process.env.FAKE_OUT = path.join(tmp, "calls.jsonl");

const store = await import("../src/store.js");
const runtime = await import("../src/runtime.js");
const calls = () => (fs.existsSync(process.env.FAKE_OUT) ? fs.readFileSync(process.env.FAKE_OUT, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const until = async (fn, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } throw new Error("délai dépassé"); };
const answers = (name) => store.readFrom(0).msgs.filter((m) => m.from === name && m.type === "answer");

async function ask(name, text) {
  const before = answers(name).length;
  store.send({ from: "user", to: [name], text, type: "request" });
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
assert.match(c[0].prompt, /agent hébergé par Agent Bridge/, "le prompt système est joint au premier tour");
assert.match(c[0].prompt, /Ajoute la page de connexion/);
const settings = JSON.parse(fs.readFileSync(path.join(store.agent(g).cwd, ".gemini", "settings.json"), "utf8"));
assert.equal(settings.mcpServers.bridge.trust, true);
assert.deepEqual(settings.context.fileName, ["GEMINI.md", "AGENTS.md", "CLAUDE.md"], "Gemini lit aussi AGENTS.md et CLAUDE.md");
assert.equal(settings.mcpServers.bridge.env.BRIDGE_AGENT, g);
assert.equal(store.agent(g).sessionId, "gem-session-1");
const act = store.activity?.(g) ?? [];
if (act.length) {
  const tools = act.filter((e) => e.kind === "tool").map((e) => e.summary);
  assert.ok(tools.some((t) => t.startsWith("Lit")), `outil Read normalisé : ${tools}`);
  assert.ok(tools.some((t) => /Consulte le tableau/.test(t)), `outil MCP du bridge normalisé : ${tools}`);
}
const a2 = await ask(g, "Et le bouton ?");
c = calls();
assert.ok(c[1].args.includes("--resume"), "tour suivant : session reprise");
assert.doesNotMatch(c[1].prompt, /agent hébergé par Agent Bridge/, "le prompt système n'est pas répété");

// ---- Codex
const x = runtime.launch({ cwd: mk("back"), engine: "codex", permissionMode: "plan" });
const b1 = await ask(x, "Crée l'endpoint /videos");
assert.equal(b1.text, "Terminé côté Codex.");
c = calls().slice(2);
const cfg = c[0].args.filter((_, i, a) => a[i - 1] === "-c");
assert.ok(cfg.some((v) => v.startsWith("mcp_servers.bridge.command=")));
assert.ok(cfg.includes('sandbox_mode="read-only"'), "mode plan = lecture seule");
assert.ok(cfg.includes('approval_policy="never"'));
assert.ok(cfg.includes('project_doc_fallback_filenames=["CLAUDE.md"]'), "Codex se rabat sur CLAUDE.md");
assert.ok(cfg.some((v) => v.startsWith("mcp_servers.bridge.env={") && v.includes(`BRIDGE_AGENT="${x}"`)));
assert.equal(c[0].args.at(-1), "-", "le prompt est lu sur stdin");
assert.ok(!c[0].args.includes("resume"));
assert.equal(store.agent(x).sessionId, "codex-thread-1");
await ask(x, "Merci, ajoute les tests");
c = calls().slice(2);
const i = c[1].args.indexOf("resume");
assert.ok(i > 0 && c[1].args[i + 1] === "codex-thread-1", "reprise du fil Codex");

// ---- Échec d'authentification : l'erreur est visible, l'agent reste utilisable
fs.rmSync(process.env.FAKE_OUT, { force: true });
process.env.FAKE_FAIL = "1";
const bad = runtime.launch({ cwd: mk("ko"), engine: "gemini" });
store.send({ from: "user", to: [bad], text: "salut", type: "request" });
runtime.flushQueue(bad);
await until(() => runtime.get(bad).state === "idle" && calls().length === 1);
await until(() => store.activity?.(bad)?.some((e) => e.kind === "error" && /no longer supported/.test(e.text)) ?? true);
assert.equal(runtime.get(bad).state, "idle");

console.log("✓ engines OK");
process.exit(0);
