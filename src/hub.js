// Hub web local : chat de groupe, tâches, notes, gestion des agents + API. Une seule instance par machine.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as store from "./store.js";
import { startTelegram, config as telegramConfig } from "./telegram.js";

export const PORT = Number(process.env.BRIDGE_PORT) || 7777;
export const HUB_URL = `http://localhost:${PORT}`;
const UI = path.join(path.dirname(fileURLToPath(import.meta.url)), "ui.html");

// Jeton anti-CSRF : une page web tierce ne peut ni le lire ni envoyer d'en-tête personnalisé sans CORS.
const TOKEN_FILE = path.join(store.DIR, "token");
const TOKEN = fs.existsSync(TOKEN_FILE) ? fs.readFileSync(TOKEN_FILE, "utf8").trim()
  : (() => { const t = crypto.randomBytes(24).toString("hex"); fs.writeFileSync(TOKEN_FILE, t); return t; })();

const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const isWin = process.platform === "win32";

function body(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => { data += c; if (data.length > store.MAX_ATTACHMENT * 1.4 + 1e5) req.destroy(); });
    req.on("end", () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
  });
}

const json = (res, code, v) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(v)); };

function state() {
  const tg = telegramConfig();
  return {
    projects: Object.keys(store.projects()).sort(),
    agents: store.agents().map((a) => ({
      name: a.name, cwd: a.cwd, stack: a.stack, role: a.role, project: a.project, status: a.status,
      statusText: store.statusText(a), stateSince: a.stateSince, client: a.client, channels: a.channels,
    })).sort((a, b) => a.name.localeCompare(b.name)),
    telegram: { configured: !!tg.token, paired: !!tg.chatId, bot: tg.bot || null, mirror: !!tg.mirror, pairCode: tg.chatId ? null : tg.pairCode || null },
  };
}

// Signature des tâches et notes : l'interface se rafraîchit quand un agent les modifie.
function boardSig() {
  const sig = [];
  const walk = (p) => {
    for (const f of fs.readdirSync(p, { withFileTypes: true })) {
      const fp = path.join(p, f.name);
      if (f.isDirectory()) walk(fp);
      else if (!f.name.endsWith(".lock") && !f.name.endsWith(".tmp")) sig.push(`${fp}:${fs.statSync(fp).mtimeMs}`);
    }
  };
  for (const d of ["tasks", "notes"]) { try { walk(path.join(store.DIR, d)); } catch { /* dossier absent */ } }
  return sig.sort().join("|");
}

const has = (cmd) => spawnSync(isWin ? "where" : "which", [cmd], { stdio: "ignore" }).status === 0;

// « Réveiller » un agent hors ligne : ouvre un terminal dans son dossier avec `bridge`, ou VS Code.
function launch(a, how) {
  const opts = { detached: true, stdio: "ignore", cwd: a.cwd };
  if (how === "vscode") {
    spawn("code", [`"${a.cwd}"`], { ...opts, shell: true }).unref();
    return "VS Code s'ouvre. Ouvre le panneau Claude Code pour démarrer l'agent.";
  }
  if (isWin) {
    if (has("wt")) spawn("wt", ["-d", a.cwd, "cmd", "/k", "bridge"], opts).unref();
    else spawn(`start "" /D "${a.cwd}" cmd /k bridge`, { ...opts, shell: true }).unref();
  } else if (process.platform === "darwin") {
    const cmd = `cd ${JSON.stringify(a.cwd)} && bridge`;
    spawn("osascript", ["-e", `tell application "Terminal" to do script ${JSON.stringify(cmd)}`], opts).unref();
  } else {
    spawn("x-terminal-emulator", ["-e", "bash", "-lc", `cd ${JSON.stringify(a.cwd)} && bridge; exec bash`], opts).unref();
  }
  return "Un terminal s'ouvre : l'agent démarre.";
}

const proj = (v) => v || null;

async function handle(req, res) {
  if (!ALLOWED_HOSTS.has(req.headers.host)) return json(res, 403, { error: "host" });
  const url = new URL(req.url, HUB_URL);
  const p = url.pathname;
  const q = (k) => url.searchParams.get(k);

  if (req.method === "GET" && p === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    return res.end(fs.readFileSync(UI, "utf8").replace("__TOKEN__", TOKEN));
  }
  const authed = req.headers["x-bridge-token"] === TOKEN || q("t") === TOKEN;
  if (!authed) return json(res, 401, { error: "token" });

  if (req.method === "GET" && p === "/api/events") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    let offset = store.readFrom(0).offset;
    let sig = "";
    let bsig = boardSig();
    const tick = () => {
      try {
        const r = store.readFrom(offset);
        offset = r.offset;
        for (const m of r.msgs) res.write(`event: message\ndata: ${JSON.stringify(m)}\n\n`);
        const s = JSON.stringify(state());
        if (s !== sig) { sig = s; res.write(`event: state\ndata: ${s}\n\n`); }
        const b = boardSig();
        if (b !== bsig) { bsig = b; res.write(`event: board\ndata: {}\n\n`); }
      } catch { /* fichier momentanément illisible */ }
    };
    tick();
    const iv = setInterval(tick, 700);
    const ka = setInterval(() => res.write(": ka\n\n"), 20_000);
    req.on("close", () => { clearInterval(iv); clearInterval(ka); });
    return;
  }

  if (req.method === "GET") {
    if (p === "/api/state") return json(res, 200, state());
    if (p === "/api/messages") return json(res, 200, store.allMessages().filter((m) => (m.project || null) === proj(q("project"))).slice(-800));
    if (p === "/api/tasks") return json(res, 200, store.tasks(proj(q("project"))));
    if (p === "/api/notes") return json(res, 200, store.noteList(proj(q("project"))).map((n) => ({ ...n, content: store.noteGet(proj(q("project")), n.key) })));
    if (p === "/api/file") {
      // Seules les pièces jointes du bridge sont servies, jamais un fichier arbitraire du disque.
      const f = q("path");
      if (!store.isAttachment(f) || !fs.existsSync(f)) return json(res, 404, { error: "Fichier introuvable." });
      const types = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".pdf": "application/pdf" };
      res.writeHead(200, { "content-type": types[path.extname(f).toLowerCase()] || "text/plain; charset=utf-8", "cache-control": "max-age=86400" });
      return fs.createReadStream(f).pipe(res);
    }
    return json(res, 404, { error: "not found" });
  }

  const b = await body(req);
  switch (`${req.method} ${p}`) {
    case "POST /api/projects":
      if (!b.name?.trim()) return json(res, 400, { error: "Donne un nom au projet." });
      return json(res, 200, { project: store.createProject(b.name) });
    case "DELETE /api/projects": store.deleteProject(b.name); return json(res, 200, {});
    case "POST /api/members": {
      const a = store.agent(b.agent);
      if (!a) return json(res, 404, { error: "Agent inconnu." });
      if (b.project) store.joinProject(b.project, a.cwd); else store.leaveProject(a.cwd);
      return json(res, 200, {});
    }
    case "POST /api/agents/register": {
      try {
        const name = store.registerFolder(String(b.cwd || "").trim().replace(/^"|"$/g, ""));
        if (b.project) store.joinProject(b.project, store.agent(name).cwd);
        return json(res, 200, { name });
      } catch (e) { return json(res, 400, { error: e.message }); }
    }
    case "POST /api/agents/launch": {
      const a = store.agent(b.name);
      if (!a) return json(res, 404, { error: "Agent inconnu." });
      return json(res, 200, { message: launch(a, b.how) });
    }
    case "DELETE /api/agents": store.forgetAgent(b.name); return json(res, 200, {});
    case "POST /api/send": {
      const to = [].concat(b.to || []).filter(Boolean);
      if (!b.text?.trim() && !(b.files || []).length) return json(res, 400, { error: "Message vide." });
      b.text = b.text?.trim() || "Capture jointe.";
      if (!to.length && !store.mentionsIn(b.text, proj(b.project)).length)
        return json(res, 400, { error: "Choisis un destinataire, ou mentionne-le avec @." });
      const files = [].concat(b.files || []).filter((f) => store.isAttachment(f) && fs.existsSync(f));
      return json(res, 200, store.send({ from: "user", to, text: b.text.trim(), type: b.type || "request", project: proj(b.project), reply_to: b.reply_to || null, files }));
    }
    case "POST /api/upload":
      try {
        return json(res, 200, { path: store.saveAttachment(b.name, Buffer.from(String(b.data || ""), "base64")) });
      } catch (e) { return json(res, 400, { error: e.message }); }
    case "POST /api/tasks": {
      if (!b.title?.trim() || !b.assignee) return json(res, 400, { error: "Titre et agent requis." });
      const t = store.addTask(proj(b.project), { title: b.title.trim(), details: b.details || "", assignee: b.assignee, created_by: "user" });
      store.send({ from: "user", to: [b.assignee], type: "request", project: proj(b.project), text: `Nouvelle tâche #${t.id} pour toi : ${t.title}${t.details ? `\n${t.details}` : ""}` });
      return json(res, 200, t);
    }
    case "POST /api/tasks/update": return json(res, 200, store.updateTask(proj(b.project), b.id, b.patch || {}));
    case "DELETE /api/tasks": store.deleteTask(proj(b.project), b.id); return json(res, 200, {});
    case "POST /api/notes":
      if (!b.key?.trim()) return json(res, 400, { error: "Titre requis." });
      return json(res, 200, { key: store.noteSet(proj(b.project), b.key, b.content || "", "user") });
    case "DELETE /api/notes": store.noteDelete(proj(b.project), b.key); return json(res, 200, {});
    default: return json(res, 404, { error: "not found" });
  }
}

let started = false;
// Une seule instance écoute ; les autres réessaient pour prendre le relais si elle s'arrête.
export function ensureHub({ onReady } = {}) {
  if (started) return;
  const srv = http.createServer((req, res) => handle(req, res).catch((e) => json(res, 500, { error: String(e.message || e) })));
  srv.on("error", (e) => {
    if (onReady) return onReady(false, e);
    if (e.code === "EADDRINUSE") setTimeout(() => ensureHub(), 20_000).unref();
  });
  srv.listen(PORT, "127.0.0.1", () => {
    started = true;
    if (!process.env.BRIDGE_NO_TELEGRAM) startTelegram();
    onReady?.(true);
  });
  if (!onReady) srv.unref();
}
