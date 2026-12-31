// Ce que propose chaque menu : un agent, un étage, un message, une tâche, un accord. Le raccourci affiché à droite fait la même chose au clavier.
import { AppWindow, ArrowLeftRight, BellRing, Building2, CirclePause, ClipboardCopy, CornerUpLeft, DoorOpen, Eraser, Eye, FileDiff, FolderOpen, Forward, GitCommitHorizontal, Hand, ListPlus, LogOut, MessageCircle, Moon, PenLine, Pin, PinOff, Play, RotateCcw, ScanSearch, SlidersHorizontal, Sparkles, SquareTerminal, Trash2, UserPlus, UserRound, UsersRound, Volume2, VolumeX } from "lucide-react";
import { actions, crewOf, getStore, type Agent, type Message } from "@/lib/api";
import { displayName, isActive, isMine, isPaused, plain, projectLabel, upFront, usedText } from "@/lib/util";
import { extraOf } from "@/lib/talk";
import { getUi, ui } from "@/lib/ui";
import { speak, speaking } from "@/lib/speech";
import { acts, inTerminal, isLocal } from "./acts";
import { canLand, COLS } from "./Tasks";
import type { Item } from "./Menu";
import { copy, run } from "./shared";
import { tr } from "@/lib/i18n";

export const QUICK = ["👍", "✅", "❤️", "🔥", "👀", "🤔"];
export const EMOJIS = [...QUICK, "😂", "🎉", "👏", "🙏", "💪", "🚀", "💡", "🐛", "⚠️", "❌", "❓", "⏳", "👋", "💯", "☕"];
const crewNames = () => { const { hub, project } = getStore(); return crewOf(hub, project).map((a) => a.name); };

export const engineItems = (a: Agent): Item[] => {
  const { engines = [], usage } = getStore().hub ?? {}, now = a.engine || "claude";
  return upFront(engines).filter((e) => e.id === now || !getStore().hub?.settings.allowed[e.id] || getStore().hub!.settings.allowed[e.id].length).map((e) => ({ label: e.name, on: e.id === now, hint: e.id === now ? undefined : !e.installed ? tr("to add…") : usage?.refused[e.id] ? tr("to reconnect") : usage?.limits.some((l) => l.engine === e.id) ? tr("limit reached") : usedText(usage?.plans[e.id]) || e.label, run: () => (e.installed ? acts.engine(a, e.id) : ui.open("settings", "plans")) }));
};

export function agentItems(name: string): Item[] {
  const { hub } = getStore(), a = hub?.agents.find((x) => x.name === name);
  if (name === "user") return [{ label: tr("Change my character"), icon: PenLine, run: () => { ui.dress(true); ui.open("settings", "you"); } }, { label: tr("See what's waiting for me"), icon: BellRing, run: () => ui.tray(true) }];
  if (!a && name.startsWith("user@")) return [{ label: tr("Write to {0}", displayName(name)), icon: MessageCircle, run: () => ui.write({ to: [name] }) }];
  if (name === "relecteur") return [{ label: tr("Choose its model"), icon: SlidersHorizontal, run: () => ui.open("settings", "models") }];
  if (!a) return [];
  const talk: Item[] = [{ label: tr("Write to {0}", displayName(name)), icon: MessageCircle, run: () => ui.write({ to: [name] }) }, { label: tr("Give it a task"), icon: ListPlus, run: () => ui.openTask(null, { assignee: name }) }];
  if (!isLocal(a)) return [...talk, "-", { label: tr("Its profile"), icon: UserRound, run: () => ui.openAgent(name) }];
  const elsewhere = (hub?.projects ?? []).filter((p) => p !== a.project);
  return [
    ...talk, "-",
    ...(isActive(a) ? [{ label: tr("Interrupt"), icon: Hand, run: () => acts.interrupt(a) }] : []),
    ...(isPaused(a) ? [{ label: tr("Wake up"), icon: Play, off: inTerminal(a), run: () => acts.wake(a) }] : a.hosted ? [{ label: tr("Put to sleep"), icon: Moon, run: () => acts.sleep(a) }] : [{ label: tr("Bring it in here"), icon: DoorOpen, off: inTerminal(a), hint: tr("open in the terminal"), run: () => acts.wake(a) }]),
    ...(a.hosted ? [{ label: tr("Clear its memory…"), icon: Eraser, run: () => acts.fresh(a) }] : []),
    ...(a.hosted && !isPaused(a) ? [{ label: tr("Restart"), icon: RotateCcw, run: () => acts.restart(a) }] : []),
    "-",
    { label: tr("Its profile"), icon: UserRound, run: () => ui.openAgent(name) },
    { label: tr("Change its character"), icon: PenLine, run: () => { ui.dress(true); ui.openAgent(name, "profile"); } },
    ...(a.hosted ? [{ label: tr("Switch plans"), icon: ArrowLeftRight, sub: engineItems(a) }] : []),
    { label: tr("Open its folder"), icon: FolderOpen, sub: [
      { label: tr("In VS Code"), icon: AppWindow, run: () => acts.open(a, "vscode") }, { label: tr("In the file explorer"), icon: FolderOpen, run: () => acts.open(a, "explorer") }, { label: tr("In a terminal, to take over"), icon: SquareTerminal, run: () => acts.open(a, "terminal") },
    ] },
    ...(a.lead ? [] : [{ label: tr("Add an agent to its folder"), icon: UserPlus, run: () => ui.open("launch", undefined, a.copyOf?.path ?? a.cwd) }]),
    ...(a.lead ? [] : [{ label: tr("Move to another floor"), icon: Building2, sub: [...elsewhere.map((p): Item => ({ label: projectLabel(p), run: () => acts.move(a, p) })), ...(a.project ? [{ label: tr("No floor"), icon: LogOut, run: () => acts.move(a, null) }] : [])] as Item[] }]),
    "-",
    { label: tr("Remove…"), icon: Trash2, danger: true, run: () => acts.forget(a) },
  ].filter((x, i, l) => !(x === "-" && l[i - 1] === "-")) as Item[];
}

export function projectItems(p: string): Item[] {
  const { hub, project } = getStore(), crew = crewOf(hub, p).filter((a) => a.hosted && !a.remote);
  return [
    ...(p !== project ? [{ label: tr("Go there"), icon: DoorOpen, run: () => ui.project(p) }, "-" as const] : []),
    { label: tr("Floor settings"), icon: SlidersHorizontal, run: () => { ui.project(p); ui.open("project-edit"); } },
    { label: tr("Set up an agent"), icon: UserPlus, run: () => { ui.project(p); ui.open("launch"); } },
    "-",
    { label: tr("Wake the team up"), icon: Play, off: !crew.some(isPaused), run: () => acts.team("start", p) },
    { label: tr("Interrupt the work"), icon: Hand, off: !crew.some(isActive), run: () => acts.team("interrupt", p) },
    { label: tr("Put the team to sleep"), icon: Moon, off: !crew.some((a) => !isPaused(a)), run: () => acts.team("stop", p) },
    "-",
    { label: tr("Delete the floor…"), icon: Trash2, danger: true, run: () => acts.removeProject(p) },
  ];
}

export const floorItems = (): Item[] => {
  const { floor } = getUi(), p = getStore().project;
  return [
    ...[3, 2, 1].map((h): Item => ({ label: { 3: tr("Large"), 2: tr("Normal"), 1: tr("Small") }[h]!, on: floor === h, run: () => ui.floor(h) })), { label: tr("Folded"), keys: "Alt 0", run: () => ui.floor(0) }, "-",
    { label: tr("Floor settings"), icon: SlidersHorizontal, off: !p, run: () => ui.open("project-edit") }, { label: tr("See the whole building"), icon: Building2, keys: "I", run: () => ui.go("tower") },
  ];
};

export const react = (id: number, emoji: string) => { run(actions.react(id, emoji)); };
export const isPinned = (id: number) => extraOf(getStore().talk, id).reactions.some((r) => r.emoji === "📌");
// Une tâche tirée d'un message : sa première phrase pour titre, le message entier dans les détails.
export const taskFrom = (m: Message) => {
  const all = plain(m.text), first = all.match(/^.{12,}?[.!?](?=\s|$)/)?.[0].replace(/\.$/, "") ?? all, title = first.length > 90 ? `${first.slice(0, 90).replace(/\s+\S*$/, "")}…` : first;
  ui.openTask(null, { title, details: all.length > title.length + 1 ? m.text.trim() : "", assignee: isMine(m) ? m.to.find((n) => crewNames().includes(n)) : crewNames().includes(m.from) ? m.from : undefined });
};
export const forward = (m: Message, to: string) => ui.write({ to: [to], text: tr("{0} wrote:\n{1}\n\n", displayName(m.from), m.text.trim().split("\n").map((l) => `> ${l}`).join("\n")) });

export function messageItems(id: number): Item[] {
  const m = getStore().talk.byId.get(id) ?? getStore().asked.get(id);
  if (!m) return [];
  const mine = extraOf(getStore().talk, id).reactions.filter((r) => r.from.includes("user")).map((r) => r.emoji), pin = isPinned(id), names = crewNames().filter((n) => n !== m.from);
  return [
    { emojis: QUICK, mine, pick: (e) => react(id, e) }, "-",
    { label: tr("Reply"), icon: CornerUpLeft, keys: "R", run: () => ui.reply(m) },
    { label: tr("Forward to"), icon: Forward, sub: names.map((n) => ({ label: displayName(n), face: n, run: () => forward(m, n) })) },
    { label: tr("Turn it into a task"), icon: ListPlus, keys: "T", run: () => taskFrom(m) },
    { label: pin ? tr("Unpin") : tr("Pin"), icon: pin ? PinOff : Pin, keys: "P", run: () => react(id, "📌") }, "-",
    { label: tr("Copy"), icon: ClipboardCopy, keys: "C", run: () => copy(m.text, tr("Message copied.")) },
    speaking() ? { label: tr("Stop reading"), icon: VolumeX, run: () => speak("") } : { label: tr("Listen"), icon: Volume2, run: () => speak(plain(m.text)) },
  ];
}

export function taskItems(id: number): Item[] {
  const t = getStore().tasks.find((x) => x.id === id);
  if (!t) return [];
  return [
    { label: tr("Open"), icon: Eye, run: () => ui.openTask(id) },
    { label: tr("Assign to"), icon: UserPlus, sub: crewNames().map((n) => ({ label: displayName(n), face: n, on: n === t.assignee, run: () => acts.give(t, n) })) },
    { label: tr("Put on it too"), icon: UsersRound, off: t.status === "done", sub: crewNames().filter((n) => n !== t.assignee).map((n) => ({ label: displayName(n), face: n, on: t.with?.includes(n), run: () => run(actions.updateTask(id, { with: t.with?.includes(n) ? t.with.filter((x) => x !== n) : [...(t.with || []), n] }), t.with?.includes(n) ? tr("{0} is no longer on it.", displayName(n)) : tr("{0} joins in.", displayName(n))) })) },
    { label: tr("Move to"), icon: CirclePause, sub: COLS.map((c) => ({ label: c.label, on: c.id === t.status, run: () => acts.status(t, c.id, c.label) })) },
    { label: tr("Nudge {0}", displayName(t.assignee)), icon: BellRing, off: t.status === "done", run: () => acts.nudge(t) },
    { label: tr("Have it reviewed"), icon: ScanSearch, off: !t.changes?.files, run: () => run(actions.review(id), tr("The reviewer is on it.")) },
    { label: tr("Commit to my branch"), icon: GitCommitHorizontal, off: !canLand(t), run: () => void acts.land(t) }, "-",
    { label: tr("Delete…"), icon: Trash2, danger: true, run: () => acts.removeTask(t) },
  ];
}

export function noteItems(key: string): Item[] {
  const n = getStore().notes.find((x) => x.key === key);
  if (!n) return [];
  return [
    { label: tr("Read it"), icon: Eye, run: () => ui.openNote(key) },
    { label: tr("See the changes"), icon: FileDiff, off: n.v < 2, run: () => ui.openNote(key, n.v - 1) },
    { label: tr("Check against the code"), icon: ScanSearch, off: n.check?.state === "running", run: () => run(actions.checkContract(key), tr("The reviewer is comparing the contract with the code.")) },
    { label: tr("Copy"), icon: ClipboardCopy, run: () => copy(n.content, tr("Contract copied.")) }, "-",
    { label: tr("Delete…"), icon: Trash2, danger: true, run: () => acts.removeNote(key) },
  ];
}

export const addItems = (): Item[] => {
  const { project } = getStore();
  return [
    { label: tr("An agent"), icon: UserPlus, keys: "L", run: () => ui.open("launch") },
    { label: tr("A task"), icon: ListPlus, keys: "T", off: !project, run: () => ui.openTask(null) },
    { label: tr("A topic for the team lead"), icon: Sparkles, hint: tr("it hands out the work"), off: !project, run: () => ui.open("problem") }, "-",
    { label: tr("A floor"), icon: Building2, hint: tr("new project"), run: () => ui.open("project") },
  ];
};

// Attribut data-menu → contenu du menu.
export function itemsFor(key: string): Item[] {
  const i = key.indexOf(":"), kind = key.slice(0, i < 0 ? undefined : i), id = key.slice(i + 1);
  return ({ agent: () => agentItems(id), project: () => projectItems(id), message: () => messageItems(Number(id)), task: () => taskItems(Number(id)), note: () => noteItems(id), floor: floorItems } as Record<string, () => Item[]>)[kind]?.() ?? [];
}
