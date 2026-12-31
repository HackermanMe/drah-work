// Pilote commun des autres agents du marché : tous parlent l'Agent Client Protocol (agentclientprotocol.com), du JSON-RPC 2.0, un message par ligne.
// Un processus par tour, comme pour Codex. Ce qu'il raconte est ramené au format de Claude Code : le reste de Drah Work n'y voit pas de différence.
import fs from "node:fs";
import path from "node:path";
import { done, partial, text, tokens, use } from "./engines.js";
import { killTree } from "./home.js";
import { tr } from "./i18n.js";

const { version } = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const WAIT = 90_000; // certains outils mettent longtemps à démarrer ; le tour lui-même n'a pas de limite
const LOGIN = -32000; // code du protocole : connexion nécessaire
// Reprendre une connexion déjà faite dans l'outil. Aucune de ces méthodes n'ouvre de page : sans connexion, l'outil refuse.
const saved = (m) => ["cursor_login", "cached_token"].includes(m.id) || (m.id === "xai.api_key" && !!process.env.XAI_API_KEY);

// Demandes numérotées, dans les deux sens. heard : ce que l'agent dit ou demande de lui-même.
function connect(proc, heard) {
  const waiting = new Map(), gone = Object.assign(new Error("closed"), { closed: true });
  let n = 0, rest = "", over = false;
  const send = (m) => { if (proc.stdin.writable) proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`); };
  const read = (line) => {
    let m; try { m = JSON.parse(line); } catch { return; } // certains outils écrivent aussi autre chose
    if (m?.method) return heard(m);
    const w = waiting.get(m?.id), e = m?.error;
    if (!w) return;
    waiting.delete(m.id);
    clearTimeout(w.timer);
    if (e) w.ko(Object.assign(new Error([e.code === LOGIN && "Not logged in:", e.message, typeof e.data === "string" ? e.data : e.data?.details || e.data?.message].filter(Boolean).join(" ")), { code: e.code }));
    else w.ok(m.result || {});
  };
  proc.stdin.on("error", () => { /* processus déjà terminé */ });
  proc.stdout.setEncoding("utf8"); // un accent peut être coupé entre deux paquets
  proc.stdout.on("data", (d) => { const lines = (rest + d).split("\n"); rest = lines.pop(); lines.forEach(read); });
  for (const end of ["close", "error"]) proc.on(end, () => { over = true; for (const w of waiting.values()) { clearTimeout(w.timer); w.ko(gone); } });
  const call = (method, params, ms = WAIT) => new Promise((ok, ko) => {
    if (over) return ko(gone);
    const id = ++n;
    waiting.set(id, { ok, ko, timer: ms ? setTimeout(() => { waiting.delete(id); ko(new Error(tr("No answer from the tool ({0}).", method))); }, ms) : null });
    send({ id, method, params });
  });
  return { call, send };
}

// Présentations : ce que l'agent sait faire, et de quoi ouvrir une conversation, connexion déjà faite comprise.
async function greet(call) {
  const { agentCapabilities: can = {}, authMethods } = await call("initialize", { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, subagents: {} }, clientInfo: { name: "drah-work", title: "Drah Work", version } });
  const open = async (method, params) => {
    try { return await call(method, params); } catch (e) {
      const known = e.code === LOGIN && authMethods?.find(saved);
      if (!known) throw e;
      await call("authenticate", { methodId: known.id, _meta: { headless: true } });
      return call(method, params);
    }
  };
  return { can, more: can.sessionCapabilities || {}, open };
}

const shut = (proc) => { proc.stdin.end(); setTimeout(killTree, 2000, proc).unref(); }; // la plupart sortent d'eux-mêmes

const flat = (list) => (list || []).flatMap((x) => (x.options ? flat(x.options) : [x]));
// Un réglage de la conversation : modèle, effort ou mode. Le protocole a deux écritures ; l'ancienne (models, modes) sert encore beaucoup.
function setting(s, kind, call, sessionId) {
  const c = s.configOptions?.find((x) => x.category === kind || (!x.category && x.id === kind));
  if (c?.options) return { now: c.currentValue, list: flat(c.options).map((x) => ({ id: x.value, name: x.name })), set: async (value) => Object.assign(s, await call("session/set_config_option", { sessionId, configId: c.id, value })) };
  if (kind === "model" && s.models) return { now: s.models.currentModelId, list: s.models.availableModels.map((m) => ({ id: m.modelId, name: m.name })), set: (modelId) => call("session/set_model", { sessionId, modelId }) };
  if (kind === "mode" && s.modes) return { now: s.modes.currentModeId, list: s.modes.availableModes, set: (modeId) => call("session/set_mode", { sessionId, modeId }) };
  return { list: [] };
}
const offers = (s) => { const m = setting(s, "model"); return { models: m.list, now: m.now || "", efforts: setting(s, "thought_level").list.map((x) => x.id) }; };

// Ce que l'outil propose, sans rien lui demander d'autre : ni message, ni appel de modèle.
export async function options(proc, cwd) {
  let said = () => {};
  const { call } = connect(proc, ({ params }) => { if (params?.update?.configOptions) said(params.update); });
  try {
    const { more, open } = await greet(call), s = await open("session/new", { cwd, mcpServers: [] });
    if (!offers(s).models.length) await new Promise((ok) => { setTimeout(ok, 1500); said = (u) => { s.configOptions = u.configOptions; if (offers(s).models.length) ok(); }; }); // sa liste peut suivre de peu l'ouverture
    if (more.delete) await call("session/delete", { sessionId: s.sessionId }, 5000).catch(() => {});
    return offers(s);
  } finally { shut(proc); }
}

// Le mode de l'outil qui correspond au nôtre, reconnu à son nom. C'est Drah Work qui répond à ses demandes : il lui faut un mode où il demande,
// sauf si l'utilisateur laisse tout passer.
const PLAN = (m) => /(?<![a-z])plan|read.?only/i.test(`${m.id} ${m.name}`) || m.id === "ask", FREE = (m) => /yolo|bypass|auto|full|accept|don.?t.?ask/i.test(`${m.id} ${m.name}`);
export function modeFor({ now, list }, mode) {
  const loose = ["auto", "bypassPermissions"].includes(mode), fits = (m) => !!m && !PLAN(m) && (loose || !FREE(m)), cur = list.find((m) => m.id === now);
  const wanted = mode === "plan" ? list.find(PLAN) || list.find((m) => !FREE(m)) : fits(cur) ? cur : list.find(fits);
  return wanted && wanted.id !== now ? wanted.id : null;
}

const QUIET_MS = Number(process.env.DRAH_RESUME_MS) || 6000;
const KIND = { read: "Read", edit: "Edit", delete: "Delete", move: "Move", search: "Grep", execute: "Bash", fetch: "WebFetch", think: "TodoWrite" };
const LOOK = ["read", "search", "think"], CHANGE = ["edit", "delete", "move"];
const OURS = /^(?:mcp_{1,2})?(?:drah[^a-z]{1,3})?(drah_[a-z]+)(?:\s*\(drah\b[^)]*\)(?::[\s\S]*)?)?$/i;
// L'un de nos outils d'équipe, quelle que soit la façon dont l'agent l'écrit. Une commande ou un changement de fichier n'en est jamais un.
export const ours = (c) => ([...CHANGE, "execute"].includes(c.kind) ? null : (OURS.exec(String(c.name || "")) || OURS.exec(String(c.title || "").trim()))?.[1].toLowerCase() || null);

// Un appel d'outil, au format de Claude Code : son nom et ce qu'il vise.
export function described(c) {
  const raw = c.rawInput && typeof c.rawInput === "object" && !Array.isArray(c.rawInput) ? c.rawInput : {}, title = String(c.title || "").replace(/[`\s]+/g, " ").trim().slice(0, 200), mine = ours(c);
  if (mine) return [`mcp__drah__${mine}`, raw.arguments && typeof raw.arguments === "object" ? raw.arguments : raw];
  if (["subagent_type", "agent_type", "agent_name"].some((k) => typeof raw[k] === "string")) return ["Task", { ...raw, description: raw.description || raw.subagent_type || raw.agent_type || raw.agent_name }]; // il confie ça à un sous-agent
  if (c.kind === "execute") return ["Bash", { command: [].concat(raw.command || title).join(" ") }];
  const file = c.locations?.[0]?.path || c.content?.find((x) => x.path)?.path, input = { ...raw, ...(file ? { file_path: file } : {}) };
  return KIND[c.kind] && ["file_path", "path", "pattern", "url", "query"].some((k) => typeof input[k] === "string") ? [KIND[c.kind], input] : [title || "outil", input];
}

// Tokens du tour, quand l'outil les donne. Ce qui est relu du cache y est compté dans l'entrée ou à côté : le total le dit.
function spent(u) {
  if (!u) return {};
  const seen = u.inputTokens || 0, out = u.outputTokens || 0, hit = u.cachedReadTokens || 0, kept = hit + (u.cachedWriteTokens || 0), beyond = (u.totalTokens || 0) - seen - out;
  const apart = !u.totalTokens || beyond >= kept ? kept : 0;
  return tokens(seen + apart, hit, out + Math.max(0, beyond - apart)); // le reste : sa réflexion
}

const IMAGE = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp" };
const picture = (f) => { const mimeType = IMAGE[path.extname(f).toLowerCase()]; try { return mimeType && fs.statSync(f).size < 5e6 ? [{ type: "image", mimeType, data: fs.readFileSync(f, "base64") }] : []; } catch { return []; } };

// Une commande qui ne se rattrape pas se demande, même en automatique : effacer en masse hors de son dossier, jeter du travail non enregistré, publier,
// déployer, toucher au système, lancer un script venu du web. Un filet contre l'erreur d'un agent, pas une protection contre un outil malveillant.
const AWAY = String.raw`["']?(?:~|\.\.|[a-z]:|[$%*]|/(?![a-z](?:\s|$))|\.(?:git)?/?["']?(?:\s|$))`;
const RISKY = new RegExp([String.raw`\b(?:rm|rd|rmdir|del|erase|ri|remove-item)\b(?=[^;&|]*\s(?:-[-\w]*r|/s\b))[^;&|]*\s${AWAY}`,
  String.raw`\bgit\s+(?:-\w+\s+(?:"[^"]*"|\S+)\s+)*(?:push\b|reset\b[^;&|]*\s--hard|clean\b[^;&|]*\s-\w*f|(?:checkout|restore)\s+(?:--\s+)?\.(?:\s|$)|stash\s+(?:drop|clear))`,
  String.raw`\b(?:npm|pnpm|yarn|bun|cargo|poetry|uv|gem|firebase|fly|flyctl|wrangler|vercel|netlify|railway|serverless|sls|cdk)\s+(?:npm\s+|run\s+)?(?:publish|deploy|push)\b`,
  String.raw`\b(?:sudo|doas|diskpart|mkfs|shutdown|reboot)\b|\bformat\s+[a-z]:|\bdrop\s+(?:database|schema|table)\b`,
  String.raw`\b(?:curl|wget)\b[^;&]*\|\s*(?:ba|z|da)?sh\b|\|\s*(?:iex|invoke-expression)\b`].join("|"));
const plain = (s) => String(s).replace(/\\/g, "/").toLowerCase();
export const risky = (command, cwd) => RISKY.test(plain(command).split(plain(cwd)).join("."));

// Un tour complet. rules : consignes de l'équipe, données à part quand l'outil l'accepte, sinon avec le premier message (first).
// ask : demander à l'utilisateur ; lost : la conversation à reprendre n'existe plus. Rend de quoi l'interrompre.
export function converse(proc, { cwd, dirs = [], server = null, rules = "", first = false, resume = null, model = "", effort = "", mode = "auto", readonly = false, prompt, files = [], ask, emit, learn = () => {}, lost = () => {} }) {
  const calls = new Map(), kids = new Map(); // kids : conversations de ses sous-agents → { call, on }
  let sessionId = null, buf = "", last = "", thinking = false, cost = 0, heard = 0, quiet = false, halted = false, muted = false;
  const tell = (e) => { if (!muted) emit(e); };
  const flush = () => { if (buf.trim()) { last = buf.trim(); tell(text(buf)); } buf = ""; };
  const close = () => shut(proc);

  // Un appel d'outil arrive en plusieurs fois : montré dès qu'on sait ce qu'il vise, refermé quand il a répondu.
  function tool(u, kid) {
    const id = kid ? `${kid.call}/${u.toolCallId}` : u.toolCallId, say = (e) => tell(kid ? { ...e, parent_tool_use_id: kid.call } : e);
    const c = Object.assign(calls.get(id) || {}, Object.fromEntries(Object.entries(u).filter(([, v]) => v != null))), over = ["completed", "failed"].includes(c.status);
    calls.set(id, c);
    if (!c.shown && (over || c.status === "in_progress" || c.locations?.length || Object.keys(c.rawInput || {}).length)) {
      c.shown = true;
      if (!kid) { flush(); last = ""; thinking = false; }
      say(use(id, ...described(c)));
    }
    if (over && !c.over) { c.over = true; say(done(id, (Array.isArray(c.content) ? c.content : []).map((x) => x.content?.text || "").join("\n"), c.status === "failed")); }
    return c;
  }

  // Un sous-agent annoncé par la norme : il apparaît quand il travaille, et s'en va quand il a fini.
  function child(u) {
    const kid = kids.get(u.sessionId) || { call: `acp-${u.sessionId}`, on: false }, now = u.state?.state;
    kids.set(u.sessionId, kid);
    kid.name = u.title || u.description || kid.name;
    if (["running", "requires_action"].includes(now) && !kid.on) {
      const asked = [...calls].find(([, c]) => c.shown && !c.over && described(c)[0] === "Task"); // l'appel qui l'a lancé : une seule silhouette pour les deux
      if (asked) { asked[1].over = true; tell(done(asked[0], "")); }
      kid.on = true;
      tell(use(kid.call, "Task", { description: kid.name || "sous-agent" }));
    } else if (["idle", "unknown"].includes(now) && kid.on) { kid.on = false; tell(done(kid.call, "", u.state.stopReason === "error")); }
  }

  // Ce qu'il peut faire sans demander : oui, non, ou à l'utilisateur de décider (undefined). Même en automatique, changer un fichier hors de son dossier se demande.
  const away = (c) => (c.locations || []).some((l) => { const r = path.relative(cwd, path.resolve(cwd, l.path)); return r.startsWith("..") || path.isAbsolute(r); });
  function may(c) {
    if (LOOK.includes(c.kind) || ours(c)) return true;
    if (readonly) return false;
    if (mode === "plan") return [...CHANGE, "execute", "switch_mode"].includes(c.kind) ? false : undefined;
    if (mode === "bypassPermissions") return true;
    const change = CHANGE.includes(c.kind), { command } = described(c)[1];
    if ((change && away(c)) || (command && risky(command, cwd))) return undefined;
    return mode === "auto" || (mode === "acceptEdits" && change && c.kind !== "delete") || undefined;
  }
  async function permit({ id, params: { sessionId: from, toolCall, options: ways } }) {
    const c = tool(toolCall, kids.get(from)), ok = may(c) ?? (await ask(...described(c))).allow;
    // Une fois, pas « toujours » : ce choix-là s'écrirait dans les réglages de l'outil de l'utilisateur.
    const way = (ok ? ["allow_once", "allow_always"] : ["reject_once", "reject_always"]).map((k) => ways.find((o) => o.kind === k)).find(Boolean);
    send({ id, result: { outcome: way && !halted ? { outcome: "selected", optionId: way.optionId } : { outcome: "cancelled" } } });
  }

  const { call, send } = connect(proc, (m) => {
    const u = m.params?.update;
    if (m.method === "session/request_permission") return void permit(m).catch(() => send({ id: m.id, result: { outcome: { outcome: "cancelled" } } }));
    if (m.method !== "session/update") return void (m.id !== undefined && send({ id: m.id, error: { code: -32601, message: "Method not found" } }));
    if (quiet || !u) return;
    const kid = kids.get(m.params.sessionId);
    heard = Date.now();
    if (u.sessionUpdate === "subagent_update") return child(u);
    if (kid) return void (/^tool_call/.test(u.sessionUpdate) && tool(u, kid)); // le reste de sa conversation ne regarde que son agent
    if (u.sessionUpdate === "agent_message_chunk") { if (u.content?.type !== "text") return; thinking = false; buf += u.content.text; tell(partial(buf)); }
    else if (u.sessionUpdate === "agent_thought_chunk") { if (!thinking) tell({ type: "assistant", message: { content: [{ type: "thinking" }] } }); thinking = true; }
    else if (u.sessionUpdate === "tool_call" || u.sessionUpdate === "tool_call_update") tool(u);
    else if (u.sessionUpdate === "usage_update") { if (u.cost?.currency === "USD") cost = u.cost.amount; tell({ type: "context", used: u.used }); }
  });

  const talk = async () => {
    const { can, more, open } = await greet(call), aside = !!more.systemPrompt && !!rules, back = more.resume ? "session/resume" : can.loadSession ? "session/load" : null;
    const place = { cwd, mcpServers: server ? [{ name: "drah", command: server.command, args: server.args, env: Object.entries(server.env).map(([name, value]) => ({ name, value })) }] : [],
      ...(more.additionalDirectories && dirs.length ? { additionalDirectories: dirs } : {}), ...(aside ? { systemPrompt: { mode: "append", content: [{ type: "text", text: rules }] } } : {}) };
    let s = null;
    if (resume) {
      quiet = true; // « session/load » rejoue toute la conversation
      try { s = back && await open(back, { ...place, sessionId: resume }); } catch (e) { if (e.closed || e.code === LOGIN) throw e; }
      quiet = false;
      if (!s) { lost(); return close(); }
    } else s = await open("session/new", place);
    sessionId = resume || s.sessionId;
    const get = (kind) => setting(s, kind, call, sessionId), optional = (p) => p.catch((e) => { if (e.closed) throw e; });
    if (!resume) learn({ id: "", ...offers(s) });
    if (model && get("model").list.length && get("model").now !== model) {
      if (!get("model").list.some((m) => m.id === model)) throw new Error(`Invalid model: ${model}`);
      await get("model").set(model);
      learn({ id: model, efforts: offers(s).efforts });
    }
    const level = get("thought_level"), way = modeFor(get("mode"), readonly && mode !== "plan" ? "default" : mode);
    if (effort && level.now !== effort && level.list.some((x) => x.id === effort)) await optional(level.set(effort));
    if (way) await optional(get("mode").set(way));
    tell({ type: "system", subtype: "init", session_id: back ? sessionId : null, model: get("model").list.find((m) => m.id === (model || get("model").now))?.name || (get("model").list.length ? model : "") });
    buf = last = ""; // une fin de relecture arrivée en retard ne fait pas partie de sa réponse
    const r = await call("session/prompt", { sessionId, prompt: [{ type: "text", text: `${first && !aside ? `${rules}\n\n` : ""}${prompt}` }, ...(can.promptCapabilities?.image ? files.flatMap(picture) : [])] }, 0);
    // Ses sous-agents peuvent finir après lui, et il conclut alors avec ce qu'ils rapportent. Rien n'annonce cette fin-là : un silence en tient lieu.
    if ([...kids.values()].some((k) => k.on)) while (!halted && ([...kids.values()].some((k) => k.on) || Date.now() - heard < QUIET_MS)) await new Promise((ok) => setTimeout(ok, 200));
    flush();
    const ok = r.stopReason === "end_turn" || (!!last && r.stopReason !== "cancelled");
    tell({ type: "result", is_error: !ok, result: ok ? last : tr("The turn stopped early ({0}).", r.stopReason), total_cost_usd: cost, ...spent(r.usage) });
    close();
  };
  talk().catch((e) => { if (e.closed) return; flush(); tell({ type: "result", is_error: true, result: e.message, total_cost_usd: cost }); close(); });

  // Interrompre proprement : l'outil range sa conversation avant de s'arrêter. mute : rien ne sera raconté de la fin de ce tour.
  return { halt(mute = false) { muted ||= mute; halted = true; if (sessionId) send({ method: "session/cancel", params: { sessionId } }); setTimeout(killTree, sessionId ? 2000 : 0, proc).unref(); } };
}
