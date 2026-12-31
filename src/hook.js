// Hooks Claude Code : réveil automatique sans channels (extension VS Code, `claude` simple).
//   wait   : asyncRewake sur SessionStart/Stop — attend un message, puis réveille Claude (exit 2 + stderr)
//   prompt : UserPromptSubmit — marque l'agent occupé et joint les messages non lus au prompt
import fs from "node:fs";
import path from "node:path";
import * as store from "./store.js";
import * as copies from "./copies.js";

// Session hébergée par le moteur (ou copie /btw) : c'est lui qui livre les messages, pas les hooks.
// BRIDGE_HOSTED : lancée par un moteur d'avant la version 5, encore en marche pendant la mise à jour.
if (process.env.DRAH_HOSTED === "1" || process.env.BRIDGE_HOSTED === "1") process.exit(0);
// `claude -p`, lancé par un script : personne à réveiller, et ses messages ne sont pas pour lui. Claude Code attendait la fin du veilleur avant de
// commencer, puis avant de rendre la main : 45 s à chaque fois.
if (process.env.CLAUDE_CODE_ENTRYPOINT === "sdk-cli") process.exit(0);

const mode = process.argv[2];
let input = {};
try { input = JSON.parse(fs.readFileSync(0, "utf8") || "{}"); } catch { /* pas d'entrée */ }
const cwd = input.cwd || process.cwd();

const findMe = () => store.agentByCwd(cwd);

if (mode === "prompt") {
  const me = findMe();
  if (!me) process.exit(0);
  store.setState(me.name, "busy");
  try { copies.begin(me.name); } catch { /* dossier occupé : son brouillon ne sera pas mis à part, rien de plus */ }
  const msgs = store.unread(me.name);
  if (msgs.length && !(me.channels && me.online)) {
    store.markRead(me.name, msgs.map((m) => m.id));
    const ctx = `[Drah Work] Messages for you:

${store.formatDelivery(me.name, msgs)}`;
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: ctx } }));
  }
  process.exit(0);
}

if (mode !== "wait") process.exit(0);

// ---------- wait : un seul veilleur par agent ; le plus récent remplace les autres ----------

const POLL_MS = 800;
const START_GRACE_MS = 45_000; // au démarrage, le serveur MCP peut mettre quelques secondes à s'enregistrer
const started = Date.now();
let name = null;
let offlineSince = null;
let read = null, readAt = 0; // taille du journal et présence au dernier passage : rien de neuf, rien à relire

const waiterFile = (n) => path.join(store.WAITERS, `${n}.pid`);
const stillMine = () => { try { return Number(fs.readFileSync(waiterFile(name), "utf8")) === process.pid; } catch { return false; } };

function wake(text) {
  store.setState(name, "busy");
  process.stderr.write(`[Drah Work] ${text}

Handle this now like a normal request (rules: instructions of the drah MCP server).`);
  process.exit(2);
}

function pendingTasksNudge(me) {
  if (!me.project || input.hook_event_name !== "Stop") return null;
  const mine = store.tasks(me.project).filter((t) => t.assignee === me.name && t.status === "todo" && !t.held && t.created_by !== me.name && !t.nudged && !store.openDeps(me.project, t).length);
  if (!mine.length) return null;
  for (const t of mine) store.updateTask(me.project, t.id, { nudged: true });
  return `Tasks waiting for you in the project “${me.project}”:
${mine.map((t) => `- #${t.id} ${t.title} (asked by ${t.created_by})${t.details ? `\n  ${t.details}` : ""}`).join("\n")}
` +
    "Take the first one (drah_task update status=doing), do it, then set it to done and tell whoever asked for it.";
}

if (input.hook_event_name === "Stop") {
  const me = findMe();
  if (me) store.setState(me.name, "idle");
  try { if (me && copies.expects(me.name) && !(me.project && store.draftsOf(me.project, me.name).length)) store.letIn(me.project, me.name); } catch { /* au prochain arrêt */ }
}

for (;;) {
  try {
    const me = name ? store.agent(name) : findMe();
    if (name && !me) process.exit(0); // agent oublié entre-temps
    if (me && !name) {
      name = me.name;
      fs.writeFileSync(waiterFile(name), String(process.pid));
      const nudge = me.online ? pendingTasksNudge(me) : null;
      if (nudge) wake(nudge);
    }
    if (name) {
      if (!stillMine()) process.exit(0); // un veilleur plus récent a pris le relais
      if (me.channels && me.online) process.exit(0); // session lancée avec `drah` : le serveur pousse lui-même
      if (me.hosted) process.exit(0); // agent hébergé : le moteur lui livre ses messages
      if (me.online) {
        offlineSince = null;
        const size = store.logSize(), again = read !== size || Date.now() - readAt > 30_000, msgs = again ? store.unread(name) : [];
        if (again) { read = size; readAt = Date.now(); }
        if (store.shouldWake(msgs, name)) {
          store.markRead(name, msgs.map((m) => m.id));
          wake(`New message(s) for you, agent “${name}”:

${store.formatDelivery(name, msgs)}`);
        }
      } else if ((read = null, Date.now() - started > START_GRACE_MS)) {
        // Serveur MCP absent : session fermée ou serveur déconnecté. Ne rien consommer, s'arrêter.
        offlineSince ??= Date.now();
        if (Date.now() - offlineSince > 30_000) process.exit(0);
      }
    } else if (Date.now() - started > START_GRACE_MS) {
      process.exit(0); // ce dossier n'est pas un agent
    }
  } catch { /* fichier momentanément illisible : on réessaie au tour suivant */ }
  store.sleep(POLL_MS);
}
