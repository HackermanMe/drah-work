// Notes partagées du projet : liste, lecture en markdown, édition.
import { useEffect, useState } from "react";
import { NotebookPen, Plus, Trash2 } from "lucide-react";
import { actions, useStore } from "../lib/api";
import { ago, cn } from "../lib/util";
import { Button, Empty, inputCls, run } from "./ui";
import { Markdown } from "./Markdown";

export function Notes() {
  const notes = useStore((s) => s.notes);
  const project = useStore((s) => s.project);
  const [sel, setSel] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [key, setKey] = useState("");
  const [content, setContent] = useState("");

  useEffect(() => { setSel(null); setEditing(false); }, [project]);
  const note = notes.find((n) => n.key === sel) ?? (editing ? undefined : notes[0]);
  const current = note?.key ?? null;

  const startNew = () => { setSel(null); setKey(""); setContent(""); setEditing(true); };
  const startEdit = () => { if (!note) return; setKey(note.key); setContent(note.content); setEditing(true); };
  const save = async () => {
    if (!key.trim()) return;
    const r = await run(actions.saveNote(key.trim(), content), "Note enregistrée.");
    if (r) { setSel(r.key); setEditing(false); }
  };

  if (!notes.length && !editing) {
    return (
      <div className="flex flex-1 items-center">
        <Empty icon={<NotebookPen size={20} />} title="Pas encore de note" action={<Button variant="primary" onClick={startNew}><Plus size={15} />Écrire une note</Button>}>
          Les agents y gardent leurs décisions (contrats d'API, ports, conventions) pour ne rien redemander.
        </Empty>
      </div>
    );
  }
  return (
    <div className="flex min-h-0 flex-1">
      <aside className="w-60 shrink-0 overflow-y-auto border-r border-line p-3">
        <Button className="mb-2 w-full" onClick={startNew}><Plus size={15} />Nouvelle note</Button>
        {notes.map((n) => (
          <button key={n.key} onClick={() => { setSel(n.key); setEditing(false); }}
            className={cn("mb-0.5 block w-full rounded-lg px-2.5 py-2 text-left", n.key === current && !editing ? "bg-accent-soft" : "hover:bg-sunken")}>
            <span className="block truncate text-[13.5px] font-medium">{n.key}</span>
            <span className="text-[12px] text-ink-3">{n.by || "toi"} · {ago(n.updated)}</span>
          </button>
        ))}
      </aside>
      <div className="min-w-0 flex-1 overflow-y-auto px-8 py-6">
        {editing ? (
          <div className="mx-auto flex max-w-3xl flex-col gap-3">
            <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="Titre (ex. contrat-api-paiement)" className={inputCls} aria-label="Titre de la note" />
            <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={18} placeholder="Markdown accepté : titres, listes, tableaux, code…"
              className={cn(inputCls, "font-mono text-[13px]")} aria-label="Contenu de la note" />
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setEditing(false)}>Annuler</Button><Button variant="primary" onClick={save}>Enregistrer</Button></div>
          </div>
        ) : note && (
          <article className="mx-auto max-w-3xl">
            <div className="mb-4 flex items-center gap-2">
              <h2 className="flex-1 text-[20px] font-semibold tracking-tight">{note.key}</h2>
              <Button size="sm" onClick={startEdit}>Modifier</Button>
              <Button size="sm" variant="danger" onClick={() => run(actions.deleteNote(note.key))}><Trash2 size={13} />Supprimer</Button>
            </div>
            <Markdown text={note.content} />
          </article>
        )}
      </div>
    </div>
  );
}
