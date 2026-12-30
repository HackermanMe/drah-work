// Ce qui est ouvert à l'écran. Chaque composant agit d'un appel (ui.openAgent, ui.write…), sans propriétés passées de proche en proche.
import { useEffect, useState, useSyncExternalStore } from "react";
import { getStore, selectProject, type Message } from "./api";
import { store, stored } from "./util";

export type View = "chat" | "board" | "branches" | "notes" | "journal" | "tower" | "guide";
export type Dialog = "launch" | "problem" | "project" | "project-edit" | "settings" | "keys";
export type SettingsTab = "you" | "plans" | "models" | "phone" | "machines";
export type Theme = "light" | "dark" | "system";
export interface Write { text?: string; select?: string; to?: string[]; voice?: boolean; n: number }

interface Ui {
  view: View; dialog: Dialog | null; tab: SettingsTab; palette: boolean; tray: boolean; drawer: boolean; search: boolean; find: string;
  agent: string | null; agentTab: string;
  task: { id: number | null; assignee?: string; title?: string; details?: string; tab?: "changes"; n: number } | null;
  note: { key: string; diff?: number; n: number } | null;
  folder: string; // dossier proposé à l'agent qu'on installe
  dressing: boolean; // garde-robe d'un personnage, dépliée ou non
  replyTo: Message | null; jump: { id: number; n: number } | null; write: Write | null;
  rail: boolean; floor: number; // hauteur de l'étage : 0 replié, 1 petit, 2 normal, 3 grand
  theme: Theme; vivid: number; calm: boolean; // couleurs, mouvement
  fete: string; // « auto » selon la date, vide jamais, sinon celle qu'on veut voir
}

const VIEWS: View[] = ["chat", "board", "branches", "notes", "journal", "tower", "guide"];
const fromHash = (): View => { const h = location.hash.slice(1); return h === "activity" ? "journal" : h === "map" ? "branches" : VIEWS.find((v) => v === h) ?? "chat"; };
let n = 0;
let U: Ui = {
  view: fromHash(), dialog: null, tab: "you", palette: false, tray: false, drawer: false, search: false, find: "", agent: null, agentTab: "live", task: null, note: null, folder: "", dressing: false, replyTo: null, jump: null, write: null,
  rail: stored("rail") !== "0", floor: Number(stored("floor") ?? 2), theme: (stored("theme") as Theme) || (stored("dark") === "1" ? "dark" : "system"), vivid: Number(stored("vivid") ?? 1), calm: stored("calm") === "1", fete: stored("fetes") === "0" ? "" : "auto",
};
const listeners = new Set<() => void>();
const set = (p: Partial<Ui>) => { U = { ...U, ...p }; listeners.forEach((l) => l()); };
export const getUi = () => U;
export const useUi = <T,>(pick: (u: Ui) => T): T => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => pick(U));
// La fiche d'un agent tient à côté d'une vue de travail ; plus à l'étroit, elle la recouvre : changer de vue la ferme.
export const ROOMY = "(min-width: 1240px)";
const beside = (v: View) => v !== "tower" && v !== "guide" && matchMedia(ROOMY).matches;
const show = (view: View) => set({ view, ...(view === U.view || (beside(view) && beside(U.view)) ? {} : { agent: null }) });
addEventListener("popstate", () => show(fromHash()));

const keep = <K extends "rail" | "floor" | "theme" | "vivid" | "calm">(k: K, v: Ui[K]) => { store(k, typeof v === "boolean" ? (v ? "1" : "0") : String(v)); set({ [k]: v } as Partial<Ui>); };

export const ui = {
  // La vue suit l'adresse (#board, #notes…) : lien direct et bouton Retour du navigateur.
  go: (view: View) => { if (location.hash !== `#${view}`) history.pushState(null, "", `#${view}`); show(view); set({ drawer: false, tray: false }); },
  project: (p: string, view?: View) => { if (p !== getStore().project) { set({ agent: null, replyTo: null, tray: false, search: false }); selectProject(p); } if (view) ui.go(view); else set({ drawer: false }); },
  open: (dialog: Dialog, tab?: SettingsTab, folder = "") => set({ dialog, folder, drawer: false, tray: false, ...(tab ? { tab } : {}) }),
  close: () => set({ dialog: null }),
  // Les réglages ouverts depuis l'installation d'un agent y ramènent, avec son dossier.
  back: () => set({ dialog: U.dialog === "settings" && U.folder ? "launch" : null }),
  tab: (tab: SettingsTab) => set({ tab }),
  openAgent: (agent: string, agentTab = "live") => set({ agent, agentTab, drawer: false, tray: false }),
  closeAgent: () => set({ agent: null }),
  agentTab: (agentTab: string) => set({ agentTab }),
  dress: (dressing: boolean) => set({ dressing }),
  openTask: (id: number | null, more: { assignee?: string; title?: string; details?: string; tab?: "changes" } = {}) => set({ task: { id, ...more, n: ++n }, tray: false }),
  closeTask: () => set({ task: null }),
  openNote: (key: string, diff?: number) => { set({ note: { key, diff, n: ++n } }); ui.go("notes"); },
  // Répondre à un message, l'afficher, ou préparer un texte : toujours dans la discussion.
  reply: (m: Message) => { ui.go("chat"); set({ replyTo: m, write: { n: ++n } }); },
  noReply: () => set({ replyTo: null }),
  jump: (id: number) => { ui.go("chat"); set({ jump: { id, n: ++n }, search: false }); },
  write: (w: Omit<Write, "n">) => { ui.go("chat"); set({ write: { ...w, n: ++n }, ...(beside("chat") ? {} : { agent: null }) }); },
  palette: (palette: boolean) => set({ palette, drawer: false }),
  tray: (tray: boolean) => set({ tray }),
  drawer: (drawer: boolean) => set({ drawer }),
  search: (search: boolean, find = "") => set({ search, find }),
  rail: () => keep("rail", !U.rail),
  floor: (h: number) => { if (h) store("floor.was", String(h)); keep("floor", h); },
  fold: () => ui.floor(U.floor ? 0 : Number(stored("floor.was") ?? 2)),
  theme: (t: Theme) => keep("theme", t),
  vivid: (v: number) => keep("vivid", v),
  calm: (v: boolean) => keep("calm", v),
  fete: (v: string) => { if (v === "auto" || !v) store("fetes", v ? "1" : "0"); set({ fete: v }); }, // en voir une ne dure que jusqu'à la prochaine ouverture
};

export function useMedia(query: string) {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => { const m = matchMedia(query), h = () => setOn(m.matches); h(); m.addEventListener("change", h); return () => m.removeEventListener("change", h); }, [query]);
  return on;
}
export const hasModal = () => !!document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]');
