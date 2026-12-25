// Ce qu'on peut faire à un agent, une tâche, un accord ou un projet. Une seule définition, appelée par les menus, les fiches et le clavier.
import { actions, getStore, selectProject, type Agent, type Task } from "@/lib/api";
import { displayName, engineName, isActive, isPaused, plural, projectLabel } from "@/lib/util";
import { ui } from "@/lib/ui";
import { confirmAction, run, toast } from "./shared";

const control = (a: Agent, action: string, ok?: string, extra = {}) => run(actions.control(a.name, action, extra), ok);
export const isLocal = (a: Agent) => !a.remote;
// Une session de terminal est ouverte dans ce dossier : elle seule peut travailler.
export const inTerminal = (a: Agent) => isLocal(a) && !a.hosted && a.status !== "offline";

export const acts = {
  wake: async (a: Agent) => {
    if (!a.hosted && !(await confirmAction({ title: `Faire venir ${displayName(a.name)} ici ?`, description: "Il repart d'une session neuve dans son dossier, avec ses messages, ses tâches et les accords, mais sans l'historique de son terminal.", action: "Le faire venir" }))) return;
    control(a, "start");
  },
  sleep: (a: Agent) => control(a, "stop"),
  interrupt: (a: Agent) => control(a, "interrupt", `${displayName(a.name)} s'arrête.`),
  restart: (a: Agent) => control(a, "restart", `${displayName(a.name)} redémarre.`),
  fresh: async (a: Agent) => {
    if (await confirmAction({ title: `Vider la mémoire de ${displayName(a.name)} ?`, description: "Il oublie sa conversation et repart léger. Son dossier, ses tâches, les accords et la discussion ne changent pas.", action: "Vider sa mémoire" })) control(a, "new-session", "Mémoire vidée.");
  },
  // Chaque abonnement garde sa conversation avec lui : on peut revenir en arrière sans rien perdre.
  engine: async (a: Agent, id: string) => {
    const from = a.engine || "claude";
    if (id === from || !(await run(actions.setEngine(a.name, id).then(() => true)))) return;
    toast(`${displayName(a.name)} continue sur ${engineName(id)}, avec ses tâches et ses derniers messages.`, "info", () => run(actions.setEngine(a.name, from), `${displayName(a.name)} revient sur ${engineName(from)}.`));
  },
  open: (a: Agent, how: "vscode" | "explorer" | "terminal") => run(actions.control(a.name, "open", { how }), how === "vscode" ? "VS Code s'ouvre." : how === "explorer" ? "Dossier ouvert." : "Le terminal prend la main."),
  move: (a: Agent, project: string | null) => run(actions.member(a.name, project), project ? `${displayName(a.name)} rejoint ${projectLabel(project)}.` : `${displayName(a.name)} quitte l'étage.`),
  forget: async (a: Agent) => {
    if (!(await confirmAction({ title: `Retirer ${displayName(a.name)} ?`, description: "Il s'arrête et disparaît d'Agent Bridge avec ses réglages. Son dossier et son code ne sont pas touchés.", action: "Retirer", destructive: true }))) return;
    if (await control(a, "forget", `${displayName(a.name)} est retiré.`)) ui.closeAgent();
  },
  // La bonne action du moment : arrêter celui qui travaille, réveiller celui qui dort, endormir celui qui attend.
  main: (a: Agent) => (isActive(a) ? acts.interrupt(a) : isPaused(a) ? acts.wake(a) : acts.sleep(a)),
  team: (action: "start" | "stop" | "interrupt", project = getStore().project) => run(actions.team(action, project), { start: "L'équipe se réveille.", stop: "L'équipe s'endort.", interrupt: "Travaux en cours interrompus." }[action]),

  nudge: (t: Task) => run(actions.send({ to: [t.assignee], text: `Reprends la tâche #${t.id} « ${t.title} » là où tu en étais, puis mets-la à jour.` }), `${displayName(t.assignee)} est relancé.`),
  give: (t: Task, to: string) => (to === t.assignee ? undefined : run(actions.updateTask(t.id, { assignee: to }), `« ${t.title} » passe à ${displayName(to)}.`)),
  // Un statut se change d'un geste, il doit aussi s'annuler d'un geste.
  status: async (t: Task, status: Task["status"], label: string) => { const before = t.status; if (status !== before && (await run(actions.updateTask(t.id, { status }).then(() => true)))) toast(`« ${t.title} » : ${label.toLowerCase()}.`, "info", () => run(actions.updateTask(t.id, { status: before }))); },
  removeTask: async (t: Task) => {
    if (!(await confirmAction({ title: `Supprimer « ${t.title} » ?`, description: "Les tâches qui l'attendaient sont débloquées. C'est définitif.", action: "Supprimer", destructive: true }))) return false;
    return !!(await run(actions.deleteTask(t.id).then(() => true), "Tâche supprimée."));
  },
  removeNote: async (key: string) => {
    const n = getStore().tasks.filter((t) => t.contract === key && t.status !== "done").length;
    if (!(await confirmAction({ title: `Supprimer « ${key} » ?`, description: `${n ? `${plural(n, "tâche")} en cours s'y ${n > 1 ? "réfèrent" : "réfère"}. ` : ""}C'est définitif, pour toute l'équipe.`, action: "Supprimer", destructive: true }))) return false;
    return !!(await run(actions.deleteNote(key).then(() => true), "Accord supprimé."));
  },
  removeProject: async (p: string) => {
    if (!(await confirmAction({ title: `Supprimer l'étage « ${projectLabel(p)} » ?`, description: "Ses tâches, ses accords et son chef d'équipe sont supprimés définitivement. Ses agents et leurs dossiers sont conservés.", action: "Supprimer l'étage", destructive: true }))) return;
    if (p === getStore().project) { const next = getStore().hub?.projects.find((x) => x !== p); if (next) selectProject(next); }
    await run(actions.deleteProject(p), "Étage supprimé.");
  },
};
