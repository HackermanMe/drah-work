// Tout ce qu'on peut faire sans la souris. Une seule liste : la palette (Ctrl K), les raccourcis, l'aide (?) et les commandes « / » du champ de message.
import { Activity, BellRing, Building2, CircleQuestionMark, FileText, Gauge, GitBranch, Hand, Keyboard, ListPlus, MessageCircle, MessagesSquare, Mic, Moon, MoonStar, Palette, PanelLeft, PanelTop, PenLine, Play, Search, Settings2, SquareKanban, Sparkles, Sun, UserPlus, UserRound, type LucideIcon } from "lucide-react";
import { crewOf, getStore } from "./api";
import { getUi, hasModal, ui } from "./ui";
import { acts } from "@/components/acts";
import { answerLive } from "@/components/Cards";
import { tr } from "@/lib/i18n";

export type Group = "Do" | "Go to" | "Display";
export interface Command { id: string; label: string; icon: LucideIcon; group: Group; keys?: string; slash?: string; hint?: string; words?: string; off?: boolean; hidden?: boolean; run: (rest: string) => void }

const isDark = () => document.documentElement.classList.contains("dark");
const step = (d: number) => { const { hub, project } = getStore(), l = hub?.projects ?? []; if (l.length > 1) ui.project(l[(l.indexOf(project ?? "") + d + l.length) % l.length]); };
const sheet = () => { const { hub, project } = getStore(), u = getUi(), crew = crewOf(hub, project), a = crew.find((x) => x.lead) ?? crew[0]; if (u.agent) ui.closeAgent(); else if (a) ui.openAgent(a.name); };

export const commands = (): Command[] => {
  const { project, hub } = getStore(), crew = crewOf(hub, project), none = !project, alone = !crew.length;
  return [
    { id: "write", group: "Do", label: tr("Write a message"), icon: MessageCircle, keys: "C", off: alone, run: () => ui.write({}) },
    { id: "voice", group: "Do", label: tr("Voice note"), icon: Mic, keys: "V", slash: tr("voice"), hint: tr("talk instead of typing"), off: alone, run: () => ui.write({ voice: true }) },
    { id: "task", group: "Do", label: tr("New task"), icon: ListPlus, keys: "T", slash: tr("task"), hint: tr("hand over a precise job"), words: tr("assign give work"), off: none, run: (rest) => ui.openTask(null, { title: rest }) },
    { id: "problem", group: "Do", label: tr("Topic for the team lead"), icon: Sparkles, keys: "S", slash: tr("topic"), hint: tr("it splits the work and hands it out"), words: tr("assign problem request team lead"), off: none, run: () => ui.open("problem") },
    { id: "agent", group: "Do", label: tr("Set up an agent"), icon: UserPlus, keys: "L", slash: tr("agent"), hint: tr("one folder, one agent"), words: tr("launch add install"), run: () => ui.open("launch") },
    { id: "note", group: "Do", label: tr("Write a contract"), icon: PenLine, slash: tr("contract"), hint: tr("contract or shared note"), words: tr("contract note agreement"), off: none, run: () => ui.openNote("") },
    { id: "project", group: "Do", label: tr("Add a floor"), icon: Building2, slash: tr("floor"), hint: tr("new project"), words: tr("project create"), run: () => ui.open("project") },
    { id: "waiting", group: "Do", label: tr("See what's waiting for me"), icon: BellRing, keys: "A", words: tr("decisions questions permissions"), run: () => ui.tray(true) },
    { id: "wake", group: "Do", label: tr("Wake the team"), icon: Play, slash: tr("wake"), off: alone, run: () => acts.team("start") },
    { id: "sleep", group: "Do", label: tr("Put the team to sleep"), icon: Moon, slash: tr("sleep"), hint: tr("nothing more is spent"), off: alone, run: () => acts.team("stop") },
    { id: "stop", group: "Do", label: tr("Interrupt the work"), icon: Hand, slash: tr("stop"), off: alone, run: () => acts.team("interrupt") },
    { id: "chat", group: "Go to", label: tr("Chat"), icon: MessagesSquare, keys: "Alt 1", run: () => ui.go("chat") },
    { id: "board", group: "Go to", label: tr("Tasks"), icon: SquareKanban, keys: "Alt 2", words: tr("board kanban"), run: () => ui.go("board") },
    { id: "notes", group: "Go to", label: tr("Contracts"), icon: FileText, keys: "Alt 3", words: tr("agreements decisions notes"), run: () => ui.go("notes") },
    { id: "journal", group: "Go to", label: tr("Activity"), icon: Activity, keys: "Alt 4", words: tr("log journal"), run: () => ui.go("journal") },
    { id: "branches", group: "Go to", label: tr("Branches"), icon: GitBranch, words: tr("map git commit worktree dependencies"), off: none, run: () => ui.go("branches") },
    { id: "tower", group: "Go to", label: tr("The whole building"), icon: Building2, keys: "I", words: tr("projects floors"), run: () => ui.go("tower") },
    { id: "guide", group: "Go to", label: tr("Guide"), icon: CircleQuestionMark, words: tr("help how"), run: () => ui.go("guide") },
    { id: "prev", group: "Go to", label: tr("Previous floor"), icon: Building2, keys: "Alt ↑", hidden: true, run: () => step(-1) },
    { id: "next", group: "Go to", label: tr("Next floor"), icon: Building2, keys: "Alt ↓", hidden: true, run: () => step(1) },
    { id: "search", group: "Go to", label: tr("Search the chat"), icon: Search, keys: "Ctrl F", words: tr("pinned files filter"), off: none, run: () => { ui.go("chat"); ui.search(true); } },
    { id: "sheet", group: "Display", label: tr("Agent profile"), icon: UserRound, keys: "F", run: sheet },
    { id: "floor", group: "Display", label: getUi().floor ? tr("Fold the floor away") : tr("Show the floor"), icon: PanelTop, keys: "Alt 0", run: ui.fold },
    { id: "rail", group: "Display", label: tr("Left column"), icon: PanelLeft, keys: "Ctrl B", run: ui.rail },
    { id: "mood", group: "Display", label: tr("Floor style"), icon: Palette, words: tr("decor color name instructions votes project"), off: none, run: () => ui.open("project-edit") },
    { id: "theme", group: "Display", label: isDark() ? tr("Switch to light") : tr("Switch to dark"), icon: isDark() ? Sun : MoonStar, words: tr("theme mode night day"), run: () => ui.theme(isDark() ? "light" : "dark") },
    { id: "plans", group: "Display", label: tr("My plans"), icon: Gauge, words: tr("claude chatgpt codex gemini antigravity tool quota limit percentage"), run: () => ui.open("settings", "plans") },
    { id: "settings", group: "Display", label: tr("Settings"), icon: Settings2, keys: "Ctrl ,", words: tr("phone telegram colors computers language"), run: () => ui.open("settings") },
    { id: "keys", group: "Display", label: tr("Keyboard shortcuts"), icon: Keyboard, keys: "?", run: () => ui.open("keys") },
  ];
};

const ARROW: Record<string, string> = { ArrowUp: "↑", ArrowDown: "↓" };
export const typing = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]");

export function onKeyDown(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.repeat || e.getModifierState("AltGraph")) return;
  if (e.key === "Escape") { if (!hasModal() && !typing(e.target)) ui.closeAgent(); return; }
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1], ctrl = e.ctrlKey || e.metaKey; // les chiffres d'un clavier français se tapent sans Maj
  const key = digit && !(e.shiftKey && !e.altKey) ? digit : digit && e.altKey ? digit : ARROW[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : "");
  if (!key) return;
  const chord = [ctrl && "Ctrl", e.altKey && "Alt", key].filter(Boolean).join(" "), modal = hasModal();
  const go = (f: () => void) => { e.preventDefault(); f(); };
  if (chord === "Ctrl K") return go(() => ui.palette(!getUi().palette));
  if (modal || (!ctrl && !e.altKey && typing(e.target))) return;
  if (digit && !ctrl && !e.altKey) { if (answerLive(Number(digit) - 1)) e.preventDefault(); return; }
  if (chord === "/") return go(() => ui.write({}));
  if (chord === "Ctrl F" && getUi().search) return; // deuxième appui : la recherche du navigateur
  const c = commands().find((x) => x.keys === chord && !x.off);
  if (c) go(() => c.run(""));
}
