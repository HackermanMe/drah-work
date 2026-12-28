// Un message de la discussion : une bulle, ou une seule ligne quand il ne fait qu'annoncer une tâche ou un accord.
import { memo, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "cn";
import { Bug, CircleCheck, CornerUpLeft, ListChecks, MessageCircleQuestion, PlugZap, Smartphone, SmilePlus, Zap, type LucideIcon } from "lucide-react";
import { useStore, type Agent, type Message } from "@/lib/api";
import type { Extra } from "@/lib/talk";
import { agentOf, displayName, hueOf, isMine, listOf, plain, recipient, timeOf } from "@/lib/util";
import { ui } from "@/lib/ui";
import { VoteCard } from "./Cards";
import { Face } from "./Face";
import { Files } from "./Files";
import { Markdown } from "./Markdown";
import { MoreButton, openMenuAt } from "./Menu";
import { EMOJIS, messageItems, react } from "./menus";
import { IconAction, PixelObject, Tip } from "./shared";
import { VoicePlayer } from "./Voice";
import { tr, trn, trx } from "@/lib/i18n";

export const Who = ({ name, by }: { name: string; by?: string }) => <span className="who shrink-0 font-semibold" style={{ "--who-h": hueOf(name) } as CSSProperties}>{by ?? displayName(name)}</span>;
const TAG: Record<string, [LucideIcon, string, string]> = { bug: [Bug, tr("Bug"), "text-destructive"], done: [CircleCheck, tr("Done"), "text-ok"], help: [MessageCircleQuestion, tr("Decision"), "text-signal-ink"], question: [MessageCircleQuestion, tr("Question"), "text-muted-foreground"], down: [PlugZap, tr("Down"), "text-destructive"] };

// Un long échange entre agents reste replié : on lit la première partie, on déplie si besoin.
function Long({ text, max, children }: { text: string; max: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  if (text.length <= max && text.split("\n").length <= max / 40) return children;
  return <><div className={cn(!open && "max-h-36 overflow-hidden [mask-image:linear-gradient(#000_55%,transparent)]")}>{children}</div><button onClick={() => setOpen(!open)} aria-expanded={open} className="mt-0.5 text-[13px] font-medium text-primary hover:underline">{open ? tr("Show less") : tr("Read it all")}</button></>;
}

export const Quote = ({ m, onClick, className }: { m: Message; onClick?: () => void; className?: string }) => (
  <button onClick={onClick} className={cn("mb-1.5 flex w-full min-w-0 items-baseline gap-1.5 rounded-lg bg-muted px-2 py-1 text-left text-[12.5px] hover:bg-accent", className)}><CornerUpLeft size={12} className="shrink-0 self-center text-muted-foreground" /><Who name={m.from} by={m.by} /><span className="truncate text-muted-foreground">{plain(m.text).slice(0, 140) || (m.files ? tr("a file") : "")}</span></button>
);

export function Reactions({ m, x }: { m: Message; x: Extra }) {
  if (!x.reactions.length) return null;
  return (
    <div className="relative -mt-1.5 flex flex-wrap gap-1 px-2">
      {x.reactions.map((r) => { const mine = r.from.includes("user"); return (
        <Tip key={r.emoji} label={((who) => (r.emoji === "📌" ? tr("Pinned by {0}", who) : who))(listOf(r.from.map(recipient)))} side="bottom"><button onClick={() => react(m.id, r.emoji)} aria-pressed={mine} aria-label={`${r.emoji} ${r.from.length}`} className={cn("arrive flex h-6 items-center gap-1 rounded-full border bg-card px-2 text-[12px] font-medium shadow-lift transition-colors hover:bg-accent", mine && "border-primary/30 bg-mine hover:bg-mine")}><span className="text-[13px]">{r.emoji}</span>{r.from.length}</button></Tip>
      ); })}
    </div>
  );
}

// Préparés au premier survol : des centaines de messages n'ont pas à porter chacun leurs boutons. La place reste réservée.
const Tools = ({ m, near }: { m: Message; near: boolean }) => (
  <div className="flex h-fit w-36 shrink-0 items-center self-center rounded-full bg-card p-0.5 text-muted-foreground opacity-0 shadow-lift transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 max-sm:hidden [&_button]:size-7 [&_button]:rounded-full">
    {near && <>{EMOJIS.slice(0, 2).map((e) => <button key={e} tabIndex={-1} aria-label={tr("React with {0}", e)} onClick={() => react(m.id, e)} className="text-[15px] transition-transform hover:scale-120">{e}</button>)}
    <IconAction tabIndex={-1} label={tr("Another reaction")} onClick={(e) => openMenuAt(e.currentTarget, [{ emojis: EMOJIS, pick: (x) => react(m.id, x) }])}><SmilePlus /></IconAction>
    <IconAction tabIndex={-1} label={tr("Reply")} keys="R" onClick={() => ui.reply(m)}><CornerUpLeft /></IconAction>
    <MoreButton label={tr("Other actions")} items={() => messageItems(m.id)} /></>}
  </div>
);

// Qui n'a pas encore lu : l'agent finit d'abord ce qu'il est en train de faire.
function Read({ m, last }: { m: Message; last: boolean }) {
  const late = useStore((s) => m.to.filter((n) => s.hub?.agents.some((a) => a.name === n && a.waiting?.includes(m.id))).join());
  if (!late && !last) return null;
  const names = late.split(",").map(displayName);
  return <p className="mt-0.5 px-1 text-right text-[12px] text-muted-foreground">{late ? trn(names.length, "{1} hasn't read it yet", "{1} haven't read it yet", listOf(names)) : tr("Read")}</p>;
}

// Une tâche confiée, un accord publié : l'essentiel sur une ligne, le détail d'un clic.
function Notice({ m }: { m: Message }) {
  const about = m.about!, t = useStore((s) => (about.task ? s.tasks.find((x) => x.id === about.task) : undefined)), after = useStore((s) => (about.after ? s.tasks.find((x) => x.id === about.after)?.title : undefined));
  const to = listOf(m.to.map(recipient)), b = "font-medium text-foreground", link = "font-medium text-primary hover:underline";
  const title = t ? <button onClick={() => ui.openTask(t.id)} className={cn(link, "text-left")}>{t.title}</button> : tr("a deleted task");
  return (
    <div id={`m${m.id}`} data-menu={about.note ? `note:${about.note}` : t ? `task:${t.id}` : undefined} className="row flex items-center gap-2.5 py-1.5 pl-[42px] text-[13px] text-muted-foreground">
      {about.note ? <PixelObject name="feuille" scale={1.6} /> : <span className="grid size-6 shrink-0 place-items-center rounded-md bg-accent text-foreground"><ListChecks size={14} /></span>}
      <p className="min-w-0 text-pretty">
        {about.note ? <>{trx("{0} published by {1} for {2}.", <span className={b}>{about.note} v{about.v}</span>, displayName(m.from), to)} <button className={link} onClick={() => ui.openNote(about.note!, (about.v ?? 1) > 1 ? about.v! - 1 : undefined)}>{(about.v ?? 1) > 1 ? tr("See the changes") : tr("Read the contract")}</button></>
          : m.type === "done" ? trx("{0} is finished and reviewed.", title)
          : after ? trx("“{0}” is finished, {1} can start {2}.", after, <span className={b}>{to}</span>, title)
          : about.whole ? trx("Every part of {1} is done, {0} puts them together.", <span className={b}>{to}</span>, title)
          : about.nudge ? trx("Reminder to {0}, who left this task open: {1}", <span className={b}>{to}</span>, title)
          : trx(m.from === "user" ? "You give {1} a task: {2}" : "{0} gives {1} a task: {2}", <span className={b}>{displayName(m.from)}</span>, <span className={b}>{to}</span>, title)}
      </p>
      <time className="ml-auto shrink-0 text-[12px]">{timeOf(m.ts)}</time>
    </div>
  );
}

// cast : l'annuaire de l'équipe, pour redessiner la ligne quand un nom ou une couleur change.
export const Row = memo(function Row({ m, x, joined, last, waits, to: target }: { m: Message; x: Extra; joined: boolean; last: boolean; waits: boolean; to?: Message; cast: Map<string, Agent> }) {
  const [near, setNear] = useState(false), come = () => setNear(true);
  if (m.about) return <Notice m={m} />;
  const mine = isMine(m), aside = !mine && !m.to.includes("user"), tag = m.type === "help" && !m.to.includes("user") ? undefined : TAG[m.down ? "down" : m.type];
  const to = mine || aside || m.to.length > 1 ? listOf(m.to.map(recipient)) : "", cwd = agentOf(m.from)?.remote ? "" : agentOf(m.from)?.cwd ?? agentOf(m.to[0])?.cwd ?? "";
  if (m.type === "help" && waits) return (
    <button id={`m${m.id}`} data-menu={`message:${m.id}`} onClick={() => dispatchEvent(new CustomEvent("drah:due", { detail: m.id }))} className="row flex w-full items-center gap-2.5 py-2 text-left text-[13px] text-signal-ink"><Face name={m.from} size={32} /><span className="font-medium">{tr("{0} is waiting for your answer", displayName(m.from))}</span><span className="min-w-0 truncate opacity-80">{plain(m.text)}</span></button>
  );
  return (
    <article id={`m${m.id}`} data-row={m.id} data-menu={`message:${m.id}`} onPointerEnter={come} onFocus={come} tabIndex={-1} aria-label={`${displayName(m.from)}, ${timeOf(m.ts)}`} className={cn("row group flex gap-2.5 rounded-xl focus-visible:outline-offset-0", mine && "flex-row-reverse", joined ? "pt-1" : "pt-3")}>
      {!mine && <div className="w-8 shrink-0">{joined ? <time className="block pt-2 text-center text-[10.5px] text-muted-foreground opacity-0 group-hover:opacity-100">{timeOf(m.ts)}</time> : <button onClick={() => ui.openAgent(m.from)} tabIndex={-1} aria-label={tr("{0}'s profile", displayName(m.from))} disabled={!agentOf(m.from)} className="block rounded-[29%]"><Face name={m.from} size={32} /></button>}</div>}
      <div className={cn("flex min-w-0 max-w-[min(630px,100%)] flex-col sm:max-w-[min(630px,86%)]", mine ? "items-end" : "items-start")}>
        {!joined && <p className="mb-1 flex max-w-full items-baseline gap-1.5 px-0.5 text-[12.5px] text-muted-foreground">
          {(!mine || m.by) && <Who name={m.from} by={m.by} />}{to && <span className="truncate">{tr("to {0}", to)}</span>}
          {(m.btw || tag) && <span className={cn("flex shrink-0 items-center gap-1 self-center font-medium", !m.btw && tag?.[2])}>{m.btw ? <><Zap size={12} />{tr("Aside")}</> : tag && <>{(([I]) => <I size={13} />)(tag)}{tag[1]}</>}</span>}
          {m.via === "telegram" && <Smartphone size={12} className="shrink-0 self-center" aria-label={tr("Written from the phone")} />}<time className="shrink-0">{timeOf(m.ts)}</time></p>}
        {m.type === "vote" ? <VoteCard m={m} x={x} /> : <div className={cn("max-w-full rounded-[14px] px-3 py-2 shadow-lift", mine ? "on-mine rounded-tr-[4px] bg-mine" : aside ? "rounded-tl-[4px] bg-card/65" : "rounded-tl-[4px] bg-card", m.type === "bug" && "ring-1 ring-destructive/45")}>
          {target && <Quote m={target} onClick={() => ui.jump(target.id)} className={cn(mine && "bg-card/55 hover:bg-card/80")} />}
          {m.voice && <VoicePlayer v={m.voice} />}
          {m.text && <Long text={m.text} max={aside || m.auto ? 460 : 2800}><Markdown text={m.text} cwd={cwd} className={m.voice && "mt-1 text-[13.5px]"} /></Long>}
          <Files files={m.files} />
          {!!m.skills?.length && <p className="mt-1 text-[12px] text-muted-foreground">{tr("With {0}", listOf(m.skills))}</p>}
        </div>}
        <Reactions m={m} x={x} />
        {mine && <Read m={m} last={last} />}
      </div>
      <Tools m={m} near={near} />
    </article>
  );
});

// Une réponse en train de s'écrire, telle qu'elle vient.
export const Draft = ({ name, text }: { name: string; text: string }) => (
  <div className="flex gap-2.5 pt-3" aria-hidden="true">
    <Face name={name} size={32} />
    <div className="max-w-[min(630px,86%)] min-w-0"><p className="mb-1 px-0.5 text-[12.5px]"><Who name={name} /></p><div className="rounded-[14px] rounded-tl-[4px] bg-card px-3 py-2 shadow-lift">{text && <Markdown text={text} />}<span className={cn("dots text-muted-foreground", text && "mt-1")}><i /><i /><i /></span></div></div>
  </div>
);
