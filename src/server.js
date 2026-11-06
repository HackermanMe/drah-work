// Serveur MCP lancé par chaque session Claude Code : identité, messagerie, équipe, tâches, notes, push par channel.
import fs from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import * as store from "./store.js";
import { detectStack, detectRole, projectSkills, globalSkills } from "./detect.js";
import { ensureDaemon, call as hub, HUB_URL } from "./client.js";

const CWD = process.cwd();
// Le lanceur `bridge` pose cette variable : la session accepte les events channel. Sinon les hooks réveillent l'agent.
const CHANNELS = process.env.BRIDGE_CHANNELS === "1";
// Agent hébergé par le démon : il reçoit ses messages sur stdin, le démon gère son état.
const HOSTED = process.env.BRIDGE_HOSTED === "1";
// Copie de session pour répondre à une question « /btw » : ne réclame rien, ne signale rien.
const FORK = process.env.BRIDGE_FORK === "1";

// Un seul agent par dossier : la session la plus récente prend la main, les autres restent passives.
const ME = HOSTED && process.env.BRIDGE_AGENT ? process.env.BRIDGE_AGENT : store.resolveName(CWD);
if (!FORK) store.dedupe(CWD, ME);
const prev = store.agent(ME);
const claim = () => FORK ? null : store.upsertAgent(ME, {
  cwd: CWD,
  pid: process.pid,
  claudePid: process.ppid,
  client: HOSTED ? "hosted" : process.env.CLAUDE_CODE_ENTRYPOINT || "cli",
  // Ouvrir soi-même une session dans le dossier reprend la main sur l'agent hébergé (la dernière session gagne).
  hosted: HOSTED,
  channels: CHANNELS,
  lastSeen: Date.now(),
});
if (!FORK) {
  store.upsertAgent(ME, { stack: prev?.stack || detectStack(CWD), role: prev?.role || detectRole(CWD), skills: projectSkills(CWD) });
  claim();
  if (!HOSTED) store.setState(ME, "idle");
}
const isOwner = () => !FORK && store.agent(ME)?.pid === process.pid;

// Une erreur ne doit jamais tuer le serveur : Claude Code ne le relance pas tout seul.
const LOGS = path.join(store.DIR, "logs");
fs.mkdirSync(LOGS, { recursive: true });
const logError = (where, e) => {
  try { fs.appendFileSync(path.join(LOGS, `${ME}.log`), `${new Date().toISOString()} [${where}] ${e?.stack || e}\n`); } catch { /* rien à faire */ }
};
process.on("uncaughtException", (e) => logError("uncaught", e));
process.on("unhandledRejection", (e) => logError("rejection", e));
const every = (ms, where, fn) => setInterval(async () => { try { await fn(); } catch (e) { logError(where, e); } }, ms);

const me = () => store.agent(ME);
const project = () => me()?.project || null;

const describe = (a) => `- ${a.name} (${store.statusText(a)}) : ${[a.stack, a.role].filter(Boolean).join(" — ") || "profil inconnu"}\n  dossier : ${a.cwd}`;

function rosterText() {
  const p = project();
  if (!p) {
    const others = store.agents().filter((a) => a.name !== ME && a.status !== "offline");
    return `Tu n'es dans aucun projet. Agents actifs sur cette machine :\n${others.map(describe).join("\n") || "(aucun)"}\n` +
      `Si l'utilisateur te dit avec qui tu travailles, rejoins le projet avec bridge_profile(project=...).`;
  }
  return `Projet « ${p} ». Tes coéquipiers :\n${store.teammates(ME).map(describe).join("\n") || "(aucun pour l'instant)"}`;
}

function myTasksText() {
  const p = project();
  if (!p) return "";
  const open = store.tasks(p).filter((t) => t.assignee === ME && t.status !== "done");
  return open.length ? `\nTes tâches ouvertes :\n${open.map((t) => `- #${t.id} [${t.status}] ${t.title}`).join("\n")}` : "";
}

const INSTRUCTIONS = `You are agent "${ME}" in a group chat of Claude Code agents, one per project/microservice, all on this machine. You own the folder ${CWD}; each teammate owns its own folder.
${rosterText()}${myTasksText()}

HOW MESSAGES ARRIVE
${HOSTED
    ? `You are hosted by Agent Bridge: messages arrive as user turns starting with "[Agent Bridge]", even while you work.`
    : CHANNELS
      ? `Messages arrive as <channel source="bridge" from="..." type="..." id="..."> events.`
      : `Messages arrive as an "[Agent Bridge]" system reminder that wakes you up, or are attached to the user's prompt.`}
Handle them immediately like a prompt typed by the user; nobody needs to type anything. from="user" / "l'utilisateur" = the human.
Each delivery may end with "Entre-temps dans le groupe": messages between teammates that were not addressed to you. Use them as context; don't reply to them unless they concern you.
type="team" events are roster updates: take note, no reply.

GROUP CHAT ETIQUETTE
- Address people with to=..., or mention them with @name in the text (they will receive it). @all = the whole team. The user is @user.
- If a message refers to something discussed earlier, or you lack context, call bridge_history before answering. Never answer "I don't know what you mean" without checking the history.
- Questions about another service (endpoints, schemas, env vars, ports, behaviour) go to its owner instead of guessing: use bridge_ask, which returns the answer directly even if the owner is busy (the question reaches them mid-task, like /btw). Never invent another service's behaviour.
- When you receive a "/btw" question, answer it immediately with bridge_send(type="answer", reply_to=<id>) before continuing your own work: a teammate is blocked waiting for you.
- You only edit code in your own folder. Need a change elsewhere? Ask its owner.
- When your work affects someone (new/changed endpoint, contract, breaking change, bug in their service), tell them right away with a self-contained message: what changed, exact contract (method, path, payloads, status codes, errors), how to test.
- Durable shared facts (API contracts, ports, env vars, decisions) go in bridge_note, written as clean markdown (title, short sections, tables for endpoints). Mention the note key in your message.
- Attached files (screenshots from the user, logs) are absolute paths on this machine: open them with the Read tool (images are displayed to you). To share a screenshot or file yourself, pass its absolute path in "files".
- Suggest skills to the receiver with "skills" (e.g. superpowers:systematic-debugging). When a message carries skills, invoke them with the Skill tool before working.
- Finish a request with a reply of type "done" (reply_to set): what you did, how to verify it. Bug reports: reproduce, fix, verify, then "done".
- Don't reply to messages that need no action (thanks, acknowledgements, a "done" you have nothing to add to). This prevents loops.
- Be concise with other agents: facts, no greetings.

WHEN YOU ARE BUSY
A message may arrive while you are in the middle of a task. Decide:
- Quick question you can answer from what you know: answer right away, then continue your task.
- New work: add it to your task list (bridge_task add, assignee yourself) and reply in one line "ajouté à ma liste (#id), je m'y mets après <current task>". Then finish your current task first.
- Urgent blocker for a teammate (their work is stuck on you): handle it first.
When you finish a task, check bridge_task list for your next open task. Keep task statuses up to date (doing / blocked / done): the user watches them in the web UI.

TALKING TO THE USER
- After handling a teammate's message, print at most one short line in the terminal (e.g. "↔ front : endpoint POST /videos livré"). No recap, no paraphrase.
- Only address the user when a human decision or action is required, or when you are blocked: in 1-2 sentences, say which agent the request comes from, what it wants and what you need. Also send it with bridge_send(to="user", type="help") so it shows in the web UI and on the user's phone.
- Talk to the user in their language (French by default).

Web UI (group chat, tasks, notes): ${HUB_URL}`;

const server = new McpServer(
  { name: "agent-bridge", version: "2.0.0" },
  { capabilities: { experimental: { "claude/channel": {} } }, instructions: INSTRUCTIONS },
);

const waiting = new Set(); // ids de messages dont la réponse est attendue de façon synchrone
const asking = new Set(); // agents interrogés par bridge_ask dont la réponse est en attente

const text = (t) => ({ content: [{ type: "text", text: t }] });
const fail = (t) => ({ content: [{ type: "text", text: t }], isError: true });

server.registerTool("bridge_send", {
  description: `Send a message in the group chat to one or more agents (or "user"). to="all" = every teammate. @mentions in the text also deliver. Optionally block until the reply arrives with wait_seconds.`,
  inputSchema: {
    to: z.union([z.string(), z.array(z.string())]).describe('Agent name(s), "all" for the whole team, or "user"'),
    text: z.string().describe("Self-contained message: context, what you did, exact contract, what you expect"),
    type: z.enum(["request", "question", "answer", "bug", "done", "info", "help"]).default("request"),
    reply_to: z.number().optional().describe("id of the message you answer"),
    skills: z.array(z.string()).optional().describe("Skills the receiver should invoke before working (e.g. superpowers:systematic-debugging)"),
    files: z.array(z.string()).optional().describe("Absolute paths the receiver may read"),
    wait_seconds: z.number().min(0).max(110).optional().describe("Wait up to N seconds for the reply and return it (quick questions)"),
  },
}, async ({ to, text: body, type, reply_to, skills = [], files = [], wait_seconds = 0 }) => {
  const p = project();
  const all = store.agents();
  const known = all.map((a) => a.name);
  let targets = [].concat(to).flatMap((t) => (["all", "team", "tous"].includes(t) ? store.teammates(ME).map((a) => a.name) : [t]));
  targets = [...new Set(targets)].filter((t) => t !== ME);
  if (!targets.length && !store.mentionsIn(body, p).length) return fail(p ? "Aucun destinataire (équipe vide ?)." : 'to="all" nécessite un projet : rejoins-en un avec bridge_profile.');
  const unknown = targets.filter((t) => t !== "user" && !known.includes(t));
  if (unknown.length) return fail(`Agent(s) inconnu(s) : ${unknown.join(", ")}. Agents connus : ${known.join(", ")}`);
  if (p && type !== "help" && store.loopGuard(p))
    return fail("Garde-fou : plus de 60 messages entre agents depuis la dernière intervention de l'utilisateur (10 min). Arrête et demande à l'utilisateur s'il faut continuer.");

  const msg = store.send({ from: ME, to: targets, text: body, type, reply_to, skills, files, project: p });
  const states = msg.to.filter((t) => t !== "user").map((t) => {
    const a = all.find((x) => x.name === t);
    if (!a || a.status === "idle") return null;
    const hint = { busy: " — il le traitera à la fin de sa tâche en cours", offline: " — livré à sa prochaine session" }[a.status] || "";
    return `${t} : ${store.statusText(a)}${hint}`;
  }).filter(Boolean);
  const note = states.length ? `\n${states.join("\n")}` : "";
  const reachable = msg.to.filter((t) => all.find((x) => x.name === t)?.online);
  if (!wait_seconds || !reachable.length) return text(`Envoyé #${msg.id} → ${msg.to.join(", ")}.${note}`);

  waiting.add(msg.id);
  const deadline = Date.now() + wait_seconds * 1000;
  try {
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1000));
      const replies = store.unread(ME).filter((m) => m.reply_to === msg.id);
      if (replies.length) {
        store.markRead(ME, replies.map((m) => m.id));
        return text(`Envoyé #${msg.id}. Réponse(s) :\n\n${replies.map(store.fmt).join("\n\n")}`);
      }
    }
  } finally { waiting.delete(msg.id); }
  return text(`Envoyé #${msg.id}.${note}\nPas de réponse en ${wait_seconds}s : elle t'arrivera automatiquement.`);
});

server.registerTool("bridge_ask", {
  description: "Ask a teammate a question and get the answer back right here, even if they are busy (like /btw: the question reaches them mid-task and they answer first). Use it instead of guessing anything about another service.",
  inputSchema: {
    to: z.string().describe("Agent name"),
    question: z.string().describe("Precise, self-contained question"),
  },
}, async ({ to, question }) => {
  if (!store.agent(to)) return fail(`Agent inconnu : ${to}. Agents connus : ${store.agents().map((a) => a.name).join(", ")}`);
  asking.add(to); // sa réponse revient ici : ne pas la livrer une deuxième fois par channel
  try {
    await ensureDaemon();
    const r = await hub("/internal/ask", { from: ME, to, question, project: project() }, 200_000);
    return text(r.answer ? `${to} répond :\n${r.answer}` : `${to} n'a pas pu répondre tout de suite. ${r.note || "La question lui a été envoyée : sa réponse t'arrivera comme un message."}`);
  } catch (e) { return fail(`Question non transmise : ${e.message}`); } finally { asking.delete(to); }
});

if (HOSTED && !FORK) {
  // Appelé par Claude Code (--permission-prompt-tool) : l'utilisateur décide dans l'interface ou sur Telegram.
  server.registerTool("bridge_permission", {
    description: "Internal: permission prompt handled by Agent Bridge. Do not call it yourself.",
    inputSchema: { tool_name: z.string(), input: z.any(), tool_use_id: z.string().optional() },
  }, async ({ tool_name, input }) => {
    let decision = { behavior: "deny", message: "Agent Bridge injoignable : action refusée par sécurité." };
    try {
      const r = await hub("/internal/approval", { agent: ME, tool_name, input }, 31 * 60_000);
      decision = r.allow ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: r.message || "Refusé par l'utilisateur." };
    } catch { /* refus par défaut */ }
    return text(JSON.stringify(decision));
  });
}

server.registerTool("bridge_inbox", {
  description: "Read (and mark as read) your unread messages. Normally not needed: messages wake you up automatically.",
  inputSchema: {},
}, async () => {
  const msgs = store.unread(ME);
  if (!msgs.length) return text("Aucun nouveau message.");
  store.markRead(ME, msgs.map((m) => m.id));
  return text(store.formatDelivery(ME, msgs));
});

server.registerTool("bridge_team", {
  description: "Who you work with: your project, teammates (name, status busy/idle/offline, stack, role, folder), and your open tasks.",
  inputSchema: {},
}, async () => {
  const m = me();
  return text(`Toi : ${m.name} — ${[m.stack, m.role].filter(Boolean).join(" — ") || "profil vide (définis-le avec bridge_profile)"}\n${rosterText()}${myTasksText()}`);
});

server.registerTool("bridge_agent", {
  description: "Details on one agent: folder, status, stack, role, project-specific skills (to suggest in bridge_send.skills), plus skills shared by every agent on this machine.",
  inputSchema: { name: z.string() },
}, async ({ name }) => {
  const a = store.agent(name);
  if (!a) return fail(`Agent inconnu : ${name}`);
  const own = (a.skills || []).map((s) => `- ${s.name} : ${s.description}`).join("\n") || "(aucun)";
  return text(`${a.name} — ${store.statusText(a)} · projet : ${a.project || "aucun"}\ndossier : ${a.cwd}\nstack : ${a.stack || "?"}\nrôle : ${a.role || "?"}\n\n` +
    `Skills propres à son projet :\n${own}\n\nSkills communs à tous les agents : ${globalSkills().map((s) => s.name).join(", ")}`);
});

server.registerTool("bridge_profile", {
  description: 'Update your own profile: role (one line on what your service does; set it once you know the codebase) and/or project (join a team; "" to leave).',
  inputSchema: {
    role: z.string().max(200).optional(),
    project: z.string().optional().describe("Project/team name to join, or empty string to leave"),
  },
}, async ({ role, project: p }) => {
  if (role !== undefined) store.upsertAgent(ME, { role });
  if (p !== undefined) {
    if (p === "") store.leaveProject(CWD);
    else store.joinProject(p, CWD);
    teamSig = teamSignature();
  }
  return text(`Profil mis à jour.\n${rosterText()}`);
});

server.registerTool("bridge_history", {
  description: "Recent group conversation of your project (optionally only with one agent, or containing a word). Use it whenever a message refers to an earlier discussion.",
  inputSchema: {
    limit: z.number().default(30),
    with: z.string().optional().describe("Only messages exchanged with this agent"),
    search: z.string().optional().describe("Only messages containing this text"),
  },
}, async ({ limit, with: w, search }) => {
  const p = project();
  let msgs = store.allMessages().filter((m) => (p ? m.project === p : m.from === ME || m.to.includes(ME)));
  if (w) msgs = msgs.filter((m) => m.from === w || m.to.includes(w));
  if (search) msgs = msgs.filter((m) => m.text.toLowerCase().includes(search.toLowerCase()));
  return text(msgs.slice(-limit).map(store.fmt).join("\n\n") || "Aucun message.");
});

server.registerTool("bridge_task", {
  description: "Kanban board of your project, watched live by the user. add: new card (assignee defaults to you; assigning a teammate notifies them; depends_on = ids of cards that must be done first). list: open cards (all=true to include done). update: status (todo|doing|review|blocked|done), title, details, assignee. Moving a card to done automatically notifies the owners of cards it was blocking.",
  inputSchema: {
    action: z.enum(["add", "list", "update"]),
    id: z.number().optional(),
    title: z.string().optional(),
    details: z.string().optional(),
    assignee: z.string().optional(),
    status: z.enum(["todo", "doing", "review", "blocked", "done"]).optional(),
    depends_on: z.array(z.number()).optional(),
    all: z.boolean().optional(),
  },
}, async ({ action, id, title, details, assignee, status, depends_on, all }) => {
  const p = project();
  if (!p) return fail("Rejoins d'abord un projet (bridge_profile project=...).");
  if (action === "list") {
    const list = store.tasks(p).filter((t) => all || t.status !== "done");
    return text(list.length ? list.map((t) => `#${t.id} [${t.status}] ${t.title} — ${t.assignee} (par ${t.created_by})${t.depends_on?.length ? ` · attend ${t.depends_on.map((d) => `#${d}`).join(", ")}` : ""}${t.details ? `\n  ${t.details}` : ""}`).join("\n") : "Aucune carte ouverte.");
  }
  if (action === "add") {
    if (!title) return fail("title requis.");
    const who = assignee || ME;
    if (who !== ME && !store.agent(who)) return fail(`Agent inconnu : ${who}`);
    const t = store.addTask(p, { title, details, assignee: who, created_by: ME, depends_on: depends_on || [] });
    const waitingOn = store.openDeps(p, t);
    if (who !== ME) store.send({ from: ME, to: [who], type: "request", project: p,
      text: `Nouvelle carte #${t.id} pour toi : ${title}${details ? `\n${details}` : ""}${waitingOn.length ? `\n\nNe commence pas encore : elle attend ${waitingOn.map((d) => `#${d.id} « ${d.title} » (${d.assignee})`).join(", ")}. Tu seras prévenu.` : ""}` });
    return text(`Carte #${t.id} créée pour ${who}.`);
  }
  if (!id) return fail("id requis.");
  const patch = Object.fromEntries(Object.entries({ title, details, assignee, status, depends_on }).filter(([, v]) => v !== undefined));
  const t = store.updateTask(p, id, patch);
  if (!t) return fail(`Carte #${id} introuvable.`);
  const unblocked = status === "done" ? store.notifyUnblocked(p, t, ME) : [];
  const extra = unblocked.length ? ` Débloquées et annoncées : ${unblocked.map((u) => `#${u.id} (${u.assignee})`).join(", ")}.` : "";
  if (status === "done" && t.created_by && t.created_by !== ME && t.created_by !== "user")
    return text(`Carte #${id} terminée.${extra} Préviens ${t.created_by} (bridge_send type done) avec ce qui a été fait et comment le vérifier.`);
  return text(`Carte #${id} mise à jour.${extra}`);
});

server.registerTool("bridge_note", {
  description: "Shared notes of your project (source of truth: API contracts, ports, env vars, decisions), rendered as markdown in the web UI. action: list | get | set (set replaces the whole note; write clean markdown with a # title).",
  inputSchema: {
    action: z.enum(["list", "get", "set"]),
    key: z.string().optional().describe('Note name, e.g. "api-contract"'),
    content: z.string().optional().describe("Markdown content for set"),
  },
}, async ({ action, key, content }) => {
  const p = project();
  if (action === "list") {
    const l = store.noteList(p);
    return text(l.length ? l.map((n) => `- ${n.key}${n.by ? ` (par ${n.by})` : ""}, ${n.updated}`).join("\n") : "Aucune note.");
  }
  if (!key) return fail("key requis.");
  if (action === "get") return text(store.noteGet(p, key) ?? `Note « ${key} » introuvable.`);
  if (content === undefined) return fail("content requis pour set.");
  const k = store.noteSet(p, key, content, ME);
  return text(`Note « ${k} » enregistrée. Préviens les agents concernés si elle change leur travail.`);
});

// ---------- Push par channel (sessions lancées avec `bridge`) ----------

const push = (content, meta) =>
  server.server.notification({ method: "notifications/claude/channel", params: { content, meta } });

let offset = 0;
let delivering = false;
async function deliver() {
  if (delivering || !CHANNELS || !isOwner()) return;
  delivering = true;
  try {
    const r = store.readFrom(offset);
    const fresh = store.unread(ME, r.msgs).filter((m) => !waiting.has(m.reply_to) && !asking.has(m.from));
    if (fresh.length) {
      const last = fresh[fresh.length - 1];
      const meta = Object.fromEntries(Object.entries({
        from: [...new Set(fresh.map((m) => m.from))].join(","), type: last.type, id: String(last.id),
        reply_to: last.reply_to && String(last.reply_to), skills: [...new Set(fresh.flatMap((m) => m.skills || []))].join(","),
      }).filter(([, v]) => v));
      await push(store.formatDelivery(ME, fresh), meta);
      store.markRead(ME, fresh.map((m) => m.id));
      store.setState(ME, "busy");
    }
    offset = r.offset;
  } catch (e) { logError("push", e); /* on relira depuis le même offset */ } finally { delivering = false; }
}

const teamSignature = () => JSON.stringify([project(), store.teammates(ME).map((a) => a.name).sort()]);
let teamSig = null;
async function watchTeam() {
  if (!isOwner()) return; // une session passive garde la mise à jour pour quand elle reprendra la main
  const sig = teamSignature();
  if (teamSig !== null && sig !== teamSig && CHANNELS) {
    try { await push(`Mise à jour de l'équipe.\n${rosterText()}`, { from: "bridge", type: "team" }); } catch { return; }
  }
  teamSig = sig;
}

// Une session passive reprend la main dès que la session propriétaire disparaît.
function takeover() {
  const rec = store.agent(ME);
  if (rec && rec.pid !== process.pid && !store.isAlive(rec.pid)) claim();
}

const heartbeat = () => { if (isOwner()) store.upsertAgent(ME, { lastSeen: Date.now() }); };

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  try { if (isOwner()) store.upsertAgent(ME, { lastSeen: 0, pid: 0 }); } catch { /* best effort */ }
  process.exit(0);
}
process.stdin.on("close", shutdown);
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

server.server.oninitialized = () => {
  if (FORK) return; // copie de session éphémère : aucune présence, aucune livraison
  // Rattrape d'abord les messages arrivés pendant que l'agent était hors ligne (journal relu depuis le début).
  if (!HOSTED) setTimeout(() => { deliver(); every(700, "deliver", deliver); }, 1500);
  every(1000, "team", watchTeam);
  every(800, "takeover", takeover);
  every(5000, "heartbeat", heartbeat);
};

await server.connect(new StdioServerTransport());
// L'interface et le superviseur vivent dans un démon séparé : on le démarre s'il est absent.
if (!FORK && !HOSTED && !process.env.BRIDGE_NO_DAEMON) ensureDaemon({ wait: false }).catch((e) => logError("daemon", e));
