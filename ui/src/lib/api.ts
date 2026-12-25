// Client du démon : types, appels HTTP et état temps réel (SSE) partagé par toute l'interface.
import { useSyncExternalStore } from "react";

export type Status = "idle" | "busy" | "starting" | "paused" | "disconnected" | "offline";
export interface Agent {
  name: string; cwd: string; stack?: string; role?: string; project: string | null; status: Status; statusText: string;
  stateSince?: number; client?: string; hosted: boolean; engine?: string; teams?: boolean; light?: boolean; remote?: string | null; lead: boolean; model: string; modelUsed: string; permissionMode: string;
  label: string; color: string; icon: string; instructions: string; now: string; cost: number; turns: number; effort: string; autocompact: number; budget: number; overBudget: boolean; context: number;
}
export interface Message {
  id: number; ts: string; project: string | null; from: string; by?: string; to: string[]; type: string; text: string;
  reply_to?: number; skills?: string[]; files?: string[]; btw?: boolean; auto?: boolean; options?: Choice[];
}
export interface Choice { label: string; detail?: string; recommended?: boolean }
export type TaskStatus = "todo" | "doing" | "review" | "blocked" | "done";
export interface Task { id: number; title: string; details?: string; assignee: string; created_by: string; status: TaskStatus; depends_on?: number[]; contract?: string | null; created: string; updated: string; review?: Review | null; changes?: Tally; comment?: string | null; }
export interface Tally { files: number; add: number; del: number }
export interface Finding { id: number; file: string; line: number | null; severity: "grave" | "mineur"; title: string; scenario: string; open: boolean; why?: string; dismissed?: boolean; agent?: string }
export interface Review { state: "queued" | "running" | "done" | "error" | null; round: number; at?: string; model?: string; cost?: number; summary?: string; error?: string | null; contract?: "respecte" | "ecart" | "incertain" | null; findings?: Finding[] }
export interface DiffFile { path: string; old?: string; status: "added" | "deleted" | "renamed" | "modified"; add: number; del: number; binary?: boolean; generated?: boolean; cut?: boolean; patch: string }
export interface TaskDiff { error?: string; since?: "task" | "commit"; total?: Tally; stale?: boolean; files?: DiffFile[] }
export interface ContractCheck { state: "running" | "done" | "error"; at: string; model?: string; cost?: number; summary?: string; error?: string; gaps?: Finding[]; sides?: string[]; tasks?: number[] }
export interface Note { key: string; content: string; updated: string; by: string | null; v: number; check?: ContractCheck | null; }
export interface Activity {
  ts: string; agent: string; kind: "say" | "tool" | "tool_result" | "turn" | "inbox" | "system" | "error";
  text?: string; summary?: string; tool?: string; input?: Record<string, unknown>; id?: string; ok?: boolean; cost?: number; ms?: number; from?: string[]; sub?: string;
}
export interface Approval { id: string; agent: string; tool: string; summary: string; detail: string; ts: string; }
export interface Option { id: string; label: string; hint?: string; installed?: boolean; reviewer?: boolean; }
export interface AgentOptions { model?: string; permissionMode?: string; effort?: string; autocompact?: number; budget?: number; role?: string; light?: boolean; teams?: boolean; label?: string; color?: string; icon?: string; instructions?: string; }
export interface ProjectInfo { label: string; color: string; icon: string; instructions: string; review?: "auto" | ""; }
export interface Settings { defaults: Required<Pick<AgentOptions, "model" | "permissionMode" | "effort" | "autocompact" | "light">>; leadModel: string; reviewModel: string; idleMinutes: number; }
export interface Peer { name: string | null; role: string; projects: string[]; url: string | null; ok?: boolean; at?: number; error?: string; }
export interface Folder { path: string; name: string; parent: string; known: boolean; }
export interface HubState {
  version: string; projects: string[]; projectInfo: Record<string, ProjectInfo>; agents: Agent[]; approvals: Approval[];
  autostart: boolean | null; // null : pas proposé sur ce système
  telegram: { configured: boolean; paired: boolean; group: boolean; bot: string | null; mirror: boolean; pairCode: string | null; humans?: { id: number; name: string; follows: string[] }[] };
  models: Option[]; engines: Option[]; engineModels: Record<string, Option[]>; permissionModes: Option[];
  efforts: Option[]; contextLimits: number[]; settings: Settings; machine: string; peers: Peer[];
}

const TOKEN = document.querySelector<HTMLMetaElement>('meta[name="bridge-token"]')?.content || "";

export async function api<T = unknown>(path: string, body?: unknown, method?: string): Promise<T> {
  const r = await fetch(path, {
    method: method || (body === undefined ? "GET" : "POST"),
    headers: { "x-bridge-token": TOKEN, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j as { error?: string }).error || `Erreur ${r.status}`);
  return j as T;
}
export const fileUrl = (p: string) => `/api/file?t=${TOKEN}&path=${encodeURIComponent(p)}`;

// ---------- État global ----------
interface Store {
  hub: HubState | null; connected: boolean; project: string | null;
  messages: Message[]; tasks: Task[]; notes: Note[]; activity: Activity[];
}
let S: Store = { hub: null, connected: false, project: null, messages: [], tasks: [], notes: [], activity: [] };
const listeners = new Set<() => void>();
const set = (patch: Partial<Store>) => { S = { ...S, ...patch }; listeners.forEach((l) => l()); };
export const useStore = <T,>(pick: (s: Store) => T): T =>
  useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => pick(S));
export const getStore = () => S;

const q = (p: string | null) => (p ? encodeURIComponent(p) : "");
export async function selectProject(project: string | null) {
  set({ project, messages: [], tasks: [], notes: [], activity: [] });
  try { localStorage.setItem("bridge.project", project ?? ""); } catch { /* stockage indisponible */ }
  const [messages, tasks, notes, activity] = await Promise.all([
    api<Message[]>(`/api/messages?project=${q(project)}`), api<Task[]>(`/api/tasks?project=${q(project)}`),
    api<Note[]>(`/api/notes?project=${q(project)}`), api<Activity[]>(`/api/activity?project=${q(project)}`),
  ]);
  if (S.project === project) set({ messages, tasks, notes, activity });
}
export async function reloadBoard() {
  const p = S.project;
  const [tasks, notes] = await Promise.all([api<Task[]>(`/api/tasks?project=${q(p)}`), api<Note[]>(`/api/notes?project=${q(p)}`)]);
  if (S.project === p) set({ tasks, notes });
}

// Branchements de l'application de bureau (notifications).
export const hooks: { state?: (hub: HubState) => void; message?: (m: Message) => void } = {};

export function connect() {
  const es = new EventSource(`/api/events?t=${TOKEN}`);
  es.onopen = () => set({ connected: true });
  es.onerror = () => set({ connected: false });
  es.addEventListener("state", (e) => {
    const hub = JSON.parse((e as MessageEvent).data) as HubState;
    const first = !S.hub;
    if (S.hub && S.hub.version !== hub.version) return location.reload(); // démon mis à jour : une fenêtre ouverte depuis des jours suit
    set({ hub });
    hooks.state?.(hub);
    if (first) {
      let saved: string | null = null;
      try { saved = localStorage.getItem("bridge.project") || null; } catch { /* rien */ }
      selectProject(saved && hub.projects.includes(saved) ? saved : hub.projects[0] ?? null);
    } else if (S.project && !hub.projects.includes(S.project)) selectProject(hub.projects[0] ?? null);
  });
  es.addEventListener("message", (e) => {
    const m = JSON.parse((e as MessageEvent).data) as Message;
    hooks.message?.(m);
    if ((m.project || null) === S.project && !S.messages.some((x) => x.id === m.id)) set({ messages: [...S.messages, m] });
  });
  es.addEventListener("board", () => { reloadBoard(); });
  es.addEventListener("activity", (e) => {
    const a = JSON.parse((e as MessageEvent).data) as Activity;
    const ag = S.hub?.agents.find((x) => x.name === a.agent);
    if ((ag?.project || null) === S.project) set({ activity: [...S.activity.slice(-600), a] });
  });
  return () => es.close();
}

// ---------- Actions ----------
export const actions = {
  send: (body: { to: string[]; text: string; reply_to?: number | null; files?: string[]; type?: string; project?: string | null }) => api("/api/send", { project: S.project, ...body }),
  problem: (text: string, files: string[]) => api<{ lead: string }>("/api/problem", { project: S.project, text, files }),
  upload: async (file: File) => {
    const data = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1]); r.onerror = rej; r.readAsDataURL(file); });
    const ext = file.name.includes(".") ? "" : `.${(file.type.split("/")[1] || "png").replace("jpeg", "jpg")}`;
    return api<{ path: string }>("/api/upload", { name: (file.name || "capture") + ext, data });
  },
  createProject: (name: string) => api<{ project: string }>("/api/projects", { name }),
  updateProject: (name: string, patch: Partial<ProjectInfo>) => api<ProjectInfo>("/api/projects/update", { name, ...patch }),
  deleteProject: (name: string) => api("/api/projects", { name }, "DELETE"),
  member: (agent: string, project: string | null) => api("/api/members", { agent, project: project ?? "" }),
  launch: (body: AgentOptions & { cwd: string; engine: string }) => api<{ name: string }>("/api/agents/launch", { ...body, project: S.project }),
  control: (name: string, action: string, extra: Record<string, unknown> = {}) => api<{ message?: string }>("/api/agents/control", { name, action, ...extra }),
  team: (action: "start" | "stop" | "interrupt") => api("/api/team", { project: S.project, action }),
  saveSettings: (patch: { defaults?: Partial<Settings["defaults"]>; leadModel?: string; reviewModel?: string; idleMinutes?: number }) => api<Settings>("/api/settings", patch),
  shutdown: () => api("/api/shutdown", {}),
  approve: (id: string, allow: boolean) => api("/api/approvals", { id, allow }),
  addTask: (title: string, assignee: string, details = "", depends_on: number[] = [], contract: string | null = null) => api<Task>("/api/tasks", { project: S.project, title, assignee, details, depends_on, contract }).then((t) => { reloadBoard(); return t; }),
  updateTask: (id: number, patch: Partial<Task>) => api("/api/tasks/update", { project: S.project, id, patch }).then(reloadBoard),
  diff: (id: number) => api<TaskDiff>(`/api/diff?project=${q(S.project)}&id=${id}`),
  review: (id: number) => api("/api/tasks/review", { project: S.project, id }).then(reloadBoard),
  stopReview: (id: number) => api("/api/tasks/review", { project: S.project, id, stop: true }).then(reloadBoard),
  sendBack: (id: number, body: { findings: number[]; remarks: { file: string; line: number; text: string }[]; comment: string }) => api("/api/tasks/back", { project: S.project, id, ...body }).then(reloadBoard),
  checkContract: (key: string, fix = false) => api<{ tasks: number[] }>("/api/notes/check", { project: S.project, key, fix }).then((r) => { reloadBoard(); return r; }),
  deleteTask: (id: number) => api("/api/tasks", { project: S.project, id }, "DELETE").then(reloadBoard),
  saveNote: (key: string, content: string) => api<{ key: string }>("/api/notes", { project: S.project, key, content }).then((r) => { reloadBoard(); return r; }),
  deleteNote: (key: string) => api("/api/notes", { project: S.project, key }, "DELETE").then(reloadBoard),
  autostart: (on: boolean) => api("/api/autostart", { on }),
  telegram: (body: Record<string, unknown>) => api<{ bot?: string; pairCode?: string; link?: string; code?: string }>("/api/telegram", body),
  folders: () => api<Folder[]>("/api/folders"),
  agentActivity: (name: string) => api<Activity[]>(`/api/activity?agent=${encodeURIComponent(name)}&limit=400`),
};
