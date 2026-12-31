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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-e2e-"));
const DATA = path.join(tmp, "data");
const base = { ...process.env, DRAH_DIR: DATA, DRAH_PORT: "17777", DRAH_NO_TELEGRAM: "1", DRAH_NO_SCOPE: "1", DRAH_NO_DAEMON: "1", CLAUDE_CODE_ENTRYPOINT: "cli" }; // sans moteur : il survivrait au test
delete base.DRAH_CHANNELS;
delete base.DRAH_AGENT;

function folder(name, pkg) {
  const d = path.join(tmp, name);
  fs.mkdirSync(d, { recursive: true });
  if (pkg) fs.writeFileSync(path.join(d, "package.json"), JSON.stringify(pkg));
  return d;
}

const ChannelNote = z.object({ method: z.literal("notifications/claude/channel"), params: z.object({ content: z.string(), meta: z.record(z.string(), z.string()) }) });

async function connect(cwd, { channels = true } = {}) {
  const client = new Client({ name: "e2e", version: "0" });
  const inbox = [];
  client.setNotificationHandler(ChannelNote, (n) => inbox.push(n.params));
  const env = { ...base, ...(channels ? { DRAH_CHANNELS: "1" } : {}) };
  await client.connect(new StdioClientTransport({ command: "node", args: [path.join(SRC, "server.js")], cwd, env, stderr: "inherit" }));
  const call = async (name, args = {}) => (await client.callTool({ name, arguments: args })).content[0].text;
  return { client, inbox, call, instructions: client.getInstructions() };
}

// Lance hook.js comme le ferait Claude Code (JSON sur stdin) ; résout avec { code, stderr, stdout }.
function hook(mode, cwd, event, more = {}) {
  return new Promise((resolve) => {
    const p = spawn("node", [path.join(SRC, "hook.js"), mode], { env: { ...base, ...more } });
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
const waitFor = async (fn, ms = 30_000) => {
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
assert.match(await front.call("drah_team"), /Nuxt — Boutique Nuxt/);

// Une 2e session dans le même dossier partage l'identité au lieu de créer « shop-front-2 ».
const front2 = await connect(frontDir);
assert.match(front2.instructions, /agent "shop-front"/, "pas de doublon pour un même dossier");
assert.equal(fs.readdirSync(path.join(DATA, "agents")).filter((f) => f.startsWith("shop-front")).length, 1);
await front2.client.close();
await pause(300);

// Équipe : l'autre agent est prévenu par un event "team".
await front.call("drah_profile", { project: "shop" });
await back.call("drah_profile", { project: "shop", role: "API REST" });
await waitFor(() => front.inbox.find((e) => e.meta.type === "team" && e.content.includes("shop-api")));

// Envoi à toute l'équipe, avec skills suggérés.
await front.call("drah_send", { to: "all", text: "Expose POST /videos", skills: ["superpowers:test-driven-development"] });
const req = await waitFor(() => back.inbox.find((e) => e.content.includes("Expose POST /videos")));
assert.equal(req.meta.skills, "superpowers:test-driven-development");
assert.match(req.content, /from shop-front/);

// Question synchrone : la réponse revient dans le résultat de l'outil, pas en double par channel.
const ask = front.call("drah_send", { to: "shop-api", type: "question", text: "Port ?", wait_seconds: 10 });
const q = await waitFor(() => back.inbox.find((e) => e.content.includes("Port ?")));
await back.call("drah_send", { to: "shop-front", type: "answer", text: "8080", reply_to: Number(q.meta.id) });
assert.match(await ask, /8080/);
await pause(1500);
assert.ok(!front.inbox.some((e) => e.content.includes("8080")), "réponse attendue livrée en double");

// Agent réveillé par hook (cas VS Code : pas de channels).
const worker = await connect(vsDir, { channels: false });
await worker.call("drah_profile", { project: "shop" });
const waiting = hook("wait", vsDir, "SessionStart");
await pause(1200);

// Le message réveille celui à qui il est adressé, sans le contexte du groupe. Une simple @mention met en copie, sans réveil, et l'expéditeur le sait.
await back.call("drah_send", { to: "shop-front", text: "Contrat publié dans la note api" });
await pause(200);
assert.match(await front.call("drah_send", { to: "shop-api", text: "Je vois ça avec @shop-worker" }), /→ shop-api\.[\s\S]*In copy, not woken: shop-worker/);
await front.call("drah_send", { to: "shop-worker", text: "Peux-tu traiter la file des uploads ?" });
const woke = await waiting;
assert.equal(woke.code, 2, "le hook doit réveiller Claude (exit 2)");
assert.match(woke.stderr, /Je vois ça avec[\s\S]*traiter la file des uploads/, "la copie est lue au passage");
assert.doesNotMatch(woke.stderr, /Meanwhile in the group/, "contexte de groupe désactivé par défaut (tokens)");

// Hook prompt : messages arrivés entre deux prompts joints au prompt suivant.
await front.call("drah_send", { to: "shop-worker", text: "Pense au retry" });
// `claude -p`, lancé par un script dans ce dossier ou un autre : jamais retenu (Claude Code attend la fin du veilleur), et il ne prend pas les messages de l'agent.
{
  const once = { CLAUDE_CODE_ENTRYPOINT: "sdk-cli" }, t0 = Date.now();
  for (const r of await Promise.all([hook("wait", vsDir, "SessionStart", once), hook("wait", vsDir, "Stop", once), hook("wait", tmp, "SessionStart", once), hook("prompt", vsDir, "UserPromptSubmit", once)])) assert.deepEqual([r.code, r.stdout, r.stderr], [0, "", ""]);
  assert.ok(Date.now() - t0 < 10_000, "un script ne doit rien attendre");
}
const prompt = await hook("prompt", vsDir, "UserPromptSubmit");
assert.match(JSON.parse(prompt.stdout).hookSpecificOutput.additionalContext, /Pense au retry/);
assert.match(await worker.call("drah_team"), /shop-front \(/);

// Tâches : assigner un coéquipier le prévient, et il est relancé au Stop suivant.
assert.match(await back.call("drah_task", { action: "add", title: "Brancher le CDN", assignee: "shop-worker" }), /created for shop-worker/);
await worker.call("drah_inbox");
const nudge = await hook("wait", vsDir, "Stop");
assert.equal(nudge.code, 2);
assert.match(nudge.stderr, /Brancher le CDN/);
assert.match(await worker.call("drah_task", { action: "list" }), /\[todo\] Brancher le CDN/);

// Décision humaine : des réponses prêtes à cliquer sont exigées, la recommandée passe en premier.
{
  const ask = (more) => front.client.callTool({ name: "drah_send", arguments: { to: "user", type: "help", text: "Je publie ?", ...more } });
  const refused = await ask({});
  assert.ok(refused.isError && /options/.test(refused.content[0].text));
  assert.ok(!(await ask({ options: [{ label: "Non" }, { label: "Oui", detail: "Mise en ligne ce soir", recommended: true }, { label: "Oui" }, { label: " " }] })).isError);
  assert.ok(!(await ask({ text: "Quel nom de domaine ?", options: [] })).isError, "réponse libre acceptée");
  const all = fs.readFileSync(path.join(DATA, "messages.jsonl"), "utf8").trim().split("\n").map(JSON.parse).filter((m) => m.type === "help");
  assert.deepEqual(all.find((m) => m.text === "Je publie ?").options, [{ label: "Oui", detail: "Mise en ligne ce soir", recommended: true }, { label: "Non" }]);
  assert.equal(all.find((m) => /domaine/.test(m.text)).options, undefined);
}

// Erreurs utiles, notes.
assert.match((await front.client.callTool({ name: "drah_send", arguments: { to: "nobody", text: "x" } })).content[0].text, /Unknown agent/);
await back.call("drah_note", { action: "set", key: "API contract", content: "# Contrat\nPOST /videos" });
assert.match(await front.call("drah_note", { action: "get", key: "api-contract" }), /POST \/videos/);
assert.match(await front.call("drah_note", { action: "list" }), /by shop-api/);

// Contract-first : le contrat part avec la tâche, et sa modification prévient l'implémenteur sans LLM.
// Livré aussitôt par channel, sauf si drah_inbox l'a lu avant.
const gets = async (a, re) => { if (!re.test(await a.call("drah_inbox"))) await waitFor(() => a.inbox.some((e) => re.test(e.content))); };
await front.call("drah_inbox");
await back.call("drah_task", { action: "add", title: "Formulaire d'upload", assignee: "shop-front", contract: "API contract" });
await gets(front, /Contrat « api-contract » v1[\s\S]*POST \/videos/);
assert.match(await back.call("drah_note", { action: "set", key: "API contract", content: "# Contrat\nPOST /videos (201, 413 si > 2 Go)" }),
  /v2 saved\. Notified automatically: shop-front/);
await gets(front, /Le contrat a changé[\s\S]*v2[\s\S]*413/);
assert.match(await front.call("drah_task", { action: "list" }), /contract api-contract/);

// Un accord que l'autre vient de changer n'est pas remplacé en entier : son changement serait perdu sans que personne le voie. Un passage se change seul.
// (« ports » n'est l'accord d'aucune tâche : personne n'est prévenu du changement, l'essai ne dépend pas de l'instant où l'avis arrive.)
const setNote = async (a, more) => (await a.client.callTool({ name: "drah_note", arguments: { action: "set", key: "ports", ...more } })).content[0].text;
assert.match(await setNote(back, { content: "# Ports\nAPI 3000\nSite 4000" }), /v1 saved/);
await front.call("drah_note", { action: "get", key: "ports" });
assert.match(await setNote(back, { old: "API 3000", content: "API 3001" }), /v2 saved/);
assert.match(await setNote(front, { content: "# Ports\nAPI 3000\nSite 5000" }), /Nothing saved: shop-api changed “ports”[\s\S]*-API 3000\n\+API 3001/);
assert.match(await setNote(front, { old: "Site 4000", content: "Site 5000" }), /v3 saved/);
assert.equal(await front.call("drah_note", { action: "get", key: "ports" }), "# Ports\nAPI 3001\nSite 5000", "les deux changements sont là");
assert.match(await setNote(front, { old: "Base 6000", content: "" }), /isn't in “ports” word for word/);
assert.match(await setNote(front, { old: "00", content: "" }), /appears 2 times/);
assert.match(await setNote(front, { content: `# Ports\n${"ligne\n".repeat(1500)}` }), /v4 saved[\s\S]*It is long/);

// Relire la discussion ou le tableau ne ramène pas tout en entier : le détail se demande.
const long = `Bilan ${"très long ".repeat(200)}fin`, ref = /#(\d+)/.exec(await back.call("drah_send", { to: "shop-front", type: "info", text: long }))[1];
const brief = await front.call("drah_history", { search: "Bilan" });
assert.ok(brief.length < 800 && brief.includes(`drah_history id=${ref}`), brief.slice(-120));
assert.ok((await front.call("drah_history", { id: ref })).endsWith("fin"));
const wordy = /#(\d+)/.exec(await front.call("drah_task", { action: "add", title: "Aide", details: `Étapes ${"une par une ".repeat(40)}terminé` }))[1];
assert.doesNotMatch(await front.call("drah_task", { action: "list" }), /terminé/);
assert.match(await front.call("drah_task", { action: "list", id: wordy }), /terminé/);

// Livraison différée : message envoyé pendant que le destinataire est hors ligne.
await back.client.close();
await pause(500);
// Ici le « Claude » parent (ce test) reste vivant : le statut honnête est « déconnectée de l'équipe ».
assert.match(await front.call("drah_send", { to: "shop-api", text: "Au réveil" }), /déconnectée de l'équipe/);
const back2 = await connect(apiDir);
assert.match(back2.instructions, /agent "shop-api"/, "même nom après redémarrage");
await waitFor(() => back2.inbox.find((e) => e.content.includes("Au réveil")));

for (const c of [front, back2, worker]) await c.client.close();
try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* dossier encore verrouillé par un processus fils : sans importance */ }
console.log("✓ e2e OK");
process.exit(0);
