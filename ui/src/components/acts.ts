// Ce qu'on peut faire à un agent, une tâche, un accord ou un projet. Une seule définition, appelée par les menus, les fiches et le clavier.
import { actions, getStore, selectProject, type Agent, type Task } from "@/lib/api";
import { displayName, engineName, isActive, isPaused, projectLabel } from "@/lib/util";
import { ui } from "@/lib/ui";
import { confirmAction, run, toast } from "./shared";
import { tr, trn } from "@/lib/i18n";

const control = (a: Agent, action: string, ok?: string, extra = {}) => run(actions.control(a.name, action, extra), ok);
export const isLocal = (a: Agent) => !a.remote;
// Une session de terminal est ouverte dans ce dossier : elle seule peut travailler.
export const inTerminal = (a: Agent) => isLocal(a) && !a.hosted && a.status !== "offline";

export const acts = {
  wake: async (a: Agent) => {
    if (!a.hosted && !(await confirmAction({ title: tr("Bring {0} in here?", displayName(a.name)), description: tr("It starts a fresh session in its folder, with its messages, its tasks and the contracts, but without the history of its terminal."), action: tr("Bring it in") }))) return;
    control(a, "start");
  },
  sleep: (a: Agent) => control(a, "stop"),
  interrupt: (a: Agent) => control(a, "interrupt", tr("{0} is stopping.", displayName(a.name))),
  restart: (a: Agent) => control(a, "restart", tr("{0} is restarting.", displayName(a.name))),
  fresh: async (a: Agent) => {
    if (await confirmAction({ title: tr("Clear {0}'s memory?", displayName(a.name)), description: tr("It forgets its conversation and starts light. Its folder, its tasks, the contracts and the chat don't change."), action: tr("Clear its memory") })) control(a, "new-session", tr("Memory cleared."));
  },
  // Ce qu'il chargeait dans chaque conversation sans s'en servir : la suite commence bien plus légère.
  light: async (a: Agent) => {
    if (await confirmAction({ title: tr("Switch {0} to the light profile?", displayName(a.name)), description: tr("It keeps its folder's instructions and the team's tools, but no longer loads your plugins, skills, MCP servers and global rules. It restarts and keeps its conversation. You can go back in its settings."), action: tr("Switch") })) run(actions.control(a.name, "settings", { light: true }), tr("Saved, it's restarting."));
  },
  // Chaque abonnement garde sa conversation avec lui : on peut revenir en arrière sans rien perdre.
  engine: async (a: Agent, id: string) => {
    const from = a.engine || "claude";
    if (id === from || !(await run(actions.setEngine(a.name, id).then(() => true)))) return;
    toast(tr("{0} goes on with {1}, with its tasks and its latest messages.", displayName(a.name), engineName(id)), "info", () => run(actions.setEngine(a.name, from), tr("{0} is back on {1}.", displayName(a.name), engineName(from))));
  },
  open: (a: Agent, how: "vscode" | "explorer" | "terminal") => run(actions.control(a.name, "open", { how }), how === "vscode" ? tr("VS Code is opening.") : how === "explorer" ? tr("Folder opened.") : tr("The terminal takes over.")),
  move: (a: Agent, project: string | null) => run(actions.member(a.name, project), project ? tr("{0} joins {1}.", displayName(a.name), projectLabel(project)) : tr("{0} leaves the floor.", displayName(a.name))),
  forget: async (a: Agent) => {
    if (!(await confirmAction({ title: tr("Remove {0}?", displayName(a.name)), description: a.copyOf ? tr("It stops and disappears from Drah Work with its settings and its git copy. If some of its work hasn't gone back to the original folder yet, the copy is kept.") : tr("It stops and disappears from Drah Work with its settings. Its folder and its code are left alone."), action: tr("Remove"), destructive: true }))) return;
    const r = await control(a, "forget");
    if (r) { ui.closeAgent(); toast(r.kept ? tr("{0} is removed. Its unfinished work is kept in {1}.", displayName(a.name), r.kept) : tr("{0} is removed.", displayName(a.name))); }
  },
  // La bonne action du moment : arrêter celui qui travaille, réveiller celui qui dort, endormir celui qui attend.
  main: (a: Agent) => (isActive(a) ? acts.interrupt(a) : isPaused(a) ? acts.wake(a) : acts.sleep(a)),
  team: (action: "start" | "stop" | "interrupt", project = getStore().project) => run(actions.team(action, project), { start: tr("The team is waking up."), stop: tr("The team is going to sleep."), interrupt: tr("Current work interrupted.") }[action]),

  nudge: (t: Task) => run(actions.send({ to: [t.assignee], text: tr("Resume the task #{0} “{1}” where you left off, then update it.", t.id, t.title) }), tr("{0} gets a reminder.", displayName(t.assignee))),
  give: (t: Task, to: string) => (to === t.assignee ? undefined : run(actions.updateTask(t.id, { assignee: to }), tr("“{0}” goes to {1}.", t.title, displayName(to)))),
  // Un statut se change d'un geste, il doit aussi s'annuler d'un geste.
  status: async (t: Task, status: Task["status"], label: string) => { const before = t.status; if (status !== before && (await run(actions.updateTask(t.id, { status }).then(() => true)))) toast(tr("“{0}”: {1}.", t.title, label.toLowerCase()), "info", () => run(actions.updateTask(t.id, { status: before }))); },
  // Ses changements deviennent un commit sur la branche en cours. Les fichiers, qui les ont déjà, ne bougent pas.
  land: async (t: Task) => { const r = await run(actions.land(t.id)); if (r) toast(r.commits ? tr("“{0}” is committed on {1}.", t.title, r.branch) : tr("“{0}” was already on {1}.", t.title, r.branch)); return !!r; },
  removeTask: async (t: Task) => {
    if (!(await confirmAction({ title: tr("Delete “{0}”?", t.title), description: tr("The tasks waiting for it are unblocked. This can't be undone."), action: tr("Delete"), destructive: true }))) return false;
    return !!(await run(actions.deleteTask(t.id).then(() => true), tr("Task deleted.")));
  },
  removeNote: async (key: string) => {
    const n = getStore().tasks.filter((t) => t.contract === key && t.status !== "done").length;
    if (!(await confirmAction({ title: tr("Delete “{0}”?", key), description: `${n ? `${trn(n, "{0} task in progress refers to it.", "{0} tasks in progress refer to it.")} ` : ""}${tr("This can't be undone, for the whole team.")}`, action: tr("Delete"), destructive: true }))) return false;
    return !!(await run(actions.deleteNote(key).then(() => true), tr("Contract deleted.")));
  },
  removeProject: async (p: string) => {
    if (!(await confirmAction({ title: tr("Delete the floor “{0}”?", projectLabel(p)), description: tr("Its tasks, its contracts and its team lead are deleted for good. Its agents and their folders are kept."), action: tr("Delete the floor"), destructive: true }))) return;
    if (p === getStore().project) { const next = getStore().hub?.projects.find((x) => x !== p); if (next) selectProject(next); }
    await run(actions.deleteProject(p), tr("Floor deleted."));
  },
};
