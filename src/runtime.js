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
import { watch, changes } from "./watch.js";
import { detectStack, detectRole, projectSkills } from "./detect.js";
import { ENGINES, ENGINE_MODELS, turnCommand, createParser } from "./engines.js";

export { ENGINES, ENGINE_MODELS };

export const events = new EventEmitter();
events.setMaxListeners(100);

export const MODELS = [
  { id: "", label: "Modèle par défaut" },
  { id: "claude-opus-5-6", label: "Opus 5.6" },
  { id: "claude-sonnet-5-6", label: "Sonnet 5.6" },
  { id: "claude-haiku-5-5", label: "Haiku 5.5" },
  { id: "claude-fable-5-2", label: "Fable 5.2" },
];
export const PERMISSION_MODES = [
  { id: "auto", label: "Auto", hint: "Le classifieur de Claude Code valide les actions sûres et bloque les dangereuses." },
  { id: "acceptEdits", label: "Modifs auto", hint: "Les modifications de fichiers passent, le reste te demande." },
  { id: "default", label: "Me demander", hint: "Chaque action sensible attend ton accord, dans l'interface ou sur Telegram." },
  { id: "plan", label: "Lecture seule", hint: "Lit et planifie, ne modifie rien." },
  { id: "bypassPermissions", label: "Tout autoriser", hint: "Aucune question. À réserver aux dossiers jetables." },
];
export const EFFORTS = [
  { id: "", label: "Par défaut" }, { id: "low", label: "Faible", hint: "Rapide et économe." }, { id: "medium", label: "Moyen" },
  { id: "high", label: "Élevé" }, { id: "xhigh", label: "Très élevé" }, { id: "max", label: "Maximal", hint: "Le plus lent et le plus cher." },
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
// Serveur MCP de cette version du bridge : remplace l'entrée « bridge » de la config utilisateur dans les sessions hébergées.
const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "server.js");
// alwaysLoad : outils disponibles d'emblée, sans l'appel ToolSearch que chaque agent faisait en début de session.
const MCP_CONFIG = JSON.stringify({ mcpServers: { bridge: { command: process.execPath, args: [SERVER], alwaysLoad: true } } });

const HOSTED_PROMPT = `Tu es un agent hébergé par Agent Bridge : tu tournes en arrière-plan, sans terminal. Personne ne lit ton texte de sortie directement.
- Quand tu réponds à un message de l'utilisateur, ta réponse finale lui est transmise automatiquement : reste bref et concret.
- Tes messages sont affichés en markdown : une première ligne courte, puis une liste ou un tableau, une idée par ligne.
- Pour parler à un coéquipier, utilise bridge_send. Pour une question dont tu as besoin de la réponse tout de suite, bridge_ask : il répond même s'il est occupé.
- S'il te faut une décision de l'utilisateur, ne la pose pas dans ta réponse finale : bridge_send(to="user", type="help", options=[…]) avec 2 à 4 réponses courtes dont une recommandée, puis arrête-toi ou avance sur ce qui n'en dépend pas.
- Rien à ajouter (merci, bien reçu) ? Réponds par un seul émoji : il devient une réaction sous le message.
- Montre au lieu de décrire : une page locale avec bridge_show, un fichier avec bridge_send(to="user", files=[chemin]).
- Ne devine jamais le comportement d'un autre service : demande à son agent avec bridge_ask.
- Choix technique réversible qui touche d'autres agents : bridge_vote. Produit, argent, sécurité, suppression de données : toujours l'utilisateur.
- Une CI, un déploiement, un long traitement : bridge_later puis termine ton tour, n'attends jamais avec sleep.
- Tiens tes tâches du tableau à jour (bridge_task) : l'utilisateur te regarde travailler.`;

// Consignes de l'utilisateur : celles du projet, communes à l'équipe, puis celles de l'agent.
function custom(r) {
  const p = r.project ? store.projectInfo(r.project).instructions : "";
  return [p && `Consignes de l'utilisateur pour tout le projet :\n${p}`, r.instructions && `Consignes de l'utilisateur pour toi :\n${r.instructions}`].filter(Boolean).map((t) => `\n\n${t}`).join("");
}

// Agent teams natifs : l'agent peut se faire aider par des coéquipiers Claude dans son propre dossier.
const TEAMS_PROMPT = `Tu peux lancer une équipe Claude Code native (agent teams) pour une tâche large qui se découpe en parties indépendantes dans ton dossier (ex. : tests, UI, migration).
- N'en lance pas pour une petite tâche : chaque coéquipier coûte une session complète.
- Tes coéquipiers restent dans ton dossier et ne parlent pas au groupe Agent Bridge : c'est toi qui écris aux autres agents et qui tiens les tâches à jour.
- Ferme l'équipe quand la tâche est terminée.`;

const LEAD_PROMPT = (project) => `Tu es le chef d'équipe du projet « ${project} » dans Agent Bridge. Tu ne codes pas : tu découpes, une fois.
Quand l'utilisateur te soumet une feature :
1. S'il manque une info sur un service, bridge_ask à son agent. Ne devine jamais.
2. Écris le contrat commun (endpoints, payloads, erreurs) avec bridge_note.
3. Crée les tâches avec bridge_task add : une tâche = un agent = un résultat testable, contract=<clé de la note>, et depends_on quand une tâche en attend une autre. Le contrat part avec chaque tâche : inutile de le répéter.
4. N'écris pas aux agents : chaque tâche leur est livrée toute seule dès qu'elle est prête. Termine par un court résumé (qui fait quoi), transmis à l'utilisateur. Puis arrête-toi.
Le déblocage des tâches est automatique : ne suis pas l'avancement, ne relaie pas les « done ». Tu n'interviens de nouveau que si on te sollicite.
Décision humaine nécessaire : bridge_send(to="user", type="help", options=[…]) en une ou deux phrases, avec 2 à 4 réponses courtes dont une recommandée.`;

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
    if (t === "bridge_send") return input.type === "react" ? `Réagit ${short(input.text, 8)}` : `Écrit à ${[].concat(input.to || []).join(", ")}`;
    if (t === "bridge_vote") return input.id ? `Vote (#${input.id})` : `Demande un vote : ${short(input.question, 60)}`;
    if (t === "bridge_show") return `Montre ${short(input.page, 60)}`;
    if (t === "bridge_later") return `Se programme un rappel dans ${input.minutes} min`;
    if (t === "bridge_ask") return `Demande à ${input.to}`;
    if (t === "bridge_task") return input.action === "add" ? `Crée la tâche « ${short(input.title, 50)} »` : input.action === "update" ? `Met à jour la tâche #${input.id}` : "Consulte le tableau";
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
    this.stopping = false; // arrêt demandé, processus pas encore terminé
    this.again = false; // relancer dès que le processus est terminé
    this.fresh = false; // repartir d'une session neuve au prochain démarrage
    this.context = 0; // tokens relus à chaque appel du modèle
    this.idleSince = 0;
    this.subs = new Map(); // sous-agents en cours : appel d'outil → nom affiché
    this.typing = null; // à qui il écrit en ce moment (« … » tant que le destinataire n'est pas connu)
    this.draft = null; // réponse à l'utilisateur en train de s'écrire
    this.args = null; // début des arguments d'un message en cours d'écriture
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
    if (this.turnMode) { if (this.state !== "busy") this.setState("idle"); return; }
    this.applyFresh();
    const r = this.record;
    if (!r?.cwd || !fs.existsSync(r.cwd)) { this.log({ kind: "error", text: `Dossier introuvable : ${r?.cwd}` }); return; }
    const sessionId = r.sessionId || crypto.randomUUID();
    const promptFile = path.join(store.DIR, "runtime", `${this.name}.prompt.md`);
    fs.mkdirSync(path.dirname(promptFile), { recursive: true });
    const teams = !!r.teams && !r.lead;
    fs.writeFileSync(promptFile, `${HOSTED_PROMPT}${r.lead ? `\n\n${LEAD_PROMPT(r.project)}` : teams ? `\n\n${TEAMS_PROMPT}` : ""}${custom(r)}`);
    this.refresh = false;
    const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
      "--permission-mode", r.permissionMode || "auto", "--permission-prompt-tool", "mcp__bridge__bridge_permission",
      "--append-system-prompt-file", promptFile, "--name", this.name, "--mcp-config", MCP_CONFIG,
      "--allowedTools", "mcp__bridge", // ses propres outils d'équipe ne demandent jamais d'autorisation
      ...(r.sessionId ? ["--resume", sessionId] : ["--session-id", sessionId]),
      ...(r.model ? ["--model", r.model] : []),
      ...(r.effort ? ["--effort", r.effort] : []),
      ...(r.autocompact ? ["--autocompact", String(r.autocompact)] : []),
      ...(teams ? ["--teammate-mode", "in-process"] : []),
      ...(r.lead || r.light ? LIGHT() : []),
      ...(r.lead ? ["--tools", "Read,Grep,Glob,ToolSearch"] : [])]; // le chef découpe : ni commandes ni modifications
    fs.mkdirSync(store.ATTACHMENTS, { recursive: true });
    store.upsertAgent(this.name, { sessionId, hosted: true, ...(r.sessionId ? {} : { sessionCost: 0 }) });
    this.setState("starting", "Démarre…");
    this.log({ kind: "system", text: r.sessionId ? "Reprend sa session" : "Démarre une nouvelle session" });
    const env = { ...process.env, BRIDGE_HOSTED: "1", BRIDGE_AGENT: this.name, ...(teams ? { CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS: "1" } : {}) };
    delete env.BRIDGE_CHANNELS;
    if (!teams) delete env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS;
    const fake = process.env.BRIDGE_CLAUDE_BIN; // tests : faux Claude Code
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
      if (pending.length && (!stopping || again)) {
        store.markUnread(this.name, pending.map((m) => m.id));
        if (!again) this.log({ kind: "error", text: `Arrêt inattendu (code ${code}) : le message en cours sera relivré au prochain démarrage.` });
      }
      // Une session reprise qui n'existe plus : on repart sur une session neuve.
      const lost = /No conversation found|session.*not found/i.test(err) && store.exists(this.name);
      if (lost) store.upsertAgent(this.name, { sessionId: null });
      this.setState("stopped");
      this.log({ kind: "system", text: "En pause" });
      if (again || lost) this.start();
      else if (stopping) flushQueue(this.name); // message arrivé pendant l'arrêt
    };
    proc.on("error", (e) => { this.log({ kind: "error", text: `Impossible de lancer claude : ${e.message}` }); if (!proc.pid) gone(null); });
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
      try { for (const ev of this.parse ? this.parse(e) : [e]) this.onEvent(ev); } catch (err) { this.log({ kind: "error", text: `Événement illisible : ${err.message}` }); }
    }
  }

  // Flux partiel : montre qu'un agent écrit, et sa réponse pendant qu'elle s'écrit. Des centaines de lignes par tour :
  // seules celles qui servent sont analysées.
  onPartial(line) {
    const kind = /"event":\{"type":"(\w+)"/.exec(line.slice(0, 160))?.[1];
    if (kind === "content_block_start") {
      const e = JSON.parse(line), b = e.event.content_block;
      if (e.parent_tool_use_id) return; // un sous-agent ne parle pas à l'équipe
      this.args = b.type === "tool_use" && /^mcp__bridge__bridge_(send|ask)$/.test(b.name) ? "" : null;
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
    if (e.type === "assistant") {
      const u = !e.parent_tool_use_id && e.message?.usage; // les sous-agents ont leur propre contexte
      if (u) this.context = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.output_tokens || 0);
      // Un sous-agent travaille dans la même session : ses actions portent son nom, pas celui de l'agent.
      const sub = e.parent_tool_use_id && (this.subs.get(e.parent_tool_use_id) || "sous-agent");
      for (const c of e.message?.content || []) {
        if (c.type === "thinking") { if (this.state === "busy") { this.now = "Réfléchit…"; this.emit("state"); } }
        else if (c.type === "text" && c.text.trim()) this.log({ kind: "say", text: c.text, ...(sub ? { sub } : {}) });
        else if (c.type === "tool_use") {
          const summary = describeTool(c.name, c.input);
          if (c.name === "mcp__bridge__bridge_send" && c.input?.type !== "react" && [].concat(c.input?.to || []).includes("user")) this.sentToUser = true;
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
      // Réponse à l'utilisateur : son texte final est publié dans la conversation, sauf s'il lui a déjà écrit.
      const fromUser = this.pending.find((p) => p.fromUser);
      const answer = !this.sentToUser && e.result?.trim();
      if (fromUser && answer) {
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
        text: `Budget atteint : ${now.cost.toFixed(2)} $ sur ${now.budget} $. Je ne traite plus de message tant que tu ne l'augmentes pas dans mes réglages.` });
    }
  }

  write(obj) { if (this.proc?.stdin.writable) this.proc.stdin.write(JSON.stringify(obj) + "\n"); }

  // Transmet des messages : même en plein travail, Claude Code les intègre au tour en cours.
  deliver(msgs) {
    const text = store.formatDelivery(this.name, msgs);
    const files = [...new Set(msgs.flatMap((m) => m.files || []))];
    this.pending.push(...msgs.map((m) => ({ id: m.id, fromUser: m.from === "user" && store.isTalk(m) })));
    if (this.turnMode) return this.runTurn(msgs, text, files);
    this.write({ type: "user", message: { role: "user", content: [{ type: "text", text: `[Agent Bridge] ${text}${files.length ? `\n\nFichiers joints à ouvrir avec Read : ${files.join(", ")}` : ""}` }] } });
    store.markRead(this.name, msgs.map((m) => m.id));
    this.log({ kind: "inbox", from: [...new Set(msgs.map((m) => m.from))], text: short(msgs.map((m) => m.text).join(" · "), 300) });
    this.setState("busy", "Lit ses messages…");
  }

  // Un tour Gemini/Codex : le prompt système n'existe pas côté CLI, il est donc joint au premier message de la session.
  runTurn(msgs, text, files) {
    this.applyFresh();
    const r = this.record;
    store.markRead(this.name, msgs.map((m) => m.id));
    this.log({ kind: "inbox", from: [...new Set(msgs.map((m) => m.from))], text: short(msgs.map((m) => m.text).join(" · "), 300) });
    if (!r?.cwd || !fs.existsSync(r.cwd)) { this.log({ kind: "error", text: `Dossier introuvable : ${r?.cwd}` }); this.pending = []; return; }
    const intro = r.sessionId && !this.refresh ? "" : `${r.lead ? `${HOSTED_PROMPT}\n\n${LEAD_PROMPT(r.project)}` : HOSTED_PROMPT}${custom(r)}\n\n`;
    this.refresh = false;
    const prompt = `${intro}[Agent Bridge] ${text}${files.length ? `\n\nFichiers joints à lire : ${files.join(", ")}` : ""}`;
    const env = { BRIDGE_HOSTED: "1", BRIDGE_AGENT: this.name, ...(process.env.BRIDGE_DIR ? { BRIDGE_DIR: process.env.BRIDGE_DIR } : {}), ...(process.env.BRIDGE_PORT ? { BRIDGE_PORT: process.env.BRIDGE_PORT } : {}) };
    const { cmd, args, shell } = turnCommand(r.engine, { cwd: r.cwd, server: SERVER, env, model: r.model, mode: r.permissionMode || "auto", resume: r.sessionId, files });
    this.parse = createParser(r.engine);
    this.killed = false;
    this.setState("busy", "Lit ses messages…");
    const proc = spawn(cmd, args, { cwd: r.cwd, env: { ...process.env, ...env }, shell, stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    this.proc = proc;
    let err = "";
    proc.stdout.setEncoding("utf8");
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
      const pause = this.stopping && !this.again;
      this.stopping = this.again = false;
      if (pause) this.setState("stopped"); else flushQueue(this.name);
    });
  }

  interrupt() {
    if (!this.proc) return;
    if (this.turnMode) { this.killed = true; this.log({ kind: "system", text: "Interrompu par l'utilisateur" }); this.proc.kill(); return; }
    this.write({ type: "control_request", request_id: crypto.randomUUID(), request: { subtype: "interrupt" } });
    this.log({ kind: "system", text: "Interrompu par l'utilisateur" });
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
    this.log({ kind: "system", text: "Conversation vidée : nouvelle session" });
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

// Chef d'équipe d'un projet : agent hébergé dans un dossier de travail à lui, sur Opus, qui ne code pas.
export function ensureLead(project) {
  const p = store.slug(project);
  const existing = store.agents().find((a) => a.lead && a.project === p);
  if (existing) return existing.name;
  const dir = path.join(store.LEADS, p);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "README.md"), `# Chef d'équipe du projet ${p}\n\nDossier de travail du chef d'équipe Agent Bridge. Il organise, il ne code pas.\n`);
  const name = store.registerFolder(dir, `chef-${p}`);
  store.upsertAgent(name, { hosted: true, lead: true, model: store.settings().leadModel, permissionMode: "auto", stack: "Chef d'équipe",
    role: `Découpe les problèmes en tâches, répartit le travail et suit le projet ${p}` });
  store.joinProject(p, dir);
  return name;
}

// Questions /btw en cours : asker → agents dont il attend la réponse (rendue par bridge_ask, pas livrée en plus).
export const awaiting = new Map();

// Livraison : chaque message adressé à un agent hébergé lui est transmis ; un agent en pause est relancé.
const waitingStart = new Set();
let closing = false;
export function flushQueue(only) {
  if (closing) return;
  for (const a of store.agents().filter((x) => x.hosted && (!only || x.name === only))) {
    const msgs = store.unread(a.name).filter((m) => !awaiting.get(a.name)?.has(m.from));
    if (!msgs.length) continue;
    if (overBudget(a)) continue; // ses messages l'attendent, l'utilisateur est prévenu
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
    h.log({ kind: "system", text: `Inactif depuis ${min} min : mis en pause` });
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
  setInterval(pauseIdle, 30_000).unref();
  flushQueue(); // messages arrivés pendant que le hub était arrêté
}

export function stopAll() { closing = true; for (const h of hosted.values()) h.stop(); }
