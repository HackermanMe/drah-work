// Stockage partagé sur disque : tous les agents, les hooks et le hub web lisent/écrivent ici.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as scope from "./scope.js";

export const DIR = process.env.BRIDGE_DIR || path.join(os.homedir(), ".agent-bridge");
const LOG = path.join(DIR, "messages.jsonl");
const AGENTS = path.join(DIR, "agents");
const CURSORS = path.join(DIR, "cursors");
const NOTES = path.join(DIR, "notes");
const TASKS = path.join(DIR, "tasks");
export const WAITERS = path.join(DIR, "waiters");
const PROJECTS = path.join(DIR, "projects.json");
for (const d of [DIR, AGENTS, CURSORS, NOTES, TASKS, WAITERS]) fs.mkdirSync(d, { recursive: true });

const HEARTBEAT_STALE_MS = 60_000;
const LOOP_WINDOW_MS = 10 * 60_000;
const LOOP_MAX = 60;

// ---------- Fichiers JSON robustes (Windows : EPERM quand un autre processus lit le fichier) ----------

export const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const BUSY = new Set(["EPERM", "EBUSY", "EACCES"]);

const readJson = (f, fallback) => {
  for (let i = 0; i < 20; i++) {
    try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) {
      if (e.code === "ENOENT") return fallback;
      sleep(5 + i * 5);
    }
  }
  throw new Error(`Fichier illisible : ${f}`);
};
const readJsonOrNull = (f) => { try { return readJson(f, null); } catch { return null; } };

const writeJson = (f, v) => {
  const tmp = `${f}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2));
  for (let i = 0; i < 40; i++) {
    try { fs.renameSync(tmp, f); return; } catch (e) {
      if (!BUSY.has(e.code)) { fs.rmSync(tmp, { force: true }); throw e; }
      sleep(5 + i * 5);
    }
  }
  fs.rmSync(tmp, { force: true });
  throw new Error(`Fichier verrouillé : ${f}`);
};

// Lecture-modification-écriture sous verrou : deux processus ne s'écrasent pas leurs changements.
function mutate(file, fallback, fn) {
  const lock = `${file}.lock`;
  for (let i = 0; ; i++) {
    try { fs.closeSync(fs.openSync(lock, "wx")); break; } catch (e) {
      if (e.code !== "EEXIST" && !BUSY.has(e.code)) throw e;
      // Verrou orphelin (processus tué) : récupéré après 5 s.
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 5000) fs.rmSync(lock, { force: true }); } catch { /* déjà libéré */ }
      if (i > 400) throw new Error(`${path.basename(file)} verrouillé`);
      sleep(5);
    }
  }
  try {
    const data = readJson(file, fallback);
    const out = fn(data);
    writeJson(file, data);
    return out;
  } finally { fs.rmSync(lock, { force: true }); }
}

export const slug = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "agent";
export const samePath = (a, b) => !!a && !!b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

export function isAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

// ---------- Agents : un seul par dossier ----------

// status : idle | busy (serveur vivant) · disconnected (session ouverte, serveur bridge mort) · offline
// Agents hébergés : starting | idle | busy selon le superviseur, paused quand ils sont arrêtés (relancés au prochain message).
function withStatus(a, projs) {
  // Agent d'une autre machine (relais) : son état vient du pair, périmé après 30 s sans nouvelles.
  if (a.remote) {
    const up = Date.now() - (a.remoteSeen || 0) < 30_000;
    return { ...a, online: up, status: up ? a.remoteStatus || "idle" : "offline", project: a.project || null };
  }
  const serverUp = isAlive(a.pid) && Date.now() - (a.lastSeen || 0) < HEARTBEAT_STALE_MS;
  const sessionUp = isAlive(a.claudePid);
  let status = serverUp ? (a.state === "busy" ? "busy" : "idle") : sessionUp ? "disconnected" : "offline";
  if (a.hosted) {
    const run = a.runState || "stopped";
    status = run === "stopped" || (!sessionUp && !serverUp && run !== "starting") ? "paused" : run === "starting" ? "starting" : run === "busy" ? "busy" : "idle";
  }
  return { ...a, online: serverUp || (a.hosted && status !== "paused"), status, project: projectOf(a.cwd, projs) };
}

export function agents() {
  const projs = projects();
  return fs.readdirSync(AGENTS).filter((f) => f.endsWith(".json"))
    .map((f) => readJsonOrNull(path.join(AGENTS, f))).filter(Boolean)
    .map((a) => withStatus(a, projs));
}

export const agent = (name) => agents().find((a) => a.name === name) || null;
export const agentByCwd = (cwd) => agents().filter((a) => samePath(a.cwd, cwd)).sort((a, b) => a.name.length - b.name.length)[0] || null;

// Nom stable par dossier : nom du dossier, préfixé du parent si un autre dossier porte déjà ce nom.
export function resolveName(cwd) {
  if (process.env.BRIDGE_AGENT) return slug(process.env.BRIDGE_AGENT);
  const mine = agentByCwd(cwd);
  if (mine) return mine.name;
  const all = agents();
  const base = slug(path.basename(cwd));
  const taken = (n) => ["user", "all", "tous", "moi"].includes(n) || all.some((a) => a.name === n);
  if (!taken(base)) return base;
  const withParent = `${slug(path.basename(path.dirname(cwd)))}-${base}`;
  if (!taken(withParent)) return withParent;
  let i = 2;
  while (taken(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

// Fusionne les doublons des anciennes versions (« nom-2 », « nom-2-2 » pour un même dossier).
export function dedupe(cwd, keep) {
  for (const a of agents()) {
    if (a.name !== keep && samePath(a.cwd, cwd)) {
      fs.rmSync(path.join(AGENTS, `${a.name}.json`), { force: true });
      fs.rmSync(path.join(CURSORS, `${a.name}.json`), { force: true });
    }
  }
}

export function upsertAgent(name, patch) {
  const f = path.join(AGENTS, `${name}.json`);
  const cur = readJson(f, { name, created: new Date().toISOString() });
  const next = { ...cur, ...patch, name };
  writeJson(f, next);
  return next;
}

export function setState(name, state) {
  if (!fs.existsSync(path.join(AGENTS, `${name}.json`))) return;
  upsertAgent(name, { state, stateSince: Date.now() });
}

// Dossier ajouté depuis l'interface avant d'avoir été lancé : l'agent existe, hors ligne.
export function registerFolder(cwd, preferredName = null) {
  const dir = path.resolve(cwd);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(`Dossier introuvable : ${dir}`);
  const existing = agentByCwd(dir);
  if (existing) return existing.name;
  const name = preferredName && !agent(slug(preferredName)) ? slug(preferredName) : resolveName(dir);
  upsertAgent(name, { cwd: dir });
  return name;
}

export function forgetAgent(name) {
  const a = agent(name);
  if (a?.cwd) leaveProject(a.cwd);
  cursors.delete(name);
  fs.rmSync(path.join(AGENTS, `${name}.json`), { force: true });
  fs.rmSync(path.join(CURSORS, `${name}.json`), { force: true });
}

// ---------- Projets (équipes) ----------

export const projects = () => readJson(PROJECTS, {});

export function projectOf(cwd, projs = projects()) {
  if (!cwd) return null;
  for (const [p, v] of Object.entries(projs)) if ((v.members || []).some((m) => samePath(m, cwd))) return p;
  return null;
}

export function createProject(name) {
  const p = slug(name);
  mutate(PROJECTS, {}, (all) => { all[p] ??= { members: [], created: new Date().toISOString() }; });
  return p;
}

// Un dossier n'appartient qu'à un projet à la fois.
export function joinProject(project, cwd) {
  const p = slug(project);
  let wasMember = false;
  mutate(PROJECTS, {}, (all) => {
    for (const v of Object.values(all)) {
      wasMember ||= (v.members || []).some((m) => samePath(m, cwd));
      v.members = (v.members || []).filter((m) => !samePath(m, cwd));
    }
    all[p] ??= { members: [], created: new Date().toISOString() };
    all[p].members.push(path.resolve(cwd));
  });
  if (!wasMember) scope.enable(cwd); // le MCP n'existe que dans les dossiers d'un projet
  return p;
}

export function leaveProject(cwd) {
  let wasMember = false;
  mutate(PROJECTS, {}, (all) => {
    for (const v of Object.values(all)) {
      wasMember ||= (v.members || []).some((m) => samePath(m, cwd));
      v.members = (v.members || []).filter((m) => !samePath(m, cwd));
    }
  });
  if (wasMember) scope.disable(cwd);
}

// Supprime un projet : ses agents restent, sortis du projet ; son chef d'équipe, ses cartes et ses contrats disparaissent.
export function deleteProject(project) {
  const p = slug(project);
  const before = agents();
  const members = projects()[p]?.members || [];
  mutate(PROJECTS, {}, (all) => { delete all[p]; });
  for (const m of members) scope.disable(m);
  const gone = before.filter((a) => a.project === p && (a.lead || a.remote)).map((a) => a.name);
  for (const n of gone) forgetAgent(n);
  fs.rmSync(tasksFile(p), { force: true });
  fs.rmSync(notesDir(p), { recursive: true, force: true });
  if (fs.existsSync(path.join(LEADS, p))) fs.rmSync(path.join(LEADS, p), { recursive: true, force: true });
  return { kept: before.filter((a) => a.project === p && !a.lead && !a.remote).map((a) => a.name), removed: gone };
}

export function teammates(name) {
  const all = agents();
  const me = all.find((a) => a.name === name);
  if (!me?.project) return [];
  return all.filter((a) => a.project === me.project && a.name !== name);
}

// ---------- Messages ----------

export function readFrom(offset = 0) {
  let size;
  try { size = fs.statSync(LOG).size; } catch { return { msgs: [], offset: 0 }; }
  if (size < offset) offset = 0;
  if (size === offset) return { msgs: [], offset };
  const fd = fs.openSync(LOG, "r");
  const buf = Buffer.alloc(size - offset);
  fs.readSync(fd, buf, 0, buf.length, offset);
  fs.closeSync(fd);
  const end = buf.lastIndexOf(0x0a);
  if (end < 0) return { msgs: [], offset };
  const msgs = [];
  for (const line of buf.subarray(0, end).toString("utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const m = JSON.parse(line);
      m.to = [].concat(m.to ?? []); // anciens messages : `to` était une chaîne
      msgs.push(m);
    } catch { /* ligne corrompue ignorée */ }
  }
  return { msgs, offset: offset + end + 1 };
}

export const allMessages = () => readFrom(0).msgs;

let lastId = 0;
const nextId = () => (lastId = Math.max(Date.now() * 1000 + Math.floor(Math.random() * 1000), lastId + 1));

// @nom dans le texte : le message est aussi livré à cet agent, comme une mention dans un chat de groupe.
export function mentionsIn(text, project) {
  const all = agents();
  const out = new Set();
  for (const [, raw] of String(text).matchAll(/(?:^|[^\w@])@([a-z0-9][a-z0-9-]*)/gi)) {
    const n = raw.toLowerCase().replace(/-+$/, "");
    if (n === "all" || n === "tous") { if (project) for (const a of all) if (a.project === project) out.add(a.name); }
    else if (n === "user" || n === "moi") out.add("user");
    else if (all.some((a) => a.name === n)) out.add(n);
  }
  return [...out];
}

// quiet : destinataires déjà servis autrement (réponse /btw rendue directement) — visibles dans le fil, sans réveil.
export function send({ from, to, text, type = "request", reply_to = null, skills = [], files = [], project = null, quiet = [], btw = false, by = null }) {
  const recipients = [...new Set([...[].concat(to || []), ...(quiet.length ? [] : mentionsIn(text, project))])].filter((t) => t && t !== from);
  const msg = { id: nextId(), ts: new Date().toISOString(), project, from, to: recipients, type, text,
    ...(reply_to ? { reply_to } : {}), ...(skills.length ? { skills } : {}), ...(files.length ? { files } : {}),
    ...(quiet.length ? { quiet } : {}), ...(btw ? { btw } : {}), ...(by ? { by } : {}) };
  fs.appendFileSync(LOG, JSON.stringify(msg) + "\n");
  return msg;
}

// Message reçu d'une autre machine : nouvel id local (les curseurs de livraison avancent par id), rid = id d'origine.
export function receive(m) {
  const msg = { ...m, id: nextId() };
  fs.appendFileSync(LOG, JSON.stringify(msg) + "\n");
  return msg;
}

// Garde-fou anti-boucle : trop de messages entre agents sans intervention humaine.
export function loopGuard(project) {
  const since = Date.now() - LOOP_WINDOW_MS;
  const recent = allMessages().filter((m) => m.project === project && Date.parse(m.ts) > since);
  const lastUser = recent.findLastIndex((m) => m.from === "user");
  return recent.slice(lastUser + 1).length >= LOOP_MAX;
}

export const isFor = (m, name) => m.from !== name && (m.to || []).includes(name) && !(m.quiet || []).includes(name);

// ---------- Curseurs de livraison ----------

const cursorFile = (name) => path.join(CURSORS, `${name}.json`);
const cursors = new Map(); // dernière version lue : secours si le fichier est momentanément illisible

export function cursor(name) {
  let c;
  try { c = readJson(cursorFile(name), null); } catch (e) { if (cursors.has(name)) return cursors.get(name); throw e; }
  // Nouvel agent : on lui livre tout ce qui lui a été adressé depuis sa création (pas l'historique d'avant).
  const born = Date.parse(readJsonOrNull(path.join(AGENTS, `${name}.json`))?.created || "") || Date.now();
  const cur = c ? { since: c.since || c.last || 0, ctx: c.ctx || c.since || 0, done: new Set(c.done || []) }
    : { since: born * 1000 - 1, ctx: born * 1000 - 1, done: new Set() };
  cursors.set(name, cur);
  if (!c) saveCursor(name, cur);
  return cur;
}

export function saveCursor(name, c) {
  if (c.done.size > 2000) c.done = new Set([...c.done].slice(-2000));
  cursors.set(name, c);
  writeJson(cursorFile(name), { since: c.since, ctx: c.ctx, done: [...c.done] });
}

export function unread(name, msgs = allMessages()) {
  const c = cursor(name);
  return msgs.filter((m) => isFor(m, name) && m.id > c.since && !c.done.has(m.id));
}

// Messages qui justifient de réveiller un agent (un tour LLM complet). Les autres (done, info) attendent son prochain tour.
const URGENT = new Set(["request", "question", "answer", "bug", "help"]);
export const isUrgent = (m) => m.from === "user" || m.btw || URGENT.has(m.type);
export const shouldWake = (msgs) => msgs.some(isUrgent);

export function markRead(name, ids) {
  if (!ids.length) return;
  const c = cursor(name);
  for (const id of ids) c.done.add(id);
  saveCursor(name, c);
}

// Ce qui s'est dit dans le groupe sans s'adresser à l'agent, depuis sa dernière livraison.
function groupContext(name, upTo, msgs) {
  const me = agent(name);
  const c = cursor(name);
  const ctx = me?.project
    ? msgs.filter((m) => m.project === me.project && m.id > c.ctx && m.id < upTo && m.from !== name && !isFor(m, name))
    : [];
  c.ctx = Math.max(c.ctx, upTo);
  saveCursor(name, c);
  return ctx.slice(-6);
}

const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);

// Texte livré à un agent (par hook ou channel) : les messages, puis ce qui s'est dit dans le groupe entre-temps.
export function formatDelivery(name, msgs, all = allMessages()) {
  const ctx = groupContext(name, Math.max(...msgs.map((m) => m.id)), all);
  const body = msgs.map((m) => {
    const from = m.from === "user" ? (m.by ? `l'humain ${m.by}` : "l'utilisateur (humain)") : m.from;
    const extra = [m.reply_to && `réponse à ton message #${m.reply_to}`, m.skills?.length && `skills à utiliser : ${m.skills.join(", ")}`,
      m.files?.length && `fichiers joints (ouvre-les avec l'outil Read, les images s'affichent) : ${m.files.join(", ")}`,
      m.to.length > 1 && `aussi envoyé à : ${m.to.filter((t) => t !== name).join(", ")}`]
      .filter(Boolean).join(" ; ");
    const urgent = m.btw && m.type === "question"
      ? `\n→ Question rapide (/btw) qui bloque ${m.from} : réponds-lui TOUT DE SUITE avec bridge_send(to="${m.from}", type="answer", reply_to=${m.id}), même si tu es en plein travail, puis reprends ta tâche. Si tu ne sais pas, dis-le.`
      : "";
    return `Message #${m.id} de ${from} (${m.type}${extra ? ` ; ${extra}` : ""}) :\n${m.text}${urgent}`;
  }).join("\n\n");
  // Contexte du groupe : désactivé par défaut (coûteux en tokens), BRIDGE_GROUP_CONTEXT=1 pour le réactiver.
  const context = ctx.length && process.env.BRIDGE_GROUP_CONTEXT === "1"
    ? `\n\nEntre-temps dans le groupe (pour info, ne réponds pas sauf si ça te concerne) :\n${ctx.map((m) => `- ${m.from} → ${m.to.join(", ") || "?"} : ${clip(m.text.replace(/\s+/g, " "), 220)}`).join("\n")}`
    : "";
  return body + context;
}

// ---------- Tâches partagées par projet ----------

const tasksFile = (project) => path.join(TASKS, `${slug(project || "_global")}.json`);
export const TASK_STATUSES = ["todo", "doing", "review", "blocked", "done"];

export const tasks = (project) => readJson(tasksFile(project), []);

export function addTask(project, { title, details = "", assignee, created_by, depends_on = [], status = "todo", contract = null }) {
  const t = { id: Math.floor(nextId() / 1000) % 1e7, title, details, assignee, created_by, status, depends_on, contract: contract && slug(contract),
    created: new Date().toISOString(), updated: new Date().toISOString() };
  mutate(tasksFile(project), [], (all) => { all.push(t); });
  return t;
}

export function updateTask(project, id, patch) {
  return mutate(tasksFile(project), [], (all) => {
    const t = all.find((x) => x.id === Number(id));
    if (!t) return null;
    Object.assign(t, patch, patch.contract ? { contract: slug(patch.contract) } : {}, { updated: new Date().toISOString() });
    return { ...t };
  });
}

// Cartes dont dépend `t` et qui ne sont pas encore terminées.
// Cartes reçues d'une autre machine : la version la plus récente (updated) l'emporte.
export function mergeTasks(project, items) {
  return mutate(tasksFile(project), [], (all) => {
    let n = 0;
    for (const t of items) {
      const cur = all.find((x) => x.id === t.id);
      if (!cur) { all.push(t); n++; } else if ((t.updated || "") > (cur.updated || "")) { Object.assign(cur, t); n++; }
    }
    return n;
  });
}

export function openDeps(project, t, all = tasks(project)) {
  return (t.depends_on || []).map((d) => all.find((x) => x.id === Number(d))).filter((d) => d && d.status !== "done");
}

// Une carte vient d'être terminée : prévient l'agent de chaque carte qui n'attendait plus qu'elle.
export function notifyUnblocked(project, done, by) {
  const all = tasks(project);
  const ready = all.filter((x) => x.status === "todo" && (x.depends_on || []).map(Number).includes(done.id) && !openDeps(project, x, all).length);
  for (const x of ready) {
    send({ from: by, to: [x.assignee], type: "request", project,
      text: `La carte #${done.id} « ${done.title} » est terminée : tu peux commencer ta carte #${x.id} « ${x.title} ».` });
  }
  return ready;
}

export function deleteTask(project, id) {
  mutate(tasksFile(project), [], (all) => { const i = all.findIndex((x) => x.id === Number(id)); if (i >= 0) all.splice(i, 1); });
}

// ---------- Notes partagées par projet ----------

const notesDir = (project) => path.join(NOTES, slug(project || "_global"));

export function noteList(project) {
  const d = notesDir(project);
  if (!fs.existsSync(d)) return [];
  const meta = readJson(path.join(d, "_meta.json"), {});
  return fs.readdirSync(d).filter((f) => f.endsWith(".md")).map((f) => {
    const key = f.slice(0, -3);
    const st = fs.statSync(path.join(d, f));
    return { key, size: st.size, updated: st.mtime.toISOString(), by: meta[key]?.by || null, v: meta[key]?.v || 1 };
  }).sort((a, b) => b.updated.localeCompare(a.updated));
}

export const noteGet = (project, key) => {
  try { return fs.readFileSync(path.join(notesDir(project), `${slug(key)}.md`), "utf8"); } catch { return null; }
};

export function noteSet(project, key, content, by = null) {
  const d = notesDir(project);
  fs.mkdirSync(d, { recursive: true });
  const k = slug(key);
  fs.writeFileSync(path.join(d, `${k}.md`), content);
  mutate(path.join(d, "_meta.json"), {}, (meta) => { meta[k] = { by, at: new Date().toISOString(), v: (meta[k]?.v || 0) + 1 }; });
  return k;
}

export const noteVersion = (project, key) => readJson(path.join(notesDir(project), "_meta.json"), {})[slug(key)]?.v || 0;

// Contract-first : le contrat est joint tel quel (un appel d'outil de moins), coupé s'il est très long.
export function contractText(project, key) {
  const c = noteGet(project, key);
  if (c === null) return `Contrat « ${key} » : pas encore écrit.`;
  const v = noteVersion(project, key);
  return `Contrat « ${slug(key)} » v${v} (fait foi ; s'il ne répond pas à ta question, demande puis fais compléter le contrat) :\n${c.length > 4000 ? `${c.slice(0, 4000)}…\n(suite : bridge_note get ${slug(key)})` : c}`;
}

// Un contrat a changé : prévient, sans LLM, l'agent de chaque carte ouverte qui en dépend.
export function notifyContractChange(project, key, by) {
  const k = slug(key);
  const who = [...new Set(tasks(project).filter((t) => t.contract === k && t.status !== "done" && t.assignee !== by).map((t) => t.assignee))];
  if (who.length) send({ from: by || "bridge", to: who, type: "request", project, text: `Le contrat a changé. Adapte ton travail.\n\n${contractText(project, k)}` });
  return who;
}

export const noteMeta = (project) => readJson(path.join(notesDir(project), "_meta.json"), {});

// Note reçue d'une autre machine : garde la date et la version d'origine, pour ne pas la renvoyer en écho.
export function noteReplace(project, key, content, { by = null, at, v = 1 }) {
  const d = notesDir(project);
  const k = slug(key);
  const cur = noteMeta(project)[k];
  if (cur && (cur.at || "") >= (at || "")) return false;
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${k}.md`), content);
  mutate(path.join(d, "_meta.json"), {}, (meta) => { meta[k] = { by, at, v }; });
  return true;
}

export function noteDelete(project, key) {
  fs.rmSync(path.join(notesDir(project), `${slug(key)}.md`), { force: true });
}

// ---------- Activité des agents hébergés (ce qu'ils font en direct) ----------

const ACTIVITY = path.join(DIR, "activity");
fs.mkdirSync(ACTIVITY, { recursive: true });
export const LEADS = path.join(DIR, "leads");

export function logActivity(name, event) {
  const e = { ts: new Date().toISOString(), agent: name, ...event };
  fs.appendFileSync(path.join(ACTIVITY, `${name}.jsonl`), JSON.stringify(e) + "\n");
  return e;
}

export function activity(name, limit = 200) {
  try {
    const lines = fs.readFileSync(path.join(ACTIVITY, `${name}.jsonl`), "utf8").trim().split("\n");
    return lines.slice(-limit).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}

// ---------- Pièces jointes (captures d'écran collées dans l'interface ou envoyées sur Telegram) ----------

export const ATTACHMENTS = path.join(DIR, "attachments");
const ATTACH_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".pdf", ".txt", ".log", ".json", ".md", ".csv"]);
export const MAX_ATTACHMENT = 15 * 1024 * 1024;

export function saveAttachment(name, buffer) {
  fs.mkdirSync(ATTACHMENTS, { recursive: true });
  const ext = path.extname(name || "").toLowerCase() || ".png";
  if (!ATTACH_EXT.has(ext)) throw new Error(`Type de fichier non accepté : ${ext}`);
  if (buffer.length > MAX_ATTACHMENT) throw new Error("Fichier trop gros (15 Mo max).");
  const base = slug(path.basename(name || "capture", ext)).slice(0, 40) || "capture";
  const file = path.join(ATTACHMENTS, `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}-${base}-${Math.random().toString(36).slice(2, 6)}${ext}`);
  fs.writeFileSync(file, buffer);
  return file;
}

export const isAttachment = (p) => !!p && path.resolve(p).toLowerCase().startsWith(path.resolve(ATTACHMENTS).toLowerCase() + path.sep);

// ---------- Affichage ----------

export const fmt = (m) => {
  const extra = [m.reply_to && `réponse à #${m.reply_to}`, m.skills?.length && `skills: ${m.skills.join(", ")}`,
    m.files?.length && `fichiers: ${m.files.join(", ")}`].filter(Boolean).join(", ");
  return `[#${m.id}] ${m.from}${m.by ? ` (${m.by})` : ""} → ${(m.to || []).join(", ")} (${m.type}${extra ? `, ${extra}` : ""})\n${m.text}`;
};

export const statusText = (a) => ({
  idle: "disponible",
  starting: "démarre",
  paused: "en pause (redémarre tout seul au prochain message)",
  busy: `occupé${a.now ? ` : ${a.now}` : a.stateSince ? ` depuis ${Math.max(1, Math.round((Date.now() - a.stateSince) / 60000))} min` : ""}`,
  disconnected: "session ouverte mais bridge déconnecté (dans sa session : /mcp → bridge → Reconnect)",
  offline: "session fermée",
}[a.status] || a.status);
