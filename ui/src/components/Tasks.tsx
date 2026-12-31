// Les tâches de l'équipe : un tableau où l'on ajoute, glisse et relance d'un geste, et une fiche par tâche.
import { Files } from "./Files";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { cn } from "cn";
import { Check, ChevronDown, CircleCheck, CircleX, FileText, Gauge, GitBranch, GitCommitHorizontal, Hourglass, Link2, ListTree, Maximize2, Plus, RotateCw, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { actions, useAgent, useCrew, useStore, type Spent, type Task, type TaskStatus } from "@/lib/api";
import { ago, displayName, doing, isActive, lasting, listOf, money, tokens, tagged } from "@/lib/util";
import { ui, useUi } from "@/lib/ui";
import { acts } from "./acts";
import { Branches } from "./Branches";
import { Face } from "./Face";
import { MoreButton, openMenuAt, type Item } from "./Menu";
import { taskItems } from "./menus";
import { Delta, isReviewing, ReviewBadge, ReviewPane } from "./Review";
import { Choose, copy, Empty, IconAction, Key, run, Tip, Toggle } from "./shared";
import { tr, trn } from "@/lib/i18n";

export const COLS: { id: TaskStatus; label: string; dot: string }[] = [
  { id: "todo", label: tr("To do"), dot: "bg-idle" }, { id: "doing", label: tr("In progress"), dot: "bg-primary" }, { id: "blocked", label: tr("Blocked"), dot: "bg-destructive" },
  { id: "review", label: tr("To approve"), dot: "bg-signal" }, { id: "done", label: tr("Done"), dot: "bg-ok" },
];
const labelOf = (s: TaskStatus) => COLS.find((c) => c.id === s)!.label;
export const waitingFor = (t: Task, all: Task[]) => (t.depends_on || []).map((id) => all.find((x) => x.id === id)).filter((x): x is Task => !!x && x.status !== "done");
// Les parts d'une tâche, avec l'accord de l'architecte avant elles et la vérification du testeur après.
export const wholeOf = (t: Task) => t.plan_of ?? t.part_of ?? t.check_of;
export const partsOf = (id: number, all: Task[]) => { const rank = (t: Task) => (t.plan_of ? 0 : t.check_of ? 2 : 1); return all.filter((x) => wholeOf(x) === id).sort((a, b) => rank(a) - rank(b)); };
export const team = (t: Pick<Task, "assignee" | "with">) => [t.assignee, ...(t.with || [])].filter(Boolean);
// Finie, dans un dépôt de cette machine, et pas encore commitée chez l'utilisateur. Une part se commite avec sa tâche.
export const canLand = (t: Task) => t.status === "done" && !t.landed && !t.waits && !wholeOf(t) && !!t.end?.top && !!(t.changes?.files || t.with?.length);

function Card({ t, all }: { t: Task; all: Task[] }) {
  const agent = useAgent(t.assignee), version = useStore((s) => (t.contract ? s.notes.find((n) => n.key === t.contract)?.v ?? 0 : 0)), [sent, setSent] = useState(false);
  const waiting = waitingFor(t, all), parts = partsOf(t.id, all), left = parts.filter((p) => p.status !== "done").length, whole = all.find((x) => x.id === wholeOf(t)), people = team(t), working = !!agent && isActive(agent);
  // À traiter, mais son agent ne travaille pas : le cas qui bloque une équipe en silence.
  const stalled = !!agent && !working && !left && (t.status === "doing" || (t.status === "todo" && !waiting.length)), foot = "mt-2 flex items-center gap-2 text-[12.5px] text-muted-foreground";
  useEffect(() => { if (!stalled) setSent(false); }, [stalled]);
  return (
    <article draggable data-menu={`task:${t.id}`} onDragStart={(e) => { e.dataTransfer.setData("text/task", String(t.id)); e.dataTransfer.effectAllowed = "move"; }} onClick={(e) => { if (!(e.target as HTMLElement).closest("button")) ui.openTask(t.id); }}
      className="arrive group cursor-pointer rounded-xl bg-card p-2.5 shadow-lift ring-1 ring-transparent transition-shadow hover:ring-input">
      <div className="flex items-start gap-2"><h4 className="min-w-0 flex-1 text-[13.5px] leading-snug font-medium [overflow-wrap:anywhere]"><button onClick={() => ui.openTask(t.id)} className="rounded text-left">{t.title}</button></h4>
        <MoreButton label={tr("Actions for the task")} items={() => taskItems(t.id)} className="-mt-1 -mr-1 size-6 text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100" /></div>
      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-muted-foreground">
        {people.length > 0 && <Tip label={people.length > 1 ? tr("Led by {0}, with {1}", displayName(people[0]), listOf(people.slice(1).map(displayName))) : tr("Assigned to {0}", displayName(t.assignee))} side="bottom"><span className="flex">{people.map((p, i) => <Face key={p} name={p} size={20} className={cn(i > 0 && "-ml-1.5 ring-2 ring-card")} />)}</span></Tip>}
        {parts.length > 0 && <span className="flex items-center gap-1" title={parts.map((p) => `${displayName(p.assignee)}: ${p.title}`).join("\n")}><ListTree size={12} className="shrink-0" />{tr("{0} of {1} parts done", parts.length - left, parts.length)}</span>}
        {whole && <span className="flex min-w-0 items-center gap-1" title={whole.title}><ListTree size={12} className="shrink-0" /><span className="truncate">{tr("part of “{0}”", whole.title)}</span></span>}
        {waiting.length > 0 && <span className="flex min-w-0 items-center gap-1" title={waiting.map((d) => d.title).join("\n")}><Link2 size={12} className="shrink-0" /><span className="truncate">{waiting.length > 1 ? trn(waiting.length, "waiting for {0} task", "waiting for {0} tasks") : tr("waiting for “{0}”", waiting[0].title)}</span></span>}
        {t.contract && <button onClick={() => ui.openNote(t.contract!)} title={version ? tr("Read the contract") : tr("Contract not written yet")} className="hit flex max-w-full items-center gap-1 rounded hover:text-foreground"><FileText size={12} className="shrink-0" /><span className="truncate">{t.contract}{version ? ` v${version}` : tr(", to be written")}</span></button>}
        {!!t.changes?.files && t.status !== "doing" && <Delta {...t.changes} />}<ReviewBadge t={t} />
      </div>
      {t.waits && <p className="mt-1.5 flex items-center gap-1.5 text-[12.5px] text-muted-foreground" title={t.waits.files.join("\n")}><Hourglass size={12} className="shrink-0" /><span className="truncate">{tr("{0} is changing the same lines", listOf(t.waits.by.map(displayName)))}</span></p>}
      {t.status === "doing" && working && <p className="mt-1.5 flex items-center gap-1.5 text-[12.5px] text-primary"><i className="working size-1.5 shrink-0 rounded-full bg-primary" /><span className="truncate">{doing(agent).text}</span></p>}
      {t.status === "review" && t.check?.on ? <div className={foot}><Face name={t.check.who} size={16} /><span className="flex-1 truncate">{left ? tr("{0} found problems", displayName(t.check.who)) : tr("{0} is checking the whole", displayName(t.check.who))}</span></div>
        : t.status === "review" && !isReviewing(t) ? <div className={foot}><span className="flex-1 text-signal-ink">{tr("Waiting for your go-ahead")}</span><Button size="xs" variant="signal" onClick={() => ui.openTask(t.id)}>{tr("Take a look")}</Button></div>
        : stalled && <div className={foot}><span className="flex-1">{t.status === "doing" ? tr("Stalled") : tr("Not started")}</span><Button size="xs" variant="outline" disabled={sent} onClick={() => { setSent(true); acts.nudge(t); }}><RotateCw />{tr("Nudge")}</Button></div>}
    </article>
  );
}

// Qui s'en occupe : on cherche, on coche, un seul ou plusieurs. Le premier coché pilote ; un clic donne ce rôle à un autre.
function WhoPick({ value, onChange, children, open, onOpenChange }: { value: string[]; onChange: (names: string[]) => void; children: ReactNode; open?: boolean; onOpenChange?: (v: boolean) => void }) {
  const crew = useCrew(), flip = (n: string) => onChange(value.includes(n) ? value.filter((x) => x !== n) : [...value, n]);
  return (
    <Popover open={open} onOpenChange={onOpenChange} modal>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0"><Command>
        {crew.length > 6 && <CommandInput placeholder={tr("Find an agent")} />}
        <CommandList className="max-h-72" aria-multiselectable="true"><CommandEmpty>{tr("Nobody by that name on this floor.")}</CommandEmpty>
          <CommandGroup>{crew.map((a) => { const on = value.includes(a.name); return (
            <CommandItem key={a.name} value={a.name} keywords={[displayName(a.name), a.role ?? "", a.lead ? tr("team lead") : ""]} onSelect={() => flip(a.name)} aria-checked={on}>
              <span className={cn("grid size-4.5 shrink-0 place-items-center rounded-[5px] border border-input", on && "border-primary bg-primary")}>{on && <Check className="size-3.5! text-primary-foreground!" />}</span>
              <Face name={a.name} size={24} /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{displayName(a.name)}</span>{(a.lead || a.role) && <span className="block truncate text-[12px] text-muted-foreground">{a.lead ? tr("team lead") : a.role}</span>}</span>
              {on && value.length > 1 && (value[0] === a.name ? <span className="shrink-0 px-1.5 text-[12px] font-medium text-primary">{tr("leads")}</span> : <button type="button" tabIndex={-1} className="shrink-0 rounded-md px-1.5 py-0.5 text-[12px] text-muted-foreground hover:bg-background hover:text-foreground" onClick={(e) => { e.stopPropagation(); onChange([a.name, ...value.filter((x) => x !== a.name)]); }}>{tr("Let it lead")}</button>)}
            </CommandItem>
          ); })}</CommandGroup>
        </CommandList></Command></PopoverContent>
    </Popover>
  );
}

// Ajout éclair : un titre, Entrée, et la tâche part. « @web Corriger le menu » choisit l'agent ; « @web @api … » les met à deux dessus, le premier pilote.
function QuickAdd() {
  const crew = useCrew(), [title, setTitle] = useState(""), [who, setWho] = useState<string[]>([]);
  const cited = [...new Set([...title.matchAll(/(?:^|\s)@([\p{L}\p{N}-]+)/gu)].map((m) => tagged(m[1], crew)).filter((n) => n !== undefined))], chosen = who.filter((n) => crew.some((a) => a.name === n)), usual = crew.find((a) => !a.lead) ?? crew[0], [assignee, ...helpers] = cited.length ? cited : chosen.length ? chosen : usual ? [usual.name] : [];
  if (!assignee) return null;
  const clean = title.replace(/(^|\s)@([\p{L}\p{N}-]+)/gu, (all, _, n) => (tagged(n, crew) ? "" : all)).trim();
  const submit = (e: FormEvent) => { e.preventDefault(); if (!clean) return; setTitle(""); setWho([assignee, ...helpers]); run(actions.addTask({ title: clean, assignee, with: helpers }).then(() => true)).then((ok) => { if (!ok) setTitle(title); }); };
  return (
    <form onSubmit={submit} className="flex items-center gap-1 rounded-xl border border-dashed border-input py-1 pr-1 pl-1.5 focus-within:border-solid focus-within:border-ring focus-within:bg-card">
      <WhoPick value={cited.length ? cited : chosen} onChange={(names) => { setWho(names); if (cited.length) setTitle(clean); }}><button type="button" aria-label={tr("For {0}. Change", listOf([assignee, ...helpers].map(displayName)))} title={tr("For {0}. Change", listOf([assignee, ...helpers].map(displayName)))} className="hit flex shrink-0 rounded-[29%]">{[assignee, ...helpers].map((n, i) => <Face key={n} name={n} size={22} className={cn(i > 0 && "-ml-1.5")} />)}</button></WhoPick>
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={tr("Add a task")} title={tr("Write @name to choose the agent, or several to put them on it together")} aria-label={tr("Title of the new task")} className="h-7 min-w-0 flex-1 bg-transparent px-1.5 text-[13.5px] outline-none placeholder:text-muted-foreground" />
      {clean ? <Key className="mr-1">{tr("Enter")}</Key> : <IconAction label={tr("Full form")} keys="T" className="size-7 text-muted-foreground" onClick={() => ui.openTask(null, { assignee })}><Maximize2 /></IconAction>}
    </form>
  );
}

export function Tasks() {
  const tasks = useStore((s) => s.tasks), project = useStore((s) => s.project), auto = useStore((s) => !!s.project && s.hub?.projectInfo[s.project]?.review === "auto"), ready = useStore((s) => s.ready), nobody = !useCrew().length && ready && !tasks.length;
  const view = useUi((u) => u.view), [over, setOver] = useState<TaskStatus | null>(null), [who, setWho] = useState(""), [all, setAll] = useState(false);
  useEffect(() => { setWho(""); setAll(false); }, [project]);
  const people = [...new Set(tasks.flatMap(team))].sort(), shown = tasks.filter((t) => !who || team(t).includes(who)), cols = COLS.filter((c) => c.id !== "blocked" || over || tasks.some((t) => t.status === "blocked"));
  const choose = <Choose label={tr("Display")} value={view === "branches" ? "branches" : "board"} onChange={(v) => ui.go(v)} options={[["board", tr("Columns")], ["branches", tr("Branches")]]} />;
  if (view === "branches") return <Branches choose={choose} />;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-13 shrink-0 flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-3 pb-2 sm:px-6">
        {choose}
        {people.length > 1 && <div className="flex gap-1" role="group" aria-label={tr("Filter by agent")}>{people.map((p) => <Tip key={p} label={who === p ? tr("Show everyone") : tr("Only {0}", displayName(p))}><button aria-pressed={who === p} aria-label={tr("{0}'s tasks", displayName(p))} onClick={() => setWho(who === p ? "" : p)} className={cn("rounded-[29%] transition-opacity", who && who !== p && "opacity-40", who === p && "ring-2 ring-primary ring-offset-2 ring-offset-background")}><Face name={p} size={26} /></button></Tip>)}</div>}
        {project && <Tip label={tr("Each finished task is reviewed before it's accepted. Expect one more short session per task.")} side="bottom"><div className="ml-auto"><Toggle label={tr("Automatic review")} checked={auto} onChange={(on) => run(actions.updateProject(project, { review: on ? "auto" : "" }), on ? tr("Each finished task will be reviewed.") : tr("Review on request."))} /></div></Tip>}
      </div>
      {nobody ? <Empty object="robot" title={tr("Nobody to do them")} action={<Button variant="ink" onClick={() => ui.open("launch")}><Plus />{tr("Set up an agent")}</Button>}>{tr("Set up an agent, then give it a task here. The team lead can also split a topic and hand out the work.")}</Empty> : (
        <div className="flex min-h-0 flex-1 snap-x gap-3 overflow-x-auto px-4 pb-4 sm:snap-none sm:px-6">
          {cols.map((c) => { const items = shown.filter((t) => t.status === c.id), done = c.id === "done", list = done ? [...items].reverse().slice(0, all ? undefined : 12) : items; return (
            <section key={c.id} aria-label={c.label} onDragOver={(e) => { if (!e.dataTransfer.types.includes("text/task")) return; e.preventDefault(); setOver(c.id); }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
              onDrop={(e) => { e.preventDefault(); setOver(null); const t = tasks.find((x) => String(x.id) === e.dataTransfer.getData("text/task")); if (t) acts.status(t, c.id, c.label); }}
              className={cn("flex w-[82vw] shrink-0 snap-center flex-col rounded-2xl p-1.5 transition-colors sm:w-auto sm:min-w-[206px] sm:flex-1", over === c.id && "bg-primary/10")}>
              <h3 className="flex items-center gap-2 px-1.5 pt-1 pb-2 text-[13.5px] font-semibold"><span className={cn("size-2 rounded-full", c.dot)} />{c.label}<span className="font-normal text-muted-foreground">{items.length || ""}</span></h3>
              <div className="-mx-1.5 flex min-h-20 flex-1 flex-col gap-2 overflow-y-auto px-1.5 pb-2">
                {c.id === "todo" && <QuickAdd />}
                {list.map((t) => <Card key={t.id} t={t} all={tasks} />)}
                {done && items.length > list.length && <button onClick={() => setAll(true)} className="rounded-lg py-1.5 text-[13px] text-muted-foreground hover:bg-accent hover:text-foreground">{tr("See the other {0}", items.length - list.length)}</button>}
                {ready && !tasks.length && c.id === "todo" && <p className="px-2 py-3 text-[13px] text-pretty text-muted-foreground">{tr("The team lead splits a topic into tasks and hands them out. You can also assign one yourself, here.")}</p>}
              </div>
            </section>
          ); })}
        </div>
      )}
    </div>
  );
}

// ---------- Fiche ----------
// Ce que la tâche a coûté jusqu'ici, avec ses parts, son contrat et sa vérification : de quoi comparer deux façons de travailler.
function Cost({ of }: { of: Task[] }) {
  const all = of.map((t) => t.spent).filter((s): s is Spent => !!s);
  if (!all.length) return null;
  const sum = (k: keyof Spent) => all.reduce((n, s) => n + (s[k] || 0), 0), read = sum("read"), cached = sum("cached"), cost = sum("cost");
  return <Tip side="top" label={tr("{0} tokens read for the first time, {1} read again from its memory, {2} written.", tokens(read), tokens(cached), tokens(sum("out")))}><p tabIndex={0} className="flex w-fit shrink-0 items-center gap-1.5 rounded text-[12.5px] text-muted-foreground tabular-nums"><Gauge size={14} className="shrink-0" />{[trn(sum("turns"), "{0} turn", "{0} turns"), tr("{0} of work", lasting(sum("ms"))), read + cached > 0 && tr("{0} tokens", tokens(read + cached + sum("out"))), cost > 0 && money(cost)].filter(Boolean).join(", ")}</p></Tip>;
}
// La commande lancée quand l'agent a dit « terminé » : elle a passé, ou il a expliqué pourquoi elle échoue sans que ce soit de son fait.
// Ce qui a été laissé passer reste écrit : l'agent a donné sa raison, ou l'utilisateur a accepté malgré tout.
const WAIVED: Record<string, string> = { bare: tr("no test"), idle: tr("new tests that prove nothing"), screen: tr("flaws on screen"), pages: tr("a page not shown"), unseen: tr("a page that doesn't open") };
const SKIPPED: Record<string, string> = { together: tr("calls at the same time"), malformed: tr("unreadable input"), down: tr("another service down"), pages: tr("the screen") };
const Proof = ({ p }: { p: NonNullable<Task["proof"]> }) => <>
  {p.cmd && <Ran p={p} />}
  {p.accepted && <p className="shrink-0 text-[12.5px] text-muted-foreground">{tr("Accepted by you as it was")}</p>}
  {!!p.waived?.length && <p className="basis-full text-[12.5px] text-pretty text-muted-foreground"><span className="font-medium text-foreground">{tr("Closed despite: {0}.", p.waived.map((k) => WAIVED[k] || k).join(", "))}</span>{p.why && ` ${p.why}`}</p>}
  {!!p.left?.length && <ul className="basis-full list-disc pl-5 text-[12.5px] text-muted-foreground">{p.left.map((t) => <li key={t}>{t}</li>)}</ul>}
  {Object.entries(p.skipped ?? {}).map(([k, why]) => <p key={k} className="basis-full text-[12.5px] text-pretty text-muted-foreground"><span className="font-medium text-foreground">{tr("Not tested: {0}.", SKIPPED[k] || k)}</span> {why}</p>)}
  {!!p.shots?.length && <div className="basis-full"><Files files={p.shots} /></div>}
</>;
const Ran = ({ p }: { p: NonNullable<Task["proof"]> }) => <p className="flex shrink-0 items-center gap-1.5 text-[12.5px] text-muted-foreground">{p.ok ? <CircleCheck size={14} className="shrink-0 text-ok" /> : <CircleX size={14} className="shrink-0 text-destructive" />}<span className="min-w-0 truncate"><code className="font-mono text-foreground">{p.cmd}</code> {p.ok ? tr("passes, in {0}", lasting(p.ms)) : tr("fails")}, {ago(p.at)}</span></p>;

// Où en est son travail dans git : il attend quelqu'un qui écrit aux mêmes lignes, il a sa branche, ou il est commité chez l'utilisateur.
function InGit({ t }: { t: Task }) {
  const line = "flex min-w-0 shrink-0 items-center gap-1.5 text-[12.5px] text-muted-foreground", b = t.branch;
  return <>
    {t.waits && <p className={line} title={t.waits.files.join("\n")}><Hourglass size={14} className="shrink-0" /><span className="min-w-0 truncate">{tr("Reaches your folder when {0} is done: same lines in {1}", listOf(t.waits.by.map(displayName)), t.waits.files[0].split("/").pop()!)}</span></p>}
    {t.landed ? <p className={line}><GitCommitHorizontal size={14} className="shrink-0 text-ok" /><span className="min-w-0 truncate">{tr("Committed on {0}", t.landed)}</span></p>
      : b?.name ? <Tip side="top" label={tr("Copy the branch name")}><button type="button" onClick={() => copy(b.name!, tr("Branch name copied."))} className={cn(line, "hit rounded hover:text-foreground")}><GitBranch size={14} className="shrink-0" /><code className="min-w-0 truncate font-mono text-foreground">{b.name}</code></button></Tip>
      : b && <p className={line}><GitBranch size={14} className="shrink-0 text-destructive" /><span className="min-w-0 truncate" title={b.error ?? b.lost?.join("\n")}>{b.error ? tr("No branch: {0}", b.error) : tr("No branch: {0} changed differently on yours", listOf((b.lost ?? []).slice(0, 3).map((f) => f.split("/").pop()!)))}</span></p>}
  </>;
}

type Draft = { title: string; details: string; assignee: string; with: string[]; status: TaskStatus; contract: string; depends_on: number[] };
const blank: Draft = { title: "", details: "", assignee: "", with: [], status: "todo", contract: "", depends_on: [] };
const chip = "flex h-8 max-w-full items-center gap-1.5 rounded-full border border-input px-2.5 text-[13px] font-medium hover:bg-accent [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";
// Une propriété de la tâche : sa valeur se lit et se change au même endroit.
const Chip = ({ label, items, children, off }: { label: string; items: () => Item[]; children: ReactNode; off?: boolean }) => (
  <button type="button" aria-label={label} aria-haspopup="menu" onClick={(e) => openMenuAt(e.currentTarget, items())} className={cn(chip, off && "border-dashed font-normal text-muted-foreground")}>{children}<ChevronDown /></button>
);

export function TaskSheet() {
  const u = useUi((s) => s.task), tasks = useStore((s) => s.tasks), notes = useStore((s) => s.notes), crew = useCrew(), [d, setD] = useState<Draft>(blank), [busy, setBusy] = useState(false), [tab, setTab] = useState("details");
  const start = useRef<Draft>(blank), kept = useRef<Task | null>(null); // l'état à l'ouverture : on n'enregistre que ce que tu as changé, même si la tâche avance entre-temps
  const task = u?.id ? tasks.find((t) => t.id === u.id) ?? null : null, [choosing, setChoosing] = useState(false);
  const parts = task ? partsOf(task.id, tasks) : [], whole = task && tasks.find((t) => t.id === wholeOf(task));
  const jobs = (id: string) => d.with.find((n) => crew.some((a) => a.name === n && a.job === id)), architect = !d.contract && jobs("architect"), tester = jobs("tests"), alone = d.with.every((n) => n === architect || n === tester);
  if (task) kept.current = task;
  useEffect(() => {
    if (!u) return;
    start.current = task ? { title: task.title, details: task.details || "", assignee: task.assignee, with: task.with || [], status: task.status, contract: task.contract || "", depends_on: task.depends_on || [] } : { ...blank, title: u.title ?? "", details: u.details ?? "", assignee: u.assignee ?? (crew.length === 1 ? crew[0].name : "") };
    setD(start.current);
    setTab(task && (u.tab || task.status === "review" || task.review?.state || (task.status === "done" && task.changes?.files)) ? "changes" : "details");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rempli à l'ouverture seulement : une mise à jour de l'équipe n'écrase pas la saisie
  }, [u?.n]);
  useEffect(() => { if (u?.id && !task) ui.closeTask(); }, [u?.id, task]); // supprimée pendant qu'on la lisait
  const put = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p })), changed = JSON.stringify(d) !== JSON.stringify(start.current);
  // Une tâche ne peut pas attendre une tâche qui l'attend déjà, directement ou non.
  const leadsToMe = (id: number, seen = new Set<number>()): boolean => id === task?.id || (!seen.has(id) && (seen.add(id), (tasks.find((t) => t.id === id)?.depends_on || []).some((x) => leadsToMe(x, seen))));
  const candidates = tasks.filter((t) => d.depends_on.includes(t.id) || (t.status !== "done" && !(task && leadsToMe(t.id)))), waits = d.depends_on.map((id) => tasks.find((t) => t.id === id)?.title ?? `#${id}`);
  const save = async () => {
    if (busy || !d.title.trim()) return;
    if (!d.assignee) return setChoosing(true);
    if (task && !changed) return ui.closeTask();
    setBusy(true);
    const body = { ...d, title: d.title.trim(), contract: d.contract || null }, patch = Object.fromEntries(Object.entries(body).filter(([k, v]) => JSON.stringify(v || "") !== JSON.stringify(start.current[k as keyof Draft]))), names = team(d).map(displayName);
    const ok = await run((async () => { if (task) await actions.updateTask(task.id, patch as Partial<Task>); else await actions.addTask(body); return true; })(), task ? tr("Task saved.") : tr("Assigned to {0}.", listOf(names)));
    setBusy(false);
    if (ok) ui.closeTask();
  };
  const reading = !!task && tab === "changes";
  const pieces = (parts.length > 0 || whole) && <ul aria-label={tr("Parts of this task")} className="grid shrink-0 grid-cols-1 gap-0.5 rounded-xl border p-1">{(whole ? [whole] : parts).map((p) => <li key={p.id}><button type="button" onClick={() => ui.openTask(p.id)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-accent"><Face name={p.assignee} size={20} /><span className="min-w-0 flex-1 truncate">{whole ? tr("part of “{0}”", p.title) : p.title}</span><span className={cn("size-2 shrink-0 rounded-full", COLS.find((c) => c.id === p.status)!.dot)} /><span className="text-[12.5px] text-muted-foreground">{labelOf(p.status)}</span></button></li>)}</ul>;
  const form = (
    <form className="flex min-h-0 flex-1 flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save(); }} onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } }}>
      <textarea autoFocus={!task} rows={1} value={d.title} onChange={(e) => put({ title: e.target.value.replace(/\n/g, " ") })} onKeyDown={(e) => { if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) { e.preventDefault(); e.currentTarget.form?.querySelector<HTMLTextAreaElement>("[data-details]")?.focus(); } }} aria-label={tr("Title")} placeholder={tr("What needs to be done?")} className="field-sizing-content w-full shrink-0 resize-none rounded-lg bg-transparent text-[18px] leading-snug font-semibold outline-none placeholder:text-muted-foreground" />
      <div className="flex shrink-0 flex-wrap gap-1.5">
        <WhoPick value={team(d)} onChange={([assignee = "", ...helpers]) => put({ assignee, with: helpers })} open={choosing} onOpenChange={setChoosing}><button type="button" aria-label={tr("Assigned to")} className={cn(chip, !d.assignee && "border-dashed font-normal text-muted-foreground")}>
          {d.assignee ? <><span className="-ml-1 flex">{team(d).map((n, i) => <Face key={n} name={n} size={20} className={cn(i > 0 && "-ml-1.5")} />)}</span><span className="max-w-72 truncate">{displayName(d.assignee)}{d.with.length > 0 && ` ${tr("with {0}", listOf(d.with.map(displayName)))}`}</span></> : <><UsersRound />{tr("To whom?")}</>}<ChevronDown /></button></WhoPick>
        {task && <Chip label={tr("Status")} items={() => COLS.map((c) => ({ label: c.label, on: c.id === d.status, run: () => put({ status: c.id }) }))}><span className={cn("size-2 rounded-full", COLS.find((c) => c.id === d.status)!.dot)} />{labelOf(d.status)}</Chip>}
        <Chip label={tr("Contract to follow")} off={!d.contract} items={() => [...notes.map((n): Item => ({ label: n.key, hint: `v${n.v}`, on: n.key === d.contract, run: () => put({ contract: n.key }) })), ...(notes.length ? ["-" as const] : []), { label: tr("No contract"), on: !d.contract, run: () => put({ contract: "" }) }]}><FileText /><span className="truncate">{d.contract || tr("Contract")}</span></Chip>
        {candidates.length > 0 && <Chip label={tr("Waits for the end of")} off={!waits.length} items={() => candidates.map((t) => ({ label: t.title, face: t.assignee, on: d.depends_on.includes(t.id), run: () => put({ depends_on: d.depends_on.includes(t.id) ? d.depends_on.filter((x) => x !== t.id) : [...d.depends_on, t.id] }) }))}><Link2 /><span className="max-w-56 truncate">{waits.length ? waits.length > 1 ? trn(waits.length, "Waits for {0} task", "Waits for {0} tasks") : tr("Waits for “{0}”", waits[0]) : tr("Waits for another task")}</span></Chip>}
      </div>
      {d.with.length > 0 && !parts.length && <p className="shrink-0 text-[12.5px] text-pretty text-muted-foreground">{[architect && (alone ? tr("{0} writes the contract first.", displayName(architect)) : tr("{0} writes the contract first, then gives each one a part.", displayName(architect))), alone ? tr("{0} does the work.", displayName(d.assignee)) : !architect && tr("{0} splits the work and gives each one a part.", displayName(d.assignee)), tester ? tr("{0} checks the whole at the end and says whether it's good.", displayName(tester)) : !alone && tr("{0} checks the whole at the end.", displayName(d.assignee))].filter(Boolean).join(" ")}</p>}
      {task?.check && (task.check.ok || (task.check.on && task.check.said)) && <div className="shrink-0 rounded-xl bg-muted/70 px-3.5 py-2.5 text-[13px]"><p className="flex items-center gap-2 font-medium"><Face name={task.check.who} size={20} />{task.check.ok ? tr("Checked by {0}", displayName(task.check.who)) : tr("{0} found problems", displayName(task.check.who))}</p>{task.check.said && <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-line text-muted-foreground">{task.check.said}</p>}</div>}
      {pieces}
      <textarea data-details rows={6} value={d.details} onChange={(e) => put({ details: e.target.value })} aria-label={tr("Details")} placeholder={tr("What is expected, the files involved, how to check it's right")} className="field-sizing-content min-h-36 w-full flex-1 resize-none overflow-y-auto rounded-xl bg-muted/70 px-3.5 py-3 leading-relaxed outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring" />
      <DialogFooter className="shrink-0 items-center">
        {task && <span className="text-[12.5px] text-muted-foreground sm:mr-auto">{tr("Changed {0}", ago(task.updated))}</span>}
        <Button type="submit" disabled={busy || !d.title.trim() || (!!task && !changed)}>{task ? tr("Save") : d.assignee ? tr("Assign to {0}", listOf(team(d).map(displayName))) : tr("Assign")}<Key className="bg-primary-foreground/20 text-inherit">Ctrl ⏎</Key></Button>
      </DialogFooter>
    </form>
  );
  return (
    <Dialog open={!!u} onOpenChange={(v) => !v && ui.closeTask()}>
      <DialogContent className={cn("flex max-h-[90dvh] flex-col gap-3", reading ? "h-[90dvh] max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-full max-sm:rounded-none max-sm:p-4 sm:max-w-[min(1180px,calc(100vw-3rem))]" : "sm:max-w-xl")}>
        {task ? (
          <Tabs value={tab} onValueChange={setTab} className="min-h-0 flex-1 gap-3">
            <div className="flex items-center gap-2 pr-8"><TabsList><TabsTrigger value="details">{tr("Task")}</TabsTrigger><TabsTrigger value="changes">{tr("Changes")}{!!task.changes?.files && <span className="text-muted-foreground">{task.changes.files}</span>}</TabsTrigger></TabsList><DialogTitle className={cn("min-w-0 flex-1 truncate text-[15px]", !reading && "sr-only")}>{task.title}</DialogTitle><DialogDescription className="sr-only">{tr("Task number {0}, {1}", task.id, labelOf(task.status))}</DialogDescription><MoreButton label={tr("Actions for the task")} items={() => taskItems(task.id).filter((x) => x === "-" || !("label" in x) || x.label !== tr("Open"))} className="ml-auto" /></div>
            {(task.proof || task.spent || task.waits || task.landed || task.branch || parts.some((p) => p.spent)) && <div className="flex shrink-0 flex-wrap gap-x-5 gap-y-1">{task.proof && <Proof p={task.proof} />}<InGit t={task} /><Cost of={[task, ...parts]} /></div>}
            <TabsContent value="details" className="flex min-h-0 flex-col">{form}</TabsContent>
            <TabsContent value="changes" className="flex min-h-0 flex-col gap-4">{reading && <ReviewPane key={task.id} task={task} parts={pieces} onClose={ui.closeTask} />}</TabsContent>
          </Tabs>
        ) : <><DialogTitle className="text-[13px] font-medium text-muted-foreground">{tr("New task")}</DialogTitle><DialogDescription className="sr-only">{tr("The chosen agent is told as soon as the task is ready.")}</DialogDescription>{crew.length ? form : <Empty object="robot" title={tr("Nobody to assign it to")} action={<Button variant="ink" onClick={() => { ui.closeTask(); ui.open("launch"); }}>{tr("Set up an agent")}</Button>}>{tr("First set up an agent on this floor.")}</Empty>}</>}
      </DialogContent>
    </Dialog>
  );
}
