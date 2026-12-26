// Stockage partagé sur disque : tous les agents, les hooks et le hub web lisent/écrivent ici.
import fs from "node:fs";
import path from "node:path";
import * as scope from "./scope.js";
import { DIR } from "./home.js";
import { diff, snapshot, tally } from "./git.js";
import { quoted, tr } from "./i18n.js";

export { ATTACHMENTS, MAX_ATTACHMENT, saveAttachment, isAttachment, shareFile, shownName } from "./files.js";

export { DIR };
const LOG = path.join(DIR, "messages.jsonl");
const AGENTS = path.join(DIR, "agents");
const CURSORS = path.join(DIR, "cursors");
const NOTES = path.join(DIR, "notes");
const TASKS = path.join(DIR, "tasks");
export const WAITERS = path.join(DIR, "waiters");
const PROJECTS = path.join(DIR, "projects.json");
for (const d of [DIR, AGENTS, CURSORS, NOTES, TASKS, WAITERS]) fs.mkdirSync(d, { recursive: true });

export const REVIEWER = "relecteur"; // expéditeur des relectures automatiques : ce n'est pas un agent
export const SYSTEM = "bridge"; // expéditeur des messages de l'application elle-même (résultat d'un vote, rappel) : son nom d'avant la 5.0, écrit dans l'historique

const HEARTBEAT_STALE_MS = 60_000;
const LOOP_WINDOW_MS = 10 * 60_000;
const LOOP_MAX = 60;

// ---------- Fichiers JSON robustes (Windows : EPERM quand un autre processus lit le fichier) ----------

export const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const BUSY = new Set(["EPERM", "EBUSY", "EACCES"]);

export const readJson = (f, fallback) => {
  for (let i = 0; i < 20; i++) {
    try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) {
      if (e.code === "ENOENT") return fallback;
      // Écriture atomique (rename) : un contenu invalide est définitif (coupure de courant…), réessayer bloquerait pour rien.
      if (e instanceof SyntaxError) throw new Error(tr("Corrupted file: {0}", f));
      sleep(5 + i * 5);
    }
  }
  throw new Error(tr("Unreadable file: {0}", f));
};
// Lecture seule, relue uniquement si le fichier a changé : l'état de l'équipe est recalculé souvent, ses fichiers bougent peu.
const seen = new Map();
function peek(f, fallback) {
  let sig;
  try { const s = fs.statSync(f); sig = `${s.mtimeMs}:${s.size}:${s.ino}`; } catch { seen.delete(f); return fallback; }
  if (seen.get(f)?.sig !== sig) seen.set(f, { sig, v: readJson(f, fallback) });
  return seen.get(f).v;
}
const peekOrNull = (f) => { try { return peek(f, null); } catch { return null; } };

const writeJson = (f, v) => {
  const tmp = `${f}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(v, null, 2), { flush: true }); // sur le disque avant le rename : pas de fichier vide après une coupure
  for (let i = 0; i < 40; i++) {
    try { fs.renameSync(tmp, f); return; } catch (e) {
      if (!BUSY.has(e.code)) { fs.rmSync(tmp, { force: true }); throw e; }
      sleep(5 + i * 5);
    }
  }
  fs.rmSync(tmp, { force: true });
  throw new Error(tr("Locked file: {0}", f));
};

// Lecture-modification-écriture sous verrou : deux processus ne s'écrasent pas leurs changements.
function withLock(file, fn) {
  const lock = `${file}.lock`;
  const deadline = Date.now() + 8000; // plus long que la récupération d'un verrou orphelin
  for (;;) {
    try { fs.closeSync(fs.openSync(lock, "wx")); break; } catch (e) {
      if (e.code !== "EEXIST" && !BUSY.has(e.code)) throw e;
      // Verrou orphelin (processus tué) : récupéré après 5 s.
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 5000) fs.rmSync(lock, { force: true }); } catch { /* déjà libéré */ }
      if (Date.now() > deadline) throw new Error(tr("{0} is locked", path.basename(file)));
      sleep(5);
    }
  }
  try { return fn(); } finally { fs.rmSync(lock, { force: true }); }
}

export const mutate = (file, fallback, fn, read = readJson) => withLock(file, () => {
  const data = read(file, fallback);
  const out = fn(data);
  writeJson(file, data);
  return out;
});

export const slug = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "agent";
export const samePath = (a, b) => !!a && !!b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

export function isAlive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

// ---------- Agents : un seul par dossier ----------

// status : idle | busy (serveur vivant) · disconnected (session ouverte, serveur MCP mort) · offline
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
    // Gemini et Codex ne lancent un processus que le temps d'un tour : au repos, seul l'état du superviseur compte.
    const live = sessionUp || serverUp || run === "starting" || (a.engine && a.engine !== "claude");
    status = run === "stopped" || !live ? "paused" : run === "starting" ? "starting" : run === "busy" ? "busy" : "idle";
  }
  return { ...a, online: serverUp || (a.hosted && status !== "paused"), status, project: projectOf(a.cwd, projs) };
}

export function agents() {
  const projs = projects();
  return fs.readdirSync(AGENTS).filter((f) => f.endsWith(".json"))
    .map((f) => peekOrNull(path.join(AGENTS, f))).filter(Boolean)
    .map((a) => withStatus(a, projs));
}

// Fiche d'un seul agent : ne relit pas toute l'équipe. card : brute, sans état ni projet.
export const card = (name) => { const a = /^[\w-]+$/.test(name || "") ? peekOrNull(path.join(AGENTS, `${name}.json`)) : null; return a?.name === name ? a : null; };
export const agent = (name) => { const a = card(name); return a && withStatus(a, projects()); };
export const agentByCwd = (cwd) => agents().filter((a) => samePath(a.cwd, cwd)).sort((a, b) => a.name.length - b.name.length)[0] || null;

// Nom stable par dossier : nom du dossier, préfixé du parent si un autre dossier porte déjà ce nom.
export function resolveName(cwd) {
  if (process.env.DRAH_AGENT) return slug(process.env.DRAH_AGENT);
  const mine = agentByCwd(cwd);
  if (mine) return mine.name;
  const all = agents();
  const base = slug(path.basename(cwd));
  const taken = (n) => ["user", "all", "tous", "moi", REVIEWER, SYSTEM].includes(n) || all.some((a) => a.name === n);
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

// Le moteur et le serveur MCP de l'agent écrivent la même fiche : verrou obligatoire. Une fiche corrompue est recréée.
export function upsertAgent(name, patch) {
  return mutate(path.join(AGENTS, `${name}.json`), { name, created: new Date().toISOString() },
    (cur) => ({ ...Object.assign(cur, patch, { name }) }), (f, d) => { try { return readJson(f, d); } catch (e) { if (/corrompu/.test(e.message)) return d; throw e; } });
}

export const exists = (name) => fs.existsSync(path.join(AGENTS, `${name}.json`));

export function setState(name, state) {
  if (!exists(name)) return;
  upsertAgent(name, { state, stateSince: Date.now() });
}

// Dossier ajouté depuis l'interface avant d'avoir été lancé : l'agent existe, hors ligne.
export function registerFolder(cwd, preferredName = null) {
  const dir = path.resolve(cwd);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error(tr("Folder not found: {0}", dir));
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

export const projects = () => peek(PROJECTS, {});

export function projectOf(cwd, projs = projects()) {
  if (!cwd) return null;
  for (const [p, v] of Object.entries(projs)) if ((v.members || []).some((m) => samePath(m, cwd))) return p;
  return null;
}

export function createProject(name) {
  const p = slug(name), label = String(name).trim().slice(0, 40);
  mutate(PROJECTS, {}, (all) => { all[p] ??= { members: [], created: new Date().toISOString(), ...(label !== p ? { label } : {}) }; });
  return p;
}

// Apparence et consignes communes d'un projet. Son nom technique (tâches, contrats, @mentions) ne change jamais.
export function updateProject(project, patch) {
  const p = slug(project);
  return mutate(PROJECTS, {}, (all) => (all[p] ? { ...Object.assign(all[p], patch) } : null));
}
export const projectInfo = (project, all = projects()) => {
  const { label = "", color = "", icon = "", instructions = "", review = "", mood = "", votes = "auto" } = all[project] || {};
  return { label, color, icon, instructions, review, mood, votes };
};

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

// Supprime un projet : ses agents restent, sortis du projet ; son chef d'équipe, ses tâches et ses contrats disparaissent.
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

export const logSize = () => { try { return fs.statSync(LOG).size; } catch { return 0; } };

// Journal complet, gardé en mémoire : seules les nouvelles lignes sont relues.
let log = { offset: 0, msgs: [] };
export function allMessages() {
  if (logSize() < log.offset) log = { offset: 0, msgs: [] }; // journal remplacé
  const r = readFrom(log.offset);
  log = { offset: r.offset, msgs: r.msgs.length ? log.msgs.concat(r.msgs) : log.msgs };
  return log.msgs;
}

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
    else { const a = all.find((x) => x.name === n) || all.find((x) => x.label && slug(x.label) === n); if (a) out.add(a.name); } // nom technique, ou nom affiché
  }
  return [...out];
}

// quiet : destinataires déjà servis autrement (réponse /btw rendue directement) — visibles dans le fil, sans réveil.
// wake : seuls ces destinataires sont réveillés, les autres liront le message à leur prochain tour.
// about : tâche ou contrat annoncé, que l'interface résume en une ligne au lieu d'afficher tout le texte. via : écrit depuis Telegram.
const MORE = ["on", "off", "choice", "until", "wake", "voice", "advice", "about", "via", "down"];
export function send({ from, to, text, type = "request", reply_to = null, skills = [], files = [], project = null, quiet = [], btw = false, by = null, options = [], auto = false, ...more }) {
  const recipients = [...new Set([...[].concat(to || []), ...(quiet.length || !isTalk({ type }) || type === "vote" ? [] : mentionsIn(text, project))])].filter((t) => t && t !== from);
  const msg = { id: nextId(), ts: new Date().toISOString(), project, from, to: recipients, type, text,
    ...(reply_to ? { reply_to } : {}), ...(skills.length ? { skills } : {}), ...(files.length ? { files } : {}),
    ...(quiet.length ? { quiet } : {}), ...(btw ? { btw } : {}), ...(by ? { by } : {}), ...(options.length ? { options } : {}), ...(auto ? { auto } : {}),
    ...Object.fromEntries(MORE.filter((k) => more[k] != null).map((k) => [k, more[k]])) };
  fs.appendFileSync(LOG, JSON.stringify(msg) + "\n");
  return msg;
}

// Gestes attachés à un message (réaction, bulletin, résultat de vote) : ce ne sont pas des messages de la conversation.
export const isTalk = (m) => !["react", "ballot", "verdict"].includes(m.type);

// ---------- Réactions ----------

const EMOJI = /^(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]*(?:\u200D\p{Extended_Pictographic}[\uFE0F\u{1F3FB}-\u{1F3FF}]*)*)$/u;

export const isEmoji = (s) => EMOJI.test(s || "");

// Réagit à un message. L'auteur le voit à son prochain tour, personne n'est réveillé.
// toggle : un deuxième clic retire la réaction (interface) ; sans lui, réagir deux fois ne fait rien (agents). off : la retire si elle y est (Telegram).
export function react({ from, on, emoji, toggle = false, off = false, by = null }) {
  const all = allMessages(), m = all.find((x) => x.id === Number(on));
  if (!m || !isTalk(m)) throw new Error(tr("Message not found."));
  if (!isEmoji(emoji)) throw new Error(tr("A reaction is a single emoji."));
  const last = all.findLast((x) => x.type === "react" && x.on === m.id && x.from === from && x.text === emoji);
  const active = !!last && !last.off;
  if (active ? !toggle && !off : off) return last;
  return send({ from, to: [m.from], type: "react", text: emoji, on: m.id, project: m.project, wake: [], by, ...(active ? { off: true } : {}) });
}

// Réponses proposées avec une question à l'utilisateur : libellés courts, une seule recommandée, en premier.
export function cleanChoices(list) {
  const out = [];
  for (const o of Array.isArray(list) ? list : []) {
    const label = String(o?.label ?? "").replace(/\s+/g, " ").trim().slice(0, 200); // renvoyé tel quel à l'agent : on ne coupe que l'excès manifeste
    if (!label || out.some((x) => x.label === label)) continue;
    const detail = String(o.detail ?? "").replace(/\s+/g, " ").trim().slice(0, 160);
    out.push({ label, ...(detail ? { detail } : {}), ...(o.recommended === true && !out.some((x) => x.recommended) ? { recommended: true } : {}) });
  }
  return out.sort((a, b) => !!b.recommended - !!a.recommended).slice(0, 4);
}

// Question encore sans réponse : ni réponse directe, ni message libre de l'utilisateur à cet agent depuis.
// Une tâche assignée ou un contrat modifié part en ton nom (auto) mais ne répond à rien.
export function isOpenQuestion(m, all = allMessages()) {
  const asks = (id) => all.some((x) => x.id === id && x.type === "help");
  return m?.type === "help" && !all.some((r) => r.id > m.id && r.from === "user" && !r.auto && isTalk(r) && (r.reply_to === m.id || (r.to.includes(m.from) && !asks(r.reply_to))));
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
  const recent = allMessages().filter((m) => m.project === project && isTalk(m) && Date.parse(m.ts) > since);
  const lastUser = recent.findLastIndex((m) => m.from === "user");
  return recent.slice(lastUser + 1).length >= LOOP_MAX;
}

export const isFor = (m, name) => m.from !== name && (m.to || []).includes(name) && !(m.quiet || []).includes(name);

// ---------- Curseurs de livraison ----------

const cursorFile = (name) => path.join(CURSORS, `${name}.json`);
const cursors = new Map(); // dernière version lue : secours si le fichier est momentanément illisible

export function cursor(name) {
  let c;
  try { c = peek(cursorFile(name), null); } catch (e) {
    if (cursors.has(name)) return cursors.get(name);
    if (!/corrompu/.test(e.message)) throw e;
    c = { since: Date.now() * 1000 }; // curseur perdu : on repart de maintenant plutôt que de tout relivrer
  }
  // Nouvel agent : on lui livre tout ce qui lui a été adressé depuis sa création (pas l'historique d'avant).
  const born = Date.parse(card(name)?.created || "") || Date.now();
  const cur = c ? { since: c.since || c.last || 0, ctx: c.ctx || c.since || 0, done: new Set(c.done || []) }
    : { since: born * 1000 - 1, ctx: born * 1000 - 1, done: new Set() };
  cursors.set(name, cur);
  if (!c) saveCursor(name, cur);
  return cur;
}

export function saveCursor(name, c) {
  // Les plus anciens messages lus sont résumés par « since » : les retirer sans l'avancer les relivrerait.
  if (c.done.size > 2000) {
    const ids = [...c.done].sort((a, b) => a - b);
    c.since = Math.max(c.since, ids[ids.length - 1001]);
    c.done = new Set(ids.slice(-1000));
  }
  cursors.set(name, c);
  writeJson(cursorFile(name), { since: c.since, ctx: c.ctx, done: [...c.done] });
}

export function unread(name, msgs = allMessages()) {
  const c = cursor(name);
  return msgs.filter((m) => isFor(m, name) && m.id > c.since && !c.done.has(m.id));
}

// Messages qui justifient de réveiller un agent (un tour LLM complet). Les autres (done, info) attendent son prochain tour.
const URGENT = new Set(["request", "question", "answer", "bug", "help", "vote", "verdict"]);
export const isUrgent = (m, name) => (m.wake ? m.wake.includes(name) : m.from === "user" || m.btw || URGENT.has(m.type));
export const shouldWake = (msgs, name) => msgs.some((m) => isUrgent(m, name));

// Messages récents qu'un agent n'a pas encore lus : coches de lecture de l'interface.
export function waiting(name, msgs = allMessages().slice(-400)) {
  const c = cursor(name);
  return msgs.filter((m) => isFor(m, name) && isTalk(m) && m.id > c.since && !c.done.has(m.id)).map((m) => m.id);
}

function editCursor(name, fn) {
  withLock(cursorFile(name), () => { const c = cursor(name); fn(c); saveCursor(name, c); });
}

export function markRead(name, ids) {
  if (ids.length) editCursor(name, (c) => { for (const id of ids) c.done.add(id); });
}

// L'agent s'est arrêté sans avoir traité ces messages : ils seront relivrés.
export function markUnread(name, ids) {
  if (ids.length) editCursor(name, (c) => { for (const id of ids) c.done.delete(id); });
}

// Ce qui s'est dit dans le groupe sans s'adresser à l'agent, depuis sa dernière livraison.
function groupContext(name, upTo, msgs) {
  const me = agent(name);
  const c = cursor(name);
  const ctx = me?.project
    ? msgs.filter((m) => m.project === me.project && isTalk(m) && m.id > c.ctx && m.id < upTo && m.from !== name && !isFor(m, name))
    : [];
  editCursor(name, (x) => { x.ctx = Math.max(x.ctx, upTo); });
  return ctx.slice(-6);
}

const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);

// Texte livré à un agent (par hook ou channel) : les messages, puis ce qui s'est dit dans le groupe entre-temps.
export function formatDelivery(name, msgs) {
  const body = msgs.filter((m) => m.type !== "react").map((m) => {
    // Réponse à une décision : la question est rappelée, un simple « Oui » se comprend même après un changement de session.
    const asked = m.from === "user" && m.reply_to ? allMessages().find((x) => x.id === m.reply_to && x.type === "help") : null;
    const from = m.from === "user" ? (m.by ? `the human ${m.by}` : "the user (human)") : m.from;
    const extra = [m.reply_to && `in reply to your message #${m.reply_to}${asked ? ` “${clip(asked.text.replace(/\s+/g, " "), 160)}”` : ""}`, m.skills?.length && `skills to use: ${m.skills.join(", ")}`,
      m.voice && "voice note transcribed automatically: a word may be wrong", m.via === "telegram" && "written from their phone: answer briefly", m.files?.length && `attached files (open them with the Read tool, images are displayed): ${m.files.join(", ")}`,
      m.to.length > 1 && `also sent to: ${m.to.filter((t) => t !== name).join(", ")}`]
      .filter(Boolean).join("; ");
    const urgent = m.btw && m.type === "question"
      ? `
→ Quick question (/btw) blocking ${m.from}: answer RIGHT NOW with drah_send(to="${m.from}", type="answer", reply_to=${m.id}), even in the middle of your work, then resume your task. If you don't know, say so.`
      : "";
    if (m.type === "vote") return `Vote #${m.id} asked by ${m.from}: ${m.text}
${m.options.map((o, i) => `${i + 1}. ${o.label}${o.detail ? ` — ${o.detail}` : ""}${i ? "" : ` (${m.from}'s choice)`}`).join("\n")}
→ Vote now with drah_vote(id=${m.id}, choice=<number>, why="one sentence"), then resume your work.`;
    return `Message #${m.id} from ${from} (${m.type}${extra ? `; ${extra}` : ""}):
${m.text}${urgent}`;
  }).join("\n\n");
  const reacts = reactionsText(msgs.filter((m) => m.type === "react"));
  // Contexte du groupe : désactivé par défaut (coûteux en tokens), DRAH_GROUP_CONTEXT=1 pour le réactiver.
  const ctx = process.env.DRAH_GROUP_CONTEXT === "1" ? groupContext(name, Math.max(...msgs.map((m) => m.id)), allMessages()) : [];
  const context = ctx.length
    ? `

Meanwhile in the group (for information, don't answer unless it concerns you):
${ctx.map((m) => `- ${m.from} → ${m.to.join(", ") || "?"}: ${clip(m.text.replace(/\s+/g, " "), 220)}`).join("\n")}`
    : "";
  return [body, reacts].filter(Boolean).join("\n\n") + context;
}

// « Réactions à tes messages : 👍 de l'utilisateur sur « Le contrat est prêt… » ». Une réaction aussitôt retirée est oubliée.
function reactionsText(list) {
  const kept = list.filter((m, i) => !m.off && !list.slice(i + 1).some((x) => x.off && x.on === m.on && x.from === m.from && x.text === m.text));
  if (!kept.length) return "";
  const about = (id) => clip((allMessages().find((x) => x.id === id)?.text || "").replace(/\s+/g, " "), 60);
  return `Reactions to your messages (nothing to answer): ${kept.map((m) => `${m.text} from ${m.from === "user" ? "the user" : m.from} on “${about(m.on)}”`).join("; ")}`;
}

// ---------- Tâches partagées par projet ----------

const tasksFile = (project) => path.join(TASKS, `${slug(project || "_global")}.json`);
export const TASK_STATUSES = ["todo", "doing", "review", "blocked", "done"];

export const tasks = (project) => readJson(tasksFile(project), []);
// Pour quelqu'un qui lit, « #2483889 » devient le titre de la tâche ; s'il est déjà écrit derrière, il n'est pas répété.
export const named = (text, project) => (!/#\d{5}/.test(text) ? text : tasks(project).filter((t) => text.includes(`#${t.id}`)).reduce((s, t) =>
  s.replace(new RegExp(`#${t.id}\\b(?:(?: ?[:–—-] ?| « ?| “| \\(| )${t.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?: ?»|”|\\))?| « [^»]+ »| “[^”]+”)?`, "gi"), () => quoted(t.title)), text));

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

// Tâches reçues d'une autre machine : la version la plus récente (updated) l'emporte.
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

// Tâches dont dépend `t` et qui ne sont pas encore terminées.
export function openDeps(project, t, all = tasks(project)) {
  return (t.depends_on || []).map((d) => all.find((x) => x.id === Number(d))).filter((d) => d && d.status !== "done");
}

const cardText = (project, t) => tr("task #{0}: {1}{2}{3}", t.id, t.title, t.details ? `\n${t.details}` : "", t.contract ? `\n\n${contractText(project, t.contract)}` : "");

// Dossier dans lequel la tâche est faite, s'il est sur cette machine.
const workFolder = (t) => { const a = t.assignee && agent(t.assignee); return a && !a.remote && !a.lead ? a.cwd : null; };
const photo = (t) => { const tree = snapshot(workFolder(t)); return tree && { tree, at: new Date().toISOString() }; };
// Photo du dossier avant que l'agent commence : elle permet de montrer ensuite ce que la tâche a changé.
const markStart = (project, t) => { const base = photo(t); if (base) updateTask(project, t.id, { base }); };

// Livre une tâche à son agent, sauf si elle attend encore d'autres tâches : le réveiller pour lui dire
// d'attendre coûterait un tour complet. Il la recevra, contrat à jour compris, quand elle sera prête.
export function announceTask(project, t, by) {
  const waiting = openDeps(project, t);
  if (waiting.length || !t.assignee || t.status === "done") return waiting;
  markStart(project, t);
  if (t.assignee !== by)
    send({ from: by, to: [t.assignee], type: "request", auto: true, project, about: { task: t.id }, text: tr("New {0}", cardText(project, t)) });
  return waiting;
}

// Une tâche vient d'être terminée (ou supprimée) : livre chaque tâche qui n'attendait plus qu'elle.
export function notifyUnblocked(project, done, by, how = tr("done")) {
  const all = tasks(project);
  const ready = all.filter((x) => ["todo", "blocked"].includes(x.status) && (x.depends_on || []).map(Number).includes(done.id) && !openDeps(project, x, all).length);
  for (const x of ready) {
    if (x.status === "blocked") updateTask(project, x.id, { status: "todo" });
    markStart(project, x);
    if (x.assignee && x.assignee !== by) send({ from: by, to: [x.assignee], type: "request", auto: true, project, about: { task: x.id, after: done.id },
      text: tr("Task #{0} “{1}” is {2}: you can start your {3}", done.id, done.title, how, cardText(project, x)) });
  }
  return ready;
}

// Modifie une tâche et prévient qui de droit : nouvel assigné, et tâches débloquées si elle vient de se terminer.
export function changeTask(project, id, patch, by) {
  const all = tasks(project), before = all.find((x) => x.id === Number(id));
  if (!before) return null;
  const to = patch.status !== before.status && patch.status;
  // Il commence seulement maintenant : ce qu'il a fait entre-temps pour une autre tâche n'appartient pas à celle-ci.
  if (to === "doing" && ["todo", "blocked"].includes(before.status) && (!before.base || all.some((x) => x.id !== before.id && x.assignee === before.assignee && (x.status === "doing" || x.updated > before.base.at)))) {
    const base = photo(before);
    if (base) patch = { ...patch, base };
  }
  if ((to === "done" || to === "review") && by !== REVIEWER) patch = finish(project, before, patch, by);
  const task = updateTask(project, id, patch);
  if (!task) return null;
  if (patch.assignee && patch.assignee !== before.assignee) announceTask(project, task, by);
  return { task, reviewing: ["queued", "running"].includes(task.review?.state), unblocked: task.status === "done" && before.status !== "done" ? notifyUnblocked(project, task, by) : [] };
}

// Travail rendu : on garde ce qui a changé, et le relecteur passe avant « Terminé » si le projet l'a choisi
// ou si la tâche revient d'une correction. L'utilisateur, lui, termine une tâche quand il veut.
function finish(project, t, patch, by) {
  if (by !== "user" && ["queued", "running"].includes(t.review?.state)) return { ...patch, status: "review" };
  const cwd = workFolder(t), d = cwd && diff(cwd, t.base?.tree, null);
  if (!d) return patch;
  const out = { ...patch, end: { tree: d.tree, at: new Date().toISOString() }, changes: tally(d.files) };
  const { sent, asked, manual } = t.review || {};
  if (by === "user" || !(sent || (projectInfo(project).review === "auto" && !asked && d.files.length))) return out;
  // Ce code exact a déjà été relu et l'agent n'y a rien changé : ne pas payer une deuxième fois.
  if (!sent && t.review?.state === "done" && t.review.tree === d.tree) return { ...out, status: manual ? "review" : "done" };
  return { ...out, status: "review", review: { ...(sent ? t.review : {}), state: "queued", round: sent ? 2 : 1, sent: false, ...(manual ? { manual } : {}) } };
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
    return { key, size: st.size, updated: st.mtime.toISOString(), by: meta[key]?.by || null, v: meta[key]?.v || 1, check: meta[key]?.check || null };
  }).sort((a, b) => b.updated.localeCompare(a.updated));
}

export const noteGet = (project, key) => {
  try { return fs.readFileSync(path.join(notesDir(project), `${slug(key)}.md`), "utf8"); } catch { return null; }
};

export function noteSet(project, key, content, by = null) {
  const d = notesDir(project);
  fs.mkdirSync(d, { recursive: true });
  const k = slug(key), before = noteGet(project, k);
  if (before === content) return k; // rien n'a changé : ni nouvelle version, ni agent prévenu
  const v = noteVersion(project, k);
  if (before !== null) archive(project, k, v || 1, before);
  fs.writeFileSync(path.join(d, `${k}.md`), content);
  mutate(path.join(d, "_meta.json"), {}, (meta) => { meta[k] = { by, at: new Date().toISOString(), v: v + 1 }; });
  return k;
}

// Versions précédentes d'un contrat : les 20 dernières.
const historyDir = (project, k) => path.join(notesDir(project), "_versions", k);
const versions = (project, k) => { try { return fs.readdirSync(historyDir(project, k)).map((f) => parseInt(f, 10)).filter(Boolean).sort((x, y) => x - y); } catch { return []; } };
function archive(project, k, v, content) {
  fs.mkdirSync(historyDir(project, k), { recursive: true });
  fs.writeFileSync(path.join(historyDir(project, k), `${v}.md`), content);
  for (const old of versions(project, k).slice(0, -20)) fs.rmSync(path.join(historyDir(project, k), `${old}.md`), { force: true });
}

// Ce qui a changé dans un contrat entre une version (la précédente par défaut) et l'actuelle, ligne par ligne.
export function noteDiff(project, key, from = null) {
  const k = slug(key), now = noteGet(project, k), list = versions(project, k), base = from ? Number(from) : list.at(-1);
  if (now === null) return null;
  let old = "";
  try { old = fs.readFileSync(path.join(historyDir(project, k), `${base}.md`), "utf8"); } catch { /* première version : tout est nouveau */ }
  return { key: k, v: noteVersion(project, k), from: list.includes(base) ? base : 0, versions: list, lines: lineDiff(old, now) };
}

// Plus longue suite commune, lignes identiques du début et de la fin mises de côté.
export function lineDiff(a, b) {
  const x = a ? a.split("\n") : [], y = b ? b.split("\n") : [], head = [], tail = [];
  while (x.length && y.length && x[0] === y[0]) { head.push([" ", x.shift()]); y.shift(); }
  while (x.length && y.length && x.at(-1) === y.at(-1)) { tail.unshift([" ", x.pop()]); y.pop(); }
  if (x.length * y.length > 4e6) return [...head, ...x.map((s) => ["-", s]), ...y.map((s) => ["+", s]), ...tail];
  const w = y.length + 1, len = new Uint32Array((x.length + 1) * w), mid = [];
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--)
    len[i * w + j] = x[i] === y[j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
  let i = 0, j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { mid.push([" ", x[i++]]); j++; }
    else if (i < x.length && (j >= y.length || len[(i + 1) * w + j] >= len[i * w + j + 1])) mid.push(["-", x[i++]]);
    else mid.push(["+", y[j++]]);
  }
  return [...head, ...mid, ...tail];
}

// Lignes modifiées et leur contexte immédiat, comme un diff.
const patchText = (lines, around = 2) => {
  const keep = lines.map((_, i) => lines.slice(Math.max(0, i - around), i + around + 1).some(([s]) => s !== " "));
  return lines.map(([s, l], i) => (keep[i] ? `${s}${l}` : keep[i - 1] ? "…" : null)).filter((l) => l !== null).join("\n");
};

// Résultat de la dernière vérification du contrat. Une nouvelle version du contrat l'efface.
export const noteCheck = (project, key, check) => mutate(path.join(notesDir(project), "_meta.json"), {}, (meta) => { if (meta[slug(key)]) meta[slug(key)].check = check; });

export const noteVersion = (project, key) => readJson(path.join(notesDir(project), "_meta.json"), {})[slug(key)]?.v || 0;

// Contract-first : le contrat est joint tel quel (un appel d'outil de moins), coupé s'il est très long.
export function contractText(project, key) {
  const c = noteGet(project, key);
  if (c === null) return tr("Contract “{0}”: not written yet.", key);
  const v = noteVersion(project, key);
  return tr("Contract “{0}” v{1} (this is the reference; if it doesn't answer your question, ask, then have it added to the contract):\n{2}", slug(key), v, c.length > 4000 ? `${c.slice(0, 4000)}…\n${tr("(more: drah_note get {0})", slug(key))}` : c);
}

// Un contrat a changé : prévient, sans LLM, l'agent de chaque tâche ouverte qui en dépend.
export function notifyContractChange(project, key, by) {
  const k = slug(key);
  // Une tâche encore en attente recevra le contrat à jour quand elle démarrera : inutile de réveiller son agent.
  const who = [...new Set(tasks(project).filter((t) => t.contract === k && t.status !== "done" && t.assignee && t.assignee !== by && !openDeps(project, t).length).map((t) => t.assignee))];
  if (!who.length || noteMeta(project)[k]?.told === noteVersion(project, k)) return [];
  mutate(path.join(notesDir(project), "_meta.json"), {}, (meta) => { if (meta[k]) meta[k].told = meta[k].v; });
  // Seules les lignes modifiées sont envoyées quand c'est nettement plus court que le contrat entier.
  const full = contractText(project, k), d = noteDiff(project, k), patch = d?.from ? patchText(d.lines) : "";
  const short = patch && patch.length < full.length * 0.6;
  send({ from: by || SYSTEM, to: who, type: "request", auto: true, project, about: { note: k, v: noteVersion(project, k) }, text: tr("The contract has changed. Adapt your work.\n\n{0}", short ? tr("Contract “{0}” v{1}, lines changed since v{2} (full text: drah_note get {3}):\n```diff\n{4}\n```", k, d.v, d.from, k, patch) : full) });
  return who;
}

export const noteMeta = (project) => readJson(path.join(notesDir(project), "_meta.json"), {});

// Note reçue d'une autre machine : garde la date et la version d'origine, pour ne pas la renvoyer en écho.
export function noteReplace(project, key, content, { by = null, at, v = 1 }) {
  const d = notesDir(project);
  const k = slug(key);
  const cur = noteMeta(project)[k], before = noteGet(project, k);
  if (cur && (cur.at || "") >= (at || "")) return false;
  fs.mkdirSync(d, { recursive: true });
  if (before !== null && before !== content) archive(project, k, cur?.v || 1, before);
  fs.writeFileSync(path.join(d, `${k}.md`), content);
  mutate(path.join(d, "_meta.json"), {}, (meta) => { meta[k] = { by, at, v }; });
  return true;
}

export function noteDelete(project, key) {
  fs.rmSync(path.join(notesDir(project), `${slug(key)}.md`), { force: true });
  fs.rmSync(historyDir(project, slug(key)), { recursive: true, force: true });
}

// ---------- Activité des agents hébergés (ce qu'ils font en direct) ----------

const ACTIVITY = path.join(DIR, "activity");
fs.mkdirSync(ACTIVITY, { recursive: true });
export const LEADS = path.join(DIR, "leads");

const ACTIVITY_MAX = 1_500_000;
// Un fichier entier écrit par un agent n'a pas sa place dans le journal : seul le début est gardé.
const brief = (v) => (typeof v === "string" ? clip(v, 1500) : Array.isArray(v) ? v.slice(0, 20).map(brief) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, brief(x)])) : v);
export function logActivity(name, event) {
  const e = { ts: new Date().toISOString(), agent: name, ...event, ...(event.input ? { input: brief(event.input) } : {}) };
  const file = path.join(ACTIVITY, `${name}.jsonl`);
  fs.appendFileSync(file, JSON.stringify(e) + "\n");
  if (fs.statSync(file).size > ACTIVITY_MAX) { const t = fs.readFileSync(file, "utf8").slice(-ACTIVITY_MAX / 3); fs.writeFileSync(file, t.slice(t.indexOf("\n") + 1)); }
  return e;
}

export function activity(name, limit = 200) {
  try {
    const lines = fs.readFileSync(path.join(ACTIVITY, `${name}.jsonl`), "utf8").trim().split("\n");
    return lines.slice(-limit).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}

// ---------- Réglages de l'interface : valeurs par défaut des nouveaux agents, chef d'équipe, pause automatique ----------

const SETTINGS = path.join(DIR, "settings.json");
const DEFAULTS = { defaults: { model: "claude-sonnet-5-6", permissionMode: "auto", effort: "", autocompact: 0, light: false }, leadModel: "claude-opus-5-6", reviewModel: "claude-sonnet-5-6", language: "", idleMinutes: 0, awayOnly: false, me: { label: "", look: "", color: "" } };
export function settings() {
  let s = {};
  try { s = readJson(SETTINGS, {}); } catch { /* fichier corrompu : valeurs par défaut */ }
  return { ...DEFAULTS, ...s, defaults: { ...DEFAULTS.defaults, ...s.defaults }, me: { ...DEFAULTS.me, ...s.me } };
}
export function saveSettings(patch) {
  const cur = settings();
  writeJson(SETTINGS, { ...cur, ...patch, defaults: { ...cur.defaults, ...patch.defaults }, me: { ...cur.me, ...patch.me } });
  return settings();
}

// ---------- Affichage ----------

export const fmt = (m) => {
  const extra = [m.reply_to && tr("reply to #{0}", m.reply_to), m.skills?.length && `skills: ${m.skills.join(", ")}`,
    m.files?.length && tr("files: {0}", m.files.join(", "))].filter(Boolean).join(", ");
  return `[#${m.id}] ${m.from}${m.by ? ` (${m.by})` : ""} → ${(m.to || []).join(", ")} (${m.type}${extra ? `, ${extra}` : ""})\n${m.text}`;
};

export const statusText = (a) => ({
  idle: tr("available"),
  starting: tr("starting"),
  paused: tr("paused (restarts on its own with the next message)"),
  busy: a.now ? tr("busy: {0}", a.now) : a.stateSince ? tr("busy for {0} min", Math.max(1, Math.round((Date.now() - a.stateSince) / 60000))) : tr("busy"),
  disconnected: tr("session open but disconnected from the team (in that session: /mcp → drah → Reconnect)"),
  offline: tr("session closed"),
}[a.status] || a.status);
