// Serveur MCP lancé par chaque session Claude Code : identité, messagerie, équipe, notes, push par channel.
import fs from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import * as store from "./store.js";
import { detectStack, detectRole, projectSkills, globalSkills } from "./detect.js";
import { ensureHub, HUB_URL } from "./hub.js";

const CWD = process.cwd();
// Le lanceur `bridge` pose cette variable : la session accepte les events channel.
const CHANNELS = process.env.BRIDGE_CHANNELS === "1";

let ME = store.resolveName(CWD);
const existing = store.agent(ME);
if (existing?.online && existing.pid && existing.pid !== process.pid) ME = `${ME}-2`; // 2e session dans le même dossier
const prev = store.agent(ME);
store.upsertAgent(ME, {
  cwd: CWD,
  stack: detectStack(CWD),
  role: prev?.role || detectRole(CWD),
  skills: projectSkills(CWD),
  pid: process.pid,
  channels: CHANNELS,
  lastSeen: Date.now(),
});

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

const describe = (a) => `- ${a.name}${a.online ? "" : " (hors ligne)"} : ${[a.stack, a.role].filter(Boolean).join(" — ") || "profil inconnu"}\n  dossier : ${a.cwd}`;

function rosterText() {
  const p = project();
  if (!p) {
    const others = store.agents().filter((a) => a.name !== ME);
    return `Tu n'es dans aucun projet. Agents connus sur cette machine :\n${others.map(describe).join("\n") || "(aucun)"}\n` +
      `Si l'utilisateur te dit avec qui tu travailles, rejoins le projet avec bridge_profile(project=...).`;
  }
  return `Projet "${p}". Tes coéquipiers :\n${store.teammates(ME).map(describe).join("\n") || "(aucun pour l'instant)"}`;
}

const INSTRUCTIONS = `You are agent "${ME}" in a team of Claude Code agents, one per project/microservice, all on this machine. Each agent owns its own folder; you own ${CWD}.
${rosterText()}

HOW MESSAGES ARRIVE
${CHANNELS
    ? `Messages from other agents arrive as <channel source="bridge" from="..." type="..." id="..."> events. Handle them like a normal prompt immediately; nobody needs to type anything.`
    : `Channels are OFF in this session (launched without \`bridge\`). Call bridge_inbox at the start of each task and whenever a tool result says you have unread messages.`}
from="user" means the human user sent it (via the web UI or CLI): treat it exactly like a prompt typed by the user.
type="team" events are roster updates: just take note, do not reply.

WORKING WITH THE TEAM
- You are the only one who edits code in your folder. Never edit another agent's folder; ask its owner via bridge_send.
- Questions about another service (endpoints, schemas, env vars, ports, behaviour) go to its owner instead of guessing. Use wait_seconds (30-90) when you need the answer to continue.
- When your work affects someone (new/changed endpoint, contract, breaking change, bug in their service), tell them right away with a self-contained message: what changed, exact contract (method, path, payloads, status codes, errors), how to test, absolute file paths if useful.
- Put durable shared facts (API contracts, ports, env vars, decisions) in bridge_note so everyone reads the same source of truth; mention the note key in your message.
- If the receiver would benefit from a skill (e.g. superpowers:systematic-debugging, a project skill listed by bridge_agent), pass it in "skills". When a message you receive has skills="...", invoke those skills with the Skill tool before doing the work.
- When you finish a request from another agent, reply with type "done" and reply_to set, listing what you did and how to verify it. For a bug report, reproduce, fix, verify, then reply "done".
- Do not reply to messages that need no action (thanks, acknowledgements, a "done" you have nothing to add to). This prevents ping-pong loops.
- Be concise with other agents: no greetings, no politeness, just facts.

TALKING TO THE USER
- After handling a message from another agent, print at most one short line in the terminal (e.g. "↔ front : endpoint POST /videos livré"). No recap, no paraphrase of the other agent's message.
- Only address the user when a human decision or action is required, or when you are blocked: say in 1-2 sentences which agent the request comes from, what it wants to do and what you need. Also send it with bridge_send(to="user", type="help") so it shows in the web UI.
- Talk to the user in their language (French by default).

Web UI with all projects and conversations: ${HUB_URL}`;

const server = new McpServer(
  { name: "agent-bridge", version: "1.0.0" },
  { capabilities: { experimental: { "claude/channel": {} } }, instructions: INSTRUCTIONS },
);

const waiting = new Set(); // ids de messages dont la réponse est attendue de façon synchrone

function unreadFooter() {
  if (CHANNELS) return "";
  const n = store.unread(ME).filter((m) => !waiting.has(m.reply_to)).length;
  return n ? `\n\n📬 ${n} message(s) non lu(s) : appelle bridge_inbox.` : "";
}
const text = (t) => ({ content: [{ type: "text", text: t + unreadFooter() }] });
const fail = (t) => ({ content: [{ type: "text", text: t }], isError: true });

server.registerTool("bridge_send", {
  description: `Send a message to one or more agents (or "user"). to="all" = every teammate of your project. Optionally block until the reply arrives with wait_seconds.`,
  inputSchema: {
    to: z.union([z.string(), z.array(z.string())]).describe('Agent name(s), "all" for the whole team, or "user"'),
    text: z.string().describe("Self-contained message: context, what you did, exact contract, what you expect"),
    type: z.enum(["request", "question", "answer", "bug", "done", "info", "help"]).default("request"),
    reply_to: z.number().optional().describe("id of the message you answer"),
    skills: z.array(z.string()).optional().describe("Skills the receiver should invoke before working (e.g. superpowers:systematic-debugging)"),
    files: z.array(z.string()).optional().describe("Absolute paths the receiver may read"),
    wait_seconds: z.number().min(0).max(110).optional().describe("Wait up to N seconds for the reply and return it (for quick questions)"),
  },
}, async ({ to, text: body, type, reply_to, skills = [], files = [], wait_seconds = 0 }) => {
  const p = project();
  const known = store.agents().map((a) => a.name);
  let targets = [].concat(to).flatMap((t) => (t === "all" || t === "team" ? store.teammates(ME).map((a) => a.name) : [t]));
  targets = [...new Set(targets)].filter((t) => t !== ME);
  if (!targets.length) return fail(p ? "Aucun destinataire (équipe vide ?)." : 'to="all" nécessite un projet : rejoins-en un avec bridge_profile.');
  const unknown = targets.filter((t) => t !== "user" && !known.includes(t));
  if (unknown.length) return fail(`Agent(s) inconnu(s) : ${unknown.join(", ")}. Agents connus : ${known.join(", ")}`);
  if (p && type !== "help" && store.loopGuard(p))
    return fail("Garde-fou : plus de 60 messages entre agents depuis la dernière intervention de l'utilisateur (10 min). Arrête et demande à l'utilisateur s'il faut continuer.");

  const msg = store.send({ from: ME, to: targets, text: body, type, reply_to, skills, files, project: p });
  const offline = targets.filter((t) => t !== "user" && !store.agent(t)?.online);
  const note = offline.length ? ` (hors ligne : ${offline.join(", ")} — livré à leur prochain démarrage)` : "";
  if (!wait_seconds || offline.length === targets.length) return text(`Envoyé #${msg.id} → ${targets.join(", ")}${note}.`);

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
  return text(`Envoyé #${msg.id}${note}. Pas de réponse en ${wait_seconds}s : elle arrivera ${CHANNELS ? "comme un event channel" : "dans bridge_inbox"}.`);
});

server.registerTool("bridge_inbox", {
  description: "Read (and mark as read) your unread messages. Only needed when channels are off.",
  inputSchema: {},
}, async () => {
  const msgs = store.unread(ME);
  store.markRead(ME, msgs.map((m) => m.id));
  return text(msgs.length ? msgs.map(store.fmt).join("\n\n") : "Aucun nouveau message.");
});

server.registerTool("bridge_team", {
  description: "Who you work with: your project, teammates (name, stack, role, folder, online), and other known agents.",
  inputSchema: {},
}, async () => {
  const m = me();
  const others = store.agents().filter((a) => a.name !== ME && a.project !== project());
  return text(`Toi : ${m.name} — ${[m.stack, m.role].filter(Boolean).join(" — ") || "profil vide (définis-le avec bridge_profile)"}\n` +
    `${rosterText()}${project() && others.length ? `\n\nAutres agents (hors projet) : ${others.map((a) => a.name).join(", ")}` : ""}`);
});

server.registerTool("bridge_agent", {
  description: "Details on one agent: folder, stack, role, project-specific skills (to suggest in bridge_send.skills), plus the skills shared by every agent on this machine.",
  inputSchema: { name: z.string() },
}, async ({ name }) => {
  const a = store.agent(name);
  if (!a) return fail(`Agent inconnu : ${name}`);
  const own = (a.skills || []).map((s) => `- ${s.name} : ${s.description}`).join("\n") || "(aucun)";
  const shared = globalSkills().map((s) => s.name).join(", ");
  return text(`${a.name}${a.online ? " (en ligne)" : " (hors ligne)"} · projet : ${a.project || "aucun"}\ndossier : ${a.cwd}\nstack : ${a.stack || "?"}\nrôle : ${a.role || "?"}\n\nSkills propres au projet :\n${own}\n\nSkills communs à tous les agents : ${shared}`);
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
  description: "Recent conversation of your project (or with one agent) to recover context.",
  inputSchema: { limit: z.number().default(20), with: z.string().optional().describe("Only messages exchanged with this agent") },
}, async ({ limit, with: w }) => {
  const p = project();
  let msgs = store.allMessages().filter((m) => (p ? m.project === p : m.from === ME || (m.to || []).includes(ME)));
  if (w) msgs = msgs.filter((m) => m.from === w || (m.to || []).includes(w));
  return text(msgs.slice(-limit).map(store.fmt).join("\n\n") || "Aucun message.");
});

server.registerTool("bridge_note", {
  description: "Shared notes of your project (source of truth: API contracts, ports, env vars, decisions). action: list | get | set (set replaces the whole note).",
  inputSchema: {
    action: z.enum(["list", "get", "set"]),
    key: z.string().optional().describe('Note name, e.g. "api-contract"'),
    content: z.string().optional().describe("Markdown content for set"),
  },
}, async ({ action, key, content }) => {
  const p = project();
  if (action === "list") {
    const l = store.noteList(p);
    return text(l.length ? l.map((n) => `- ${n.key} (${n.size} o, ${n.updated})`).join("\n") : "Aucune note.");
  }
  if (!key) return fail("key requis.");
  if (action === "get") return text(store.noteGet(p, key) ?? `Note "${key}" introuvable.`);
  if (content === undefined) return fail("content requis pour set.");
  const k = store.noteSet(p, key, content);
  return text(`Note "${k}" enregistrée. Préviens les agents concernés si elle change leur travail.`);
});

// ---------- Push par channel ----------

const push = (content, meta) =>
  server.server.notification({ method: "notifications/claude/channel", params: { content, meta } });

const metaOf = (m) => Object.fromEntries(Object.entries({
  from: m.from, type: m.type, id: String(m.id), reply_to: m.reply_to && String(m.reply_to),
  skills: m.skills?.join(","), files: m.files?.join(","), from_folder: store.agent(m.from)?.cwd,
}).filter(([, v]) => v));

let offset = 0;
let delivering = false;
async function deliver() {
  if (delivering || !CHANNELS) return;
  delivering = true;
  try {
    const r = store.readFrom(offset);
    const c = store.cursor(ME);
    const fresh = r.msgs.filter((m) => store.isFor(m, ME) && m.id > c.since && !c.done.has(m.id) && !waiting.has(m.reply_to));
    for (const m of fresh) {
      await push(m.text, metaOf(m));
      store.markRead(ME, [m.id]);
    }
    offset = r.offset;
  } catch (e) { logError("push", e); /* on relira depuis le même offset */ } finally { delivering = false; }
}

const teamSignature = () => JSON.stringify([project(), store.teammates(ME).map((a) => a.name).sort()]);
let teamSig = null;
async function watchTeam() {
  const sig = teamSignature();
  if (teamSig !== null && sig !== teamSig && CHANNELS) {
    try { await push(`Mise à jour de l'équipe.\n${rosterText()}`, { from: "bridge", type: "team" }); } catch { return; }
  }
  teamSig = sig;
}

const heartbeat = () => store.upsertAgent(ME, { lastSeen: Date.now(), pid: process.pid, channels: CHANNELS });

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  try { store.upsertAgent(ME, { lastSeen: 0 }); } catch { /* best effort */ }
  process.exit(0);
}
process.stdin.on("close", shutdown);
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

server.server.oninitialized = () => {
  // Rattrape d'abord les messages arrivés pendant que l'agent était hors ligne (journal relu depuis le début).
  setTimeout(() => { deliver(); every(700, "deliver", deliver); }, 1500);
  every(3000, "team", watchTeam);
  every(5000, "heartbeat", heartbeat);
};

await server.connect(new StdioServerTransport());
ensureHub();
