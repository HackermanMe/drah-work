// Serveur MCP lancé par chaque session Claude Code : identité, messagerie, équipe, tâches, notes, push par channel.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import * as store from "./store.js";
import * as votes from "./votes.js";
import * as later from "./later.js";
import * as peers from "./peers.js";
import { capture, localUrl } from "./show.js";
import { detectStack, detectRole, detectVerify, projectSkills, globalSkills } from "./detect.js";
import { inspect, RISKS, watch as watchPages } from "./gates.js";
import { ensureDaemon, call as hub, HUB_URL, VERSION } from "./client.js";
import { watch, changes } from "./watch.js";
import { tr, when } from "./i18n.js";
import { rules } from "./teamwork.js";
import { killTree } from "./home.js";

// Le relecteur travaille dans le dossier d'un agent et peut lire sa configuration : il ne doit jamais parler à sa place.
if (process.env.DRAH_REVIEWER === "1") process.exit(0);

const CWD = process.cwd();
// Le lanceur `drah` pose cette variable : la session accepte les events channel. Sinon les hooks réveillent l'agent.
const CHANNELS = process.env.DRAH_CHANNELS === "1";
// Agent hébergé par le moteur : il reçoit ses messages sur stdin, le moteur gère son état.
const HOSTED = process.env.DRAH_HOSTED === "1";
// Copie de session pour répondre à une question « /btw » : ne réclame rien, ne signale rien.
const FORK = process.env.DRAH_FORK === "1";

// Un seul agent par dossier : la session la plus récente prend la main, les autres restent passives.
const ME = HOSTED && process.env.DRAH_AGENT ? process.env.DRAH_AGENT : store.resolveName(CWD);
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

// Le métier d'abord : c'est lui qui dit à qui confier un contrat ou une vérification.
const profile = (a) => [a.job && `[${a.job === "tests" ? "tester" : a.job}]`, [a.stack, a.role].filter(Boolean).join(" — ") || "unknown profile"].filter(Boolean).join(" ");
const describe = (a) => `- ${a.name} (${store.statusText(a)}): ${profile(a)}\n  ${a.remote ? `machine: ${a.remote}` : `folder: ${a.cwd}`}`;

function rosterText() {
  const p = project();
  if (!p) {
    const others = store.agents().filter((a) => a.name !== ME && a.status !== "offline");
    return `You are in no project. Active agents on this machine:
${others.map(describe).join("\n") || "(none)"}
` +
      "If the user tells you who you work with, join the project with drah_profile(project=...).";
  }
  return `Project “${p}”. Your teammates:
${store.teammates(ME).map(describe).join("\n") || "(none for now)"}`;
}

function myTasksText() {
  const p = project();
  if (!p) return "";
  const open = store.tasks(p).filter((t) => t.assignee === ME && t.status !== "done" && !t.held);
  return open.length ? `
Your open tasks:
${open.map((t) => `- #${t.id} [${t.status}] ${t.title}`).join("\n")}` : "";
}

const HOW = CHANNELS ? `Messages arrive as <channel source="drah"> events.` : `Messages arrive as an "[Drah Work]" reminder or attached to the user's prompt.`;

// Injecté dans chaque session, donc court. Un agent lancé par le moteur a déjà les règles dans ses consignes (runtime.js).
// Hébergé, rien qui change d'un démarrage à l'autre (ses tâches ouvertes) : ces lignes sont en tête de sa conversation, elle serait réécrite en entier.
const mate = (a) => `- ${a.name}: ${profile(a)}${a.remote ? ` (on the machine ${a.remote})` : a.copyOf ? ` (in a git copy of the folder ${a.copyOf.path})` : ""}`;
const INSTRUCTIONS = project()
  ? `You are agent "${ME}" (folder ${CWD}) in project "${project()}" of Drah Work. Teammates:
${store.teammates(ME).map(mate).join("\n") || "(none for now)"}${HOSTED ? "" : `${myTasksText()}${store.notebook(me()) ? `
What earlier sessions learned about this folder: drah_agent(name="${ME}").` : ""}
${HOW} Handle them like a user prompt. from="user" = the human.

${rules()}
Details: drah_help. Web UI: ${HUB_URL}`}`
  : `You are agent "${ME}" of Drah Work, in no project yet: ignore the drah tools unless the user asks to join a team (drah_profile(project=...)).`;

const HELP = `${rules(HOSTED)}

DETAILS
- to="all" = every teammate; "user" = the human. Types done and info wake no one: they come with the next delivery. An answer (type="answer", reply_to) wakes only whoever asked.
- A "/btw" question addressed to you: answer at once with drah_send(type="answer", reply_to=<number>), then resume.
- A message refers to an earlier exchange you don't have: drah_history. What a card changed in the code: drah_task action="diff", without waking its owner.
- Files: attached files are absolute paths, open them with Read. Share yours with "files"; a message may carry "skills": invoke them first.
- Changing a contract (drah_note set) notifies the owners of the open cards that use it. Closing a card starts the cards that depended on it. Don't relay either.
- A task with teammates ("with"): the architect if there is one, its assignee otherwise, splits it once with drah_task add (part_of). When every part is done, the tester checks the whole; without one, its assignee is woken to do it.
- Your notebook (drah_profile notebook) is given back to you, and to anyone who works in your folder after you, at the start of each new conversation.
- Votes: only the teammates the choice affects, your option first. The result wakes you and is applied at once; the human may change it later. Past decisions: drah_note get "decisions".
- Waiting for CI, a deploy, a long job: drah_later, then end your turn.
- New work while you are busy: finish the current card first, unless it blocks a teammate.
- Options offered to the human are one-click replies: each label must make sense alone ("Keep Apple Pay", not "Option A"). options=[] only when the answer can't be guessed (a key, a name).`;

const server = new McpServer(
  { name: "drah-work", version: VERSION },
  { capabilities: { experimental: { "claude/channel": {} } }, instructions: INSTRUCTIONS },
);

const waiting = new Set(); // ids de messages dont la réponse est attendue de façon synchrone
const asking = new Set(); // agents interrogés par drah_ask dont la réponse est en attente

// Certains outils envoient les nombres en texte : les deux passent.
const ref = z.union([z.number(), z.string()]), int = z.coerce.number();

const LONG_NOTE = 8000;
const cut = (s, max, how) => (s.length > max ? `${s.slice(0, max)}… (${how})` : s);
const text = (t) => ({ content: [{ type: "text", text: t }] });
const fail = (t) => ({ content: [{ type: "text", text: t }], isError: true });

// Un appel long donne signe de vie : certains outils abandonnent au bout d'une minute de silence.
async function alive(extra, work) {
  const token = extra?._meta?.progressToken;
  let n = 0;
  const beat = token === undefined ? null : setInterval(() => extra.sendNotification({ method: "notifications/progress", params: { progressToken: token, progress: ++n } }).catch(() => {}), 10_000);
  try { return await work; } finally { clearInterval(beat); }
}

// Vérification choisie par l'utilisateur (« npm test ») : elle passe avant qu'une fiche ne se ferme. Réussie, elle ne coûte aucun token ;
// ratée, la fin de sa sortie revient tout de suite à celui qui vient d'écrire le code. Deux demandes à la fois attendent le même passage.
let checking = null;
const checkRun = (cmd) => (checking ??= launch(cmd, me()?.cwd || CWD).finally(() => { checking = null; }));
const launch = (cmd, cwd, minutes = 10) => new Promise((done) => {
  const t0 = Date.now(), env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("DRAH_"))), CI: "1" }; // CI : pas de mode « surveillance » qui ne finit jamais
  const p = spawn(cmd, { cwd, shell: true, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, detached: process.platform !== "win32" });
  let out = "", over = false, late = false;
  const end = (code) => {
    if (over) return;
    over = true; clearTimeout(timer);
    const lines = out.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r/g, "").trim().split("\n");
    done({ cmd, ok: code === 0, ...(late ? { late } : {}), ms: Date.now() - t0, at: new Date().toISOString(), out: lines.slice(-60).join("\n").slice(-4000) });
  };
  const timer = setTimeout(() => { late = true; out += `\n(stopped after ${minutes} minutes)`; killTree(p); setTimeout(end, 2000, -1); }, minutes * 60_000);
  for (const s of [p.stdout, p.stderr]) s.on("data", (d) => { out = (out + d).slice(-40_000); });
  p.on("error", (e) => { out += `\n${e.message}`; end(-1); });
  p.on("close", end);
  p.on("exit", (code) => setTimeout(end, 1500, code)); // un programme qu'il a laissé tourner garde parfois la sortie ouverte
});
const output = (c) => `\`${c.cmd}\` fails. End of its output:
\`\`\`
${c.out || "(nothing)"}
\`\`\``;
const broken = (c) => `${output(c)}
Fix it, then close the card again. If the failure doesn't come from your work, close it again and say why in comment.`;

// Projet exigeant : ce que l'agent affirme est vérifié avant que sa fiche ne se ferme. Rend { stop } ou { proof }.
// Un écart qui se défend (pas de test à écrire pour un renommage) passe au deuxième essai, sa raison notée sur la fiche. Un test rouge, supprimé ou mis de
// côté ne passe jamais ainsi : après deux essais, l'utilisateur tranche.
const TRIES = 4;
// Une image reçue de l'utilisateur ces dernières heures : peut-être le modèle à reproduire, et alors c'est lui qui juge.
const models = () => {
  const recent = store.allMessages().filter((m) => m.files?.length && Date.now() - new Date(m.ts) < 12 * 3600_000), mine = (m) => [].concat(m.to).some((t) => t === ME || t === "all");
  const given = new Set(recent.filter((m) => m.from === "user").flatMap((m) => m.files)); // reçue de lui, ou transmise par un coéquipier
  return [...new Set(recent.filter(mine).flatMap((m) => m.files))].filter((f) => given.has(f) && /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(f)).slice(-3);
};
async function gate(p, card, { verify, cases, pages, comment }) {
  const cwd = me()?.cwd || CWD, past = card.gate || {}, ask = past.asked && store.messageAt(past.asked);
  const said = ask && store.allMessages().filter((m) => m.reply_to === ask.id && m.from === "user").at(-1);
  if (said && said.text === ask.options[0].label) return { proof: { ...(card.proof || { cmd: verify, ms: 0, ok: false }), accepted: true, at: new Date().toISOString() } };
  if (ask && !said) return { stop: "The user hasn't decided yet. End your turn: their answer wakes you." };
  const { found, proof, skipped } = await inspect({ cwd, from: (card.own || card.base)?.tree, cases, run: verify ? (at) => (at ? launch(verify, at, 3) : checkRun(verify)) : null });
  const like = models();
  // L'écran, seulement quand les tests tiennent. La première fois, l'agent regarde lui-même ses captures : mesurer ne dit pas si c'est beau.
  const seen = found.some((f) => f.hard) ? null : await watchPages({ cwd, from: (card.own || card.base)?.tree, pages, shots: true, model: like.length > 0 });
  if (seen) { found.push(...seen.found); Object.assign(skipped, seen.skipped); }
  const fresh = !past.seen && seen?.shots.length ? seen.shots.slice(0, 2) : [];
  const { out, ...kept } = proof || {}, kinds = [...new Set(found.map((f) => f.kind))], hard = found.filter((f) => f.hard), again = (f) => past.kinds?.includes(f.kind);
  const waived = comment && found.length && found.every((f) => !f.hard && f.kind !== "cases" && again(f)); // un cas s'écarte par « none: », avec sa propre raison
  if (!fresh.length && (!found.length || waived)) return { proof: { ...(proof ? kept : { cmd: "", ok: true, ms: 0, at: new Date().toISOString() }), strict: true,
    ...(seen?.shots.length ? { shots: seen.shots.map((s) => store.saveAttachment(`${s.view.replace(" ", "-")}.png`, s.png)) } : {}), ...(waived && kinds.includes("screen") ? { left: found.filter((f) => f.kind === "screen").map((f) => f.text) } : {}), ...(Object.keys(skipped).length ? { skipped } : {}), ...(waived ? { waived: kinds, why: comment } : {}) } };
  const firm = hard.length || kinds.includes("cases"), tries = (past.tries || 0) + (firm ? 1 : 0), next = { kinds, tries, ...(past.seen || fresh.length ? { seen: true } : {}) };
  if (firm && ((tries > 1 && comment && hard.some(again)) || tries >= TRIES)) {
    const what = [...new Set((hard.length ? hard : [{ kind: "cases" }]).map((f) => ({ red: tr("{0} fails", `\`${verify}\``), lost: tr("tests were removed"), aside: tr("tests are skipped"), swapped: tr("the test command was changed"), cases: tr("risky cases have no test") })[f.kind]))].join(", ");
    const m = store.send({ from: ME, to: ["user"], type: "help", project: p, about: { task: card.id }, text: `${tr("Task #{0} “{1}” doesn't pass its check: {2}.", card.id, card.title, what)}${comment ? `\n\n${comment}` : ""}`,
      options: [{ label: tr("Accept it as it is"), detail: tr("The task closes, the card says so") }, { label: tr("Keep fixing"), detail: tr("The agent goes back to it"), recommended: true }] });
    store.updateTask(p, card.id, { status: "blocked", gate: { ...next, tries: 0, asked: m.id }, ...(proof ? { proof: kept } : {}) });
    return { stop: "Not closed: the user decides. End your turn, their answer wakes you: if they accept, close the card again." };
  }
  store.updateTask(p, card.id, { gate: next, ...(proof ? { proof: kept } : {}) });
  if (fresh.length && !found.length) return { shots: fresh, stop: `The checks pass. One last look: here is your page on a phone and on a computer. ${like.length ? `If the user asked you to follow a picture (${like.join(", ")}), open it and compare: layout, sizes, spacing, colors, shapes, texts. It wins over any habit. Otherwise judge` : "Judge"} it as a demanding designer of this product would: spacing, alignment, hierarchy, what is empty, what looks generic. The project's existing style stays. Fix what falls short, then close the card again; if nothing does, close it again now.` };
  return { shots: fresh, stop: `Not done yet:\n${found.map((f) => `- ${f.kind === "red" ? output(proof) : f.text}`).join("\n")}\n${fresh.length ? "Your page on a phone and on a computer is below: also fix what looks off or generic. " : ""}Then close the card again.${hard.length ? " If it can't be done, close it again and say why in comment: the user will decide." : kinds.includes("cases") ? "" : " If a point doesn't apply here, or comes from the style the project already had (never change that), close it again and say why in comment."}` };
}

server.registerTool("drah_send", {
  description: `Send a message to the agents who must act on it (or "user"). Each recipient costs a full turn. @name in the text = copy, read later.`,
  inputSchema: {
    to: z.union([z.string(), z.array(z.string())]).describe('Agent name(s), "user", or "all"'),
    text: z.string().describe("Conclusion first, self-contained, 5 lines at most: long content goes in a note or a file"),
    type: z.enum(["request", "question", "answer", "bug", "done", "info", "help", "react"]).default("request").describe('"react": text is a single emoji put under message reply_to, wakes no one'),
    reply_to: ref.optional().describe("Number of the message you answer"),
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
    if (!reply_to) return fail("reply_to required: the id of the message you react to.");
    try { store.react({ from: ME, on: store.messageAt(reply_to)?.id, emoji: body.trim() }); return text("Reaction added."); } catch (e) { return fail(e.message); }
  }
  const answered = reply_to ? store.messageAt(reply_to) : null;
  if (reply_to && !answered) return fail(`Message #${reply_to} not found: use the number shown in front of the message you answer.`);
  const all = store.agents();
  const known = all.map((a) => a.name);
  let targets = [].concat(to).flatMap((t) => (["all", "team", "tous"].includes(t) ? store.teammates(ME).map((a) => a.name) : [t]));
  targets = [...new Set(targets)].filter((t) => t !== ME);
  if (!targets.length && !store.mentionsIn(body, p).length) return fail(p ? "No recipient (empty team?)." : "to=\"all\" needs a project: join one with drah_profile.");
  const unknown = targets.filter((t) => t !== "user" && !known.includes(t));
  if (unknown.length) return fail(`Unknown agent(s): ${unknown.join(", ")}. Known agents: ${known.join(", ")}`);
  if (p && type !== "help" && store.loopGuard(p))
    return fail("Guard rail: more than 60 messages between agents since the user last stepped in (10 min). Stop and ask the user whether to go on.");

  // Une décision se prend en un clic : l'agent propose toujours des réponses, ou dit que la réponse est libre.
  const choices = targets.includes("user") ? store.cleanChoices(options) : [];
  if (choices.length) type = "help";
  if (type === "help" && targets.includes("user") && !options)
    return fail("Add options: 2 to 4 short answers, ready to click (\"Yes\"/\"No\" when that is enough), with recommended=true on the one you would pick. options=[] if the answer can only be free text.");

  // Vu par l'utilisateur ou par une autre machine : une copie part dans la discussion. Entre voisins, le chemin suffit.
  const shown = targets.some((t) => t === "user" || t.startsWith("user@") || all.find((a) => a.name === t)?.remote);
  try { files = files.map((f) => (shown ? store.shareFile(f, CWD) : path.resolve(CWD, f))); } catch (e) { return fail(e.message); }
  const msg = store.send({ from: ME, to: targets, text: body, type, reply_to: answered?.id, skills, files, project: p, options: choices });
  const copies = msg.wake ? msg.to.filter((t) => t !== "user" && !msg.wake.includes(t)) : [], sent = `Sent #${store.refOf(msg.id)}`;
  const states = msg.to.filter((t) => t !== "user" && !copies.includes(t)).map((t) => {
    const a = all.find((x) => x.name === t);
    if (!a || a.status === "idle") return null;
    const hint = { busy: " — they will handle it at the end of their current task", offline: " — delivered at their next session" }[a.status] || "";
    return `${t}: ${store.statusText(a)}${hint}`;
  }).filter(Boolean);
  const note = `${copies.length ? `\nIn copy, not woken: ${copies.join(", ")}.` : ""}${states.length ? `\n${states.join("\n")}` : ""}`;
  const reachable = msg.to.filter((t) => all.find((x) => x.name === t)?.online);
  if (!wait_seconds || !reachable.length) return text(`${sent} → ${msg.to.filter((t) => !copies.includes(t)).join(", ")}.${note}`);

  waiting.add(msg.id);
  const deadline = Date.now() + wait_seconds * 1000;
  try {
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1000));
      const replies = store.allMessages().filter((m) => m.reply_to === msg.id && store.isFor(m, ME)); // peut-être déjà livrée dans le tour en cours : ne pas l'attendre pour rien
      if (replies.length) {
        store.markRead(ME, replies.map((m) => m.id));
        return text(`${sent}. Answer(s):

${replies.map(store.fmt).join("\n\n")}`);
      }
    }
  } finally { waiting.delete(msg.id); }
  return text(`${sent}.${note}
No answer within ${wait_seconds}s: it will reach you automatically.`);
});

server.registerTool("drah_ask", {
  description: "Ask a teammate a question and get the answer back right here, even if they are busy (like /btw: the question reaches them mid-task and they answer first). Use it instead of guessing anything about another service.",
  inputSchema: {
    to: z.string().describe("Agent name"),
    question: z.string().describe("Precise, self-contained question"),
  },
}, async ({ to, question }, extra) => {
  if (!store.agent(to)) return fail(`Unknown agent: ${to}. Known agents: ${store.agents().map((a) => a.name).join(", ")}`);
  if (project() && store.loopGuard(project())) return fail("Guard rail: more than 60 messages between agents since the user last stepped in (10 min). Stop and ask the user whether to go on.");
  asking.add(to); // sa réponse revient ici : ne pas la livrer une deuxième fois par channel
  try {
    await ensureDaemon();
    const r = await alive(extra, hub("/internal/ask", { from: ME, to, question, project: project() }, 200_000));
    return text(r.answer ? `${to} answers:
${r.answer}` : `${to} couldn't answer right away. ${r.note || "The question was sent: the answer will reach you as a message."}`);
  } catch (e) { return fail(`Question not delivered: ${e.message}`); } finally { asking.delete(to); }
});

server.registerTool("drah_vote", {
  description: "Settle a reversible technical choice with the teammates it affects (library, format, naming, who does what). Never product, money, security, data deletion or anything hard to undo: ask the human. Open: question + options (2-4, yours first) + voters; the result wakes you. Vote: id + choice + why.",
  inputSchema: {
    question: z.string().max(400).optional().describe("Self-contained question"),
    options: z.array(z.string()).optional().describe("2-4 short answers, understandable alone, yours first"),
    voters: z.array(z.string()).optional().describe("Only the teammates affected (5 max): each one costs a turn"),
    id: ref.optional().describe("To vote: number of the vote"),
    choice: ref.optional().describe("To vote: option number, starting at 1"),
    why: z.string().max(300).optional().describe("To vote: one sentence"),
  },
}, async ({ question, options, voters, id, choice, why }) => {
  const p = project();
  if (!p) return fail("Join a project first (drah_profile project=...).");
  try {
    if (id || choice) { votes.cast({ from: ME, id, choice, why }); return text("Vote recorded. Resume your work: the result will come with your next message."); }
    if (store.loopGuard(p)) return fail("Guard rail: too many messages between agents since the user last stepped in. Decide yourself or ask them.");
    const v = votes.open({ from: ME, project: p, question, options, voters });
    return text(`Vote #${store.refOf(v.id)} is open (${v.to.join(", ")}), 10 minutes at most. The result will wake you: go on with what doesn't depend on it, or end your turn.`);
  } catch (e) { return fail(e.message); }
});

server.registerTool("drah_show", {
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
    const url = localUrl(page, CWD), file = await capture(url, { width, height, name: `screen-${ME}` });
    if (!mine) store.send({ from: ME, to: ["user"], type: "info", text: caption || tr("Screenshot of {0}", page), files: [file], project: project() });
    return { content: [{ type: "text", text: mine ? "Screenshot (not published):" : "Screenshot published in the chat:" }, { type: "image", data: fs.readFileSync(file).toString("base64"), mimeType: "image/png" }] };
  } catch (e) { return fail(e.message); }
});

// Seulement quand une autre machine est reliée : sans elle, l'outil n'aurait rien à faire et coûterait à chaque conversation.
if (peers.config().peers.some((p) => p.sealed && !p.ended && p.projects.includes(project()))) server.registerTool("drah_port", {
  description: "Test one app across the linked computers: share a server you run here with the other computer, or open one it shares, on localhost. The user approves each port first. `list` shows them.",
  inputSchema: {
    action: z.enum(["list", "share", "open", "close"]),
    port: int.optional().describe("share: a port here. open: a port they share. close: either"),
    machine: z.string().optional().describe("Only if several are linked"),
    label: z.string().max(40).optional().describe("share: what answers there, e.g. API"),
  },
}, async (args, extra) => {
  try { return text((await alive(extra, hub("/internal/port", { agent: ME, project: project(), ...args }, 31 * 60_000))).text); } catch (e) { return fail(e.message); }
});

server.registerTool("drah_later", {
  description: "Get woken up later with a reminder (CI, deploy, long job) instead of waiting or polling. Then end your turn.",
  inputSchema: { minutes: z.number().min(1).max(1440), text: z.string().max(1000).describe("What to check then, self-contained") },
}, async ({ minutes, text: body }) => {
  try {
    const r = later.add({ to: ME, by: ME, text: body, at: Date.now() + minutes * 60_000, project: project() });
    return text(`Reminder set ${when(r.at)}. End your turn: it will wake you.`);
  } catch (e) { return fail(e.message); }
});

if (HOSTED && !FORK) {
  // Appelé par Claude Code (--permission-prompt-tool) : l'utilisateur décide dans l'interface ou sur Telegram.
  server.registerTool("drah_permission", {
    description: "Internal: permission prompt handled by Drah Work. Do not call it yourself.",
    inputSchema: { tool_name: z.string(), input: z.any(), tool_use_id: z.string().optional() },
  }, async ({ tool_name, input }) => {
    let decision = { behavior: "deny", message: "Drah Work can't be reached: action denied to be safe." };
    try {
      const r = await hub("/internal/approval", { agent: ME, tool_name, input }, 31 * 60_000);
      decision = r.allow ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: r.message || "Denied by the user." };
    } catch { /* refus par défaut */ }
    return text(JSON.stringify(decision));
  });
}

server.registerTool("drah_help", {
  description: "Detailed collaboration rules of Drah Work. Call only when unsure how to behave.",
  inputSchema: {},
}, async () => text(HELP));

server.registerTool("drah_inbox", {
  description: "Read (and mark as read) your unread messages. Normally not needed: messages wake you up automatically.",
  inputSchema: {},
}, async () => {
  const msgs = store.unread(ME);
  if (!msgs.length) return text("No new messages.");
  store.markRead(ME, msgs.map((m) => m.id));
  return text(store.formatDelivery(ME, msgs));
});

server.registerTool("drah_team", {
  description: "Who you work with: your project, teammates (name, status busy/idle/offline, stack, role, folder), and your open tasks.",
  inputSchema: {},
}, async () => {
  const m = me();
  return text(`You: ${m.name} — ${[m.stack, m.role].filter(Boolean).join(" — ") || "empty profile (set it with drah_profile)"}
${rosterText()}${myTasksText()}`);
});

server.registerTool("drah_agent", {
  description: "Details on one agent: folder, role, what it knows of its folder (its notebook), its own skills (to suggest in drah_send.skills).",
  inputSchema: { name: z.string() },
}, async ({ name }) => {
  const a = store.agent(name);
  if (!a) return fail(`Unknown agent: ${name}`);
  const own = (a.skills || []).map((s) => `- ${s.name}: ${s.description}`).join("\n"), known = store.notebook(a), shared = a.remote ? [] : globalSkills().map((s) => s.name);
  return text([`${describe(a)}\n  project: ${a.project || "none"}${a.verify ? `\n  checked with: ${a.verify}` : ""}`,
    known && `What it knows of its folder:\n${known}`, own && `Skills of its project:\n${own}`, shared.length && `Skills of this machine: ${shared.join(", ")}`].filter(Boolean).join("\n\n"));
});

server.registerTool("drah_profile", {
  description: 'Update your own profile: role (one line on what your service does), notebook (what you learned about your folder, kept for the next conversations), project (join a team; "" to leave).',
  inputSchema: {
    role: z.string().max(200).optional(),
    notebook: z.string().optional().describe("Replaces the whole notebook, 15 lines at most: commands that work here, traps, conventions, where the odd things are. Nothing the files show at a glance"),
    project: z.string().optional().describe("Project/team name to join, or empty string to leave"),
  },
}, async ({ role, notebook, project: p }) => {
  if (role !== undefined) store.upsertAgent(ME, { role });
  if (notebook !== undefined) {
    // Un collègue du même dossier y a écrit depuis : ses lignes ne se perdent pas.
    const now = store.notebook(me());
    if (now !== book) { book = now; return fail(`Someone changed this notebook since you read it. Merge your lines into this version, then send it again:\n${now}`); }
    try { book = store.saveNotebook(me(), notebook); } catch (e) { return fail(e.message); }
    if (role === undefined && p === undefined) return text("Notebook saved.");
  }
  if (p !== undefined) {
    if (p === "") store.leaveProject(CWD);
    else store.joinProject(p, CWD);
    teamSig = teamSignature();
  }
  return text(`Profile updated.
${rosterText()}`);
});

let book = store.notebook(me()); // tel que cette conversation l'a reçu

server.registerTool("drah_history", {
  description: "Recent group conversation of your project (optionally only with one agent, or containing a word). Use it whenever a message refers to an earlier discussion. Long messages are cut: id gives one in full.",
  inputSchema: {
    limit: z.number().default(15),
    with: z.string().optional().describe("Only messages exchanged with this agent"),
    search: z.string().optional().describe("Only messages containing this text"),
    id: ref.optional().describe("Number of one message"),
  },
}, async ({ limit, with: w, search, id }) => {
  const p = project();
  let msgs = store.allMessages().filter((m) => store.isTalk(m) && !m.fun && store.passed(m) && (p ? m.project === p : m.from === ME || m.to.includes(ME)));
  if (id !== undefined) { const m = store.messageAt(id); return m && msgs.includes(m) ? text(store.fmt(m)) : fail(`Message #${id} not found.`); }
  if (w) msgs = msgs.filter((m) => m.from === w || m.to.includes(w));
  if (search) msgs = msgs.filter((m) => m.text.toLowerCase().includes(search.toLowerCase()));
  return text(msgs.slice(-limit).map((m) => store.fmt({ ...m, text: cut(m.text, 600, `drah_history id=${store.refOf(m.id)}`) })).join("\n\n") || "No messages.");
});

server.registerTool("drah_task", {
  description: "The project's board, watched live by the user. add: new card, delivered to its assignee (you by default) as soon as its depends_on are done. list: open cards (all=true: done ones too; id: that one, in full). update: any field. diff: what a card changed in the code (path = only that file).",
  inputSchema: {
    action: z.enum(["add", "list", "update", "diff"]),
    id: int.optional(),
    path: z.string().optional(),
    title: z.string().optional(),
    details: z.string().optional(),
    assignee: z.string().optional(),
    status: z.enum(["todo", "doing", "review", "blocked", "done"]).optional(),
    depends_on: z.array(int).optional().describe("Cards that must be done first"),
    contract: z.string().optional().describe("Key of the drah_note this card implements: sent with it, and again when it changes"),
    with: z.array(z.string()).optional().describe("Teammates on the same task: its assignee leads it and gives each one a part"),
    part_of: int.optional().describe("add: card this one is a part of"),
    cases: z.object(Object.fromEntries(Object.keys(RISKS).map((k) => [k, z.union([z.string(), z.array(z.string())]).optional()]))).optional().describe("Demanding project: exact name of the test for calls at the same time (together), unreadable input (malformed), another service failing (down), or \"none: why\""),
    pages: z.union([z.string(), z.array(z.string())]).optional().describe("Demanding project, when what people see changed: local addresses where it shows (server running) or .html paths, 3 at most, or \"none: why\""),
    comment: z.string().max(2000).optional().describe("Closing a card: what you ran and the result, one line. After a review: what you fixed, what you reject and why"),
    all: z.boolean().optional(),
  },
}, async ({ action, id, path: only, title, details, assignee, status, depends_on, contract, with: others, part_of, cases, pages, comment, all }, extra) => {
  const p = project();
  if (!p) return fail("Join a project first (drah_profile project=...).");
  if (action === "list") {
    const list = store.tasks(p).filter((t) => (id ? t.id === id : all || t.status !== "done")), brief = (t) => (t.held ? "(comes from another computer: waiting for the user's go-ahead, don't start it)" : id ? t.details : cut(t.details, 160, "id for all of it"));
    return text(list.length ? list.map((t) => `#${t.id} [${t.status}] ${t.held ? "(new card)" : t.title} — ${t.assignee}${t.with?.length ? ` with ${t.with.join(", ")}` : ""} (by ${t.created_by})${t.part_of ? ` · part of #${t.part_of}` : ""}${t.depends_on?.length ? ` · waits for ${t.depends_on.map((d) => `#${d}`).join(", ")}` : ""}${t.contract ? ` · contract ${t.contract}` : ""}${t.details || t.held ? `\n  ${brief(t)}` : ""}`).join("\n") : "No open tasks.");
  }
  if (action === "add") {
    if (!title) return fail("title required.");
    const who = assignee || ME;
    const stranger = [who, ...(others || [])].find((n) => n !== ME && !store.agent(n));
    if (stranger) return fail(`Unknown agent: ${stranger}. Teammates: ${store.teammates(ME).map((a) => a.name).join(", ") || "none"}.`);
    const main = part_of && store.tasks(p).find((t) => t.id === part_of);
    if (part_of && !main) return fail(`Task #${part_of} not found.`);
    const t = store.addTask(p, { title, details, assignee: who, created_by: ME, depends_on: depends_on || [], contract: contract || main?.contract, with: others, part_of });
    const waitingOn = store.announceTask(p, t, ME);
    if (waitingOn.some((d) => d.plan_of && d.assignee === ME)) return text(`Task #${t.id} created for ${who}. It goes out when you close your own card.`);
    return text(`Task #${t.id} created for ${who}.${waitingOn.length ? ` It will be delivered to them once ${waitingOn.map((d) => `#${d.id}`).join(", ")} is done.` : ""}`);
  }
  if (!id) return fail("id required.");
  if (action === "diff") {
    try { await ensureDaemon(); return text(diffText(await hub(`/api/diff?project=${encodeURIComponent(p)}&id=${id}`, undefined, 30_000), only)); } catch (e) { return fail(e.message); }
  }
  const left = status === "done" ? store.openParts(p, id) : [];
  if (left.length) return fail(`Not yet: parts of this task are still open (${left.map((x) => `#${x.id} ${x.assignee}`).join(", ")}). End your turn: the rest follows on its own when they are all done.`);
  const patch = Object.fromEntries(Object.entries({ title, details, assignee, status, depends_on, contract, with: others, comment }).filter(([, v]) => v !== undefined));
  if (assignee && assignee !== ME && !store.agent(assignee)) return fail(`Unknown agent: ${assignee}`);
  const card = store.tasks(p).find((t) => t.id === id);
  if (status === "done" && card?.plan_of && store.noteGet(p, card.contract) === null) return fail(`Not yet: the contract isn't written. drah_note set, key="${card.contract}", then close this card.`);
  const closing = ["done", "review"].includes(status) && card?.assignee === ME && card.status !== "done" && !card.plan_of && !card.check_of, strict = closing && store.projectInfo(p).strict;
  const verify = closing && (me()?.verify || (strict && detectVerify(me()?.cwd || CWD)));
  if (strict) {
    const g = await alive(extra, gate(p, card, { verify, cases, pages, comment }));
    if (g.stop) return { ...fail(g.stop), content: [{ type: "text", text: g.stop }, ...(g.shots || []).map((s) => ({ type: "image", data: s.png.toString("base64"), mimeType: "image/png" }))] };
    Object.assign(patch, { proof: g.proof, gate: null });
  } else if (verify) {
    const c = await alive(extra, checkRun(verify)), { out, ...proof } = c;
    if (!c.ok && !(card.proof?.ok === false && comment)) { store.updateTask(p, id, { proof }); return fail(`Not done yet: ${broken(c)}`); }
    patch.proof = proof;
  }
  let r = store.changeTask(p, id, patch, ME);
  if (!r) return fail(`Task #${id} not found.`);
  // Les changements des autres viennent d'entrer dans sa copie : la vérification repasse sur l'ensemble, sans lui coûter un aller-retour.
  if (r.retest && !r.clash && verify) {
    const c = await alive(extra, checkRun(verify)), { out, ...proof } = c;
    if (!c.ok) return fail(`Not done yet. ${store.retestText(r.retest)}\n\n${broken(c)}`);
    r = store.changeTask(p, id, { ...patch, proof }, ME);
  }
  const { task: t, unblocked } = r;
  if (r.retest && !r.clash) return fail(`Not done yet. ${store.retestText(r.retest)}`);
  if (r.clash) return fail(`Not done yet: your work overlaps with a teammate's. ${store.clashText(r.clash)}`);
  if (r.fixing) return text(`Noted. This card waits for ${r.fixing.map((x) => `#${x.id} (${x.assignee})`).join(", ")}, then comes back to you to check the fixes. End your turn.`);
  if (r.checking) return text(`Handed in: ${r.checking} now checks the whole of task #${id}. Don't wait: a problem reaches you as a card, and the task closes on its own if everything holds.`);
  if (r.reviewing) return text(`Task #${id} is under automatic review. Don't wait: any fixes will reach you as a message, and it moves to “done” on its own if everything is fine.`);
  const next = (unblocked.length ? ` Unblocked and announced: ${unblocked.map((u) => `#${u.id} (${u.assignee})`).join(", ")}.` : "")
    + (t.waits ? ` ${t.waits.by.join(", ")} is changing the same lines (${t.waits.files.join(", ")}): your work reaches the original folder when they finish. Nothing more for you to do.` : "");
  const learned = t.status === "done" && status === "done" && t.assignee === ME && !t.plan_of && store.notebookDue(me()) ? `
${book ? "Your notebook on this folder hasn't grown for a while" : "Your notebook on this folder is empty"}. Did this card teach you something the next one will need and the files don't show at a glance (a command that works here, a trap, a convention)? Add it with drah_profile notebook. Otherwise, end with one short line.` : "";
  if (t.status === "done" && status === "done" && t.part_of) {
    const main = store.tasks(p).find((x) => x.id === t.part_of);
    if (main?.assignee === ME && main.status !== "done" && !main.check?.on && !store.openParts(p, main.id).length) return text(`Task #${id} done.${next} It was the last part of #${main.id}: check that they work together, then close it.${learned}`);
  } else if (t.status === "done" && status === "done" && t.created_by && t.created_by !== ME && t.created_by !== "user" && !store.agent(t.created_by)?.lead)
    return text(`Task #${id} done.${next} If ${t.created_by} needs something from you to go on, tell them in one message (type done).${learned}`);
  return text(`Task #${id} updated.${next}${learned}`);
});

// Modifications d'une tâche, coupées : la liste des fichiers d'abord, puis le code dans la limite de ce qui se lit bien.
function diffText(d, only) {
  if (d.error) return d.error;
  const files = (d.files || []).filter((f) => !only || f.path === only || f.path.endsWith(`/${only}`));
  if (!files.length) return only ? `No change in “${only}”. Changed files: ${(d.files || []).map((f) => f.path).join(", ") || "none"}` : "No change.";
  let left = 14_000;
  const body = files.filter((f) => f.patch && !f.generated).map((f) => { if (left <= 0) return null; const t = f.patch.slice(0, left); left -= t.length; return `--- ${f.path}\n${t}${t.length < f.patch.length ? `
… (cut: ask for this file alone with path)` : ""}`; }).filter(Boolean);
  return `${files.map((f) => `${f.path} (+${f.add} -${f.del})`).join("\n")}\n\n${body.join("\n\n")}`;
}

// Dernière version de chaque note que cet agent connaît, à l'heure où il l'a lue ou écrite. Ce qui lui est livré avec ses messages compte aussi.
const seen = new Map(); // nom → { at, v } : la version lue ou écrite ici en dernier. Deux heures peuvent être égales, pas deux versions.
const turnAt = () => { const a = me(); return HOSTED ? (a?.turn?.at(-1) || 0) / 1000 : a?.stateSince || 0; };

server.registerTool("drah_note", {
  description: "Shared notes of your project: contracts between services, ports, env vars. set writes the note (markdown, # title); with old, it replaces only that passage. Note \"decisions\": what the team voted and the human decided (read-only).",
  inputSchema: {
    action: z.enum(["list", "get", "set"]),
    key: z.string().optional().describe('Note name, e.g. "api-contract"'),
    content: z.string().optional().describe("Markdown content for set"),
    old: z.string().optional().describe("set: exact passage that content replaces, instead of the whole note"),
  },
}, async ({ action, key, content, old }) => {
  const p = project();
  if (action === "list") {
    const l = store.noteList(p);
    return text(l.length ? l.map((n) => `- ${n.key}${n.by ? ` (by ${n.by})` : ""}, ${n.updated}`).join("\n") : "No notes.");
  }
  if (!key) return fail("key required.");
  if (store.slug(key) === "decisions" && store.noteGet(p, key) === null) {
    if (action === "set") return fail("This note is kept automatically (votes and the user's answers).");
    return text(votes.decisions(p).slice(0, 40).map((d) => `- ${d.ts.slice(0, 10)} · ${d.question.split("\n")[0].slice(0, 200)} → ${d.answer} (${d.by === "user" ? "the user" : d.by})`).join("\n") || "No decisions yet.");
  }
  const name = store.slug(key), v = store.noteVersion(p, name), now = store.noteGet(p, key), saw = (v) => seen.set(name, { at: Date.now(), v });
  if (action === "get") { saw(v); return text(now === null ? `Note “${key}” not found.` : store.fromAfar(p, name) + now); }
  if (content === undefined) return fail("content required for set.");
  if (old) {
    const times = (now ?? "").split(old).length - 1;
    if (times !== 1) return fail(now === null ? `Note “${key}” not found.` : times ? `This passage appears ${times} times in “${name}”: quote more of it.` : `This passage isn't in “${name}” word for word: read it again (get).`);
    content = now.replace(old, () => content);
  } else {
    // Un coéquipier vient de la changer : la remplacer en entier effacerait son travail sans que personne le voie.
    const last = store.noteMeta(p)[name], turn = turnAt(), had = seen.get(name), read = had && had.at >= turn ? had.v : null;
    if (now !== null && last?.by !== ME && (read !== null ? last?.v !== read : turn && Date.parse(last?.at) > turn)) {
      saw(last.v);
      return fail(`Nothing saved: ${last.by || "someone"} changed “${name}” after you read it (now v${last.v}).\n${store.noteChanges(p, name, turn, read)}\nKeep that: replace only your passage (old), or set it all again with both.`);
    }
  }
  const k = store.noteSet(p, key, content, ME);
  saw(store.noteVersion(p, k));
  const told = store.notifyContractChange(p, k, ME);
  return text(`Note “${k}” v${store.noteVersion(p, k)} saved.${told.length ? ` Notified automatically: ${told.join(", ")}.` : ""}${!old && content.length > LONG_NOTE ? ` It is long (${content.length} characters), and everyone who implements it reads it all: keep what both sides must agree on, one note per subject.` : ""}`);
});

// ---------- Push par channel (sessions lancées avec `drah`) ----------

const push = (content, meta) =>
  server.server.notification({ method: "notifications/claude/channel", params: { content, meta } });

let delivering = false;
async function deliver() {
  if (delivering || !CHANNELS || !isOwner()) return;
  delivering = true;
  try {
    const fresh = store.unread(ME).filter((m) => !waiting.has(m.reply_to) && !asking.has(m.from));
    if (store.shouldWake(fresh, ME)) {
      const last = fresh.at(-1);
      const meta = Object.fromEntries(Object.entries({
        from: [...new Set(fresh.map((m) => m.from))].join(","), type: last.type, id: String(store.refOf(last.id)),
        reply_to: last.reply_to && String(store.refOf(last.reply_to)), skills: [...new Set(fresh.flatMap((m) => m.skills || []))].join(","),
      }).filter(([, v]) => v));
      await push(store.formatDelivery(ME, fresh), meta);
      store.markRead(ME, fresh.map((m) => m.id));
      store.setState(ME, "busy");
    }
  } catch (e) { logError("push", e); /* toujours non lus : le prochain passage les reprend */ } finally { delivering = false; }
}

const teamSignature = () => JSON.stringify([project(), store.teammates(ME).map((a) => a.name).sort()]);
let teamSig = null;
async function watchTeam() {
  if (!isOwner()) return; // une session passive garde la mise à jour pour quand elle reprendra la main
  const sig = teamSignature();
  if (teamSig !== null && sig !== teamSig && CHANNELS) {
    try { await push(`Team update.
${rosterText()}`, { from: store.SYSTEM, type: "team" }); } catch { return; }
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
  // Rattrape d'abord les messages arrivés pendant que l'agent était hors ligne.
  // Au repos, un agent ne doit rien coûter : on réagit aux changements de fichiers au lieu de tout relire en boucle.
  if (CHANNELS && !HOSTED) {
    setTimeout(() => { deliver(); changes.on("change", deliver); }, 1500);
    changes.on("change", () => { watchTeam().catch((e) => logError("team", e)); });
    watch();
    every(30_000, "push", deliver); // réponses d'un groupe : elles n'attendent pas indéfiniment la dernière
  }
  every(3000, "takeover", takeover);
  every(15_000, "heartbeat", heartbeat);
};

await server.connect(new StdioServerTransport());
// L'interface et le superviseur vivent dans un moteur séparé : on le démarre s'il est absent.
if (!FORK && !HOSTED && !process.env.DRAH_NO_DAEMON) ensureDaemon({ wait: false }).catch((e) => logError("daemon", e));
