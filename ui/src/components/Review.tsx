// Relecture d'une tâche : ce qui a changé, les problèmes trouvés et tes remarques au même endroit, puis accepter ou renvoyer.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { Check, ChevronRight, GitCommitHorizontal, Loader2, Plus, RefreshCw, ScanSearch, Square, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { actions, useStore, type DiffFile, type Finding, type Task, type TaskDiff } from "@/lib/api";
import { ago, displayName, money } from "@/lib/util";
import { acts } from "./acts";
import { canLand } from "./Tasks";
import { everyModel, Field, modelIn, postOf, run } from "./shared";
import { tr, trn, trx } from "@/lib/i18n";

export const isReviewing = (t: Task) => t.review?.state === "queued" || t.review?.state === "running";
export const openFindings = (t: Task) => (t.review?.state === "done" ? (t.review.findings || []).filter((f) => f.open) : []);

// Résumé en un mot, partagé par les colonnes et les branches.
export function ReviewBadge({ t }: { t: Task }) {
  const n = openFindings(t).length, s = t.review?.state;
  if (isReviewing(t)) return <span className="flex items-center gap-1 text-primary"><span className="working size-1.5 rounded-full bg-primary" />{tr("Review in progress")}</span>;
  if (s === "error") return <span className="text-destructive">{tr("Review failed")}</span>;
  if (s !== "done") return null;
  return n ? <span className="font-medium text-signal-ink">{trn(n, "{0} issue", "{0} issues")}</span> : <span className="flex items-center gap-1 text-ok"><Check size={12} />{tr("Reviewed")}</span>;
}
export const Delta = ({ add, del }: { add: number; del: number }) => <span className="shrink-0 font-mono text-[12px]"><span className="text-ok">+{add}</span> <span className="text-destructive">−{del}</span></span>;

// ---------- Remarques en cours d'écriture : gardées si la fenêtre ou la page se ferme ----------
interface Remark { file: string; line: number; text: string }
interface Draft { remarks: Remark[]; comment: string }
function useDraft(id: number) {
  const key = `bridge.remarks.${id}`;
  const [draft, setDraft] = useState<Draft>(() => { try { return JSON.parse(localStorage.getItem(key) || "") as Draft; } catch { return { remarks: [], comment: "" }; } });
  useEffect(() => { try { if (draft.remarks.length || draft.comment) localStorage.setItem(key, JSON.stringify(draft)); else localStorage.removeItem(key); } catch { /* stockage indisponible */ } }, [key, draft]);
  // Effacé tout de suite : la fenêtre se ferme après l'envoi, l'effet ci-dessus n'aurait plus lieu.
  const clear = () => { try { localStorage.removeItem(key); } catch { /* stockage indisponible */ } setDraft({ remarks: [], comment: "" }); };
  return [draft, setDraft, clear] as const;
}

// ---------- Diff ----------
interface Line { kind: "+" | "-" | " " | "@"; n: number | null; text: string }
function parse(patch: string): Line[] {
  let a = 0, b = 0;
  const out: Line[] = [];
  for (const l of patch.replace(/\n$/, "").split("\n")) {
    const h = l.match(/^@@ -(\d+)\S* \+(\d+)\S* @@ ?(.*)/);
    if (h) { a = Number(h[1]); b = Number(h[2]); out.push({ kind: "@", n: null, text: h[3] }); }
    else if (l[0] === "+") out.push({ kind: "+", n: b++, text: l.slice(1) });
    else if (l[0] === "-") out.push({ kind: "-", n: a++, text: l.slice(1) });
    else if (l[0] === " ") { out.push({ kind: " ", n: b++, text: l.slice(1) }); a++; }
  }
  return out;
}
const STATUS = { added: tr("new"), deleted: tr("deleted"), renamed: tr("renamed"), modified: "" };
const anchor = (file: string, line?: number | null) => `d-${file}${line ? `-${line}` : ""}`;

const FileDiff = memo(function FileDiff({ f, findings, remarks, open, onToggle, onRemark }: { f: DiffFile; findings: Finding[]; remarks: Remark[]; open: boolean; onToggle: (path: string) => void; onRemark: (r: Remark, text: string | null) => void }) {
  const lines = useMemo(() => (open ? parse(f.patch) : []), [open, f.patch]);
  const [writing, setWriting] = useState<number | null>(null);
  return (
    <section id={anchor(f.path)} className="scroll-mt-2 rounded-xl bg-background">
      <h4 className="sticky top-0 z-10 rounded-xl bg-background">
        <button onClick={() => onToggle(f.path)} aria-expanded={open} className={cn("flex w-full items-center gap-2 rounded-[inherit] px-3 py-2 text-left hover:bg-accent", open && "rounded-b-none border-b")}>
          <ChevronRight size={14} className={cn("shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
          <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] font-normal" title={f.old ? `${f.old} → ${f.path}` : f.path}>{f.path}</span>
          {findings.length > 0 && <span className="shrink-0 text-[12px] font-medium text-signal-ink">{trn(findings.length, "{0} issue", "{0} issues")}</span>}
          <span className="shrink-0 text-[12px] font-normal text-muted-foreground">{f.generated ? tr("generated") : STATUS[f.status]}</span>
          <Delta add={f.add} del={f.del} />
        </button>
      </h4>
      {open && (f.binary ? <p className="px-3 py-3 text-[13px] text-muted-foreground">{tr("Binary file.")}</p> : !lines.length ? <p className="px-3 py-3 text-[13px] text-muted-foreground">{f.old ? tr("Renamed from {0}, same content.", f.old) : tr("No line changed.")}</p> : (
        <div className="overflow-hidden rounded-b-lg py-1 font-mono text-[12.5px] leading-[1.55]">
          {lines.map((l, i) => {
            if (l.kind === "@") return !i && !l.text ? null : <div key={i} className={cn("truncate bg-muted px-3 text-[12px] text-muted-foreground", i > 0 && "my-1")}>{l.text || "…"}</div>;
            const here = l.kind === "-" ? [] : findings.filter((x) => x.line === l.n), mine = l.kind === "-" ? undefined : remarks.find((r) => r.line === l.n);
            return (
              <div key={i} id={l.kind === "-" ? undefined : anchor(f.path, l.n)} className="scroll-mt-20">
                <div className={cn("group/line flex", l.kind === "+" && "bg-ok/10", l.kind === "-" && "bg-destructive/10")}>
                  {l.kind === "-" ? <span className="w-12 shrink-0 select-none pr-2 text-right text-muted-foreground">{l.n}</span> : (
                    <button tabIndex={-1} onClick={() => setWriting(l.n)} aria-label={tr("Comment on line {0}", l.n)} className="relative flex w-12 shrink-0 select-none items-start justify-end pr-2 text-muted-foreground hover:bg-primary hover:text-primary-foreground group-hover/line:text-foreground">
                      <Plus size={12} className="absolute left-1.5 top-1 opacity-0 group-hover/line:opacity-100" />{l.n}
                    </button>
                  )}
                  <span className={cn("w-4 shrink-0 select-none text-center", l.kind === "+" ? "text-ok" : "text-destructive")} aria-hidden="true">{l.kind === "-" ? "−" : l.kind}</span>
                  <code className="min-w-0 flex-1 whitespace-pre-wrap pr-3 [overflow-wrap:anywhere] [tab-size:2]">{l.text || " "}</code>
                </div>
                {here.map((x) => <p key={x.id} className="mx-3 my-1.5 rounded-lg bg-signal-soft px-3 py-2 font-sans text-[13px] leading-snug"><strong className="font-medium">{x.title}</strong></p>)}
                {(mine || writing === l.n) && l.kind !== "-" && (
                  <RemarkBox key={`r${l.n}`} value={mine?.text ?? ""} onSave={(text) => { onRemark({ file: f.path, line: l.n!, text: "" }, text); setWriting(null); }} onCancel={() => setWriting(null)} fresh={!mine} />
                )}
              </div>
            );
          })}
          {f.cut && <p className="px-3 py-2 font-sans text-[13px] text-muted-foreground">{tr("Very long file: read the rest in your editor.")}</p>}
        </div>
      ))}
    </section>
  );
});

function RemarkBox({ value, fresh, onSave, onCancel }: { value: string; fresh: boolean; onSave: (text: string | null) => void; onCancel: () => void }) {
  const [text, setText] = useState(value), [edit, setEdit] = useState(fresh);
  const save = () => { if (text.trim()) { onSave(text.trim()); setEdit(false); } else if (value) onSave(null); else onCancel(); };
  if (!edit) return (
    <div className="mx-3 my-1.5 flex items-start gap-2 rounded-md bg-primary/10 px-3 py-2 font-sans text-[13px] leading-snug">
      <button className="min-w-0 flex-1 whitespace-pre-wrap text-left [overflow-wrap:anywhere]" title={tr("Edit the remark")} onClick={() => setEdit(true)}>{value}</button>
      <button aria-label={tr("Remove the remark")} title={tr("Remove the remark")} className="rounded text-muted-foreground hover:text-foreground" onClick={() => onSave(null)}><X size={14} /></button>
    </div>
  );
  return (
    <div className="mx-3 my-1.5 grid gap-2 font-sans">
      <Textarea autoFocus rows={2} value={text} onChange={(e) => setText(e.target.value)} aria-label={tr("Remark on this line")} placeholder={tr("What should change here")} className="min-h-16 bg-background text-[13px]"
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } else if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); if (value) setEdit(false); else onCancel(); } }} />
      <div className="flex justify-end gap-2"><Button size="xs" variant="ghost" onClick={() => (value ? setEdit(false) : onCancel())}>{tr("Cancel")}</Button><Button size="xs" onClick={save} disabled={!text.trim() && !value}>{tr("Add the remark")}</Button></div>
    </div>
  );
}

// ---------- Panneau ----------
const CONTRACT = { respecte: [tr("respected"), "text-ok"], ecart: [tr("not respected"), "text-destructive"], incertain: [tr("can't be checked from here"), "text-muted-foreground"] } as const;
export function useReviewerName(id?: string) {
  const hub = useStore((s) => s.hub), model = id ?? postOf(hub, "review").model;
  return modelIn(everyModel(hub, false, true), model)?.label ?? model;
}

export function ReviewPane({ task: t, parts, onClose }: { task: Task; parts: ReactNode; onClose: () => void }) {
  const [diff, setDiff] = useState<TaskDiff | null>(null);
  const [draft, setDraft, clearDraft] = useDraft(t.id);
  const [off, setOff] = useState<Set<number>>(new Set()); // problèmes décochés
  const [toggled, setToggled] = useState<Map<string, boolean>>(new Map());
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const load = useCallback(() => actions.diff(t.id).then(setDiff, (e: Error) => setDiff({ error: e.message })), [t.id]);
  useEffect(() => { load(); }, [load, t.updated]);

  const r = t.review, reviewing = isReviewing(t), findings = (r?.state === "done" && r.findings) || [], open = findings.filter((f) => f.open), verdict = r?.contract ? CONTRACT[r.contract] : undefined;
  const picked = open.filter((f) => !off.has(f.id)), who = useReviewerName(r?.model), next = useReviewerName();
  const files = useMemo(() => diff?.files ?? [], [diff]);
  const shownByDefault = (f: DiffFile) => !f.generated && f.add + f.del < 500 && files.length <= 40;
  const isOpen = (f: DiffFile) => toggled.get(f.path) ?? shownByDefault(f);
  const toggle = useCallback((path: string) => setToggled((m) => { const f = files.find((x) => x.path === path); return f ? new Map(m).set(path, !(m.get(path) ?? shownByDefault(f))) : m; }), [files]); // eslint-disable-line react-hooks/exhaustive-deps
  const remark = useCallback((r: Remark, text: string | null) => setDraft((d) => ({ ...d, remarks: [...d.remarks.filter((x) => !(x.file === r.file && x.line === r.line)), ...(text ? [{ ...r, text }] : [])] })), [setDraft]);
  const goTo = (file: string, line: number | null) => {
    setToggled((m) => new Map(m).set(file, true));
    requestAnimationFrame(() => requestAnimationFrame(() => (document.getElementById(anchor(file, line)) ?? document.getElementById(anchor(file)))?.scrollIntoView({ block: line ? "center" : "start" })));
  };
  const act = async (p: Promise<unknown>, ok?: string, close = false) => { setBusy(true); const done = await run(p.then(() => true), ok); setBusy(false); if (done && close) onClose(); return done; };
  const count = picked.length + draft.remarks.length + (draft.comment.trim() ? 1 : 0);
  const back = async () => { if (await act(actions.sendBack(t.id, { findings: picked.map((f) => f.id), remarks: draft.remarks, comment: draft.comment }), tr("Sent back to {0}.", displayName(t.assignee)), true)) clearDraft(); };
  const again = r?.state === "done" && open.length > 0;

  if (diff?.error) return <><p className="rounded-xl bg-muted px-4 py-10 text-center text-pretty text-muted-foreground">{diff.error}</p><DialogFooter><Button variant="ghost" onClick={onClose}>{tr("Close")}</Button></DialogFooter></>;
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto md:flex-row md:overflow-visible">
        <aside className="grid shrink-0 grid-cols-[minmax(0,1fr)] content-start gap-4 md:w-72 md:overflow-y-auto md:pr-1" aria-label={tr("Review details")}>
          <div className="grid gap-1.5 text-[13px]" aria-live="polite">
            {reviewing ? <p className="flex items-center gap-2 font-medium text-primary"><Loader2 size={14} className="animate-spin" />{r!.state === "queued" ? tr("Review pending…") : r!.round > 1 ? tr("Checking the fixes…") : tr("Reviewing…")}</p>
              : r?.state === "done" ? <>
                <h3 className={cn("text-[15px] font-semibold", !open.length && "text-ok")}>{open.length ? trn(open.length, "{0} issue to look at", "{0} issues to look at") : findings.length ? tr("Everything is fixed") : tr("Nothing to report")}</h3>
                {r.summary && <p>{r.summary}</p>}
                {verdict && <p>{trx("Contract {0} {1}", <span className="font-medium">{t.contract}</span>, <span className={verdict[1]}>{verdict[0]}</span>)}</p>}
                <p className="text-[12px] text-muted-foreground">{who}, {ago(r.at!)}{r.cost ? `, ${money(r.cost)}` : ""}{diff?.stale && tr(". The code has changed since.")}</p>
              </> : r?.state === "error" ? <><h3 className="text-[15px] font-semibold text-destructive">{tr("Review failed")}</h3><p>{r.error}</p></>
              : <><h3 className="text-[15px] font-semibold">{tr("Not reviewed yet")}</h3><p className="text-muted-foreground">{tr(t.contract ? "{0} can look for what breaks and check the contract. It only reads, and reports 5 issues at most." : "{0} can look for what breaks. It only reads, and reports 5 issues at most.", next)}</p></>}
            {t.comment && <p className="mt-1 whitespace-pre-line rounded-md bg-muted px-3 py-2"><span className="font-medium">{tr("{0}:", displayName(t.assignee))}</span> {t.comment}</p>}
          </div>
          {parts}
          {findings.length > 0 && !reviewing && (
            <ul className="grid gap-3">
              {findings.map((f) => (
                <li key={f.id} className={cn("flex items-start gap-2.5 text-[13px]", !f.open && "text-muted-foreground")}>
                  {f.open ? <input type="checkbox" checked={!off.has(f.id)} aria-label={tr("Send back: {0}", f.title)} className="mt-0.5 size-4 shrink-0 accent-primary" onChange={(e) => setOff((s) => { const n = new Set(s); if (e.target.checked) n.delete(f.id); else n.add(f.id); return n; })} />
                    : f.dismissed ? <X size={16} className="mt-0.5 shrink-0" aria-label={tr("Dismissed")} /> : <Check size={16} className="mt-0.5 shrink-0 text-ok" aria-label={tr("Fixed")} />}
                  <div className="min-w-0">
                    <p className={cn("font-medium", f.open && f.severity === "grave" && "text-destructive")}>{f.title}</p>
                    {f.file && <button onClick={() => goTo(f.file, f.line)} className="max-w-full truncate rounded font-mono text-[12px] text-primary underline-offset-2 hover:underline" title={f.file}>{f.file.split("/").slice(-2).join("/")}{f.line ? `:${f.line}` : ""}</button>}
                    <p className="mt-0.5 text-pretty">{f.open ? f.scenario : f.dismissed ? tr("Dismissed by you.") : f.why}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <Field label={tr("Your remark")} hint={tr("To point at a line, click its number.")}>{(id) => <Textarea id={id} rows={3} className="min-h-20 max-h-48 text-[13px]" value={draft.comment} onChange={(e) => setDraft((d) => ({ ...d, comment: e.target.value }))} placeholder={tr("What the agent should look at again")} />}</Field>
        </aside>
        <div ref={box} className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-3 md:min-h-0 md:flex-1 md:overflow-y-auto md:pr-1">
          {diff && (
            <div className="flex items-center gap-3 text-[13px] text-muted-foreground">
              <span>{trn(files.length, "{0} file", "{0} files")}</span>{files.length > 0 && <Delta {...diff.total!} />}
              <span className="min-w-0 flex-1 truncate">{diff.since === "task" ? tr("since the task started") : tr("uncommitted, start of the task unknown")}</span>
              {t.status !== "done" && <Button size="xs" variant="ghost" onClick={load}><RefreshCw />{tr("Refresh")}</Button>}
            </div>
          )}
          {!diff ? <p className="flex items-center gap-2 py-10 text-[13px] text-muted-foreground"><Loader2 size={14} className="animate-spin" />{tr("Reading the changes…")}</p>
            : files.length ? files.map((f) => <FileDiff key={f.path} f={f} open={isOpen(f)} onToggle={toggle} findings={open.filter((x) => x.file === f.path)} remarks={draft.remarks.filter((x) => x.file === f.path)} onRemark={remark} />)
            : <p className="rounded-xl bg-muted px-4 py-10 text-center text-muted-foreground">{t.status === "todo" ? tr("The task hasn't started.") : tr("No file changed yet.")}</p>}
        </div>
      </div>
      <DialogFooter>
        <div className="flex sm:mr-auto">
          {reviewing ? <Button variant="outline" className="flex-1" disabled={busy} onClick={() => act(actions.stopReview(t.id))}><Square />{tr("Stop the review")}</Button>
            : <Button variant="outline" className="flex-1 max-sm:disabled:hidden" disabled={busy || !files.length || (r?.state === "done" && !diff?.stale)} title={r?.state === "done" && !diff?.stale ? tr("Nothing has changed since the last review") : tr("Reviewer: {0}", next)} onClick={() => act(actions.review(t.id))}><ScanSearch />{again ? tr("Check the fixes") : r?.state === "done" ? tr("Review again") : tr("Review")}</Button>}
        </div>
        <Button variant={count ? "default" : "outline"} disabled={busy || reviewing || !count} title={count ? undefined : tr("Tick an issue or write a remark")} onClick={back}><Undo2 />{tr("Send back to the agent")}{count ? ` (${count})` : ""}</Button>
        {canLand(t) && <Button variant={count ? "outline" : "default"} disabled={busy} title={tr("A commit with this task's changes alone. Your files don't move.")} onClick={async () => { setBusy(true); await acts.land(t); setBusy(false); }}><GitCommitHorizontal />{tr("Commit to my branch")}</Button>}
        {t.status !== "done" && <Button variant={count ? "outline" : "default"} disabled={busy || t.status === "todo"} onClick={() => act(actions.updateTask(t.id, { status: "done" }), tr("Task accepted."), true)}><Check />{tr("Accept")}</Button>}
      </DialogFooter>
    </>
  );
}
