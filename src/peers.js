// Relais entre machines : deux hubs partagent un projet (agents, messages, tâches, contrats).
// L'hôte ouvre un port ; l'invité s'y connecte en sortant et échange dans les deux sens à chaque appel,
// ce qui laisse l'invité derrière n'importe quel pare-feu. Corps chiffrés et signés avec le secret du code d'invitation, qui ne circule jamais.
import fs from "node:fs";
import os from "node:os";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import * as store from "./store.js";
import * as tunnel from "./tunnel.js";
import { shownName } from "./files.js";
import { tr } from "./i18n.js";

const FILE = path.join(store.DIR, "peers.json"); // écrit par la CLI (offer, join, remove)
const STATE = path.join(store.DIR, "peers-state.json"); // écrit par le moteur seul (curseurs)
const MACHINE = path.join(store.DIR, "machine.json");
const MAX_BODY = 8 * 1024 * 1024;
const SKEW_MS = 120_000;
const TICK_MS = Number(process.env.DRAH_PEER_TICK) || 1500;
const MAX_FILES = 2.5 * 1024 * 1024; // fichiers joints par échange, une fois en base64 l'ensemble chiffré compris, reste sous MAX_BODY
const TYPES = new Set(["request", "question", "answer", "done", "info", "bug", "help", "react", "vote", "ballot", "verdict"]);

const readJ = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };
const writeJ = store.writeJson; // réessaie quand un autre processus est en train de lire : Windows refuse alors le remplacement

export const config = () => readJ(FILE, { listen: null, peers: [] });
const saveConfig = (c) => writeJ(FILE, c);

// Ce qui vient d'une autre machine attend l'accord de l'utilisateur, sauf s'il lui fait confiance : toujours (true), ou jusqu'à une heure donnée.
const trusted = (rec) => rec.trust === true || rec.trust > Date.now();
export function trust(id, until) {
  const c = config(), rec = c.peers.find((p) => !p.ended && (p.name === id || p.secret.slice(0, 8) === id));
  if (!rec) return false;
  if (until) rec.trust = until; else delete rec.trust;
  saveConfig(c);
  return true;
}

// ---------- Ports partagés (tunnel.js) ----------

const byId = (c, id) => c.peers.find((p) => p.sealed && !p.ended && (p.name === id || p.secret.slice(0, 8) === id));
const portOf = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error(tr("Give a port between 1 and 65535.")); return n; };
const cleanPorts = (l) => (Array.isArray(l) ? l : []).slice(0, 20).flatMap((p) => (Number.isInteger(p?.port) && p.port > 0 && p.port < 65536 ? [{ port: p.port, label: String(p.label ?? "").replace(/\s+/g, " ").trim().slice(0, 40) }] : []));
const theirs = new Map(); // secret → ports que l'autre partage, tels qu'il les annonce à chaque échange
// on : ce port d'ici répond aussi chez l'autre. Jamais celui de Drah Work : il commande les agents.
export function share(id, port, on, label = "") {
  const c = config(), rec = byId(c, id), n = portOf(port);
  if (!rec) return false;
  if (on && [Number(process.env.DRAH_PORT) || 7777, c.listen?.port, Number(new URL(rec.url || "http://x:1").port)].includes(n)) throw new Error(tr("This port is Drah Work's own: it isn't shared."));
  if (on && c.peers.some((p) => (p.open || []).some((o) => o.at === n))) throw new Error(tr("This port already comes from another computer."));
  rec.ports = [...(rec.ports || []).filter((p) => p.port !== n), ...(on ? cleanPorts([{ port: n, label }]) : [])].slice(-20);
  saveConfig(c); sync();
  return true;
}
// on : un port de l'autre s'ouvre ici, sur localhost. Le même numéro si possible. Les agents d'ici l'apprennent, sans le nom donné par l'autre : il s'adresserait à eux sans accord.
export async function openPort(id, port, on) {
  const n = portOf(port), before = byId(config(), id), known = before && (theirs.get(before.secret) || []).find((p) => p.port === n);
  if (!before || (on && !known)) return null;
  const at = on ? (before.open || []).find((o) => o.port === n)?.at ?? await tunnel.freePort(n) : null;
  if (on && !at) throw new Error(tr("No free port here for {0}.", n));
  const c = config(), rec = byId(c, id);
  if (!rec) return null;
  rec.open = [...(rec.open || []).filter((o) => o.port !== n), ...(on ? [{ port: n, at }] : [])];
  saveConfig(c); sync();
  if (on) for (const p of rec.projects) { const to = store.agents().filter((a) => !a.remote && a.project === p).map((a) => a.name); store.send({ from: store.SYSTEM, to: ["user", ...to], type: "info", project: p, here: true, text: tr("Port {0} of the computer {1} now answers here: http://localhost:{2}", n, rec.name, at) }); }
  return { at };
}
export const answers = tunnel.answers;
const sync = () => tunnel.tick({ peers: () => config().peers, sign, seal, unseal, machine: () => machine().id, find: (ts, body, sig) => (sig && fresh(ts) ? config().peers.find((p) => p.role === "host" && p.sealed && !p.ended && same(sign(p.secret, ts, body), sig)) : null) });

let mine = null; // lue une fois : elle ne change plus
export function machine() {
  const m = mine ??= readJ(MACHINE, null);
  if (m?.id && (!process.env.DRAH_MACHINE || m.name === process.env.DRAH_MACHINE)) return m;
  const next = { id: crypto.randomUUID(), name: store.slug(process.env.DRAH_MACHINE || os.hostname()) };
  writeJ(MACHINE, next);
  return (mine = next);
}

// ---------- Appairage ----------

// drah2 : échanges chiffrés, toujours. Les codes drah1 et bridge1 des versions d'avant ne l'étaient pas : ni eux ni leurs liaisons ne servent plus.
const encode = (o) => `drah2.${Buffer.from(JSON.stringify(o)).toString("base64url")}`;
const decode = (code) => {
  const text = String(code).trim();
  if (/^(drah1|bridge1)\./.test(text)) throw new Error(tr("This code comes from an older version that doesn't encrypt. Update Drah Work on the other computer and ask for a new code."));
  try { return JSON.parse(Buffer.from(/^drah2\.([A-Za-z0-9_-]+)$/.exec(text)[1], "base64url").toString("utf8")); } catch { throw new Error(tr("Invalid pairing code.")); }
};

// Adresses de cet ordinateur, la plus probable d'abord : le réseau de la maison ou du bureau, puis Tailscale et les VPN. Les cartes des machines virtuelles ne mènent nulle part.
export function addresses() {
  const rank = (name, ip) => (/vethernet|wsl|hyper-v|virtualbox|vmware|docker|vbox|^br-|^veth/i.test(name) ? 3 : ip.startsWith("169.254.") ? 4 : /^(192\.168|10)\./.test(ip) ? 0 : 1);
  return Object.entries(os.networkInterfaces()).flatMap(([name, list]) => (list || []).filter((i) => i.family === "IPv4" && !i.internal).map((i) => ({ name, address: i.address, rank: rank(name, i.address) }))).sort((a, b) => a.rank - b.rank).map(({ name, address }) => ({ name, address }));
}
export const guessUrl = (port) => `http://${addresses()[0]?.address || "127.0.0.1"}:${port}`;

export function offer(project, { url, bind = "0.0.0.0", port = 7778 } = {}) {
  const p = store.slug(project);
  if (!store.projects()[p]) store.createProject(p);
  const c = config();
  const secret = crypto.randomBytes(32).toString("base64url");
  c.listen = { host: bind, port: Number(port) };
  c.peers.push({ role: "host", secret, sealed: true, projects: [p], id: null, name: null, created: new Date().toISOString() });
  saveConfig(c);
  return encode({ u: url || guessUrl(port), s: secret, m: machine().name, p: [p] });
}

export function join(code) {
  const d = decode(code);
  if (!/^https?:\/\//.test(d.u || "") || !d.s || !Array.isArray(d.p)) throw new Error(tr("Incomplete pairing code."));
  const c = config();
  if (c.peers.some((x) => x.secret === d.s)) throw new Error(tr("This code is already used on this machine."));
  const projects = d.p.map((p) => store.slug(p));
  for (const p of projects) if (!store.projects()[p]) store.createProject(p);
  const rec = { role: "guest", url: d.u.replace(/\/+$/, ""), secret: d.s, sealed: true, projects, id: null, name: store.slug(d.m || "hote"), created: new Date().toISOString() };
  c.peers.push(rec);
  saveConfig(c);
  return rec;
}

// Coupée ici, la liaison l'est des deux côtés : elle reste notée « ended » le temps de prévenir l'autre machine, puis disparaît.
const KEEP_MS = 30 * 864e5;
export function remove(name) {
  const c = config(), gone = c.peers.filter((p) => !p.ended && (p.name === name || p.secret.slice(0, 8) === name));
  for (const p of gone) p.ended = Date.now();
  c.peers = c.peers.filter((p) => !p.ended || (p.sealed && (p.id || p.role === "guest"))); // personne à prévenir : invitation jamais utilisée, liaison d'avant
  tidy(c);
  for (const p of gone) leave(p, c, tr("The link with the computer {0} is closed. Its agents and their tasks have left this floor. The messages and contracts already received stay here.", p.name));
  return gone.length;
}
function tidy(c) {
  if (!c.peers.some((p) => p.role === "host")) c.listen = null;
  saveConfig(c);
}
// L'autre machine a coupé, ou vient d'apprendre que c'est fait ici.
function drop(rec) {
  const c = config();
  c.peers = c.peers.filter((p) => p.secret !== rec.secret);
  tidy(c);
  live.delete(rec.secret); theirs.delete(rec.secret);
  if (!rec.ended) leave(rec, c, tr("The computer {0} has closed the link. Its agents and their tasks have left this floor. The messages and contracts already received stay here.", rec.name));
}
// Les agents de l'autre machine s'en vont, avec leurs fiches : l'original est chez eux, une copie est gardée dans le dossier « left ».
function leave(rec, c, text) {
  const shared = (p) => c.peers.some((x) => !x.ended && x.name === rec.name && x.projects.includes(p));
  for (const p of rec.projects.filter((x) => rec.name && !shared(x))) {
    const names = store.agents().filter((a) => a.remote === rec.name && a.project === p).map((a) => a.name);
    const cards = store.dropTasks(p, names);
    if (cards.length) { fs.mkdirSync(path.join(store.DIR, "left"), { recursive: true }); writeJ(path.join(store.DIR, "left", `${p}-${rec.name}-${Date.now()}.json`), cards); }
    for (const n of names) store.forgetAgent(n);
    if (store.projects()[p]) store.send({ from: store.SYSTEM, to: ["user"], type: "info", project: p, text });
  }
}

// ---------- Signature ----------

const sign = (secret, ts, body) => crypto.createHmac("sha256", secret).update(`${ts}.${body}`).digest("base64url");
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
// AES-256-GCM, avec une clé tirée du secret : lisible seulement par les deux machines, même sur un réseau partagé.
const keyOf = (rec) => Buffer.from(crypto.hkdfSync("sha256", rec.secret, "", "drah-link", 32));
function seal(rec, text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", keyOf(rec), iv);
  return Buffer.concat([iv, c.update(text, "utf8"), c.final(), c.getAuthTag()]).toString("base64");
}
function unseal(rec, text) {
  const b = Buffer.from(text, "base64"), d = crypto.createDecipheriv("aes-256-gcm", keyOf(rec), b.subarray(0, 12));
  d.setAuthTag(b.subarray(-16));
  return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString("utf8");
}
const fresh = (ts) => Math.abs(Date.now() - Number(ts)) < SKEW_MS;

// ---------- Ce qu'une machine envoie à l'autre ----------

// Correspondance des ids : un message reçu garde son id d'origine (rid), pour traduire les reply_to dans les deux sens.
let ridToLocal = null, localToRid = null;
function seedIds() {
  if (ridToLocal) return;
  ridToLocal = new Map(); localToRid = new Map();
  for (const m of store.allMessages()) if (m.rid) { ridToLocal.set(m.rid, m.id); localToRid.set(m.id, m.rid); }
}

const clip = (s, n) => String(s ?? "").slice(0, n);
const name = (s) => clip(s, 80), num = (v) => Math.max(0, Number(v) || 0);
// « user » d'une machine devient « user@machine » chez l'autre ; le sien redevient « user ».
const outUser = (n, me) => (n === "user" ? `user@${me}` : n);
const inUser = (n, me, peer) => (n === `user@${me}` ? "user" : n === "user" ? `user@${peer}` : n); // « user » nu = l'humain du pair, jamais le nôtre
const RESERVED = new Set(["user", "all", "tous", "moi", store.SYSTEM, store.REVIEWER]);
const profile = (a) => ({ label: clip(a.label, 40), color: /^\d{1,3}$/.test(a.color) ? a.color : "", look: /^[a-z0-9-]{0,60}$/.test(a.look) ? a.look : "" });
// Tâche reçue : seuls les champs connus, typés, sont gardés.
const cleanTask = (t) => ({
  id: t.id, title: clip(t.title, 500), details: clip(t.details, 20_000), assignee: name(t.assignee), created_by: name(t.created_by),
  status: store.TASK_STATUSES.includes(t.status) ? t.status : "todo", depends_on: [].concat(t.depends_on || []).filter(Number.isInteger).slice(0, 50),
  contract: t.contract ? store.slug(t.contract) : null, ...(Array.isArray(t.with) ? { with: t.with.slice(0, 8).map(name) } : {}), ...Object.fromEntries(["part_of", "plan", "plan_of", "check_of"].filter((k) => Number.isInteger(t[k])).map((k) => [k, t[k]])),
  ...(Number.isInteger(t.check?.id) ? { check: { id: t.check.id, who: name(t.check.who), round: Number(t.check.round) || 1, at: clip(t.check.at, 40), on: !!t.check.on, ...(t.check.ok ? { ok: true } : {}), said: clip(t.check.said, 2000) } } : {}), created: clip(t.created, 40), updated: clip(t.updated, 40),
  // Où en est la tâche, ce qu'elle a coûté et comment elle a été vérifiée : pour l'affichage. La commande qui vérifie, elle, se règle sur chaque machine.
  ...(t.split === true ? { split: true } : {}), ...(Number.isInteger(t.round) ? { round: t.round } : {}), ...(t.comment ? { comment: clip(t.comment, 2000) } : {}),
  ...(t.spent ? { spent: Object.fromEntries(["turns", "read", "cached", "out", "ms", "cost"].map((k) => [k, num(t.spent[k])])) } : {}),
  ...(t.proof ? { proof: { cmd: clip(t.proof.cmd, 200), ok: t.proof.ok === true, ms: num(t.proof.ms), at: clip(t.proof.at, 40) } } : {}),
});

function outbound({ projects, ports }, { offset, since }) {
  seedIds();
  const me = machine().name;
  const end = store.readFrom(0).offset;
  const r = offset == null ? { msgs: [], offset: end } : store.readFrom(offset);
  let room = MAX_FILES;
  // Petits fichiers de la discussion : ils traversent. Les autres restent sur leur machine, et le message le dit.
  const pack = (m) => {
    const blobs = [], left = [];
    for (const f of m.files || []) {
      let size = Infinity;
      try { if (store.isAttachment(f)) size = fs.statSync(f).size; } catch { /* fichier supprimé */ }
      if (size > room) { left.push(f); continue; }
      room -= size;
      blobs.push({ name: shownName(f), data: fs.readFileSync(f).toString("base64") });
    }
    return { ...(blobs.length ? { blobs } : {}), ...(left.length ? { text: tr("{0}\n\n({1} attached file(s) stayed on the machine {2})", m.text, left.length, me) } : {}) };
  };
  const msgs = r.msgs.filter((m) => !m.rid && !m.held && !m.here && projects.includes(m.project) && m.type !== "team").map((m) => ({
    rid: m.id, ts: m.ts, project: m.project, from: outUser(m.from, me), to: m.to.map((t) => outUser(t, me)), type: m.type, text: m.text,
    ...(m.reply_to ? { reply_to: localToRid.get(m.reply_to) || m.reply_to } : {}), ...(m.skills ? { skills: m.skills } : {}),
    ...(m.options ? { options: m.options } : {}), ...(m.auto ? { auto: true } : {}),
    ...(m.btw ? { btw: true } : {}), ...(m.fun ? { fun: true } : {}), ...(m.quiet ? { quiet: m.quiet.map((q) => outUser(q, me)) } : {}),
    ...(m.on ? { on: localToRid.get(m.on) || m.on } : {}), ...(m.off ? { off: true } : {}), ...(m.advice ? { advice: true } : {}), ...(Number.isInteger(m.choice) ? { choice: m.choice } : {}),
    ...(m.until ? { until: m.until } : {}), ...(m.wake ? { wake: m.wake.map((w) => outUser(w, me)) } : {}), ...(m.about ? { about: m.about } : {}), ...pack(m),
  }));
  const agents = store.agents().filter((a) => !a.remote && projects.includes(a.project)).map((a) => ({
    name: a.name, project: a.project, role: a.role || "", job: a.job || "", stack: a.stack || "", status: a.status, now: a.now || "", engine: a.engine || "claude", lead: !!a.lead,
    label: a.label || "", color: a.color || "", look: a.look || "", subs: a.status === "busy" ? a.subs || [] : [],
  }));
  const tasks = [], notes = [];
  let maxTask = since?.tasks || "", maxNote = since?.notes || "";
  for (const p of projects) {
    for (const t of store.tasks(p)) if ((t.updated || "") > (since?.tasks || "")) { tasks.push({ ...t, project: p }); if (t.updated > maxTask) maxTask = t.updated; }
    for (const [key, m] of Object.entries(store.noteMeta(p))) {
      if ((m.at || "") <= (since?.notes || "")) continue;
      const content = store.noteGet(p, key);
      if (content === null) continue;
      notes.push({ project: p, key, content, by: m.by, at: m.at, v: m.v });
      if (m.at > maxNote) maxNote = m.at;
    }
  }
  return { events: { me: store.settings().me, ports: ports || [], msgs, agents, tasks, notes }, offset: r.offset, since: { tasks: maxTask, notes: maxNote } };
}

// Ce qu'un agent d'ici peut lire sans l'accord de l'utilisateur : la première réponse à ce qu'il a lui-même demandé, et ce dont le texte s'écrit ici
// (réaction, issue d'un vote, avancée d'une fiche déjà acceptée). Tout le reste attend. Le type du message ne compte pas : c'est l'autre machine qui le choisit.
function sift(m, mine) {
  const all = store.allMessages(), about = (id) => all.find((x) => x.id === id);
  if (m.type === "react") return store.isEmoji(m.text) ? {} : { quiet: m.to };
  if (["ballot", "verdict"].includes(m.type)) {
    const v = about(m.on), label = v?.type === "vote" && store.passed(v) && v.options?.[m.choice]?.label;
    if (!label) return { quiet: m.to };
    return { text: m.type === "ballot" ? clip(m.text, 300) : tr("Vote closed: {0}. It's decided, apply it.{1}", `“${v.text}” → **${label}**`, "") };
  }
  const t = m.about?.task && store.tasks(m.project).find((x) => x.id === m.about.task);
  if (t && mine.every((n) => n === t.assignee)) return { text: store.cardAgain(m.project, t), files: undefined, skills: undefined, ...(t.held ? { held: true } : {}) };
  const q = m.reply_to && about(m.reply_to);
  const theirs = m.from === `user@${m.origin}` || store.agent(m.from)?.remote === m.origin; // pas quelqu'un qui se fait passer pour un agent d'ici
  if (["answer", "done", "info"].includes(m.type) && theirs && q && !q.rid && !m.skills && mine.every((n) => n === q.from) && q.to.includes(m.from) && !all.some((x) => x.origin === m.origin && x.from === m.from && x.reply_to === q.id && x.type !== "react")) return { btw: undefined };
  return { held: true };
}

// Applique ce qu'envoie le pair, en ne gardant que les projets partagés avec lui.
function ingest(rec, ev) {
  seedIds();
  const me = machine().name, peer = rec.name, projects = rec.projects, ask = !trusted(rec);
  const ok = (p) => projects.includes(p);
  let maxTask = "", maxNote = "";
  for (const a of (ev.agents || []).slice(0, 200)) {
    const n = store.slug(a.name);
    if (!ok(a.project) || RESERVED.has(n)) continue;
    const cur = store.agent(n);
    if (cur && !cur.remote) continue; // un agent local porte déjà ce nom
    store.upsertAgent(n, { remote: peer, project: a.project, role: clip(a.role, 300).replace(/\s+/g, " "), job: /^[a-z]{1,20}$/.test(a.job) ? a.job : "", stack: clip(a.stack, 120), remoteStatus: clip(a.status, 20),
      now: clip(a.now, 200), engine: clip(a.engine, 20), lead: !!a.lead, ...profile(a), hosted: false, remoteSeen: Date.now(), stateSince: Date.now(),
      subs: (Array.isArray(a.subs) ? a.subs : []).slice(0, 20).map((s) => ({ id: clip(s?.id, 80), name: clip(s?.name, 60), now: clip(s?.now, 160), since: num(s?.since) })) });
  }
  theirs.set(rec.secret, cleanPorts(ev.ports));
  // La personne d'en face, telle qu'elle s'est dessinée : elle a son bureau sur l'étage partagé.
  if (ev.me) { const face = JSON.stringify(profile(ev.me)); if (face !== JSON.stringify(rec.me)) { const c = config(), r = c.peers.find((p) => p.secret === rec.secret); if (r) { r.me = JSON.parse(face); saveConfig(c); } } }
  // Les fiches d'abord : un message qui en parle se lit avec la fiche d'ici.
  const byProject = new Map();
  for (const t of (ev.tasks || []).slice(0, 2000)) {
    if (!ok(t.project) || !Number.isInteger(t.id)) continue;
    if (!byProject.has(t.project)) byProject.set(t.project, []);
    byProject.get(t.project).push(cleanTask(t));
    if ((t.updated || "") > maxTask) maxTask = t.updated;
  }
  for (const [p, items] of byProject) store.mergeTasks(p, items, ask ? peer : null);
  const here = new Map(store.agents().filter((a) => !a.remote).map((a) => [a.name, a.project]));
  for (const m of (ev.msgs || []).slice(0, 2000)) {
    if (!ok(m.project) || !m.rid || ridToLocal.has(m.rid)) continue;
    const files = [];
    for (const b of (Array.isArray(m.blobs) ? m.blobs : []).slice(0, 10)) try { files.push(store.saveAttachment(clip(b.name, 120), Buffer.from(String(b.data || ""), "base64"))); } catch { /* type refusé */ }
    const got = {
      ts: clip(m.ts, 40), project: m.project, from: inUser(name(m.from), me, peer), to: [].concat(m.to || []).slice(0, 50).map((t) => inUser(name(t), me, peer)),
      type: TYPES.has(m.type) ? m.type : "info", text: clip(m.text, 50_000), rid: m.rid, origin: peer,
      ...(m.reply_to ? { reply_to: ridToLocal.get(m.reply_to) || m.reply_to } : {}),
      ...(Array.isArray(m.skills) ? { skills: m.skills.slice(0, 10).map((s) => clip(s, 80)) } : {}),
      ...(Array.isArray(m.options) ? { options: store.cleanChoices(m.options) } : {}), ...(m.auto ? { auto: true } : {}),
      ...(m.btw ? { btw: true } : {}), ...(m.fun ? { fun: true } : {}), ...(Array.isArray(m.quiet) ? { quiet: m.quiet.slice(0, 50).map((q) => inUser(name(q), me, peer)) } : {}),
      ...(m.on ? { on: ridToLocal.get(m.on) || m.on } : {}), ...(m.off ? { off: true } : {}), ...(m.advice ? { advice: true } : {}), ...(Number.isInteger(m.choice) ? { choice: m.choice } : {}),
      ...(m.until ? { until: clip(m.until, 40) } : {}), ...(Array.isArray(m.wake) ? { wake: m.wake.slice(0, 50).map((w) => inUser(name(w), me, peer)) } : {}), ...(files.length ? { files } : {}),
      ...(Number(m.about?.task) ? { about: { task: Number(m.about.task), ...(Number(m.about.after) ? { after: Number(m.about.after) } : {}), ...(m.about.whole === true ? { whole: true } : {}), ...(m.about.nudge === true ? { nudge: true } : {}) } } : m.about?.note ? { about: { note: store.slug(clip(m.about.note, 80)), v: Number(m.about.v) || 1 } } : {}),
    };
    got.to = got.to.filter((n) => !here.has(n) || here.get(n) === got.project); // jamais un agent d'un étage qui n'est pas partagé
    const mine = got.to.filter((n) => here.has(n) && !got.quiet?.includes(n)), msg = store.receive({ ...got, ...(ask && mine.length ? sift(got, mine) : {}) });
    ridToLocal.set(m.rid, msg.id); localToRid.set(msg.id, m.rid);
    if (msg.held && msg.from === `user@${peer}`) store.react({ from: mine[0], on: msg.id, emoji: "⏳" }); // quelqu'un attend de l'autre côté : il voit que sa demande est arrivée
  }
  for (const n of (ev.notes || []).slice(0, 500)) {
    if (!ok(n.project) || !n.key) continue;
    store.noteReplace(n.project, n.key, clip(n.content, 500_000), { by: n.by ? name(n.by) : null, at: clip(n.at, 40), v: Number(n.v) || 1, from: ask ? peer : null });
    if ((n.at || "") > maxNote) maxNote = n.at;
  }
  return { tasks: maxTask, notes: maxNote };
}

// ---------- Côté hôte : le port ouvert ----------

const live = new Map(); // secret → { ok, at, error }
const clear = () => tr("link from an older version, not encrypted: remove it and make a new code");
export const status = () => config().peers.filter((p) => !p.ended).map((p) => { const l = live.get(p.secret), late = p.role === "host" && l && Date.now() - l.at > 30_000; // l'invité vient à nous : sans nouvelles de lui, il est éteint ou hors réseau
  return { id: p.secret.slice(0, 8), name: p.name, role: p.role, trust: p.trust === true || p.trust > Date.now() ? p.trust : null, projects: p.projects, me: p.me || null, url: p.url || null, ports: p.ports || [], theirs: (theirs.get(p.secret) || (p.open || []).map((o) => ({ port: o.port, label: "" }))).map((t) => { const o = (p.open || []).find((x) => x.port === t.port), d = o && tunnel.doorOf(p.secret, t.port); return { ...t, ...(o ? { at: o.at } : {}), ...(d?.error ? { error: d.error === "EADDRINUSE" ? tr("port {0} is already used by another program", o.at) : d.error } : {}) }; }), sealed: !!p.sealed, ...l, ...(late ? { ok: false } : {}), ...(p.role === "host" && down ? { ok: false, error: down } : {}), ...(p.sealed ? {} : { ok: false, error: clear() }) }; });

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { req.destroy(); reject(new Error("too large")); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function handle(req, res) {
  const deny = (code, msg) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify({ error: msg })); };
  if (req.method !== "POST" || req.url !== "/peer/sync") return deny(404, "not found");
  const raw = await readBody(req);
  const ts = req.headers["x-bridge-ts"], sig = req.headers["x-bridge-sig"];
  if (!fresh(ts)) return deny(401, "horloge");
  const c = config();
  const rec = c.peers.find((p) => p.role === "host" && same(sign(p.secret, ts, raw), sig));
  if (!rec) return deny(401, "signature");
  if (!rec.sealed) return deny(403, clear());
  const body = JSON.parse(unseal(rec, raw));
  if (!body.machine?.id) return deny(400, "machine");
  if (rec.id && rec.id !== body.machine.id) return deny(403, tr("this code belongs to another machine"));
  if (!rec.id) { rec.id = body.machine.id; rec.name = store.slug(body.machine.name || "invite"); saveConfig(c); }
  // Coupée d'un côté ou de l'autre : plus rien ne s'échange, chacun le sait. Le code sert encore quelques échanges, si cette réponse se perd.
  const ended = !!rec.ended || body.ended === true;
  if (body.ended) drop(rec);
  else if (rec.ended) setTimeout(drop, 20 * TICK_MS, rec).unref();
  else ingest(rec, body.events || {});
  const out = ended ? { events: {} } : outbound(rec, { offset: body.ack ?? null, since: body.since });
  if (!ended) live.set(rec.secret, { ok: true, at: Date.now() });
  const reply = seal(rec, JSON.stringify({ machine: machine(), ...(ended ? { ended } : {}), next: out.offset, since: out.since, events: out.events }));
  const rts = String(Date.now());
  res.writeHead(200, { "content-type": "application/json", "x-bridge-ts": rts, "x-bridge-sig": sign(rec.secret, rts, reply) });
  res.end(reply);
}

let server = null, down = ""; // down : pourquoi le port n'est pas ouvert
function ensureServer() {
  const l = config().listen;
  const key = l ? `${l.host}:${l.port}` : null;
  if ((server?.key ?? null) === key) return;
  if (server) { const old = server; old.close(); setTimeout(() => old.closeAllConnections(), 2000).unref(); server = null; } // une connexion gardée ouverte serait encore servie ; la dernière réponse, elle, a le temps de partir
  if (!l) { down = ""; return; }
  const srv = http.createServer((req, res) => handle(req, res).catch(() => { try { res.writeHead(400); res.end(); } catch { /* déjà répondu */ } }));
  srv.key = key;
  srv.on("upgrade", (req, socket, head) => { tunnel.upgrade(req, socket, head).catch(() => socket.destroy()); });
  srv.on("error", (e) => {
    const why = e.code === "EADDRINUSE" ? tr("port {0} is already used by another program", l.port) : e.message;
    if (why !== down) console.log(new Date().toISOString(), `[relay] port ${key} unavailable: ${e.message}`);
    down = why;
    if (server === srv) server = null; // le port peut se libérer : nouvel essai au prochain passage
  });
  srv.on("listening", () => { down = ""; });
  srv.listen(l.port, l.host);
  server = srv;
}

// ---------- Côté invité : l'échange périodique ----------

const busy = new Set();
async function exchange(rec) {
  const st = readJ(STATE, {});
  const cur = st[rec.secret] || { out: store.readFrom(0).offset, ack: null, sent: {}, pulled: {} };
  const mine = rec.ended ? { events: {} } : outbound(rec, { offset: cur.out, since: cur.sent });
  const body = seal(rec, JSON.stringify({ machine: machine(), ...(rec.ended ? { ended: true } : {}), ack: cur.ack, since: cur.pulled, events: mine.events }));
  const ts = String(Date.now());
  const r = await fetch(`${rec.url}/peer/sync`, { method: "POST", body, signal: AbortSignal.timeout(10_000),
    headers: { "content-type": "application/json", "x-bridge-ts": ts, "x-bridge-sig": sign(rec.secret, ts, body) } });
  const text = await r.text();
  if (!r.ok) { let e = ""; try { e = JSON.parse(text).error; } catch { /* pas du JSON */ } throw new Error(r.status === 401 && e === "signature" ? tr("this link no longer exists on the other computer: remove it") : `${r.status} ${e || ""}`.trim()); }
  const rts = r.headers.get("x-bridge-ts");
  if (!fresh(rts) || !same(sign(rec.secret, rts, text), r.headers.get("x-bridge-sig"))) throw new Error(tr("unsigned answer"));
  const reply = JSON.parse(unseal(rec, text));
  if (rec.ended || reply.ended === true) return drop(rec);
  if (!config().peers.some((p) => p.secret === rec.secret && !p.ended)) return; // coupée pendant l'échange
  const got = ingest(rec, reply.events || {});
  const max = (a, b) => ((a || "") > (b || "") ? a : b);
  st[rec.secret] = { out: mine.offset, ack: reply.next, sent: mine.since, pulled: { tasks: max(cur.pulled.tasks, got.tasks), notes: max(cur.pulled.notes, got.notes) } };
  writeJ(STATE, st);
}

function tick() {
  const c = config(), old = c.peers.filter((p) => p.ended && Date.now() - p.ended > KEEP_MS);
  if (old.length) { c.peers = c.peers.filter((p) => !old.includes(p)); tidy(c); }
  try { ensureServer(); } catch (e) { console.log(new Date().toISOString(), "[relay]", e.message); }
  try { sync(); } catch (e) { console.log(new Date().toISOString(), "[tunnel]", e.message); }
  for (const rec of config().peers.filter((p) => p.role === "guest" && p.sealed)) {
    if (busy.has(rec.secret)) continue;
    busy.add(rec.secret);
    exchange(rec)
      .then(() => live.set(rec.secret, { ok: true, at: Date.now() }))
      .catch((e) => live.set(rec.secret, { ok: false, at: Date.now(), error: String(e.cause?.code || e.message) }))
      .finally(() => busy.delete(rec.secret));
  }
}

export function start() {
  tick();
  setInterval(tick, TICK_MS).unref();
}
