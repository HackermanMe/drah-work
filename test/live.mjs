// Test d'intégration avec de vrais agents Claude hébergés (lent, consomme des crédits) : npm run test:live
// Vérifie : lancement depuis le bridge, livraison des messages, activité en direct, autorisations, question /btw.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-live-"));
process.env.BRIDGE_DIR = path.join(tmp, "data");
process.env.BRIDGE_PORT = "17950";
process.env.BRIDGE_NO_TELEGRAM = "1";
process.env.BRIDGE_NO_SCOPE = "1";

const store = await import("../src/store.js");
const runtime = await import("../src/runtime.js");
const approvals = await import("../src/approvals.js");
const { startHub } = await import("../src/hub.js");
await startHub();
runtime.startDelivery();

const t0 = Date.now();
const log = (...a) => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s`, ...a);
runtime.events.on("agent", (e) => { if (e.type === "activity" && ["tool", "inbox", "turn", "error"].includes(e.event.kind)) log(e.agent, e.event.kind, e.event.summary || e.event.text?.slice(0, 80) || ""); });
let approved = 0;
approvals.events.on("change", ({ added }) => { if (added) { approved++; log("autorisation", added.agent, added.summary); approvals.decide(added.id, true); } });

const api = path.join(tmp, "api");
const web = path.join(tmp, "web");
fs.mkdirSync(api); fs.mkdirSync(web);
fs.writeFileSync(path.join(api, "server.js"), "const express = require('express');\nconst app = express();\napp.get('/health', (q, r) => r.send('ok'));\napp.listen(8081);\n");
fs.writeFileSync(path.join(api, "package.json"), JSON.stringify({ name: "api", description: "API de démo", dependencies: { express: "4" } }));
fs.writeFileSync(path.join(web, "package.json"), JSON.stringify({ name: "web", description: "Front de démo", dependencies: { vue: "3" } }));

runtime.launch({ cwd: api, project: "demo", permissionMode: "default" });
runtime.launch({ cwd: web, project: "demo", permissionMode: "default" });

const waitFor = async (fn, ms, label) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 1000)); }
  throw new Error(`timeout : ${label}`);
};

// 1. Une première tâche pour api : sa session existe ensuite (nécessaire au fork).
store.send({ from: "user", to: ["api"], project: "demo", text: "Lis server.js et ajoute une route GET /version qui renvoie '1.0'. Réponds en une ligne." });
await waitFor(() => fs.readFileSync(path.join(api, "server.js"), "utf8").includes("/version"), 300_000, "api modifie server.js");
const answer = await waitFor(() => store.allMessages().find((m) => m.from === "api" && m.to.includes("user")), 120_000, "réponse d'api à l'utilisateur");
log("api → user :", answer.text.slice(0, 100));

// 2. web doit demander le port à api via bridge_ask (réponse depuis une copie de session) puis l'écrire.
store.send({ from: "user", to: ["web"], project: "demo", text: "Demande à l'agent api, avec l'outil bridge_ask, sur quel port écoute son serveur. Écris uniquement ce numéro dans port.txt. Ne lis pas ses fichiers toi-même." });
const port = await waitFor(() => { try { return fs.readFileSync(path.join(web, "port.txt"), "utf8").trim(); } catch { return null; } }, 400_000, "web écrit port.txt");
log("port.txt =", port);

const msgs = store.allMessages();
const q = msgs.find((m) => m.btw && m.type === "question" && m.from === "web");
assert.ok(q, "web doit poser sa question avec bridge_ask");
const a = msgs.find((m) => m.id > q.id && m.from === "api" && m.to.includes("web"));
assert.ok(a, "api doit répondre à la question /btw");
const delay = (Date.parse(a.ts) - Date.parse(q.ts)) / 1000;
log(`/btw : question → réponse en ${delay.toFixed(0)} s`);
assert.ok(delay < 90, "réponse /btw en moins de 90 s");
assert.ok(!store.activity("web").some((e) => e.kind === "inbox" && Date.parse(e.ts) >= Date.parse(a.ts) && e.text?.includes(a.text.slice(0, 15))), "la réponse /btw ne doit pas être livrée en double");
assert.match(port, /8081/);
assert.ok(approved > 0, "au moins une autorisation passée par le bridge");
assert.ok(store.activity("web").some((e) => e.kind === "tool"), "activité de web enregistrée");
const cost = store.agents().reduce((s, a) => s + (a.cost || 0), 0);
log(`✓ live OK — coût estimé ${cost.toFixed(2)} $`);
runtime.stopAll();
setTimeout(() => process.exit(0), 3000);
