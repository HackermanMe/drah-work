// Flux d'activité en direct : ce que chaque agent lit, écrit et dit, avec filtres par agent et par type.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { Activity as Pulse, AlertTriangle, CheckCheck, Inbox, MessageSquare, Wrench } from "lucide-react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useStore, type Activity } from "@/lib/api";
import { displayName, money, timeOf, tint } from "@/lib/util";
import { Empty, Pick } from "./shared";

const ICON: Record<Activity["kind"], ReactNode> = {
  say: <MessageSquare size={14} />, tool: <Wrench size={14} />, tool_result: <Wrench size={14} />,
  turn: <CheckCheck size={14} />, inbox: <Inbox size={14} />, system: <Pulse size={14} />, error: <AlertTriangle size={14} />,
};
const lineOf = (a: Activity) => a.kind === "turn" && a.cost != null ? `${a.text || "Tour terminé"} (${money(a.cost)})` : a.summary || a.text || a.tool || "";
const FILTERS: Record<string, (a: Activity) => boolean> = {
  all: () => true, tools: (a) => a.kind === "tool" || a.kind === "tool_result", talk: (a) => ["say", "inbox", "turn"].includes(a.kind), errors: (a) => a.kind === "error" || (a.kind === "tool_result" && a.ok === false),
};

export function ActivityRow({ a, showAgent = true }: { a: Activity; showAgent?: boolean }) {
  const bad = a.kind === "error" || a.ok === false;
  return (
    <div className="flex items-start gap-2.5 py-1 text-[13px]">
      <span className="w-10 shrink-0 text-[12px] leading-5 text-muted-foreground">{timeOf(a.ts)}</span>
      {showAgent && <span className="w-28 shrink-0 truncate font-medium" title={a.agent}><span className="mr-1.5 inline-block size-2 rounded-full" style={{ background: tint(a.agent) }} />{displayName(a.agent)}</span>}
      <span className={cn("shrink-0 pt-[3px] text-muted-foreground", bad && "text-destructive")}>{ICON[a.kind]}</span>
      {a.sub && <span className="max-w-40 shrink-0 truncate rounded bg-muted px-1.5 text-[12px] leading-5" title={`Sous-agent : ${a.sub}`}>{a.sub}</span>}
      <span className={cn("min-w-0 flex-1 text-muted-foreground [overflow-wrap:anywhere]", (a.kind === "say" || a.kind === "turn") && "text-foreground", bad && "text-destructive")}>{lineOf(a)}</span>
    </div>
  );
}

// Suit la fin du flux, sauf si on est remonté lire : un nouvel événement ne fait pas perdre sa place.
export function useStickToEnd<T extends HTMLElement>(dep: unknown) {
  const ref = useRef<T>(null);
  const stick = useRef(true);
  useEffect(() => { const el = ref.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [dep]);
  return { ref, onScroll: () => { const el = ref.current; if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; } };
}

export function ActivityFeed() {
  const activity = useStore((s) => s.activity);
  const [agent, setAgent] = useState("");
  const [kind, setKind] = useState("all");
  const names = [...new Set(activity.map((a) => a.agent))].sort();
  const list = activity.filter((a) => (!agent || a.agent === agent) && FILTERS[kind](a));
  const scroll = useStickToEnd<HTMLDivElement>(`${list.length}${agent}${kind}`);
  if (!activity.length) return <Empty icon={<Pulse size={24} />} title="Rien en cours">Dès qu'un agent travaille, tu vois ici chaque fichier lu, chaque commande et chaque réponse.</Empty>;
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2.5 sm:px-6">
        <ToggleGroup type="single" variant="outline" size="sm" value={kind} onValueChange={(v) => v && setKind(v)} aria-label="Type d'événement">
          <ToggleGroupItem value="all">Tout</ToggleGroupItem><ToggleGroupItem value="talk">Échanges</ToggleGroupItem><ToggleGroupItem value="tools">Outils</ToggleGroupItem><ToggleGroupItem value="errors">Erreurs</ToggleGroupItem>
        </ToggleGroup>
        <div className="w-48"><Pick label="Agent" value={agent} onChange={setAgent} options={[{ id: "", label: "Tous les agents" }, ...names.map((n) => ({ id: n, label: displayName(n) }))]} /></div>
        <span className="ml-auto text-[12.5px] text-muted-foreground">{list.length} événement{list.length > 1 ? "s" : ""}</span>
      </div>
      <div {...scroll} className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-6">
        {list.map((a, i) => <ActivityRow key={i} a={a} />)}
        {!list.length && <p className="py-10 text-center text-muted-foreground">Aucun événement pour ce filtre.</p>}
      </div>
    </>
  );
}
