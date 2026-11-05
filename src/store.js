// Stockage partagé sur disque : tous les agents (et le hub web) lisent/écrivent ici.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DIR = process.env.BRIDGE_DIR || path.join(os.homedir(), ".agent-bridge");
const LOG = path.join(DIR, "messages.jsonl");
const AGENTS = path.join(DIR, "agents");
const CURSORS = path.join(DIR, "cursors");
const NOTES = path.join(DIR, "notes");
const PROJECTS = path.join(DIR, "projects.json");
for (const d of [DIR, AGENTS, CURSORS, NOTES]) fs.mkdirSync(d, { recursive: true });

export const ONLINE_MS = 15_000;
const LOOP_WINDOW_MS = 10 * 60_000;
const LOOP_MAX = 60;

const readJson = (f, fallback) => {
  try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return fallback; }
};
const writeJson = (f, v) => {
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2));
  fs.renameSync(tmp, f);
};

export const slug = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "agent";
const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

// ---------- Agents ----------

export function agents() {
  const projs = projects();
  return fs.readdirSync(AGENTS).filter((f) => f.endsWith(".json"))
    .map((f) => readJson(path.join(AGENTS, f), null)).filter(Boolean)
    .map((a) => ({ ...a, online: Date.now() - (a.lastSeen || 0) < ONLINE_MS, project: projectOf(a.cwd, projs) }));
}

export const agent = (name) => agents().find((a) => a.name === name) || null;

// Nom stable par dossier : nom du dossier, préfixé du parent en cas de collision.
export function resolveName(cwd) {
  if (process.env.BRIDGE_AGENT) return slug(process.env.BRIDGE_AGENT);
  const all = agents();
  const mine = all.find((a) => a.cwd && samePath(a.cwd, cwd));
  if (mine) return mine.name;
  const base = slug(path.basename(cwd));
  const taken = (n) => n === "user" || n === "all" || all.some((a) => a.name === n);
  if (!taken(base)) return base;
  const withParent = `${slug(path.basename(path.dirname(cwd)))}-${base}`;
  if (!taken(withParent)) return withParent;
  let i = 2;
  while (taken(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

export function upsertAgent(name, patch) {
  const f = path.join(AGENTS, `${name}.json`);
  const cur = readJson(f, { name, created: new Date().toISOString() });
  const next = { ...cur, ...patch, name };
  writeJson(f, next);
  return next;
}

export function forgetAgent(name) {
  const a = agent(name);
  if (a?.cwd) leaveProject(a.cwd);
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
  const all = projects();
  if (!all[p]) { all[p] = { members: [], created: new Date().toISOString() }; writeJson(PROJECTS, all); }
  return p;
}

// Un dossier n'appartient qu'à un projet à la fois.
export function joinProject(project, cwd) {
  const p = createProject(project);
  const all = projects();
  for (const v of Object.values(all)) v.members = (v.members || []).filter((m) => !samePath(m, cwd));
  all[p].members.push(path.resolve(cwd));
  writeJson(PROJECTS, all);
  return p;
}

export function leaveProject(cwd) {
  const all = projects();
  for (const v of Object.values(all)) v.members = (v.members || []).filter((m) => !samePath(m, cwd));
  writeJson(PROJECTS, all);
}

export function deleteProject(project) {
  const all = projects();
  delete all[project];
  writeJson(PROJECTS, all);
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

export function send({ from, to, text, type = "request", reply_to = null, skills = [], files = [], project = null }) {
  const msg = { id: nextId(), ts: new Date().toISOString(), project, from, to, type, text,
    ...(reply_to ? { reply_to } : {}), ...(skills.length ? { skills } : {}), ...(files.length ? { files } : {}) };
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

export const isFor = (m, name) => m.from !== name && (m.to || []).includes(name);

// ---------- Curseurs de livraison ----------

const cursorFile = (name) => path.join(CURSORS, `${name}.json`);

export function cursor(name) {
  const c = readJson(cursorFile(name), null);
  if (c) return { since: c.since || c.last || 0, done: new Set(c.done || []) };
  // Nouvel agent : on ne lui livre pas l'historique d'avant son arrivée.
  const fresh = { since: Date.now() * 1000, done: new Set() };
  saveCursor(name, fresh);
  return fresh;
}

export function saveCursor(name, c) {
  writeJson(cursorFile(name), { since: c.since, done: [...c.done].slice(-2000) });
}

export function unread(name) {
  const c = cursor(name);
  return allMessages().filter((m) => isFor(m, name) && m.id > c.since && !c.done.has(m.id));
}

export function markRead(name, ids) {
  if (!ids.length) return;
  const c = cursor(name);
  for (const id of ids) c.done.add(id);
  saveCursor(name, c);
}

// ---------- Notes partagées par projet ----------

const notesDir = (project) => path.join(NOTES, slug(project || "_global"));

export function noteList(project) {
  const d = notesDir(project);
  if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).filter((f) => f.endsWith(".md")).map((f) => {
    const st = fs.statSync(path.join(d, f));
    return { key: f.slice(0, -3), size: st.size, updated: st.mtime.toISOString() };
  });
}

export const noteGet = (project, key) => {
  try { return fs.readFileSync(path.join(notesDir(project), `${slug(key)}.md`), "utf8"); } catch { return null; }
};

export function noteSet(project, key, content) {
  fs.mkdirSync(notesDir(project), { recursive: true });
  fs.writeFileSync(path.join(notesDir(project), `${slug(key)}.md`), content);
  return slug(key);
}

// ---------- Affichage ----------

export const fmt = (m) => {
  const extra = [m.reply_to && `réponse à #${m.reply_to}`, m.skills?.length && `skills: ${m.skills.join(", ")}`,
    m.files?.length && `fichiers: ${m.files.join(", ")}`].filter(Boolean).join(" · ");
  return `[#${m.id}] ${m.from} → ${(m.to || []).join(", ")} (${m.type}${extra ? ` · ${extra}` : ""})\n${m.text}`;
};
