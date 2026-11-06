// Kanban de l'équipe : colonnes todo → done, glisser-déposer, dépendances, ajout rapide.
import { useState } from "react";
import { KanbanSquare, Link2, Plus, Trash2 } from "lucide-react";
import { actions, useStore, type Task, type TaskStatus } from "../lib/api";
import { cn, tint } from "../lib/util";
import { Avatar, Button, Empty, inputCls, run } from "./ui";

const COLS: { id: TaskStatus; label: string; dot: string }[] = [
  { id: "todo", label: "À faire", dot: "bg-paused" },
  { id: "doing", label: "En cours", dot: "bg-busy" },
  { id: "review", label: "À relire", dot: "bg-accent" },
  { id: "blocked", label: "Bloqué", dot: "bg-alert" },
  { id: "done", label: "Terminé", dot: "bg-ok" },
];

function Card({ t, all }: { t: Task; all: Task[] }) {
  const agents = useStore((s) => s.hub?.agents || []);
  const deps = (t.depends_on || []).map((id) => all.find((x) => x.id === id)).filter((x): x is Task => !!x);
  const waiting = deps.filter((d) => d.status !== "done");
  return (
    <div draggable onDragStart={(e) => e.dataTransfer.setData("text/task", String(t.id))}
      className="group cursor-grab rounded-xl border border-line bg-panel p-3 shadow-sm transition-shadow hover:shadow-md active:cursor-grabbing">
      <div className="flex items-start gap-2">
        <span className="mt-px font-mono text-[11.5px] text-ink-3">#{t.id}</span>
        <p className="min-w-0 flex-1 text-[13.5px] font-medium leading-snug">{t.title}</p>
        <button onClick={() => run(actions.deleteTask(t.id))} aria-label="Supprimer la tâche" className="hidden text-ink-3 hover:text-alert group-hover:block"><Trash2 size={13} /></button>
      </div>
      {t.details && <p className="mt-1.5 line-clamp-3 text-[12.5px] text-ink-2">{t.details}</p>}
      <div className="mt-2.5 flex items-center gap-2 text-[12px] text-ink-3">
        {t.assignee && <span className="flex items-center gap-1.5" style={{ color: tint(t.assignee) }}><Avatar name={t.assignee} agent={agents.find((a) => a.name === t.assignee)} size={18} />{t.assignee}</span>}
        {deps.length > 0 && (
          <span className={cn("ml-auto flex items-center gap-1 rounded-full px-1.5 py-px", waiting.length ? "bg-alert-soft text-alert" : "bg-ok-soft text-ok")}
            title={deps.map((d) => `#${d.id} ${d.title}`).join("\n")}>
            <Link2 size={11} />{waiting.length ? `attend ${waiting.map((d) => `#${d.id}`).join(", ")}` : "prête"}
          </span>
        )}
      </div>
    </div>
  );
}

export function Board() {
  const tasks = useStore((s) => s.tasks);
  const hub = useStore((s) => s.hub);
  const project = useStore((s) => s.project);
  const crew = (hub?.agents || []).filter((a) => (a.project || null) === project);
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("");

  const add = async () => {
    if (!title.trim()) return;
    await run(actions.addTask(title.trim(), assignee));
    setTitle(""); setAdding(false);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-3 px-6 pb-3 pt-4">
        <h2 className="text-[15px] font-semibold">Tableau</h2>
        <span className="text-[13px] text-ink-3">{tasks.filter((t) => t.status !== "done").length} ouvertes · {tasks.filter((t) => t.status === "done").length} terminées</span>
        <Button className="ml-auto" onClick={() => setAdding((v) => !v)}><Plus size={15} />Nouvelle tâche</Button>
      </div>
      {adding && (
        <form onSubmit={(e) => { e.preventDefault(); add(); }} className="mx-6 mb-3 flex gap-2">
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titre de la tâche" className={inputCls} aria-label="Titre de la tâche" />
          <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className={cn(inputCls, "w-44")} aria-label="Assigner à">
            <option value="">Non assignée</option>
            {crew.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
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
        <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-6 pb-5">
          {COLS.map((c) => {
            const items = tasks.filter((t) => t.status === c.id);
            return (
              <section key={c.id} onDragOver={(e) => { e.preventDefault(); setOver(c.id); }} onDragLeave={() => setOver(null)}
                onDrop={(e) => { e.preventDefault(); setOver(null); const id = Number(e.dataTransfer.getData("text/task")); if (id) run(actions.updateTask(id, { status: c.id })); }}
                className={cn("flex w-[260px] min-w-[260px] flex-col rounded-2xl bg-sunken p-2 transition-colors", over === c.id && "bg-accent-soft")}>
                <h3 className="flex items-center gap-2 px-2 pb-2 pt-1 text-[13px] font-semibold">
                  <span className={cn("size-2 rounded-full", c.dot)} />{c.label}<span className="font-normal text-ink-3">{items.length}</span>
                </h3>
                <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
                  {items.map((t) => <Card key={t.id} t={t} all={tasks} />)}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
