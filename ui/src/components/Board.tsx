// Kanban de l'équipe : colonnes todo → done, glisser-déposer, dépendances, ajout rapide.
import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, KanbanSquare, Link2, Plus, Trash2 } from "lucide-react";
import { actions, useStore, type Task, type TaskStatus } from "../lib/api";
import { cn, tint } from "../lib/util";
import { Avatar, Button, Empty, inputCls, run } from "./ui";

const COLS: { id: TaskStatus; label: string; dot: string }[] = [
  { id: "todo", label: "À faire", dot: "bg-paused" },
  { id: "doing", label: "En cours", dot: "bg-busy" },
  { id: "review", label: "À relire", dot: "bg-link" },
  { id: "blocked", label: "Bloqué", dot: "bg-alert" },
  { id: "done", label: "Terminé", dot: "bg-ok" },
];

// Badge contrat : la clé et la version du contrat que la carte implémente ; ouvre la note.
function ContractBadge({ k, onOpen }: { k: string; onOpen: (k: string) => void }) {
  const note = useStore((s) => s.notes.find((n) => n.key === k));
  return (
    <button onClick={() => onOpen(k)} title={note ? `Contrat ${k}, version ${note.v} : ouvrir` : `Contrat ${k} : pas encore écrit`}
      className={cn("inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-px font-mono text-[11.5px] transition-colors",
        note ? "border-line text-ink-2 hover:border-line-strong hover:text-ink" : "border-dashed border-line-strong text-ink-3")}>
      <FileText size={11} className="shrink-0" /><span className="truncate">{k}</span>{note ? <span className="text-ink-3">v{note.v}</span> : <span>à écrire</span>}
    </button>
  );
}

function Card({ t, all, onOpenContract }: { t: Task; all: Task[]; onOpenContract: (k: string) => void }) {
  const agents = useStore((s) => s.hub?.agents || []);
  const deps = (t.depends_on || []).map((id) => all.find((x) => x.id === id)).filter((x): x is Task => !!x);
  const waiting = deps.filter((d) => d.status !== "done");
  return (
    <div draggable onDragStart={(e) => e.dataTransfer.setData("text/task", String(t.id))}
      className="group cursor-grab rounded-xl border border-line bg-raised p-3.5 transition-colors hover:border-line-strong active:cursor-grabbing">
      <div className="flex items-start gap-2">
        <span className="mt-px font-mono text-[11.5px] text-ink-3">#{t.id}</span>
        <p className="min-w-0 flex-1 text-[13.5px] font-medium leading-snug">{t.title}</p>
        <button onClick={() => run(actions.deleteTask(t.id))} aria-label="Supprimer la tâche" className="text-ink-3 opacity-0 transition-opacity hover:text-alert focus-visible:opacity-100 group-hover:opacity-100"><Trash2 size={13} /></button>
      </div>
      {t.contract && <div className="mt-2"><ContractBadge k={t.contract} onOpen={onOpenContract} /></div>}
      {t.details && <p className="mt-1.5 line-clamp-3 text-[12.5px] text-ink-2">{t.details}</p>}
      <div className="mt-2.5 flex items-center gap-2 text-[12px] text-ink-3">
        {t.assignee && <span className="flex items-center gap-1.5" style={{ color: tint(t.assignee) }}><Avatar name={t.assignee} agent={agents.find((a) => a.name === t.assignee)} size={18} />{t.assignee}</span>}
        {deps.length > 0 && (
          <span className={cn("ml-auto flex items-center gap-1 rounded-full px-1.5 py-px", waiting.length ? "bg-sunken text-ink-2" : "bg-ok-soft text-ok")}
            title={deps.map((d) => `#${d.id} ${d.title}`).join("\n")}>
            <Link2 size={11} />{waiting.length ? `attend ${waiting.map((d) => `#${d.id}`).join(", ")}` : "prête"}
          </span>
        )}
      </div>
    </div>
  );
}

export function Board({ onOpenContract }: { onOpenContract: (k: string) => void }) {
  const tasks = useStore((s) => s.tasks);
  const notes = useStore((s) => s.notes);
  const hub = useStore((s) => s.hub);
  const project = useStore((s) => s.project);
  const crew = (hub?.agents || []).filter((a) => (a.project || null) === project);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const measure = useCallback(() => { const el = strip.current; setMore(!!el && el.scrollLeft + el.clientWidth < el.scrollWidth - 8); }, []);
  useEffect(() => { measure(); window.addEventListener("resize", measure); return () => window.removeEventListener("resize", measure); }, [measure, tasks.length]);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("");
  const [contract, setContract] = useState("");

  const add = async () => {
    if (!title.trim()) return;
    await run(actions.addTask(title.trim(), assignee, "", [], contract || null));
    setTitle(""); setAdding(false);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 pb-3 pt-5 sm:px-8">
        <h2 className="text-[15px] font-semibold">Tableau</h2>
        <span className="text-[13px] text-ink-3">{tasks.filter((t) => t.status !== "done").length} ouvertes · {tasks.filter((t) => t.status === "done").length} terminées</span>
        <Button className="ml-auto" onClick={() => setAdding((v) => !v)}><Plus size={15} />Nouvelle tâche</Button>
      </div>
      {adding && (
        <form onSubmit={(e) => { e.preventDefault(); add(); }} className="mx-4 mb-4 flex flex-wrap gap-2 sm:mx-8 sm:flex-nowrap">
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titre de la tâche" className={inputCls} aria-label="Titre de la tâche" />
          <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className={cn(inputCls, "w-44")} aria-label="Assigner à">
            <option value="">Non assignée</option>
            {crew.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
          </select>
          <select value={contract} onChange={(e) => setContract(e.target.value)} className={cn(inputCls, "w-44")} aria-label="Contrat implémenté">
            <option value="">Sans contrat</option>
            {notes.map((n) => <option key={n.key} value={n.key}>{n.key} · v{n.v}</option>)}
          </select>
          <Button variant="primary" type="submit">Ajouter</Button>
        </form>
      )}
      {!tasks.length && !adding ? (
        <div className="flex flex-1 items-center">
          <Empty icon={<KanbanSquare size={20} />} title="Aucune tâche pour l'instant">
            Le chef d'équipe découpe ton problème en tâches et les assigne. Tu peux aussi en ajouter une toi-même.
          </Empty>
        </div>
      ) : (
        <div ref={strip} onScroll={measure} style={more ? { maskImage: "linear-gradient(to right, #000 calc(100% - 56px), transparent)" } : undefined}
          className="flex min-h-0 flex-1 snap-x snap-mandatory scroll-px-4 gap-5 overflow-x-auto px-4 pb-6 sm:scroll-px-8 sm:px-8">
          {COLS.map((c) => {
            const items = tasks.filter((t) => t.status === c.id);
            return (
              <section key={c.id} onDragOver={(e) => { e.preventDefault(); setOver(c.id); }} onDragLeave={() => setOver(null)}
                onDrop={(e) => { e.preventDefault(); setOver(null); const id = Number(e.dataTransfer.getData("text/task")); if (id) run(actions.updateTask(id, { status: c.id })); }}
                className={cn("flex w-[80vw] min-w-[80vw] snap-start flex-col rounded-xl transition-colors sm:w-[248px] sm:min-w-[232px] sm:flex-1", over === c.id && "bg-sunken")}>
                <h3 className="flex items-center gap-2 border-b border-line px-1 pb-2.5 pt-1 text-[13px] font-medium text-ink-2">
                  <span className={cn("size-2 rounded-full", c.dot)} />{c.label}<span className="font-normal text-ink-3">{items.length}</span>
                </h3>
                <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pt-3">
                  {items.map((t) => <Card key={t.id} t={t} all={tasks} onOpenContract={onOpenContract} />)}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
