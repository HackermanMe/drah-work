// Superviseur des agents hébergés : chaque agent est un vrai Claude Code (`claude -p` en streaming JSON)
// lancé dans son dossier. Drah Work lui transmet les messages, publie son activité en direct, l'interrompt,
// le met en pause / le reprend (--resume), et répond aux questions « /btw » via une copie de session (--fork-session).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as store from "./store.js";
import { watch, changes } from "./watch.js";
import { detectStack, detectRole, projectSkills } from "./detect.js";
import { ENGINES, ENGINE_MODELS, engineOf, installed, turnCommand, createParser } from "./engines.js";
import * as usage from "./usage.js";
import { language, tr, when } from "./i18n.js";

export { ENGINES, ENGINE_MODELS, engineOf };

export const events = new EventEmitter();
events.setMaxListeners(100);

export const MODELS = [
  { id: "", label: "Default model" },
  { id: "claude-opus-5-6", label: "Opus 5.6" },
  { id: "claude-sonnet-5-6", label: "Sonnet 5.6" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5" },
  { id: "claude-fable-5-2", label: "Fable 5.2" },
];
export const PERMISSION_MODES = [
  { id: "auto", label: "Auto", hint: "Claude Code lets safe actions through and blocks dangerous ones." },
  { id: "acceptEdits", label: "Auto-edit", hint: "File changes go through, everything else asks you." },
  { id: "default", label: "Ask me", hint: "Every sensitive action waits for your approval, here or on Telegram." },
  { id: "plan", label: "Read only", hint: "Reads and plans, changes nothing." },
  { id: "bypassPermissions", label: "Allow everything", hint: "No questions. Only for throwaway folders." },
];
export const EFFORTS = [
  { id: "", label: "Default" }, { id: "low", label: "Low", hint: "Fast and cheap." }, { id: "medium", label: "Medium" },
  { id: "high", label: "High" }, { id: "xhigh", label: "Very high" }, { id: "max", label: "Max", hint: "The slowest and the most expensive." },
];
// Taille à partir de laquelle Claude Code résume la conversation. 100 000 est son minimum.
export const CONTEXT_LIMITS = [0, 100_000, 150_000, 200_000, 400_000];

// Personnalisation d'un agent ou d'un projet : nom affiché, teinte (0 à 359), icône, consignes, personnage (agent), ambiance (projet).
const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
const known = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
export const cleanProfile = (o) => known({
  label: text(o.label, 40), instructions: text(o.instructions, 4000),
  color: /^([0-9]|[1-9][0-9]|[12][0-9]{2}|3[0-5][0-9])?$/.test(o.color) ? o.color : undefined,
  ...Object.fromEntries([["icon", 24], ["look", 60], ["mood", 24]].map(([k, max]) => [k, typeof o[k] === "string" && o[k].length <= max && /^[a-z0-9-]*$/.test(o[k]) ? o[k] : undefined])),
});
// Réglages qui changent la session elle-même : les autres s'appliquent sans redémarrer l'agent.
export const needsRestart = (patch) => Object.keys(patch).some((k) => !["budget", "role", "label", "color", "icon", "look"].includes(k));

// Ne garde que les réglages connus, avec des valeurs valides.
export function cleanOptions(o) {
  const pick = {
    ...cleanProfile(o),
    model: typeof o.model === "string" ? o.model : undefined,
    permissionMode: PERMISSION_MODES.some((m) => m.id === o.permissionMode) ? o.permissionMode : undefined,
    effort: EFFORTS.some((e) => e.id === o.effort) ? o.effort : undefined,
    autocompact: CONTEXT_LIMITS.includes(Number(o.autocompact)) && o.autocompact != null ? Number(o.autocompact) : undefined,
    budget: o.budget != null && Number(o.budget) >= 0 ? Number(o.budget) : undefined,
    role: typeof o.role === "string" ? o.role.slice(0, 200) : undefined,
    teams: o.teams === undefined ? undefined : !!o.teams,
    light: o.light === undefined ? undefined : !!o.light,
  };
  return known(pick);
}
export const overBudget = (a) => !!a?.budget && (a.cost || 0) >= a.budget;
// Profil léger : sans les serveurs MCP, plugins, skills et hooks de l'utilisateur, relus à chaque appel du modèle.
// Le dossier des pièces jointes est normalement autorisé dans ces réglages : on le redonne.
const LIGHT = () => ["--strict-mcp-config", "--setting-sources", "project,local", "--add-dir", store.ATTACHMENTS];
// Serveur MCP de cette version : remplace l'entrée « drah » de la config utilisateur dans les sessions hébergées.
const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "server.js");
// alwaysLoad : outils disponibles d'emblée, sans l'appel ToolSearch que chaque agent faisait en début de session.
const MCP_CONFIG = JSON.stringify({ mcpServers: { drah: { command: process.execPath, args: [SERVER], alwaysLoad: true } } });

const hostedPrompt = () => `You are an agent hosted by Drah Work: you run in the background, without a terminal. Nobody reads your output text directly.
- When you answer a message from the user, your final answer is passed on to them automatically: keep it short and concrete.
- Everything you write for people or teammates (answers, messages, tasks, notes, vote options) is in ${language()}, unless the user writes to you in another language.
- Your messages are displayed as markdown: a short first line, then a list or a table, one idea per line.
- To talk to a teammate, use drah_send. For a question whose answer you need right now, drah_ask: they answer even when busy.
- If you need a decision from the user, don't ask it in your final answer: drah_send(to="user", type="help", options=[…]) with 2 to 4 short answers, one of them recommended, then stop or move on with what doesn't depend on it.
- Nothing to add (thanks, got it)? Answer with a single emoji: it becomes a reaction under the message.
- Show instead of describing: a local page with drah_show, a file with drah_send(to="user", files=[path]).
- Never guess how another service behaves: ask its agent with drah_ask.
- A reversible technical choice that affects other agents: drah_vote. Product, money, security, deleting data: always the user.
- CI, a deployment, a long job: drah_later, then end your turn; never wait with sleep.
- Keep your tasks on the board up to date (drah_task): the user is watching you work.`;

// Consignes de l'utilisateur : celles du projet, communes à l'équipe, puis celles de l'agent.
function custom(r) {
  const p = r.project ? store.projectInfo(r.project).instructions : "";
  return [p && `The user's instructions for the whole project:
${p}`, r.instructions && `The user's instructions for you:
${r.instructions}`].filter(Boolean).map((t) => `\n\n${t}`).join("");
}

// Agent teams natifs : l'agent peut se faire aider par des coéquipiers Claude dans son propre dossier.
const TEAMS_PROMPT = `You can start a native Claude Code team (agent teams) for a broad task that splits into independent parts inside your folder (e.g. tests, UI, migration).
- Don't start one for a small task: each teammate costs a full session.
- Its members stay in your folder and don't talk to the Drah Work group: you are the one who writes to the other agents and keeps the tasks up to date.
- Close the team when the task is done.`;

// Consignes du dépôt : chaque outil a son fichier. On indique à l'agent celui des autres quand le sien manque.
const READS = { claude: ["CLAUDE.md"], codex: ["AGENTS.md", "CLAUDE.md"], antigravity: ["AGENTS.md", "GEMINI.md"], gemini: ["GEMINI.md", "AGENTS.md", "CLAUDE.md"] };
function repoRules(r) {
  const has = (f) => fs.existsSync(path.join(r.cwd, f)), mine = READS[r.engine || "claude"];
  const other = !mine.some(has) && ["CLAUDE.md", "AGENTS.md", "GEMINI.md"].find(has);
  return other ? `

This repository's instructions are in ${other}: read it before changing anything.` : "";
}

// Changement d'outil : ce que le nouveau doit savoir pour reprendre le poste. Le code en cours est déjà dans le dossier.
function handover(r) {
  const { from, since } = r.handover, line = (m) => `- ${m.from === "user" ? "the user" : m.from} → ${m.to.map((t) => (t === "user" ? "the user" : t)).join(", ")}: ${short(m.text, 280)}`;
  const talk = store.allMessages().filter((m) => store.isTalk(m) && (m.from === r.name || m.to.includes(r.name)) && (!since || Date.parse(m.ts) > since)).slice(-10);
  const tasks = r.project ? store.tasks(r.project).filter((t) => t.assignee === r.name && t.status !== "done").slice(0, 8) : [];
  const notes = r.project ? store.noteList(r.project).slice(0, 12).map((n) => n.key) : [];
  return [since ? `You are back at your desk: while you were away, ${engineOf(from).label} worked in this folder in your place.` : `You are taking over from ${engineOf(from).label} as ${r.name}. Continue the work, don't start it over.`,
    "First look at “git status” and “git diff”: the work in progress is in the folder.",
    tasks.length && `Your open tasks:
${tasks.map((t) => `- #${t.id} [${t.status}] ${t.title}`).join("\n")}`,
    notes.length && `Project notes and contracts, to read with drah_note when needed: ${notes.join(", ")}.`,
    talk.length && `Latest messages, already handled:
${talk.map(line).join("\n")}`].filter(Boolean).join("\n\n") + "\n\n---\n\n";
}

// Pannes courantes d'un outil : la cause, ce que l'utilisateur peut faire, et si c'est son compte ou l'outil lui-même qui bloque.
function explain(engine, text) {
  const e = engineOf(engine);
  if (engine === "gemini" && /no longer supported|IneligibleTier/i.test(text)) return { account: true, why: tr("Google no longer accepts Gemini CLI with a personal account. Switch me to **Gemini**, through Antigravity, in my settings: it's the same account.") };
  if (/is too old|trop ancien/.test(text)) return { account: true, why: text };
  if (/can't be read|est illisible/.test(text)) return { why: text };
  if (/ENOENT|not recognized|introuvable/i.test(text)) return { why: tr("{0} isn't installed on this computer. In a terminal: `{1}`", e.label, e.install) };
  if (/\b(authenticat\w*|login|log in|logged (in|out)|sign in|signed (in|out)|credentials?|unauthori[sz]ed|401)\b/i.test(text)) return { account: true, why: tr("{0} isn't connected to your account. In a terminal, run `{1}`, sign in, then write to me again.", e.label, e.login) };
  if (/(model|selection)[^.\n]{0,80}(not (recognized|found|available|supported)|invalid|unknown)|invalid model|unknown model/i.test(text)) return { why: tr("This model isn't available with your plan. Choose another one in my settings.") };
  return {};
}

const LEAD_PROMPT = (project) => `You are the team lead of the project “${project}” in Drah Work. You don't code: you split the work up, once.
When the user brings you a feature:
1. If you are missing something about a service, drah_ask its agent. Never guess.
2. Write the shared contract (endpoints, payloads, errors) with drah_note.
3. Create the tasks with drah_task add: one task = one agent = one testable result, contract=<key of the note>, and depends_on when a task waits for another. The contract travels with each task: no need to repeat it.
4. Don't write to the agents: each task is delivered to them on its own as soon as it is ready. End with a short summary (who does what), passed on to the user. Then stop.
Tasks unblock automatically: don't follow the progress, don't relay the “done” messages. You only step in again when someone asks you.
A human decision is needed: drah_send(to="user", type="help", options=[…]) in one or two sentences, with 2 to 4 short answers, one of them recommended.`;

const TOOL_VERBS = {
  Read: "Reads", Write: "Writes", Edit: "Edits", MultiEdit: "Edits", NotebookEdit: "Edits", Bash: "Runs", PowerShell: "Runs",
  Grep: "Searches", Glob: "Searches", WebFetch: "Reads the web", WebSearch: "Searches the web", Task: "Delegates", Agent: "Delegates",
  TodoWrite: "Plans", Skill: "Uses the skill",
};
const short = (s, n = 90) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n)}…` : s; };
const base = (p) => (p ? String(p).split(/[\\/]/).slice(-2).join("/") : "");

// Une ligne lisible pour chaque appel d'outil : « Modifie src/AuthController.java ».
export function describeTool(name, input = {}) {
  if (name.startsWith("mcp__drah__")) {
    const t = name.slice("mcp__drah__".length);
    if (t === "drah_send") return input.type === "react" ? tr("Reacts {0}", short(input.text, 8)) : String(input.to) === "user" ? tr("Writes to you") : tr("Writes to {0}", [].concat(input.to || []).map((n) => (n === "user" ? tr("you") : n)).join(", "));
    if (t === "drah_vote") return input.id ? tr("Votes") : tr("Asks for a vote: {0}", short(input.question, 60));
    if (t === "drah_show") return tr("Shows {0}", short(input.page, 60));
    if (t === "drah_later") return tr("Sets a reminder in {0} min", input.minutes);
    if (t === "drah_ask") return tr("Asks {0}", input.to);
    if (t === "drah_task") return input.action === "add" ? tr("Creates the task “{0}”", short(input.title, 50)) : input.action === "update" ? tr("Updates task #{0}", input.id) : tr("Looks at the board");
    if (t === "drah_note") return input.action === "set" ? tr("Writes the note {0}", input.key) : tr("Reads the notes");
    if (t === "drah_history") return tr("Rereads the conversation");
    return t.replace("drah_", "");
  }
  const verb = (TOOL_VERBS[name] && tr(TOOL_VERBS[name])) || name.replace(/^mcp__[^_]+__/, "");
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
    this.stopping = false; // arrêt demandé, processus pas encore terminé
    this.again = false; // relancer dès que le processus est terminé
    this.fresh = false; // repartir d'une session neuve au prochain démarrage
    this.context = 0; // tokens relus à chaque appel du modèle
    this.idleSince = 0;
    this.subs = new Map(); // sous-agents en cours : appel d'outil → nom affiché
    this.typing = null; // à qui il écrit en ce moment (« … » tant que le destinataire n'est pas connu)
    this.draft = null; // réponse à l'utilisateur en train de s'écrire
    this.args = null; // début des arguments d'un message en cours d'écriture
    this.swap = null; // changement de outil à appliquer dès que le processus en cours est terminé
  }

  get record() { return store.agent(this.name); }

  // Gemini et Codex : un processus par tour, sans flux d'entrée permanent.
  get turnMode() { return (this.record?.engine || "claude") !== "claude"; }

  emit(type, data = {}) { events.emit("agent", { type, agent: this.name, state: this.state, now: this.now, ...data }); }

  setState(state, now = this.now) {
    if (state === "idle" && this.state !== "idle") this.idleSince = Date.now();
    this.state = state;
    this.now = state === "idle" || state === "stopped" ? "" : now;
    if (store.exists(this.name)) store.upsertAgent(this.name, { runState: state, now: this.now, state: state === "busy" ? "busy" : "idle", stateSince: Date.now() });
    this.emit("state");
    if (state === "idle" && this.refresh && !this.turnMode) setImmediate(() => this.applyPrompt());
  }

  log(event) { const e = store.logActivity(this.name, event); this.emit("activity", { event: e }); return e; }

  start() {
    if (this.proc) { if (this.stopping) this.again = true; return; } // en cours d'arrêt : on relance ensuite
    if (this.turnMode) { if (this.state !== "busy") this.setState("idle"); setImmediate(() => flushQueue(this.name)); return; }
    this.applyFresh();
    const r = this.record;
    if (!r?.cwd || !fs.existsSync(r.cwd)) { this.log({ kind: "error", text: tr("Folder not found: {0}", r?.cwd) }); return; }
    const sessionId = r.sessionId || crypto.randomUUID();
    const promptFile = path.join(store.DIR, "runtime", `${this.name}.prompt.md`);
    fs.mkdirSync(path.dirname(promptFile), { recursive: true });
    const teams = !!r.teams && !r.lead;
    fs.writeFileSync(promptFile, `${hostedPrompt()}${r.lead ? `\n\n${LEAD_PROMPT(r.project)}` : teams ? `\n\n${TEAMS_PROMPT}` : ""}${repoRules(r)}${custom(r)}`);
    this.refresh = false;
    const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
      "--permission-mode", r.permissionMode || "auto", "--permission-prompt-tool", "mcp__drah__drah_permission",
      "--append-system-prompt-file", promptFile, "--name", this.name, "--mcp-config", MCP_CONFIG,
      "--allowedTools", "mcp__drah", // ses propres outils d'équipe ne demandent jamais d'autorisation
      ...(r.sessionId ? ["--resume", sessionId] : ["--session-id", sessionId]),
      ...(r.model ? ["--model", r.model] : []),
      ...(r.effort ? ["--effort", r.effort] : []),
      ...(r.autocompact ? ["--autocompact", String(r.autocompact)] : []),
      ...(teams ? ["--teammate-mode", "in-process"] : []),
      ...(r.lead || r.light ? LIGHT() : []),
      ...(r.lead ? ["--tools", "Read,Grep,Glob,ToolSearch"] : [])]; // le chef découpe : ni commandes ni modifications
    fs.mkdirSync(store.ATTACHMENTS, { recursive: true });
    store.upsertAgent(this.name, { sessionId, hosted: true, ...(r.sessionId ? {} : { sessionCost: 0 }) });
    this.setState("starting", tr("Starting…"));
    this.log({ kind: "system", text: r.sessionId ? tr("Resuming its session") : tr("Starting a new session") });
    const env = { ...process.env, DRAH_HOSTED: "1", DRAH_AGENT: this.name, ...(teams ? { CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: "1" } : {}) };
    delete env.DRAH_CHANNELS;
    if (!teams) delete env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS;
    const fake = process.env.DRAH_CLAUDE_BIN; // tests : faux Claude Code
    const proc = spawn(fake ? process.execPath : "claude", fake ? [fake, ...args] : args, { cwd: r.cwd, env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    this.proc = proc;
    this.stopping = false;
    proc.stdout.setEncoding("utf8"); // un accent peut être coupé entre deux paquets
    proc.stdout.on("data", (d) => this.onData(d));
    let err = "";
    proc.stderr.on("data", (d) => { err = (err + d).slice(-2000); });
    proc.stdin.on("error", () => { /* processus déjà terminé */ });
    const gone = (code) => {
      if (this.proc !== proc) return;
      const { stopping, again, pending } = this;
      this.quiet();
      Object.assign(this, { proc: null, buf: "", pending: [], sentToUser: false, stopping: false, again: false });
      if (code && err.trim()) this.log({ kind: "error", text: short(err, 400) });
      // Arrêt non demandé (ou redémarrage) en plein travail : les messages en cours ne sont pas perdus.
      if (pending.length && (!stopping || again || this.swap)) {
        store.markUnread(this.name, pending.map((m) => m.id));
        if (!again && !this.swap) this.log({ kind: "error", text: tr("Stopped unexpectedly (code {0}): the current message will be delivered again at the next start.", code) });
      }
      // Une session reprise qui n'existe plus : on repart sur une session neuve.
      const lost = /No conversation found|session.*not found/i.test(err) && store.exists(this.name);
      if (lost) store.upsertAgent(this.name, { sessionId: null });
      this.setState("stopped");
      if (this.applySwap()) return this.start();
      this.log({ kind: "system", text: tr("Paused") });
      if (again || lost) this.start();
      else if (stopping) flushQueue(this.name); // message arrivé pendant l'arrêt
    };
    proc.on("error", (e) => { this.log({ kind: "error", text: tr("Could not launch claude: {0}", e.message) }); if (!proc.pid) gone(null); });
    proc.on("exit", gone);
    // Le processus attend ses messages sur stdin : il est prêt dès son lancement.
    setTimeout(() => { if (this.proc !== proc) return; if (this.state === "starting") this.setState("idle"); flushQueue(this.name); }, 300);
  }

  onData(chunk) {
    this.buf += chunk;
    let i;
    while ((i = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, i);
      this.buf = this.buf.slice(i + 1);
      if (!line.trim()) continue;
      if (line.startsWith('{"type":"stream_event"')) { try { this.onPartial(line); } catch { /* morceau illisible : la réponse entière suit */ } continue; }
      let e;
      try { e = JSON.parse(line); } catch { continue; }
      try { for (const ev of this.parse ? this.parse(e) : [e]) this.onEvent(ev); } catch (err) { this.log({ kind: "error", text: tr("Unreadable event: {0}", err.message) }); }
    }
  }

  // Flux partiel : montre qu'un agent écrit, et sa réponse pendant qu'elle s'écrit. Des centaines de lignes par tour :
  // seules celles qui servent sont analysées.
  onPartial(line) {
    const kind = /"event":\{"type":"(\w+)"/.exec(line.slice(0, 160))?.[1];
    if (kind === "content_block_start") {
      const e = JSON.parse(line), b = e.event.content_block;
      if (e.parent_tool_use_id) return; // un sous-agent ne parle pas à l'équipe
      this.args = b.type === "tool_use" && /^mcp__drah__drah_(send|ask)$/.test(b.name) ? "" : null;
      const reply = b.type === "text" && !this.sentToUser && this.pending.some((p) => p.fromUser);
      this.setDraft(reply ? "" : null);
      this.setTyping(reply ? "user" : this.args === "" ? "…" : null);
    } else if (kind === "content_block_delta" && (this.draft !== null || this.args !== null)) {
      const e = JSON.parse(line), d = e.event.delta;
      if (e.parent_tool_use_id) return;
      if (this.draft !== null && d.type === "text_delta") this.setDraft(this.draft + d.text);
      if (this.args !== null && d.type === "input_json_delta") {
        this.args += d.partial_json;
        const to = /"to":\s*(?:"([^"]*)"|\[([^\]]*)\])/.exec(this.args);
        if (to || this.args.length > 2000) { this.args = null; if (to) this.setTyping(to[1] ?? to[2].replace(/["\s]/g, "")); }
      }
    }
  }

  setTyping(to) { if (to !== this.typing) { this.typing = to; this.emit("state"); } }

  // Dix envois par seconde au plus : assez pour suivre l'écriture, sans noyer l'interface.
  setDraft(text) {
    const had = this.draft !== null;
    this.draft = text;
    if (text === null) { clearTimeout(this.draftTimer); this.draftTimer = null; if (had) this.emit("draft", { text: null }); return; }
    this.draftTimer ??= setTimeout(() => { this.draftTimer = null; if (this.draft) this.emit("draft", { text: this.draft }); }, 100);
  }

  quiet() { this.args = null; this.setDraft(null); this.setTyping(null); }

  onEvent(e) {
    if (e.type === "system" && e.subtype === "init") {
      if (e.session_id) store.upsertAgent(this.name, { sessionId: e.session_id, modelUsed: e.model });
      return;
    }
    if (e.type === "rate_limit_event") return usage.note(this.record?.engine || "claude", e.rate_limit_info);
    if (e.type === "partial") { // outils à un processus par tour : leur réponse à l'utilisateur se lit aussi pendant qu'elle s'écrit
      if (!this.sentToUser && this.pending.some((p) => p.fromUser)) { this.setDraft(e.text); this.setTyping("user"); }
      return;
    }
    if (e.type === "assistant") {
      const u = !e.parent_tool_use_id && e.message?.usage; // les sous-agents ont leur propre contexte
      if (u) this.context = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0);
      // Un sous-agent travaille dans la même session : ses actions portent son nom, pas celui de l'agent.
      const sub = e.parent_tool_use_id && (this.subs.get(e.parent_tool_use_id) || "sous-agent");
      for (const c of e.message?.content || []) {
        if (c.type === "thinking") { if (this.state === "busy") { this.now = tr("Thinking…"); this.emit("state"); } }
        else if (c.type === "text" && c.text.trim()) this.log({ kind: "say", text: c.text, ...(sub ? { sub } : {}) });
        else if (c.type === "tool_use") {
          if (this.turnMode) this.quiet(); // ce n'était pas la réponse finale
          const summary = describeTool(c.name, c.input);
          if (c.name === "mcp__drah__drah_send" && c.input?.type !== "react" && [].concat(c.input?.to || []).includes("user")) this.sentToUser = true;
          if (c.name === "Task" || c.name === "Agent") this.subs.set(c.id, short(c.input?.description || c.input?.subagent_type || "sous-agent", 40));
          this.now = sub ? `${sub} : ${summary}` : summary;
          this.log({ kind: "tool", tool: c.name, summary, input: c.input, id: c.id, ...(sub ? { sub } : {}) });
          store.upsertAgent(this.name, { now: this.now, ...(this.context ? { context: this.context } : {}) });
          this.emit("state");
        }
      }
      return;
    }
    if (e.type === "user") {
      const sub = e.parent_tool_use_id && (this.subs.get(e.parent_tool_use_id) || "sous-agent");
      for (const c of e.message?.content || []) {
        if (c.type !== "tool_result") continue;
        const text = Array.isArray(c.content) ? c.content.map((x) => x.text || "").join("\n") : String(c.content ?? "");
        this.log({ kind: "tool_result", id: c.tool_use_id, ok: !c.is_error, text: short(text, 600), ...(sub ? { sub } : {}) });
      }
      if (!sub) this.setTyping(null); // son message est parti
      return;
    }
    if (e.type === "result") {
      // total_cost_usd est cumulé depuis le début de la session, reprises comprises : on ne compte que la différence.
      const total = Number(e.total_cost_usd) || 0;
      const rec = this.record;
      const seen = rec?.sessionCost; // absent : agent d'avant ce suivi, son ancien total additionnait des cumuls
      const cost = seen === undefined || total < seen ? total : total - seen;
      if (rec) store.upsertAgent(this.name, { cost: (seen === undefined ? 0 : rec.cost || 0) + cost, sessionCost: total, turns: (rec.turns || 0) + 1, ...(this.context ? { context: this.context } : {}) });
      this.log({ kind: "turn", cost, ms: e.duration_ms, ok: !e.is_error, text: short(e.result, 300) });
      if (usage.isLimit(e.result, !!e.is_error)) return this.limited(e.result);
      if (!e.is_error) usage.answered(rec?.engine || "claude");
      // Réponse à l'utilisateur : son texte final est publié dans la conversation, sauf s'il lui a déjà écrit.
      const fromUser = this.pending.find((p) => p.fromUser);
      const answer = !this.sentToUser && !e.is_error && e.result?.trim();
      if (e.is_error) this.failed(e.result);
      else if (fromUser && answer) {
        // Un émoji seul n'est pas un message : il devient une réaction sous la demande.
        if (store.isEmoji(answer)) store.react({ from: this.name, on: fromUser.id, emoji: answer });
        else store.send({ from: this.name, to: ["user"], text: answer, type: "answer", project: rec?.project || null, reply_to: fromUser.id });
      }
      this.pending = [];
      this.sentToUser = false;
      this.quiet();
      this.setState("idle");
      const now = this.record;
      if (overBudget(now) && !overBudget(rec)) store.send({ from: this.name, to: ["user"], type: "help", project: now.project || null,
        text: tr("Budget reached: ${0} of ${1}. I won't handle any more messages until you raise it in my settings.", now.cost.toFixed(2), now.budget) });
    }
  }

  // Abonnement épuisé : les messages de ce tour attendent la reprise. Rien n'est perdu ni publié.
  limited(text) {
    const l = usage.hit(this.record, text);
    store.markUnread(this.name, this.pending.map((m) => m.id));
    this.pending = [];
    this.sentToUser = false;
    this.quiet();
    this.log({ kind: "system", text: tr("{0} plan limit reached, back {1}", engineOf(l.engine).name, when(l.until)) });
    this.setState("idle");
  }

  // Un tour raté se voit dans la discussion : l'utilisateur ne doit pas attendre une réponse qui ne viendra pas.
  failed(text) {
    if (this.killed || !this.pending.length) return; // interrompu par l'utilisateur
    const ask = this.pending.find((p) => p.fromUser), r = this.record, engine = r?.engine || "claude", { why, account } = explain(engine, String(text || "")), detail = short(text, 240);
    if (account) usage.answered(engine, why);
    if (ask && this.sentToUser) return;
    store.send({ from: this.name, to: ["user"], type: "bug", down: engine, project: r?.project || null, reply_to: ask?.id ?? null,
      text: why || `${ask ? tr("I couldn't answer.") : tr("I stopped without finishing the work I had in progress.")}${detail ? `\n\n\`${detail.replace(/`/g, "'")}\`` : ""}` });
  }

  // Applique le changement de outil demandé. Rend vrai s'il y en avait un.
  applySwap() {
    const fn = this.swap;
    if (!fn) return false;
    this.swap = null;
    this.context = 0;
    fn();
    return true;
  }

  write(obj) { if (this.proc?.stdin.writable) this.proc.stdin.write(JSON.stringify(obj) + "\n"); }

  // Transmet des messages : même en plein travail, Claude Code les intègre au tour en cours.
  deliver(msgs) {
    const r = this.record;
    const text = `${r?.handover ? handover(r) : ""}${store.formatDelivery(this.name, msgs)}`;
    if (r?.handover) store.upsertAgent(this.name, { handover: null });
    this.killed = false;
    const files = [...new Set(msgs.flatMap((m) => m.files || []))];
    this.pending.push(...msgs.map((m) => ({ id: m.id, fromUser: m.from === "user" && store.isTalk(m) })));
    if (this.turnMode) return this.runTurn(msgs, text, files);
    this.write({ type: "user", message: { role: "user", content: [{ type: "text", text: `[Drah Work] ${text}${files.length ? `

Attached files to open with Read: ${files.join(", ")}` : ""}` }] } });
    store.markRead(this.name, msgs.map((m) => m.id));
    this.log({ kind: "inbox", from: [...new Set(msgs.map((m) => m.from))], text: short(msgs.map((m) => m.text).join(" · "), 300) });
    this.setState("busy", tr("Reading its messages…"));
  }

  // Un tour Gemini/Codex : le prompt système n'existe pas côté CLI, il est donc joint au premier message de la session.
  runTurn(msgs, text, files) {
    this.applyFresh();
    const r = this.record;
    store.markRead(this.name, msgs.map((m) => m.id));
    this.log({ kind: "inbox", from: [...new Set(msgs.map((m) => m.from))], text: short(msgs.map((m) => m.text).join(" · "), 300) });
    if (!r?.cwd || !fs.existsSync(r.cwd)) { this.log({ kind: "error", text: tr("Folder not found: {0}", r?.cwd) }); this.pending = []; return; }
    const intro = r.sessionId && !this.refresh ? "" : `${hostedPrompt()}${r.lead ? `\n\n${LEAD_PROMPT(r.project)}` : ""}${repoRules(r)}${custom(r)}\n\n`;
    this.refresh = false;
    const prompt = `${intro}[Drah Work] ${text}${files.length ? `

Attached files to read: ${files.join(", ")}` : ""}`;
    const env = { DRAH_HOSTED: "1", DRAH_AGENT: this.name, ...(process.env.DRAH_DIR ? { DRAH_DIR: process.env.DRAH_DIR } : {}), ...(process.env.DRAH_PORT ? { DRAH_PORT: process.env.DRAH_PORT } : {}) };
    let run;
    try {
      run = turnCommand(r.engine, { cwd: r.cwd, server: SERVER, env, model: r.model, mode: r.permissionMode || "auto", resume: r.sessionId, files, prompt, dir: path.join(store.DIR, "runtime"), attachments: store.ATTACHMENTS });
    } catch (e) { // outil trop ancien, réglage du projet illisible
      this.log({ kind: "error", text: e.message });
      this.failed(e.message);
      this.pending = [];
      return;
    }
    const { cmd, args, shell, input } = run;
    this.parse = createParser(r.engine);
    this.setState("busy", tr("Reading its messages…"));
    const proc = spawn(cmd, args, { cwd: r.cwd, env: { ...process.env, ...env }, shell, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    this.proc = proc;
    let err = "";
    proc.stdout.setEncoding("utf8");
    proc.stdout.on("data", (d) => this.onData(d));
    proc.stderr.on("data", (d) => { err = (err + d).slice(-2000); });
    proc.stdin.on("error", () => { /* processus déjà terminé */ });
    proc.stdin.end(input);
    let over = false;
    const gone = (code) => {
      if (over) return;
      over = true;
      if (this.buf.trim()) this.onData("\n"); // dernière ligne sans retour
      this.proc = null;
      this.buf = "";
      this.parse = null;
      for (const l of err.split("\n")) if (/denied|not allowed|requires? (approval|permission)/i.test(l)) this.log({ kind: "error", text: tr("Action denied: {0}", short(l, 300)) });
      if (this.state === "busy") { // fin sans résultat : authentification refusée, interruption, plantage…
        const why = err.trim() || tr("{0} stopped without answering (code {1})", engineOf(r.engine).label, code);
        const lost = r.sessionId && !this.killed && /(conversation|session|thread|rollout)[^\n]{0,80}not found|no (conversation|session|thread|rollout)[^\n]{0,40}found/i.test(why);
        if (this.swap || this.again || lost) store.markUnread(this.name, this.pending.map((m) => m.id)); // repris par le nouveau outil, ou dans une session neuve
        if (lost) store.upsertAgent(this.name, { sessionId: null });
        else if (!this.killed && usage.isLimit(why)) this.limited(why);
        else if (!this.killed) { this.log({ kind: "error", text: short(why, 400) }); this.failed(why); }
        this.pending = [];
        this.sentToUser = false;
        this.quiet();
        this.setState("idle");
      }
      const pause = this.stopping && !this.again;
      this.stopping = this.again = false;
      if (this.applySwap()) { this.setState("stopped"); return this.start(); }
      if (pause) this.setState("stopped"); else flushQueue(this.name);
    };
    proc.on("error", (e) => { err += `\n${e.code || ""} ${e.message}`; if (!proc.pid) gone(null); });
    proc.on("close", gone); // les dernières lignes peuvent arriver après la fin du processus
    proc.on("exit", (code) => setTimeout(() => gone(code), 1500).unref()); // un programme qu'il a laissé tourner garde parfois la sortie ouverte
  }

  interrupt() {
    if (!this.proc) return;
    this.killed = true;
    if (this.turnMode) { this.log({ kind: "system", text: tr("Interrupted by the user") }); this.proc.kill(); return; }
    this.write({ type: "control_request", request_id: crypto.randomUUID(), request: { subtype: "interrupt" } });
    this.log({ kind: "system", text: tr("Interrupted by the user") });
  }

  stop() {
    if (this.turnMode) { // sans tour en cours, il n'y a rien à tuer : seul l'état change
      if (!this.proc) return void (this.state !== "stopped" && this.setState("stopped"));
      this.killed = this.stopping = true;
      this.again = false;
      this.proc.kill();
      return;
    }
    if (!this.proc) return;
    const p = this.proc;
    this.stopping = true;
    this.again = false; // une pause demandée pendant un redémarrage l'annule
    p.stdin.end();
    setTimeout(() => { if (p.exitCode === null) p.kill(); }, 4000).unref();
  }

  // Vide la conversation : le contexte repart de zéro, les tâches, contrats et messages du projet restent.
  newSession() {
    this.fresh = true;
    if (!this.proc) this.applyFresh();
    else if (!this.turnMode) this.restart();
  }

  applyFresh() {
    if (!this.fresh) return;
    this.fresh = false;
    this.context = 0;
    store.upsertAgent(this.name, { sessionId: null, context: 0 });
    this.log({ kind: "system", text: tr("Conversation cleared: new session") });
  }

  // Consignes modifiées : prises en compte tout de suite au repos, à la fin du tour sinon. Un travail en cours n'est jamais coupé.
  applyPrompt() {
    this.refresh = true;
    if (!this.turnMode && this.proc && this.state === "idle" && !this.stopping) this.restart();
  }

  // Relance dès que l'ancien processus est vraiment terminé (il peut mettre plusieurs secondes).
  restart() {
    if (!this.proc) return this.start();
    this.stop();
    this.again = true;
  }
}

const hosted = new Map();
export const get = (name) => { if (!hosted.has(name)) hosted.set(name, new Hosted(name)); return hosted.get(name); };

export function liveState(name) {
  const h = hosted.get(name);
  return h ? { runState: h.state, now: h.now, typing: h.typing, draft: h.draft } : { runState: "stopped", now: "", typing: null, draft: null };
}

// Lancer un agent depuis l'interface : un dossier suffit.
export function launch({ cwd, project, role = "", engine = "claude", teams = false, light = false, start = true, ...options }) {
  const name = store.registerFolder(cwd);
  const r = store.agent(name);
  const { model = "", permissionMode = "auto", effort = "", autocompact = 0, budget = 0 } = cleanOptions(options);
  store.upsertAgent(name, {
    effort, autocompact, budget,
    hosted: true, teams: !!teams && engine === "claude", light: !!light && engine === "claude", engine: ENGINES.some((e) => e.id === engine) ? engine : "claude", model, permissionMode, stack: r.stack || detectStack(r.cwd),
    role: role || r.role || detectRole(r.cwd), skills: projectSkills(r.cwd),
  });
  if (project) store.joinProject(project, r.cwd);
  if (start) get(name).start();
  return name;
}

// Change l'outil d'un agent. Chaque outil garde sa conversation : l'agent la retrouve s'il y revient.
// relay : passage dicté par une limite d'abonnement, à défaire quand elle est levée.
export function setEngine(name, engine, { relay = false } = {}) {
  const r = store.agent(name), from = r?.engine || "claude", h = get(name);
  if (!r?.hosted || r.remote) throw new Error(tr("This agent doesn't run in Drah Work on this machine."));
  if (!ENGINES.some((e) => e.id === engine)) throw new Error(tr("Unknown tool."));
  if (from === engine) { if (h.swap) { h.swap = null; h.again = true; } return; } // changement annulé avant d'être appliqué
  const apply = () => {
    const now = store.card(name), kept = { ...now.kept }, old = kept[engine];
    kept[from] = { sessionId: now.sessionId || null, sessionCost: now.sessionCost ?? 0, model: now.model || "", effort: now.effort || "", at: Date.now() };
    delete kept[engine];
    store.upsertAgent(name, { engine, kept, model: old?.model || "", effort: old?.effort || "", sessionId: old?.sessionId || null, sessionCost: old?.sessionCost ?? 0, modelUsed: "", context: 0,
      handover: { from, since: old?.at || null }, relayFrom: relay ? from : null });
    h.log({ kind: "system", text: tr("Switches to {0}", engineOf(engine).name) });
  };
  h.swap = apply;
  if (h.proc) h.stop();
  else { h.applySwap(); h.start(); }
}

// Autres abonnements utilisables tout de suite sur cet ordinateur.
export const otherEngines = (engine) => ENGINES.filter((e) => e.id !== engine && installed(e.id) && !usage.refused(e.id) && !usage.limitOf({ engine: e.id }));

// Abonnements : part utilisée, limites atteintes (avec les agents qui attendent) et agents à remettre sur leur outil d'origine.
export function subscriptions(all = store.agents()) {
  const u = usage.state(), local = all.filter((a) => a.hosted && !a.remote), back = {};
  for (const a of local) if (a.relayFrom && !u.limits.some((l) => l.engine === a.relayFrom)) (back[a.relayFrom] ??= []).push(a.name);
  const limits = u.limits.map((l) => { const mine = local.filter((a) => usage.limitOf(a) === l); return { ...l, agents: mine.map((a) => a.name), waiting: mine.filter((a) => store.shouldWake(store.unread(a.name), a.name)).map((a) => a.name), others: otherEngines(l.engine).map((e) => e.id) }; });
  return { plans: u.plans, refused: u.refused, limits, back: Object.entries(back).map(([engine, agents]) => ({ engine, agents })) };
}

// Ce que l'utilisateur décide face à une limite, dans l'interface ou sur Telegram.
export function limitAction({ engine, scope = "", action, to }) {
  const sub = subscriptions(), l = sub.limits.find((x) => x.engine === engine && x.scope === scope), back = sub.back.find((x) => x.engine === engine)?.agents || [];
  if (action === "wait") return usage.seen(engine, scope);
  if (action === "retry") return usage.lift(engine, scope);
  if (action === "stay") { for (const n of back) store.upsertAgent(n, { relayFrom: null }); return; }
  if (action === "back") { for (const n of back) setEngine(n, engine); return; }
  if (action !== "switch") throw new Error(tr("Unknown action."));
  if (!l) throw new Error(tr("This limit has already been lifted."));
  if (!l.others.includes(to)) throw new Error(tr("This tool can't be used on this computer."));
  for (const n of l.waiting.length ? l.waiting : l.agents) setEngine(n, to, { relay: true });
  usage.seen(engine, scope);
}

// Chef d'équipe d'un projet : agent hébergé dans un dossier de travail à lui, sur Opus, qui ne code pas.
export function ensureLead(project) {
  const p = store.slug(project);
  const existing = store.agents().find((a) => a.lead && a.project === p);
  if (existing) return existing.name;
  const dir = path.join(store.LEADS, p);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "README.md"), `# Team lead of the project ${p}

Working folder of the Drah Work team lead. It organizes, it doesn't code.
`);
  const name = store.registerFolder(dir, tr("lead-{0}", p)), other = installed("claude") ? null : otherEngines("claude")[0]?.id; // sans Claude sur cet ordinateur, le chef prend un autre abonnement
  store.upsertAgent(name, { hosted: true, lead: true, ...(other ? { engine: other, model: "" } : { model: store.settings().leadModel }), permissionMode: "auto", stack: tr("Team lead"),
    role: tr("Splits problems into tasks, hands out the work and follows the project {0}", p) });
  store.joinProject(p, dir);
  return name;
}

// Questions /btw en cours : asker → agents dont il attend la réponse (rendue par drah_ask, pas livrée en plus).
export const awaiting = new Map();

// Livraison : chaque message adressé à un agent hébergé lui est transmis ; un agent en pause est relancé.
const waitingStart = new Set();
let closing = false;
export function flushQueue(only) {
  if (closing) return;
  for (const a of store.agents().filter((x) => x.hosted && (!only || x.name === only))) {
    const msgs = store.unread(a.name).filter((m) => !awaiting.get(a.name)?.has(m.from));
    if (!msgs.length) continue;
    if (overBudget(a) || usage.limitOf(a)) continue; // ses messages l'attendent, l'utilisateur est prévenu
    const h = get(a.name);
    // Rien d'urgent : on ne relance pas un tour pour un « done » ou une info, ils partiront avec le prochain message urgent.
    if (!store.shouldWake(msgs, a.name)) continue;
    if (h.turnMode) { if (h.state !== "busy" && !h.proc) h.deliver(msgs); continue; }
    if (!h.proc) {
      if (!waitingStart.has(a.name)) { waitingStart.add(a.name); h.start(); setTimeout(() => waitingStart.delete(a.name), 5000).unref(); }
      continue;
    }
    if (h.state === "starting" || h.stopping) continue;
    h.deliver(msgs);
  }
}

// Pause automatique (réglage) : libère la mémoire des agents inactifs, relancés au prochain message.
export function pauseIdle(now = Date.now()) {
  const min = store.settings().idleMinutes;
  if (!min) return;
  for (const h of hosted.values()) {
    if (!h.proc || h.turnMode || h.stopping || h.state !== "idle" || now - h.idleSince < min * 60_000) continue;
    h.log({ kind: "system", text: tr("Idle for {0} min: paused", min) });
    h.stop();
  }
}

export function startDelivery() {
  let offset = store.readFrom(0).offset;
  changes.on("change", () => {
    try {
      const r = store.readFrom(offset);
      offset = r.offset;
      if (r.msgs.length) flushQueue();
    } catch { /* journal momentanément illisible */ }
  });
  watch();
  usage.events.on("lifted", () => setImmediate(flushQueue)); // abonnement de nouveau disponible : le travail reprend tout seul
  setInterval(() => { usage.tick(); pauseIdle(); }, 30_000).unref();
  flushQueue(); // messages arrivés pendant que le hub était arrêté
}

export function stopAll() { closing = true; for (const h of hosted.values()) h.stop(); }
