// Tout ce qu'on peut faire sans la souris. Une seule liste : la palette (Ctrl K), les raccourcis, l'aide (?) et les commandes « / » du champ de message.
import { Activity, BellRing, Building2, CircleQuestionMark, FileText, Gauge, Hand, Keyboard, ListPlus, MessageCircle, MessagesSquare, Mic, Moon, MoonStar, Network, Palette, PanelLeft, PanelTop, PenLine, Play, Search, Settings2, SquareKanban, Sparkles, Sun, UserPlus, UserRound, type LucideIcon } from "lucide-react";
import { crewOf, getStore } from "./api";
import { getUi, hasModal, ui } from "./ui";
import { acts } from "@/components/acts";
import { answerLive } from "@/components/Cards";

export type Group = "Agir" | "Aller à" | "Affichage";
export interface Command { id: string; label: string; icon: LucideIcon; group: Group; keys?: string; slash?: string; hint?: string; words?: string; off?: boolean; hidden?: boolean; run: (rest: string) => void }

const isDark = () => document.documentElement.classList.contains("dark");
const step = (d: number) => { const { hub, project } = getStore(), l = hub?.projects ?? []; if (l.length > 1) ui.project(l[(l.indexOf(project ?? "") + d + l.length) % l.length]); };
const sheet = () => { const { hub, project } = getStore(), u = getUi(), crew = crewOf(hub, project), a = crew.find((x) => x.lead) ?? crew[0]; if (u.agent) ui.closeAgent(); else if (a) ui.openAgent(a.name); };

export const commands = (): Command[] => {
  const { project, hub } = getStore(), crew = crewOf(hub, project), none = !project, alone = !crew.length;
  return [
    { id: "write", group: "Agir", label: "Écrire un message", icon: MessageCircle, keys: "C", off: alone, run: () => ui.write({}) },
    { id: "voice", group: "Agir", label: "Message vocal", icon: Mic, keys: "V", slash: "vocal", hint: "parler au lieu d'écrire", off: alone, run: () => ui.write({ voice: true }) },
    { id: "task", group: "Agir", label: "Nouvelle tâche", icon: ListPlus, keys: "T", slash: "tâche", hint: "confier un travail précis", words: "confier donner travail", off: none, run: (rest) => ui.openTask(null, { title: rest }) },
    { id: "problem", group: "Agir", label: "Sujet pour le chef", icon: Sparkles, keys: "S", slash: "sujet", hint: "il découpe et répartit", words: "confier problème demande chef d'équipe", off: none, run: () => ui.open("problem") },
    { id: "agent", group: "Agir", label: "Installer un agent", icon: UserPlus, keys: "L", slash: "agent", hint: "un dossier, un agent", words: "lancer ajouter", run: () => ui.open("launch") },
    { id: "note", group: "Agir", label: "Écrire un accord", icon: PenLine, slash: "accord", hint: "contrat ou note partagée", words: "contrat note", off: none, run: () => ui.openNote("") },
    { id: "project", group: "Agir", label: "Ajouter un étage", icon: Building2, slash: "étage", hint: "nouveau projet", words: "projet créer", run: () => ui.open("project") },
    { id: "waiting", group: "Agir", label: "Voir ce qui m'attend", icon: BellRing, keys: "A", words: "décisions questions autorisations", run: () => ui.tray(true) },
    { id: "wake", group: "Agir", label: "Réveiller l'équipe", icon: Play, slash: "réveiller", off: alone, run: () => acts.team("start") },
    { id: "sleep", group: "Agir", label: "Endormir l'équipe", icon: Moon, slash: "endormir", hint: "plus rien n'est dépensé", off: alone, run: () => acts.team("stop") },
    { id: "stop", group: "Agir", label: "Interrompre les travaux", icon: Hand, slash: "stop", off: alone, run: () => acts.team("interrupt") },
    { id: "chat", group: "Aller à", label: "Discussion", icon: MessagesSquare, keys: "Alt 1", run: () => ui.go("chat") },
    { id: "board", group: "Aller à", label: "Tâches", icon: SquareKanban, keys: "Alt 2", words: "tableau kanban", run: () => ui.go("board") },
    { id: "notes", group: "Aller à", label: "Accords", icon: FileText, keys: "Alt 3", words: "contrats décisions notes", run: () => ui.go("notes") },
    { id: "journal", group: "Aller à", label: "Journal", icon: Activity, keys: "Alt 4", words: "activité", run: () => ui.go("journal") },
    { id: "map", group: "Aller à", label: "Carte du projet", icon: Network, words: "mind map dépendances", off: none, run: () => ui.go("map") },
    { id: "tower", group: "Aller à", label: "Tout l'immeuble", icon: Building2, keys: "I", words: "projets étages", run: () => ui.go("tower") },
    { id: "guide", group: "Aller à", label: "Guide", icon: CircleQuestionMark, words: "aide comment", run: () => ui.go("guide") },
    { id: "prev", group: "Aller à", label: "Étage précédent", icon: Building2, keys: "Alt ↑", hidden: true, run: () => step(-1) },
    { id: "next", group: "Aller à", label: "Étage suivant", icon: Building2, keys: "Alt ↓", hidden: true, run: () => step(1) },
    { id: "search", group: "Aller à", label: "Chercher dans la discussion", icon: Search, keys: "Ctrl F", words: "épinglés fichiers filtrer", off: none, run: () => { ui.go("chat"); ui.search(true); } },
    { id: "sheet", group: "Affichage", label: "Fiche d'un agent", icon: UserRound, keys: "F", run: sheet },
    { id: "floor", group: "Affichage", label: getUi().floor ? "Replier l'étage" : "Déplier l'étage", icon: PanelTop, keys: "Alt 0", run: ui.fold },
    { id: "rail", group: "Affichage", label: "Colonne de gauche", icon: PanelLeft, keys: "Ctrl B", run: ui.rail },
    { id: "mood", group: "Affichage", label: "Ambiance de l'étage", icon: Palette, words: "décor couleur nom consignes votes projet", off: none, run: () => ui.open("project-edit") },
    { id: "theme", group: "Affichage", label: isDark() ? "Passer en clair" : "Passer en sombre", icon: isDark() ? Sun : MoonStar, words: "thème mode nuit jour", run: () => ui.theme(isDark() ? "light" : "dark") },
    { id: "plans", group: "Affichage", label: "Mes abonnements", icon: Gauge, words: "claude chatgpt codex gemini antigravity moteur quota limite pourcentage", run: () => ui.open("settings", "plans") },
    { id: "settings", group: "Affichage", label: "Réglages", icon: Settings2, keys: "Ctrl ,", words: "téléphone telegram couleurs machines", run: () => ui.open("settings") },
    { id: "keys", group: "Affichage", label: "Raccourcis clavier", icon: Keyboard, keys: "?", run: () => ui.open("keys") },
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
