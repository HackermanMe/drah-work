// Le plan des branches, façon plan de métro : la branche de l'utilisateur traverse l'étage, chaque tâche en part à la couleur de son agent et arrive sur
// sa carte. Trait plein : fait. Pointillé : à venir. Un clic sur une ligne ouvre ses changements à côté. Un plan par dépôt.
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "cn";
import { Check, GitCommitHorizontal, Hourglass, Loader2, Monitor, Plus, RefreshCw, RotateCw, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { actions, useStore, type Agent, type BranchPlan, type DiffFile, type HubState, type Repo, type Task, type TaskDiff } from "@/lib/api";
import { ago, displayName, doing, hueOf, isActive, listOf, projectLabel, tint } from "@/lib/util";
import { hasModal, ui } from "@/lib/ui";
import { acts } from "./acts";
import { Face, Faces } from "./Face";
import { Delta, FileDiff, isReviewing, ReviewBadge } from "./Review";
import { Empty, IconAction, run, Tip, Toggle } from "./shared";
import { canLand, InGit, partsOf, team, waitingFor, wholeOf } from "./Tasks";
import { tr, trn } from "@/lib/i18n";

// ---------- Ce qu'on dessine ----------
type Kind = "ready" | "held" | "review" | "doing" | "blocked" | "todo";
interface Stop { who: string; label: string; done: boolean }
interface Row { t: Task; kind: Kind; stops: Stop[]; after?: number; ask: boolean; remote?: string }
interface Line { key: string; name: string; repo?: Repo; up: Row[]; down: Row[]; more: number }

// La première phrase du compte rendu de l'agent, sans sa mise en forme.
const gist = (s?: string | null) => (s ?? "").replace(/[*`#>]/g, "").trim().split(/\n|(?<=[.!?])\s/)[0].trim();
const clash = (t: Task) => t.waits?.files ?? t.branch?.lost ?? [];
const MANY = 6; // tâches pas commencées, par dépôt : au-delà, elles se lisent dans les colonnes

function linesOf(tasks: Task[], plan: BranchPlan, hub: HubState | null, project: string | null): Line[] {
  const left = new Set(plan.left), agents = new Map<string, Agent>(hub?.agents.map((a) => [a.name, a])), asking = new Set(hub?.questions.map((q) => q.from));
  const shown = tasks.filter((t) => !tasks.some((x) => x.id === wholeOf(t)) && (t.status !== "done" || [t, ...partsOf(t.id, tasks)].some((x) => left.has(x.id))));
  const lines = new Map<string, Line>(plan.repos.map((repo) => [repo.top, { key: repo.top, name: repo.name, repo, up: [], down: [], more: 0 }]));
  const whole = [...lines.values()];
  const lineOf = (t: Task) => {
    const a = agents.get(t.assignee), own = [t, ...partsOf(t.id, tasks)], top = own.map((x) => x.end?.top ?? plan.homes[x.assignee]).find((x) => x && lines.has(x));
    if (top) return lines.get(top)!;
    if (a?.remote ? whole.length === 1 : !a && whole.length) return whole[0]; // un seul dépôt : ce que fait l'autre ordinateur y revient aussi
    const key = a?.remote ? `@${a.remote}` : "", name = a?.remote || (project ? projectLabel(project) : "");
    if (!lines.has(key)) lines.set(key, { key, name, up: [], down: [], more: 0 });
    return lines.get(key)!;
  };
  const rows = shown.map((t): Row => {
    const parts = partsOf(t.id, tasks).filter((p) => !p.plan_of && !p.check_of), said = gist(t.comment);
    return {
      t, ask: t.status !== "done" && asking.has(t.assignee), remote: agents.get(t.assignee)?.remote || undefined,
      kind: t.status !== "done" ? t.status : clash(t).length ? "held" : "ready",
      stops: parts.length ? [...parts].sort((a, b) => +(b.status === "done") - +(a.status === "done")).map((p) => ({ who: p.assignee, label: p.title, done: p.status === "done" })) : said && t.status !== "todo" ? [{ who: t.assignee, label: said, done: true }] : [],
    };
  });
  for (const r of rows.filter((x) => ["ready", "review", "held"].includes(x.kind)).sort((a, b) => ["ready", "review", "held"].indexOf(a.kind) - ["ready", "review", "held"].indexOf(b.kind))) lineOf(r.t).down.push(r);
  // Au-dessus : ce qui avance, puis, juste après, ce qui n'attend que ça.
  const seen = new Set<number>(), open = rows.filter((x) => ["doing", "blocked", "todo"].includes(x.kind));
  const add = (r: Row, line: Line, after?: number) => {
    if (seen.has(r.t.id)) return;
    seen.add(r.t.id);
    if (r.kind === "todo" && line.up.filter((x) => x.kind === "todo").length >= MANY) line.more++; else line.up.push({ ...r, after });
    if (r.kind === "doing") for (const x of open) if (x.kind === "todo" && waitingFor(x.t, tasks)[0]?.id === r.t.id && lineOf(x.t) === line) add(x, line, r.t.id);
  };
  for (const kind of ["doing", "blocked", "todo"]) for (const r of open) if (r.kind === kind && !(kind === "todo" && open.some((x) => x.kind === "doing" && x.t.id === waitingFor(r.t, tasks)[0]?.id && lineOf(x.t) === lineOf(r.t)))) add(r, lineOf(r.t));
  const size = (l: Line) => l.up.length + l.down.length;
  return [...lines.values()].sort((a, b) => +!size(a) - +!size(b));
}

// ---------- Le tracé ----------
type Pt = [number, number];
const CARD = 64, MAIN = 60, STEP = 77, FIRST = 86;
// Une ligne brisée aux coins arrondis.
function route(pts: Pt[], r = 14) {
  let d = `M${pts[0]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [p, c, n] = [pts[i - 1], pts[i], pts[i + 1]], cut = (o: Pt): Pt => { const len = Math.hypot(o[0] - c[0], o[1] - c[1]) || 1, k = Math.min(r, len / 2) / len; return [c[0] + (o[0] - c[0]) * k, c[1] + (o[1] - c[1]) * k]; };
    d += ` L${cut(p)} Q${c} ${cut(n)}`;
  }
  return `${d} L${pts[pts.length - 1]}`;
}
const Station = ({ x, y, color, small }: { x: number; y: number; color: string; small?: boolean }) => <circle cx={x} cy={y} r={small ? 4 : 6.5} fill="var(--card)" stroke={color} strokeWidth={small ? 2.5 : 3.5} />;

function Plan({ line, width, open, onOpen }: { line: Line; width: number; open: number | null; onOpen: (t: Task) => void }) {
  const tasks = useStore((s) => s.tasks), [hot, setHot] = useState<number | null>(null);
  const { up, down, repo } = line, most = Math.max(up.length, down.length, 1), far = (n: number) => (n ? FIRST + (n - 1) * STEP : 0);
  // Au large, le plan a sa place à gauche des cartes ; à l'étroit, il se resserre en un faisceau.
  const wide = width >= 860, card = wide ? Math.min(390, width * 0.36) : 0, lane = Math.min(13, 60 / most), P = wide ? width - card - 24 : Math.round(26 + most * lane + 14), C = width - P - (wide ? 24 : 16);
  const T = Math.max(up.length ? far(up.length) + CARD / 2 + (line.more ? 36 : 6) : 0, wide && repo?.log.length ? 70 : MAIN / 2 + 6), high = T + Math.max(far(down.length) + CARD / 2, MAIN / 2) + 12;
  const slant = wide && far(most) <= P - 330; // la place d'une diagonale de métro
  const turnUp = Math.max(far(up.length) + 60, P - 330), turnDown = slant ? Math.max(far(down.length) + 60, Math.min(330, P - 330)) : 90 + most * 22, dot = wide ? P - 130 : P - 16;
  const at = new Map<number, number>(); // la hauteur de chaque tâche
  up.forEach((r, i) => at.set(r.t.id, T - far(i + 1))); down.forEach((r, i) => at.set(r.t.id, T + far(i + 1)));
  const turn = (r: Row) => (down.includes(r) || !slant ? turnDown : turnUp);
  const pathTo = (r: Row, i: number, to: number): Pt[] => {
    const y = at.get(r.t.id)!, d = Math.abs(y - T), parent = r.after === undefined ? undefined : at.get(r.after);
    if (parent !== undefined) { const h = Math.abs(y - parent), x = slant ? Math.min(dot, to - h - 18) : wide ? dot + 40 : dot; return slant ? [[x, parent], [x + h, y], [to, y]] : [[x, parent], [x, y], [to, y]]; }
    if (slant) { const x = turn(r) - d; return [[x - 22, T], [x, T], [x + d, y], [to, y]]; }
    const x = wide ? 40 + (most - i) * 22 : 16 + (most - i) * lane;
    return [[x - 16, T], [x, T], [x, y], [to, y]];
  };
  // Les derniers commits de sa branche, tant qu'il y a de la place avant le premier départ vers le haut.
  const free = !wide || !repo ? 0 : up.length ? (slant ? turnUp - far(up.length) - 30 : 0) : P - 40, past = (repo?.log ?? []).slice(0, free < 110 ? 0 : Math.max(1, Math.min(4, Math.floor(free / 190)))).reverse(), slot = Math.min(190, free / (past.length || 1));
  const hover = (id: number) => ({ onMouseEnter: () => setHot(id), onMouseLeave: () => setHot(null) });

  const drawn = [...up.map((r, i) => ({ r, i })).reverse(), ...down.map((r, i) => ({ r, i })).reverse()].map(({ r, i }) => {
    const { t, kind, stops } = r, y = at.get(t.id)!, thick = wide ? (hot === t.id || open === t.id ? 8.5 : 6) : hot === t.id || open === t.id ? 7 : Math.min(4.5, lane * 0.55), going = kind === "doing", whole = down.includes(r), from = (slant ? turn(r) : turnDown) + 30;
    const done = stops.filter((s) => s.done), next = stops.filter((s) => !s.done), end = going ? dot : P, gap = (end - from - 10) / Math.max(1, done.length), color = tint(done[0]?.who ?? t.assignee), last = tint(t.assignee);
    const dots = { strokeDasharray: `0.1 ${thick * 1.9}`, strokeOpacity: 0.55 };
    return (
      <g key={t.id}>
        {whole || going ? <path d={route(pathTo(r, i, end))} stroke={color} strokeWidth={thick} /> : <path d={route(pathTo(r, i, P))} stroke={last} strokeWidth={thick} {...dots} />}
        {going && <path d={`M${dot + thick * 1.6} ${y} H${P}`} stroke={last} strokeWidth={thick} {...dots} />}
        {wide && done.slice(1).map((s, n) => <path key={n} d={`M${from + (n + 1) * gap - 14} ${y} H${end}`} stroke={tint(s.who)} strokeWidth={thick} />)}
        {wide && (whole || going) && done.map((s, n) => <Station key={n} x={from + n * gap} y={y} color={tint(s.who)} />)}
        {wide && going && next.slice(0, 4).map((s, n) => <Station key={n} x={dot + 28 + n * 24} y={y} color={tint(s.who)} small />)}
        {going && <circle cx={dot} cy={y} r={wide ? 8 : 6} fill={last} className={cn(!r.ask && "working")} />}
        {!wide && whole && <Station x={P - 12} y={y} color={last} />}
        <path d={route(pathTo(r, i, P))} stroke="transparent" strokeWidth="22" className="pointer-events-auto cursor-pointer" onClick={() => onOpen(t)} {...hover(t.id)} />
      </g>
    );
  });
  const words = wide ? [...up, ...down].map((r) => {
    const { t, kind, stops } = r, y = at.get(t.id)!, going = kind === "doing", whole = down.includes(r), from = (slant ? turn(r) : turnDown) + 30, done = stops.filter((s) => s.done), end = going ? dot : P, gap = (end - from - 10) / Math.max(1, done.length), files = clash(t);
    if (r.after !== undefined || !(whole || going || r.remote)) return null;
    return (
      <div key={t.id} className="contents">
        <Place t={t} remote={r.remote} style={{ left: from - 6, top: y - 28, maxWidth: end - from }} />
        {(whole || going) && gap > 70 && done.map((s, n) => <span key={n} title={s.label} className="absolute truncate text-[12.5px]" style={{ left: from + n * gap - 6, top: y + 11, maxWidth: (files.length ? gap * 0.6 : gap) - 14 }}>{s.label}</span>)}
        {files.length > 0 && <><span className="absolute grid size-6 place-items-center rounded-full bg-signal text-signal-key" style={{ left: P - 96, top: y - 12 }}><TriangleAlert size={13} /></span>
          <span title={files.join("\n")} className="absolute truncate text-right font-mono text-[12px] text-signal-ink" style={{ right: width - P + 12, top: y + 14, maxWidth: gap * 0.38 }}>{files[0].split("/").pop()}{files.length > 1 && ` +${files.length - 1}`}</span></>}
      </div>
    );
  }) : null;
  return (
    <section aria-label={line.name} className="relative mx-auto shrink-0" style={{ width, height: high }}>
      <svg className="pointer-events-none absolute inset-0 size-full" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {drawn}
        <path d={`M-4 ${T} H${P + 4}`} stroke="var(--trunk)" strokeWidth={wide ? 10 : 7} />
        {past.map((c, i) => <circle key={c.id} cx={30 + i * slot} cy={T} r="8" fill="var(--card)" stroke="var(--trunk)" strokeWidth="4" />)}
        {down[0]?.kind === "ready" && <path d={`M${P + 31} ${T + FIRST - CARD / 2 - 3} v-19 m-6 7 l6 -7 l6 7`} stroke="var(--ok)" strokeWidth="2.5" />}
      </svg>
      {past.map((c, i) => { const who = tasks.find((t) => t.id === c.task)?.assignee ?? "user"; return (
        <div key={c.id} className="arrive absolute" style={{ left: 21 + i * slot, top: T - 58, width: slot - 16 }} title={`${c.id} ${c.title}`}>
          <span className="block text-[12px] text-muted-foreground">{ago(c.at)}</span>
          <span className="flex items-center gap-1.5 text-[13px] font-medium"><Face name={who} size={18} /><span className="truncate">{c.title}</span></span>
        </div>
      ); })}
      {words}
      {line.more > 0 && <button onClick={() => ui.go("board")} className="absolute rounded text-[13px] text-muted-foreground hover:text-foreground" style={{ left: P + 2, top: 0 }}>{tr("{0} more to do, in the columns", line.more)}</button>}
      {[...up].reverse().map((r) => <Stub key={r.t.id} r={r} style={{ left: P, top: at.get(r.t.id)! - CARD / 2, width: C, height: CARD }} lit={hot === r.t.id || open === r.t.id} onOpen={onOpen} hover={hover(r.t.id)} tight={C < 340} />)}
      <div className="absolute flex items-center gap-3 rounded-xl bg-(--trunk) px-3 text-rail-foreground" data-trunk style={{ left: P, top: T - MAIN / 2, width: C, height: MAIN }}>
        <Face name="user" size={36} />
        <div className="min-w-0 flex-1"><p className="flex min-w-0 items-baseline gap-2 text-[14.5px] font-semibold">{repo ? <><span className="truncate font-mono text-[13.5px]">{repo.branch ?? tr("no branch")}</span><span className="shrink-0">{tr("your branch")}</span></> : <span className="truncate">{line.name}</span>}</p>
          <p className="truncate text-[12.5px] text-rail-muted">{[repo && repo.name, repo ? (repo.dirty ? trn(repo.dirty, "{0} file not committed", "{0} files not committed") : tr("everything is committed")) : line.key ? tr("on another computer") : tr("folder without git")].filter(Boolean).join(", ")}</p></div>
      </div>
      {down.map((r) => <Stub key={r.t.id} r={r} style={{ left: P, top: at.get(r.t.id)! - CARD / 2, width: C, height: CARD }} lit={hot === r.t.id || open === r.t.id} onOpen={onOpen} hover={hover(r.t.id)} tight={C < 340} />)}
    </section>
  );
}

// Où se fait le travail : sa branche si elle existe, sinon sa copie, ton dossier, ou un autre ordinateur.
function Place({ t, remote, style }: { t: Task; remote?: string; style: CSSProperties }) {
  const copyOf = useStore((s) => s.hub?.agents.find((a) => a.name === t.assignee)?.copyOf), name = t.branch?.name;
  return <span title={name} className={cn("absolute flex items-center gap-1.5 truncate text-[12px]", name ? "who font-mono" : "text-muted-foreground")} style={{ ...style, ["--who-h" as string]: hueOf(t.assignee) }}>
    {remote && <Monitor size={13} className="shrink-0" />}<span className="truncate">{name?.replace(/^drah-work\//, "") ?? (remote ? tr("on {0}", remote) : copyOf ? tr("in its own copy") : tr("in your folder"))}</span></span>;
}

// ---------- La carte au bout de la ligne ----------
function Stub({ r, style, lit, onOpen, hover, tight }: { r: Row; style: CSSProperties; lit: boolean; onOpen: (t: Task) => void; hover: object; tight: boolean }) {
  const { t, kind, ask } = r, agent = useStore((s) => s.hub?.agents.find((a) => a.name === t.assignee)), all = useStore((s) => s.tasks), [sent, setSent] = useState(false), [busy, setBusy] = useState(false);
  const waits = waitingFor(t, all), working = !!agent && isActive(agent), parts = partsOf(t.id, all), left = parts.filter((p) => p.status !== "done").length, stalled = kind === "doing" && !!agent && !working && !left, file = clash(t)[0]?.split("/").pop();
  useEffect(() => { if (!stalled) setSent(false); }, [stalled]);
  const amber = ask || kind === "held" || (kind === "review" && !isReviewing(t)), later = kind === "todo";
  const says: ReactNode = ask ? tr("waiting for your answer") : t.waits ? tr("{0} is changing the same lines", listOf(t.waits.by.map(displayName))) : kind === "held" ? tr("{0} changed differently on yours", file!)
    : kind === "ready" ? <><span className="flex items-center gap-1 font-medium text-ok"><Check size={13} />{tr("ready to commit")}</span>{!tight && <Total of={parts.some((p) => p.assignee === t.assignee) ? parts : [t, ...parts]} />}</> : kind === "review" ? (isReviewing(t) || t.review?.state === "done" ? <ReviewBadge t={t} /> : tr("Waiting for your go-ahead"))
    : kind === "blocked" ? <span className="text-destructive">{tr("Blocked")}</span> : waits.length ? <><Hourglass size={13} className="shrink-0" /><span className="truncate">{tr("starts after “{0}”", waits[0].title)}</span></> : left && kind === "doing" ? tr("{0} of {1} parts done", parts.length - left, parts.length) : stalled ? tr("Stalled") : kind === "doing" && agent ? doing(agent).text : tr("Not started");
  const act = ask ? <Button size="sm" variant="signal" onClick={() => ui.tray(true)}>{tr("Answer")}</Button>
    : kind === "ready" && canLand(t) ? <Button size="sm" disabled={busy} title={tr("A commit with this task's changes alone. Your files don't move.")} onClick={async () => { setBusy(true); await acts.land(t); setBusy(false); }}>{busy ? <Loader2 className="animate-spin" /> : <GitCommitHorizontal />}<span className={cn(tight && "sr-only")}>{tr("Commit")}</span></Button>
    : kind === "held" ? <Button size="sm" variant="outline" onClick={() => onOpen(t)}>{tr("Look")}</Button> : kind === "review" && !isReviewing(t) ? <Button size="sm" variant="signal" onClick={() => onOpen(t)}>{tr("Take a look")}</Button>
    : stalled ? <Button size="sm" variant="outline" disabled={sent} onClick={() => { setSent(true); acts.nudge(t); }}><RotateCw /><span className={cn(tight && "sr-only")}>{tr("Nudge")}</span></Button> : null;
  return (
    <article data-menu={`task:${t.id}`} {...hover} onClick={(e) => { if (!(e.target as HTMLElement).closest("button")) onOpen(t); }} style={{ ...style, ...(amber || later ? {} : { borderColor: kind === "ready" ? "var(--ok)" : kind === "blocked" ? "var(--destructive)" : tint(t.assignee) }) }}
      className={cn("arrive absolute flex cursor-pointer items-center gap-3 rounded-xl border-[1.5px] px-3 transition-shadow", amber ? "border-signal-line bg-signal-soft" : later ? "border-dashed border-input bg-background" : "bg-card", !later && "shadow-lift", lit && "ring-3 ring-ring/35")}>
      <Faces size={tight ? 28 : 34} max={tight ? 2 : 3} names={team(t).length > 1 ? team(t) : [...new Set([t.assignee, ...parts.map((p) => p.assignee)])]} />
      <div className="min-w-0 flex-1"><h4 className="truncate text-[14px] font-medium"><button className="max-w-full truncate rounded" onClick={() => onOpen(t)}>{t.title}</button></h4>
        <p className={cn("mt-0.5 flex items-center gap-2 text-[12.5px] whitespace-nowrap text-muted-foreground [&>span]:min-w-0", amber && "text-signal-ink")}>{typeof says === "string" ? <span className="truncate" title={says}>{says}</span> : says}</p></div>
      {act}
    </article>
  );
}
const Total = ({ of }: { of: Task[] }) => { const sum = (k: "add" | "del") => of.reduce((n, t) => n + (t.changes?.[k] || 0), 0); return <Delta add={sum("add")} del={sum("del")} />; };

// ---------- Ses changements, à côté du plan ----------
function Changes({ t, onClose, over }: { t: Task; onClose: () => void; over: boolean }) {
  const all = useStore((s) => s.tasks), ids = [...partsOf(t.id, all).filter((p) => !p.plan_of && !p.check_of), t].filter((x) => x === t || x.status !== "todo"), key = ids.map((x) => `${x.id}:${x.updated}`).join();
  const [diffs, setDiffs] = useState<Map<number, TaskDiff> | null>(null), [toggled, setToggled] = useState<Map<string, boolean>>(new Map()), [busy, setBusy] = useState(false);
  const load = useCallback(async () => setDiffs(new Map(await Promise.all(ids.map(async (x): Promise<[number, TaskDiff]> => [x.id, await actions.diff(x.id, true).catch((e: Error) => ({ error: e.message }))])))), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && !hasModal()) onClose(); }; addEventListener("keydown", h); return () => removeEventListener("keydown", h); }, [onClose]);
  const steps = ids.map((x) => ({ x, d: diffs?.get(x.id) })).filter(({ x, d }) => d && (d.files?.length || (x === t && ids.length === 1))), total = steps.flatMap(({ d }) => d?.files ?? []);
  const isOpen = (k: string, f: DiffFile) => toggled.get(k) ?? (!f.generated && f.add + f.del < 300 && total.length <= 25);
  const act = async (p: Promise<unknown>) => { setBusy(true); await p; setBusy(false); };
  return (
    <aside aria-label={tr("Changes in “{0}”", t.title)} className={cn("flex min-h-0 flex-col overflow-hidden border-l bg-card", over ? "absolute inset-0 z-20 border-l-0" : "w-[min(620px,52%)] shrink-0")}>
      <header className="flex shrink-0 items-start gap-3 border-b px-4 py-3">
        <div className="grid min-w-0 flex-1 gap-1"><h3 className="text-[15px] leading-snug font-semibold [overflow-wrap:anywhere]">{t.title}</h3><InGit t={t} /></div>
        <IconAction label={tr("Close")} onClick={onClose}><X /></IconAction>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {!diffs ? <p className="flex items-center gap-2 px-1 py-6 text-[13px] text-muted-foreground"><Loader2 size={14} className="animate-spin" />{tr("Reading the changes…")}</p> : !total.length ? <p className="px-4 py-10 text-center text-pretty text-muted-foreground">{steps[0]?.d?.error ?? tr("No file changed yet.")}</p> : steps.map(({ x, d }) => (
          <section key={x.id} className="mb-4 grid grid-cols-[minmax(0,1fr)] gap-2">
            {ids.length > 1 ? <h4 className="flex items-center gap-2 px-1 text-[13px] font-medium"><Face name={x.assignee} size={20} /><span className="min-w-0 flex-1 truncate">{x === t ? tr("Finishing touches") : x.title}</span>{d?.total && <Delta {...d.total} />}</h4>
              : <p className="flex items-center gap-3 px-1 text-[13px] text-muted-foreground">{trn(total.length, "{0} file", "{0} files")}{d?.total && <Delta {...d.total} />}{t.status !== "done" && <Button size="xs" variant="ghost" className="ml-auto" onClick={load}><RefreshCw />{tr("Refresh")}</Button>}</p>}
            {d!.files?.map((f) => { const k = `${x.id}/${f.path}`; return <FileDiff key={k} f={f} findings={[]} remarks={[]} open={isOpen(k, f)} onToggle={() => setToggled((m) => new Map(m).set(k, !isOpen(k, f)))} />; })}
          </section>
        ))}
      </div>
      <footer className="flex shrink-0 flex-wrap justify-end gap-2 border-t px-4 py-3">
        <Button variant="outline" className="mr-auto" onClick={() => ui.openTask(t.id)}>{tr("Open the task")}</Button>
        {t.status === "review" && !isReviewing(t) && <Button disabled={busy} onClick={() => act(run(actions.updateTask(t.id, { status: "done" }), tr("Task accepted.")))}><Check />{tr("Accept")}</Button>}
        {canLand(t) && <Button disabled={busy} title={tr("A commit with this task's changes alone. Your files don't move.")} onClick={() => act(acts.land(t).then((ok) => ok && onClose()))}><GitCommitHorizontal />{tr("Commit to my branch")}</Button>}
      </footer>
    </aside>
  );
}

// ---------- La vue ----------
// Relu quand une tâche bouge, quand on revient sur la page, et de temps en temps : l'utilisateur commite aussi de son côté.
const kept = new Map<string, BranchPlan>();
function usePlan(project: string | null, tasks: Task[]) {
  const [, redraw] = useState(0), key = tasks.map((t) => `${t.id}${t.status}${t.landed ?? ""}${t.waits ? "w" : ""}${t.branch?.name ?? ""}`).join();
  useEffect(() => {
    let on = true, busy = false;
    const read = async () => { if (busy) return; busy = true; const p = await actions.branches(project).catch(() => null); busy = false; if (on && p) { kept.set(project ?? "", p); redraw((n) => n + 1); } };
    const t = setTimeout(read, 60), every = setInterval(() => { if (!document.hidden) read(); }, 20_000);
    addEventListener("focus", read);
    return () => { on = false; clearTimeout(t); clearInterval(every); removeEventListener("focus", read); };
  }, [project, key]);
  return kept.get(project ?? "");
}

export function Branches({ choose }: { choose: ReactNode }) {
  const tasks = useStore((s) => s.tasks), hub = useStore((s) => s.hub), project = useStore((s) => s.project), ready = useStore((s) => s.ready), plan = usePlan(project, tasks);
  const [box, setBox] = useState<HTMLDivElement | null>(null), [area, setArea] = useState<HTMLDivElement | null>(null), [room, setRoom] = useState(0), [width, setWidth] = useState(0), [open, setOpen] = useState<number | null>(null);
  useEffect(() => setOpen(null), [project]);
  useEffect(() => { if (!box || !area) return; const o = new ResizeObserver(() => { setRoom(box.clientWidth); setWidth(area.clientWidth); }); o.observe(box); o.observe(area); return () => o.disconnect(); }, [box, area]);
  const lines = useMemo(() => (plan ? linesOf(tasks, plan, hub, project) : []), [plan, tasks, hub, project]), rows = lines.flatMap((l) => [...l.up, ...l.down]);
  const count = (kinds: Kind[]) => rows.filter((r) => kinds.includes(r.kind)).length, mine = rows.filter((r) => r.ask || (r.kind === "review" && !isReviewing(r.t))).length, nReady = count(["ready"]), nGoing = count(["doing"]), nLater = count(["todo", "blocked"]) + lines.reduce((n, l) => n + l.more, 0);
  const shown = tasks.find((t) => t.id === open), over = room < 1000, branches = !!project && !!hub?.projectInfo[project]?.branches;
  const close = useCallback(() => setOpen(null), []);
  const pick = (t: Task) => { const a = hub?.agents.find((x) => x.name === t.assignee); if (t.status === "todo" || t.status === "blocked" || !a || a.remote || a.lead) ui.openTask(t.id); else setOpen(open === t.id ? null : t.id); };
  // On arrive sur la branche de l'utilisateur, au milieu de l'écran, même quand vingt tâches attendent au-dessus.
  const first = lines[0], drawn = !!first && width > 0;
  useEffect(() => { if (!area || !drawn) return; const main = area.querySelector<HTMLElement>("[data-trunk]"); if (main) area.scrollTop += main.getBoundingClientRect().top - area.getBoundingClientRect().top - area.clientHeight / 2 + 34; }, [area, drawn, project]);
  return (
    <div ref={setBox} className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-13 shrink-0 flex-wrap items-center gap-x-4 gap-y-2 px-4 pt-3 pb-2 sm:px-6">
        {choose}
        <p className="flex flex-wrap gap-x-3 text-[13px] text-muted-foreground">
          {nReady > 0 && <span className="font-medium text-ok">{trn(nReady, "{0} is ready", "{0} are ready")}</span>}{mine > 0 && <span className="font-medium text-signal-ink">{trn(mine, "{0} needs you", "{0} need you")}</span>}
          {nGoing > 0 && <span>{tr("{0} under way", nGoing)}</span>}{nLater > 0 && <span>{tr("{0} to come", nLater)}</span>}
        </p>
        <div className="ml-auto flex items-center gap-4">
          {project && !!plan?.repos.length && <Tip label={tr("Its changes alone, on drah-work/agent/task, ready for a pull request. Your folder and your own branch don't move.")} side="bottom"><div className="max-sm:hidden"><Toggle label={tr("One branch per task")} checked={branches} onChange={(on) => run(actions.updateProject(project, { branches: on }), on ? tr("Each finished task will get its own branch.") : tr("No more branch per task."))} /></div></Tip>}
          <Button size="sm" variant="outline" onClick={() => ui.openTask(null)}><Plus />{tr("Task")}</Button>
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1">
        <div ref={setArea} className="flex min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto pb-4">
          {!plan ? <p className="m-auto flex items-center gap-2 py-10 text-[13px] text-muted-foreground"><Loader2 size={14} className="animate-spin" />{tr("Reading the branches…")}</p> : ready && !lines.length ? <Empty object="plante" title={tr("No branch to draw yet")} action={<Button variant="ink" onClick={() => ui.open("launch")}><Plus />{tr("Set up an agent")}</Button>}>{tr("Each task leaves from your branch here, and comes back to it when you commit it.")}</Empty>
            : <div className="my-auto grid gap-10 pt-2">{width > 0 && lines.map((l) => <Plan key={l.key} line={l} width={width} open={open} onOpen={pick} />)}</div>}
        </div>
        {shown && <Changes key={shown.id} t={shown} onClose={close} over={over} />}
      </div>
    </div>
  );
}
