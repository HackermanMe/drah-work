// Modèles permis : ce qui n'est pas coché ne sert jamais, ni pour un agent, ni pour le chef, le relecteur, un relais, une blague ou un sous-agent de Claude.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const fake = (n) => path.join(path.dirname(fileURLToPath(import.meta.url)), "fake", n), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-permis-")), at = (...p) => path.join(tmp, ...p);
Object.assign(process.env, { DRAH_DIR: at("data"), DRAH_NO_SCOPE: "1", DRAH_NO_TELEGRAM: "1", DRAH_NO_DAEMON: "1", DRAH_PORT: String(20000 + (process.pid % 20000)), DRAH_GRACE_MS: "0", CODEX_HOME: at("codex"), CLAUDE_CONFIG_DIR: at("claude"), FAKE_OUT: at("appels.jsonl"), FAKE_LIMIT: at("limite"),
  PATH: path.dirname(process.execPath), HOME: tmp, USERPROFILE: tmp, APPDATA: tmp, LOCALAPPDATA: tmp, DRAH_CLAUDE_BIN: fake("claude.mjs"), DRAH_ANTIGRAVITY_BIN: fake("agy.mjs"), DRAH_CODEX_BIN: fake("codex.mjs"), DRAH_GEMINI_BIN: at("absent.mjs") });
for (const k of ["ANTHROPIC_BASE_URL", "ANTHROPIC_DEFAULT_OPUS_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL"]) delete process.env[k];
for (const d of ["data", "claude", "codex", "a", "b", "c"]) fs.mkdirSync(at(d));
const named = (...l) => [{ id: "", label: "Default model", full: "claude-opus-5-6", real: "Opus 5.6" }, ...l.map(([id, full]) => ({ id, label: id, full, efforts: ["low", "high"] }))];
fs.writeFileSync(at("data", "models.json"), JSON.stringify({ claude: { at: Date.now(), list: named(["opus", "claude-opus-5-6"], ["sonnet", "claude-sonnet-5-6"], ["haiku", "claude-haiku-5-5"]) },
  codex: { at: Date.now(), list: [{ id: "", label: "Default model" }, { id: "gpt-6-luna", label: "Luna" }, { id: "gpt-5-mini", label: "Mini" }] }, antigravity: { at: Date.now(), list: [{ id: "", label: "Default model" }, { id: "gemini-flash", label: "Flash" }] } }));

const store = await import("../src/store.js"), runtime = await import("../src/runtime.js"), models = await import("../src/models.js"), { startHub } = await import("../src/hub.js"), { call } = await import("../src/client.js");
await startHub();
const until = async (what, fn, ms = 20_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 40)); } throw new Error(`délai dépassé : ${what}`); };
const refused = (p) => p.then(() => null, (e) => e.message), allow = (allowed) => call("/api/settings", { allowed }), of = (n) => { const a = store.card(n); return [a.engine, a.model]; };
const launches = () => fs.readFileSync(process.env.FAKE_OUT, "utf8").split("\n").slice(0, -1).map((l) => JSON.parse(l)).filter((c) => c.args?.includes("--session-id") || c.args?.includes("--resume")), given = (c) => { const i = c.args.indexOf("--settings"); return i < 0 ? {} : JSON.parse(c.args[i + 1]); };

// 1. Rien de choisi : tout est permis, rien n'est ajouté à Claude Code.
assert.ok(models.permits("claude", "nouveau-modele") && !models.off("codex"));
assert.deepEqual(models.limits(), { settings: {}, env: {} });
const a = (await call("/api/agents/launch", { cwd: at("a") })).name, b = (await call("/api/agents/launch", { cwd: at("b"), model: "opus", effort: "high" })).name, c = (await call("/api/agents/launch", { cwd: at("c"), engine: "codex", model: "gpt-6-luna" })).name;
assert.deepEqual([of(a), of(b), of(c)], [["claude", "sonnet"], ["claude", "opus"], ["codex", "gpt-6-luna"]]);
await until("premier départ", () => fs.existsSync(process.env.FAKE_OUT) && launches().length >= 2);
assert.ok(!given(launches()[1]).availableModels);

// 2. Seulement Sonnet : celui qui avait Opus y passe, le chef, le relecteur, les métiers et les petites phrases aussi, et Claude Code tient ses sous-agents.
const before = launches().length;
await allow({ claude: ["sonnet"] });
assert.deepEqual([of(a), of(b)], [["claude", "sonnet"], ["claude", "sonnet"]]);
assert.deepEqual([runtime.post("lead").model, runtime.post("review").model, models.start("claude", "strong").model, models.light("claude").model], ["sonnet", "sonnet", "sonnet", "sonnet"]);
assert.deepEqual(models.limits(), { settings: { availableModels: ["claude-sonnet-5-6"], enforceAvailableModels: true }, env: { ANTHROPIC_DEFAULT_HAIKU_MODEL: "claude-sonnet-5-6" } }, "le nom complet : un ancien Sonnet n'entre pas non plus");
const again = await until("les sessions ouvertes repartent", () => launches().slice(before).length >= 2 && launches().at(-1));
assert.deepEqual([given(again).availableModels, again.args[again.args.indexOf("--model") + 1]], [["claude-sonnet-5-6"], "sonnet"]);
await call("/api/agents/control", { name: a, action: "settings", model: "opus" });
assert.equal(of(a)[1], "sonnet", "même demandé directement");
assert.ok(models.permits("claude", "claude-sonnet-5-6"), "le nom complet d'un modèle permis l'est aussi");

// 3. « Par défaut » devient le modèle qu'il désigne, s'il est permis. Un modèle que l'offre refuse laisse la place à un autre permis, jamais à un autre tout court.
await allow({ claude: ["haiku", "opus"] });
assert.deepEqual(models.fit("claude", {}), { model: "opus", effort: "" });
assert.equal(models.fit("claude", {}, ["opus"]).model, "haiku");
assert.equal(models.fit("claude", {}, ["opus", "haiku"]), null, "plus rien de permis : l'agent le dit");
assert.deepEqual(models.fit("codex", {}, ["gpt-6-luna"]), { model: "", effort: "" }, "sans choix : celui par défaut de l'outil");
assert.deepEqual(models.limits().env, {}, "Haiku est permis : rien à remplacer");

// 4. Un outil coupé : son agent passe sur le modèle de départ, aucun relais n'y va, et on ne peut plus l'y mettre.
await call("/api/settings", { startEngine: "claude", defaults: { model: "haiku", effort: "" } });
await allow({ codex: [] });
await until("l'agent de Codex a changé d'outil", () => of(c)[0] === "claude");
assert.equal(of(c)[1], "haiku");
assert.deepEqual(runtime.otherEngines("claude").map((e) => e.id), ["antigravity"]);
assert.match(await refused(call("/api/agents/control", { name: a, action: "engine", engine: "codex" })), /coupé/);
assert.match(await refused(call("/api/agents/launch", { cwd: at("a"), engine: "codex" })), /coupé/);

// 5. Claude coupé : le chef, le relecteur et les nouveaux agents prennent un autre outil. Tout couper est refusé.
await allow({ claude: [] });
assert.deepEqual([runtime.usualEngine(), runtime.post("lead").engine, runtime.post("review").engine], ["antigravity", "antigravity", "antigravity"]);
assert.match(await refused(allow({ antigravity: [] })), /au moins un modèle/);
assert.ok(!models.off("antigravity"), "refusé en entier");

// 6. De nouveau tous.
await allow({ claude: null, codex: null });
assert.deepEqual(store.settings().allowed, {});
assert.equal(runtime.post("lead").model, "opus", "le choix d'avant est retrouvé");
console.log("✓ permis OK");
process.exit(0);
