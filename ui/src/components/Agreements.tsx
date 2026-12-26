// Les accords du projet : contrats et notes que les agents respectent, avec leurs versions, et les décisions prises.
import { useEffect, useMemo, useState } from "react";
import { cn } from "cn";
import { Check, FileDiff, ListPlus, Loader2, PenLine, Plus, Scale, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { actions, useStore, type Decision, type Note, type NoteDiff } from "@/lib/api";
import { ago, dayOf, displayName, money, plain } from "@/lib/util";
import { ui, useUi } from "@/lib/ui";
import { Face } from "./Face";
import { Markdown } from "./Markdown";
import { MoreButton } from "./Menu";
import { noteItems } from "./menus";
import { useReviewerName } from "./Review";
import { confirmAction, Empty, IconAction, Key, PixelObject, run } from "./shared";
import { tr, trn } from "@/lib/i18n";

type Draft = { original: string | null; v: number; key: string; content: string; dirty: boolean };
const drafts = new Map<string, Draft>(); // hors du composant : changer de vue ne perd pas un accord en cours d'écriture
let handled = 0; // dernière demande d'ouverture traitée
const DECISIONS = "\u0000decisions"; // jamais un nom d'accord

const MODELS: [string, string, string][] = [
  [tr("API contract"), tr("api-contract"), tr("## `POST /orders`\n\nWhat the route does, in one sentence.\n\n**Receives**\n\n| Field | Type | Required |\n|---|---|---|\n| `email` | text | yes |\n\n**Answers** `201`\n\n```json\n{ \"id\": 42 }\n```\n\n**Errors**\n\n| Code | When |\n|---|---|\n| `400` | email missing |\n")],
  [tr("Conventions"), "conventions", tr("- Language of the texts: English\n- Amounts: in cents\n- Dates: ISO 8601, in UTC\n- No new dependency without approval\n")],
  [tr("Blank page"), "", ""],
];

export function Agreements() {
  const project = useStore((s) => s.project) ?? "";
  return <Of key={project} project={project} />;
}

function Of({ project }: { project: string }) {
  const notes = useStore((s) => s.notes), tasks = useStore((s) => s.tasks), ready = useStore((s) => s.ready), focus = useUi((u) => u.note);
  const [sel, setSel] = useState<string | null>(null), [draft, setDraft] = useState<Draft | null>(() => drafts.get(project) ?? null), [q, setQ] = useState(""), [since, setSince] = useState<number | null>(null);
  useEffect(() => { if (draft) drafts.set(project, draft); else drafts.delete(project); }, [project, draft]);
  const leave = async () => !draft?.dirty || confirmAction({ title: tr("Discard your changes?"), description: tr("What you wrote in this contract isn't saved."), action: tr("Discard them"), destructive: true });
  const go = async (key: string, diff: number | null = null) => { if (await leave()) { setDraft(null); setSel(key); setSince(diff); } };
  const startNew = async (key = "", content = "") => { if (await leave()) { setSel(key || null); setDraft({ original: null, v: 0, key, content, dirty: !!content }); } };
  useEffect(() => { if (focus && focus.n !== handled) { handled = focus.n; if (focus.key) go(focus.key, focus.diff ?? null); else startNew(); } }); // une fois par demande d'ouverture

  const ordered = useMemo(() => [...notes].sort((a, b) => b.updated.localeCompare(a.updated)), [notes]);
  const deciding = sel === DECISIONS, note = deciding ? undefined : notes.find((n) => n.key === sel) ?? (sel ? undefined : ordered[0]);
  const put = (p: Partial<Draft>) => setDraft((d) => d && { ...d, ...p, dirty: true }), current = draft?.original ? notes.find((n) => n.key === draft.original) : undefined;
  const save = async () => {
    if (!draft?.key.trim()) return;
    const clash = !draft.original && notes.some((n) => n.key === draft.key.trim());
    if ((clash || (current && current.v !== draft.v)) && !(await confirmAction({ title: clash ? tr("Replace the existing contract?") : tr("Replace the newer version?"), description: clash ? tr("“{0}” already exists.", draft.key.trim()) : tr("{0} published version {1} while you were writing.", current!.by ? displayName(current!.by) : tr("Someone"), current!.v), action: tr("Replace"), destructive: true }))) return;
    const r = await run(actions.saveNote(draft.key.trim(), draft.content), tr("Contract published."));
    if (r) { setSel(r.key); setDraft(null); }
  };
  const list = ordered.filter((n) => !q || `${n.key} ${n.content}`.toLowerCase().includes(q.toLowerCase())), using = note ? tasks.filter((t) => t.contract === note.key && t.status !== "done") : [], row = "block w-full rounded-[10px] px-2.5 py-1.5 text-left hover:bg-accent";
  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <aside className="flex max-h-56 shrink-0 flex-col gap-2 px-3 pt-3 md:max-h-none md:w-64 md:pb-3" aria-label={tr("List of contracts")}>
        <div className="flex gap-1.5"><label className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg bg-card px-2.5 shadow-lift focus-within:ring-2 focus-within:ring-ring"><Search size={14} className="shrink-0 text-muted-foreground" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search")} aria-label={tr("Search the contracts")} className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground" /></label>
          <IconAction label={tr("New contract")} variant="outline" onClick={() => startNew()}><Plus /></IconAction></div>
        <button onClick={() => go(DECISIONS)} aria-current={deciding && !draft ? "page" : undefined} className={cn(row, "flex shrink-0 items-center gap-2 text-[13.5px] font-medium", deciding && !draft && "bg-card shadow-lift hover:bg-card")}><Scale size={15} className="text-muted-foreground" />{tr("Decisions made")}</button>
        <ul className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-1">
          {list.map((n) => { const on = draft ? draft.original === n.key : n.key === note?.key; return (
            <li key={n.key} data-menu={`note:${n.key}`}><button onClick={() => go(n.key)} aria-current={on ? "page" : undefined} className={cn(row, on && "bg-card shadow-lift hover:bg-card")}><span className="flex items-baseline gap-2"><span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{n.key}</span><span className="shrink-0 text-[12px] text-muted-foreground">v{n.v}</span></span><span className="block truncate text-[12.5px] text-muted-foreground">{n.by ? displayName(n.by) : tr("you")}, {ago(n.updated)}</span></button></li>
          ); })}
          {!list.length && q && <li className="px-2.5 py-3 text-[13px] text-muted-foreground">{tr("Nothing matches.")}</li>}
        </ul>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto border-t bg-card px-5 py-6 sm:px-12 md:border-t-0 md:border-l">
        {draft ? (
          <form className="mx-auto flex w-full max-w-[74ch] flex-1 flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save(); }} onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && (e.key === "s" || e.key === "Enter")) { e.preventDefault(); save(); } }}>
            <input autoFocus={!draft.original} disabled={!!draft.original} value={draft.key} onChange={(e) => put({ key: e.target.value })} aria-label={tr("Name of the contract")} placeholder={tr("Name of the contract")} className="w-full bg-transparent text-[22px] font-semibold tracking-tight outline-none placeholder:text-muted-foreground" />
            {!draft.original && !draft.content && <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">{tr("Start from")}{MODELS.filter(([, , c]) => c).map(([label, key, content]) => <button key={label} type="button" onClick={() => put({ key: draft.key || key, content })} className="rounded-full border border-input px-3 py-1 font-medium text-foreground hover:bg-accent">{label}</button>)}</div>}
            <textarea autoFocus={!!draft.original} value={draft.content} onChange={(e) => put({ content: e.target.value })} aria-label={tr("Content, in Markdown")} placeholder={tr("Write in Markdown what the agents must follow.")} className="min-h-[46vh] w-full flex-1 resize-none rounded-xl bg-muted/60 p-4 font-mono text-[13px] leading-relaxed outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring" />
            <div className="flex items-center gap-2"><span className="flex-1 text-[12.5px] text-muted-foreground">{draft.original ? tr("The agents using it receive the changed lines.") : tr("Visible to the whole team.")}</span><Button type="button" variant="ghost" onClick={async () => { if (await leave()) setDraft(null); }}>{tr("Cancel")}</Button><Button type="submit" disabled={!draft.key.trim() || !draft.dirty}>{draft.original ? tr("Publish v{0}", (current?.v ?? draft.v) + 1) : tr("Publish")}<Key className="bg-primary-foreground/20 text-inherit">Ctrl S</Key></Button></div>
          </form>
        ) : deciding ? <Decisions /> : note ? (
          <article className="mx-auto w-full max-w-[74ch]" data-menu={`note:${note.key}`}>
            <header className="mb-5 flex flex-wrap items-start gap-3">
              <PixelObject name="feuille" scale={3} className="max-sm:hidden" />
              <div className="min-w-0 flex-1 basis-48"><h2 className="text-[22px] leading-tight font-semibold tracking-tight [overflow-wrap:anywhere]">{note.key}</h2>
                <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted-foreground">{tr("Version {0}, by {1}, {2}", note.v, note.by ? displayName(note.by) : tr("you"), ago(note.updated))}{using.length > 0 && <>. <button onClick={() => ui.openTask(using[0].id)} className="font-medium text-primary hover:underline">{trn(using.length, "{0} task applies it", "{0} tasks apply it")}</button></>}</p></div>
              <div className="flex items-center gap-1.5">{note.v > 1 && <Button size="sm" variant={since ? "secondary" : "ghost"} aria-pressed={!!since} onClick={() => setSince(since ? null : note.v - 1)}><FileDiff />{tr("What changed")}</Button>}<Button size="sm" variant="outline" onClick={() => setDraft({ original: note.key, v: note.v, key: note.key, content: note.content, dirty: false })}><PenLine />{tr("Edit")}</Button><MoreButton label={tr("Other actions")} items={() => noteItems(note.key).filter((x) => x === "-" || !("label" in x) || ![tr("Read it"), tr("See the changes")].includes(x.label))} /></div>
            </header>
            {note.check && <CheckResult note={note} />}
            {since ? <Changes note={note} from={since} onFrom={setSince} /> : <div className="page"><Markdown text={note.content} /></div>}
          </article>
        ) : sel ? <Empty object="feuille" title={tr("“{0}” isn't written yet", sel)} action={<Button onClick={() => startNew(sel)}><PenLine />{tr("Write it")}</Button>}>{tr("A task already refers to it. The agent in charge can write it too.")}</Empty>
          : ready && <Empty object="feuille" title={tr("No contract yet")} action={MODELS.map(([label, key, content], i) => <Button key={label} size="sm" variant={i ? "outline" : "ink"} onClick={() => startNew(key, content)}>{label}</Button>)}>{tr("Agents write down here what they agree on: routes, formats, conventions. When one changes, the others receive the difference.")}</Empty>}
      </div>
    </div>
  );
}

function Changes({ note, from, onFrom }: { note: Note; from: number; onFrom: (v: number) => void }) {
  const [d, setD] = useState<NoteDiff | null>(null);
  useEffect(() => { let on = true; actions.noteDiff(note.key, from).then((x) => on && setD(x)).catch(() => on && setD(null)); return () => { on = false; }; }, [note.key, note.v, from]);
  const lines = d?.lines ?? [], add = lines.filter((l) => l[0] === "+").length, del = lines.filter((l) => l[0] === "-").length;
  return (
    <section aria-label={tr("What changed")}>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground"><span>{tr("Since")}</span>{(d?.versions ?? []).filter((v) => v < note.v).slice(-6).map((v) => <button key={v} aria-pressed={v === from} onClick={() => onFrom(v)} className={cn("rounded-full px-2.5 py-0.5 font-medium hover:bg-accent", v === from && "bg-mine text-foreground hover:bg-mine")}>v{v}</button>)}{d && <span className="ml-auto"><span className="text-ok">{trn(add, "{0} line added", "{0} lines added")}</span>, <span className="text-destructive">{tr("{0} removed", del)}</span></span>}</div>
      <div className="overflow-hidden rounded-xl bg-muted/50 py-2 font-mono text-[12.5px] leading-[1.65]">{lines.map(([op, text], i) => <div key={i} className={cn("flex px-3 whitespace-pre-wrap [overflow-wrap:anywhere]", op === "+" && "bg-ok/14", op === "-" && "bg-destructive/12 text-muted-foreground line-through decoration-destructive/40")}><span aria-hidden="true" className="w-4 shrink-0 select-none">{op === "-" ? "−" : op}</span><span className="min-w-0">{text || " "}</span></div>)}{d && !lines.length && <p className="px-3 text-muted-foreground">{tr("No difference.")}</p>}</div>
    </section>
  );
}

function Decisions() {
  const last = useStore((s) => s.talk.raw.findLast((m) => m.type === "verdict" || (m.from === "user" && m.reply_to))?.id), [list, setList] = useState<Decision[] | null>(null);
  useEffect(() => { actions.decisions().then(setList).catch(() => setList([])); }, [last]);
  if (!list) return <p className="flex items-center gap-2 text-muted-foreground"><Loader2 size={14} className="animate-spin" />{tr("Reading…")}</p>;
  if (!list.length) return <Empty object="livres" title={tr("No decision yet")}>{tr("The team's votes and your answers to their questions are recorded here, with a link to the chat.")}</Empty>;
  let day = "";
  return (
    <div className="mx-auto w-full max-w-[74ch]">
      <h2 className="text-[22px] font-semibold tracking-tight">{tr("Decisions made")}</h2><p className="mb-4 text-[13px] text-muted-foreground">{tr("You can go back on each of them from the chat.")}</p>
      <ul>{list.map((d) => { const on = dayOf(d.ts), first = on !== day; day = on; return (
        <li key={d.id}>{first && <p className="pt-4 pb-1 text-[12.5px] font-medium text-muted-foreground first-letter:uppercase">{on}</p>}
          <button onClick={() => ui.jump(d.id)} className="flex w-full items-start gap-3 rounded-xl px-2.5 py-2 text-left hover:bg-muted"><Face name={d.from} size={28} /><span className="min-w-0 flex-1"><span className="line-clamp-2 text-[13.5px] text-muted-foreground">{plain(d.question)}</span><span className="line-clamp-3 font-medium">{plain(d.answer)}</span></span><span className="shrink-0 pt-0.5 text-[12.5px] text-muted-foreground">{d.by === "vote" ? tr("by vote") : d.by === "user" ? tr("by you") : tr("by {0}", displayName(d.by))}</span></button></li>
      ); })}</ul>
    </div>
  );
}

// Dernière vérification : ce qui, dans le code des deux côtés, ne correspond pas à l'accord.
function CheckResult({ note }: { note: Note }) {
  const c = note.check!, gaps = c.gaps || [], who = useReviewerName(c.model), [busy, setBusy] = useState(false), box = "mb-6 rounded-2xl bg-muted px-4 py-3 text-[13.5px]";
  const fix = async () => { setBusy(true); await run(actions.checkContract(note.key, true), tr("The agents involved have a task to fix it.")); setBusy(false); };
  if (c.state === "running") return <p className={cn(box, "flex items-center gap-2.5")} role="status"><Face name="relecteur" size={26} />{tr("The reviewer is comparing the contract with the services' code…")}</p>;
  if (c.state === "error") return <p className={box} role="status"><span className="font-medium text-destructive">{tr("Check failed.")}</span> {c.error}</p>;
  return (
    <section className={cn(box, "grid gap-3")} aria-label={tr("Contract check")}>
      <div><h3 className={cn("flex items-center gap-1.5 font-semibold", gaps.length ? "text-destructive" : "text-ok")}>{!gaps.length && <Check size={15} />}{gaps.length ? trn(gaps.length, "{0} mismatch with the code", "{0} mismatches with the code") : tr("The code follows this contract")}</h3>
        {c.summary && <p>{c.summary}</p>}<p className="text-[12.5px] text-muted-foreground">{c.sides?.map(displayName).join(", ")}. {who}, {ago(c.at)}{c.cost ? `, ${money(c.cost)}` : ""}</p></div>
      {gaps.length > 0 && <ul className="grid gap-3">{gaps.map((g) => <li key={g.id}><p className={cn("font-medium", g.severity === "grave" && "text-destructive")}>{g.title}</p><p className="truncate font-mono text-[12px] text-muted-foreground" title={g.file}>{g.agent && tr("{0}:", displayName(g.agent))} {g.file}{g.line ? `:${g.line}` : ""}</p><p className="text-pretty">{g.scenario}</p></li>)}</ul>}
      {gaps.length > 0 && (c.tasks ? <button onClick={() => ui.go("board")} className="w-fit font-medium text-primary hover:underline">{trn(c.tasks.length, "{0} fix task on the board", "{0} fix tasks on the board")}</button> : <Button size="sm" className="w-fit" disabled={busy} onClick={fix}><ListPlus />{tr("Have the agents fix it")}</Button>)}
    </section>
  );
}
