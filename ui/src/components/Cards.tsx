// Ce qui se décide : un vote entre agents, une question qui t'attend, une autorisation à donner. L'ambre ne sert qu'à ce qui dépend de toi.
import { useEffect, useMemo, useState } from "react";
import { cn } from "cn";
import { Check, ChevronLeft, ChevronRight, ShieldQuestion, Vote } from "lucide-react";
import { actions, useStore, type Approval, type HubState, type Message } from "@/lib/api";
import type { Extra } from "@/lib/talk";
import { ago, displayName, plural, projectLabel, recipient, timeOf } from "@/lib/util";
import { ui } from "@/lib/ui";
import { Face, Faces } from "./Face";
import { Files } from "./Files";
import { Markdown } from "./Markdown";
import { confirmAction, IconAction, run } from "./shared";

// ---------- Vote ----------
export function VoteCard({ m, x }: { m: Message; x: Extra }) {
  const options = m.options ?? [], v = x.verdict, won = v && !v.advice ? v.choice : undefined;
  const ballots = [{ from: m.from, choice: 0, why: "" }, ...x.ballots.filter((b) => b.from !== m.from || b.why)].filter((b, i, l) => l.findLastIndex((y) => y.from === b.from) === i), missing = m.to.filter((n) => !ballots.some((b) => b.from === n));
  // Un choix déjà adopté a pu être appliqué : on prévient avant de le changer.
  const choose = async (i: number) => {
    if (i === won) return;
    if (won !== undefined && !(await confirmAction({ title: `Passer à « ${options[i].label} » ?`, description: `L'équipe a peut-être déjà appliqué « ${options[won].label} ». ${displayName(m.from)} et les votants sont prévenus et adaptent ce qui est fait.`, action: "Changer la décision" }))) return;
    run(actions.vote(m.id, i));
  };
  return (
    <section aria-label={`Vote : ${m.text}`} className="w-[min(520px,100%)] rounded-[14px] rounded-tl-[4px] bg-card p-3 shadow-lift sm:min-w-[420px]">
      <div className="mb-2 flex items-start gap-2"><Vote size={16} className="mt-0.5 shrink-0 text-primary" /><div className="min-w-0 flex-1 font-semibold"><Markdown text={m.text} /></div>
        {v ? <span className="flex shrink-0 items-center gap-1 text-[12.5px] font-medium text-ok"><Check size={14} />{v.advice ? "Avis donné" : v.from === "user" ? "Tranché par toi" : "Adopté"}</span> : <span className="shrink-0 text-[12.5px] text-muted-foreground">jusqu'à {timeOf(m.until ?? m.ts)}</span>}</div>
      <div className="grid gap-1.5">
        {options.map((o, i) => { const votes = ballots.filter((b) => b.choice === i), why = votes.filter((b) => b.why); return (
          <button key={i} onClick={() => choose(i)} aria-pressed={i === won} aria-label={`${o.label}, ${plural(votes.length, "voix").replace("voixs", "voix")}. ${i === won ? "Adopté" : v ? "Changer pour ce choix" : "Trancher pour ce choix"}`} className={cn("group/o relative overflow-hidden rounded-lg bg-muted px-2.5 py-1.5 text-left transition-colors hover:bg-accent", v && i !== won && "text-muted-foreground")}>
            <i className={cn("absolute inset-y-0 left-0 w-full origin-left transition-transform duration-500", i === won || !v ? "bg-mine" : "bg-mine/45")} style={{ transform: `scaleX(${votes.length / Math.max(1, ballots.length)})` }} />
            <span className="relative flex min-h-6 items-center gap-2"><span className={cn("min-w-0 flex-1", i === won && "font-semibold")}>{o.label}</span><span className="hidden shrink-0 text-[12px] text-primary group-hover/o:inline">{i === won ? "" : v ? "Changer" : "Trancher"}</span><span className="[--around:var(--muted)]"><Faces names={votes.map((b) => b.from)} /></span></span>
            {why.map((b) => <span key={b.from} className="relative block text-[12.5px] text-muted-foreground">{displayName(b.from)} : {b.why}</span>)}
          </button>
        ); })}
      </div>
      {!v && <p className="mt-2 text-[12.5px] text-muted-foreground">{missing.length ? `On attend ${missing.map(displayName).join(", ")}. ` : ""}Tu peux trancher tout de suite.</p>}
    </section>
  );
}

// ---------- Ce qui t'attend ----------
export type Due = { key: string; agent: string; project: string | null } & ({ x: Approval; m?: undefined } | { m: Message; x?: undefined });
const duesOf = (hub: HubState | null, asked: Map<number, Message>, project?: string | null): Due[] => {
  const all: Due[] = [
    ...(hub?.approvals ?? []).map((x) => ({ key: x.id, agent: x.agent, project: hub!.agents.find((a) => a.name === x.agent)?.project ?? null, x })), // un agent bloqué passe d'abord
    ...(hub?.questions ?? []).flatMap((q) => { const m = asked.get(q.id); return m ? [{ key: `q${q.id}`, agent: m.from, project: m.project, m }] : []; }),
  ];
  return project === undefined ? all : all.filter((d) => (d.project || null) === project);
};
export function useDues(project?: string | null): Due[] {
  const approvals = useStore((s) => s.hub?.approvals), questions = useStore((s) => s.hub?.questions), asked = useStore((s) => s.asked), hub = useStore((s) => s.hub);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- hub change à chaque activité ; seules les demandes comptent ici
  return useMemo(() => duesOf(hub, asked, project), [approvals, questions, asked, project]);
}

const settle = (d: Due, n: number): Promise<unknown> | undefined => {
  if (d.x) return n > 1 ? undefined : run(actions.approve(d.x.id, n === 0), n ? "Refusé." : "Autorisé.");
  const o = d.m.options?.[n];
  return o && run(actions.send({ to: [d.m.from], text: o.label, reply_to: d.m.id, type: "answer", project: d.m.project }), `« ${o.label.slice(0, 60)} » envoyé à ${displayName(d.m.from)}.`);
};
// Touches 1 à 4 : la carte affichée au-dessus du champ. Une demi-seconde de garde évite de répondre à une carte qui vient d'apparaître.
let live: { d: Due; at: number } | null = null;
export const answerLive = (n: number) => !!live && performance.now() - live.at > 600 && !!settle(live.d, n);

export function DueCard({ d, active, pager, className, onReply }: { d: Due; active?: boolean; pager?: React.ReactNode; className?: string; onReply?: () => void }) {
  const [busy, setBusy] = useState(false), project = useStore((s) => s.project), m = d.m;
  useEffect(() => { if (!active) return; const mine = (live = { d, at: performance.now() }); return () => { if (live === mine) live = null; }; }, [d.key, active]); // eslint-disable-line react-hooks/exhaustive-deps -- la même demande garde son délai
  const pick = async (n: number) => { setBusy(true); await settle(d, n); setBusy(false); };
  const options = d.x ? [{ label: "Autoriser" }, { label: "Refuser" }] : m!.options ?? [];
  return (
    <section aria-label={`${displayName(d.agent)} attend ta décision`} className={cn("flex gap-3 rounded-2xl border border-signal-line bg-signal-soft p-3 text-foreground [--around:var(--signal-soft)]", className)}>
      <Face name={d.agent} size={34} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-2">
          <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 text-[12.5px] text-signal-ink">{d.x && <ShieldQuestion size={14} />}<span className="font-semibold">{displayName(d.agent)}</span>{d.x ? "demande ton accord pour :" : "te demande"}{d.project !== project && d.project && <span>à l'étage {projectLabel(d.project)}</span>}<span className="opacity-80">{ago(d.x?.ts ?? m!.ts)}</span></p>{pager}</div>
        {d.x ? <details className="mt-0.5 text-[13.5px]"><summary className="truncate font-mono text-[13px]">{d.x.summary}</summary><pre className="mt-1.5 max-h-40 overflow-auto rounded-lg bg-card/70 p-2 font-mono text-[12.5px] whitespace-pre-wrap [overflow-wrap:anywhere]">{d.x.detail}</pre></details>
          : <div className="mt-0.5 max-h-[38dvh] overflow-y-auto"><Markdown text={m!.text} className={m!.text.length < 160 && !m!.text.includes("\n") ? "text-[15px] font-semibold" : ""} /><Files files={m!.files} /></div>}
        <div className={cn("mt-2 flex flex-wrap items-stretch gap-2", busy && "pointer-events-none opacity-60")} role="group" aria-label="Réponses">
          {options.map((o, i) => (
            <button key={o.label} disabled={busy} onClick={() => pick(i)} className="flex min-h-8 max-w-full items-center gap-2 rounded-[10px] border border-signal-line bg-card py-1 pr-3 pl-1.5 text-left text-[13.5px] leading-snug font-medium transition-[background-color,scale] hover:bg-signal/25 active:scale-[.98]">
              <span className={cn("key shrink-0", active ? "bg-signal text-signal-key" : "invisible -ml-4")}>{i + 1}</span><span className="min-w-0">{o.label}{"recommended" in o && o.recommended && <span className="ml-2 text-[12px] font-normal text-signal-ink">conseillé</span>}{"detail" in o && o.detail && <span className="block text-[12.5px] font-normal text-muted-foreground">{o.detail}</span>}</span>
            </button>
          ))}
          {m && <button onClick={() => { onReply?.(); if (m.project && m.project !== project) ui.project(m.project, "chat"); ui.reply(m); }} className={cn("min-h-8 rounded-[10px] px-2.5 text-[13.5px] font-medium text-signal-ink hover:bg-signal/25", !options.length && "border border-signal-line bg-card")}>{options.length ? "Répondre autrement" : `Répondre à ${recipient(m.from)}`}</button>}
        </div>
      </div>
    </section>
  );
}

// Posée au-dessus du champ de message : toujours au même endroit, une décision à la fois.
export function Dock() {
  const project = useStore((s) => s.project), dues = useDues(project), [key, setKey] = useState("");
  useEffect(() => { const h = (e: Event) => setKey(`q${(e as CustomEvent<number>).detail}`); addEventListener("bridge:due", h); return () => removeEventListener("bridge:due", h); }, []);
  if (!dues.length) return null;
  const i = Math.max(0, dues.findIndex((d) => d.key === key)), d = dues[i], to = (n: number) => setKey(dues[(i + n + dues.length) % dues.length].key);
  return <DueCard key={d.key} d={d} active className="arrive mb-2 shadow-lift" pager={dues.length > 1 && (
    <span className="-my-1 flex shrink-0 items-center text-[12.5px] text-signal-ink [&_button]:hover:bg-signal/25"><IconAction label="Précédente" onClick={() => to(-1)}><ChevronLeft /></IconAction>{i + 1} sur {dues.length}<IconAction label="Suivante" onClick={() => to(1)}><ChevronRight /></IconAction></span>
  )} />;
}
