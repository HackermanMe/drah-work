// Client du moteur : types, appels HTTP et état temps réel (SSE) partagé par toute l'interface.
import { useSyncExternalStore } from "react";
import { build, fold, type Talk } from "./talk";
import { tr } from "@/lib/i18n";

export type Status = "idle" | "busy" | "starting" | "paused" | "disconnected" | "offline";
export interface Agent {
  name: string; cwd: string; stack?: string; role?: string; project: string | null; status: Status; statusText: string;
  stateSince?: number; client?: string; hosted: boolean; engine?: string; teams?: boolean; light?: boolean; remote?: string | null; copyOf?: { path: string; name: string | null } | null; job?: string; lead: boolean; model: string; modelUsed: string; permissionMode: string;
  label: string; color: string; icon: string; look: string; instructions: string; now: string; cost: number; turns: number; effort: string; autocompact: number; budget: number; overBudget: boolean; context: number;
  typing: string | null; waiting: number[]; back: string | null; // écrit à qui, messages pas encore lus, prochain rappel
  kept?: string[]; limited?: string | null; // autres abonnements où il garde une conversation ; heure où le sien repart, limite atteinte
  subs?: Sub[]; // ses sous-agents au travail
  start: number; verify: string; // ce qu'une conversation neuve relit déjà ; commande à réussir avant « Terminé »
}
export interface Sub { id: string; name: string; now: string; since: number }
export interface Choice { label: string; detail?: string; recommended?: boolean }
export interface Voice { file: string; seconds: number; peaks: number[] }
// Un outil : l'abonnement (name), l'outil qui s'en sert (label), le compte qu'il faut (plan) et de quoi l'ajouter.
// acp : par le protocole commun aux autres agents du marché ; own : branché par l'utilisateur, avec sa commande.
export interface Engine { id: string; name: string; label: string; plan: string; install: string; login: string; note?: string; installed: boolean; reviewer: boolean; acp?: boolean; site?: string; own?: boolean }
export interface Tool { id?: string; name: string; command: string }
export interface Start { model: string; effort: string }
export interface Listen { id: number; file: string; seconds: number } // vocal reçu de Telegram, à écrire
export interface Quota { id: string; used: number; until: number | null; group?: string } // group : modèles comptés à part dans le même abonnement
export interface Limit { engine: string; scope: string; until: number; seen: boolean; agents: string[]; waiting: string[]; others: string[] }
export interface Back { engine: string; agents: string[] }
export interface Usage { plans: Record<string, Quota[]>; at: Record<string, number>; refused: Record<string, string>; limits: Limit[]; back: Back[] }
export interface Message {
  id: number; ts: string; project: string | null; from: string; by?: string; to: string[]; type: string; text: string;
  reply_to?: number; skills?: string[]; files?: string[]; btw?: boolean; auto?: boolean; fun?: boolean; options?: Choice[]; voice?: Voice; until?: string;
  on?: number; off?: boolean; choice?: number; advice?: boolean; via?: string; down?: string; about?: { task?: number; after?: number; whole?: boolean; nudge?: boolean; note?: string; v?: number };
}
export type TaskStatus = "todo" | "doing" | "review" | "blocked" | "done";
export interface Task { id: number; title: string; details?: string; assignee: string; created_by: string; status: TaskStatus; depends_on?: number[]; contract?: string | null; with?: string[]; part_of?: number; plan_of?: number; check_of?: number; check?: { id: number; who: string; round: number; on: boolean; ok?: boolean; said?: string }; created: string; updated: string; review?: Review | null; changes?: Tally; comment?: string | null; spent?: Spent; proof?: Proof;
  end?: { top?: string }; waits?: { files: string[]; by: string[] } | null; branch?: { name?: string; lost?: string[]; error?: string } | null; landed?: string }
// end.top : le dépôt où elle a été faite. waits : finie, mais quelqu'un écrit encore aux mêmes lignes. branch : la sienne, ou pourquoi elle n'en a pas. landed : la branche de l'utilisateur où elle est commitée.
// Ce qu'une tâche a coûté, tour après tour : tokens lus pour la première fois, relus, écrits. Et la commande qui l'a vérifiée.
export interface Spent { turns: number; read: number; cached: number; out: number; ms: number; cost: number }
export interface Proof { cmd: string; ok: boolean; ms: number; at: string; waived?: string[]; why?: string; skipped?: Record<string, string>; accepted?: boolean; shots?: string[]; left?: string[] }
export interface Tally { files: number; add: number; del: number }
export interface Finding { id: number; file: string; line: number | null; severity: "grave" | "mineur"; title: string; scenario: string; open: boolean; why?: string; dismissed?: boolean; agent?: string }
export interface Review { state: "queued" | "running" | "done" | "error" | null; round: number; at?: string; model?: string; cost?: number; summary?: string; error?: string | null; contract?: "respecte" | "ecart" | "incertain" | null; findings?: Finding[] }
export interface DiffFile { path: string; old?: string; status: "added" | "deleted" | "renamed" | "modified"; add: number; del: number; binary?: boolean; generated?: boolean; cut?: boolean; patch: string }
// Ce que git sait de l'étage : ses dépôts, où travaille chacun, et les tâches finies pas encore sur la branche de l'utilisateur.
export interface Repo { top: string; name: string; branch: string | null; dirty: number; log: { id: string; title: string; at: string; task?: number }[] }
export interface BranchPlan { repos: Repo[]; homes: Record<string, string | null>; left: number[] }
export interface TaskDiff { error?: string; since?: "task" | "commit"; total?: Tally; stale?: boolean; files?: DiffFile[] }
export interface ContractCheck { state: "running" | "done" | "error"; at: string; model?: string; cost?: number; summary?: string; error?: string; gaps?: Finding[]; sides?: string[]; tasks?: number[] }
export interface Note { key: string; content: string; updated: string; by: string | null; v: number; check?: ContractCheck | null }
export interface NoteDiff { key: string; v: number; from: number | null; versions: number[]; lines: [" " | "+" | "-", string][] }
export interface Decision { id: number; ts: string; by: string; from: string; question: string; answer: string }
export interface Later { id: number; at: string; every: "" | "day" | "weekday" | "week"; to: string[]; text: string; by: string; project: string | null }
export interface Activity {
  ts: string; agent: string; kind: "say" | "tool" | "tool_result" | "turn" | "inbox" | "system" | "error";
  text?: string; summary?: string; tool?: string; input?: Record<string, unknown>; id?: string; ok?: boolean; cost?: number; ms?: number; from?: string[]; sub?: string;
}
export interface Approval { id: string; agent: string; tool: string; summary: string; detail: string; ts: string; from?: string; machine?: string; files?: string[] } // from, machine : demande venue d'une autre machine
export interface Option { id: string; label: string; hint?: string; group?: string; efforts?: string[]; ids?: Record<string, string>; full?: string; real?: string; fixed?: boolean; tool?: string; installed?: boolean; reviewer?: boolean }
export interface AgentOptions { model?: string; permissionMode?: string; effort?: string; autocompact?: number; budget?: number; role?: string; light?: boolean; teams?: boolean; label?: string; color?: string; icon?: string; look?: string; job?: string; instructions?: string; verify?: string }
export interface ProjectInfo { label: string; color: string; icon: string; instructions: string; review?: "auto" | ""; mood: string; votes: "auto" | "advice" | "off"; branches?: boolean; strict?: boolean }
export interface Me { label: string; look: string; color: string }
export interface Settings { defaults: Required<Pick<AgentOptions, "model" | "permissionMode" | "effort" | "autocompact" | "light">>; leadModel: string; leadEffort: string; reviewModel: string; reviewEffort: string; language: string; idleMinutes: number; awayOnly: boolean; relay: boolean; me: Me; others: Record<string, Start>; tools: Required<Tool>[]; startEngine: string; allowed: Record<string, string[]> } // allowed : modèles permis par outil ; absent : tous, vide : aucun
export interface Peer { id: string; name: string | null; role: string; projects: string[]; url: string | null; sealed: boolean; trust: true | number | null; me: Me | null; ports: { port: number; label: string }[]; theirs: { port: number; label: string; at?: number; error?: string }[]; ok?: boolean; at?: number; error?: string } // ports : ouverts à l'autre ; theirs : les siens, « at » quand ils répondent ici. trust : ses demandes passent sans accord, toujours ou jusqu'à cette heure
export interface Folder { path: string; name: string; parent: string; known: boolean }
export interface Inside { path: string; up: string | null; folders: Folder[]; disks: string[]; verify: string } // un dossier ouvert, ce qu'il contient, et la commande qui y vérifierait un travail
export interface HubState {
  version: string; update: { version: string; step: "waiting" | "installing" | "manual"; command?: string } | null; lang: string; projects: string[]; projectInfo: Record<string, ProjectInfo>; agents: Agent[]; approvals: Approval[]; questions: { id: number; project: string | null; from: string }[];
  autostart: boolean | null; // null : pas proposé sur ce système
  telegram: { configured: boolean; paired: boolean; group: boolean; bot: string | null; mirror: boolean; pairCode: string | null; humans?: { id: number; name: string; follows: string[] }[] };
  models: Option[]; engines: Engine[]; usage: Usage; engineModels: Record<string, Option[]>; permissionModes: Option[];
  contextLimits: number[]; autoContext: number; settings: Settings; machine: string; peers: Peer[];
  usualEngine: string; starts: Record<string, Record<string, Start>>; jobLevels: Record<string, string>; // outil proposé d'emblée ; réglage de départ de chacun, selon le niveau que demande un métier
  roles: Record<"lead" | "review", Start & { engine: string }>; // qui tient ces postes ici, même si le choix des réglages n'est pas installé ou plus permis
}

const TOKEN = document.querySelector<HTMLMetaElement>('meta[name="drah-token"]')?.content || "";

export async function api<T = unknown>(path: string, body?: unknown, method?: string): Promise<T> {
  const r = await fetch(path, {
    method: method || (body === undefined ? "GET" : "POST"),
    headers: { "x-bridge-token": TOKEN, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error((j as { error?: string }).error || tr("Error {0}", r.status)), { fix: (j as { fix?: string }).fix });
  return j as T;
}
export const fileUrl = (p: string) => `/api/file?t=${TOKEN}&path=${encodeURIComponent(p)}`;

declare const __VERSION__: string;
export const VERSION = __VERSION__; // celle de cette page, fixée à sa construction

// ---------- État global : chaque composant s'abonne à la part qu'il affiche ----------
interface Store {
  hub: HubState | null; connected: boolean; project: string | null; ready: boolean;
  stale: string | null; // version du moteur, s'il est plus ancien que cette page : son état y est illisible
  cast: Map<string, Agent>; // qui est qui : ne change que si un nom, une couleur, une apparence ou un étage change
  talk: Talk; older: boolean;
  asked: Map<number, Message>; // questions qui t'attendent, tous projets confondus
  tasks: Task[]; notes: Note[]; later: Later[]; activity: Activity[];
  drafts: Record<string, string>; // réponses en cours d'écriture
  unseen: Record<string, number>; // messages pour toi reçus dans un autre projet
}

let S: Store = { hub: null, stale: null, connected: false, project: null, ready: false, cast: new Map(), talk: build([]), older: false, asked: new Map(), tasks: [], notes: [], later: [], activity: [], drafts: {}, unseen: {} };
const listeners = new Set<() => void>();
const set = (patch: Partial<Store>) => { S = { ...S, ...patch }; listeners.forEach((l) => l()); };
export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useStore = <T,>(pick: (s: Store) => T): T => useSyncExternalStore(subscribe, () => pick(S));
export const getStore = () => S;

// Équipe d'un projet : même tableau tant qu'aucun agent n'a bougé.
const crews = new WeakMap<Agent[], Map<string | null, Agent[]>>();
const NOBODY: Agent[] = [];
export function crewOf(hub: HubState | null, project: string | null): Agent[] {
  if (!hub) return NOBODY;
  let by = crews.get(hub.agents);
  if (!by) { crews.set(hub.agents, (by = new Map())); for (const a of hub.agents) { const p = a.project || null; if (!by.has(p)) by.set(p, []); by.get(p)!.push(a); } }
  return by.get(project) ?? NOBODY;
}
// Les personnes reliées à cet étage depuis une autre machine : « user@machine ».
export const guestsOf = (hub: HubState | null, project: string | null) => (hub?.peers ?? []).filter((p, i, l) => p.name && project && p.projects.includes(project) && l.findIndex((x) => x.name === p.name) === i).map((p) => ({ id: `user@${p.name}`, machine: p.name!, me: p.me, here: !!p.ok }));
export const guestOf = (hub: HubState | null, id: string) => { const p = id.startsWith("user@") ? hub?.peers.find((x) => x.name === id.slice(5)) : undefined; return p && { machine: p.name!, me: p.me, here: !!p.ok, at: p.at }; };
export const useCrew = () => useStore((s) => crewOf(s.hub, s.project));
export const useAgent = (name?: string | null) => useStore((s) => (name ? s.hub?.agents.find((a) => a.name === name) : undefined));

const faces = (agents: Agent[]) => agents.map((a) => [a.name, a.label, a.color, a.icon, a.look, a.lead, a.remote, a.project].join("|")).join("\n");
let known = "";
function agentsOf(agents: Agent[]): Partial<Store> {
  const key = faces(agents);
  if (key === known) return {};
  known = key;
  return { cast: new Map(agents.map((a) => [a.name, a])) };
}

const q = (p: string | null) => (p ? encodeURIComponent(p) : "");
const PAGE = 300;
const sorted = (l: Activity[]) => l.sort((a, b) => a.ts.localeCompare(b.ts));

export async function selectProject(project: string | null) {
  const { [project ?? ""]: _, ...unseen } = S.unseen;
  set({ project, ready: false, talk: build([]), older: false, tasks: [], notes: [], later: [], activity: [], unseen });
  try { localStorage.setItem("bridge.project", project ?? ""); } catch { /* stockage indisponible */ }
  const [messages, tasks, notes, later, activity] = await Promise.all([
    api<Message[]>(`/api/messages?project=${q(project)}&limit=${PAGE}`), api<Task[]>(`/api/tasks?project=${q(project)}`),
    api<Note[]>(`/api/notes?project=${q(project)}`), api<Later[]>(`/api/later?project=${q(project)}`), api<Activity[]>(`/api/activity?project=${q(project)}`),
  ]);
  if (S.project === project) set({ ready: true, talk: S.talk.raw.reduce(fold, build(messages)), older: messages.length === PAGE, tasks, notes, later, activity });
}
// Remonte dans la discussion ; all : tout ce que le serveur garde sous la main, pour une recherche.
export async function loadOlder(all = false) {
  const p = S.project, first = S.talk.raw[0]?.id;
  if (!S.older || !first) return;
  const more = await api<Message[]>(`/api/messages?project=${q(p)}&before=${first}&limit=${all ? 2000 : PAGE}`);
  if (S.project === p && S.talk.raw[0]?.id === first) set({ talk: build([...more, ...S.talk.raw]), older: more.length === (all ? 2000 : PAGE) });
}
export async function reloadBoard() {
  const p = S.project;
  const [tasks, notes, later] = await Promise.all([api<Task[]>(`/api/tasks?project=${q(p)}`), api<Note[]>(`/api/notes?project=${q(p)}`), api<Later[]>(`/api/later?project=${q(p)}`)]);
  if (S.project === p) set({ tasks, notes, later });
}

// Texte des questions en attente : la plupart sont déjà dans la discussion, les autres sont cherchées une à une.
const asking = new Set<number>();
async function fillQuestions(list: HubState["questions"]) {
  const asked = new Map<number, Message>();
  for (const x of list) { const m = S.asked.get(x.id) ?? S.talk.byId.get(x.id); if (m) asked.set(x.id, m); }
  if (asked.size !== S.asked.size || [...asked.keys()].some((id) => !S.asked.has(id))) set({ asked });
  for (const x of list) if (!asked.has(x.id) && !asking.has(x.id)) {
    asking.add(x.id);
    const [m] = await api<Message[]>(`/api/messages?project=${q(x.project)}&before=${x.id + 1}&limit=1`).catch(() => []);
    asking.delete(x.id);
    if (m?.id === x.id && S.hub?.questions.some((y) => y.id === x.id)) set({ asked: new Map(S.asked).set(m.id, m) });
  }
}

// Branchements de l'application : notifications du bureau, animations de l'étage.
export const hooks = { state: new Set<(hub: HubState) => void>(), message: new Set<(m: Message) => void>(), tasks: new Set<(now: Task[], before: Task[]) => void>(), listen: new Set<(job: Listen) => void>() };

// Une version d'essai (5.0.0-rc.1) vient avant la version finale du même numéro.
const older = (a: string, b: string) => { const [x, y] = [a, b].map((v) => v.split("-")[0]); return x === y ? a.includes("-") && !b.includes("-") : x.localeCompare(y, "en", { numeric: true }) < 0; };

export function connect() {
  const es = new EventSource(`/api/events?t=${TOKEN}`);
  const on = <T,>(name: string, f: (data: T) => void) => es.addEventListener(name, (e) => { if (!S.stale || name === "state") f(JSON.parse((e as MessageEvent).data) as T); });
  es.onopen = () => set({ connected: true });
  es.onerror = () => set({ connected: false, drafts: {} });
  on<HubState>("state", (hub) => {
    const first = !S.hub, was = S.stale ?? S.hub?.version;
    if (was && (was !== hub.version || (S.hub && S.hub.lang !== hub.lang))) return location.reload(); // moteur mis à jour ou langue changée : une fenêtre ouverte depuis des jours suit
    if (older(hub.version, VERSION) || !hub.starts) return set({ stale: hub.version }); // sans numéro nouveau, c'est ce qui manque à son état qui le trahit
    set({ hub, stale: null, ...agentsOf(hub.agents) });
    hooks.state.forEach((f) => f(hub));
    if (first) {
      let saved: string | null = null;
      try { saved = localStorage.getItem("bridge.project") || null; } catch { /* rien */ }
      selectProject(saved && hub.projects.includes(saved) ? saved : hub.projects[0] ?? null);
    } else if (S.project && !hub.projects.includes(S.project)) selectProject(hub.projects[0] ?? null);
    fillQuestions(hub.questions);
  });
  // Un agent change d'activité toutes les secondes : seuls ceux qui ont bougé sont envoyés.
  on<{ set: Agent[]; gone: string[] }>("agents", ({ set: changed, gone }) => {
    if (!S.hub) return;
    const by = new Map(changed.map((a) => [a.name, a])), kept = S.hub.agents.filter((a) => !gone.includes(a.name)).map((a) => { const n = by.get(a.name); by.delete(a.name); return n ?? a; });
    const agents = by.size ? [...kept, ...by.values()].sort((a, b) => Number(b.lead) - Number(a.lead) || a.name.localeCompare(b.name)) : kept;
    set({ hub: { ...S.hub, agents }, ...agentsOf(agents) });
  });
  on<Message>("message", (m) => {
    if ((m.project || null) === S.project) set({ talk: fold(S.talk, m) });
    else if (m.project && m.to.includes("user") && m.type !== "react") set({ unseen: { ...S.unseen, [m.project]: (S.unseen[m.project] || 0) + 1 } });
    if (m.type === "help" && m.to.includes("user") && !S.asked.has(m.id)) set({ asked: new Map(S.asked).set(m.id, m) });
    hooks.message.forEach((f) => f(m));
  });
  on<{ agent: string; text: string | null }>("draft", ({ agent, text }) => {
    const { [agent]: _, ...drafts } = S.drafts;
    set({ drafts: text === null ? drafts : { ...drafts, [agent]: text } });
  });
  on<Listen>("listen", (job) => hooks.listen.forEach((f) => f(job)));
  on("board", () => { const before = S.tasks, p = S.project; reloadBoard().then(() => { if (S.project === p) hooks.tasks.forEach((f) => f(S.tasks, before)); }).catch(() => {}); });
  on<Activity>("activity", (a) => {
    const ag = S.hub?.agents.find((x) => x.name === a.agent);
    if ((ag?.project || null) === S.project) set({ activity: [...S.activity.slice(-900), a] });
  });
  // Tu es devant l'écran, ou pas : décide de ce qui part sur ton téléphone.
  const beat = () => { api("/api/presence", { active: document.visibilityState === "visible" && document.hasFocus() }).catch(() => {}); };
  for (const e of ["focus", "blur"]) addEventListener(e, beat);
  setInterval(() => { if (document.hasFocus()) beat(); }, 60_000);
  beat();
}

// ---------- Actions ----------
export interface Outgoing { to: string[]; text: string; reply_to?: number | null; files?: string[]; type?: string; project?: string | null; voice?: Voice; at?: string; every?: Later["every"] }
export const actions = {
  send: (body: Outgoing) => api<Message>("/api/send", { project: S.project, ...body }),
  react: (id: number, emoji: string) => api<Message>("/api/react", { id, emoji }),
  takeVoice: (id: number) => api<{ ok: boolean }>("/api/transcribe", { id, take: true }),
  heardVoice: (id: number, text: string, peaks: number[]) => api("/api/transcribe", { id, text, peaks }),
  vote: (id: number, choice: number) => api<Message>("/api/vote", { id, choice }),
  unschedule: (id: number) => api("/api/later", { id }, "DELETE").then(reloadBoard),
  problem: (text: string, files: string[]) => api<{ lead: string }>("/api/problem", { project: S.project, text, files }),
  upload: async (file: File) => {
    const data = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(file); });
    const ext = file.name.includes(".") ? "" : `.${(file.type.split(/[/;]/)[1] || "png").replace("jpeg", "jpg")}`;
    return api<{ path: string }>("/api/upload", { name: (file.name || "capture") + ext, data });
  },
  createProject: (name: string) => api<{ project: string }>("/api/projects", { name }),
  updateProject: (name: string, patch: Partial<ProjectInfo>) => api<ProjectInfo>("/api/projects/update", { name, ...patch }),
  deleteProject: (name: string) => api("/api/projects", { name }, "DELETE"),
  member: (agent: string, project: string | null) => api("/api/members", { agent, project: project ?? "" }),
  launch: (body: AgentOptions & { cwd: string; engine: string; copy?: boolean; as?: string; track?: boolean }) => api<{ name: string }>("/api/agents/launch", { ...body, project: S.project }),
  control: (name: string, action: string, extra: Record<string, unknown> = {}) => api<{ message?: string; kept?: string | null }>("/api/agents/control", { name, action, ...extra }),
  setEngine: (name: string, engine: string) => api("/api/agents/control", { name, action: "engine", engine }),
  readUsage: () => api("/api/usage", {}),
  limits: (body: { engine: string; scope?: string; action: "wait" | "retry" | "switch" | "back" | "stay"; to?: string }) => api("/api/limits", body),
  team: (action: "start" | "stop" | "interrupt", project = S.project) => api("/api/team", { project, action }),
  saveSettings: (patch: { defaults?: Partial<Settings["defaults"]>; leadModel?: string; reviewModel?: string; language?: string; idleMinutes?: number; awayOnly?: boolean; relay?: boolean; leadEffort?: string; reviewEffort?: string; me?: Partial<Me>; others?: Record<string, Start>; tools?: Tool[]; startEngine?: string; allowed?: Record<string, string[] | null> }) => api<Settings>("/api/settings", patch),
  models: (engine: string) => api<{ error?: string }>("/api/models", { engine }), // ses modèles arrivent par le flux ; error : pourquoi il ne répond pas
  notebook: (name: string) => api<{ text: string; max: number; verify: string }>(`/api/notebook?agent=${encodeURIComponent(name)}`),
  shutdown: () => api("/api/shutdown", { version: VERSION }),
  update: () => api("/api/update", {}),
  restart: () => api("/api/restart", {}),
  approve: (id: string, allow: boolean, hour = false) => api("/api/approvals", { id, allow, hour }),
  addTask: (t: Pick<Task, "title" | "assignee"> & Partial<Pick<Task, "details" | "depends_on" | "contract" | "with">>) => api<Task>("/api/tasks", { project: S.project, ...t }).then((t) => { reloadBoard(); return t; }),
  // La carte bouge, et l'agent fête sa tâche acceptée, au moment du geste. Le serveur confirme ensuite, ou la remet à sa place.
  updateTask: (id: number, patch: Partial<Task>) => {
    const before = S.tasks;
    set({ tasks: before.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
    hooks.tasks.forEach((f) => f(S.tasks, before));
    return api("/api/tasks/update", { project: S.project, id, patch }).finally(reloadBoard);
  },
  branches: (project: string | null) => api<BranchPlan>(`/api/branches?project=${q(project)}`),
  diff: (id: number) => api<TaskDiff>(`/api/diff?project=${q(S.project)}&id=${id}`),
  review: (id: number) => api("/api/tasks/review", { project: S.project, id }).then(reloadBoard),
  stopReview: (id: number) => api("/api/tasks/review", { project: S.project, id, stop: true }).then(reloadBoard),
  sendBack: (id: number, body: { findings: number[]; remarks: { file: string; line: number; text: string }[]; comment: string }) => api("/api/tasks/back", { project: S.project, id, ...body }).then(reloadBoard),
  checkContract: (key: string, fix = false) => api<{ tasks: number[] }>("/api/notes/check", { project: S.project, key, fix }).then((r) => { reloadBoard(); return r; }),
  land: (id: number) => api<{ branch: string; commits: number }>("/api/tasks/land", { project: S.project, id }).then((r) => reloadBoard().then(() => r)),
  deleteTask: (id: number) => api("/api/tasks", { project: S.project, id }, "DELETE").then(reloadBoard),
  saveNote: (key: string, content: string) => api<{ key: string }>("/api/notes", { project: S.project, key, content }).then((r) => { reloadBoard(); return r; }),
  deleteNote: (key: string) => api("/api/notes", { project: S.project, key }, "DELETE").then(reloadBoard),
  noteDiff: (key: string, from?: number) => api<NoteDiff>(`/api/notes/diff?project=${q(S.project)}&key=${encodeURIComponent(key)}${from ? `&from=${from}` : ""}`),
  decisions: () => api<Decision[]>(`/api/decisions?project=${q(S.project)}`),
  tasksOf: (project: string) => api<Task[]>(`/api/tasks?project=${q(project)}`),
  autostart: (on: boolean) => api("/api/autostart", { on }),
  telegram: (body: Record<string, unknown>) => api<{ bot?: string; pairCode?: string; link?: string; code?: string }>("/api/telegram", body),
  addresses: () => api<{ name: string; address: string }[]>("/api/addresses"),
  link: (body: { action: "offer"; project: string; address: string } | { action: "join"; code: string } | { action: "remove"; id: string } | { action: "trust"; id: string; on: boolean } | { action: "share"; id: string; port: number; on: boolean; label?: string } | { action: "open"; id: string; port: number; on: boolean }) => api<{ code?: string; name?: string; projects?: string[]; answers?: boolean; at?: number }>("/api/peers", body),
  folders: () => api<Folder[]>("/api/folders"),
  inside: (path: string) => api<Inside>(`/api/folders?in=${encodeURIComponent(path)}`),
  agentActivity: (name: string) => api<Activity[]>(`/api/activity?agent=${encodeURIComponent(name)}&limit=400`).then(sorted),
};
