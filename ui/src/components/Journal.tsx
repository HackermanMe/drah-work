// Le journal : ce que chacun fait maintenant, puis ses tours de travail, résumés en une phrase et dépliables pas à pas.
import { memo, useMemo, useState, type ReactNode } from "react";
import { cn } from "cn";
import { ChevronRight, CircleAlert, Eye, Inbox, MessageCircle, PenLine, SquareTerminal, Wrench, type LucideIcon } from "lucide-react";
import { useCrew, useStore, type Agent } from "@/lib/api";
import { gist, stepKind, turnsOf, type Step, type Turn } from "@/lib/turns";
import { dayOf, displayName, doing, isActive, isPaused, lasting, listOf, money, named, plain, recipient, timeOf } from "@/lib/util";
import { ui } from "@/lib/ui";
import { Face } from "./Face";
import { Markdown } from "./Markdown";
import { useNow } from "./Rail";
import { Empty, Tip } from "./shared";
import { tr, trn } from "@/lib/i18n";

const ICON: Record<ReturnType<typeof stepKind>, LucideIcon> = { edit: PenLine, run: SquareTerminal, read: Eye, talk: MessageCircle, say: MessageCircle, error: CircleAlert, inbox: Inbox, other: Wrench };

export const StepRow = memo(function StepRow({ s }: { s: Step }) {
  const { a } = s, kind = stepKind(a), Icon = ICON[kind], bad = s.ok === false, [open, setOpen] = useState(false);
  if (kind === "say") return <div className="py-1.5 pl-[26px]"><Markdown text={a.text ?? ""} /></div>;
  const line = a.kind === "inbox" ? tr("Gets a message from {0}", listOf((a.from ?? []).map(recipient))) : s.n ? tr("{0} reads, the last one: {1}", s.n, a.summary?.replace(/^\S+ /, "")) : named(a.summary || a.text || a.tool || ""), more = kind === "run" ? String(a.input?.command ?? "") : "", detail = [more, s.out].filter(Boolean).join("\n\n");
  return (
    <div className={cn("text-[13px] text-muted-foreground", kind === "edit" && "text-foreground", bad && "text-destructive")}>
      <button disabled={!detail} aria-expanded={detail ? open : undefined} onClick={() => setOpen(!open)} className="flex w-full items-start gap-2.5 rounded-md py-[3px] text-left not-disabled:hover:text-foreground"><Icon size={14} className="mt-[3px] shrink-0" /><span className={cn("min-w-0 flex-1", !open && "truncate")}>{a.sub && <span className="mr-1.5 rounded bg-muted px-1.5 text-[12px]" title={tr("Sub-agent: {0}", a.sub)}>{a.sub}</span>}{line}</span>{bad && <span className="shrink-0 text-[12px]">{tr("failed")}</span>}<time className="shrink-0 text-[11.5px] text-muted-foreground">{timeOf(a.ts)}</time></button>
      {open && <pre className="mt-1 mb-2 ml-6 max-h-56 overflow-auto rounded-lg bg-muted p-2.5 font-mono text-[12px] text-foreground whitespace-pre-wrap [overflow-wrap:anywhere]">{detail}</pre>}
    </div>
  );
});

function summary(t: Turn): ReactNode {
  const g = gist(t), parts: string[] = [];
  if (g.files.length) parts.push(tr("edits {0}", listOf(g.files.length > 3 ? [...g.files.slice(0, 2), trn(g.files.length - 2, "{0} other file", "{0} other files")] : g.files)));
  if (g.runs) parts.push(trn(g.runs, "runs {0} command", "runs {0} commands"));
  if (g.talks) parts.push(trn(g.talks, "writes {0} message", "writes {0} messages"));
  if (g.reads && !g.files.length) parts.push(trn(g.reads, "reads {0} file", "reads {0} files"));
  return parts.length ? parts.join(", ") : "";
}

export const TurnCard = memo(function TurnCard({ t, face = true, full }: { t: Turn; face?: boolean; full?: boolean }) {
  const [open, setOpen] = useState(!!full), what = summary(t), said = plain(t.text), asked = t.from.join() === "user" ? tr("at your request") : t.from.length ? tr("at the request of {0}", listOf(t.from.map(recipient))) : "";
  const meta = <span className={cn("flex shrink-0 items-center gap-2 text-[12px] text-muted-foreground", !face && "mt-1")}>{t.live ? <span className="flex items-center gap-1.5 text-primary"><i className="working size-1.5 rounded-full bg-primary" />{tr("in progress")}</span> : <>{t.ms ? lasting(t.ms) : ""}{!!t.cost && <Tip label={tr("Estimated by Claude Code")}><span>{money(t.cost)}</span></Tip>}</>}<time>{timeOf(t.start)}</time></span>;
  if (!t.steps.length && !t.from.length) return <p className={cn("row flex items-center gap-3 py-1 text-[12.5px] text-muted-foreground", face && "pl-[42px]")}><span className="flex-1">{face && <span className="font-medium">{tr("{0}:", displayName(t.agent))} </span>}{t.text}</span><time>{timeOf(t.start)}</time></p>;
  return (
    <article className="row flex gap-2.5 py-1.5">
      {face && <button onClick={() => ui.openAgent(t.agent)} aria-label={tr("{0}'s profile", displayName(t.agent))} className="h-fit shrink-0 rounded-[29%]"><Face name={t.agent} size={32} /></button>}
      <div className="min-w-0 flex-1 rounded-2xl bg-card shadow-lift">
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-start gap-2 rounded-2xl px-3.5 py-2.5 text-left">
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline gap-x-1.5 text-[13.5px]">{face && <b className="font-semibold">{displayName(t.agent)}</b>}<span className={cn(!face && "font-medium first-letter:uppercase")}>{what || (t.live ? tr("is thinking") : tr("answers"))}</span>{asked && <span className="text-muted-foreground">{asked}</span>}</span>
            {!open && (t.bad ? <span className="line-clamp-2 text-[13px] text-destructive">{t.bad}</span> : said && <span className="line-clamp-2 text-[13px] text-muted-foreground">{said}</span>)}
            {!face && meta}
          </span>
          <span className="flex shrink-0 items-center gap-2 pt-0.5 text-muted-foreground">{face && meta}<ChevronRight size={14} className={cn("transition-transform", open && "rotate-90")} /></span>
        </button>
        {open && <div className="border-t px-3.5 py-2">{t.steps.map((s, i) => <StepRow key={i} s={s} />)}{!t.steps.length && <p className="py-1 text-[13px] text-muted-foreground">{said || tr("Nothing else to show.")}</p>}</div>}
      </div>
    </article>
  );
});

function Now({ a, now }: { a: Agent; now: number }) {
  const active = isActive(a), { text, tone } = doing(a);
  return (
    <button onClick={() => ui.openAgent(a.name)} data-menu={`agent:${a.name}`} className={cn("flex min-w-0 items-center gap-2.5 rounded-2xl bg-card px-3 py-2.5 text-left shadow-lift ring-1 ring-transparent transition-shadow hover:ring-input", isPaused(a) && "bg-card/65")}>
      <Face name={a.name} size={36} state className={cn(isPaused(a) && "opacity-70")} />
      <span className="min-w-0 flex-1"><span className="flex items-baseline gap-2"><b className="truncate text-[13.5px] font-semibold">{displayName(a.name)}</b>{active && !!a.stateSince && <span className="shrink-0 text-[12px] text-muted-foreground">{lasting(Math.max(1000, now - a.stateSince))}</span>}</span><span className={cn("block truncate text-[13px] text-muted-foreground first-letter:uppercase", active && "text-foreground", tone === "you" && "font-medium text-signal-ink", tone === "bad" && "text-destructive")} title={text}>{text}</span></span>
    </button>
  );
}

export function Journal() {
  const activity = useStore((s) => s.activity), ready = useStore((s) => s.ready), crew = useCrew(), now = useNow(1000), [who, setWho] = useState(""), [n, setN] = useState(60);
  const turns = useMemo(() => turnsOf(activity).reverse(), [activity]), list = turns.filter((t) => !who || t.agent === who), spent = crew.reduce((x, a) => x + (a.cost || 0), 0);
  if (ready && !activity.length && !crew.length) return <Empty object="chat2" title={tr("Nothing to tell yet")}>{tr("As soon as an agent works, you see here what it did, turn after turn.")}</Empty>;
  let day = "";
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-6">
      <div className="mx-auto max-w-[860px] pt-4 pb-10">
        <div className="mb-2 flex items-baseline gap-3"><h2 className="text-[15px] font-semibold">{tr("Right now")}</h2>{spent > 0 && <span className="text-[12.5px] text-muted-foreground" title={tr("Estimated by Claude Code, since each session was created")}>{tr("{0} for this team", money(spent))}</span>}</div>
        <div className="grid gap-2 sm:grid-cols-2">{[...crew].sort((a, b) => Number(isActive(b)) - Number(isActive(a))).map((a) => <Now key={a.name} a={a} now={now} />)}</div>
        <div className="mt-6 mb-1 flex min-h-8 items-center gap-3"><h2 className="flex-1 text-[15px] font-semibold">{tr("What happened")}</h2>{crew.length > 1 && <div className="flex gap-1" role="group" aria-label={tr("Filter by agent")}>{crew.map((a) => <Tip key={a.name} label={who === a.name ? tr("Show everyone") : tr("Only {0}", displayName(a.name))}><button aria-pressed={who === a.name} aria-label={tr("{0}'s activity", displayName(a.name))} onClick={() => setWho(who === a.name ? "" : a.name)} className={cn("rounded-[29%] transition-opacity", who && who !== a.name && "opacity-40", who === a.name && "ring-2 ring-primary ring-offset-2 ring-offset-background")}><Face name={a.name} size={24} /></button></Tip>)}</div>}</div>
        {list.slice(0, n).map((t) => { const d = dayOf(t.start), first = d !== day; day = d; return <div key={t.key}>{first && <p className="pt-3 pb-1 text-[12.5px] font-medium text-muted-foreground first-letter:uppercase">{d}</p>}<TurnCard t={t} /></div>; })}
        {!list.length && <p className="py-10 text-center text-muted-foreground">{tr("Nothing to show yet.")}</p>}
        {list.length > n && <button onClick={() => setN(n + 60)} className="mx-auto mt-3 block rounded-full px-4 py-1.5 text-[13px] font-medium text-primary hover:bg-accent">{tr("See earlier")}</button>}
      </div>
    </div>
  );
}
