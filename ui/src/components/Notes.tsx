// Notes et contrats partagés du projet : liste, lecture en markdown, édition protégée contre la perte.
import { useEffect, useState } from "react";
import { cn } from "cn";
import { Check, ListPlus, Loader2, NotebookPen, Pencil, Plus, ScanSearch, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { actions, useStore, type Note } from "@/lib/api";
import { ago, displayName, money, plural } from "@/lib/util";
import { confirmAction, Empty, Field, run } from "./shared";
import { Markdown } from "./Markdown";
import { useReviewerName } from "./Review";

type Draft = { original: string | null; v: number; key: string; content: string; dirty: boolean };
// Gardé hors du composant : changer de vue ne perd pas une note en cours d'écriture.
const drafts = new Map<string, Draft>();
let handled = 0; // dernière demande d'ouverture traitée

export function Notes({ focus }: { focus: { key: string; nonce: number } | null }) {
  const project = useStore((s) => s.project);
  return <NotesOf key={project ?? ""} project={project ?? ""} focus={focus} />;
}

function NotesOf({ project, focus }: { project: string; focus: { key: string; nonce: number } | null }) {
  const notes = useStore((s) => s.notes);
  const tasks = useStore((s) => s.tasks);
  const [sel, setSel] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(() => drafts.get(project) ?? null);
  const [q, setQ] = useState("");
  useEffect(() => { if (draft) drafts.set(project, draft); else drafts.delete(project); }, [project, draft]);
  const leave = async () => !draft?.dirty || confirmAction({ title: "Abandonner tes modifications ?", description: "Ce que tu as écrit dans cette note n'est pas enregistré.", action: "Abandonner", destructive: true });
  const go = async (key: string) => { if (await leave()) { setDraft(null); setSel(key); } };
  useEffect(() => { if (focus && focus.nonce !== handled) { handled = focus.nonce; go(focus.key); } }); // une fois par demande d'ouverture

  const note = notes.find((n) => n.key === sel) ?? (sel ? undefined : notes[0]);
  const startNew = async (key = "") => { if (await leave()) setDraft({ original: null, v: 0, key, content: "", dirty: false }); };
  const put = (p: Partial<Draft>) => setDraft((d) => d && { ...d, ...p, dirty: true });
  const current = draft?.original ? notes.find((n) => n.key === draft.original) : undefined;
  const save = async () => {
    if (!draft?.key.trim()) return;
    const clash = !draft.original && notes.some((n) => n.key === draft.key.trim());
    if (clash || (current && current.v !== draft.v)) {
      if (!(await confirmAction({ title: clash ? "Remplacer la note existante ?" : "Remplacer la version plus récente ?", description: clash ? `Une note « ${draft.key.trim()} » existe déjà.` : `${current!.by || "Quelqu'un"} a enregistré la version ${current!.v} pendant que tu écrivais.`, action: "Remplacer", destructive: true }))) return;
    }
    const r = await run(actions.saveNote(draft.key.trim(), draft.content), "Note enregistrée.");
    if (r) { setSel(r.key); setDraft(null); }
  };
  const remove = async (key: string) => {
    const n = tasks.filter((t) => t.contract === key && t.status !== "done").length;
    if (!(await confirmAction({ title: `Supprimer « ${key} » ?`, description: `${n ? `${n} tâche${n > 1 ? "s" : ""} en cours s'y réfère${n > 1 ? "nt" : ""}. ` : ""}La note est supprimée définitivement pour toute l'équipe.`, action: "Supprimer la note", destructive: true }))) return;
    if (await run(actions.deleteNote(key).then(() => true), "Note supprimée.")) setSel(null);
  };

  if (!notes.length && !draft) return <Empty icon={<NotebookPen size={24} />} title="Aucune note" action={<Button size="sm" onClick={() => startNew()}><Plus />Écrire une note</Button>}>Les agents y gardent leurs décisions (contrats d'API, ports, conventions) pour ne rien redemander.</Empty>;
  const list = notes.filter((n) => !q || `${n.key} ${n.content}`.toLowerCase().includes(q.toLowerCase()));
  const using = note ? tasks.filter((t) => t.contract === note.key && t.status !== "done").length : 0;
  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <aside className="flex max-h-52 shrink-0 flex-col border-b md:max-h-none md:w-64 md:border-b-0 md:border-r">
        <div className="flex gap-2 p-3">
          <label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md border border-input px-2 focus-within:border-ring"><Search size={14} className="shrink-0 text-muted-foreground" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher" aria-label="Chercher dans les notes" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground" /></label>
          <Button size="icon-sm" variant="outline" onClick={() => startNew()} aria-label="Nouvelle note" title="Nouvelle note"><Plus /></Button>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {list.map((n) => {
            const on = draft ? draft.original === n.key : n.key === note?.key;
            return (
              <li key={n.key}><button onClick={() => go(n.key)} aria-current={on || undefined} className={cn("block w-full rounded-md px-2.5 py-1.5 text-left hover:bg-accent", on && "bg-accent")}>
                <span className="block truncate font-mono text-[13px]">{n.key}</span><span className="block truncate text-[12px] text-muted-foreground">v{n.v}, {n.by || "toi"}, {ago(n.updated)}</span>
              </button></li>
            );
          })}
          {!list.length && <li className="px-2.5 py-3 text-[13px] text-muted-foreground">Aucune note trouvée.</li>}
        </ul>
      </aside>
      <div className="min-w-0 flex-1 overflow-y-auto px-4 py-5 sm:px-10 sm:py-7">
        {draft ? (
          <form className="mx-auto grid max-w-3xl gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
            <Field label="Titre" hint={draft.original ? "Le titre identifie la note : il ne change pas." : undefined}>{(id) => <Input id={id} autoFocus={!draft.original} className="font-mono" disabled={!!draft.original} value={draft.key} onChange={(e) => put({ key: e.target.value })} placeholder="contrat-api-paiement" />}</Field>
            <Field label="Contenu (markdown)">{(id) => <Textarea id={id} rows={18} className="min-h-[45vh] font-mono text-[13px]" value={draft.content} onChange={(e) => put({ content: e.target.value })}
              onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); save(); } }} />}</Field>
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={async () => { if (await leave()) setDraft(null); }}>Annuler</Button><Button type="submit" disabled={!draft.key.trim() || !draft.dirty}>Enregistrer</Button></div>
          </form>
        ) : note ? (
          <article className="mx-auto max-w-[72ch]">
            <header className="mb-6 flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1 basis-48"><h2 className="truncate font-mono text-[15px] font-medium">{note.key}</h2>
                <p className="text-[12.5px] text-muted-foreground">Version {note.v}, par {note.by || "toi"} {ago(note.updated)}{using > 0 && `. ${using} tâche${using > 1 ? "s" : ""} en cours l'implémente${using > 1 ? "nt" : ""}`}</p></div>
              {(tasks.some((t) => t.contract === note.key) || /contra[ct]t?|api/i.test(note.key)) && <Button size="sm" variant="outline" disabled={note.check?.state === "running"} title="Compare ce contrat avec le code des services qui l'utilisent" onClick={() => run(actions.checkContract(note.key))}><ScanSearch />Vérifier le code</Button>}
              <Button size="sm" variant="outline" onClick={() => setDraft({ original: note.key, v: note.v, key: note.key, content: note.content, dirty: false })}><Pencil />Modifier</Button>
              <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => remove(note.key)}><Trash2 />Supprimer</Button>
            </header>
            {note.check && <CheckResult note={note} />}
            <div className="page"><Markdown text={note.content} /></div>
          </article>
        ) : <Empty title={`« ${sel} » n'est pas encore écrite`} action={<Button size="sm" onClick={() => startNew(sel!)}><Pencil />L'écrire</Button>}>Une tâche s'y réfère déjà. L'agent chargé du contrat peut aussi la rédiger.</Empty>}
      </div>
    </div>
  );
}

// Dernière vérification du contrat : ce qui, dans le code des deux côtés, ne lui correspond pas.
function CheckResult({ note }: { note: Note }) {
  const c = note.check!, gaps = c.gaps || [], who = useReviewerName(c.model);
  const [busy, setBusy] = useState(false);
  const fix = async () => { setBusy(true); await run(actions.checkContract(note.key, true), "Les agents concernés ont une tâche de correction."); setBusy(false); };
  if (c.state === "running") return <p className="mb-6 flex items-center gap-2 rounded-lg border px-4 py-3 text-[13px] text-primary" role="status"><Loader2 size={14} className="animate-spin" />Compare le contrat avec le code des services…</p>;
  if (c.state === "error") return <p className="mb-6 rounded-lg border px-4 py-3 text-[13px]" role="status"><span className="font-medium text-destructive">Vérification impossible.</span> {c.error}</p>;
  return (
    <section className="mb-6 grid gap-3 rounded-lg border px-4 py-3 text-[13px]" aria-label="Vérification du contrat">
      <div><h3 className={cn("flex items-center gap-1.5 text-[14px] font-semibold", gaps.length ? "text-signal" : "text-ok")}>{!gaps.length && <Check size={15} />}{gaps.length ? `${plural(gaps.length, "écart")} avec le code` : "Le code respecte ce contrat"}</h3>
        {c.summary && <p>{c.summary}</p>}<p className="text-[12px] text-muted-foreground">{c.sides?.map(displayName).join(", ")}. {who}, {ago(c.at)}{c.cost ? `, ${money(c.cost)}` : ""}</p></div>
      {gaps.length > 0 && <ul className="grid gap-3">{gaps.map((g) => <li key={g.id}><p className={cn("font-medium", g.severity === "grave" && "text-destructive")}>{g.title}</p><p className="truncate font-mono text-[12px] text-muted-foreground" title={g.file}>{g.agent && displayName(g.agent)} : {g.file}{g.line ? `:${g.line}` : ""}</p><p className="text-pretty">{g.scenario}</p></li>)}</ul>}
      {gaps.length > 0 && (c.tasks ? <p className="text-muted-foreground">{plural(c.tasks.length, "tâche")} de correction dans le tableau.</p> : <Button size="sm" className="w-fit" disabled={busy} onClick={fix}><ListPlus />Faire corriger par les agents</Button>)}
    </section>
  );
}
