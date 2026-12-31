// Les sous-agents de chaque outil, ramenés au même format : qui travaille, à quoi, et jusqu'à quand. Un agent qui attend les siens n'est pas libre.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-sous-")), OUT = path.join(tmp, "recu.jsonl");
Object.assign(process.env, { DRAH_DIR: path.join(tmp, "data"), DRAH_NO_SCOPE: "1", DRAH_NO_TELEGRAM: "1", DRAH_STALL_MS: "100", DRAH_RESUME_MS: "700", DRAH_PORT: String(20000 + (process.pid % 20000)), CLAUDE_CONFIG_DIR: path.join(tmp, "claude"),
  DRAH_CLAUDE_BIN: path.join(here, "fake", "claude-sous.mjs"), DRAH_OPENCODE_BIN: path.join(here, "fake", "acp.mjs"), FAKE_OUT: OUT });
const store = await import("../src/store.js"), runtime = await import("../src/runtime.js"), { createParser } = await import("../src/engines.js"), { described } = await import("../src/acp.js");
const until = async (what, fn, ms = 15_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 15)); } throw new Error(`délai dépassé : ${what}\n${JSON.stringify(store.agents().map((a) => [a.name, a.runState, a.now, a.subs]))}`); };
const launch = (n, engine) => { const cwd = path.join(tmp, n); fs.mkdirSync(cwd); return runtime.launch({ cwd, project: "shop", engine, light: true }); };
const ask = (who, text) => { store.send({ from: "user", to: [who], project: "shop", text }); runtime.flushQueue(who); };
const subs = (n) => (store.agent(n).subs || []).map((s) => s.name), told = (n) => store.allMessages().filter((m) => m.from === n && m.to.includes("user")).map((m) => m.text), free = (n) => store.agent(n).runState === "idle";

// ---- 1. Claude Code : en arrière-plan, son tour se termine avant eux. Il reste au travail, et sa réponse est la dernière.
const a = launch("api", "claude");
await until("prêt", () => free(a));
ask(a, "[deux] Prépare le panier");
await until("deux sous-agents", () => subs(a).length === 2);
assert.deepEqual(subs(a), ["Explorer le dépôt", "Écrire les tests"]);
await until("son geste", () => /panier\.ts/.test(store.agent(a).subs[0].now));
await until("il les attend", () => /sous-agents/.test(store.agent(a).now));
assert.equal(store.agent(a).runState, "busy", "ni sommeil, ni rappel, ni redémarrage pendant ce temps");
runtime.nudge();
await until("le premier est parti", () => subs(a).join() === "Écrire les tests");
await until("fini", () => free(a));
assert.deepEqual([subs(a), told(a)], [[], ["Les deux ont fini : 12 tests ajoutés."]], "une seule réponse, la complète");
// Il ne reprend pas de lui-même : le tour se conclut quand même, avec ce qu'il avait dit.
ask(a, "[muet] Encore"); await until("parti", () => subs(a).length === 2); await until("conclu", () => free(a));
assert.equal(told(a).at(-1), "Je les ai lancés.");
// Un message pendant l'attente passe tout de suite.
ask(a, "[long] Encore"); await until("il attend", () => /sous-agents/.test(store.agent(a).now));
ask(a, "Au fait, bonjour"); await until("message lu", () => fs.readFileSync(OUT, "utf8").includes("Au fait, bonjour"));
// Interrompu : ses sous-agents s'arrêtent avec lui.
runtime.get(a).interrupt(); await until("arrêtés", () => free(a) && !subs(a).length);
assert.equal(fs.readFileSync(OUT, "utf8").split("\n").filter((l) => l.includes("stop_task")).length, 2);
// Au premier plan, son résultat est sa fin.
ask(a, "[avant] Relis"); await until("un seul", () => subs(a).join() === "Relire"); await until("fini", () => !subs(a).length && free(a));
assert.equal(told(a).at(-1), "Relu.");
// Coupé en plein travail : personne ne reste dessiné.
ask(a, "[long] Encore"); await until("deux", () => subs(a).length === 2); runtime.get(a).stop(); await until("vide", () => !(store.agent(a).subs || []).length);

// ---- 2. Codex, Gemini CLI, Antigravity : chacun a sa façon de le dire
const read = (engine, lines) => { const p = createParser(engine); return lines.flatMap((l) => p(l)).flatMap((e) => (e.message?.content || []).filter((c) => /^tool_/.test(c.type)).map((c) => (c.type === "tool_use" ? `+${c.name} ${c.input.description}` : `-${c.tool_use_id}`))); };
const collab = (tool, status, states, more = {}) => ({ type: "item.completed", item: { id: "i", type: "collab_tool_call", tool, sender_thread_id: "p", receiver_thread_ids: Object.keys(states), agents_states: Object.fromEntries(Object.entries(states).map(([k, v]) => [k, { status: v, message: null }])), status, ...more } });
assert.deepEqual(read("codex", [collab("spawn_agent", "completed", { t1: "pending_init" }, { prompt: "\nVérifie les prix\nen détail" }), collab("spawn_agent", "completed", { t2: "running" }, { prompt: "Relis" }), collab("spawn_agent", "failed", {}, { prompt: "raté" }), collab("wait", "completed", { t1: "completed", t2: "running" }), collab("close_agent", "completed", { t1: "shutdown", t2: "errored" })]),
  ["+Task Vérifie les prix", "+Task Relis", "-codex-t1", "-codex-t2"]);
assert.deepEqual(read("gemini", [{ type: "tool_use", tool_name: "invoke_agent", tool_id: "g1", parameters: { agent_name: "codebase_investigator", prompt: "…" } }, { type: "tool_result", tool_id: "g1", status: "success", output: "ok" }, { type: "tool_use", tool_name: "generalist", tool_id: "g2", parameters: {} }]), ["+Task codebase investigator", "-g1", "+Task generalist"]);
const agy = (state) => ({ event: "step_update", step_update: { step_index: 4, state, subagent_info: { subagents: [{ role: "Testeur" }, { type_name: "browser" }] } } });
assert.deepEqual(read("antigravity", [agy("ACTIVE"), agy("ACTIVE"), agy("DONE")]), ["+Task Testeur", "+Task browser", "-agy-4-0", "-agy-4-1"]);
// ACP : un agent qui ne suit pas encore la norme des sous-agents les lance par un outil ordinaire.
assert.deepEqual(described({ title: "task", kind: "other", rawInput: { subagent_type: "explore", description: "Lire les routes" } }), ["Task", { subagent_type: "explore", description: "Lire les routes" }]);

// ---- 3. ACP, avec la norme : chaque sous-agent a sa conversation. Il finit après son agent, qui conclut alors.
const b = launch("web", "opencode");
ask(b, "[sous-agents] Refais la page");
await until("deux sous-agents", () => subs(b).length === 2);
assert.deepEqual(subs(b), ["Maquette", "Accessibilité"], "l'appel d'outil et la conversation ne comptent que pour un");
await until("son geste", () => /page\.tsx/.test(store.agent(b).subs[0].now));
await until("fini", () => free(b) && told(b).length);
assert.deepEqual([subs(b), told(b)], [[], ["Les deux ont rendu leur travail."]]);

console.log("OK — sous-agents : Claude Code, Codex, Gemini CLI, Antigravity et ACP au même format, réponse finale unique, arrêt et messages pendant l'attente.");
process.exit(0);
