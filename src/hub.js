// Hub web du moteur : sert l'interface (ui/dist), l'API et le flux temps réel ; relaie /btw et les autorisations.
import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as store from "./store.js";
import * as runtime from "./runtime.js";
import * as approvals from "./approvals.js";
import * as telegram from "./telegram.js";
import * as hearing from "./transcribe.js";
import * as peers from "./peers.js";
import * as autostart from "./autostart.js";
import * as review from "./review.js";
import { aside } from "./aside.js";
import * as votes from "./votes.js";
import * as quota from "./quota.js";
import * as usage from "./usage.js";
import { installed } from "./engines.js";
import * as later from "./later.js";
import * as presence from "./presence.js";
import { fileHeaders } from "./files.js";
import { watch, changes } from "./watch.js";
import { PORT, HUB_URL, TOKEN, VERSION } from "./client.js";
import { CLAUDE_JSON } from "./home.js";
import { lang, reread, tr } from "./i18n.js";

export { PORT, HUB_URL };
const UI_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "ui", "dist");
const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const isWin = process.platform === "win32";
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png",
  ".woff2": "font/woff2", ".woff": "font/woff", ".json": "application/json", ".webmanifest": "application/manifest+json", ".ico": "image/x-icon" };

function body(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.setEncoding("utf8"); // un accent peut être coupé entre deux paquets
    req.on("data", (c) => { data += c; if (data.length > store.MAX_ATTACHMENT * 1.4 + 1e5) req.destroy(); });
    req.on("end", () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
  });
}
const json = (res, code, v) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(v)); };
const proj = (v) => v || null;

// Outils installés sur cet ordinateur. Revus toutes les 20 s : un outil installé entre-temps apparaît tout seul.
// Sous Windows, Codex refait les droits de son bac à sable à chaque commande : plus de 3 minutes par relecture, il n'est pas proposé comme relecteur.
let found = { at: 0, list: [] };
const engines = () => {
  if (Date.now() - found.at > 20_000) found = { at: Date.now(), list: runtime.ENGINES.map((e) => ({ ...e, installed: installed(e.id), reviewer: !(e.id === "codex" && isWin) })) };
  return found.list;
};

// Questions en attente d'une réponse de l'utilisateur, recalculées seulement quand le journal change.
let asked = { log: null, ids: [] };
function openQuestions() {
  const all = store.allMessages();
  if (asked.log !== all) asked = { log: all, ids: all.slice(-2000).filter((m) => m.type === "help" && m.to.includes("user") && store.isOpenQuestion(m, all)).map((m) => ({ id: m.id, project: m.project || null, from: m.from })) };
  return asked.ids;
}

// Choix proposés par l'interface, dans la langue du moment.
const said = (list) => list.map((o) => ({ ...o, label: tr(o.label), ...(o.hint ? { hint: tr(o.hint) } : {}) }));

function state() {
  const tg = telegram.config(), projs = store.projects(), recent = store.allMessages().slice(-400), reminders = later.list(), all = store.agents();
  const limitUntil = (a) => { const l = a.hosted && !a.remote && usage.limitOf(a); return l ? new Date(l.until).toISOString() : null; };
  const agents = all.map((a) => ({
    name: a.name, cwd: a.cwd, stack: a.stack, role: a.role, project: a.project, status: a.status, statusText: store.statusText(a),
    stateSince: a.stateSince, client: a.client, hosted: !!a.hosted, lead: !!a.lead, model: a.model || "", modelUsed: a.modelUsed || "",
    label: a.label || "", color: a.color || "", icon: a.icon || "", look: a.look || "", instructions: a.instructions || "",
    typing: runtime.liveState(a.name).typing, waiting: a.remote ? [] : store.waiting(a.name, recent), back: reminders.filter((x) => x.by === a.name).map((x) => x.at).sort()[0] || null,
    engine: a.engine || "claude", kept: Object.keys(a.kept || {}), limited: limitUntil(a), teams: !!a.teams, light: !!a.light, effort: a.effort || "", autocompact: a.autocompact || 0, budget: a.budget || 0, overBudget: runtime.overBudget(a), context: a.context || 0, remote: a.remote || null, permissionMode: a.permissionMode || "auto", now: a.status === "busy" || a.status === "starting" ? a.now || "" : "", cost: a.cost || 0, turns: a.turns || 0,
  })).sort((a, b) => Number(b.lead) - Number(a.lead) || a.name.localeCompare(b.name));
  return {
    version: VERSION,
    lang: lang(),
    projects: Object.keys(projs).sort(),
    projectInfo: Object.fromEntries(Object.keys(projs).map((p) => [p, store.projectInfo(p, projs)])),
    agents,
    questions: openQuestions(),
    approvals: approvals.list(),
    autostart: autostart.enabled(),
    telegram: { configured: !!tg.token, paired: !!tg.chatId, group: tg.chatId < 0, bot: tg.bot || null, mirror: !!tg.mirror, pairCode: tg.chatId ? null : tg.pairCode || null, humans: (tg.humans || []).map((h) => ({ id: h.id, name: h.name, follows: h.follows || [] })) },
    models: said(runtime.MODELS),
    engines: engines(),
    usage: runtime.subscriptions(all),
    efforts: said(runtime.EFFORTS),
    contextLimits: runtime.CONTEXT_LIMITS,
    settings: store.settings(),
    engineModels: Object.fromEntries(Object.entries(runtime.ENGINE_MODELS).map(([id, list]) => [id, said(list)])),
    permissionModes: said(runtime.PERMISSION_MODES),
    machine: peers.machine().name,
    peers: peers.status(),
  };
}

// Dossiers proposés pour lancer un agent : ceux où tu as déjà ouvert Claude Code.
function recentFolders() {
  const known = new Set(store.agents().map((a) => path.resolve(a.cwd || "").toLowerCase()));
  let dirs = [];
  try { dirs = Object.keys(JSON.parse(fs.readFileSync(CLAUDE_JSON, "utf8")).projects || {}); } catch { /* pas de config */ }
  const home = path.resolve(os.homedir()).toLowerCase();
  return [...new Set(dirs.map((d) => path.resolve(d)))]
    .filter((d) => fs.existsSync(d) && d.toLowerCase() !== home && !/[\\/](temp|tmp)[\\/]/i.test(d) && !/[\\/]\.(agent-bridge|drah-work)([\\/]|$)/i.test(d))
    .map((d) => ({ path: d, name: path.basename(d), parent: path.basename(path.dirname(d)), known: known.has(d.toLowerCase()) }))
    .slice(0, 80);
}

function boardSig() {
  const sig = [];
  const walk = (p) => {
    for (const f of fs.readdirSync(p, { withFileTypes: true })) {
      const fp = path.join(p, f.name);
      if (f.isDirectory()) walk(fp);
      else if (!f.name.endsWith(".lock") && !f.name.endsWith(".tmp")) sig.push(`${fp}:${fs.statSync(fp).mtimeMs}`);
    }
  };
  for (const d of ["tasks", "notes"]) { try { walk(path.join(store.DIR, d)); } catch { /* absent */ } }
  try { sig.push(`later:${fs.statSync(path.join(store.DIR, "later.json")).mtimeMs}`); } catch { /* absent */ }
  return sig.sort().join("|");
}

// ---------- Temps réel : un seul calcul d'état, partagé par toutes les fenêtres ouvertes ----------

const streams = new Set();
let offset = 0, sent = { rest: "", agents: new Map(), board: "" };
const broadcast = (ev, data) => { const s = `event: ${ev}\ndata: ${data}\n\n`; for (const r of streams) r.write(s); };

// Envoie ce qui a changé depuis la dernière fois : messages, réglages, et seulement les agents modifiés.
function pump() {
  if (!streams.size) return;
  try {
    const r = store.readFrom(offset);
    offset = r.offset;
    for (const m of r.msgs) broadcast("message", JSON.stringify(m));
    const { agents, ...rest } = state(), s = JSON.stringify(rest), now = new Map(agents.map((a) => [a.name, JSON.stringify(a)]));
    if (s !== sent.rest) broadcast("state", JSON.stringify({ ...rest, agents }));
    else {
      const set = agents.filter((a) => sent.agents.get(a.name) !== now.get(a.name)), gone = [...sent.agents.keys()].filter((n) => !now.has(n));
      if (set.length || gone.length) broadcast("agents", JSON.stringify({ set, gone }));
    }
    const board = boardSig();
    if (board !== sent.board) broadcast("board", "{}");
    sent = { rest: s, agents: now, board };
  } catch { /* fichier momentanément illisible : le prochain passage rattrape */ }
}

let soon = null;
runtime.events.on("agent", (e) => {
  if (e.type === "activity") {
    broadcast("activity", JSON.stringify(e.event));
    if (e.event.kind === "turn") setTimeout(() => quota.refresh([store.agent(e.agent)?.engine]), 1500).unref(); // Codex finit d'écrire sa session juste après
  } else if (e.type === "draft") { if (e.text === null) pump(); broadcast("draft", JSON.stringify({ agent: e.agent, text: e.text })); } // le message final part avant la fin du brouillon
  else soon ??= setTimeout(() => { soon = null; pump(); }, 25);
});
approvals.events.on("change", pump);
usage.events.on("hit", () => gauges());
usage.events.on("change", () => { soon ??= setTimeout(() => { soon = null; pump(); }, 25); });
hearing.events.on("listen", (job) => broadcast("listen", JSON.stringify(job))); // vocal de Telegram : une fenêtre ouverte l'écrit
changes.on("change", pump);

// Part utilisée des abonnements au travail ; de tous quand l'un est à sa limite, pour choisir lequel prend la suite.
const gauges = () => quota.refresh(runtime.subscriptions().limits.length ? undefined : store.agents().filter((a) => a.hosted && !a.remote).map((a) => a.engine));

function stream(req, res) {
  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
  if (!streams.size) { offset = store.readFrom(0).offset; sent = { rest: "", agents: new Map(), board: boardSig() }; void gauges(); } // personne ne regardait
  res.write(`retry: 1000\nevent: state\ndata: ${JSON.stringify(state())}\n\n`); // retry : la page revient vite après un redémarrage
  for (const a of store.agents()) { const text = runtime.liveState(a.name).draft; if (text) res.write(`event: draft\ndata: ${JSON.stringify({ agent: a.name, text })}\n\n`); }
  streams.add(res);
  const ka = setInterval(() => res.write(": ka\n\n"), 20_000);
  req.on("close", () => { clearInterval(ka); streams.delete(res); if (!streams.size) presence.gone(); });
}

const has = (cmd) => spawnSync(isWin ? "where" : "which", [cmd], { stdio: "ignore" }).status === 0;

// Ouvre le dossier d'un agent dans VS Code, l'explorateur ou un terminal (pour reprendre la main soi-même).
function openFolder(a, how) {
  const opts = { detached: true, stdio: "ignore", cwd: a.cwd };
  if (how === "vscode") { spawn("code", [`"${a.cwd}"`], { ...opts, shell: true }).unref(); return tr("VS Code is opening the folder."); }
  if (how === "explorer") { spawn(isWin ? "explorer" : process.platform === "darwin" ? "open" : "xdg-open", [a.cwd], opts).unref(); return tr("Folder opened."); }
  if (isWin) {
    if (has("wt")) spawn("wt", ["-d", a.cwd, "cmd", "/k", "drah", "claude"], opts).unref();
    else spawn(`start "" /D "${a.cwd}" cmd /k drah claude`, { ...opts, shell: true }).unref();
  } else if (process.platform === "darwin") {
    spawn("osascript", ["-e", `tell application "Terminal" to do script ${JSON.stringify(`cd ${JSON.stringify(a.cwd)} && drah claude`)}`], opts).unref();
  } else spawn("x-terminal-emulator", ["-e", "bash", "-lc", `cd ${JSON.stringify(a.cwd)} && drah claude; exec bash`], opts).unref();
  return tr("A terminal is opening in the folder.");
}

// Changer une tâche photographie le dossier de l'agent : dans un fil à part, et dans l'ordre des clics.
let lastChange = Promise.resolve();
const board = (name, ...args) => (lastChange = lastChange.catch(() => {}).then(() => aside("./store.js", name, ...args)));

// « /btw » : la question arrive en urgence chez l'agent interrogé, même en plein travail (Claude Code l'intègre
// au tour en cours). Sa réponse est rendue directement à celui qui demande, sans lui être livrée une deuxième fois.
const questions = new Map(); // « demandeur>interrogé » → question en attente
async function ask({ from, to, question, project }) {
  const target = store.agent(to);
  if (!target) return { answer: null, note: `Unknown agent: ${to}.` };
  const p = project || target.project || null;
  // Il attend déjà notre réponse : s'attendre l'un l'autre bloquerait les deux jusqu'au délai maximal.
  const theirs = questions.get(`${to}>${from}`);
  if (theirs) return { answer: null, note: `${to} is already waiting for your answer to its question #${theirs.id}: “${theirs.text}”. Answer it first with drah_send(to="${to}", type="answer", reply_to=${theirs.id}), then ask your question again.` };
  const set = runtime.awaiting.get(from) || new Set();
  set.add(to);
  runtime.awaiting.set(from, set);
  try {
    let offset = store.readFrom(0).offset;
    const q = store.send({ from, to: [to], text: question, type: "question", project: p, btw: true });
    questions.set(`${from}>${to}`, q);
    const end = Date.now() + 150_000;
    while (Date.now() < end) {
      await new Promise((r) => { const next = () => { clearTimeout(t); changes.off("change", next); r(); }, t = setTimeout(next, 1000); changes.on("change", next); });
      const r = store.readFrom(offset);
      offset = r.offset;
      const reply = r.msgs.find((m) => m.id > q.id && m.from === to && m.to.includes(from) && (m.reply_to === q.id || m.type === "answer"));
      if (reply) {
        store.markRead(from, [reply.id]);
        return { answer: reply.text };
      }
    }
    return { answer: null, note: target.status === "paused" ? `${to} was starting: its answer will reach you as a message.` : undefined };
  } finally {
    questions.delete(`${from}>${to}`);
    set.delete(to);
    if (!set.size) runtime.awaiting.delete(from);
  }
}

// Fichier de la discussion, en entier ou par morceaux (avancer dans un vocal ou une vidéo).
function serveFile(req, res, f) {
  const headers = fileHeaders(f), size = headers["content-length"], m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
  if (!m || (!m[1] && !m[2])) { res.writeHead(200, headers); return void fs.createReadStream(f).pipe(res); }
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start > end) { res.writeHead(416, { "content-range": `bytes */${size}` }); return void res.end(); }
  res.writeHead(206, { ...headers, "content-length": end - start + 1, "content-range": `bytes ${start}-${end}/${size}` });
  fs.createReadStream(f, { start, end }).pipe(res);
}

// Note vocale : l'audio reste à écouter dans l'interface, l'agent reçoit la transcription.
const peaksOf = (list) => [].concat(list || []).slice(0, 64).map((n) => Math.min(100, Math.max(0, Math.round(Number(n) || 0))));
function voiceOf(v) {
  if (!v || !store.isAttachment(v.file) || !fs.existsSync(v.file)) return null;
  return { file: v.file, seconds: Math.min(900, Math.max(0, Math.round(Number(v.seconds) || 0))), peaks: peaksOf(v.peaks) };
}

function serveStatic(req, res, p) {
  let file = path.join(UI_DIR, path.normalize(decodeURIComponent(p)).replace(/^([\\/]*\.\.)+/, ""));
  if (!file.startsWith(UI_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(UI_DIR, "index.html");
  if (!fs.existsSync(file)) { res.writeHead(500, { "content-type": "text/plain; charset=utf-8" }); return res.end(tr("Interface not built: run “npm run build” in the Drah Work folder.")); }
  const ext = path.extname(file);
  if (ext === ".html") {
    res.writeHead(200, { "content-type": MIME[".html"], "cache-control": "no-store" });
    // __BRIDGE_TOKEN__ : nom gardé, pour qu'un moteur d'avant la version 5 serve cette page et qu'elle propose la mise à jour.
    return res.end(fs.readFileSync(file, "utf8").replace("__BRIDGE_TOKEN__", TOKEN).replace('<html lang="en"', `<html lang="${lang()}"`));
  }
  res.writeHead(200, { "content-type": MIME[ext] || "application/octet-stream", "cache-control": p.includes("/assets/") ? "public, max-age=31536000, immutable" : "no-cache" });
  fs.createReadStream(file).pipe(res);
}

async function handle(req, res) {
  if (!ALLOWED_HOSTS.has(req.headers.host)) return json(res, 403, { error: "host" });
  const url = new URL(req.url, HUB_URL);
  const p = url.pathname;
  const q = (k) => url.searchParams.get(k);
  if (!p.startsWith("/api/") && !p.startsWith("/internal/")) return serveStatic(req, res, p);
  if (p === "/api/ping") return json(res, 200, { ok: true, version: VERSION, pid: process.pid });
  if (req.headers["x-bridge-token"] !== TOKEN && q("t") !== TOKEN) return json(res, 401, { error: "token" });

  if (req.method === "GET" && p === "/api/events") return stream(req, res);

  if (req.method === "GET") {
    if (p === "/api/state") return json(res, 200, state());
    if (p === "/api/messages") { // les plus récents, puis les précédents en remontant (before)
      const before = Number(q("before")) || Infinity, limit = Math.min(2000, Number(q("limit")) || 1000);
      return json(res, 200, store.allMessages().filter((m) => (m.project || null) === proj(q("project")) && m.id < before).slice(-limit));
    }
    if (p === "/api/tasks") return json(res, 200, store.tasks(proj(q("project"))));
    if (p === "/api/diff") return json(res, 200, await review.taskDiff(proj(q("project")), q("id")));
    if (p === "/api/notes") return json(res, 200, store.noteList(proj(q("project"))).map((n) => ({ ...n, content: store.noteGet(proj(q("project")), n.key) })));
    if (p === "/api/notes/diff") return json(res, 200, store.noteDiff(proj(q("project")), q("key"), q("from")));
    if (p === "/api/decisions") return json(res, 200, votes.decisions(proj(q("project"))));
    if (p === "/api/later") return json(res, 200, later.list(proj(q("project"))));
    if (p === "/api/activity") {
      const names = q("agent") ? [q("agent")] : store.agents().filter((a) => (a.project || null) === proj(q("project"))).map((a) => a.name);
      return json(res, 200, names.flatMap((n) => store.activity(n, Number(q("limit")) || 150)).sort((a, b) => a.ts.localeCompare(b.ts)).slice(-400));
    }
    if (p === "/api/folders") return json(res, 200, recentFolders());
    if (p === "/api/file") {
      const f = q("path");
      if (!store.isAttachment(f) || !fs.existsSync(f)) return json(res, 404, { error: tr("File not found.") });
      return serveFile(req, res, f);
    }
    return json(res, 404, { error: "not found" });
  }

  const b = await body(req);
  switch (`${req.method} ${p}`) {
    // ---- interne : appelé par les serveurs MCP des agents ----
    case "POST /internal/ask": return json(res, 200, await ask(b));
    case "POST /internal/approval": return json(res, 200, await approvals.request(b.agent, b.tool_name, b.input));
    case "GET /api/peers": return json(res, 200, peers.status());
    case "POST /api/restart": // une version plus récente est installée : elle prend la place de celle-ci
      spawn(process.execPath, [path.join(UI_DIR, "..", "..", "bin", "drah.js"), "start"], { detached: true, stdio: "ignore", windowsHide: true }).unref();
      return json(res, 200, { ok: true });
    case "POST /api/shutdown":
      if (!b.version) return json(res, 409, { error: tr("Drah Work has been updated: restart this session.") }); // session ouverte avec la 3.5
      json(res, 200, { ok: true });
      runtime.stopAll();
      review.stopAll();
      setTimeout(() => process.exit(0), 800);
      return;

    // ---- projets et agents ----
    case "POST /api/projects":
      if (!b.name?.trim()) return json(res, 400, { error: tr("Give the project a name.") });
      return json(res, 200, { project: store.createProject(b.name) });
    case "POST /api/projects/update": {
      const p = store.slug(b.name || ""), patch = { ...runtime.cleanProfile(b), ...(b.review === undefined ? {} : { review: b.review === "auto" ? "auto" : "" }), ...(["auto", "advice", "off"].includes(b.votes) ? { votes: b.votes } : {}) }, before = store.projectInfo(p).instructions;
      if (!store.updateProject(p, patch)) return json(res, 404, { error: tr("Unknown project.") });
      if (patch.instructions !== undefined && patch.instructions !== before) for (const a of store.agents().filter((x) => x.hosted && !x.remote && x.project === p)) runtime.get(a.name).applyPrompt();
      return json(res, 200, store.projectInfo(p));
    }
    case "DELETE /api/projects": {
      for (const a of store.agents().filter((x) => x.project === store.slug(b.name) && x.lead)) runtime.get(a.name).stop();
      return json(res, 200, store.deleteProject(b.name));
    }
    case "POST /api/members": {
      const a = store.agent(b.agent);
      if (!a) return json(res, 404, { error: tr("Unknown agent.") });
      if (b.project) store.joinProject(b.project, a.cwd); else store.leaveProject(a.cwd);
      return json(res, 200, {});
    }
    case "POST /api/agents/launch":
      try {
        const name = runtime.launch({ cwd: String(b.cwd || "").trim().replace(/^"|"$/g, ""), project: b.project, engine: b.engine || "claude", ...runtime.cleanOptions(b) });
        return json(res, 200, { name });
      } catch (e) { return json(res, 400, { error: e.message }); }
    case "POST /api/agents/control": {
      const a = store.agent(b.name);
      if (!a) return json(res, 404, { error: tr("Unknown agent.") });
      if (a.remote && b.action !== "forget") return json(res, 400, { error: tr("This agent runs on the machine “{0}”: steer it from there.", a.remote) });
      const h = runtime.get(a.name);
      if (b.action === "start") { store.upsertAgent(a.name, { hosted: true }); h.start(); }
      else if (b.action === "stop") h.stop();
      else if (b.action === "interrupt") h.interrupt();
      else if (b.action === "restart") h.restart();
      else if (b.action === "new-session") h.newSession();
      else if (b.action === "engine") { try { runtime.setEngine(a.name, b.engine); } catch (e) { return json(res, 400, { error: e.message }); } }
      else if (b.action === "settings") {
        const patch = runtime.cleanOptions(b);
        store.upsertAgent(a.name, patch);
        if (patch.budget !== undefined) runtime.flushQueue(a.name); // budget relevé : reprend les messages en attente
        const { instructions, ...rest } = patch;
        if (h.proc && !h.turnMode && runtime.needsRestart(rest)) h.restart();
        else if (instructions !== undefined) h.applyPrompt();
      } else if (b.action === "open") return json(res, 200, { message: openFolder(a, b.how) });
      else if (b.action === "forget") { h.stop(); store.forgetAgent(a.name); }
      return json(res, 200, { ok: true });
    }
    case "POST /api/team": { // toute l'équipe d'un projet d'un coup
      for (const a of store.agents().filter((x) => x.hosted && !x.remote && x.project === proj(b.project))) {
        const h = runtime.get(a.name);
        if (b.action === "start") h.start();
        else if (b.action === "stop") h.stop();
        else if (b.action === "interrupt" && h.state === "busy") h.interrupt();
      }
      return json(res, 200, {});
    }
    case "POST /api/limits": // limite d'abonnement : attendre, réessayer, passer sur un autre outil, revenir
      try { runtime.limitAction(b); } catch (e) { return json(res, 400, { error: e.message }); }
      pump();
      return json(res, 200, { ok: true });
    case "POST /api/usage": // l'utilisateur regarde ses abonnements : la part utilisée est relue, elle arrive par le flux
      await quota.refresh(undefined, 60_000);
      return json(res, 200, {});
    case "POST /api/autostart":
      try { return json(res, 200, { autostart: autostart.setAutostart(!!b.on) }); }
      catch (e) { return json(res, 400, { error: e.message }); }
    case "POST /api/settings": {
      const { leadModel, reviewModel, language, idleMinutes, awayOnly, defaults, me } = b;
      const saved = store.saveSettings({ ...(typeof leadModel === "string" ? { leadModel } : {}), ...(typeof reviewModel === "string" ? { reviewModel } : {}), ...(["", "en", "fr"].includes(language) ? { language } : {}), ...(Number(idleMinutes) >= 0 && idleMinutes != null ? { idleMinutes: Number(idleMinutes) } : {}),
        ...(typeof awayOnly === "boolean" ? { awayOnly } : {}), ...(me ? { me: runtime.cleanProfile(me) } : {}), ...(defaults ? { defaults: runtime.cleanOptions(defaults) } : {}) });
      reread(); found.at = 0; // les noms des outils suivent la langue
      return json(res, 200, saved);
    }
    case "POST /api/approvals":
      return json(res, approvals.decide(b.id, !!b.allow, b.allow ? undefined : tr("Denied by the user.")) ? 200 : 404, {});

    // ---- conversation ----
    case "POST /api/send": {
      const to = [].concat(b.to || []).filter(Boolean);
      const files = [].concat(b.files || []).filter((f) => store.isAttachment(f) && fs.existsSync(f)), voice = voiceOf(b.voice);
      const text = b.text?.trim() || (files.length ? tr("Attached file.") : "");
      if (!text) return json(res, 400, { error: voice ? tr("Empty transcript: write what you said, the agents only read text.") : tr("Empty message.") });
      if (!to.length && !store.mentionsIn(text, proj(b.project)).length) return json(res, 400, { error: tr("Choose who gets it, or mention them with @.") });
      if (b.at) try { return json(res, 200, { later: later.add({ to: to.length ? to : store.mentionsIn(text, proj(b.project)), text, at: b.at, every: b.every || "", by: "user", project: proj(b.project) }) }); } catch (e) { return json(res, 400, { error: e.message }); }
      return json(res, 200, store.send({ from: "user", to, text, type: b.type === "answer" ? "answer" : "request", project: proj(b.project), reply_to: b.reply_to || null, files, voice }));
    }
    case "POST /api/react":
      try { return json(res, 200, store.react({ from: "user", on: b.id, emoji: b.emoji, toggle: true })); } catch (e) { return json(res, 400, { error: e.message }); }
    case "POST /api/vote":
      try { return json(res, 200, votes.decide({ id: b.id, choice: b.choice })); } catch (e) { return json(res, 400, { error: e.message }); }
    case "POST /api/transcribe": {
      if (b.take) return json(res, 200, { ok: hearing.take(b.id) });
      hearing.done(b.id, { text: String(b.text || "").slice(0, 20_000), peaks: peaksOf(b.peaks) });
      return json(res, 200, {});
    }
    case "DELETE /api/later": return json(res, later.remove(b.id) ? 200 : 404, {});
    case "POST /api/presence":
      if (!b.active) presence.gone();
      else { presence.here(); found.at = 0; pump(); } // de retour sur la page : un outil installé ou connecté entre-temps apparaît tout de suite
      return json(res, 200, {});
    case "POST /api/problem": {
      if (!b.project) return json(res, 400, { error: tr("Choose a project.") });
      if (!b.text?.trim()) return json(res, 400, { error: tr("Describe the problem.") });
      const lead = runtime.ensureLead(b.project);
      const files = [].concat(b.files || []).filter((f) => store.isAttachment(f) && fs.existsSync(f));
      return json(res, 200, { lead, message: store.send({ from: "user", to: [lead], text: b.text.trim(), type: "request", project: b.project, files }) });
    }
    case "POST /api/upload":
      try { return json(res, 200, { path: store.saveAttachment(b.name, Buffer.from(String(b.data || ""), "base64")) }); }
      catch (e) { return json(res, 400, { error: e.message }); }

    // ---- tableau et notes ----
    case "POST /api/tasks": {
      if (!b.title?.trim() || !b.assignee) return json(res, 400, { error: tr("A title and an agent are needed.") });
      const t = store.addTask(proj(b.project), { title: b.title.trim(), details: b.details || "", assignee: b.assignee, created_by: "user", depends_on: b.depends_on || [], contract: b.contract || null });
      await board("announceTask", proj(b.project), t, "user");
      return json(res, 200, t);
    }
    case "POST /api/tasks/update": {
      const task = (await board("changeTask", proj(b.project), b.id, b.patch || {}, "user"))?.task;
      if (task?.status === "done") review.stop(proj(b.project), task.id); // acceptée : inutile de finir de la relire
      if (task && ["done", "doing"].includes(b.patch?.status)) review.settle(proj(b.project), task, task.status === "done" ? tr("I accept task #{0} as it is.", task.id) : tr("I'm taking over task #{0}.", task.id));
      return json(res, 200, task || null);
    }
    case "POST /api/tasks/review":
      try { if (b.stop) review.stop(proj(b.project), Number(b.id)); else await review.request(proj(b.project), b.id); return json(res, 200, {}); } catch (e) { return json(res, 400, { error: e.message }); }
    case "POST /api/tasks/back":
      try { return json(res, 200, review.sendBack(proj(b.project), b.id, { findings: b.findings, remarks: b.remarks, comment: b.comment })); } catch (e) { return json(res, 400, { error: e.message }); }
    case "POST /api/notes/check":
      try { return json(res, 200, { tasks: b.fix ? review.fixContract(proj(b.project), b.key) : review.checkContract(proj(b.project), b.key) || [] }); } catch (e) { return json(res, 400, { error: e.message }); }
    case "DELETE /api/tasks": {
      const t = store.tasks(proj(b.project)).find((x) => x.id === Number(b.id));
      store.deleteTask(proj(b.project), b.id);
      if (t && t.status !== "done") await board("notifyUnblocked", proj(b.project), t, "user", tr("deleted"));
      return json(res, 200, {});
    }
    case "POST /api/notes":
      if (!b.key?.trim()) return json(res, 400, { error: tr("A title is needed.") });
    {
      const key = store.noteSet(proj(b.project), b.key, b.content || "", "user");
      store.notifyContractChange(proj(b.project), key, "user"); // l'utilisateur modifie un contrat : ses implémenteurs sont prévenus
      return json(res, 200, { key });
    }
    case "DELETE /api/notes": store.noteDelete(proj(b.project), b.key); return json(res, 200, {});

    // ---- Telegram, configurable depuis l'interface ----
    case "POST /api/telegram":
      try {
        if (b.action === "off") { telegram.disable(); return json(res, 200, {}); }
        if (b.action === "mirror") { telegram.setMirror(!!(b.on ?? b.value)); return json(res, 200, {}); }
        if (b.action === "invite") return json(res, 200, telegram.invite());
        if (b.action === "remove") return json(res, 200, { name: telegram.removeHuman(b.id).name });
        const r = await telegram.configure(String(b.token || "").trim());
        return json(res, 200, { ...r, link: `https://t.me/${r.bot}?start=${r.pairCode}` });
      } catch (e) { return json(res, 400, { error: b.action ? e.message : tr("Telegram refused the token: {0}", e.message) }); }
    default: return json(res, 404, { error: "not found" });
  }
}

export function startHub() {
  watch();
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => handle(req, res).catch((e) => { try { json(res, 500, { error: String(e.message || e) }); } catch { /* réponse déjà partie */ } }));
    srv.on("error", reject);
    srv.listen(PORT, "127.0.0.1", () => resolve(srv));
  });
}
