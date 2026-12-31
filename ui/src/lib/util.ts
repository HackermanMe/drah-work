// Petites fonctions partagées : identité des agents et des projets, états en clair, dates, montants.
import { getStore, guestOf, type Agent, type Engine, type Message, type Quota, type Task } from "./api";
import { MOODS, type MoodId } from "@/office/rooms";
import { EXTRA, HAIR, OUTFIT, SKIN, TONE, look as lookOf, type Look } from "@/office/people";
import { seeded } from "@/office/pixels";
import { LANG, LOCALE, quoted, tr } from "@/lib/i18n";

export const agentOf = (name: string) => getStore().cast.get(name);
export const projectLabel = (p: string) => getStore().hub?.projectInfo[p]?.label || p;

// ---------- Couleurs ----------
// FNV-1a étalé par l'angle d'or : deux noms proches (front, back) tombent sur des teintes éloignées.
const spread = (s: string) => {
  let h = 2166136261;
  for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return Math.round((h * 137.508) % 360);
};
export const autoHue = (name: string) => spread(name);
export const hueOf = (name: string): number => {
  const color = name === "user" ? getStore().hub?.settings.me.color : (guestOf(getStore().hub, name)?.me ?? agentOf(name))?.color;
  return color ? Number(color) : name === "user" ? projectHue(getStore().project) : name === "relecteur" ? 190 : spread(name);
};
export const solid = (hue: number | string) => `oklch(0.52 0.13 ${hue})`;
export const tint = (name: string) => solid(hueOf(name));

// ---------- Ambiance d'un projet : décor de l'étage et couleur de toute l'interface ----------
export const MOOD_IDS = Object.keys(MOODS) as MoodId[];
export const moodOf = (project: string | null): MoodId => {
  const m = project ? getStore().hub?.projectInfo[project]?.mood : "";
  return m && m in MOODS ? (m as MoodId) : project ? MOOD_IDS[Math.floor(seeded(project)() * MOOD_IDS.length)] : "atelier";
};
export const projectHue = (project: string | null) => {
  const c = project ? getStore().hub?.projectInfo[project]?.color : "";
  return c ? Number(c) : MOODS[moodOf(project)].hue;
};

// ---------- Personnages : « 3-afro-0-rien-pull » ----------
export function parseLook(s?: string): Partial<Look> {
  const [skin, hair, tone, extra, outfit] = (s || "").split("-");
  const has = <T extends string>(l: readonly T[], v: string) => (l as readonly string[]).includes(v);
  if (!(Number(skin) < SKIN.length) || !(Number(tone) < TONE.length) || !has(HAIR, hair) || !has(EXTRA, extra) || !has(OUTFIT, outfit)) return {};
  return { skin: Number(skin), tone: Number(tone), hair, extra, outfit } as Look;
}
export const writeLook = (l: Look) => [l.skin, l.hair, l.tone, l.extra, l.outfit].join("-");
export const fullLook = (name: string, s?: string) => lookOf(name, parseLook(s));

// ---------- Noms ----------
export const displayName = (name: string) => (name === "user" ? getStore().hub?.settings.me.label || tr("You") : name === "relecteur" ? tr("Reviewer") : name === "bridge" ? "Drah Work" : name.startsWith("user@") ? guestOf(getStore().hub, name)?.me?.label || name.slice(5) : agentOf(name)?.label || name);
// Le nom qu'on tape après @ : le nom affiché s'il ne désigne que lui, sinon le nom technique. Le moteur comprend les deux.
const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
export const TAG = /(?<![\p{L}\p{N}_@])@([\p{L}\p{N}][\p{L}\p{N}-]*)/gu;
export function tagOf(name: string, label = agentOf(name)?.label ?? "") {
  const s = slug(label), here = agentOf(name)?.project;
  const taken = !s || ["all", "tous", "user", "moi"].includes(s) || [...getStore().cast.values()].some((a) => a.name !== name && (a.name === s || (a.project === here && slug(a.label ?? "") === s)));
  return taken ? name : label.trim().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");
}
export const tagged = (raw: string, crew: Agent[]) => { const s = slug(raw); return (crew.find((a) => a.name === raw.toLowerCase()) ?? (s ? crew.find((a) => slug(a.label ?? "") === s) : undefined))?.name; };
export const withNames = (text: string) => (text.includes("@") ? text.replace(TAG, (as, n: string) => (agentOf(n.toLowerCase())?.label ? `@${displayName(n.toLowerCase())}` : as)) : text);
export const recipient = (name: string) => (name === "user" ? tr("you") : name === "all" ? tr("everyone") : displayName(name));
export const listOf = (names: string[]) => names.length < 2 ? names.join("") : tr("{0} and {1}", names.slice(0, -1).join(", "), names.at(-1));
export const engineOf = (id?: string) => getStore().hub?.engines.find((e) => e.id === (id || "claude"));
export const engineName = (id?: string) => engineOf(id)?.name ?? "Claude";
// Ceux qu'on montre d'emblée : ce qui est installé, puis les trois plus répandus. Gemini CLI n'accepte plus que les comptes d'entreprise ; les autres agents se cherchent dans leur liste.
export const upFront = (l: Engine[] = []) => l.filter((e) => e.installed || e.own || (!e.acp && e.id !== "gemini")).sort((a, b) => Number(b.installed) - Number(a.installed));

// ---------- Part utilisée d'un abonnement ----------
export const SPAN: Record<string, [string, string]> = { five_hour: [tr("5 hours"), tr("5 hours")], seven_day: [tr("Week"), tr("the week")], month: [tr("30 days"), tr("30 days")] }; // seul, puis dans une phrase
export const percent = (used: number) => `${Math.round(used * 100)}${LANG === "fr" ? "\u00a0%" : "%"}`;
const own = (l?: Quota[]) => (l ?? []).filter((q) => !q.group);
export const top = (l?: Quota[]) => own(l).reduce<Quota | null>((a, b) => (a && a.used >= b.used ? a : b), null);
export const usedText = (l?: Quota[]) => { const q = top(l); return q ? tr("{0} used", percent(q.used)) : undefined; };
export const shareText = (l?: Quota[]) => (own(l).length ? tr("Used: {0}.", own(l).map((q) => tr("{0} over {1}", percent(q.used), SPAN[q.id]?.[1] ?? q.id)).join(", ")) : "");

// ---------- États ----------
export const isActive = (a: Agent) => a.status === "busy" || a.status === "starting";
export const isPaused = (a: Agent) => a.status === "paused" || a.status === "offline" || a.status === "disconnected";
export type Tone = "calm" | "active" | "you" | "off" | "bad";
const low = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
// Ce que fait un agent, en quelques mots, comme on le dirait d'un collègue.
export function doing(a: Agent): { text: string; tone: Tone } {
  const hub = getStore().hub;
  if (a.overBudget) return { text: tr("budget reached"), tone: "you" };
  if (hub?.approvals.some((x) => x.agent === a.name)) return { text: tr("waiting for your go-ahead"), tone: "you" };
  if (hub?.questions.some((x) => x.from === a.name)) return { text: tr("waiting for your answer"), tone: "you" };
  if (a.typing) return { text: a.typing === "user" ? tr("writing to you…") : a.typing === "…" ? tr("writing a message…") : tr("writing to {0}…", a.typing.split(",").map(recipient).join(", ")), tone: "active" };
  if (a.status === "starting") return { text: tr("arriving…"), tone: "active" };
  if (a.status === "busy") return { text: low(named(a.now || tr("thinking…"))), tone: "active" };
  if (a.status === "disconnected") return { text: tr("disconnected from the team"), tone: "bad" };
  if (a.limited) return { text: tr("back {0}, limit reached", when(a.limited)), tone: "off" };
  const back = a.back ? tr(", back {0}", when(a.back)) : "";
  if (a.status === "paused") return { text: tr("asleep") + back, tone: "off" };
  if (a.status === "offline") return { text: tr("away"), tone: "off" };
  return { text: tr("free") + back, tone: "calm" };
}
export const DOT: Record<Tone, string> = { calm: "bg-ok", active: "bg-primary", you: "bg-signal", off: "bg-idle", bad: "bg-destructive" };

// ---------- Dates, montants ----------
const format = (o: Intl.DateTimeFormatOptions) => { const f = new Intl.DateTimeFormat(LOCALE, o); return (ts: string | number | Date) => { const d = new Date(ts); return Number.isNaN(d.getTime()) ? "" : f.format(d); }; }; // créer un format coûte cher : chacun sert à tous les messages
export const timeOf = format({ hour: LANG === "fr" ? "2-digit" : "numeric", minute: "2-digit" });
const longDay = format({ weekday: "long", day: "numeric", month: "long" }), nearDay = format({ weekday: "short", day: "numeric", month: "short" }), shortDay = format({ day: "numeric", month: "short" });
const daysFromNow = (d: Date) => { const a = new Date(d), b = new Date(); a.setHours(0, 0, 0, 0); b.setHours(0, 0, 0, 0); return Math.round((a.getTime() - b.getTime()) / 86_400_000); };
export const dayOf = (ts: string) => {
  const d = new Date(ts), n = daysFromNow(d);
  return n === 0 ? tr("Today") : n === -1 ? tr("Yesterday") : longDay(d);
};
export function when(ts: string | number) {
  const d = new Date(ts), n = daysFromNow(d);
  return n === 0 ? tr("at {0}", timeOf(ts)) : n === 1 ? tr("tomorrow at {0}", timeOf(ts)) : tr("{0} at {1}", nearDay(d), timeOf(ts));
}
export function ago(ts: string | number) {
  const m = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
  if (m < 1) return tr("just now");
  if (m < 60) return tr("{0} min ago", m);
  if (m < 1440) return tr("{0} h ago", Math.round(m / 60));
  return shortDay(ts);
}
export const lasting = (ms: number) => (ms < 1000 ? tr("less than a second") : ms < 60_000 ? `${Math.round(ms / 1000)} s` : ms < 3_600_000 ? `${Math.floor(ms / 60_000)} min${ms % 60_000 >= 1000 && ms < 600_000 ? ` ${Math.round((ms % 60_000) / 1000)} s` : ""}` : `${Math.floor(ms / 3_600_000)} h ${Math.round((ms % 3_600_000) / 60_000)}`);
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export const money = (n: number) => { const s = n < 0.01 ? "0.01" : n.toFixed(2), less = n < 0.01 ? "< " : ""; return LANG === "fr" ? `${less}${s.replace(".", ",")} $` : `${less}$${s}`; };
export const tokens = (n: number) => { const [v, u] = n < 1000 ? [n, ""] : n < 999_500 ? [Math.round(n / 1000), "k"] : [Math.round(n / 1e5) / 10, "M"]; return `${v.toLocaleString(LOCALE)}${u && LANG === "fr" ? ` ${u}` : u}`; };
export const shortPath = (p: string) => p.split(/[\\/]/).slice(-2).join("/");
export const fileName = (p: string) => (p.split(/[\\/]/).pop() || p).replace(/^\d{4}(-\d\d){5}-/, "").replace(/-[a-z0-9]{1,4}(\.\w+)$/, "$1");
// « #2483889 » ne dit rien à personne : le titre de la tâche prend sa place ; s'il est déjà écrit derrière, il n'est pas répété.
export const named = (text: string, put = (t: Task) => quoted(t.title)) => (!/#\d{5}/.test(text) ? text : getStore().tasks.filter((t) => text.includes(`#${t.id}`)).reduce((s, t) =>
  s.replace(new RegExp(`#${t.id}\\b(?:(?: ?[:–—-] ?| « ?| “| \\(| )${t.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?: ?»|”|\\))?| « [^»]+ »| “[^”]+”)?`, "gi"), () => put(t)), text));
// Texte d'un message sur une ligne, sans la mise en forme.
export const plain = (s: string) => withNames(named(s)).replace(/```[\s\S]*?```/g, " (code) ").replace(/^\s*[-*+]\s+/gm, "").replace(/[*_`#>|]/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim();
export const isMine = (m: Message) => m.from === "user";

// ---------- Petits choix mémorisés dans ce navigateur ----------
export const stored = (k: string) => { try { return localStorage.getItem(`bridge.${k}`); } catch { return null; } };
export const store = (k: string, v: string) => { try { localStorage.setItem(`bridge.${k}`, v); } catch { /* stockage indisponible */ } };
