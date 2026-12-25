// Hooks Claude Code : réveil automatique sans channels (extension VS Code, `claude` simple).
//   wait   : asyncRewake sur SessionStart/Stop — attend un message, puis réveille Claude (exit 2 + stderr)
//   prompt : UserPromptSubmit — marque l'agent occupé et joint les messages non lus au prompt
import fs from "node:fs";
import path from "node:path";
import * as store from "./store.js";

// Session hébergée par le démon (ou copie /btw) : c'est lui qui livre les messages, pas les hooks.
if (process.env.BRIDGE_HOSTED === "1") process.exit(0);

const mode = process.argv[2];
let input = {};
try { input = JSON.parse(fs.readFileSync(0, "utf8") || "{}"); } catch { /* pas d'entrée */ }
const cwd = input.cwd || process.cwd();

const findMe = () => store.agentByCwd(cwd);

if (mode === "prompt") {
  const me = findMe();
  if (!me) process.exit(0);
  store.setState(me.name, "busy");
  const msgs = store.unread(me.name);
  if (msgs.length && !(me.channels && me.online)) {
    store.markRead(me.name, msgs.map((m) => m.id));
    const ctx = `[Agent Bridge] Messages reçus pour toi :\n\n${store.formatDelivery(me.name, msgs)}`;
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
let read = null; // taille du journal et présence au dernier passage : rien de neuf, rien à relire

const waiterFile = (n) => path.join(store.WAITERS, `${n}.pid`);
const stillMine = () => { try { return Number(fs.readFileSync(waiterFile(name), "utf8")) === process.pid; } catch { return false; } };

function wake(text) {
  store.setState(name, "busy");
  process.stderr.write(`[Agent Bridge] ${text}\n\nTraite ceci maintenant comme une demande normale (règles : instructions du serveur MCP bridge).`);
  process.exit(2);
}

function pendingTasksNudge(me) {
  if (!me.project || input.hook_event_name !== "Stop") return null;
  const mine = store.tasks(me.project).filter((t) => t.assignee === me.name && t.status === "todo" && t.created_by !== me.name && !t.nudged && !store.openDeps(me.project, t).length);
  if (!mine.length) return null;
  for (const t of mine) store.updateTask(me.project, t.id, { nudged: true });
  return `Tâches en attente pour toi dans le projet « ${me.project} » :\n${mine.map((t) => `- #${t.id} ${t.title} (demandée par ${t.created_by})${t.details ? `\n  ${t.details}` : ""}`).join("\n")}\n` +
    `Prends la première (bridge_task update status=doing), fais-la, puis passe-la en done et préviens qui l'a demandée.`;
}

if (input.hook_event_name === "Stop") { const me = findMe(); if (me) store.setState(me.name, "idle"); }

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
      if (me.channels && me.online) process.exit(0); // session lancée avec `bridge` : le serveur pousse lui-même
      if (me.hosted) process.exit(0); // agent hébergé : le démon lui livre ses messages
      if (me.online) {
        offlineSince = null;
        const size = store.logSize(), msgs = read === size ? [] : store.unread(name);
        read = size;
        if (store.shouldWake(msgs, name)) {
          store.markRead(name, msgs.map((m) => m.id));
          wake(`Nouveau(x) message(s) pour toi, agent « ${name} » :\n\n${store.formatDelivery(name, msgs)}`);
        }
      } else if ((read = null, Date.now() - started > START_GRACE_MS)) {
        // Serveur MCP absent : session fermée ou bridge déconnecté. Ne rien consommer, s'arrêter.
        offlineSince ??= Date.now();
        if (Date.now() - offlineSince > 30_000) process.exit(0);
      }
    } else if (Date.now() - started > START_GRACE_MS) {
      process.exit(0); // ce dossier n'est pas un agent
    }
  } catch { /* fichier momentanément illisible : on réessaie au tour suivant */ }
  store.sleep(POLL_MS);
}
