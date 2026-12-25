// Relais entre machines : deux démons réels (stockages et ports distincts) partagent le projet « shop ».
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const STORE = pathToFileURL(path.join(ROOT, "src", "store.js")).href;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-peers-"));
const PEER_PORT = 17821;
const env = (m, port) => ({ ...process.env, BRIDGE_DIR: path.join(tmp, m), BRIDGE_PORT: String(port), BRIDGE_MACHINE: m,
  BRIDGE_NO_TELEGRAM: "1", BRIDGE_NO_SCOPE: "1", BRIDGE_PEER_TICK: "250", BRIDGE_AGENT: "" });
const A = env("bureau", 17811), B = env("portable", 17812);

// Exécute du code avec l'API du stockage d'une « machine » et renvoie son résultat JSON.
function run(e, body) {
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", `import * as store from ${JSON.stringify(STORE)};\nconst out = await (async () => { ${body} })();\nconsole.log(JSON.stringify(out ?? null));`], { env: e, encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").at(-1));
}
const cli = (e, ...args) => { const r = spawnSync(process.execPath, [path.join(ROOT, "bin", "bridge.js"), ...args], { env: e, encoding: "utf8" }); if (r.status !== 0) throw new Error(r.stderr + r.stdout); return r.stdout; };
const daemons = [], logs = [];
const startDaemon = (e) => { const p = spawn(process.execPath, [path.join(ROOT, "src", "daemon.js")], { env: e }); p.stdout.on("data", (d) => logs.push(String(d))); p.stderr.on("data", (d) => logs.push(String(d))); daemons.push(p); };
const stopAll = () => { for (const p of daemons) p.kill(); };
const until = async (what, fn, ms = 10000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 150)); }
  stopAll(); console.error(logs.join("")); throw new Error(`délai dépassé : ${what}`);
};
const dir = (m, n) => { const d = path.join(tmp, `${m}-src`, n); fs.mkdirSync(d, { recursive: true }); return d.replace(/\\/g, "/"); };

try {
  // Appairage : l'hôte ouvre le projet, l'invité colle le code.
  run(A, `store.registerFolder(${JSON.stringify(dir("bureau", "back"))}); store.joinProject("shop", ${JSON.stringify(dir("bureau", "back"))}); store.createProject("prive");`);
  const out = cli(A, "link", "offer", "shop", "--url", `http://127.0.0.1:${PEER_PORT}`, "--bind", "127.0.0.1", "--port", String(PEER_PORT));
  const code = /bridge link join (\S+)/.exec(out)[1];
  assert.match(cli(B, "link", "join", code), /Relié à « bureau »/);
  assert.throws(() => cli(B, "link", "join", code), /déjà utilisé/);
  run(B, `store.registerFolder(${JSON.stringify(dir("portable", "front"))}); store.joinProject("shop", ${JSON.stringify(dir("portable", "front"))});`);
  startDaemon(A); startDaemon(B);

  // Les agents de l'autre machine apparaissent dans le projet.
  await until("front visible sur bureau", () => run(A, `const a = store.agent("front"); return a?.remote === "portable" && a.project === "shop";`));
  await until("back visible sur portable", () => run(B, `const a = store.agent("back"); return a?.remote === "bureau" && a.online;`));

  // Message d'un agent à l'autre, puis réponse rattachée au bon message des deux côtés.
  const q = run(B, `return store.send({ from: "front", to: ["back"], text: "Quel format pour GET /videos ?", type: "question", project: "shop" });`);
  const got = await until("question reçue", () => run(A, `return store.unread("back").find((m) => m.rid === ${q.id}) || null;`));
  assert.equal(got.from, "front");
  run(A, `return store.send({ from: "back", to: ["front"], text: "Tableau JSON de vidéos.", type: "answer", project: "shop", reply_to: ${got.id} });`);
  const ans = await until("réponse reçue", () => run(B, `return store.unread("front").find((m) => m.type === "answer") || null;`));
  assert.equal(ans.reply_to, q.id, "reply_to traduit vers l'id local de la question");

  // L'humain de chaque machine reste distinct.
  run(A, `return store.send({ from: "user", to: ["front"], text: "Priorité au mobile", project: "shop" });`);
  const u = await until("message humain", () => run(B, `return store.unread("front").find((m) => /mobile/.test(m.text)) || null;`));
  assert.equal(u.from, "user@bureau");
  run(B, `return store.send({ from: "front", to: ["user@bureau"], text: "Bien noté", type: "help", project: "shop", options: [{ label: "Oui", recommended: true }, { label: "Non" }] });`);
  await until("réponse à l'humain de l'hôte", () => run(A, `return store.allMessages().some((m) => m.text === "Bien noté" && m.to.includes("user") && m.options?.length === 2 && store.isOpenQuestion(m));`));

  // Contrat et tâches : écrits d'un côté, modifiés de l'autre.
  run(A, `store.noteSet("shop", "api-contract", "# API\\nGET /videos -> 200 [Video]", "back"); return store.addTask("shop", { title: "Page vidéos", assignee: "front", created_by: "back", contract: "api-contract" });`);
  await until("contrat reçu", () => run(B, `return store.noteGet("shop", "api-contract")?.includes("GET /videos");`));
  const t = await until("tâche reçue", () => run(B, `return store.tasks("shop").find((x) => x.title === "Page vidéos") || null;`));
  assert.equal(t.contract, "api-contract");
  run(B, `return store.updateTask("shop", ${t.id}, { status: "doing" });`);
  await until("statut remonté", () => run(A, `return store.tasks("shop").find((x) => x.id === ${t.id})?.status === "doing";`));
  run(B, `store.noteSet("shop", "api-contract", "# API v2\\nGET /videos?page=1", "front");`);
  await until("contrat v2 remonté", () => run(A, `return store.noteGet("shop", "api-contract")?.includes("v2");`));
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(run(A, `return store.noteGet("shop", "api-contract");`), run(B, `return store.noteGet("shop", "api-contract");`), "pas d'écho : les deux copies convergent");

  // Un projet non partagé ne traverse pas.
  run(A, `return store.send({ from: "back", to: ["front"], text: "secret", project: "prive" });`);
  await new Promise((r) => setTimeout(r, 1000));
  assert.ok(!run(B, `return store.allMessages().some((m) => m.text === "secret");`), "le projet « prive » reste local");

  // Signature obligatoire.
  const bad = await fetch(`http://127.0.0.1:${PEER_PORT}/peer/sync`, { method: "POST", body: "{}", headers: { "x-bridge-ts": String(Date.now()), "x-bridge-sig": crypto.randomBytes(32).toString("base64url") } });
  assert.equal(bad.status, 401);
  assert.match(cli(B, "link", "list"), /bureau.*synchronisé/);

  console.log("✓ peers OK");
} finally { stopAll(); }
process.exit(0);
