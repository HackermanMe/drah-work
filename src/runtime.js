// Superviseur des agents hébergés : chaque agent est un vrai Claude Code (`claude -p` en streaming JSON)
// lancé dans son dossier. Drah Work lui transmet les messages, publie son activité en direct, l'interrompt,
// le met en pause / le reprend (--resume), et répond aux questions « /btw » via une copie de session (--fork-session).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { aside } from "./aside.js";
import * as store from "./store.js";
import * as approvals from "./approvals.js";
import * as copies from "./copies.js";
import { killTree } from "./home.js";
import { watch, changes } from "./watch.js";
import { detectStack, detectRole, projectSkills } from "./detect.js";
import { allEngines, claudeSetup, engineOf, gitBash, installed, isEngine, pickOf, resolveBin, turnCommand, createParser } from "./engines.js";
import { converse } from "./acp.js";
import * as models from "./models.js";
import * as usage from "./usage.js";
import { rules } from "./teamwork.js";
import * as later from "./later.js";
import { tr, trn, when } from "./i18n.js";

export { engineOf };

export const events = new EventEmitter();
events.setMaxListeners(100);

export const PERMISSION_MODES = [
  { id: "auto", label: "Auto", hint: "Claude Code lets safe actions through and blocks dangerous ones." },
  { id: "acceptEdits", label: "Auto-edit", hint: "File changes go through, everything else asks you." },
  { id: "default", label: "Ask me", hint: "Every sensitive action waits for your approval, here or on Telegram." },
  { id: "plan", label: "Read only", hint: "Reads and plans, changes nothing." },
  { id: "bypassPermissions", label: "Allow everything", hint: "No questions. Only for throwaway folders." },
];
// Chaque outil donne ses propres niveaux d'effort, modèle par modèle (models.js) : ici, seule la forme est vérifiée.
export const cleanEffort = (v) => (typeof v === "string" && /^[a-z]{0,12}$/.test(v) ? v : undefined);
// Taille à partir de laquelle la conversation est résumée. Elle est relue en entier à chaque étape : sans limite, un agent finit par relire
// 300 000 tokens pour chaque commande qu'il lance. 100 000 est le minimum de Claude Code ; 0 : automatique.
// Plus bas que 150 000 coûte plus cher : chaque résumé réécrit une centaine de milliers de tokens (mesuré sur de vraies sessions).
export const CONTEXT_LIMITS = [0, 100_000, 150_000, 200_000, 400_000, 1_000_000];
export const AUTO_CONTEXT = 150_000;
const limitOfContext = (r) => r.autocompact || AUTO_CONTEXT;
// Ce qu'une conversation peut garder d'une tâche à l'autre, au-delà de son point de départ : moins que ce que coûterait d'en ouvrir une neuve.
const SPARE = 30_000;
const RESUME_MS = Number(process.env.DRAH_RESUME_MS) || 6000; // laissé à Claude Code pour reprendre quand son dernier sous-agent a fini
const STALL_MS = Number(process.env.DRAH_STALL_MS) || 30_000;

// Personnalisation d'un agent ou d'un projet : nom affiché, teinte (0 à 359), icône, consignes, personnage (agent), ambiance (projet).
const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : undefined);
const known = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
export const cleanProfile = (o) => known({
  label: text(o.label, 40), instructions: text(o.instructions, 4000),
  color: /^([0-9]|[1-9][0-9]|[12][0-9]{2}|3[0-5][0-9])?$/.test(o.color) ? o.color : undefined,
  ...Object.fromEntries([["icon", 24], ["look", 60], ["mood", 24]].map(([k, max]) => [k, typeof o[k] === "string" && o[k].length <= max && /^[a-z0-9-]*$/.test(o[k]) ? o[k] : undefined])),
});
// Réglages qui changent la session elle-même : les autres s'appliquent sans redémarrer l'agent.
export const needsRestart = (patch) => Object.keys(patch).some((k) => !["budget", "role", "job", "label", "color", "icon", "look", "verify"].includes(k));

// Ne garde que les réglages connus, avec des valeurs valides.
export function cleanOptions(o) {
  const pick = {
    ...cleanProfile(o),
    model: typeof o.model === "string" ? o.model : undefined,
    permissionMode: PERMISSION_MODES.some((m) => m.id === o.permissionMode) ? o.permissionMode : undefined,
    effort: cleanEffort(o.effort),
    autocompact: CONTEXT_LIMITS.includes(Number(o.autocompact)) && o.autocompact != null ? Number(o.autocompact) : undefined,
    budget: o.budget != null && Number(o.budget) >= 0 ? Number(o.budget) : undefined,
    role: typeof o.role === "string" ? o.role.slice(0, 200) : undefined,
    job: /^[a-z]{0,20}$/.test(o.job) ? o.job : undefined, // métier choisi dans la liste : il décide de son moment dans une tâche à plusieurs
    verify: typeof o.verify === "string" ? o.verify.replace(/\s+/g, " ").trim().slice(0, 200) : undefined, // commande lancée avant qu'une fiche ne se ferme
    teams: o.teams === undefined ? undefined : !!o.teams,
    light: o.light === undefined ? undefined : !!o.light,
  };
  return known(pick);
}
export const overBudget = (a) => !!a?.budget && (a.cost || 0) >= a.budget;
// Profil léger : sans les serveurs MCP, plugins, skills et hooks de l'utilisateur, relus à chaque appel du modèle.
// Le dossier des pièces jointes est normalement autorisé dans ces réglages : on le redonne.
// Ni les skills et workflows livrés avec Claude Code, ni un deuxième terminal quand il a déjà Bash : un tiers de ce qu'il relisait pour rien.
const lightEnv = () => ({ CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: "1", CLAUDE_CODE_DISABLE_WORKFLOWS: "1", ...(gitBash() ? { CLAUDE_CODE_USE_POWERSHELL_TOOL: "0" } : {}) });
// Sans objet ici, quel que soit le profil : ses questions, ses rappels et ses coéquipiers passent par Drah Work, et personne ne regarde son terminal.
const NOT_HERE = ["AskUserQuestion", "ScheduleWakeup", "ReportFindings"];
const LIGHT = ["--strict-mcp-config", "--setting-sources", "project,local", "--add-dir", store.ATTACHMENTS];
// Serveur MCP de cette version : remplace l'entrée « drah » de la config utilisateur dans les sessions hébergées.
const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "server.js");
// alwaysLoad : outils disponibles d'emblée, sans l'appel ToolSearch que chaque agent faisait en début de session.
const MCP_CONFIG = JSON.stringify({ mcpServers: { drah: { command: process.execPath, args: [SERVER], alwaysLoad: true } } });

const hostedPrompt = (r) => `You are an agent hosted by Drah Work, one member of a professional software team. You run in the background, without a terminal. Messages arrive as turns starting with "[Drah Work]", even while you work.
- Answering the user: your final text is passed on to them automatically. The result first, short and concrete: what changed, how to check it, what remains. No account of your steps.
- After a teammate's message: nobody reads your final text, unless the message says otherwise. One word is enough; drah_send only if they need something from you to go on.
- Nothing to add for the user? A single emoji as your final text becomes a reaction under their message.
- Show instead of describing: a local page with drah_show, a file with drah_send(to="user", files=[path]).
- CI, a deployment, a long job: drah_later, then end your turn; never wait with sleep.${r.verify ? `
- Closing a card runs \`${r.verify}\` in your folder. Don't run it yourself just before: if it fails, you get the end of its output.` : ""}${r.project && store.projectInfo(r.project).strict ? `
- This project is demanding: a card that changes code closes only with tests that fail without the change. For code that serves or stores (not a page's own code), it also needs a test for: 20 calls at the same time on shared data, the same action sent twice, input that can't be parsed or is null, another service down or never answering. Make the code hold, name these tests in \`cases\`. A test removed or skipped blocks the card.
- A change on screen needs \`pages\` the first time you close, server still running: they are opened on a phone and a computer, light and dark, measured (overflow, contrast, labels, errors, touch, data that can't be loaded) and shown to you and the user. So no screenshot or measure of your own before. It also runs your tests without the change: don't do it yourself. The project's own components, colors and habits win over yours; a picture given by the user wins over everything: reproduce it faithfully. Handle the empty, loading, error and very long cases.` : ""}${r.project && store.projectInfo(r.project).branches ? `
- Once a card is closed, Drah Work puts its changes in their own git branch. So don't commit unless asked, and don't report that nothing is committed.` : ""}

${rules(true)}`;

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

// Un agent de plus dans un dossier déjà occupé : il travaille dans sa copie.
const copyRules = (r) => (copies.shares(r) ? `

Teammates work in git copies of this folder: their finished work lands here while you work. Leave it as it is.` : r.copyOf ? `

You work in your own git copy of the folder ${r.copyOf.path}${r.copyOf.name ? `, where ${r.copyOf.name} works` : ""}. Drah Work carries your files back there when your card is done, or at the end of a turn without a card, and brings you the others' finished work when you start a card and just before you close it. So don't commit, push, stash or change branches, and never write in the original folder. Files ignored by git aren't here: install the dependencies if you need them, ask the user for a missing secret, and run servers on a free port.` : "");

// Consignes du dépôt : chaque outil a son fichier. On indique à l'agent celui des autres quand le sien manque.
const BOTH = ["AGENTS.md", "CLAUDE.md"], READS = { claude: ["CLAUDE.md"], codex: BOTH, antigravity: ["AGENTS.md", "GEMINI.md"], gemini: ["GEMINI.md", ...BOTH], copilot: ["GEMINI.md", ...BOTH], cursor: BOTH, opencode: BOTH };
function repoRules(r) {
  const has = (f) => fs.existsSync(path.join(r.cwd, f)), mine = READS[r.engine || "claude"] || ["AGENTS.md"];
  const other = !mine.some(has) && ["CLAUDE.md", "AGENTS.md", "GEMINI.md"].find(has);
  return other ? `

This repository's instructions are in ${other}: read it before changing anything.` : "";
}

// Au début d'une conversation : ce que les agents de ce dossier ont appris en y travaillant. Quelques lignes au lieu de tout redécouvrir.
const knowledge = (r) => {
  const known = store.notebook(r);
  return known ? `What you know of this folder, learned by working in it (your notebook; if a line is wrong, fix it with drah_profile):
${known}

---

` : "";
};

// Changement d'outil, ou conversation neuve : ce qu'il faut savoir pour reprendre le poste. Le code en cours est déjà dans le dossier.
function handover(r) {
  const { from, since, long, next, lost } = r.handover, line = (m) => `- ${m.from === "user" ? "the user" : m.from} → ${m.to.map((t) => (t === "user" ? "the user" : t)).join(", ")}: ${short(m.text, 280)}`;
  // Nouvelle tâche sans rapport : seul ce que l'utilisateur lui a dit récemment peut encore servir.
  if (next) {
    const said = store.allMessages().filter((m) => store.isTalk(m) && !m.fun && !m.about && !m.auto && (m.from === r.name ? m.to.includes("user") : m.from === "user" && m.to.includes(r.name)) && Date.now() - Date.parse(m.ts) < 864e5).slice(-4);
    return `This is a new task, in a new conversation. You are still ${r.name}. Work from earlier tasks may still be uncommitted in the folder: leave it as it is.${said.length ? `
Your latest exchanges with the user, already handled:
${said.map(line).join("\n")}` : ""}\n\n---\n\n`;
  }
  const talk = store.allMessages().filter((m) => store.isTalk(m) && !m.fun && store.passed(m) && (m.from === r.name || m.to.includes(r.name)) && (!since || Date.parse(m.ts) > since)).slice(-10);
  const tasks = r.project ? store.tasks(r.project).filter((t) => t.assignee === r.name && t.status !== "done" && !t.held).slice(0, 8) : [];
  const notes = r.project ? store.noteList(r.project).slice(0, 12).map((n) => n.key) : [];
  return [long ? `Your previous conversation had grown too long to be reread at every step: it was closed. You are still ${r.name}: continue the work, don't start it over.` : lost ? `Your previous conversation can't be opened again. You are still ${r.name}: continue the work, don't start it over.` : since ? `You are back at your desk: while you were away, ${engineOf(from).label} worked in this folder in your place.` : `You are taking over from ${engineOf(from).label} as ${r.name}. Continue the work, don't start it over.`,
    "First look at “git status” and “git diff”: the work in progress is in the folder.",
    tasks.length && `Your open tasks:
${tasks.map((t) => `- #${t.id} [${t.status}] ${t.title}`).join("\n")}`,
    notes.length && `Project notes and contracts, to read with drah_note when needed: ${notes.join(", ")}.`,
    talk.length && `Latest messages, already handled:
${talk.map(line).join("\n")}`].filter(Boolean).join("\n\n") + "\n\n---\n\n";
}

// Pannes courantes d'un outil : la cause, ce que l'utilisateur peut faire, si c'est son compte ou l'outil lui-même qui bloque (account), ou seulement ce modèle (model).
export function explain(engine, text) {
  const e = engineOf(engine);
  if (engine === "gemini" && /no longer supported|IneligibleTier/i.test(text)) return { account: true, why: tr("Google no longer accepts Gemini CLI with a personal account. Switch me to **Gemini**, through Antigravity, in my settings: it's the same account.") };
  if (/is too old|trop ancien/.test(text)) return { account: true, why: text };
  if (/can't be read|est illisible/.test(text)) return { why: text };
  if (/ENOENT|not recognized|introuvable/i.test(text)) return { why: e.install ? tr("{0} isn't installed on this computer. In a terminal: `{1}`", e.label, e.install) : e.own ? tr("The command of {0} can't be found on this computer. Check it in the settings.", e.label) : tr("{0} isn't installed on this computer. How to install it: {1}", e.label, e.site) };
  if (/\b(authenticat\w*|login|log in|logged (in|out)|sign in|signed (in|out)|credentials?|unauthori[sz]ed|401)\b/i.test(text)) return { account: true, why: tr("{0} isn't connected to your account. In a terminal, run `{1}`, sign in, then write to me again.", e.label, e.login) };
  // Chaque fournisseur a sa formule (OpenRouter : « No endpoints found for… », « … is not a valid model ID ») ; un point dans un nom (« gpt-5.6 ») ne finit pas la phrase.
  if (/\b(models?|selection)\b(?!\.\S)([^.\n]|\.(?=\S)){0,80}(not (recognized|found|available|supported|exist)|invalid|unknown)|(invalid|unknown|not a valid) model|no endpoints found|not_found_error[^\n]{0,40}\bmodel:|issue with the selected model/i.test(text)) return { model: true, why: tr("This model isn't available with your plan. Choose another one in my settings.") };
  return {};
}

const LEAD_PROMPT = (project) => `You are the team lead of the project “${project}” in Drah Work. You don't code: you split the work up, once.
When the user brings you a feature:
1. drah_team gives the members and their folders, drah_agent what each one knows of theirs. Read the code only for what they don't say. drah_ask costs its agent a full turn: only for what neither says.
2. One agent can do it all? One card for them, and stop there. Splitting has a price: it only pays when folders or skills differ.
3. An architect on the team? One single card for the whole: assignee=the agent with the largest part, with=[the other agents it needs, the architect, the tester if there is one]. The architect writes the contract and gives out the parts, the tester checks the whole. Skip 4 and 5.
4. Write the shared contract (endpoints, payloads, errors) with drah_note.
5. Create the cards with drah_task add: one card = one agent = one testable result, contract=<key of the note>, depends_on when a card waits for another. As few cards as possible: what one agent does in one go fits in one card. The contract travels with each card: no need to repeat it. With a tester, the last card is theirs: check the whole, depends_on all the others.
6. Don't write to the agents: each card is delivered to them on its own as soon as it is ready. End with a short summary (who does what), passed on to the user. Then stop.
Cards unblock automatically: don't follow the progress, don't relay the “done” messages. You only step in again when someone asks you.`;

const TOOL_VERBS = {
  Read: "Reads", Write: "Writes", Edit: "Edits", MultiEdit: "Edits", NotebookEdit: "Edits", Bash: "Runs", PowerShell: "Runs",
  Grep: "Searches", Glob: "Searches", WebFetch: "Reads the web", WebSearch: "Searches the web", Task: "Delegates", Agent: "Delegates",
  TodoWrite: "Plans", Skill: "Uses the skill", Delete: "Deletes", Move: "Moves", SubagentHandback: "Hands its work back",
};
const short = (s, n = 90) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n)}…` : s; };
const base = (p) => (p ? String(p).split(/[\\/]/).slice(-2).join("/") : "");

// Une ligne lisible pour chaque appel d'outil : « Modifie src/AuthController.java ».
export function describeTool(name, input = {}) {
  if (name === "drah_port") return input.action === "share" ? tr("Let {0} reach port {1} of this computer{2}", input.machine, input.port, input.label ? ` (${input.label})` : "") : tr("Open here port {1} of the computer {0}", input.machine, input.port);
  if (name.startsWith("mcp__drah__")) {
    const t = name.slice("mcp__drah__".length);
    if (!Object.keys(input).length) return { drah_send: tr("Writes a message"), drah_ask: tr("Asks a question"), drah_task: tr("Uses the board"), drah_note: tr("Uses the notes") }[t] || t.replace("drah_", ""); // certains outils ne disent pas ce qu'ils envoient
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
    this.refusedModels = new Set(); // modèles que son abonnement n'a pas
    this.open = []; // tâches à plusieurs qu'il lui restait à conclure en le commençant
    this.sentToUser = false;
    this.buf = "";
    this.stopping = false; // arrêt demandé, processus pas encore terminé
    this.again = false; // relancer dès que le processus est terminé
    this.fresh = false; // repartir d'une session neuve au prochain démarrage
    this.context = 0; // tokens relus à chaque appel du modèle
    this.idleSince = 0;
    this.subs = new Map(); // sous-agents en cours : appel d'outil → { name, now, since, task }. task : lancé en arrière-plan, il continue après la fin du tour
    this.waits = null; // tour fini, mais ses sous-agents travaillent encore : ce qu'il a répondu
    this.typing = null; // à qui il écrit en ce moment (« … » tant que le destinataire n'est pas connu)
    this.draft = null; // réponse à l'utilisateur en train de s'écrire
    this.args = null; // début des arguments d'un message en cours d'écriture
    this.swap = null; // changement de outil à appliquer dès que le processus en cours est terminé
    this.begun = new Map(); // fiches en train de commencer, pas encore remises : vrai quand la photo de départ est prise
    this.first = false; // conversation qui n'a encore rien reçu
    this.card = this.nextCard = null; // fiche à laquelle le tour en cours est compté, et celle du suivant
    this.acted = false; // a déjà agi pendant ce tour : coupé, il reprend au lieu de tout refaire
    this.worked = false; // vient de finir un tour : sa fiche est-elle fermée ?
    this.spend();
  }

  // Tokens du tour en cours. Claude Code répète les mêmes chiffres sur chaque morceau d'une réponse : une réponse ne compte qu'une fois.
  spend() { this.spent = { read: 0, cached: 0, out: 0 }; this.counted = new Set(); }
  count(u, id, out = u.output_tokens) {
    if (id && this.counted.has(id)) return;
    if (id) this.counted.add(id);
    this.spent.read += (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0);
    this.spent.cached += u.cache_read_input_tokens || 0;
    this.spent.out += out || 0;
  }

  // Codex donne le cumul de toute la conversation : seule la différence avec le tour d'avant appartient à celui-ci.
  since(u) {
    const { sessionId: id, sessionUsage: was } = this.record || {};
    if (store.exists(this.name)) store.upsertAgent(this.name, { sessionUsage: { id, ...u } });
    if (was?.id !== id) return this.resumed ? {} : u; // conversation d'avant ce suivi : son passé ne compte pas pour ce tour
    return Object.fromEntries(Object.entries(u).map(([k, v]) => [k, Math.max(0, v - (was[k] || 0))]));
  }

  get record() { return store.agent(this.name); }

  // Tous les outils sauf Claude Code : un processus par tour, sans flux d'entrée permanent.
  get turnMode() { return (this.record?.engine || "claude") !== "claude"; }

  // Taille de sa conversation, relue à chaque étape. La première mesure d'une conversation neuve : ce qu'elle coûte avant tout travail.
  size(n) {
    this.context = n;
    if (this.newborn) { this.newborn = false; store.upsertAgent(this.name, { start: n }); }
  }

  emit(type, data = {}) { events.emit("agent", { type, agent: this.name, state: this.state, now: this.now, ...data }); }

  // Ses sous-agents, tels que l'étage les montre.
  shareSubs() { if (store.exists(this.name)) store.upsertAgent(this.name, { subs: [...this.subs].slice(0, 20).map(([id, s]) => ({ id, name: s.name, now: s.now, since: s.since })) }); this.emit("state"); }
  // Fini, arrêté, ou parti avec son agent. Claude Code reprend de lui-même au retour du dernier ; s'il ne le fait pas, le tour se conclut avec ce qu'il avait dit.
  dropSubs(gone = () => true) {
    const ids = [...this.subs].filter(([id, s]) => gone(id, s)).map(([id]) => id);
    if (!ids.length) return;
    for (const id of ids) this.subs.delete(id);
    this.shareSubs();
    if (this.waits && !this.subs.size) { const e = this.waits; setTimeout(() => { if (this.waits === e && !this.subs.size) this.conclude(e); }, RESUME_MS).unref(); }
  }

  setState(state, now = this.now) {
    if (state !== "busy") this.waits = null;
    if (state === "idle" && this.state !== "idle") this.idleSince = Date.now();
    if (state === "idle" && this.state === "busy") void this.giveBack();
    if (state === "busy" && this.state !== "busy" && copies.shares(this.record)) this.photo = aside("./copies.js", "begin", this.name).catch(() => {});
    this.state = state;
    this.now = state === "idle" || state === "stopped" ? "" : now;
    if (store.exists(this.name)) store.upsertAgent(this.name, { runState: state, now: this.now, state: state === "busy" ? "busy" : "idle", stateSince: Date.now() });
    this.emit("state");
    if (state === "idle" && this.refresh && !this.turnMode) setImmediate(() => this.applyPrompt());
  }

  // Plusieurs agents sur le même dossier : ce qui a été fait hors d'une tâche, à la demande de l'utilisateur, est partagé en fin de tour. Celui qui a une
  // copie rend son travail, sauf si une tâche en cours ou à relire le garde jusqu'à « Terminé » ; celui du dossier même laisse entrer ce qui l'attendait.
  async giveBack() {
    const a = this.record;
    await this.photo;
    if (!a || !(a.copyOf || copies.expects(this.name)) || (a.project && (a.copyOf ? store.atWork(a.project, this.name, ["doing", "review"]) : store.draftsOf(a.project, this.name)).length)) return;
    try {
      const r = await (a.copyOf ? aside("./copies.js", "bring", this.name) : aside("./store.js", "letIn", a.project || null, this.name));
      if (a.copyOf && r?.files) this.log({ kind: "system", text: trn(r.files, "{0} file brought back to the original folder", "{0} files brought back to the original folder") });
      if (a.copyOf && r?.clash && !r.again) store.send({ from: store.SYSTEM, to: [this.name], type: "request", auto: true, project: a.project || null, text: tr("Your work can't go back to the original folder yet. {0}", store.clashText(r.clash, false)) });
      if (r?.clash) flushQueue(this.name);
    } catch (e) { this.log({ kind: "error", text: short(e.message, 400) }); }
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
    fs.writeFileSync(promptFile, `${hostedPrompt(r)}${r.lead ? `\n\n${LEAD_PROMPT(r.project)}` : teams ? `\n\n${TEAMS_PROMPT}` : ""}${repoRules(r)}${copyRules(r)}${custom(r)}`);
    this.refresh = false;
    this.first = !r.sessionId;
    const bare = r.lead || r.light, own = claudeSetup(), only = models.limits(), seen = { ...(bare ? own.settings : {}), ...only.settings };
    const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
      "--permission-mode", r.permissionMode || "auto", "--permission-prompt-tool", "mcp__drah__drah_permission",
      "--append-system-prompt-file", promptFile, "--name", this.name, "--mcp-config", MCP_CONFIG,
      "--allowedTools", "mcp__drah", // ses propres outils d'équipe ne demandent jamais d'autorisation
      "--disallowedTools", [...NOT_HERE, ...(teams ? [] : ["ListAgents"])].join(","),
      ...(r.sessionId ? ["--resume", sessionId] : ["--session-id", sessionId]),
      ...(r.model ? ["--model", r.model] : []),
      ...(r.effort ? ["--effort", r.effort] : []),
      "--autocompact", String(limitOfContext(r)),
      ...(teams ? ["--teammate-mode", "in-process"] : []),
      ...(bare ? LIGHT : []), ...(Object.keys(seen).length ? ["--settings", JSON.stringify(seen)] : []),
      ...(r.lead ? ["--tools", "Read,Grep,Glob,ToolSearch"] : [])]; // le chef découpe : ni commandes ni modifications
    fs.mkdirSync(store.ATTACHMENTS, { recursive: true });
    store.upsertAgent(this.name, { sessionId, hosted: true, ...(r.sessionId ? {} : { sessionCost: 0 }) });
    this.setState("starting", tr("Starting…"));
    this.log({ kind: "system", text: r.sessionId ? tr("Resuming its session") : tr("Starting a new session") });
    const env = { ...(bare ? lightEnv() : {}), ...process.env, ...(bare ? own.env : {}), ...only.env, DRAH_HOSTED: "1", DRAH_AGENT: this.name, ...(teams ? { CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: "1" } : {}) };
    delete env.DRAH_CHANNELS;
    if (!teams) delete env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS;
    const bin = resolveBin("claude"), proc = spawn(bin.cmd, [...bin.pre, ...args], { cwd: r.cwd, env, shell: bin.shell, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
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
      this.waits = null;
      this.dropSubs();
      Object.assign(this, { proc: null, buf: "", pending: [], sentToUser: false, stopping: false, again: false });
      if (code && err.trim()) this.log({ kind: "error", text: short(err, 400) });
      // Arrêt non demandé (ou redémarrage) en plein travail : les messages en cours ne sont pas perdus.
      if (pending.length && (!stopping || again || this.swap)) {
        store.markUnread(this.name, pending.map((m) => m.id));
        if (this.acted) store.upsertAgent(this.name, { cut: true });
        if (!again && !this.swap) this.log({ kind: "error", text: tr("Stopped unexpectedly (code {0}): the current message will be delivered again at the next start.", code) });
      }
      if (pending.length && !closing && store.exists(this.name)) store.upsertAgent(this.name, { turn: null });
      // Une session reprise qui n'existe plus : on repart sur une session neuve.
      const lost = /No conversation found|session.*not found/i.test(err) && store.exists(this.name);
      if (lost) this.forgets();
      this.setState("stopped");
      if (this.applySwap()) return this.start();
      this.log({ kind: "system", text: tr("Paused") });
      if (again || lost) this.start();
      else if (stopping) flushQueue(this.name); // message arrivé pendant l'arrêt
    };
    proc.on("error", (e) => {
      this.log({ kind: "error", text: tr("Could not launch claude: {0}", e.message) });
      if (proc.pid) return;
      const msgs = store.unread(this.name);
      if (store.shouldWake(msgs, this.name)) { this.pending = msgs.map((m) => ({ id: m.id, fromUser: m.from === "user" && store.isTalk(m) })); store.markRead(this.name, msgs.map((m) => m.id)); this.failed(e.message); this.pending = []; } // personne ne lira ce message : le dire, plutôt que de laisser attendre
      gone(null);
    });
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
      this.hear(e);
    }
  }
  hear(e) { try { for (const ev of this.parse ? this.parse(e) : [e]) this.onEvent(ev); } catch (err) { this.log({ kind: "error", text: tr("Unreadable event: {0}", err.message) }); } }

  // Sa conversation n'existe plus : la prochaine reprendra le poste, avec son carnet et ses derniers messages.
  forgets() { store.upsertAgent(this.name, { sessionId: null, context: 0, handover: { from: this.record?.engine || "claude", since: null, lost: true } }); }

  // Flux partiel : montre qu'un agent écrit, et sa réponse pendant qu'elle s'écrit. Des centaines de lignes par tour :
  // seules celles qui servent sont analysées.
  onPartial(line) {
    const kind = /"event":\{"type":"(\w+)"/.exec(line.slice(0, 160))?.[1];
    if (kind === "content_block_start") {
      const e = JSON.parse(line), b = e.event.content_block;
      if (e.parent_tool_use_id) return; // un sous-agent ne parle pas à l'équipe
      this.args = b.type === "tool_use" && /^mcp__drah__drah_(send|ask)$/.test(b.name) ? "" : null;
      const reply = b.type === "text" && !this.sentToUser && !!this.replyTo();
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
    } else if (kind === "message_delta") this.spent.out += JSON.parse(line).event.usage?.output_tokens || 0; // le nombre exact n'est connu qu'à la fin de la réponse
  }

  // Le message de l'utilisateur auquel répond le texte qu'il écrit en ce moment.
  replyTo() { return store.answered(this.record?.project, this.name, this.pending, this.open); }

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
      else if (e.session_id === null) this.forgets(); // outil incapable de rouvrir une conversation : chaque tour en est une neuve
      return;
    }
    if (e.type === "system") {
      const s = e.tool_use_id && this.subs.get(e.tool_use_id);
      if (e.subtype === "task_started" && s && e.is_backgrounded) s.task = e.task_id;
      else if (e.subtype === "task_notification") this.dropSubs((id, x) => id === e.tool_use_id || (x.task && x.task === e.task_id));
      else if (e.subtype === "background_tasks_changed" && Array.isArray(e.tasks)) { const on = new Set(e.tasks.map((t) => t.task_id)); this.dropSubs((_, x) => x.task && !on.has(x.task)); } // la liste fait foi, même si une fin s'est perdue
      return;
    }
    if (e.type === "context") { if (e.used) this.size(e.used); return; }
    if (e.type === "rate_limit_event") return usage.note(this.record?.engine || "claude", e.rate_limit_info);
    if (e.type === "partial") { // outils à un processus par tour : leur réponse à l'utilisateur se lit aussi pendant qu'elle s'écrit
      if (!this.sentToUser && this.pending.some((p) => p.fromUser)) { this.setDraft(e.text); this.setTyping("user"); }
      return;
    }
    if (e.type === "assistant") {
      // Claude Code reprend de lui-même quand un travail de fond se termine : il est occupé, même sans message de l'équipe.
      if (this.waits && !e.parent_tool_use_id) { this.waits = null; this.began = Date.now(); }
      if (this.state === "idle" && !this.turnMode && !e.parent_tool_use_id) { this.began = Date.now(); this.card = this.nextCard ?? this.card; this.nextCard = null; this.setState("busy", tr("Thinking…")); }
      const u = !e.parent_tool_use_id && e.message?.usage; // les sous-agents ont leur propre contexte
      if (e.message?.usage) this.count(e.message.usage, e.message.id, u && !this.turnMode ? 0 : undefined);
      if (u) this.size((u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0));
      // Un sous-agent travaille dans la même session : ses actions portent son nom, pas celui de l'agent.
      const his = e.parent_tool_use_id && this.subs.get(e.parent_tool_use_id), sub = e.parent_tool_use_id && (his?.name || "sous-agent");
      for (const c of e.message?.content || []) {
        if (c.type === "thinking") { if (this.state === "busy") { this.now = tr("Thinking…"); this.emit("state"); } }
        else if (c.type === "text" && c.text.trim()) this.log({ kind: "say", text: c.text, ...(sub ? { sub } : {}) });
        else if (c.type === "tool_use") {
          this.acted = true;
          if (this.turnMode && !sub) this.quiet(); // ce n'était pas la réponse finale
          const summary = describeTool(c.name, c.input);
          if (c.name === "mcp__drah__drah_send" && c.input?.type !== "react" && [].concat(c.input?.to || []).includes("user")) this.sentToUser = true;
          if (c.name === "Task" || c.name === "Agent") this.subs.set(c.id, { name: short(c.input?.description || c.input?.subagent_type || "sous-agent", 40), now: "", since: Date.now(), task: null });
          if (his) his.now = short(summary, 120);
          if (!this.waits) this.now = sub ? `${sub} : ${summary}` : summary;
          this.log({ kind: "tool", tool: c.name, summary, input: c.input, id: c.id, ...(sub ? { sub } : {}) });
          store.upsertAgent(this.name, { now: this.now, ...(this.context ? { context: this.context } : {}) });
          if (his || this.subs.has(c.id)) this.shareSubs(); else this.emit("state");
        }
      }
      return;
    }
    if (e.type === "user") {
      const sub = e.parent_tool_use_id && (this.subs.get(e.parent_tool_use_id)?.name || "sous-agent");
      for (const c of e.message?.content || []) {
        if (c.type !== "tool_result") continue;
        this.dropSubs((id, s) => id === c.tool_use_id && (!s.task || c.is_error)); // en arrière-plan, ce résultat dit seulement qu'il est parti
        const text = Array.isArray(c.content) ? c.content.map((x) => x.text || "").join("\n") : String(c.content ?? "");
        this.log({ kind: "tool_result", id: c.tool_use_id, ok: !c.is_error, text: short(text, 600), ...(sub ? { sub } : {}) });
      }
      if (!sub) this.setTyping(null); // son message est parti
      return;
    }
    if (e.type === "result") {
      if (this.state === "idle" && !this.began && !this.turnMode) return; // répété quand des sous-agents finissent avant lui : rien de neuf
      // total_cost_usd est cumulé depuis le début de la session, reprises comprises : on ne compte que la différence.
      const total = Number(e.total_cost_usd) || 0;
      const rec = this.record;
      const seen = rec?.sessionCost; // absent : agent d'avant ce suivi, son ancien total additionnait des cumuls
      const cost = seen === undefined || total < seen ? total : total - seen;
      if (rec) store.upsertAgent(this.name, { cost: (seen === undefined ? 0 : rec.cost || 0) + cost, sessionCost: total, turns: (rec.turns || 0) + 1, turn: null, ...(this.context ? { context: this.context } : {}) });
      const ms = this.began ? Date.now() - this.began : e.duration_ms;
      // Tous les outils ne disent pas ce qu'ils envoient : la discussion, elle, sait s'il a déjà répondu pendant ce tour.
      this.sentToUser ||= !!this.began && store.allMessages().slice(-200).some((m) => m.from === this.name && m.to.includes("user") && store.isTalk(m) && Date.parse(m.ts) >= this.began);
      this.began = null;
      if (e.usage && this.turnMode) this.count(e.running ? this.since(e.usage) : e.usage); // Codex et Gemini CLI ne comptent qu'à la fin
      if (rec?.project && this.card) store.addSpent(rec.project, this.card, { ...this.spent, ms: ms || 0, cost });
      this.log({ kind: "turn", cost, ms, ok: !e.is_error, tokens: this.spent, text: short(e.result, 300) });
      this.spend();
      this.worked = !e.is_error && !this.killed;
      if (usage.isLimit(e.result, !!e.is_error)) return this.limited(e.result);
      if (!e.is_error) usage.answered(rec?.engine || "claude");
      const now = this.record;
      if (overBudget(now) && !overBudget(rec)) store.send({ from: this.name, to: ["user"], type: "help", project: now.project || null,
        text: tr("Budget reached: ${0} of ${1}. I won't handle any more messages until you raise it in my settings.", now.cost.toFixed(2), now.budget) });
      this.dropSubs((_, s) => !s.task);
      // Ses sous-agents travaillent encore : lui aussi. Ni sommeil, ni rappel, ni redémarrage, et sa réponse attend la leur.
      if (this.subs.size && !e.is_error && !this.killed) { this.waits = e; this.quiet(); return this.setState("busy", tr("Waiting for its sub-agents…")); }
      this.conclude(e);
    }
  }

  // Fin du tour : sa réponse part, et la suite peut lui être remise.
  conclude(e) {
    const rec = this.record;
    // Réponse à l'utilisateur : son texte final est publié dans la conversation, sauf s'il lui a déjà écrit.
    const fromUser = this.replyTo();
    const answer = !this.sentToUser && !e.is_error && e.result?.trim();
    if (e.is_error) this.failed(e.result);
    else if (fromUser && answer) {
      // Un émoji seul n'est pas un message : il devient une réaction sous la demande.
      if (store.isEmoji(answer)) { if (fromUser.id) store.react({ from: this.name, on: fromUser.id, emoji: answer }); }
      else store.send({ from: this.name, to: ["user"], text: answer, type: "answer", project: rec?.project || null, reply_to: fromUser.id });
    }
    this.pending = [];
    this.sentToUser = false;
    this.quiet();
    this.setState("idle");
    if (!this.turnMode) setImmediate(() => flushQueue(this.name)); // une fiche attendait qu'il soit libre
  }

  // Abonnement épuisé : les messages de ce tour attendent la reprise. Rien n'est perdu ni publié.
  limited(text) {
    const l = usage.hit(this.record, text);
    store.markUnread(this.name, this.pending.map((m) => m.id));
    if (this.acted) store.upsertAgent(this.name, { cut: true });
    this.pending = [];
    this.sentToUser = false;
    this.quiet();
    this.log({ kind: "system", text: tr("{0} plan limit reached, back {1}", engineOf(l.engine).name, when(l.until)) });
    this.setState("idle");
  }

  // Un tour raté se voit dans la discussion : l'utilisateur ne doit pas attendre une réponse qui ne viendra pas.
  failed(text) {
    if (this.killed || !this.pending.length) return; // interrompu par l'utilisateur
    const ask = this.pending.find((p) => p.fromUser), r = this.record, engine = r?.engine || "claude", { why, account, model } = explain(engine, String(text || "")), detail = short(text, 240);
    if (account) usage.answered(engine, why);
    const next = model && r.model && models.fit(engine, {}, [...this.refusedModels.add(r.model)]);
    if (next) { // modèle absent de cette offre : le travail continue avec celui par défaut ou un autre permis, au lieu de s'arrêter là
      store.upsertAgent(this.name, next);
      store.markUnread(this.name, this.pending.map((m) => m.id));
      store.send({ from: this.name, to: ["user"], type: "info", project: r.project || null, text: next.model ? tr("The model “{0}” isn't available with your plan: I'm going on with “{1}”. You can choose another in my settings.", r.model, next.model) : tr("The model “{0}” isn't available with your plan: I'm going on with the default one. You can choose another in my settings.", r.model) });
      if (!this.turnMode) this.restart();
      return;
    }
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
    const r = this.record, cards = msgs.filter(store.isCard), fresh = this.turnMode ? !r.sessionId : this.first;
    const about = (cards[0] || msgs.find((m) => m.about?.whole))?.about.task;
    // Reçu en plein travail : ce tour reste au compte de sa fiche, le suivant sera à celui de la nouvelle.
    if (this.state === "busy" && !this.waits) this.nextCard = about ?? this.nextCard;
    else { this.began = Date.now(); this.open = store.toConclude(r.project, this.name); this.nextCard = null; this.card = about ?? (r.project && store.atWork(r.project, this.name)[0]?.id) ?? null; }
    const text = `${fresh ? knowledge(r) : ""}${r.handover ? handover(r) : ""}${r.cut ? "You were cut off in the middle of this: pick up where you were.\n\n" : ""}${store.formatDelivery(this.name, msgs)}`;
    this.first = false;
    this.waits = null;
    if (fresh) this.newborn = true;
    for (const m of cards) this.begun.delete(m.about.task);
    this.acted &&= this.state === "busy";
    this.worked = this.killed = false;
    store.upsertAgent(this.name, { handover: null, cut: null, turn: [...this.pending.map((m) => m.id), ...msgs.map((m) => m.id)] }); // coupure de courant : ce tour sera remis au prochain démarrage
    const files = [...new Set(msgs.flatMap((m) => m.files || []))];
    this.pending.push(...msgs.map((m) => ({ id: m.id, fromUser: m.from === "user" && store.isTalk(m), about: m.about })));
    if (this.turnMode) return this.runTurn(msgs, text, files);
    this.write({ type: "user", message: { role: "user", content: [{ type: "text", text: `[Drah Work] ${text}${files.length ? `

Attached files to open with Read: ${files.join(", ")}` : ""}` }] } });
    store.markRead(this.name, msgs.map((m) => m.id));
    this.log({ kind: "inbox", from: [...new Set(msgs.map((m) => m.from))], text: short(msgs.map((m) => m.text).join(" · "), 300) });
    this.setState("busy", tr("Reading its messages…"));
  }

  // Sa fiche passe « En cours », photo du dossier comprise, juste avant qu'il la reçoive : ni oubli, ni appel du modèle pour le dire.
  begin(t) {
    this.begun.set(t.id, false);
    aside("./store.js", "changeTask", this.record.project, t.id, { status: "doing" }, this.name).catch((e) => this.log({ kind: "error", text: short(e.message, 300) })).finally(() => { this.begun.set(t.id, true); flushQueue(this.name); });
  }

  // Conversation neuve quand la suite n'a plus besoin de l'ancienne : tout ce qu'un agent garde en tête est relu à chaque étape, et réécrit en entier
  // après une heure d'arrêt. Une tâche sans rapport avec la précédente repart du carnet, de sa fiche et de son contrat.
  // Seuls Claude et Codex résument la leur à la taille demandée. Pour les autres, trop longue, une neuve prend la suite, entre deux tâches si possible.
  // Vrai s'il redémarre d'abord.
  renew(msgs, card) {
    const r = this.record, size = r?.context || 0;
    if (!r?.sessionId || r.handover || r.cut || this.first) return false;
    const busy = r.project && store.atWork(r.project, r.name).some((t) => t.id !== card?.id), talk = msgs.some((m) => !store.isCard(m) && store.isUrgent(m, r.name));
    const heavy = !size || size - (r.start || 0) > SPARE; // taille inconnue (Codex, Gemini CLI) : dans le doute, à neuf
    const apart = card ? !talk && !store.follows(r.project, card) : r.lead && msgs.some((m) => m.fresh); // le chef, lui, reçoit des problèmes, pas des fiches
    const next = apart && heavy && !busy && !r.autocompact;
    const long = !["claude", "codex"].includes(r.engine || "claude") && size > limitOfContext(r) * (busy ? 2 : 1);
    if (!next && !long) return false;
    store.upsertAgent(this.name, { sessionId: null, context: 0, handover: { from: r.engine || "claude", since: null, ...(next ? { next: true } : { long: true }) } });
    this.context = 0;
    this.log({ kind: "system", text: next ? tr("New task: it starts in a new conversation") : tr("Conversation too long: it continues in a new one") });
    if (!this.proc || this.turnMode) return false;
    this.restart();
    return true;
  }

  // Un tour des outils autres que Claude. Le prompt système n'existe pas pour la plupart : il est joint au premier message de la conversation.
  runTurn(msgs, text, files) {
    this.applyFresh();
    const r = this.record;
    store.markRead(this.name, msgs.map((m) => m.id));
    this.log({ kind: "inbox", from: [...new Set(msgs.map((m) => m.from))], text: short(msgs.map((m) => m.text).join(" · "), 300) });
    if (!r?.cwd || !fs.existsSync(r.cwd)) { this.log({ kind: "error", text: tr("Folder not found: {0}", r?.cwd) }); this.pending = []; return; }
    const rules = `${hostedPrompt(r)}${r.lead ? `\n\n${LEAD_PROMPT(r.project)}` : ""}${repoRules(r)}${copyRules(r)}${custom(r)}`, first = !r.sessionId || !!this.refresh;
    this.refresh = false;
    const prompt = `[Drah Work] ${text}${files.length ? `

Attached files to read: ${files.join(", ")}` : ""}`;
    const env = { DRAH_HOSTED: "1", DRAH_AGENT: this.name, ...(process.env.DRAH_DIR ? { DRAH_DIR: process.env.DRAH_DIR } : {}), ...(process.env.DRAH_PORT ? { DRAH_PORT: process.env.DRAH_PORT } : {}) };
    const dirs = r.lead ? store.agents().filter((a) => a.project === r.project && !a.lead && !a.remote && a.cwd).map((a) => a.cwd) : []; // le chef lit les dossiers de son équipe
    const how = { cwd: r.cwd, env, dirs, model: r.model, effort: r.effort, mode: r.permissionMode || "auto", resume: r.sessionId, files };
    let run;
    try {
      run = turnCommand(r.engine, { ...how, server: SERVER, lead: !!r.lead, compact: limitOfContext(r), prompt: `${first ? `${rules}\n\n` : ""}${prompt}`, dir: path.join(store.DIR, "runtime"), attachments: store.ATTACHMENTS });
    } catch (e) { // outil trop ancien, réglage du projet illisible
      this.log({ kind: "error", text: e.message });
      this.failed(e.message);
      this.pending = [];
      return;
    }
    const { cmd, args, shell, input, acp } = run;
    this.parse = acp ? null : createParser(r.engine);
    this.resumed = !!r.sessionId;
    this.setState("busy", tr("Reading its messages…"));
    const proc = spawn(cmd, args, { cwd: r.cwd, env: { ...process.env, ...env }, shell, detached: process.platform !== "win32", stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    this.proc = proc;
    let err = "", over = false;
    proc.stderr.on("data", (d) => { err = (err + d).slice(-2000); });
    if (acp) {
      this.halt = converse(proc, { ...how, server: { command: process.execPath, args: [SERVER], env }, rules, first, readonly: !!r.lead, prompt, ask: (tool, args) => approvals.request(this.name, tool, args),
        emit: (e) => this.hear(e), learn: (o) => models.learn(r.engine, o), lost: () => { err = "session not found"; } }).halt;
    } else {
      proc.stdout.setEncoding("utf8");
      proc.stdout.on("data", (d) => this.onData(d));
      proc.stdin.on("error", () => { /* processus déjà terminé */ });
      proc.stdin.end(input);
    }
    const gone = (code) => {
      if (over) return;
      over = true;
      if (this.buf.trim()) this.onData("\n"); // dernière ligne sans retour
      this.proc = null;
      this.buf = "";
      this.parse = this.halt = null;
      this.dropSubs();
      for (const l of err.split("\n")) if (/denied|not allowed|requires? (approval|permission)/i.test(l)) this.log({ kind: "error", text: tr("Action denied: {0}", short(l, 300)) });
      if (this.state === "busy") { // fin sans résultat : authentification refusée, interruption, plantage…
        const why = err.trim() || tr("{0} stopped without answering (code {1})", engineOf(r.engine).label, code);
        const lost = r.sessionId && !this.killed && /(conversation|session|thread|rollout)[^\n]{0,80}not found|no (conversation|session|thread|rollout)[^\n]{0,40}found/i.test(why);
        if (this.swap || this.again || lost) store.markUnread(this.name, this.pending.map((m) => m.id)); // repris par le nouveau outil, ou dans une session neuve
        if (!closing && store.exists(this.name)) store.upsertAgent(this.name, { turn: null });
        if (lost) this.forgets();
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
    approvals.drop(this.name);
    if (this.turnMode) { this.log({ kind: "system", text: tr("Interrupted by the user") }); if (this.halt) this.halt(); else killTree(this.proc); return; }
    for (const s of this.subs.values()) if (s.task) this.write({ type: "control_request", request_id: crypto.randomUUID(), request: { subtype: "stop_task", task_id: s.task } }); // sans quoi ils continuent sans lui
    this.write({ type: "control_request", request_id: crypto.randomUUID(), request: { subtype: "interrupt" } });
    this.log({ kind: "system", text: tr("Interrupted by the user") });
    if (this.waits) this.conclude(this.waits);
  }

  stop() {
    if (this.turnMode) { // sans tour en cours, il n'y a rien à tuer : seul l'état change
      if (!this.proc) return void (this.state !== "stopped" && this.setState("stopped"));
      this.killed = this.stopping = true;
      this.again = false;
      approvals.drop(this.name);
      if (this.halt && !closing) this.halt(true); else killTree(this.proc);
      return;
    }
    if (!this.proc) return;
    const p = this.proc;
    this.stopping = true;
    this.again = false; // une pause demandée pendant un redémarrage l'annule
    approvals.drop(this.name);
    p.stdin.end();
    setTimeout(killTree, 4000, p).unref();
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

// L'outil proposé d'emblée : celui choisi dans les réglages, sinon Claude s'il est là, sinon le premier installé sans réserve à signaler.
export const usualEngine = () => { const here = allEngines().filter((e) => installed(e.id) && !models.off(e.id)), chosen = store.settings().startEngine; return (here.find((e) => e.id === chosen) || here.find((e) => !e.note) || here[0] || { id: "claude" }).id; };

const usable = (engine) => { if (!isEngine(engine)) throw new Error(tr("Unknown tool.")); if (models.off(engine)) throw new Error(tr("{0} is turned off in the settings, under Models.", engineOf(engine).name)); };

// Lancer un agent depuis l'interface : un dossier suffit. Sans modèle choisi : le réglage de départ de cet outil, relevé selon le métier.
export function launch({ cwd, project, role = "", engine = usualEngine(), teams = false, light = false, start = true, ...options }) {
  usable(engine);
  const name = store.registerFolder(cwd);
  const r = store.agent(name), o = cleanOptions(options);
  if (o.model !== undefined) Object.assign(o, models.fit(engine, o));
  const { model, permissionMode = "auto", effort = "", autocompact = 0, budget = 0, job = "", verify = r.verify || "" } = o.model === undefined ? { ...models.start(engine, models.JOB_LEVEL[o.job]), ...o } : o;
  store.upsertAgent(name, {
    ...cleanProfile(options), effort, autocompact, budget, job, verify,
    hosted: true, teams: !!teams && engine === "claude", light: !!light && engine === "claude", engine, model, permissionMode, stack: r.stack || detectStack(r.cwd),
    role: role || r.role || detectRole(r.cwd), skills: projectSkills(r.cwd),
  });
  if (project) store.joinProject(project, r.cwd);
  if (start) get(name).start();
  return name;
}

// Un agent de plus dans un dossier qui a déjà le sien : il reçoit une copie git. as : son métier, ajouté à son nom (« api-designer »).
export async function launchCopy({ cwd, as = "", track = false, ...options }) {
  if (track) await aside("./copies.js", "track", cwd); // l'utilisateur vient d'accepter que git suive ce dossier
  const first = store.agentByCwd(cwd), from = first?.copyOf || { path: path.resolve(cwd), name: first?.name || null };
  const name = store.freeName([from.name || store.slug(path.basename(from.path)), as && store.slug(as)].filter(Boolean).join("-")), dir = await aside("./copies.js", "create", cwd, name);
  store.registerFolder(dir, name);
  store.upsertAgent(name, { copyOf: from, stack: first?.stack, verify: first?.verify });
  return launch({ cwd: dir, ...options });
}

// Change l'outil d'un agent. Chaque outil garde sa conversation : l'agent la retrouve s'il y revient, avec son modèle. Sinon, il part du réglage de son métier.
// relay : passage dicté par une limite d'abonnement, à défaire quand elle est levée.
export function setEngine(name, engine, { relay = false } = {}) {
  const r = store.agent(name), from = r?.engine || "claude", h = get(name);
  if (!r?.hosted || r.remote) throw new Error(tr("This agent doesn't run in Drah Work on this machine."));
  if (from !== engine) usable(engine);
  if (from === engine) { if (h.swap) { h.swap = null; h.again = true; } return; } // changement annulé avant d'être appliqué
  const apply = () => {
    const now = store.card(name), kept = { ...now.kept }, old = kept[engine], begin = old ? models.fit(engine, old) : models.start(engine, now.lead ? "strong" : models.JOB_LEVEL[now.job]);
    kept[from] = { sessionId: now.sessionId || null, sessionCost: now.sessionCost ?? 0, model: now.model || "", effort: now.effort || "", at: Date.now() };
    delete kept[engine];
    store.upsertAgent(name, { engine, kept, model: begin.model || "", effort: begin.effort || "", sessionId: old?.sessionId || null, sessionCost: old?.sessionCost ?? 0, modelUsed: "", context: 0,
      handover: { from, since: old?.at || null }, relayFrom: relay ? from : null });
    h.log({ kind: "system", text: tr("Switches to {0}", engineOf(engine).name) });
  };
  h.swap = apply;
  if (h.proc) h.stop();
  else { h.applySwap(); h.start(); }
}

// Autres abonnements utilisables tout de suite sur cet ordinateur.
export const otherEngines = (engine) => allEngines().filter((e) => e.id !== engine && installed(e.id) && !models.off(e.id) && !usage.refused(e.id) && !usage.limitOf({ engine: e.id }));
// Celui à qui il reste le plus. Quota inconnu : à moitié plein. Un outil au défaut connu (sa note) passe en dernier : Codex sous Windows, Gemini CLI, fermé aux comptes personnels.
export const freest = (engine) => {
  const used = (e) => { const w = (usage.state().plans[e.id] || []).filter((x) => !x.group); return (w.length ? Math.max(...w.map((x) => x.used)) : 0.5) + (e.note ? 1 : 0); };
  return otherEngines(engine).sort((a, b) => used(a) - used(b))[0]?.id;
};

// Qui tient un poste commun à l'équipe (« lead » : chef ; « review » : relecteur) : l'outil et le modèle choisis dans les réglages ou, si cet outil
// n'est pas sur cet ordinateur, un autre abonnement au même niveau. Rien ne suppose que Claude soit là.
export function post(kind) {
  const s = store.settings(), choice = { ...pickOf(s[`${kind}Model`]), effort: s[`${kind}Effort`] };
  const to = (installed(choice.engine) && !models.off(choice.engine)) || (kind === "review" && process.env.DRAH_REVIEW_BIN) ? null : freest(choice.engine); // DRAH_REVIEW_BIN : faux relecteur des tests
  return to ? { engine: to, ...models.start(to, kind === "lead" ? "strong" : "") } : { engine: choice.engine, ...models.fit(choice.engine, choice) };
}

// L'utilisateur vient de changer ce qu'il permet : les agents déjà en place suivent, avec le réglage de départ. Les sessions Claude ouvertes
// repartent dès qu'elles ont fini, pour que leurs sous-agents suivent aussi.
export function comply() {
  for (const a of store.agents().filter((x) => x.hosted && !x.remote)) {
    const engine = a.engine || "claude", h = get(a.name);
    if (models.off(engine)) { setEngine(a.name, usualEngine()); continue; }
    if (!models.permits(engine, a.model || "")) store.upsertAgent(a.name, models.fit(engine, { model: a.model || "", effort: a.effort || "" }));
    if (engine === "claude" && h.proc) h.applyPrompt();
  }
}

// Abonnements : part utilisée, limites atteintes (avec les agents qui attendent) et agents à remettre sur leur outil d'origine.
export function subscriptions(all = store.agents()) {
  const u = usage.state(), local = all.filter((a) => a.hosted && !a.remote), back = {};
  for (const a of local) if (a.relayFrom && !u.limits.some((l) => l.engine === a.relayFrom)) (back[a.relayFrom] ??= []).push(a.name);
  const limits = u.limits.map((l) => { const mine = local.filter((a) => usage.limitOf(a) === l); return { ...l, agents: mine.map((a) => a.name), waiting: mine.filter((a) => store.shouldWake(store.unread(a.name), a.name)).map((a) => a.name), others: otherEngines(l.engine).map((e) => e.id) }; });
  return { plans: u.plans, at: u.at, refused: u.refused, limits, back: Object.entries(back).map(([engine, agents]) => ({ engine, agents })) };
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

// Chef d'équipe d'un projet : agent hébergé dans un dossier de travail à lui, avec le modèle choisi pour ce poste, qui ne code pas.
export function ensureLead(project) {
  const p = store.slug(project);
  const existing = store.agents().find((a) => a.lead && a.project === p);
  if (existing) return existing.name;
  const dir = path.join(store.LEADS, p);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "README.md"), `# Team lead of the project ${p}

Working folder of the Drah Work team lead. It organizes, it doesn't code.
`);
  const name = store.registerFolder(dir, tr("lead-{0}", p));
  store.upsertAgent(name, { hosted: true, lead: true, ...post("lead"), permissionMode: "auto", stack: tr("Team lead"),
    role: tr("Splits problems into tasks, hands out the work and follows the project {0}", p) });
  store.joinProject(p, dir);
  return name;
}

// Questions /btw en cours : asker → agents dont il attend la réponse (rendue par drah_ask, pas livrée en plus).
export const awaiting = new Map();

// Livraison : chaque message adressé à un agent hébergé lui est transmis ; un agent en pause est relancé.
const waitingStart = new Set();
export const chat = { holds: () => false }; // un message de bavardage ne réveille personne : life.js y répond
let closing = false;
export function flushQueue(only) {
  if (closing) return;
  for (const a of store.agents().filter((x) => x.hosted && (!only || x.name === only))) {
    const unread = store.unread(a.name).filter((m) => !awaiting.get(a.name)?.has(m.from) && !chat.holds(m));
    if (!unread.length) continue;
    if (overBudget(a) || usage.limitOf(a)) continue; // ses messages l'attendent, l'utilisateur est prévenu
    const h = get(a.name), { msgs, card } = dueNow(a, unread, h);
    // Rien d'urgent : on ne relance pas un tour pour un « done » ou une info, ils partiront avec le prochain message urgent.
    if (!store.shouldWake(msgs, a.name)) continue;
    if (h.turnMode && (h.state === "busy" || h.proc)) continue;
    if (card && !h.begun.get(card.id)) { if (!h.begun.has(card.id)) h.begin(card); continue; }
    if (h.state !== "busy" && !h.stopping && h.renew(msgs, card)) continue;
    if (h.turnMode) { h.deliver(msgs); continue; }
    if (!h.proc) {
      if (!waitingStart.has(a.name)) { waitingStart.add(a.name); h.start(); setTimeout(() => waitingStart.delete(a.name), 5000).unref(); }
      continue;
    }
    if (h.state === "starting" || h.stopping) continue;
    h.deliver(msgs);
  }
}

// Ce qu'on lui remet maintenant. Une nouvelle fiche attend qu'il soit libre : lue au milieu d'une autre, elle s'y mélange et se relit à chaque étape.
// Plusieurs l'attendent : la première, avec celles du même travail. Les autres viendront ensuite, chacune à neuf.
function dueNow(a, unread, h) {
  const all = a.project && unread.some(store.isCard) ? store.tasks(a.project) : [], busy = h.state === "busy";
  // Supprimée, finie ou confiée à un autre pendant qu'elle attendait : elle n'est plus pour lui.
  const over = unread.filter((m) => { const t = store.isCard(m) && m.project === a.project && (all.find((x) => x.id === m.about.task) || {}); return t && (t.assignee !== a.name || t.status === "done"); });
  if (over.length) { store.markRead(a.name, over.map((m) => m.id)); unread = unread.filter((m) => !over.includes(m)); }
  const cardOf = (m) => store.isCard(m) && all.find((t) => t.id === m.about.task && t.assignee === a.name && (t.status === "todo" || h.begun.has(t.id)));
  const card = busy ? null : unread.map(cardOf).find(Boolean), now = card || (busy && all.length && store.atWork(a.project, a.name, ["doing"], all)[0]);
  return { card, msgs: unread.filter((m) => { const t = cardOf(m); return !t || t === card || (now && store.sameWork(now, t)); }) };
}

// Tour fini, fiche ouverte, personne à attendre : un rappel, une seule fois. S'il s'arrête encore, l'utilisateur est prévenu.
// Sans cela, tout ce qui attend cette fiche s'arrête aussi, en silence.
export function nudge(now = Date.now()) {
  for (const h of hosted.values()) {
    if (!h.worked || h.state !== "idle" || now - h.idleSince < STALL_MS) continue;
    h.worked = false;
    const r = h.record, t = r?.project && !r.lead && store.atWork(r.project, r.name)[0];
    if (!t || t.held || t.nudged >= 2 || overBudget(r) || usage.limitOf(r) || store.shouldWake(store.unread(r.name), r.name) || later.list().some((x) => x.by === r.name) || store.excused(r.project, r.name, t)) continue;
    store.updateTask(r.project, t.id, { nudged: (Number(t.nudged) || 0) + 1 });
    if (!t.nudged) store.send({ from: store.SYSTEM, to: [r.name], type: "request", auto: true, project: r.project, about: { task: t.id, nudge: true }, text: tr("Your card #{0} “{1}” is still open, and nothing holds it up. Verified? Close it (drah_task, status=done). Otherwise finish it now, or say what blocks you: drah_ask to a teammate, drah_send type=help to the user.", t.id, t.title) });
    else store.send({ from: r.name, to: ["user"], type: "help", project: r.project, text: tr("I stopped before finishing “{0}”, and I'm not waiting for anyone. Shall I go on?", t.title), options: [{ label: tr("Go on and finish it"), recommended: true }, { label: tr("Leave it for now") }] });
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
  // Relais automatique (réglage) : à la limite d'un abonnement, un autre prend la suite sans attendre, et rend la place dès qu'elle est levée.
  const relay = (fn) => (l) => setImmediate(() => { try { if (store.settings().relay) fn(l); } catch (e) { console.log(new Date().toISOString(), "[relay]", e.message); } });
  usage.events.on("hit", relay((l) => { const to = freest(l.engine); if (to) limitAction({ engine: l.engine, scope: l.scope, action: "switch", to }); }));
  usage.events.on("lifted", relay((l) => limitAction({ engine: l.engine, action: "back" })));
  usage.events.on("lifted", () => setImmediate(flushQueue)); // abonnement de nouveau disponible : le travail reprend tout seul
  setInterval(() => { usage.tick(); nudge(); pauseIdle(); flushQueue(); }, 30_000).unref();
  // Moteur arrêté en plein travail (coupure, mise à jour) : ce tour-là est remis à son agent, qui reprend où il en était.
  for (const a of store.agents()) if (a.hosted && a.turn?.length) { store.markUnread(a.name, a.turn); store.upsertAgent(a.name, { turn: null, cut: true }); }
  flushQueue(); // messages arrivés pendant que le hub était arrêté
}

// Mise à jour : rien ne part pendant qu'elle s'installe. Relâché, tout ce qui attendait repart.
export function hold(on) { closing = on; if (!on) flushQueue(); }
export function stopAll() { closing = true; for (const h of hosted.values()) h.stop(); }
