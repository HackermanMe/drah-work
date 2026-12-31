// La couverture d'un projet : son étage en direct. On y clique quelqu'un, le tableau, les accords, l'ascenseur ou son propre bureau.
import { useEffect, useRef, useState } from "react";
import { Check, Hand, ListPlus, MessageCircle, Moon, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { actions, guestOf, useAgent, useStore, type Agent } from "@/lib/api";
import { agentOf, ago, displayName, doing, isActive, isPaused } from "@/lib/util";
import { ui, useMedia, useUi } from "@/lib/ui";
import type { Office, Zone } from "@/office/engine";
import { acts, inTerminal, isLocal } from "./acts";
import { Face } from "./Face";
import { MoreButton } from "./Menu";
import { agentItems } from "./menus";
import { IconAction, run } from "./shared";
import { LiveStage } from "./Stage";
import { Subs } from "./Subs";
import { tr, trn } from "@/lib/i18n";

const HEIGHT = [0, 96, 160, 240], SMALL = [0, 72, 112, 160]; // sur un téléphone, la place va à la discussion
export const onZone = (id: Zone["id"]) => (id === "ascenseur" ? ui.go("tower") : id === "tableau" ? ui.go("board") : id === "contrat" ? ui.go("notes") : ui.tray(true));

let office: Office | null = null;
export const lookAt = (id: string) => office?.look(id); // la colonne de gauche montre où est quelqu'un

// Glisser une tâche ou des fichiers sur quelqu'un : il s'en charge.
export function giveTo(name: string, data: DataTransfer, tasks = [] as { id: number; title: string; assignee: string }[]) {
  const t = tasks.find((x) => String(x.id) === data.getData("text/task")), files = [...data.files];
  if (name.startsWith("user") && !agentOf(name) || name === "relecteur") return;
  if (t) { if (t.assignee !== name) run(actions.updateTask(t.id, { assignee: name }), tr("“{0}” goes to {1}.", t.title, displayName(name))); }
  else if (files.length) { ui.write({ to: [name] }); dispatchEvent(new CustomEvent("drah:files", { detail: files })); }
}

export function Floor() {
  const project = useStore((s) => s.project), tasks = useStore((s) => s.tasks), notes = useStore((s) => s.notes), size = useUi((u) => u.floor), small = useMedia("(max-width: 640px)");
  const [who, setWho] = useState<string | null>(null), [open, setOpen] = useState(false), anchor = useRef<HTMLElement | null>(null);
  useEffect(() => setOpen(false), [project, size]);
  if (!size) return null;
  return (
    <section aria-label={tr("The project's floor")} className="relative shrink-0 overflow-hidden bg-[#1c1628]" data-menu="floor">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverAnchor virtualRef={anchor as React.RefObject<HTMLElement>} />
        <LiveStage key={project} className="rise" project={project} tasks={tasks} notes={notes} height={(small ? SMALL : HEIGHT)[size]} onZone={onZone} onReady={(o) => { office = o; }} onDropOn={(n, d) => giveTo(n, d, tasks)}
          onActor={(id, el) => { if (id === "user") return ui.tray(true); anchor.current = el; setWho(id); setOpen(true); }} />
        <PopoverContent side="bottom" sideOffset={26} collisionPadding={12} className="w-76 p-3.5" onOpenAutoFocus={(e) => e.preventDefault()}>{who === "relecteur" ? <Reviewer onDone={() => setOpen(false)} /> : who?.startsWith("user@") ? <Guest id={who} onDone={() => setOpen(false)} /> : who && <Quick name={who} onDone={() => setOpen(false)} />}</PopoverContent>
      </Popover>
    </section>
  );
}

function Reviewer({ onDone }: { onDone: () => void }) {
  const t = useStore((s) => s.tasks.find((x) => x.review?.state === "running" || x.review?.state === "queued"));
  return (
    <div className="flex items-start gap-3">
      <Face name="relecteur" size={44} />
      <div className="min-w-0"><p className="font-semibold">{tr("Reviewer")}</p><p className="text-[13px] text-muted-foreground">{t ? tr("Reviewing “{0}” by {1}.", t.title, displayName(t.assignee)) : tr("Comparing a contract with the code.")}</p>
        {t && <Button size="sm" variant="outline" className="mt-2.5" onClick={() => { onDone(); ui.openTask(t.id); }}>{tr("See the task")}</Button>}</div>
    </div>
  );
}

// La personne d'une autre machine : là ou pas, et lui écrire.
function Guest({ id, onDone }: { id: string; onDone: () => void }) {
  const hub = useStore((s) => s.hub), g = guestOf(hub, id);
  if (!g) return null;
  return (
    <div className="flex items-start gap-3">
      <Face name={id} size={44} />
      <div className="min-w-0"><p className="truncate font-semibold">{displayName(id)}</p><p className="text-[13px] text-pretty text-muted-foreground">{tr("On the computer {0}", g.machine)}{g.here ? `, ${tr("connected")}` : g.at ? tr(", seen {0}", ago(g.at)) : ""}</p>
        <Button size="sm" className="mt-2.5 rounded-full px-4" onClick={() => { onDone(); ui.write({ to: [id] }); }}><MessageCircle />{tr("Write")}</Button></div>
    </div>
  );
}

// Carte rapide : qui c'est, ce qu'il fait, et les deux gestes les plus courants.
export function Quick({ name, onDone }: { name: string; onDone: () => void }) {
  const a = useAgent(name), tasks = useStore((s) => s.tasks);
  if (!a) return null;
  const mine = tasks.filter((t) => t.assignee === name), current = mine.find((t) => t.status === "doing"), left = mine.filter((t) => t.status !== "done").length, done = mine.length - left;
  const go = (f: () => void) => () => { onDone(); f(); };
  return (
    <div className="grid gap-3">
      <div className="flex items-start gap-3">
        <button onClick={go(() => ui.openAgent(name))} aria-label={tr("{0}'s profile", displayName(name))} className="rounded-xl"><Face name={name} size={44} state className="[--around:var(--popover)]" /></button>
        <div className="min-w-0 flex-1"><button onClick={go(() => ui.openAgent(name))} className="block max-w-full truncate text-left text-[15px] font-semibold hover:underline">{displayName(name)}</button>
          <p className="line-clamp-2 text-[13px] text-muted-foreground first-letter:uppercase">{doing(a).text}{a.remote && tr(", on {0}", a.remote)}</p></div>
        <MoreButton label={tr("Everything you can do")} items={() => agentItems(name)} className="-mt-1 -mr-1.5 text-muted-foreground" />
      </div>
      <Subs a={a} max={3} />
      {(current || mine.length > 0) && (
        <button onClick={go(() => (current ? ui.openTask(current.id) : ui.go("board")))} className="flex items-center gap-2.5 rounded-lg bg-muted px-2.5 py-1.5 text-left text-[13px] hover:bg-accent">
          <Check size={14} className="shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate">{current ? current.title : trn(left, "{0} task to do", "{0} tasks to do")}</span><span className="shrink-0 text-[12px] text-muted-foreground">{done}/{mine.length}</span>
        </button>
      )}
      <div className="flex items-center gap-2">
        <Button size="sm" className="rounded-full px-4" onClick={go(() => ui.write({ to: [name] }))}><MessageCircle />{tr("Write")}</Button>
        <Button size="sm" variant="outline" onClick={go(() => ui.openTask(null, { assignee: name }))}><ListPlus />{tr("Assign")}</Button>
        <Mainly a={a} className="ml-auto" />
      </div>
    </div>
  );
}

// Le geste du moment, en une icône.
export function Mainly({ a, className }: { a: Agent; className?: string }) {
  if (!isLocal(a) || inTerminal(a)) return null;
  const [Icon, label] = isActive(a) ? [Hand, tr("Interrupt")] : isPaused(a) ? [Play, tr("Wake up")] : [Moon, tr("Put to sleep")];
  return <IconAction label={label} variant="outline" className={className} onClick={() => acts.main(a)}><Icon /></IconAction>;
}
