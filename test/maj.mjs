// Mise à jour automatique : une version prouvée s'installe quand personne ne travaille, les autres jamais, et une version qui ne démarre pas laisse la place à l'ancienne.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.join(here, ".."), tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "drah-maj-"))), pause = (ms) => new Promise((r) => setTimeout(r, ms));
const { newer } = await (async () => { process.env.DRAH_DIR = path.join(tmp, "ici"); return import("../src/client.js"); })();
for (const [a, b] of [["5.0.0", "5.0.0-rc.1"], ["5.0.1", "5.0.0"], ["5.10.0", "5.9.9"], ["5.0.0-rc.10", "5.0.0-rc.2"], ["6.0.0-rc.1", "5.9.0"]]) assert.ok(newer(a, b) && !newer(b, a), `${a} après ${b}`);
assert.ok(!newer("5.0.0", "5.0.0"));

// Le registre npm du test : la dernière version, et d'où elle vient.
let latest = "1.0.0", repository = "https://github.com/HackermanMe/drah-work", asked = 0;
const sum = "ab".repeat(64), REPO = repository;
const registry = http.createServer((q, r) => {
  asked++;
  const provenance = { predicateType: "https://slsa.dev/provenance/v1", bundle: { dsseEnvelope: { payload: Buffer.from(JSON.stringify({ subject: [{ name: `pkg:npm/drah-work@${latest}`, digest: { sha512: sum } }], predicate: { buildDefinition: { externalParameters: { workflow: { repository, path: ".github/workflows/publish.yml" } } } } })).toString("base64") } } };
  r.end(JSON.stringify(q.url === "/drah-work/latest" ? { version: latest, dist: { integrity: `sha512-${Buffer.from(sum, "hex").toString("base64")}`, attestations: repository ? { provenance: {} } : undefined } } : { attestations: [provenance] }));
});
await new Promise((r) => registry.listen(0, "127.0.0.1", r));

// Un ordinateur où Drah Work est installé avec « npm install -g ».
const root = path.join(tmp, "global", "node_modules"), pkg = path.join(root, "drah-work"), dir = path.join(tmp, "data"), port = 20_000 + (process.pid % 20_000);
fs.mkdirSync(path.join(pkg, "ui", "dist"), { recursive: true });
for (const d of ["bin", "src"]) fs.cpSync(path.join(repo, d), path.join(pkg, d), { recursive: true });
fs.writeFileSync(path.join(pkg, "ui", "dist", "index.html"), "<html></html>");
fs.copyFileSync(path.join(pkg, "src", "daemon.js"), path.join(pkg, "daemon.origine"));
fs.symlinkSync(fs.realpathSync(path.join(repo, "node_modules")), path.join(pkg, "node_modules"), "junction");
const setVersion = (version) => fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(repo, "package.json"), "utf8")), version }));
setVersion("1.0.0");
const env = { ...process.env, DRAH_DIR: dir, DRAH_PORT: String(port), DRAH_NO_TELEGRAM: "1", DRAH_NO_SCOPE: "1", DRAH_AUTOSTART_NAME: `DrahMaj${process.pid}`, DRAH_CLAUDE_BIN: path.join(here, "fake", "claude.mjs"), FAKE_OUT: path.join(tmp, "recu.jsonl"),
  DRAH_NPM_CLI: path.join(here, "fake", "npm.mjs"), FAKE_NPM_ROOT: root, FAKE_NPM_BROKEN: "1.2.0", FAKE_NPM_ABSENT: "1.3.0", DRAH_NPM_REGISTRY: `http://127.0.0.1:${registry.address().port}`, DRAH_UPDATE_MS: "300" };
for (const k of ["DRAH_NO_UPDATE", "CI"]) delete env[k];
const drah = (...a) => spawnSync(process.execPath, [path.join(pkg, "bin", "drah.js"), ...a], { env, encoding: "utf8", timeout: 60_000 });
const api = async (route, body) => { const r = await fetch(`http://127.0.0.1:${port}${route}`, { method: body ? "POST" : "GET", headers: { connection: "close", "content-type": "application/json", "x-bridge-token": fs.readFileSync(path.join(dir, "token"), "utf8").trim() }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(3000) }); return r.json(); };
const version = () => api("/api/ping").then((p) => p.version, () => null), state = () => api("/api/state").then((s) => s.update, () => undefined), log = () => fs.readFileSync(path.join(dir, "logs", "hub.log"), "utf8"), calls = () => fs.readFileSync(path.join(root, "npm.log"), "utf8").split("\n").filter((l) => l.startsWith("install"));
const until = async (what, fn, ms = 30_000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return; await pause(100); } throw new Error(`délai dépassé : ${what}\n${log().slice(-900)}\n${JSON.stringify((await api("/api/state").catch(() => ({}))).agents?.map((a) => [a.name, a.status]))}\n${fs.existsSync(path.join(dir, "activity", "api.jsonl")) ? fs.readFileSync(path.join(dir, "activity", "api.jsonl"), "utf8").slice(-900) : ""}`); };
fs.mkdirSync(dir, { recursive: true });

try {
  assert.equal(drah("start").status, 0);
  assert.equal(await version(), "1.0.0");

  // 1. Une version sans preuve, ou fabriquée ailleurs : jamais installée.
  repository = "https://github.com/quelquun/drah-work"; latest = "1.1.0";
  await until("version refusée", () => log().includes("1.1.0 ignored"));
  repository = "";
  const n = asked;
  await until("redemandée", () => asked > n + 2);
  assert.deepEqual([await version(), await state(), fs.existsSync(path.join(root, "npm.log")) ? calls() : []], ["1.0.0", null, []]);

  // 2. La nôtre attend qu'un agent ait fini, puis s'installe seule. Il garde son message.
  const folder = path.join(tmp, "api");
  fs.mkdirSync(folder);
  await api("/api/projects", { name: "shop" });
  const launched = await api("/api/agents/launch", { cwd: folder, project: "shop" }), { name } = launched; assert.ok(name, JSON.stringify(launched));
  await api("/api/send", { to: [name], text: "Un long travail", project: "shop" });
  await until("agent au travail", () => fs.existsSync(env.FAKE_OUT) && fs.readFileSync(env.FAKE_OUT, "utf8").includes("Un long travail")); // le faux Claude ne répond jamais : il travaille encore
  repository = REPO;
  await until("version annoncée", async () => (await state())?.version === "1.1.0");
  await pause(1500);
  assert.deepEqual([await version(), (await state()).step, calls()], ["1.0.0", "waiting", []], "elle attend");
  await api("/api/update", {}); // « Maintenant »
  await until("mise à jour", async () => (await version()) === "1.1.0");
  assert.match(calls()[0], /^install -g drah-work@1\.1\.0 --ignore-scripts .*--registry=http/);
  await until("son message lui est remis", () => (fs.readFileSync(env.FAKE_OUT, "utf8").match(/Un long travail/g) || []).length >= 2);
  await api("/api/agents/control", { name, action: "stop" });

  // 3. Une version qui ne démarre pas : l'ancienne revient, et on n'insiste pas.
  latest = "1.2.0";
  await until("retour à l'ancienne", async () => /1\.2\.0 failed/.test(log()) && (await version()) === "1.1.0", 120_000);
  const tries = calls().length;
  await pause(1500);
  assert.equal(calls().length, tries, "pas de nouvel essai tout de suite");

  // 4. Installation impossible : le moteur ne s'est pas arrêté, et se remet au travail.
  latest = "1.3.0";
  await until("échec noté", () => /1\.3\.0 not installed/.test(log()));
  assert.equal(await version(), "1.1.0");

  // 5. Installée à la main : le moteur laisse la place tout seul.
  latest = "1.4.0"; repository = "";
  setVersion("1.4.0");
  await until("nouvelle version reconnue", async () => (await version()) === "1.4.0");
  assert.equal(await state(), null);
} finally { drah("stop"); registry.close(); }
console.log("✓ maj OK");
process.exit(0);
