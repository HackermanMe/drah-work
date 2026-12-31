// Faux agent ACP : JSON-RPC sur l'entrée et la sortie. Il note tout ce qu'il reçoit, et garde ses conversations dans un fichier.
// FAKE_ACP choisit son époque : « neuf » (réglages et reprise d'aujourd'hui), « ancien » (models, modes, session/load), « oublieux » (ne rouvre rien),
// « seul » (aucun modèle à choisir, comme Copilot gratuit), « tard » (ses modèles suivent l'ouverture), « ferme » (jamais connecté), « jeton » (connecté, mais il faut le lui rappeler). Les mots entre crochets du message choisissent ce qu'il fait.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const style = process.env.FAKE_ACP || "neuf", OUT = process.env.FAKE_OUT, BOOK = path.join(path.dirname(OUT), "conversations.json");
const note = (o) => fs.appendFileSync(OUT, `${JSON.stringify({ bin: "acp", pid: process.pid, args: process.argv.slice(2), ...o })}\n`);
const kept = () => { try { return JSON.parse(fs.readFileSync(BOOK, "utf8")); } catch { return {}; } }, keep = (id, l) => fs.writeFileSync(BOOK, JSON.stringify({ ...kept(), [id]: l }));
const out = (o) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...o })}\n`);
const waiting = new Map(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0, open = style !== "jeton" && style !== "ferme", cancelled = false;
const ask = (method, params) => new Promise((ok) => { waiting.set(`a${++n}`, ok); out({ id: `a${n}`, method, params }); });
const oops = (code, message, data) => Object.assign(new Error(message), { code, data });

let now = { model: "grand", thought_level: "medium", mode: "agent" };
const names = { model: [["grand", "Grand"], ["petit", "Petit"]], thought_level: [["low", "Low"], ["medium", "Medium"], ["high", "High"]], mode: [["agent", "Agent"], ["plan", "Plan"], ["yolo", "Yolo"]] };
const config = () => ({ configOptions: [
  { id: "m", name: "Model", category: "model", type: "select", currentValue: now.model, options: [{ group: "tous", name: "Tous", options: names.model.map(([value, name]) => ({ value, name })) }] },
  { id: "r", name: "Reasoning", category: "thought_level", type: "select", currentValue: now.thought_level, options: names.thought_level.filter(([v]) => now.model === "grand" || v !== "high").map(([value, name]) => ({ value, name })) },
  { id: "x", name: "Mode", category: "mode", type: "select", currentValue: now.mode, options: names.mode.map(([value, name]) => ({ value, name })) }] });
const settings = () => (style === "ancien" ? { models: { currentModelId: now.model, availableModels: names.model.map(([modelId, name]) => ({ modelId, name })) }, modes: { currentModeId: "yolo", availableModes: names.mode.map(([id, name]) => ({ id, name })) } } : config());

async function turn({ sessionId, prompt }) {
  const all = prompt.map((p) => p.text || "").join("\n"), said = all.split("\n---\n").at(-1), log = [...(kept()[sessionId] || []), all], tell = (update) => out({ method: "session/update", params: { sessionId, update } });
  const talk = (text) => tell({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
  const tool = async (toolCallId, o, options) => {
    tell({ sessionUpdate: "tool_call", toolCallId, status: "pending", ...o });
    const r = options && await ask("session/request_permission", { sessionId, toolCall: { toolCallId }, options: [["toujours", "allow_always"], ["oui", "allow_once"], ["non", "reject_once"]].map(([optionId, kind]) => ({ optionId, kind, name: optionId })) });
    note({ asked: o.title, answer: r?.outcome });
    tell({ sessionUpdate: "tool_call_update", toolCallId, status: r && r.outcome.optionId !== "oui" ? "failed" : "completed", content: [{ type: "content", content: { type: "text", text: "fait" } }] });
  };
  if (said.includes("[quota]")) throw oops(-32603, "Internal error", { details: "You have exceeded your monthly quota. Try again in 2 hours." });
  tell({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Voyons" } });
  if (style === "neuf") tell({ sessionUpdate: "usage_update", used: 9000 + 1000 * log.length, size: 200000 });
  talk("Je regarde.");
  await tool("t1", { title: "Read panier.ts", kind: "read", locations: [{ path: path.join(process.cwd(), "src", "panier.ts") }] });
  if (said.includes("[outils]")) {
    await tool("t2", { title: "drah_task (drah MCP Server)", kind: "other", rawInput: { action: "list" } }, true);
    await tool("t3", { title: "`npm test`", kind: "execute", rawInput: { command: "npm test" } }, true);
    await tool("t4", { title: "Edit panier.ts", kind: "edit", locations: [{ path: path.join(process.cwd(), "src", "panier.ts") }] }, true);
    await tool("t5", { title: "Edit profil", kind: "edit", locations: [{ path: path.resolve(process.cwd(), "..", "ailleurs.txt") }] }, true);
    await tool("t6", { title: "Grand ménage", kind: "execute", rawInput: { command: "rm -rf ~/brouillons" } }, true); // demandé seulement : ce faux agent ne lance rien
  }
  if (said.includes("[lentement]")) {
    const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { stdio: "ignore", windowsHide: true });
    note({ child: child.pid });
    talk("Je continue");
    for (let i = 0; i < 200 && !cancelled; i++) await sleep(50);
    if (process.env.FAKE_STUBBORN) await sleep(60_000); // ne répond plus, même à l'arrêt
    child.kill();
    return { stopReason: "cancelled" };
  }
  if (said.includes("[sous-agents]")) {
    const child = (id, o) => tell({ sessionUpdate: "subagent_update", sessionId: id, ...o }), his = (id, update) => out({ method: "session/update", params: { sessionId: id, update } });
    tell({ sessionUpdate: "tool_call", toolCallId: "k1", title: "task", kind: "other", status: "in_progress", rawInput: { subagent_type: "design", description: "Maquette" } });
    child("e1", { title: "Maquette" }); child("e1", { state: { state: "running" } });
    child("e2", { title: "Accessibilité", state: { state: "running" } });
    his("e1", { sessionUpdate: "tool_call", toolCallId: "t1", title: "Read page.tsx", kind: "read", status: "in_progress", locations: [{ path: "/x/page.tsx" }] });
    his("e1", { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "PAS POUR L'ÉQUIPE" } });
    await sleep(500);
    setTimeout(() => { child("e1", { state: { state: "idle", stopReason: "end_turn" } }); child("e2", { state: { state: "unknown" } }); tool("t9", { title: "Read page.tsx", kind: "read", locations: [{ path: "/x/page.tsx" }] }).then(() => talk("Les deux ont rendu leur travail.")); }, 600);
    return { stopReason: "end_turn" }; // il rend la main avant eux
  }
  if (said.includes("[relecture]") || said.includes("JSON object")) talk('Voici : {"summary":"Un oubli.","contract":"aucun","previous":[],"findings":[{"file":"src/panier.ts","line":1,"severity":"grave","title":"Total faux","scenario":"Deux articles : un seul est compté."}]}');
  else { talk("Le panier "); await sleep(150); talk(`est corrigé (${log.length}).`); }
  keep(sessionId, log);
  if (style === "neuf") tell({ sessionUpdate: "usage_update", used: 9500 + 1000 * log.length, size: 200000, cost: { amount: 0.02 * log.length, currency: "USD" } });
  return { stopReason: "end_turn", ...(style === "neuf" ? { usage: { inputTokens: 1200, outputTokens: 80, cachedReadTokens: 9000, cachedWriteTokens: 300, thoughtTokens: 20, totalTokens: 10600 } } : {}) };
}

const does = {
  initialize: () => ({ protocolVersion: 1, agentInfo: { name: "faux", version: "1.0.0" }, authMethods: style === "jeton" ? [{ id: "navigateur", name: "Navigateur" }, { id: "cached_token", name: "Déjà connecté" }] : [{ id: "navigateur", name: "Navigateur" }],
    agentCapabilities: { promptCapabilities: { image: true }, loadSession: style === "ancien", sessionCapabilities: style === "neuf" ? { resume: {}, additionalDirectories: {}, systemPrompt: {}, delete: {} } : {} } }),
  authenticate: ({ methodId }) => { open = methodId === "cached_token"; return {}; },
  "session/new": ({ cwd }) => {
    if (!open) throw oops(-32000, "Authentication required");
    if (!fs.existsSync(cwd)) throw oops(-32602, "Invalid params");
    const sessionId = `conv-${Object.keys(kept()).length + 1}`;
    keep(sessionId, []);
    if (style === "seul" || style === "tard") {
      if (style === "tard") setTimeout(() => out({ method: "session/update", params: { sessionId, update: { sessionUpdate: "config_option_update", ...config() } } }), 60);
      return { sessionId, configOptions: config().configOptions.filter((c) => c.category === "mode") };
    }
    return { sessionId, ...settings() };
  },
  "session/resume": ({ sessionId }) => { if (!kept()[sessionId]) throw oops(-32002, "Resource not found"); return settings(); },
  "session/load": ({ sessionId }) => {
    if (!kept()[sessionId]) throw oops(-32002, "Resource not found");
    for (const text of kept()[sessionId]) { out({ method: "session/update", params: { sessionId, update: { sessionUpdate: "user_message_chunk", content: { type: "text", text } } } }); out({ method: "session/update", params: { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "VIEILLE RÉPONSE" } } } }); }
    return settings();
  },
  "session/delete": ({ sessionId }) => { const { [sessionId]: _, ...l } = kept(); fs.writeFileSync(BOOK, JSON.stringify(l)); return {}; },
  "session/set_config_option": ({ configId, value }) => { now = { ...now, [{ m: "model", r: "thought_level", x: "mode" }[configId]]: value }; return config(); },
  "session/set_model": ({ modelId }) => { now.model = modelId; return {}; },
  "session/set_mode": () => ({}),
  "session/prompt": turn,
};
console.log("Faux agent ACP, prêt."); // une ligne qui n'est pas du JSON : à ignorer
let rest = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => {
  const lines = (rest + d).split("\n");
  rest = lines.pop();
  for (const l of lines) {
    const m = JSON.parse(l);
    if (!m.method) { waiting.get(m.id)?.(m.result); continue; }
    note({ method: m.method, params: m.params });
    if (m.method === "session/cancel") { cancelled = true; for (const ok of waiting.values()) ok({ outcome: { outcome: "cancelled" } }); continue; }
    Promise.resolve().then(() => { if (!does[m.method]) throw oops(-32601, "Method not found"); return does[m.method](m.params); }).then((result) => out({ id: m.id, result }), (e) => out({ id: m.id, error: { code: e.code || -32603, message: e.message, data: e.data } }));
  }
});
process.stdin.on("end", () => { if (process.env.FAKE_STUBBORN) setInterval(() => {}, 1000); else process.exit(0); });
