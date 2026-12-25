// Test bout en bout : serveurs MCP réels et hooks réels, dans des dossiers temporaires, stockage isolé.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { z } from "zod";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-e2e-"));
const DATA = path.join(tmp, "data");
const base = { ...process.env, BRIDGE_DIR: DATA, BRIDGE_PORT: "17777", BRIDGE_NO_TELEGRAM: "1", BRIDGE_NO_SCOPE: "1", BRIDGE_NO_DAEMON: "1" }; // sans démon : il survivrait au test
delete base.BRIDGE_CHANNELS;
delete base.BRIDGE_AGENT;

function folder(name, pkg) {
  const d = path.join(tmp, name);
  fs.mkdirSync(d, { recursive: true });
  if (pkg) fs.writeFileSync(path.join(d, "package.json"), JSON.stringify(pkg));
  return d;
}

const ChannelNote = z.object({ method: z.literal("notifications/claude/channel"), params: z.object({ content: z.string(), meta: z.record(z.string()) }) });

async function connect(cwd, { channels = true } = {}) {
  const client = new Client({ name: "e2e", version: "0" });
  const inbox = [];
  client.setNotificationHandler(ChannelNote, (n) => inbox.push(n.params));
  const env = { ...base, ...(channels ? { BRIDGE_CHANNELS: "1" } : {}) };
  await client.connect(new StdioClientTransport({ command: "node", args: [path.join(SRC, "server.js")], cwd, env, stderr: "inherit" }));
  const call = async (name, args = {}) => (await client.callTool({ name, arguments: args })).content[0].text;
  return { client, inbox, call, instructions: client.getInstructions() };
}

// Lance hook.js comme le ferait Claude Code (JSON sur stdin) ; résout avec { code, stderr, stdout }.
function hook(mode, cwd, event) {
  return new Promise((resolve) => {
    const p = spawn("node", [path.join(SRC, "hook.js"), mode], { env: base });
    let stderr = "", stdout = "";
    p.stderr.on("data", (d) => (stderr += d));
    p.stdout.on("data", (d) => (stdout += d));
    p.on("exit", (code) => resolve({ code, stderr, stdout }));
    p.stdin.end(JSON.stringify({ cwd, hook_event_name: event, session_id: "test" }));
  });
}

// En cas d'échec, affiche l'état du stockage pour comprendre ce qui manque.
function dump() {
  const read = (d) => { try { return fs.readdirSync(path.join(DATA, d)).map((f) => `${f}: ${fs.readFileSync(path.join(DATA, d, f), "utf8").replace(/\s+/g, " ")}`).join("\n"); } catch { return ""; } };
  let log = "";
  try { log = fs.readFileSync(path.join(DATA, "messages.jsonl"), "utf8"); } catch { /* vide */ }
  console.error(`--- messages\n${log}--- agents\n${read("agents")}\n--- cursors\n${read("cursors")}`);
}
const waitFor = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); }
  dump();
  throw new Error("timeout");
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const frontDir = folder("shop-front", { description: "Boutique Nuxt", dependencies: { nuxt: "3", vue: "3" } });
const apiDir = folder("shop-api", { dependencies: { express: "4" } });
const vsDir = folder("shop-worker", { dependencies: { fastify: "4" } });

const front = await connect(frontDir);
const back = await connect(apiDir);
assert.match(front.instructions, /agent "shop-front"/);
assert.match(await front.call("bridge_team"), /Nuxt — Boutique Nuxt/);

// Une 2e session dans le même dossier partage l'identité au lieu de créer « shop-front-2 ».
const front2 = await connect(frontDir);
assert.match(front2.instructions, /agent "shop-front"/, "pas de doublon pour un même dossier");
assert.equal(fs.readdirSync(path.join(DATA, "agents")).filter((f) => f.startsWith("shop-front")).length, 1);
await front2.client.close();
await pause(300);

// Équipe : l'autre agent est prévenu par un event "team".
await front.call("bridge_profile", { project: "shop" });
await back.call("bridge_profile", { project: "shop", role: "API REST" });
await waitFor(() => front.inbox.find((e) => e.meta.type === "team" && e.content.includes("shop-api")));

// Envoi à toute l'équipe, avec skills suggérés.
await front.call("bridge_send", { to: "all", text: "Expose POST /videos", skills: ["superpowers:test-driven-development"] });
const req = await waitFor(() => back.inbox.find((e) => e.content.includes("Expose POST /videos")));
assert.equal(req.meta.skills, "superpowers:test-driven-development");
assert.match(req.content, /de shop-front/);

// Question synchrone : la réponse revient dans le résultat de l'outil, pas en double par channel.
const ask = front.call("bridge_send", { to: "shop-api", type: "question", text: "Port ?", wait_seconds: 10 });
const q = await waitFor(() => back.inbox.find((e) => e.content.includes("Port ?")));
await back.call("bridge_send", { to: "shop-front", type: "answer", text: "8080", reply_to: Number(q.meta.id) });
assert.match(await ask, /8080/);
await pause(1500);
assert.ok(!front.inbox.some((e) => e.content.includes("8080")), "réponse attendue livrée en double");

// Agent réveillé par hook (cas VS Code : pas de channels).
const worker = await connect(vsDir, { channels: false });
await worker.call("bridge_profile", { project: "shop" });
const waiting = hook("wait", vsDir, "SessionStart");
await pause(1200);

// Une @mention dans le texte suffit à livrer le message, et le contexte du groupe l'accompagne.
await back.call("bridge_send", { to: "shop-front", text: "Contrat publié dans la note api" });
await pause(200);
await front.call("bridge_send", { to: "shop-api", text: "Merci, @shop-worker peux-tu traiter la file des uploads ?" });
const woke = await waiting;
assert.equal(woke.code, 2, "le hook doit réveiller Claude (exit 2)");
assert.match(woke.stderr, /traiter la file des uploads/);
assert.doesNotMatch(woke.stderr, /Entre-temps dans le groupe/, "contexte de groupe désactivé par défaut (tokens)");

// Hook prompt : messages arrivés entre deux prompts joints au prompt suivant.
await front.call("bridge_send", { to: "shop-worker", text: "Pense au retry" });
const prompt = await hook("prompt", vsDir, "UserPromptSubmit");
assert.match(JSON.parse(prompt.stdout).hookSpecificOutput.additionalContext, /Pense au retry/);
assert.match(await worker.call("bridge_team"), /shop-front \(/);

// Tâches : assigner un coéquipier le prévient, et il est relancé au Stop suivant.
assert.match(await back.call("bridge_task", { action: "add", title: "Brancher le CDN", assignee: "shop-worker" }), /créée pour shop-worker/);
await worker.call("bridge_inbox");
const nudge = await hook("wait", vsDir, "Stop");
assert.equal(nudge.code, 2);
assert.match(nudge.stderr, /Brancher le CDN/);
assert.match(await worker.call("bridge_task", { action: "list" }), /\[todo\] Brancher le CDN/);

// Décision humaine : des réponses prêtes à cliquer sont exigées, la recommandée passe en premier.
{
  const ask = (more) => front.client.callTool({ name: "bridge_send", arguments: { to: "user", type: "help", text: "Je publie ?", ...more } });
  const refused = await ask({});
  assert.ok(refused.isError && /options/.test(refused.content[0].text));
  assert.ok(!(await ask({ options: [{ label: "Non" }, { label: "Oui", detail: "Mise en ligne ce soir", recommended: true }, { label: "Oui" }, { label: " " }] })).isError);
  assert.ok(!(await ask({ text: "Quel nom de domaine ?", options: [] })).isError, "réponse libre acceptée");
  const all = fs.readFileSync(path.join(DATA, "messages.jsonl"), "utf8").trim().split("\n").map(JSON.parse).filter((m) => m.type === "help");
  assert.deepEqual(all.find((m) => m.text === "Je publie ?").options, [{ label: "Oui", detail: "Mise en ligne ce soir", recommended: true }, { label: "Non" }]);
  assert.equal(all.find((m) => /domaine/.test(m.text)).options, undefined);
}

// Erreurs utiles, notes.
assert.match((await front.client.callTool({ name: "bridge_send", arguments: { to: "nobody", text: "x" } })).content[0].text, /inconnu/);
await back.call("bridge_note", { action: "set", key: "API contract", content: "# Contrat\nPOST /videos" });
assert.match(await front.call("bridge_note", { action: "get", key: "api-contract" }), /POST \/videos/);
assert.match(await front.call("bridge_note", { action: "list" }), /par shop-api/);

// Contract-first : le contrat part avec la tâche, et sa modification prévient l'implémenteur sans LLM.
// Livré aussitôt par channel, sauf si bridge_inbox l'a lu avant.
const gets = async (a, re) => { if (!re.test(await a.call("bridge_inbox"))) await waitFor(() => a.inbox.some((e) => re.test(e.content))); };
await front.call("bridge_inbox");
await back.call("bridge_task", { action: "add", title: "Formulaire d'upload", assignee: "shop-front", contract: "API contract" });
await gets(front, /Contrat « api-contract » v1[\s\S]*POST \/videos/);
assert.match(await back.call("bridge_note", { action: "set", key: "API contract", content: "# Contrat\nPOST /videos (201, 413 si > 2 Go)" }),
  /v2 enregistrée\. Prévenus automatiquement : shop-front/);
await gets(front, /Le contrat a changé[\s\S]*v2[\s\S]*413/);
assert.match(await front.call("bridge_task", { action: "list" }), /contrat api-contract/);

// Livraison différée : message envoyé pendant que le destinataire est hors ligne.
await back.client.close();
await pause(500);
// Ici le « Claude » parent (ce test) reste vivant : le statut honnête est « bridge déconnecté ».
assert.match(await front.call("bridge_send", { to: "shop-api", text: "Au réveil" }), /bridge déconnecté/);
const back2 = await connect(apiDir);
assert.match(back2.instructions, /agent "shop-api"/, "même nom après redémarrage");
await waitFor(() => back2.inbox.find((e) => e.content.includes("Au réveil")));

for (const c of [front, back2, worker]) await c.client.close();
try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* dossier encore verrouillé par un processus fils : sans importance */ }
console.log("✓ e2e OK");
process.exit(0);
