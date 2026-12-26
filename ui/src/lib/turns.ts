// Regroupe l'activité brute en tours de travail : qui l'a demandé, ce qui a été touché, comment ça s'est fini.
import type { Activity } from "./api";
import { fileName } from "./util";
import { tr } from "@/lib/i18n";

export interface Step { a: Activity; ok?: boolean; out?: string; n?: number }
export interface Turn { key: string; agent: string; start: string; end?: string; from: string[]; steps: Step[]; ms?: number; cost?: number; text: string; bad?: string; live: boolean }

const isRead = (a: Activity) => /^(Read|Grep|Glob|WebFetch|WebSearch)$/.test(a.tool ?? "");
const isEdit = (a: Activity) => /^(Write|Edit|MultiEdit|NotebookEdit)$/.test(a.tool ?? "");
const isRun = (a: Activity) => /^(Bash|PowerShell)$/.test(a.tool ?? "");
const isTalk = (a: Activity) => /(drah|bridge)_(send|ask|react|vote|show)/.test(a.tool ?? "");

export function turnsOf(list: Activity[]): Turn[] {
  const open = new Map<string, Turn>(), out: Turn[] = [], byId = new Map<string, Step>();
  const begin = (a: Activity) => { const t: Turn = { key: `${a.agent}${a.ts}`, agent: a.agent, start: a.ts, from: [], steps: [], text: "", live: true }; open.set(a.agent, t); out.push(t); return t; };
  for (const a of list) {
    if (a.kind === "system") { // pause, reprise, interruption : une ligne à part, sauf si elle coupe un tour
      const t = open.get(a.agent);
      if (t && /Interr|pause/i.test(a.text ?? "")) { t.live = false; t.end = a.ts; t.text ||= a.text ?? ""; open.delete(a.agent); } else if (!t) out.push({ key: `${a.agent}${a.ts}s`, agent: a.agent, start: a.ts, end: a.ts, from: [], steps: [], text: a.text ?? "", live: false });
      continue;
    }
    const t = open.get(a.agent) ?? begin(a);
    if (a.kind === "inbox") { t.from = [...new Set([...t.from, ...(a.from ?? [])])]; if (t.steps.length) t.steps.push({ a }); }
    else if (a.kind === "turn") { Object.assign(t, { live: false, end: a.ts, ms: a.ms, cost: a.cost }); if (a.ok === false) t.bad = a.text || tr("Turn interrupted"); else if (!t.text) t.text = a.text ?? ""; open.delete(a.agent); }
    else if (a.kind === "error") { t.bad = a.text; t.steps.push({ a, ok: false }); }
    else if (a.kind === "say") { if (!a.sub) t.text = a.text ?? ""; t.steps.push({ a }); }
    else if (a.kind === "tool_result") { const s = byId.get(a.id ?? ""); if (s) Object.assign(s, { ok: a.ok, out: a.text }); }
    else {
      const last = t.steps.at(-1), step: Step = last && isRead(a) && isRead(last.a) && last.a.sub === a.sub ? last : { a };
      if (step === last) last.n = (last.n ?? 1) + 1; else t.steps.push(step); // dix lectures d'affilée ne font qu'une ligne
      if (a.id) byId.set(a.id, step);
    }
  }
  return out;
}

const target = (a: Activity) => String(a.input?.file_path ?? a.input?.notebook_path ?? a.summary?.replace(/^\S+ /, "") ?? "");
// « Modifie api.ts et routes.ts, lance 3 commandes, lit 12 fichiers »
export function gist(t: Turn): { files: string[]; runs: number; reads: number; talks: number } {
  const files = new Set<string>();
  let runs = 0, reads = 0, talks = 0;
  for (const { a, n = 1 } of t.steps) { if (a.kind !== "tool") continue; if (isEdit(a)) files.add(fileName(target(a))); else if (isRun(a)) runs++; else if (isRead(a)) reads += n; else if (isTalk(a)) talks++; }
  return { files: [...files], runs, reads, talks };
}
export const stepKind = (a: Activity): "edit" | "run" | "read" | "talk" | "say" | "error" | "inbox" | "other" => a.kind === "say" ? "say" : a.kind === "error" ? "error" : a.kind === "inbox" ? "inbox" : isEdit(a) ? "edit" : isRun(a) ? "run" : isRead(a) ? "read" : isTalk(a) ? "talk" : "other";
