// Petites fonctions partagées : identité visuelle des agents, dates relatives, montants.
import { getStore, type Agent, type Message, type Status } from "./api";

// Personnalisation éventuelle d'un agent (nom affiché, couleur, icône).
export const agentOf = (name: string) => getStore().hub?.agents.find((a) => a.name === name);
export const projectLabel = (p: string) => getStore().hub?.projectInfo[p]?.label || p;

// FNV-1a étalé par l'angle d'or : deux noms proches (front, back) tombent sur des teintes éloignées.
const hue = (s: string) => {
  let h = 2166136261;
  for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return Math.round((h * 137.508) % 360);
};
// Teintes d'agents désaturées : on les distingue sans transformer l'écran en arc-en-ciel.
export const autoTint = (name: string) => `oklch(0.52 0.09 ${hue(name)})`;
export const tint = (name: string) => {
  const color = agentOf(name)?.color;
  return name === "user" ? "var(--foreground)" : color ? `oklch(0.52 0.13 ${color})` : autoTint(name);
};
// Monogramme : début du dernier segment du nom (boutique-backend → BA), distinct entre agents d'un même projet.
export const monogram = (name: string) => (name === "user" ? "Toi" : (name.split(/[-_]/).filter(Boolean).pop() || name).slice(0, 2).toUpperCase());
export const displayName = (name: string) => (name === "user" ? "Toi" : name === "relecteur" ? "Relecteur" : agentOf(name)?.label || name);
export const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
export const recipient = (name: string) => (name === "user" ? "toi" : name === "all" ? "tous" : displayName(name));
export const ENGINE_LABEL: Record<string, string> = { gemini: "Gemini", codex: "Codex" };

export const STATUS: Record<Status, { label: string; dot: string }> = {
  idle: { label: "Disponible", dot: "bg-ok" },
  busy: { label: "Au travail", dot: "bg-primary" },
  starting: { label: "Démarre", dot: "bg-primary" },
  paused: { label: "En pause", dot: "bg-idle" },
  disconnected: { label: "Déconnecté", dot: "bg-destructive" },
  offline: { label: "Hors ligne", dot: "bg-idle" },
};
// Questions sans réponse de ta part. Répondre à l'une ne ferme pas les autres du même agent, l'annonce d'une tâche non plus ; un message libre, si.
export function openQuestions(messages: Message[]) {
  const asks = new Set(messages.filter((m) => m.type === "help" && m.to.includes("user")).map((m) => m.id));
  return messages.filter((m) => asks.has(m.id) && !messages.some((r) => r.id > m.id && r.from === "user" && !r.auto && (r.reply_to === m.id || (r.to.includes(m.from) && !asks.has(r.reply_to ?? 0)))));
}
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
export const tokens = (n: number) => (n < 1000 ? String(n) : `${Math.round(n / 1000)} k`);
export const isPaused = (a: Agent) => a.status === "paused" || a.status === "offline" || a.status === "disconnected";
