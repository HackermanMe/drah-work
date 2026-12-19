// Superviseur des agents hébergés : chaque agent est un vrai Claude Code (`claude -p` en streaming JSON)
// lancé dans son dossier. Le bridge lui transmet les messages, publie son activité en direct, l'interrompt,
// le met en pause / le reprend (--resume), et répond aux questions « /btw » via une copie de session (--fork-session).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as store from "./store.js";
import { detectStack, detectRole, projectSkills } from "./detect.js";
import { ENGINES, ENGINE_MODELS, turnCommand, createParser } from "./engines.js";

export { ENGINES, ENGINE_MODELS };

export const events = new EventEmitter();
events.setMaxListeners(100);

export const MODELS = [
  { id: "", label: "Modèle par défaut" },
  { id: "claude-opus-5-5", label: "Opus 5.5" },
  { id: "claude-sonnet-5-5", label: "Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5" },
  { id: "claude-fable-5-1", label: "Fable 5.1" },
];
export const PERMISSION_MODES = [
  { id: "auto", label: "Auto", hint: "Le classifieur de Claude Code valide les actions sûres et bloque les dangereuses." },
  { id: "acceptEdits", label: "Modifs auto", hint: "Les modifications de fichiers passent, le reste te demande." },
  { id: "default", label: "Me demander", hint: "Chaque action sensible attend ton accord, dans l'interface ou sur Telegram." },
  { id: "plan", label: "Lecture seule", hint: "Lit et planifie, ne modifie rien." },
  { id: "bypassPermissions", label: "Tout autoriser", hint: "Aucune question. À réserver aux dossiers jetables." },
];
const LEAD_MODEL = "claude-opus-5-5";
// Serveur MCP de cette version du bridge : remplace l'entrée « bridge » de la config utilisateur dans les sessions hébergées.
const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "server.js");
const MCP_CONFIG = JSON.stringify({ mcpServers: { bridge: { command: process.execPath, args: [SERVER] } } });

const HOSTED_PROMPT = `Tu es un agent hébergé par Agent Bridge : tu tournes en arrière-plan, sans terminal. Personne ne lit ton texte de sortie directement.
- Quand tu réponds à un message de l'utilisateur, ta réponse finale lui est transmise automatiquement : reste bref et concret.
- Tes messages sont affichés en markdown : une première ligne courte, puis une liste ou un tableau, une idée par ligne.
- Pour parler à un coéquipier, utilise bridge_send. Pour une question dont tu as besoin de la réponse tout de suite, bridge_ask : il répond même s'il est occupé.
- Ne devine jamais le comportement d'un autre service : demande à son agent avec bridge_ask.
- Tiens tes cartes du tableau à jour (bridge_task) : l'utilisateur te regarde travailler.`;

// Agent teams natifs : l'agent peut se faire aider par des coéquipiers Claude dans son propre dossier.
const TEAMS_PROMPT = `Tu peux lancer une équipe Claude Code native (agent teams) pour une carte large qui se découpe en parties indépendantes dans ton dossier (ex. : tests, UI, migration).
- N'en lance pas pour une petite tâche : chaque coéquipier coûte une session complète.
- Tes coéquipiers restent dans ton dossier et ne parlent pas au groupe Agent Bridge : c'est toi qui écris aux autres agents et qui tiens les cartes à jour.
- Ferme l'équipe quand la carte est terminée.`;

const LEAD_PROMPT = (project) => `Tu es le chef d'équipe du projet « ${project} » dans Agent Bridge. Tu ne codes pas : tu découpes, une fois.
Quand l'utilisateur te soumet une feature :
1. S'il manque une info sur un service, bridge_ask à son agent. Ne devine jamais.
2. Écris le contrat commun (endpoints, payloads, erreurs) avec bridge_note.
3. Crée les cartes avec bridge_task add : une carte = un agent = un résultat testable, contract=<clé de la note>, et depends_on quand une carte en attend une autre. Le contrat part avec chaque carte : inutile de le répéter.
4. Un seul message bridge_send(to="all") : qui fait quoi + clé de la note du contrat. Puis arrête-toi.
Le déblocage des cartes est automatique : ne suis pas l'avancement, ne relaie pas les « done ». Tu n'interviens de nouveau que si on te sollicite.
Décision humaine nécessaire : bridge_send(to="user", type="help") en une ou deux phrases.`;

const TOOL_VERBS = {
  Read: "Lit", Write: "Écrit", Edit: "Modifie", MultiEdit: "Modifie", NotebookEdit: "Modifie", Bash: "Exécute", PowerShell: "Exécute",
  Grep: "Cherche", Glob: "Cherche", WebFetch: "Lit le web", WebSearch: "Cherche sur le web", Task: "Délègue", Agent: "Délègue",
  TodoWrite: "Planifie", Skill: "Utilise le skill",
};
const short = (s, n = 90) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n)}…` : s; };
const base = (p) => (p ? String(p).split(/[\\/]/).slice(-2).join("/") : "");

// Une ligne lisible pour chaque appel d'outil : « Modifie src/AuthController.java ».
export function describeTool(name, input = {}) {
  if (name.startsWith("mcp__bridge__")) {
    const t = name.slice(13);
    if (t === "bridge_send") return `Écrit à ${[].concat(input.to || []).join(", ")}`;
    if (t === "bridge_ask") return `Demande à ${input.to}`;
    if (t === "bridge_task") return input.action === "add" ? `Crée la carte « ${short(input.title, 50)} »` : input.action === "update" ? `Met à jour la carte #${input.id}` : "Consulte le tableau";
    if (t === "bridge_note") return input.action === "set" ? `Écrit la note ${input.key}` : "Lit les notes";
    if (t === "bridge_history") return "Relit la conversation";
    return t.replace("bridge_", "");
  }
  const verb = TOOL_VERBS[name] || name.replace(/^mcp__[^_]+__/, "");
  const target = input.file_path || input.notebook_path || input.path || input.command || input.pattern || input.url || input.query || input.skill || input.description || "";
  return `${verb} ${name === "Bash" || name === "PowerShell" ? short(target, 70) : base(target) || short(target, 60)}`.trim();
}

class Hosted {
  constructor(name) {
    this.name = name;
    this.proc = null;
    this.state = "stopped"; // stopped | starting | idle | busy
    this.now = "";
    this.pending = []; // origine des messages du tour en cours
    this.sentToUser = false;
    this.buf = "";
  }

  get record() { return store.agent(this.name); }

  // Gemini et Codex : un processus par tour, sans flux d'entrée permanent.
  get turnMode() { return (this.record?.engine || "claude") !== "claude"; }

  emit(type, data = {}) { events.emit("agent", { type, agent: this.name, state: this.state, now: this.now, ...data }); }

  setState(state, now = this.now) {
    this.state = state;
    this.now = state === "idle" || state === "stopped" ? "" : now;
    store.upsertAgent(this.name, { runState: state, now: this.now, state: state === "busy" ? "busy" : "idle", stateSince: Date.now() });
    this.emit("state");
  }

  log(event) { const e = store.logActivity(this.name, event); this.emit("activity", { event: e }); return e; }

  start() {
    if (this.proc) return;
    if (this.turnMode) { if (this.state !== "busy") this.setState("idle"); return; }
    const r = this.record;
    if (!r?.cwd || !fs.existsSync(r.cwd)) { this.log({ kind: "error", text: `Dossier introuvable : ${r?.cwd}` }); return; }
    const sessionId = r.sessionId || crypto.randomUUID();
    const promptFile = path.join(store.DIR, "runtime", `${this.name}.prompt.md`);
    fs.mkdirSync(path.dirname(promptFile), { recursive: true });
    const teams = !!r.teams && !r.lead;
    fs.writeFileSync(promptFile, r.lead ? `${HOSTED_PROMPT}\n\n${LEAD_PROMPT(r.project)}` : teams ? `${HOSTED_PROMPT}\n\n${TEAMS_PROMPT}` : HOSTED_PROMPT);
    const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
      "--permission-mode", r.permissionMode || "auto", "--permission-prompt-tool", "mcp__bridge__bridge_permission",
      "--append-system-prompt-file", promptFile, "--name", this.name, "--mcp-config", MCP_CONFIG,
      "--allowedTools", "mcp__bridge", // ses propres outils d'équipe ne demandent jamais d'autorisation
      ...(r.sessionId ? ["--resume", sessionId] : ["--session-id", sessionId]),
      ...(r.model ? ["--model", r.model] : []),
      ...(teams ? ["--teammate-mode", "in-process"] : []),
      ...(r.lead ? ["--disallowedTools", "Edit", "Write", "NotebookEdit", "MultiEdit"] : [])];
    store.upsertAgent(this.name, { sessionId, hosted: true });
    this.setState("starting", "Démarre…");
    this.log({ kind: "system", text: r.sessionId ? "Reprend sa session" : "Démarre une nouvelle session" });
    const env = { ...process.env, BRIDGE_HOSTED: "1", BRIDGE_AGENT: this.name, ...(teams ? { CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: "1" } : {}) };
    delete env.BRIDGE_CHANNELS;
    if (!teams) delete env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS;
    const fake = process.env.BRIDGE_CLAUDE_BIN; // tests : faux Claude Code
    this.proc = spawn(fake ? process.execPath : "claude", fake ? [fake, ...args] : args, { cwd: r.cwd, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    this.proc.stdout.on("data", (d) => this.onData(d));
    let err = "";
    this.proc.stderr.on("data", (d) => { err = (err + d).slice(-2000); });
    this.proc.stdin.on("error", () => { /* processus déjà terminé */ });
    this.proc.on("error", (e) => this.log({ kind: "error", text: `Impossible de lancer claude : ${e.message}` }));
    this.proc.on("exit", (code) => {
      this.proc = null;
      if (code && err.trim()) this.log({ kind: "error", text: short(err, 400) });
      // Une session reprise qui n'existe plus : on repartira sur une session neuve.
      if (/No conversation found|session.*not found/i.test(err)) store.upsertAgent(this.name, { sessionId: null });
      this.setState("stopped");
      this.log({ kind: "system", text: "En pause" });
    });
    // Le processus attend ses messages sur stdin : il est prêt dès son lancement.
    setTimeout(() => { if (this.state === "starting") this.setState("idle"); flushQueue(this.name); }, 1500);
  }

  onData(chunk) {
    this.buf += chunk;
    let i;
    while ((i = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, i);
      this.buf = this.buf.slice(i + 1);
      if (!line.trim()) continue;
      let e;
      try { e = JSON.parse(line); } catch { continue; }
      try { for (const ev of this.parse ? this.parse(e) : [e]) this.onEvent(ev); } catch (err) { this.log({ kind: "error", text: `Événement illisible : ${err.message}` }); }
    }
  }

  onEvent(e) {
    if (e.type === "system" && e.subtype === "init") {
      if (e.session_id) store.upsertAgent(this.name, { sessionId: e.session_id, modelUsed: e.model });
      return;
    }
    if (e.type === "assistant") {
      for (const c of e.message?.content || []) {
        if (c.type === "thinking") { if (this.state === "busy") { this.now = "Réfléchit…"; this.emit("state"); } }
        else if (c.type === "text" && c.text.trim()) this.log({ kind: "say", text: c.text });
        else if (c.type === "tool_use") {
          const summary = describeTool(c.name, c.input);
          if (c.name === "mcp__bridge__bridge_send" && [].concat(c.input?.to || []).includes("user")) this.sentToUser = true;
          this.now = summary;
          this.log({ kind: "tool", tool: c.name, summary, input: c.input, id: c.id });
          store.upsertAgent(this.name, { now: summary });
          this.emit("state");
        }
      }
      return;
    }
    if (e.type === "user") {
      for (const c of e.message?.content || []) {
        if (c.type !== "tool_result") continue;
        const text = Array.isArray(c.content) ? c.content.map((x) => x.text || "").join("\n") : String(c.content ?? "");
        this.log({ kind: "tool_result", id: c.tool_use_id, ok: !c.is_error, text: short(text, 600) });
      }
      return;
    }
    if (e.type === "result") {
      const cost = Number(e.total_cost_usd) || 0;
      const rec = this.record;
      store.upsertAgent(this.name, { cost: (rec?.cost || 0) + cost, turns: (rec?.turns || 0) + 1 });
      this.log({ kind: "turn", cost, ms: e.duration_ms, ok: !e.is_error, text: short(e.result, 300) });
      // Réponse à l'utilisateur : son texte final est publié dans la conversation, sauf s'il lui a déjà écrit.
      const fromUser = this.pending.find((p) => p.fromUser);
      if (fromUser && !this.sentToUser && e.result?.trim()) {
        store.send({ from: this.name, to: ["user"], text: e.result.trim(), type: "answer", project: rec?.project || null, reply_to: fromUser.id });
      }
      this.pending = [];
      this.sentToUser = false;
      this.setState("idle");
    }
  }

  write(obj) { if (this.proc?.stdin.writable) this.proc.stdin.write(JSON.stringify(obj) + "\n"); }

  // Transmet des messages : même en plein travail, Claude Code les intègre au tour en cours.
  deliver(msgs) {
    const text = store.formatDelivery(this.name, msgs);
    const files = [...new Set(msgs.flatMap((m) => m.files || []))];
    this.pending.push(...msgs.map((m) => ({ id: m.id, fromUser: m.from === "user" })));
    if (this.turnMode) return this.runTurn(msgs, text, files);
    this.write({ type: "user", message: { role: "user", content: [{ type: "text", text: `[Agent Bridge] ${text}${files.length ? `\n\nFichiers joints à ouvrir avec Read : ${files.join(", ")}` : ""}` }] } });
    store.markRead(this.name, msgs.map((m) => m.id));
    this.log({ kind: "inbox", from: [...new Set(msgs.map((m) => m.from))], text: short(msgs.map((m) => m.text).join(" · "), 300) });
    this.setState("busy", "Lit ses messages…");
  }

  // Un tour Gemini/Codex : le prompt système n'existe pas côté CLI, il est donc joint au premier message de la session.
  runTurn(msgs, text, files) {
    const r = this.record;
    this.pending.push(...msgs.map((m) => ({ id: m.id, fromUser: m.from === "user" })));
    store.markRead(this.name, msgs.map((m) => m.id));
    this.log({ kind: "inbox", from: [...new Set(msgs.map((m) => m.from))], text: short(msgs.map((m) => m.text).join(" · "), 300) });
    if (!r?.cwd || !fs.existsSync(r.cwd)) { this.log({ kind: "error", text: `Dossier introuvable : ${r?.cwd}` }); this.pending = []; return; }
    const intro = r.sessionId ? "" : `${r.lead ? `${HOSTED_PROMPT}\n\n${LEAD_PROMPT(r.project)}` : HOSTED_PROMPT}\n\n`;
    const prompt = `${intro}[Agent Bridge] ${text}${files.length ? `\n\nFichiers joints à lire : ${files.join(", ")}` : ""}`;
    const env = { BRIDGE_HOSTED: "1", BRIDGE_AGENT: this.name, ...(process.env.BRIDGE_DIR ? { BRIDGE_DIR: process.env.BRIDGE_DIR } : {}), ...(process.env.BRIDGE_PORT ? { BRIDGE_PORT: process.env.BRIDGE_PORT } : {}) };
    const { cmd, args, shell } = turnCommand(r.engine, { cwd: r.cwd, server: SERVER, env, model: r.model, mode: r.permissionMode || "auto", resume: r.sessionId, files });
    this.parse = createParser(r.engine);
    this.killed = false;
    this.setState("busy", "Lit ses messages…");
    const proc = spawn(cmd, args, { cwd: r.cwd, env: { ...process.env, ...env }, shell, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    this.proc = proc;
    let err = "";
    proc.stdout.on("data", (d) => this.onData(d));
    proc.stderr.on("data", (d) => { err = (err + d).slice(-2000); });
    proc.stdin.on("error", () => { /* processus déjà terminé */ });
    proc.stdin.end(prompt);
    proc.on("error", (e) => this.log({ kind: "error", text: `Impossible de lancer ${r.engine} : ${e.message}` }));
    proc.on("exit", (code) => {
      this.proc = null;
      this.buf = "";
      if (this.state === "busy") { // fin sans résultat : authentification refusée, interruption, plantage…
        if (!this.killed) this.log({ kind: "error", text: short(err.trim() || `${r.engine} s'est arrêté sans réponse (code ${code})`, 400) });
        this.pending = [];
        this.setState("idle");
      }
      flushQueue(this.name);
    });
  }

  interrupt() {
    if (!this.proc) return;
    if (this.turnMode) { this.killed = true; this.log({ kind: "system", text: "Interrompu par l'utilisateur" }); this.proc.kill(); return; }
    this.write({ type: "control_request", request_id: crypto.randomUUID(), request: { subtype: "interrupt" } });
    this.log({ kind: "system", text: "Interrompu par l'utilisateur" });
  }

  stop() {
    if (!this.proc) return;
    if (this.turnMode) { this.killed = true; this.proc.kill(); return; }
    const p = this.proc;
    p.stdin.end();
    setTimeout(() => { if (p.exitCode === null) p.kill(); }, 4000).unref();
  }
}

const hosted = new Map();
export const get = (name) => { if (!hosted.has(name)) hosted.set(name, new Hosted(name)); return hosted.get(name); };

export function liveState(name) {
  const h = hosted.get(name);
  return h ? { runState: h.state, now: h.now } : { runState: "stopped", now: "" };
}

// Lancer un agent depuis l'interface : un dossier suffit.
export function launch({ cwd, project, model = "", permissionMode = "auto", role = "", engine = "claude", teams = false, start = true }) {
  const name = store.registerFolder(cwd);
  const r = store.agent(name);
  store.upsertAgent(name, {
    hosted: true, teams: !!teams && engine === "claude", engine: ENGINES.some((e) => e.id === engine) ? engine : "claude", model, permissionMode, stack: r.stack || detectStack(r.cwd),
    role: role || r.role || detectRole(r.cwd), skills: projectSkills(r.cwd),
  });
  if (project) store.joinProject(project, r.cwd);
  if (start) get(name).start();
  return name;
}

// Chef d'équipe d'un projet : agent hébergé dans un dossier de travail à lui, sur Opus, qui ne code pas.
export function ensureLead(project) {
  const p = store.slug(project);
  const existing = store.agents().find((a) => a.lead && a.project === p);
  if (existing) return existing.name;
  const dir = path.join(store.LEADS, p);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "README.md"), `# Chef d'équipe du projet ${p}\n\nDossier de travail du chef d'équipe Agent Bridge. Il organise, il ne code pas.\n`);
  const name = store.registerFolder(dir, `chef-${p}`);
  store.upsertAgent(name, { hosted: true, lead: true, model: LEAD_MODEL, permissionMode: "auto", stack: "Chef d'équipe",
    role: `Découpe les problèmes en cartes, répartit le travail et suit le projet ${p}` });
  store.joinProject(p, dir);
  return name;
}

// Questions /btw en cours : asker → agents dont il attend la réponse (rendue par bridge_ask, pas livrée en plus).
export const awaiting = new Map();

// Livraison : chaque message adressé à un agent hébergé lui est transmis ; un agent en pause est relancé.
const waitingStart = new Set();
export function flushQueue(only) {
  for (const a of store.agents().filter((x) => x.hosted && (!only || x.name === only))) {
    const msgs = store.unread(a.name).filter((m) => !awaiting.get(a.name)?.has(m.from));
    if (!msgs.length) continue;
    const h = get(a.name);
    // Rien d'urgent : on ne relance pas un tour pour un « done » ou une info, ils partiront avec le prochain message urgent.
    if (!store.shouldWake(msgs)) continue;
    if (h.turnMode) { if (h.state !== "busy" && !h.proc) h.deliver(msgs); continue; }
    if (!h.proc) {
      if (!waitingStart.has(a.name)) { waitingStart.add(a.name); h.start(); setTimeout(() => waitingStart.delete(a.name), 5000).unref(); }
      continue;
    }
    if (h.state === "starting") continue;
    h.deliver(msgs);
  }
}

export function startDelivery() {
  let offset = store.readFrom(0).offset;
  setInterval(() => {
    try {
      const r = store.readFrom(offset);
      offset = r.offset;
      if (r.msgs.length) flushQueue();
    } catch { /* journal momentanément illisible */ }
  }, 600);
  flushQueue(); // messages arrivés pendant que le hub était arrêté
}

export function stopAll() { for (const h of hosted.values()) h.stop(); }
