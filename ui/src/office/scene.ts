// Traduit l'état réel d'un projet en une scène : qui est là, ce qu'il fait, ce qui attend.
import { crewOf, getStore, guestsOf, type HubState, type Note, type Task } from "@/lib/api";
import { openVotes, type Talk } from "@/lib/talk";
import { hueOf, isActive, moodOf, parseLook } from "@/lib/util";
import type { Actor, Scene, Tool } from "./engine";

const TOOLS: [RegExp, Tool][] = [[/^(Writes to|Asks|Votes|Reacts|Shows|Écrit à|T'écrit|Demande|Vote|Réagit|Montre)/, "message"], [/^(Runs|Exécute)/, "commande"], [/^(Reads|Searches|Rereads|Looks|Thinking|Lit|Cherche|Relit|Consulte|Réfléchit)/, "lecture"]];
const COLUMN: Record<Task["status"], number> = { todo: 0, doing: 1, review: 2, blocked: 2, done: 3 };

export function sceneOf(hub: HubState | null, project: string | null, tasks: Task[], notes: Note[], talk?: Talk): Scene {
  const crew = crewOf(hub, project), names = new Set(crew.map((a) => a.name)), voting = new Set(talk ? openVotes(talk).flatMap((v) => [v.from, ...v.to]) : []);
  const reviewed = tasks.find((t) => t.review?.state === "running" || t.review?.state === "queued"), checking = notes.some((n) => n.check?.state === "running");
  const actors: Actor[] = crew.map((a) => ({
    id: a.name, name: a.name, hue: hueOf(a.name), look: parseLook(a.look), role: a.lead ? "lead" : undefined, guest: a.remote ?? undefined,
    status: isActive(a) ? "travail" : a.status === "idle" ? "libre" : a.status === "paused" ? "pause" : "absent",
    tool: TOOLS.find(([re]) => re.test(a.now))?.[1] ?? "code", typing: !!a.typing, unread: a.waiting?.length,
    subs: a.subs?.map((s) => ({ id: s.id, label: s.now ? `${s.name} : ${s.now}` : s.name })),
    waiting: hub!.questions.some((q) => q.from === a.name) || hub!.approvals.some((x) => x.agent === a.name), voting: voting.has(a.name) && !isActive(a),
  }));
  actors.push({ id: "user", name: "user", hue: hueOf("user"), look: parseLook(hub?.settings.me.look), role: "you", status: project === getStore().project ? "libre" : "absent" });
  for (const g of guestsOf(hub, project)) actors.push({ id: g.id, name: g.id, hue: hueOf(g.id), look: parseLook(g.me?.look), role: "you", guest: g.machine, status: g.here ? "libre" : "absent" });
  if (reviewed || checking) actors.push({ id: "relecteur", name: "relecteur", hue: hueOf("relecteur"), role: "reviewer", status: "travail", tool: "lecture", reviewing: reviewed && names.has(reviewed.assignee) ? reviewed.assignee : crew.find((a) => !a.lead)?.name });
  const last = notes.reduce<Note | null>((b, n) => (!b || n.updated > b.updated ? n : b), null);
  return {
    mood: moodOf(project), actors, contract: last?.v,
    cards: tasks.slice(-32).map((t) => ({ column: COLUMN[t.status], hue: hueOf(t.assignee) })),
    pending: (hub?.questions.filter((q) => q.project === project).length ?? 0) + (hub?.approvals.filter((x) => names.has(x.agent)).length ?? 0),
  };
}
