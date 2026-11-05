// Hub web local : interface de chat de groupe + API. Démarré par la première session qui trouve le port libre.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import * as store from "./store.js";

export const PORT = Number(process.env.BRIDGE_PORT) || 7777;
export const HUB_URL = `http://localhost:${PORT}`;
const UI = path.join(path.dirname(fileURLToPath(import.meta.url)), "ui.html");

// Jeton anti-CSRF : une page web tierce ne peut ni le lire ni envoyer d'en-tête personnalisé sans CORS.
const TOKEN_FILE = path.join(store.DIR, "token");
const TOKEN = fs.existsSync(TOKEN_FILE) ? fs.readFileSync(TOKEN_FILE, "utf8").trim()
  : (() => { const t = crypto.randomBytes(24).toString("hex"); fs.writeFileSync(TOKEN_FILE, t); return t; })();

const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

function body(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => { data += c; if (data.length > 2e6) req.destroy(); });
    req.on("end", () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
  });
}

const json = (res, code, v) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(v)); };

function state() {
  return {
    projects: Object.keys(store.projects()).sort(),
    agents: store.agents().map(({ name, cwd, stack, role, online, project, channels }) => ({ name, cwd, stack, role, online, project, channels }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

async function handle(req, res) {
  if (!ALLOWED_HOSTS.has(req.headers.host)) return json(res, 403, { error: "host" });
  const url = new URL(req.url, HUB_URL);
  const p = url.pathname;

  if (req.method === "GET" && p === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    return res.end(fs.readFileSync(UI, "utf8").replace("__TOKEN__", TOKEN));
  }
  const authed = req.headers["x-bridge-token"] === TOKEN || url.searchParams.get("t") === TOKEN;
  if (!authed) return json(res, 401, { error: "token" });

  if (req.method === "GET" && p === "/api/events") {
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    let offset = store.readFrom(0).offset;
    let sig = "";
    const tick = () => {
      const r = store.readFrom(offset);
      offset = r.offset;
      for (const m of r.msgs) res.write(`event: message\ndata: ${JSON.stringify(m)}\n\n`);
      const s = JSON.stringify(state());
      if (s !== sig) { sig = s; res.write(`event: state\ndata: ${s}\n\n`); }
    };
    tick();
    const iv = setInterval(tick, 700);
    const ka = setInterval(() => res.write(": ka\n\n"), 20_000);
    req.on("close", () => { clearInterval(iv); clearInterval(ka); });
    return;
  }

  if (req.method === "GET" && p === "/api/state") return json(res, 200, state());
  if (req.method === "GET" && p === "/api/messages") {
    const proj = url.searchParams.get("project") || null;
    return json(res, 200, store.allMessages().filter((m) => (m.project || null) === proj).slice(-500));
  }
  if (req.method === "GET" && p === "/api/notes") {
    const proj = url.searchParams.get("project") || null;
    return json(res, 200, store.noteList(proj).map((n) => ({ ...n, content: store.noteGet(proj, n.key) })));
  }

  const b = req.method === "POST" || req.method === "DELETE" ? await body(req) : {};
  if (req.method === "POST" && p === "/api/projects") {
    if (!b.name?.trim()) return json(res, 400, { error: "name" });
    return json(res, 200, { project: store.createProject(b.name) });
  }
  if (req.method === "DELETE" && p === "/api/projects") { store.deleteProject(b.name); return json(res, 200, {}); }
  if (req.method === "POST" && p === "/api/members") {
    const a = store.agent(b.agent);
    if (!a) return json(res, 404, { error: "agent" });
    if (b.project) store.joinProject(b.project, a.cwd); else store.leaveProject(a.cwd);
    return json(res, 200, {});
  }
  if (req.method === "DELETE" && p === "/api/agents") { store.forgetAgent(b.name); return json(res, 200, {}); }
  if (req.method === "POST" && p === "/api/send") {
    const to = [].concat(b.to || []).filter(Boolean);
    if (!to.length || !b.text?.trim()) return json(res, 400, { error: "to/text" });
    return json(res, 200, store.send({ from: "user", to, text: b.text.trim(), type: b.type || "request", project: b.project || null }));
  }
  if (req.method === "POST" && p === "/api/notes") {
    if (!b.key) return json(res, 400, { error: "key" });
    store.noteSet(b.project || null, b.key, b.content || "");
    return json(res, 200, {});
  }
  json(res, 404, { error: "not found" });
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
  srv.listen(PORT, "127.0.0.1", () => { started = true; onReady?.(true); });
  if (!onReady) srv.unref();
}
