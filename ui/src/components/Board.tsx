// Tableau de l'équipe : colonnes, glisser-déposer, et une fiche complète pour créer ou modifier une tâche.
import { useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { FileText, KanbanSquare, Link2, Plus, RotateCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { actions, useStore, type Task, type TaskStatus } from "@/lib/api";
import { ago, displayName, isActive } from "@/lib/util";
import { Delta, isReviewing, ReviewBadge, ReviewPane } from "./Review";
import { AgentAvatar, confirmAction, Empty, Field, Pick, run, Toggle } from "./shared";

export const COLS: { id: TaskStatus; label: string; dot: string }[] = [
  { id: "todo", label: "À faire", dot: "bg-idle" }, { id: "doing", label: "En cours", dot: "bg-primary" }, { id: "review", label: "À relire", dot: "bg-signal" },
  { id: "blocked", label: "Bloqué", dot: "bg-destructive" }, { id: "done", label: "Terminé", dot: "bg-ok" },
];
export const waitingFor = (t: Task, all: Task[]) => (t.depends_on || []).map((id) => all.find((x) => x.id === id)).filter((x): x is Task => !!x && x.status !== "done");

function Card({ t, all, onOpen, onContract }: { t: Task; all: Task[]; onOpen: () => void; onContract: (k: string) => void }) {
  const agent = useStore((s) => s.hub?.agents.find((a) => a.name === t.assignee));
  const note = useStore((s) => (t.contract ? s.notes.find((n) => n.key === t.contract) : undefined));
  const [sent, setSent] = useState(false);
  const waiting = waitingFor(t, all);
  // Une tâche à traiter dont l'agent ne travaille pas : le cas qui bloque une équipe en silence.
  const stalled = !!agent && !isActive(agent) && (t.status === "doing" || (t.status === "todo" && !waiting.length));
  useEffect(() => { if (!stalled) setSent(false); }, [stalled]);
  const nudge = async () => { setSent(true); if (!(await run(actions.send({ to: [t.assignee], text: `Reprends la tâche #${t.id} « ${t.title} » là où tu en étais, puis mets-la à jour.` }), `${displayName(t.assignee)} est relancé.`))) setSent(false); };
  return (
    <article draggable onDragStart={(e) => e.dataTransfer.setData("text/task", String(t.id))}
      onClick={(e) => { if (!(e.target as HTMLElement).closest("button")) onOpen(); }}
      className="cursor-pointer rounded-lg border bg-card p-3 transition-colors hover:border-input">
      <h4 className="text-[13.5px] font-medium leading-snug [overflow-wrap:anywhere]">
        <button onClick={onOpen} className="rounded text-left hover:text-primary"><span className="mr-1.5 font-mono text-[12px] font-normal text-muted-foreground">#{t.id}</span>{t.title}</button>
      </h4>
      {t.details && <p className="mt-1 line-clamp-2 text-[12.5px] text-muted-foreground">{t.details}</p>}
      <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[12px] text-muted-foreground">
        {t.assignee && <span className="flex min-w-0 items-center gap-1.5"><AgentAvatar name={t.assignee} size={14} /><span className="truncate">{displayName(t.assignee)}</span></span>}
        {waiting.length > 0 && <span className="flex items-center gap-1" title={waiting.map((d) => `#${d.id} ${d.title}`).join("\n")}><Link2 size={12} />attend {waiting.map((d) => `#${d.id}`).join(", ")}</span>}
        {t.contract && (
          <button onClick={() => onContract(t.contract!)} title={note ? "Ouvrir le contrat" : "Contrat pas encore écrit"} className="flex max-w-full items-center gap-1 rounded hover:text-foreground">
            <FileText size={12} className="shrink-0" /><span className="truncate font-mono">{t.contract}</span>{note ? ` v${note.v}` : " à écrire"}
          </button>
        )}
        {!!t.changes?.files && (t.status === "review" || t.status === "done") && <Delta {...t.changes} />}
        <ReviewBadge t={t} />
      </div>
      {t.status === "review" && !isReviewing(t) && (
        <div className="mt-2.5 flex items-center gap-2 border-t pt-2 text-[12px] text-muted-foreground">
          <span className="flex-1">Attend ton accord</span>
          <Button size="xs" variant="outline" onClick={onOpen}>Voir</Button>
        </div>
      )}
      {stalled && (
        <div className="mt-2.5 flex items-center gap-2 border-t pt-2 text-[12px] text-muted-foreground">
          <span className="flex-1">{t.status === "doing" ? "À l'arrêt" : "Pas commencée"}</span>
          <Button size="xs" variant="outline" disabled={sent} onClick={nudge}><RotateCw />Relancer</Button>
        </div>
      )}
    </article>
  );
}

type Draft = { title: string; details: string; assignee: string; status: TaskStatus; contract: string; depends_on: number[] };
const blank: Draft = { title: "", details: "", assignee: "", status: "todo", contract: "", depends_on: [] };

export function TaskDialog({ task, assignee, open, onClose }: { task: Task | null; assignee?: string; open: boolean; onClose: () => void }) {
  const tasks = useStore((s) => s.tasks);
  const notes = useStore((s) => s.notes);
  const hub = useStore((s) => s.hub);
  const project = useStore((s) => s.project);
  const crew = (hub?.agents || []).filter((a) => (a.project || null) === project);
  const [d, setD] = useState<Draft>(blank);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("details");
  const start = useRef<Draft>(blank); // l'état à l'ouverture : on n'enregistre que ce que tu as changé, même si la tâche avance entre-temps
  useEffect(() => {
    if (!open) return;
    start.current = task ? { title: task.title, details: task.details || "", assignee: task.assignee, status: task.status, contract: task.contract || "", depends_on: task.depends_on || [] } : { ...blank, assignee: assignee ?? crew.find((a) => !a.lead)?.name ?? "" };
    setD(start.current);
    setTab(task && (task.status === "review" || task.review?.state || (task.status === "done" && task.changes?.files)) ? "changes" : "details");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rempli à l'ouverture seulement : une mise à jour de l'équipe n'écrase pas la saisie
  }, [open, task?.id, assignee]);
  const put = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  // Une tâche ne peut pas attendre une tâche qui l'attend déjà, directement ou non.
  const leadsToMe = (id: number, seen = new Set<number>()): boolean => id === task?.id || (!seen.has(id) && (seen.add(id), (tasks.find((t) => t.id === id)?.depends_on || []).some((x) => leadsToMe(x, seen))));
  const candidates = tasks.filter((t) => d.depends_on.includes(t.id) || (t.status !== "done" && !(task && leadsToMe(t.id))));
  const save = async () => {
    if (!d.title.trim() || !d.assignee) return;
    setBusy(true);
    const body = { ...d, title: d.title.trim(), contract: d.contract || null };
    const patch = task && Object.fromEntries(Object.entries(body).filter(([k, v]) => JSON.stringify(v || "") !== JSON.stringify(start.current[k as keyof Draft])));
    const ok = await run((async () => { if (task) await actions.updateTask(task.id, patch as Partial<Task>); else await actions.addTask(body.title, body.assignee, body.details, body.depends_on, body.contract); return true; })(), task ? "Tâche enregistrée." : "Tâche créée.");
    setBusy(false);
    if (ok) onClose();
  };
  const remove = async () => {
    if (!task || !(await confirmAction({ title: `Supprimer la tâche #${task.id} ?`, description: "Les tâches qui l'attendaient sont débloquées. Cette action est définitive.", action: "Supprimer la tâche", destructive: true }))) return;
    if (await run(actions.deleteTask(task.id).then(() => true), "Tâche supprimée.")) onClose();
  };
  const reading = !!task && tab === "changes", col = task && COLS.find((c) => c.id === task.status);
  const form = (
    <>
        <form id="task" className="relative -mx-1 grid min-h-0 gap-4 overflow-y-auto px-1 pb-1" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <Field label="Titre">{(id) => <Input id={id} autoFocus={!task} value={d.title} onChange={(e) => put({ title: e.target.value })} />}</Field>
          <Field label="Détails">{(id) => <Textarea id={id} rows={5} className="min-h-28 max-h-64" value={d.details} onChange={(e) => put({ details: e.target.value })} placeholder="Ce qui est attendu, les fichiers concernés, comment vérifier" />}</Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Agent">{(id) => <Pick id={id} value={d.assignee} onChange={(assignee) => put({ assignee })} placeholder="Choisir un agent" options={crew.map((a) => ({ id: a.name, label: displayName(a.name) }))} />}</Field>
            {task && <Field label="Statut">{(id) => <Pick id={id} value={d.status} onChange={(status) => put({ status: status as TaskStatus })} options={COLS} />}</Field>}
            <Field label="Contrat">{(id) => <Pick id={id} value={d.contract} onChange={(contract) => put({ contract })} options={[{ id: "", label: "Aucun" }, ...notes.map((n) => ({ id: n.key, label: `${n.key} (v${n.v})` }))]} />}</Field>
          </div>
          {candidates.length > 0 && (
            <fieldset className="grid gap-1.5">
              <legend className="mb-1.5 text-sm font-medium">Attend la fin de</legend>
              <div className="max-h-36 overflow-y-auto rounded-md border p-1">
                {candidates.map((t) => (
                  <label key={t.id} className="flex cursor-pointer items-center gap-2.5 rounded px-2 py-1.5 text-[13px] hover:bg-accent">
                    <input type="checkbox" className="size-4 accent-primary" checked={d.depends_on.includes(t.id)} onChange={(e) => put({ depends_on: e.target.checked ? [...d.depends_on, t.id] : d.depends_on.filter((x) => x !== t.id) })} />
                    <span className="font-mono text-[12px] text-muted-foreground">#{t.id}</span><span className="truncate">{t.title}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </form>
        <DialogFooter>
          {task && <Button variant="ghost" className="text-destructive hover:text-destructive sm:mr-auto" onClick={remove}><Trash2 />Supprimer</Button>}
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button type="submit" form="task" disabled={busy || !d.title.trim() || !d.assignee}>{task ? "Enregistrer" : "Créer la tâche"}</Button>
        </DialogFooter>
    </>
  );
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className={cn("flex max-h-[90dvh] flex-col", reading ? "h-[90dvh] max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-full max-sm:rounded-none max-sm:border-0 max-sm:p-4 sm:max-w-[min(1180px,calc(100vw-3rem))]" : "sm:max-w-xl")}>
        {task ? (
          <>
            <DialogHeader className="pr-6 text-left"><DialogTitle className="text-pretty leading-snug [overflow-wrap:anywhere]">{task.title}</DialogTitle>
              <DialogDescription className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><span className="font-mono">#{task.id}</span><span className="flex items-center gap-1.5"><span className={cn("size-2 rounded-full", col!.dot)} />{col!.label}</span>{task.assignee && <span className="flex items-center gap-1.5"><AgentAvatar name={task.assignee} size={14} />{displayName(task.assignee)}</span>}<span>modifiée {ago(task.updated)}</span></DialogDescription></DialogHeader>
            <Tabs value={tab} onValueChange={setTab} className="min-h-0 flex-1 gap-4">
              <TabsList><TabsTrigger value="changes">Modifications</TabsTrigger><TabsTrigger value="details">Détails</TabsTrigger></TabsList>
              <TabsContent value="changes" className="flex min-h-0 flex-col gap-4">{open && reading && <ReviewPane key={task.id} task={task} onClose={onClose} />}</TabsContent>
              <TabsContent value="details" className="flex min-h-0 flex-col gap-4">{form}</TabsContent>
            </Tabs>
          </>
        ) : <><DialogHeader><DialogTitle>Nouvelle tâche</DialogTitle><DialogDescription>L'agent choisi est prévenu dès que la tâche est prête à être traitée.</DialogDescription></DialogHeader>{form}</>}
      </DialogContent>
    </Dialog>
  );
}

export function Board({ onOpenContract }: { onOpenContract: (k: string) => void }) {
  const tasks = useStore((s) => s.tasks);
  const project = useStore((s) => s.project);
  const auto = useStore((s) => !!s.project && s.hub?.projectInfo[s.project]?.review === "auto");
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [edit, setEdit] = useState<{ open: boolean; id: number | null }>({ open: false, id: null });
  const [who, setWho] = useState("");
  useEffect(() => { setWho(""); setEdit({ open: false, id: null }); }, [project]);
  const shown = tasks.filter((t) => !who || t.assignee === who);
  const people = [...new Set(tasks.map((t) => t.assignee).filter(Boolean))].sort();
  const open = tasks.filter((t) => t.status !== "done").length;
  const drop = (id: number, status: TaskStatus) => { if (id && tasks.find((t) => t.id === id)?.status !== status) run(actions.updateTask(id, { status })); };
  const add = <Button size="sm" disabled={!project} onClick={() => setEdit({ open: true, id: null })}><Plus />Nouvelle tâche</Button>;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {tasks.length ? (
        <>
          <div className="flex shrink-0 flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
            <span className="text-[13px] text-muted-foreground">{open} ouverte{open > 1 ? "s" : ""}, {tasks.length - open} terminée{tasks.length - open > 1 ? "s" : ""}</span>
            <div className="ml-auto" title="Avant de passer en « Terminé », chaque tâche est relue. Un problème grave repart une fois à l'agent, puis tu tranches. Compte une session courte de plus par tâche."><Toggle label="Relecture automatique" checked={auto} onChange={(on) => run(actions.updateProject(project!, { review: on ? "auto" : "" }), on ? "Chaque tâche sera relue avant d'être terminée." : "Relecture à la demande.")} /></div>
            <div className="w-44"><Pick label="Filtrer par agent" value={who} onChange={setWho} options={[{ id: "", label: "Tous les agents" }, ...people.map((p) => ({ id: p, label: displayName(p) }))]} /></div>
            {add}
          </div>
          <div className="flex min-h-0 flex-1 snap-x gap-3 overflow-x-auto px-4 pb-4 sm:snap-none sm:px-6">
            {COLS.map((c) => {
              const items = shown.filter((t) => t.status === c.id);
              return (
                <section key={c.id} aria-label={c.label} onDragOver={(e) => { e.preventDefault(); setOver(c.id); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
                  onDrop={(e) => { e.preventDefault(); setOver(null); drop(Number(e.dataTransfer.getData("text/task")), c.id); }}
                  className={cn("flex w-[80vw] shrink-0 snap-center flex-col rounded-xl bg-muted/60 transition-colors sm:w-52 sm:flex-1 sm:min-w-52", over === c.id && "bg-primary/10")}>
                  <h3 className="flex items-center gap-2 px-3 py-2.5 text-[13px] font-medium"><span className={cn("size-2 rounded-full", c.dot)} />{c.label}<span className="ml-auto font-normal text-muted-foreground">{items.length}</span></h3>
                  <div className="flex min-h-16 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
                    {items.map((t) => <Card key={t.id} t={t} all={tasks} onOpen={() => setEdit({ open: true, id: t.id })} onContract={onOpenContract} />)}
                  </div>
                </section>
              );
            })}
          </div>
        </>
      ) : <Empty icon={<KanbanSquare size={24} />} title="Aucune tâche" action={add}>Le chef d'équipe découpe ton problème en tâches et les assigne. Tu peux aussi en créer toi-même.</Empty>}
      <TaskDialog open={edit.open} task={tasks.find((t) => t.id === edit.id) ?? null} onClose={() => setEdit((e) => ({ ...e, open: false }))} />
    </div>
  );
}
