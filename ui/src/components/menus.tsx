// Ce que propose chaque menu : un agent, un étage, un message, une tâche, un accord. Le raccourci affiché à droite fait la même chose au clavier.
import { AppWindow, ArrowLeftRight, BellRing, Building2, CirclePause, ClipboardCopy, CornerUpLeft, DoorOpen, Eraser, Eye, FileDiff, FolderOpen, Forward, Hand, ListPlus, LogOut, MessageCircle, Moon, Palette, PenLine, Pin, PinOff, Play, RotateCcw, ScanSearch, SlidersHorizontal, Sparkles, SquareTerminal, Trash2, UserPlus, UserRound, Volume2, VolumeX } from "lucide-react";
import { actions, crewOf, getStore, type Agent, type Message } from "@/lib/api";
import { displayName, isActive, isMine, isPaused, plain, projectLabel, usedText } from "@/lib/util";
import { extraOf } from "@/lib/talk";
import { getUi, ui } from "@/lib/ui";
import { speak, speaking } from "@/lib/speech";
import { acts, inTerminal, isLocal } from "./acts";
import { COLS } from "./Tasks";
import type { Item } from "./Menu";
import { copy, run } from "./shared";

export const QUICK = ["👍", "✅", "❤️", "🔥", "👀", "🤔"];
export const EMOJIS = [...QUICK, "😂", "🎉", "👏", "🙏", "💪", "🚀", "💡", "🐛", "⚠️", "❌", "❓", "⏳", "👋", "💯", "☕"];
const crewNames = () => { const { hub, project } = getStore(); return crewOf(hub, project).map((a) => a.name); };

export const engineItems = (a: Agent): Item[] => {
  const { engines = [], usage } = getStore().hub ?? {}, now = a.engine || "claude";
  return engines.filter((e) => e.installed || e.id !== "gemini").map((e) => ({ label: e.name, on: e.id === now, hint: e.id === now ? undefined : !e.installed ? "à ajouter…" : usage?.refused[e.id] ? "à reconnecter" : usage?.limits.some((l) => l.engine === e.id) ? "limite atteinte" : usedText(usage?.plans[e.id]) || e.label, run: () => (e.installed ? acts.engine(a, e.id) : ui.open("settings", "plans")) }));
};

export function agentItems(name: string): Item[] {
  const { hub } = getStore(), a = hub?.agents.find((x) => x.name === name);
  if (name === "user") return [{ label: "Changer mon personnage", icon: PenLine, run: () => { ui.dress(true); ui.open("settings", "you"); } }, { label: "Voir ce qui m'attend", icon: BellRing, run: () => ui.tray(true) }];
  if (name === "relecteur") return [{ label: "Choisir son modèle", icon: SlidersHorizontal, run: () => ui.open("settings", "agents") }];
  if (!a) return [];
  const talk: Item[] = [{ label: `Écrire à ${displayName(name)}`, icon: MessageCircle, run: () => ui.write({ to: [name] }) }, { label: "Lui confier une tâche", icon: ListPlus, run: () => ui.openTask(null, { assignee: name }) }];
  if (!isLocal(a)) return [...talk, "-", { label: "Sa fiche", icon: UserRound, run: () => ui.openAgent(name) }];
  const elsewhere = (hub?.projects ?? []).filter((p) => p !== a.project);
  return [
    ...talk, "-",
    ...(isActive(a) ? [{ label: "Interrompre", icon: Hand, run: () => acts.interrupt(a) }] : []),
    ...(isPaused(a) ? [{ label: "Réveiller", icon: Play, off: inTerminal(a), run: () => acts.wake(a) }] : a.hosted ? [{ label: "Endormir", icon: Moon, run: () => acts.sleep(a) }] : [{ label: "Faire venir ici", icon: DoorOpen, off: inTerminal(a), hint: "ouvert au terminal", run: () => acts.wake(a) }]),
    ...(a.hosted ? [{ label: "Vider sa mémoire…", icon: Eraser, run: () => acts.fresh(a) }] : []),
    ...(a.hosted && !isPaused(a) ? [{ label: "Redémarrer", icon: RotateCcw, run: () => acts.restart(a) }] : []),
    "-",
    { label: "Sa fiche", icon: UserRound, run: () => ui.openAgent(name) },
    { label: "Changer son personnage", icon: PenLine, run: () => { ui.dress(true); ui.openAgent(name, "profile"); } },
    ...(a.hosted ? [{ label: "Changer d'abonnement", icon: ArrowLeftRight, sub: engineItems(a) }] : []),
    { label: "Ouvrir son dossier", icon: FolderOpen, sub: [
      { label: "Dans VS Code", icon: AppWindow, run: () => acts.open(a, "vscode") }, { label: "Dans l'explorateur", icon: FolderOpen, run: () => acts.open(a, "explorer") }, { label: "Dans un terminal, pour prendre la main", icon: SquareTerminal, run: () => acts.open(a, "terminal") },
    ] },
    ...(a.lead ? [] : [{ label: "Changer d'étage", icon: Building2, sub: [...elsewhere.map((p): Item => ({ label: projectLabel(p), run: () => acts.move(a, p) })), ...(a.project ? [{ label: "Sans étage", icon: LogOut, run: () => acts.move(a, null) }] : [])] as Item[] }]),
    "-",
    { label: "Retirer…", icon: Trash2, danger: true, run: () => acts.forget(a) },
  ].filter((x, i, l) => !(x === "-" && l[i - 1] === "-")) as Item[];
}

export function projectItems(p: string): Item[] {
  const { hub, project } = getStore(), crew = crewOf(hub, p).filter((a) => a.hosted && !a.remote);
  return [
    ...(p !== project ? [{ label: "Y aller", icon: DoorOpen, run: () => ui.project(p) }, "-" as const] : []),
    { label: "Changer l'ambiance", icon: Palette, run: () => { ui.project(p); ui.open("project-edit"); } },
    { label: "Installer un agent", icon: UserPlus, run: () => { ui.project(p); ui.open("launch"); } },
    "-",
    { label: "Réveiller l'équipe", icon: Play, off: !crew.some(isPaused), run: () => acts.team("start", p) },
    { label: "Interrompre les travaux", icon: Hand, off: !crew.some(isActive), run: () => acts.team("interrupt", p) },
    { label: "Endormir l'équipe", icon: Moon, off: !crew.some((a) => !isPaused(a)), run: () => acts.team("stop", p) },
    "-",
    { label: "Supprimer l'étage…", icon: Trash2, danger: true, run: () => acts.removeProject(p) },
  ];
}

export const floorItems = (): Item[] => {
  const { floor } = getUi(), p = getStore().project;
  return [
    ...[3, 2, 1].map((h): Item => ({ label: { 3: "Grand", 2: "Normal", 1: "Petit" }[h]!, on: floor === h, run: () => ui.floor(h) })), { label: "Replié", keys: "Alt 0", run: () => ui.floor(0) }, "-",
    { label: "Changer l'ambiance", icon: Palette, off: !p, run: () => ui.open("project-edit") }, { label: "Voir tout l'immeuble", icon: Building2, keys: "I", run: () => ui.go("tower") },
  ];
};

export const react = (id: number, emoji: string) => { run(actions.react(id, emoji)); };
export const isPinned = (id: number) => extraOf(getStore().talk, id).reactions.some((r) => r.emoji === "📌");
// Une tâche tirée d'un message : sa première phrase pour titre, le message entier dans les détails.
export const taskFrom = (m: Message) => {
  const all = plain(m.text), first = all.match(/^.{12,}?[.!?](?=\s|$)/)?.[0].replace(/\.$/, "") ?? all, title = first.length > 90 ? `${first.slice(0, 90).replace(/\s+\S*$/, "")}…` : first;
  ui.openTask(null, { title, details: all.length > title.length + 1 ? m.text.trim() : "", assignee: isMine(m) ? m.to.find((n) => crewNames().includes(n)) : crewNames().includes(m.from) ? m.from : undefined });
};
export const forward = (m: Message, to: string) => ui.write({ to: [to], text: `${displayName(m.from)} a écrit :\n${m.text.trim().split("\n").map((l) => `> ${l}`).join("\n")}\n\n` });

export function messageItems(id: number): Item[] {
  const m = getStore().talk.byId.get(id) ?? getStore().asked.get(id);
  if (!m) return [];
  const mine = extraOf(getStore().talk, id).reactions.filter((r) => r.from.includes("user")).map((r) => r.emoji), pin = isPinned(id), names = crewNames().filter((n) => n !== m.from);
  return [
    { emojis: QUICK, mine, pick: (e) => react(id, e) }, "-",
    { label: "Répondre", icon: CornerUpLeft, keys: "R", run: () => ui.reply(m) },
    { label: "Transmettre à", icon: Forward, sub: names.map((n) => ({ label: displayName(n), face: n, run: () => forward(m, n) })) },
    { label: "En faire une tâche", icon: ListPlus, keys: "T", run: () => taskFrom(m) },
    { label: pin ? "Désépingler" : "Épingler", icon: pin ? PinOff : Pin, keys: "P", run: () => react(id, "📌") }, "-",
    { label: "Copier", icon: ClipboardCopy, keys: "C", run: () => copy(m.text, "Message copié.") },
    speaking() ? { label: "Arrêter la lecture", icon: VolumeX, run: () => speak("") } : { label: "Écouter", icon: Volume2, run: () => speak(plain(m.text)) },
  ];
}

export function taskItems(id: number): Item[] {
  const t = getStore().tasks.find((x) => x.id === id);
  if (!t) return [];
  return [
    { label: "Ouvrir", icon: Eye, run: () => ui.openTask(id) },
    { label: "Confier à", icon: UserPlus, sub: crewNames().map((n) => ({ label: displayName(n), face: n, on: n === t.assignee, run: () => acts.give(t, n) })) },
    { label: "Passer à", icon: CirclePause, sub: COLS.map((c) => ({ label: c.label, on: c.id === t.status, run: () => acts.status(t, c.id, c.label) })) },
    { label: `Relancer ${displayName(t.assignee)}`, icon: BellRing, off: t.status === "done", run: () => acts.nudge(t) },
    { label: "Faire relire", icon: ScanSearch, off: !t.changes?.files, run: () => run(actions.review(id), "Le relecteur s'y met.") }, "-",
    { label: "Supprimer…", icon: Trash2, danger: true, run: () => acts.removeTask(t) },
  ];
}

export function noteItems(key: string): Item[] {
  const n = getStore().notes.find((x) => x.key === key);
  if (!n) return [];
  return [
    { label: "Lire", icon: Eye, run: () => ui.openNote(key) },
    { label: "Voir les changements", icon: FileDiff, off: n.v < 2, run: () => ui.openNote(key, n.v - 1) },
    { label: "Vérifier dans le code", icon: ScanSearch, off: n.check?.state === "running", run: () => run(actions.checkContract(key), "Le relecteur compare l'accord et le code.") },
    { label: "Copier", icon: ClipboardCopy, run: () => copy(n.content, "Accord copié.") }, "-",
    { label: "Supprimer…", icon: Trash2, danger: true, run: () => acts.removeNote(key) },
  ];
}

export const addItems = (): Item[] => {
  const { project } = getStore();
  return [
    { label: "Un agent", icon: UserPlus, keys: "L", run: () => ui.open("launch") },
    { label: "Une tâche", icon: ListPlus, keys: "T", off: !project, run: () => ui.openTask(null) },
    { label: "Un sujet pour le chef", icon: Sparkles, hint: "il répartit", off: !project, run: () => ui.open("problem") }, "-",
    { label: "Un étage", icon: Building2, hint: "nouveau projet", run: () => ui.open("project") },
  ];
};

// Attribut data-menu → contenu du menu.
export function itemsFor(key: string): Item[] {
  const i = key.indexOf(":"), kind = key.slice(0, i < 0 ? undefined : i), id = key.slice(i + 1);
  return ({ agent: () => agentItems(id), project: () => projectItems(id), message: () => messageItems(Number(id)), task: () => taskItems(Number(id)), note: () => noteItems(id), floor: floorItems } as Record<string, () => Item[]>)[kind]?.() ?? [];
}
