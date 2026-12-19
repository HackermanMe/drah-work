// Petites fonctions partagées : identité visuelle des agents, dates relatives, classes conditionnelles.
import type { Agent, Status } from "./api";

export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// FNV-1a étalé par l'angle d'or : deux noms proches (front, back) tombent sur des teintes éloignées.
const hue = (s: string) => {
  let h = 2166136261;
  for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return Math.round((h * 137.508) % 360);
};
// Teintes d'agents désaturées : on les distingue sans transformer l'écran en arc-en-ciel.
export const tint = (name: string) => (name === "user" ? "var(--ink)" : `oklch(0.55 0.07 ${hue(name)})`);
export const tintSoft = (name: string) => (name === "user" ? "var(--accent-soft)" : `oklch(0.55 0.07 ${hue(name)} / 0.12)`);
// Monogramme : début du dernier segment du nom (boutique-backend → BA), distinct entre agents d'un même projet.
export const monogram = (name: string) => (name === "user" ? "Toi" : (name.split(/[-_]/).filter(Boolean).pop() || name).slice(0, 2).toUpperCase());
export const displayName = (name: string) => (name === "user" ? "Toi" : name);
export const recipient = (name: string) => (name === "user" ? "toi" : name === "all" ? "tous" : name);
export const ENGINE_LABEL: Record<string, string> = { gemini: "Gemini", codex: "Codex" };

export const STATUS: Record<Status, { label: string; dot: string }> = {
  idle: { label: "Disponible", dot: "bg-ok" },
  busy: { label: "Au travail", dot: "bg-busy" },
  starting: { label: "Démarre", dot: "bg-busy" },
  paused: { label: "En pause", dot: "bg-paused" },
  disconnected: { label: "Déconnecté", dot: "bg-alert" },
  offline: { label: "Hors ligne", dot: "bg-paused" },
};
export const isActive = (a: Agent) => a.status === "busy" || a.status === "starting";

export const timeOf = (ts: string) => new Date(ts).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
export const dayOf = (ts: string) => {
  const d = new Date(ts), today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Aujourd'hui";
  if (d.toDateString() === y.toDateString()) return "Hier";
  return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
};
export function ago(ts: string | number) {
  const m = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
  if (m < 1) return "à l'instant";
  if (m < 60) return `il y a ${m} min`;
  if (m < 1440) return `il y a ${Math.round(m / 60)} h`;
  return new Date(ts).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
}
export const money = (n: number) => (n < 0.01 ? "< 0,01 $" : `${n.toFixed(2).replace(".", ",")} $`);
export const shortPath = (p: string) => p.split(/[\\/]/).slice(-2).join("/");
