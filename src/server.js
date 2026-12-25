// Serveur MCP lancé par chaque session Claude Code : identité, messagerie, équipe, tâches, notes, push par channel.
import fs from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import * as store from "./store.js";
import * as votes from "./votes.js";
import * as later from "./later.js";
import { capture, localUrl } from "./show.js";
import { detectStack, detectRole, projectSkills, globalSkills } from "./detect.js";
import { ensureDaemon, call as hub, HUB_URL } from "./client.js";
import { watch, changes } from "./watch.js";

// Le relecteur travaille dans le dossier d'un agent et peut lire sa configuration : il ne doit jamais parler à sa place.
if (process.env.BRIDGE_REVIEWER === "1") process.exit(0);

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
  ...(HOSTED ? {} : { cwd: CWD }), // hébergé : son dossier est déjà connu, et tous les outils ne nous lancent pas dedans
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
const isOwner = () => !FORK && store.card(ME)?.pid === process.pid;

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

const describe = (a) => `- ${a.name} (${store.statusText(a)}) : ${[a.stack, a.role].filter(Boolean).join(" — ") || "profil inconnu"}\n  ${a.remote ? `machine : ${a.remote}` : `dossier : ${a.cwd}`}`;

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

const HOW = HOSTED
  ? `Messages arrive as user turns starting with "[Agent Bridge]", even while you work.`
  : CHANNELS
    ? `Messages arrive as <channel source="bridge"> events.`
    : `Messages arrive as an "[Agent Bridge]" reminder or attached to the user's prompt.`;

// Instructions courtes : elles sont injectées dans chaque session. Les règles détaillées sont dans bridge_help.
const INSTRUCTIONS = project()
  ? `You are agent "${ME}" (folder ${CWD}) in project "${project()}" of Agent Bridge.
${rosterText()}${myTasksText()}
${HOW} Handle them like a user prompt. from="user" = the human.
Rules: edit only your folder; ask owners (bridge_ask) instead of guessing other services; contract-first: a cross-service change starts with its contract in bridge_note (producer writes it before coding), cards reference it (contract=key); code against the contract, ask only what it doesn't say, then get the answer written into it; finish requests with type="done" + how to verify; never reply to done/info/thanks; be terse, no greetings; format messages in markdown, one idea per line: lists for steps, a table for endpoints, \`code\` for paths and fields; keep your cards updated (bridge_task). Reversible technical choice affecting teammates: bridge_vote; product, money, security, data deletion: the human. Human decision needed: bridge_send(to="user", type="help", options=[...]), one question in 1-2 sentences, 2-4 short answers, the one you'd pick recommended.
Details: bridge_help. Web UI: ${HUB_URL}`
  : `You are agent "${ME}" of Agent Bridge, in no project yet: ignore the bridge tools unless the user asks to join a team (bridge_profile(project=...)).`;

const HELP = `AGENT BRIDGE — DETAILED RULES
- Address with to=... or @name; @all = team; @user = the human.
- Missing context about an earlier exchange: bridge_history before answering.
- Questions about another service (endpoints, schemas, env, ports): bridge_ask — returns the answer even if the owner is busy. A "/btw" question addressed to you: answer at once with bridge_send(type="answer", reply_to=<id>), then resume.
- When your change affects someone: one self-contained message (method, path, payloads, status codes, errors, how to test), contract in bridge_note (markdown, tables), mention the note key.
- Message format (rendered as markdown in the web UI and on Telegram): a short first line saying what it is, then a list or a table; never several numbered points run together in one paragraph.
- Attached files are absolute paths: open with Read. Share files via "files" (screenshots, reports, exports: shown to the human in the chat). Messages may carry "skills": invoke them first.
- Instead of "ok"/"thanks": bridge_send(type="react", text="👍", reply_to=<id>). It wakes no one.
- Reviewing or reusing a teammate's work: bridge_task action="diff" shows what a card changed, without waking them.
- Votes: only the teammates the choice affects; your option first. The result reaches you as a message and is applied at once; the human may change it later. Past decisions: bridge_note get "decisions".
- Waiting for CI, a deploy, a long job: bridge_later, then end your turn.
- Busy and new work arrives: bridge_task add (assignee you), reply "ajouté (#id)", finish current task first. Urgent blocker for a teammate: handle first.
- Asking the human (type="help"): one decision per message; options are one-click replies, so each label must make sense alone ("Garder Apple Pay", not "Option A"; "Oui"/"Non" for a yes/no question). Mark recommended the one you would choose. options=[] only when the answer cannot be guessed (a key, a name).
- Contract-first: the contract note is the single source of truth between services. Changing it (bridge_note set) bumps its version and automatically notifies owners of open cards that reference it: don't send a separate message.
- Moving a card to done automatically notifies cards that depended on it: no need to relay.
- Messages of type done/info don't wake you; they come with your next delivery.
- Terminal: at most one short line after handling a teammate's message. Talk to the user in French.`;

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
    type: z.enum(["request", "question", "answer", "bug", "done", "info", "help", "react"]).default("request").describe('"react": text is a single emoji put under message reply_to, wakes no one'),
    reply_to: z.number().optional().describe("id of the message you answer"),
    options: z.array(z.object({
      label: z.string().describe("Answer sent back as is, understandable alone, 50 characters max"),
      detail: z.string().optional().describe("Consequence in a few words"),
      recommended: z.boolean().optional().describe("true on the one you would pick"),
    })).optional().describe('Only to="user": 2-4 one-click answers. Required with type="help" ([] if the answer must be free text)'),
    skills: z.array(z.string()).optional().describe("Skills the receiver should invoke before working (e.g. superpowers:systematic-debugging)"),
    files: z.array(z.string()).optional().describe("Paths of files the receiver may open; shown in the chat when sent to the user (images, video, audio, pdf, text, code)"),
    wait_seconds: z.number().min(0).max(110).optional().describe("Wait up to N seconds for the reply and return it (quick questions)"),
  },
}, async ({ to, text: body, type, reply_to, options, skills = [], files = [], wait_seconds = 0 }) => {
  const p = project();
  if (type === "react") {
    if (!reply_to) return fail("reply_to requis : l'id du message auquel tu réagis.");
    try { store.react({ from: ME, on: reply_to, emoji: body.trim() }); return text("Réaction ajoutée."); } catch (e) { return fail(e.message); }
  }
  const all = store.agents();
  const known = all.map((a) => a.name);
  let targets = [].concat(to).flatMap((t) => (["all", "team", "tous"].includes(t) ? store.teammates(ME).map((a) => a.name) : [t]));
  targets = [...new Set(targets)].filter((t) => t !== ME);
  if (!targets.length && !store.mentionsIn(body, p).length) return fail(p ? "Aucun destinataire (équipe vide ?)." : 'to="all" nécessite un projet : rejoins-en un avec bridge_profile.');
  const unknown = targets.filter((t) => t !== "user" && !known.includes(t));
  if (unknown.length) return fail(`Agent(s) inconnu(s) : ${unknown.join(", ")}. Agents connus : ${known.join(", ")}`);
  if (p && type !== "help" && store.loopGuard(p))
    return fail("Garde-fou : plus de 60 messages entre agents depuis la dernière intervention de l'utilisateur (10 min). Arrête et demande à l'utilisateur s'il faut continuer.");

  // Une décision se prend en un clic : l'agent propose toujours des réponses, ou dit que la réponse est libre.
  const choices = targets.includes("user") ? store.cleanChoices(options) : [];
  if (choices.length) type = "help";
  if (type === "help" && targets.includes("user") && !options)
    return fail('Ajoute options : 2 à 4 réponses courtes, prêtes à cliquer ("Oui"/"Non" si ça suffit), avec recommended=true sur celle que tu choisirais. options=[] si la réponse est forcément libre.');

  // Vu par l'utilisateur ou par une autre machine : une copie part dans la discussion. Entre voisins, le chemin suffit.
  const shown = targets.some((t) => t === "user" || t.startsWith("user@") || all.find((a) => a.name === t)?.remote);
  try { files = files.map((f) => (shown ? store.shareFile(f, CWD) : path.resolve(CWD, f))); } catch (e) { return fail(e.message); }
  const msg = store.send({ from: ME, to: targets, text: body, type, reply_to, skills, files, project: p, options: choices });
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
  if (project() && store.loopGuard(project())) return fail("Garde-fou : plus de 60 messages entre agents depuis la dernière intervention de l'utilisateur (10 min). Arrête et demande à l'utilisateur s'il faut continuer.");
  asking.add(to); // sa réponse revient ici : ne pas la livrer une deuxième fois par channel
  try {
    await ensureDaemon();
    const r = await hub("/internal/ask", { from: ME, to, question, project: project() }, 200_000);
    return text(r.answer ? `${to} répond :\n${r.answer}` : `${to} n'a pas pu répondre tout de suite. ${r.note || "La question lui a été envoyée : sa réponse t'arrivera comme un message."}`);
  } catch (e) { return fail(`Question non transmise : ${e.message}`); } finally { asking.delete(to); }
});

server.registerTool("bridge_vote", {
  description: "Settle a reversible technical choice with the teammates it affects (library, format, naming, who does what). Never product, money, security, data deletion or anything hard to undo: ask the human. Open: question + options (2-4, yours first) + voters; go on with what doesn't depend on it or end your turn, the result wakes you. Vote: id + choice + why.",
  inputSchema: {
    question: z.string().max(400).optional().describe("Self-contained question"),
    options: z.array(z.string()).optional().describe("2-4 short answers, understandable alone, yours first"),
    voters: z.array(z.string()).optional().describe("Only the teammates affected (5 max): each one costs a turn"),
    id: z.number().optional().describe("To vote: id of the vote"),
    choice: z.number().optional().describe("To vote: option number, starting at 1"),
    why: z.string().max(300).optional().describe("To vote: one sentence"),
  },
}, async ({ question, options, voters, id, choice, why }) => {
  const p = project();
  if (!p) return fail("Rejoins d'abord un projet (bridge_profile project=...).");
  try {
    if (id) { votes.cast({ from: ME, id, choice, why }); return text("Voix enregistrée. Reprends ton travail : le résultat t'arrivera avec ton prochain message."); }
    if (store.loopGuard(p)) return fail("Garde-fou : trop de messages entre agents depuis la dernière intervention de l'utilisateur. Tranche toi-même ou demande-lui.");
    const v = votes.open({ from: ME, project: p, question, options, voters });
    return text(`Vote #${v.id} ouvert (${v.to.join(", ")}), 10 minutes au plus. Le résultat te réveillera : continue ce qui n'en dépend pas, ou termine ton tour.`);
  } catch (e) { return fail(e.message); }
});

server.registerTool("bridge_show", {
  description: "Take a screenshot of a page you are building (local URL, or an HTML/image file of your folder), post it in the chat for the user, and see it yourself. Use it to show UI work or check it visually.",
  inputSchema: {
    page: z.string().describe("http://localhost:5173/login, or a path in your folder"),
    caption: z.string().max(300).optional().describe("One line shown with the picture"),
    width: z.number().optional().describe("Default 1280; 390 for a phone"),
    height: z.number().optional().describe("Default 800"),
    private: z.boolean().optional().describe("true: only for you, not posted"),
  },
}, async ({ page, caption, width, height, private: mine }) => {
  try {
    const url = localUrl(page, CWD), file = await capture(url, { width, height, name: `ecran-${ME}` });
    if (!mine) store.send({ from: ME, to: ["user"], type: "info", text: caption || `Capture de ${page}`, files: [file], project: project() });
    return { content: [{ type: "text", text: mine ? "Capture (non publiée) :" : "Capture publiée dans la discussion :" }, { type: "image", data: fs.readFileSync(file).toString("base64"), mimeType: "image/png" }] };
  } catch (e) { return fail(e.message); }
});

server.registerTool("bridge_later", {
  description: "Get woken up later with a reminder (CI, deploy, long job) instead of waiting or polling. Then end your turn.",
  inputSchema: { minutes: z.number().min(1).max(1440), text: z.string().max(1000).describe("What to check then, self-contained") },
}, async ({ minutes, text: body }) => {
  try {
    const r = later.add({ to: ME, by: ME, text: body, at: Date.now() + minutes * 60_000, project: project() });
    return text(`Rappel programmé à ${new Date(r.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}. Termine ton tour : il te réveillera.`);
  } catch (e) { return fail(e.message); }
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

server.registerTool("bridge_help", {
  description: "Detailed collaboration rules of Agent Bridge. Call only when unsure how to behave.",
  inputSchema: {},
}, async () => text(HELP));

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
  return text(`${a.name} — ${store.statusText(a)} · projet : ${a.project || "aucun"}\n${a.remote ? `machine : ${a.remote}` : `dossier : ${a.cwd}`}\nstack : ${a.stack || "?"}\nrôle : ${a.role || "?"}\n\n` +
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
  let msgs = store.allMessages().filter((m) => store.isTalk(m) && (p ? m.project === p : m.from === ME || m.to.includes(ME)));
  if (w) msgs = msgs.filter((m) => m.from === w || m.to.includes(w));
  if (search) msgs = msgs.filter((m) => m.text.toLowerCase().includes(search.toLowerCase()));
  return text(msgs.slice(-limit).map(store.fmt).join("\n\n") || "Aucun message.");
});

server.registerTool("bridge_task", {
  description: "Kanban board of your project, watched live by the user. add: new card (assignee defaults to you; assigning a teammate notifies them; depends_on = ids of cards that must be done first: the card is delivered to its assignee only once they are). list: open cards (all=true to include done). update: status (todo|doing|review|blocked|done), title, details, assignee. Moving a card to done automatically notifies the owners of cards it was blocking. diff: what a card changed in the code (id; path = only that file). comment = short answer to a review, sent with status review. contract = key of the bridge_note the card implements: it is sent with the card, and its owner is notified automatically when it changes.",
  inputSchema: {
    action: z.enum(["add", "list", "update", "diff"]),
    id: z.number().optional(),
    path: z.string().optional(),
    title: z.string().optional(),
    details: z.string().optional(),
    assignee: z.string().optional(),
    status: z.enum(["todo", "doing", "review", "blocked", "done"]).optional(),
    depends_on: z.array(z.number()).optional(),
    contract: z.string().optional().describe("Key of the contract note this card implements"),
    comment: z.string().max(2000).optional().describe("With status=review after a review: what you fixed, what you reject and why"),
    all: z.boolean().optional(),
  },
}, async ({ action, id, path: only, title, details, assignee, status, depends_on, contract, comment, all }) => {
  const p = project();
  if (!p) return fail("Rejoins d'abord un projet (bridge_profile project=...).");
  if (action === "list") {
    const list = store.tasks(p).filter((t) => all || t.status !== "done");
    return text(list.length ? list.map((t) => `#${t.id} [${t.status}] ${t.title} — ${t.assignee} (par ${t.created_by})${t.depends_on?.length ? ` · attend ${t.depends_on.map((d) => `#${d}`).join(", ")}` : ""}${t.contract ? ` · contrat ${t.contract}` : ""}${t.details ? `\n  ${t.details}` : ""}`).join("\n") : "Aucune tâche ouverte.");
  }
  if (action === "add") {
    if (!title) return fail("title requis.");
    const who = assignee || ME;
    if (who !== ME && !store.agent(who)) return fail(`Agent inconnu : ${who}`);
    const t = store.addTask(p, { title, details, assignee: who, created_by: ME, depends_on: depends_on || [], contract });
    const waitingOn = store.announceTask(p, t, ME);
    return text(`Tâche #${t.id} créée pour ${who}.${waitingOn.length ? ` Elle lui sera livrée quand ${waitingOn.map((d) => `#${d.id}`).join(", ")} sera terminée.` : ""}`);
  }
  if (!id) return fail("id requis.");
  if (action === "diff") {
    try { await ensureDaemon(); return text(diffText(await hub(`/api/diff?project=${encodeURIComponent(p)}&id=${id}`, undefined, 30_000), only)); } catch (e) { return fail(e.message); }
  }
  const patch = Object.fromEntries(Object.entries({ title, details, assignee, status, depends_on, contract, comment }).filter(([, v]) => v !== undefined));
  if (assignee && assignee !== ME && !store.agent(assignee)) return fail(`Agent inconnu : ${assignee}`);
  const r = store.changeTask(p, id, patch, ME);
  if (!r) return fail(`Tâche #${id} introuvable.`);
  const { task: t, unblocked } = r;
  if (r.reviewing) return text(`Tâche #${id} en relecture automatique. N'attends pas : les corrections éventuelles t'arriveront comme un message, et elle passera seule en « done » si tout va bien.`);
  const extra = unblocked.length ? ` Débloquées et annoncées : ${unblocked.map((u) => `#${u.id} (${u.assignee})`).join(", ")}.` : "";
  if (t.status === "done" && status === "done" && t.created_by && t.created_by !== ME && t.created_by !== "user" && !store.agent(t.created_by)?.lead)
    return text(`Tâche #${id} terminée.${extra} Préviens ${t.created_by} (bridge_send type done) avec ce qui a été fait et comment le vérifier.`);
  return text(`Tâche #${id} mise à jour.${extra}`);
});

// Modifications d'une tâche, coupées : la liste des fichiers d'abord, puis le code dans la limite de ce qui se lit bien.
function diffText(d, only) {
  if (d.error) return d.error;
  const files = (d.files || []).filter((f) => !only || f.path === only || f.path.endsWith(`/${only}`));
  if (!files.length) return only ? `Aucune modification dans « ${only} ». Fichiers modifiés : ${(d.files || []).map((f) => f.path).join(", ") || "aucun"}` : "Aucune modification.";
  let left = 14_000;
  const body = files.filter((f) => f.patch && !f.generated).map((f) => { if (left <= 0) return null; const t = f.patch.slice(0, left); left -= t.length; return `--- ${f.path}\n${t}${t.length < f.patch.length ? "\n… (coupé : demande ce fichier seul avec path)" : ""}`; }).filter(Boolean);
  return `${files.map((f) => `${f.path} (+${f.add} -${f.del})`).join("\n")}\n\n${body.join("\n\n")}`;
}

server.registerTool("bridge_note", {
  description: "Shared notes of your project (source of truth: API contracts, ports, env vars), rendered as markdown in the web UI. Note decisions: what the team voted and the human decided (automatic, read-only). action: list | get | set (set replaces the whole note; write clean markdown with a # title).",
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
  if (store.slug(key) === "decisions" && store.noteGet(p, key) === null) {
    if (action === "set") return fail("Cette note est tenue automatiquement (votes et réponses de l'utilisateur).");
    return text(votes.decisions(p).slice(0, 40).map((d) => `- ${d.ts.slice(0, 10)} · ${d.question.split("\n")[0].slice(0, 200)} → ${d.answer} (${d.by === "user" ? "l'utilisateur" : d.by})`).join("\n") || "Aucune décision pour l'instant.");
  }
  if (action === "get") return text(store.noteGet(p, key) ?? `Note « ${key} » introuvable.`);
  if (content === undefined) return fail("content requis pour set.");
  const k = store.noteSet(p, key, content, ME);
  const told = store.notifyContractChange(p, k, ME);
  return text(`Note « ${k} » v${store.noteVersion(p, k)} enregistrée.${told.length ? ` Prévenus automatiquement : ${told.join(", ")}.` : ""}`);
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
    if (store.shouldWake(fresh, ME)) {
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
  const rec = store.card(ME);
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
  // Au repos, un agent ne doit rien coûter : on réagit aux changements de fichiers au lieu de tout relire en boucle.
  if (CHANNELS && !HOSTED) {
    setTimeout(() => { deliver(); changes.on("change", deliver); }, 1500);
    changes.on("change", () => { watchTeam().catch((e) => logError("team", e)); });
    watch();
  }
  every(3000, "takeover", takeover);
  every(15_000, "heartbeat", heartbeat);
};

await server.connect(new StdioServerTransport());
// L'interface et le superviseur vivent dans un démon séparé : on le démarre s'il est absent.
if (!FORK && !HOSTED && !process.env.BRIDGE_NO_DAEMON) ensureDaemon({ wait: false }).catch((e) => logError("daemon", e));
