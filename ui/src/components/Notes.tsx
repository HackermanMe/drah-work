// Notes partagées du projet : liste, lecture en markdown, édition.
import { useEffect, useState } from "react";
import { NotebookPen, Plus, Trash2 } from "lucide-react";
import { actions, useStore } from "../lib/api";
import { ago, cn } from "../lib/util";
import { Button, Empty, inputCls, run } from "./ui";
import { Markdown } from "./Markdown";

export function Notes({ focus }: { focus?: { key: string; nonce: number } | null }) {
  const notes = useStore((s) => s.notes);
  const tasks = useStore((s) => s.tasks);
  const project = useStore((s) => s.project);
  const [sel, setSel] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [key, setKey] = useState("");
  const [content, setContent] = useState("");

  useEffect(() => { setSel(null); setEditing(false); }, [project]);
  useEffect(() => { if (focus) { setSel(focus.key); setEditing(false); } }, [focus]);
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
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <aside className="flex max-h-40 shrink-0 gap-1 overflow-auto border-b border-line p-3 md:max-h-none md:w-64 md:flex-col md:border-b-0 md:border-r">
        <Button className="mb-2 shrink-0 md:w-full" onClick={startNew}><Plus size={15} />Nouvelle note</Button>
        {notes.map((n) => (
          <button key={n.key} onClick={() => { setSel(n.key); setEditing(false); }}
            className={cn("block shrink-0 rounded-lg px-2.5 py-2 text-left md:w-full", n.key === current && !editing ? "bg-accent-soft" : "hover:bg-sunken")}>
            <span className="block truncate font-mono text-[13px]">{n.key}</span>
            <span className="text-[12px] text-ink-3">v{n.v} · {n.by || "toi"} · {ago(n.updated)}</span>
          </button>
        ))}
      </aside>
      <div className="min-w-0 flex-1 overflow-y-auto px-5 py-8 sm:px-12">
        {editing ? (
          <div className="mx-auto flex max-w-3xl flex-col gap-3">
            <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="Titre (ex. contrat-api-paiement)" className={inputCls} aria-label="Titre de la note" />
            <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={18} placeholder="Markdown accepté : titres, listes, tableaux, code…"
              className={cn(inputCls, "font-mono text-[13px]")} aria-label="Contenu de la note" />
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setEditing(false)}>Annuler</Button><Button variant="primary" onClick={save}>Enregistrer</Button></div>
          </div>
        ) : note && (
          <article className="mx-auto max-w-[68ch]">
            <div className="mb-8 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line pb-4 text-[12.5px] text-ink-3">
              <span className="font-mono text-ink-2">{note.key}</span>
              <span>version {note.v}</span>
              <span>par {note.by || "toi"}, {ago(note.updated)}</span>
              {(() => { const n = tasks.filter((t) => t.contract === note.key && t.status !== "done").length;
                return n > 0 && <span>{n} carte{n > 1 ? "s" : ""} en cours l'implémente{n > 1 ? "nt" : ""}</span>; })()}
              <span className="ml-auto flex gap-1.5">
                <Button size="sm" onClick={startEdit}>Modifier</Button>
                <Button size="sm" variant="danger" onClick={() => run(actions.deleteNote(note.key))}><Trash2 size={13} />Supprimer</Button>
              </span>
            </div>
            <div className="page"><Markdown text={note.content} /></div>
          </article>
        )}
      </div>
    </div>
  );
}
