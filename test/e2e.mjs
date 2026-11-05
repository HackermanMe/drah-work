// Test bout en bout : deux serveurs MCP réels (front, back) dans des dossiers temporaires, stockage isolé.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { z } from "zod";

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src", "server.js");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-e2e-"));
const DATA = path.join(tmp, "data");
const env = { ...process.env, BRIDGE_DIR: DATA, BRIDGE_CHANNELS: "1", BRIDGE_PORT: "17777" };

function folder(name, pkg) {
  const d = path.join(tmp, name);
  fs.mkdirSync(d, { recursive: true });
  if (pkg) fs.writeFileSync(path.join(d, "package.json"), JSON.stringify(pkg));
  return d;
}

const ChannelNote = z.object({ method: z.literal("notifications/claude/channel"), params: z.object({ content: z.string(), meta: z.record(z.string()) }) });

async function connect(cwd) {
  const client = new Client({ name: "e2e", version: "0" });
  const inbox = [];
  client.setNotificationHandler(ChannelNote, (n) => inbox.push(n.params));
  await client.connect(new StdioClientTransport({ command: "node", args: [SERVER], cwd, env, stderr: "inherit" }));
  const call = async (name, args = {}) => (await client.callTool({ name, arguments: args })).content[0].text;
  return { client, inbox, call, instructions: client.getInstructions() };
}

const waitFor = async (fn, ms = 6000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error("timeout");
};

const front = await connect(folder("shop-front", { description: "Boutique Nuxt", dependencies: { nuxt: "3", vue: "3" } }));
const back = await connect(folder("shop-api", { dependencies: { express: "4" } }));

assert.match(front.instructions, /agent "shop-front"/);
assert.match(await front.call("bridge_team"), /Nuxt — Boutique Nuxt/);

// Rejoindre un projet : l'autre agent est prévenu par un event "team".
await front.call("bridge_profile", { project: "shop" });
await back.call("bridge_profile", { project: "shop", role: "API REST" });
const teamEvt = await waitFor(() => front.inbox.find((e) => e.meta.type === "team"));
assert.match(teamEvt.content, /shop-api/);

// Envoi à toute l'équipe, push channel avec skills suggérés.
await front.call("bridge_send", { to: "all", text: "Expose POST /videos", skills: ["superpowers:test-driven-development"] });
const req = await waitFor(() => back.inbox.find((e) => e.meta.from === "shop-front"));
assert.equal(req.content, "Expose POST /videos");
assert.equal(req.meta.skills, "superpowers:test-driven-development");

// Question synchrone : la réponse revient dans le résultat de l'outil, pas en channel.
const ask = front.call("bridge_send", { to: "shop-api", type: "question", text: "Port ?", wait_seconds: 10 });
const q = await waitFor(() => back.inbox.find((e) => e.content === "Port ?"));
await back.call("bridge_send", { to: "shop-front", type: "answer", text: "8080", reply_to: Number(q.meta.id) });
assert.match(await ask, /8080/);
await new Promise((r) => setTimeout(r, 1500));
assert.ok(!front.inbox.some((e) => e.content === "8080"), "réponse attendue livrée en double");

// Erreurs utiles.
assert.match(await front.call("bridge_send", { to: "nobody", text: "x" }), /inconnu/);

// Notes partagées.
await back.call("bridge_note", { action: "set", key: "API contract", content: "POST /videos" });
assert.equal(await front.call("bridge_note", { action: "get", key: "api-contract" }), "POST /videos");

// Livraison différée : message envoyé pendant que le destinataire est hors ligne.
await back.client.close();
await new Promise((r) => setTimeout(r, 500));
assert.match(await front.call("bridge_send", { to: "shop-api", text: "Au réveil" }), /hors ligne/);
const back2 = await connect(path.join(tmp, "shop-api"));
assert.match(back2.instructions, /agent "shop-api"/, "même nom après redémarrage");
await waitFor(() => back2.inbox.find((e) => e.content === "Au réveil"));

await front.client.close();
await back2.client.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log("✓ e2e OK");
process.exit(0);
