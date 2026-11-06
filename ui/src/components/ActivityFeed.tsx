// Flux d'activité en direct : ce que chaque agent lit, écrit et dit, tâche après tâche.
import { useEffect, useRef } from "react";
import { Activity as Pulse, AlertTriangle, CheckCheck, Inbox, MessageSquare, Wrench } from "lucide-react";
import type { ReactNode } from "react";
import { useStore, type Activity } from "../lib/api";
import { money, timeOf, tint } from "../lib/util";
import { Empty } from "./ui";

export const ICON: Record<Activity["kind"], ReactNode> = {
  say: <MessageSquare size={13} />, tool: <Wrench size={13} />, tool_result: <Wrench size={13} />,
  turn: <CheckCheck size={13} />, inbox: <Inbox size={13} />, system: <Pulse size={13} />, error: <AlertTriangle size={13} />,
};
export const lineOf = (a: Activity) => a.kind === "turn" && a.cost != null ? `${a.text || "Tour terminé"} (${money(a.cost)})` : a.summary || a.text || a.tool || "";

export function ActivityRow({ a, showAgent = true }: { a: Activity; showAgent?: boolean }) {
  return (
    <div className="flex items-start gap-2.5 py-1 text-[13px]">
      <span className="w-11 shrink-0 pt-px font-mono text-[11.5px] text-ink-3">{timeOf(a.ts)}</span>
      {showAgent && <span className="w-32 shrink-0 truncate font-medium" style={{ color: tint(a.agent) }}>{a.agent}</span>}
      <span className={a.kind === "error" ? "text-alert" : "text-ink-3"}>{ICON[a.kind]}</span>
      <span className={a.kind === "say" ? "min-w-0 flex-1 text-ink" : "min-w-0 flex-1 text-ink-2"}>{lineOf(a)}</span>
    </div>
  );
}

export function ActivityFeed() {
  const activity = useStore((s) => s.activity);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [activity.length]);
  if (!activity.length) {
    return <div className="flex flex-1 items-center"><Empty icon={<Pulse size={20} />} title="Rien en cours">Dès qu'un agent travaille, tu vois ici chaque fichier lu, chaque commande et chaque réponse.</Empty></div>;
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
      <div className="mx-auto max-w-[920px]">{activity.map((a, i) => <ActivityRow key={i} a={a} />)}<div ref={end} /></div>
    </div>
  );
}
