// Ce qui se décide : un vote entre agents, une question qui t'attend, une autorisation à donner. L'ambre ne sert qu'à ce qui dépend de toi.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { cn } from "cn";
import { Check, ChevronLeft, ChevronRight, Hourglass, RotateCcw, ShieldQuestion, Vote } from "lucide-react";
import { actions, getStore, useStore, type Approval, type Back, type Choice, type HubState, type Limit, type Message } from "@/lib/api";
import type { Extra } from "@/lib/talk";
import { ago, displayName, engineName, listOf, projectLabel, recipient, timeOf, usedText, when } from "@/lib/util";
import { getUi, ui } from "@/lib/ui";
import { Face, Faces } from "./Face";
import { Files } from "./Files";
import { Markdown } from "./Markdown";
import { confirmAction, IconAction, run } from "./shared";
import { tr, trn, trx } from "@/lib/i18n";

// ---------- Vote ----------
export function VoteCard({ m, x }: { m: Message; x: Extra }) {
  const options = m.options ?? [], v = x.verdict, won = v && !v.advice ? v.choice : undefined;
  const ballots = [{ from: m.from, choice: 0, why: "" }, ...x.ballots.filter((b) => b.from !== m.from || b.why)].filter((b, i, l) => l.findLastIndex((y) => y.from === b.from) === i), missing = m.to.filter((n) => !ballots.some((b) => b.from === n));
  // Un choix déjà adopté a pu être appliqué : on prévient avant de le changer.
  const choose = async (i: number) => {
    if (i === won) return;
    if (won !== undefined && !(await confirmAction({ title: tr("Switch to “{0}”?", options[i].label), description: tr("The team may have already applied “{0}”. {1} and the voters are told, and they adapt what is done.", options[won].label, displayName(m.from)), action: tr("Change the decision") }))) return;
    run(actions.vote(m.id, i));
  };
  return (
    <section aria-label={tr("Vote: {0}", m.text)} className="w-[min(520px,100%)] rounded-[14px] rounded-tl-[4px] bg-card p-3 shadow-lift sm:min-w-[420px]">
      <div className="mb-2 flex items-start gap-2"><Vote size={16} className="mt-0.5 shrink-0 text-primary" /><div className="min-w-0 flex-1 font-semibold"><Markdown text={m.text} /></div>
        {v ? <span className="flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-ok"><Check size={14} />{v.advice ? tr("Opinion given") : v.from === "user" ? tr("Decided by you") : tr("Adopted")}</span> : <span className="shrink-0 text-[12.5px] text-muted-foreground">{tr("until {0}", timeOf(m.until ?? m.ts))}</span>}</div>
      <div className="grid gap-1.5">
        {options.map((o, i) => { const votes = ballots.filter((b) => b.choice === i), why = votes.filter((b) => b.why); return (
          <button key={i} onClick={() => choose(i)} aria-pressed={i === won} aria-label={`${o.label}, ${trn(votes.length, "{0} vote", "{0} votes")}. ${i === won ? tr("Adopted") : v ? tr("Change to this option") : tr("Decide for this option")}`} className={cn("group/o relative overflow-hidden rounded-lg bg-muted px-2.5 py-1.5 text-left transition-colors hover:bg-accent", v && i !== won && "text-muted-foreground")}>
            <i className={cn("absolute inset-y-0 left-0 w-full origin-left transition-transform duration-500", i === won || !v ? "bg-mine" : "bg-mine/45")} style={{ transform: `scaleX(${votes.length / Math.max(1, ballots.length)})` }} />
            <span className="relative flex min-h-6 items-center gap-2"><span className={cn("min-w-0 flex-1", i === won && "font-semibold")}>{o.label}</span><span className="hidden shrink-0 text-[12px] text-primary group-hover/o:inline">{i === won ? "" : v ? tr("Change") : tr("Decide")}</span><span className="[--around:var(--muted)]"><Faces names={votes.map((b) => b.from)} /></span></span>
            {why.map((b) => <span key={b.from} className="relative block text-[12.5px] text-muted-foreground">{tr("{0}:", displayName(b.from))} {b.why}</span>)}
          </button>
        ); })}
      </div>
      {!v && <p className="mt-2 text-[12.5px] text-muted-foreground">{`${missing.length ? `${tr("Waiting for {0}.", missing.map(displayName).join(", "))} ` : ""}${tr("You can decide right away.")}`}</p>}
    </section>
  );
}

// ---------- Ce qui t'attend : un accord à donner, une question, un abonnement à sa limite, un abonnement revenu ----------
export interface Due { key: string; agent?: string; floors: (string | null)[]; x?: Approval; m?: Message; limit?: Limit; back?: Back }
function duesOf(hub: HubState | null, asked: Map<number, Message>, project?: string | null): Due[] {
  if (!hub) return [];
  const at = (n: string) => hub.agents.find((a) => a.name === n)?.project ?? null;
  const all: Due[] = [ // ce qui bloque du monde passe d'abord
    ...hub.usage.limits.filter((l) => !l.seen && l.waiting.length).map((limit) => ({ key: `l${limit.engine}${limit.scope}`, floors: limit.waiting.map(at), limit })),
    ...hub.approvals.map((x) => ({ key: x.id, agent: x.agent, floors: [at(x.agent)], x })),
    ...hub.questions.flatMap((q) => { const m = asked.get(q.id); return m ? [{ key: `q${q.id}`, agent: m.from, floors: [m.project || null], m }] : []; }),
    ...hub.usage.back.map((back) => ({ key: `b${back.engine}`, floors: back.agents.map(at), back })),
  ];
  return project === undefined ? all : all.filter((d) => d.floors.includes(project));
}
export function useDues(project?: string | null): Due[] {
  const approvals = useStore((s) => s.hub?.approvals), questions = useStore((s) => s.hub?.questions), usage = useStore((s) => s.hub?.usage), asked = useStore((s) => s.asked), hub = useStore((s) => s.hub);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- hub change à chaque activité ; seules les demandes comptent ici
  return useMemo(() => duesOf(hub, asked, project), [approvals, questions, usage, asked, project]);
}

type Reply = Choice & { ok: string; send: () => Promise<unknown> };
const all = (names: string[]) => listOf(names.map(displayName));
function repliesOf({ x, m, limit, back }: Due): Reply[] {
  if (x) return [{ label: tr("Allow"), ok: tr("Allowed."), send: () => actions.approve(x.id, true) }, { label: tr("Deny"), ok: tr("Denied."), send: () => actions.approve(x.id, false) },
    ...(x.machine ? [{ label: tr("Allow everything from {0} for 1 h", x.machine), ok: tr("Allowed for an hour."), send: () => actions.approve(x.id, true, true) }] : [])];
  if (m) return (m.options ?? []).map((o) => ({ ...o, ok: tr("“{0}” sent to {1}.", o.label.slice(0, 60), displayName(m.from)), send: () => actions.send({ to: [m.from], text: o.label, reply_to: m.id, type: "answer", project: m.project }) }));
  if (limit) return [{ label: tr("Wait"), ok: tr("OK, back {0}.", when(limit.until)), send: () => actions.limits({ engine: limit.engine, scope: limit.scope, action: "wait" }) },
    ...limit.others.map((to) => ({ label: tr("Switch to {0}", engineName(to)), detail: usedText(getStore().hub?.usage.plans[to]), ok: trn(limit.waiting.length, "{1} continues on {2}.", "{1} continue on {2}.", all(limit.waiting), engineName(to)), send: () => actions.limits({ engine: limit.engine, scope: limit.scope, action: "switch", to }) }))];
  if (back) return [{ label: tr("Put back on {0}", engineName(back.engine)), recommended: true, ok: trn(back.agents.length, "{1} is back on {2}.", "{1} are back on {2}.", all(back.agents), engineName(back.engine)), send: () => actions.limits({ engine: back.engine, action: "back" }) },
    { label: tr("Leave it as is"), ok: tr("Nothing changes."), send: () => actions.limits({ engine: back.engine, action: "stay" }) }];
  return [];
}
// Dans la discussion, la réponse se voit déjà dans le fil : pas de notification en plus.
const settle = (d: Due, n: number) => { const r = repliesOf(d)[n], seen = d.m && getUi().view === "chat" && getStore().project === d.m.project; return r && run(r.send(), seen ? undefined : r.ok); };
// Touches 1 à 4 : la carte affichée au-dessus du champ. Une demi-seconde de garde évite de répondre à une carte qui vient d'apparaître.
let live: { d: Due; at: number } | null = null;
export const answerLive = (n: number) => !!live && performance.now() - live.at > 600 && !!settle(live.d, n);

export function DueCard({ d, active, pager, className, onReply }: { d: Due; active?: boolean; pager?: ReactNode; className?: string; onReply?: () => void }) {
  const [busy, setBusy] = useState(false), project = useStore((s) => s.project), { m, x, limit, back } = d, away = d.agent && !d.floors.includes(project) ? d.floors[0] : null;
  useEffect(() => { if (!active) return; const mine = (live = { d, at: performance.now() }); return () => { if (live === mine) live = null; }; }, [d.key, active]); // eslint-disable-line react-hooks/exhaustive-deps -- la même demande garde son délai
  const pick = async (n: number) => { setBusy(true); await settle(d, n); setBusy(false); };
  const options = repliesOf(d), plain = "min-h-8 rounded-[10px] px-2.5 text-[13.5px] font-medium text-signal-ink hover:bg-signal/25";
  const go = (f: () => void) => () => { onReply?.(); f(); };
  return (
    <section aria-label={d.agent ? tr("{0} is waiting for your decision", displayName(d.agent)) : tr("A plan is waiting for your decision")} className={cn("flex gap-3 rounded-2xl border border-signal-line bg-signal-soft p-3 text-foreground [--around:var(--signal-soft)]", className)}>
      {d.agent ? <Face name={d.agent} size={34} /> : <span className="grid size-[34px] shrink-0 place-items-center rounded-[29%] bg-signal/30 text-signal-ink">{back ? <RotateCcw size={18} /> : <Hourglass size={18} />}</span>}
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 text-[12.5px] text-signal-ink">{x && <ShieldQuestion size={14} />}
            {d.agent ? <><span className="font-semibold">{displayName(d.agent)}</span>{x?.from ? tr("gets a request from {0}. Your go-ahead?", !x.machine || x.from === `user@${x.machine}` ? recipient(x.from) : `${recipient(x.from)} (${x.machine})`) : x ? tr("asks for your go-ahead:") : tr("asks you")}{away && <span>{tr("on the floor {0}", projectLabel(away))}</span>}<span className="opacity-80">{ago(x?.ts ?? m!.ts)}</span></>
              : trx(limit ? "Your {0} plan has reached its limit" : "Your {0} plan is available again", <span className="font-semibold">{engineName((limit ?? back)!.engine)}</span>)}</p>{pager}</div>
        {x?.from && <div className="mt-0.5 max-h-[38dvh] overflow-y-auto"><Markdown text={x.detail} /><Files files={x.files} /></div>}
        {x && !x.from && <details className="mt-0.5 text-[13.5px]"><summary className="truncate font-mono text-[13px]">{x.summary}</summary><pre className="mt-1.5 max-h-40 overflow-auto rounded-lg bg-card/70 p-2 font-mono text-[12.5px] whitespace-pre-wrap [overflow-wrap:anywhere]">{x.detail}</pre></details>}
        {m && <div className="mt-0.5 max-h-[38dvh] overflow-y-auto"><Markdown text={m.text} className={m.text.length < 160 && !m.text.includes("\n") ? "text-[15px] font-semibold" : ""} /><Files files={m.files} /></div>}
        {limit && <><p className="mt-0.5 text-[15px] font-semibold text-pretty">{trn(limit.waiting.length, "{1} picks up again {2}", "{1} pick up again {2}", all(limit.waiting), when(limit.until))}</p><p className="text-[13.5px] text-pretty">{`${tr("Nothing is lost.")}${limit.scope ? ` ${tr("Only the {0} model is blocked.", limit.scope[0].toUpperCase() + limit.scope.slice(1))}` : limit.others.length > 0 ? ` ${tr("Another plan can take over, with the same tasks and the latest messages.")}` : ""}`}</p></>}
        {back && <p className="mt-0.5 text-[15px] font-semibold text-pretty">{trn(back.agents.length, "{1} is working elsewhere in the meantime", "{1} are working elsewhere in the meantime", all(back.agents))}</p>}
        <div className={cn("mt-2 flex flex-wrap items-stretch gap-2", busy && "pointer-events-none opacity-60")} role="group" aria-label={tr("Answers")}>
          {options.map((o, i) => (
            <button key={o.label} disabled={busy} onClick={() => pick(i)} className="flex min-h-8 max-w-full items-center gap-2 rounded-[10px] border border-signal-line bg-card py-1 pr-3 pl-1.5 text-left text-[13.5px] leading-snug font-medium transition-[background-color,scale] hover:bg-signal/25 active:scale-[.98]">
              <span className={cn("key shrink-0", active && i < 4 ? "bg-signal text-signal-key" : "invisible -ml-4")}>{i + 1}</span><span className="min-w-0">{o.label}{o.recommended && <span className="ml-2 text-[12px] font-normal text-signal-ink">{tr("recommended")}</span>}{o.detail && <span className="block text-[12.5px] font-normal text-muted-foreground">{o.detail}</span>}</span>
            </button>
          ))}
          {m && <button onClick={go(() => { if (m.project && m.project !== project) ui.project(m.project, "chat"); ui.reply(m); })} className={cn(plain, !options.length && "border border-signal-line bg-card")}>{options.length ? tr("Answer something else") : tr("Answer {0}", recipient(m.from))}</button>}
          {limit?.scope && <button onClick={go(() => ui.openAgent(limit.waiting[0], "options"))} className={plain}>{tr("Change its model")}</button>}
          {limit && !limit.others.length && <button onClick={go(() => ui.open("settings", "plans"))} className={plain}>{tr("Add a plan")}</button>}
        </div>
      </div>
    </section>
  );
}

// Posée au-dessus du champ de message : toujours au même endroit, une décision à la fois.
export function Dock() {
  const project = useStore((s) => s.project), dues = useDues(project), [key, setKey] = useState("");
  useEffect(() => { const h = (e: Event) => setKey(`q${(e as CustomEvent<number>).detail}`); addEventListener("drah:due", h); return () => removeEventListener("drah:due", h); }, []);
  if (!dues.length) return null;
  const i = Math.max(0, dues.findIndex((d) => d.key === key)), d = dues[i], to = (n: number) => setKey(dues[(i + n + dues.length) % dues.length].key);
  return <DueCard key={d.key} d={d} active className="arrive mb-2 shadow-lift" pager={dues.length > 1 && (
    <span className="-my-1 flex shrink-0 items-center text-[12.5px] text-signal-ink [&_button]:hover:bg-signal/25"><IconAction label={tr("Previous")} onClick={() => to(-1)}><ChevronLeft /></IconAction>{tr("{0} of {1}", i + 1, dues.length)}<IconAction label={tr("Next")} onClick={() => to(1)}><ChevronRight /></IconAction></span>
  )} />;
}
