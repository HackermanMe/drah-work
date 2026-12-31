// La colonne de gauche : les étages de l'immeuble, puis qui est à celui-ci et ce que chacun fait.
import { useEffect, useState } from "react";
import { cn } from "cn";
import { Building2, CircleQuestionMark, Copy, Plus, Search, Settings2 } from "lucide-react";
import { actions, crewOf, getStore, guestsOf, useCrew, useStore, type Agent } from "@/lib/api";
import { displayName, doing, isActive, isPaused, projectHue, projectLabel, type Tone } from "@/lib/util";
import { ui, useUi } from "@/lib/ui";
import { Gauge } from "./Engines";
import { Face } from "./Face";
import { giveTo, lookAt } from "./Floor";
import { addItems, agentItems, projectItems } from "./menus";
import { MoreButton, openMenuAt } from "./Menu";
import { confirmAction, copy, Keys, run, Tip } from "./shared";
import { tr, trn } from "@/lib/i18n";

export function useNow(ms = 30_000) { const [n, setN] = useState(Date.now); useEffect(() => { const t = setInterval(() => setN(Date.now()), ms); return () => clearInterval(t); }, [ms]); return n; }

const LIT: Record<Tone, string> = { active: "#ffd45e", calm: "#ffffff70", you: "#ffa42e", off: "#ffffff26", bad: "#ff8d7a" };
// Un étage vu de la rue : une fenêtre par agent, allumée quand il travaille.
export function Windows({ project, crew, size = 1 }: { project: string; crew: Agent[]; size?: number }) {
  const cells = [...crew.slice(0, 6).map((a) => LIT[doing(a).tone]), ...Array(Math.max(0, 3 - crew.length)).fill("#ffffff14")];
  return (
    <span aria-hidden="true" className="grid shrink-0 grid-cols-3 gap-[3px] rounded-lg p-[5px]" style={{ background: `oklch(0.55 0.12 ${projectHue(project)})`, zoom: size }}>
      {cells.map((c, i) => <i key={i} className="h-[9px] w-[7px] rounded-[1px] transition-colors duration-500" style={{ background: c }} />)}
    </span>
  );
}
export const mood = (crew: Agent[]) => {
  const n = crew.filter(isActive).length;
  return n ? tr("{0} at work", n) : !crew.length ? tr("nobody yet") : crew.every(isPaused) ? tr("everyone's asleep") : tr("all quiet");
};
const Pill = ({ n, label, you }: { n: number; label: string; you?: boolean }) => <span aria-label={label} className={cn("ml-auto grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full px-1.5 text-[11px] font-semibold", you ? "bg-signal text-signal-key" : "bg-rail-foreground/18 text-rail-foreground")}>{n}</span>;

function FloorRow({ p }: { p: string }) {
  const hub = useStore((s) => s.hub), here = useStore((s) => s.project === p), unseen = useStore((s) => s.unseen[p] ?? 0), view = useUi((u) => u.view), away = view === "tower" || view === "guide", on = here && !away;
  const crew = crewOf(hub, p), asks = (hub?.questions.filter((q) => q.project === p).length ?? 0) + (hub?.approvals.filter((x) => crew.some((a) => a.name === x.agent)).length ?? 0);
  return (
    <li className="group relative" data-menu={`project:${p}`}>
      <button onClick={() => ui.project(p, away ? "chat" : undefined)} aria-current={on ? "page" : undefined}
        className={cn("flex w-full items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left transition-colors hover:bg-rail-on/70", on && "bg-rail-on hover:bg-rail-on")}>
        <Windows project={p} crew={crew} />
        <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] leading-tight font-medium">{projectLabel(p)}</span><span className={cn("block truncate text-[12px] leading-snug text-rail-muted", on && "text-rail-foreground/80")}>{mood(crew)}</span></span>
        {asks > 0 ? <Pill n={asks} label={trn(asks, "{0} decision to make", "{0} decisions to make")} you /> : unseen > 0 && !on && <Pill n={unseen} label={trn(unseen, "{0} unread message", "{0} unread messages")} />}
      </button>
      <MoreButton label={tr("Actions for {0}", projectLabel(p))} items={() => projectItems(p)} className={cn("absolute top-1/2 right-1.5 -translate-y-1/2 bg-rail-on text-rail-foreground opacity-0 group-hover:opacity-100 hover:bg-rail hover:text-rail-foreground focus-visible:opacity-100", (asks > 0 || unseen > 0) && "group-hover:opacity-0 focus-visible:opacity-100")} />
    </li>
  );
}

function MateRow({ a, now }: { a: Agent; now: number }) {
  const on = useUi((u) => u.agent === a.name), { text, tone } = doing(a), mins = a.stateSince && isActive(a) ? Math.floor((now - a.stateSince) / 60_000) : 0, [over, setOver] = useState(false);
  return (
    <li className={cn("group relative rounded-[10px]", over && "ring-2 ring-rail-foreground")} data-menu={`agent:${a.name}`} onMouseEnter={() => lookAt(a.name)}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); giveTo(a.name, e.dataTransfer, getStore().tasks); }}>
      <button onClick={() => (on ? ui.closeAgent() : ui.openAgent(a.name))} aria-pressed={on} className={cn("flex w-full items-center gap-2.5 rounded-[10px] px-2 py-1 text-left transition-colors hover:bg-rail-on/70", on && "bg-rail-on hover:bg-rail-on")}>
        <Face name={a.name} size={30} className={cn(isPaused(a) && "opacity-70")} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 text-[13px] leading-tight font-medium"><span className="truncate">{displayName(a.name)}</span>{a.remote && <span className="truncate rounded border border-rail-on px-1 text-[10.5px] font-normal text-rail-muted" title={tr("On the computer {0}", a.remote)}>{a.remote}</span>}</span>
          <span className={cn("flex gap-1.5 text-[12px] leading-snug text-rail-muted", tone === "you" && "font-medium text-signal", tone === "bad" && "text-[#ff9d8c]")} title={text}><span className="truncate">{text}</span>{mins > 0 && <span className="shrink-0 opacity-75 group-hover:invisible">{mins < 60 ? `${mins} min` : `${Math.floor(mins / 60)} h`}</span>}</span>
        </span>
      </button>
      <MoreButton label={tr("Actions for {0}", displayName(a.name))} items={() => agentItems(a.name)} className="absolute top-1/2 right-1.5 -translate-y-1/2 bg-rail-on text-rail-foreground opacity-0 group-hover:opacity-100 hover:bg-rail hover:text-rail-foreground focus-visible:opacity-100" />
    </li>
  );
}

// Une personne reliée depuis une autre machine.
const GuestRow = ({ id, machine, here }: { id: string; machine: string; here: boolean }) => (
  <li data-menu={`agent:${id}`} onMouseEnter={() => lookAt(id)}>
    <button onClick={() => ui.write({ to: [id] })} title={tr("Write to {0}", displayName(id))} className="flex w-full items-center gap-2.5 rounded-[10px] px-2 py-1 text-left transition-colors hover:bg-rail-on/70">
      <Face name={id} size={30} className={cn(!here && "opacity-70")} />
      <span className="min-w-0 flex-1"><span className="block truncate text-[13px] leading-tight font-medium">{displayName(id)}</span><span className="block truncate text-[12px] leading-snug text-rail-muted">{here ? tr("on {0}", machine) : tr("not connected")}</span></span>
    </button>
  </li>
);

const Title = ({ children, label, onAdd }: { children: string; label: string; onAdd: (el: HTMLElement) => void }) => (
  <div className="flex items-center px-2 pt-4 pb-1"><h2 className="flex-1 text-[12.5px] font-medium text-rail-muted">{children}</h2>
    <Tip label={label}><button aria-label={label} onClick={(e) => onAdd(e.currentTarget)} className="grid size-6 place-items-center rounded-md text-rail-muted hover:bg-rail-on hover:text-rail-foreground"><Plus size={15} /></button></Tip></div>
);

// Une version plus récente : elle s'installe seule dès que personne ne travaille, ou tout de suite si l'utilisateur le demande.
function Update() {
  const u = useStore((s) => s.hub?.update), at = useStore((s) => s.hub?.agents.filter(isActive).length ?? 0);
  if (!u) return null;
  const now = async () => { if (!at || await confirmAction({ title: tr("Update now?"), description: trn(at, "{0} agent is working. It stops for a few seconds, then picks up where it was.", "{0} agents are working. They stop for a few seconds, then pick up where they were."), action: tr("Update") })) run(actions.update()); };
  return (
    <div className="arrive mb-2 rounded-[10px] bg-rail-on/60 px-2.5 py-2 text-[12.5px]" role="status">
      <p className="font-medium">{u.step === "installing" ? tr("Installing version {0}…", u.version) : tr("Version {0} is ready", u.version)}</p>
      {u.step === "waiting" && <p className="mt-0.5 text-pretty text-rail-muted">{tr("It installs itself as soon as the team takes a break.")} <button onClick={now} className="font-medium text-rail-foreground underline underline-offset-2">{tr("Now")}</button></p>}
      {u.step === "installing" && <p className="mt-0.5 text-pretty text-rail-muted">{tr("The page comes back on its own.")}</p>}
      {u.step === "manual" && <p className="mt-0.5 text-pretty text-rail-muted">{tr("To install it, in a terminal:")} <button onClick={() => copy(u.command!, tr("Command copied."))} title={tr("Copy")} className="mt-1.5 flex w-full items-center gap-2 rounded-md bg-rail px-2 py-1.5 text-left font-mono text-[11.5px] leading-snug text-rail-foreground"><span className="min-w-0 flex-1 wrap-break-word">{u.command}</span><Copy size={13} className="shrink-0 text-rail-muted" /></button></p>}
    </div>
  );
}

const LIST = "grid grid-cols-[minmax(0,1fr)] gap-0.5";
export function Rail() {
  const hub = useStore((s) => s.hub), project = useStore((s) => s.project), crew = useCrew(), now = useNow(), view = useUi((u) => u.view);
  const alone = hub?.agents.filter((a) => !a.project && !a.lead && !a.remote) ?? [];
  const foot = "grid size-8 place-items-center rounded-lg text-rail-muted hover:bg-rail-on hover:text-rail-foreground";
  return (
    <div className="on-rail flex h-full w-full flex-col bg-rail px-2.5 pt-3 pb-2 text-rail-foreground">
      <button onClick={() => ui.palette(true)} className="flex h-9 shrink-0 items-center gap-2 rounded-[10px] bg-rail-on/60 px-2.5 text-left text-[13px] text-rail-muted hover:bg-rail-on hover:text-rail-foreground"><Search size={15} />{tr("Search or act")}<Keys keys="Ctrl K" className="ml-auto [&_kbd]:bg-rail [&_kbd]:text-rail-muted" /></button>
      <div className="-mx-1 min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-1 pb-2">
        <Title label={tr("Add a floor")} onAdd={() => ui.open("project")}>{tr("Floors")}</Title>
        <ul className={LIST}>{hub?.projects.map((p) => <FloorRow key={p} p={p} />)}</ul>
        {(hub?.projects.length ?? 0) > 1 && <button onClick={() => ui.go("tower")} aria-current={view === "tower" ? "page" : undefined} className={cn("mt-0.5 flex w-full items-center gap-2.5 rounded-[10px] px-2 py-1.5 text-left text-[13px] text-rail-muted hover:bg-rail-on/70 hover:text-rail-foreground", view === "tower" && "bg-rail-on text-rail-foreground")}><span className="grid w-[37px] place-items-center"><Building2 size={17} /></span>{tr("The whole building")}</button>}
        {project && view !== "tower" && <>
          <Title label={tr("Add to this floor")} onAdd={(el) => openMenuAt(el, addItems())}>{tr("On this floor")}</Title>
          <ul className={LIST}>{crew.map((a) => <MateRow key={a.name} a={a} now={now} />)}{guestsOf(hub, project).map((g) => <GuestRow key={g.id} {...g} />)}
            {hub && !crew.length && <li><button onClick={() => ui.open("launch")} className="w-full rounded-[10px] border border-dashed border-rail-on px-3 py-2.5 text-left text-[13px] text-rail-muted hover:border-rail-muted hover:text-rail-foreground">{tr("Set up your first agent")}</button></li>}</ul>
        </>}
        {alone.length > 0 && <details className="mt-3"><summary className="rounded-md px-2 py-1 text-[12.5px] text-rail-muted hover:text-rail-foreground">{trn(alone.length, "{0} agent without a floor", "{0} agents without a floor")}</summary><ul className={cn(LIST, "mt-1")}>{alone.map((a) => <MateRow key={a.name} a={a} now={now} />)}</ul></details>}
      </div>
      <Update />
      <div className="shrink-0 border-t border-rail-on pt-2"><Gauge /></div>
      <div className="flex shrink-0 items-center gap-1">
        <button onClick={() => ui.open("settings", "you")} data-menu="agent:user" className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[10px] px-2 py-1 text-left text-[13px] font-medium hover:bg-rail-on/70"><Face name="user" size={28} /><span className="truncate">{displayName("user")}</span></button>
        <Tip label={tr("Guide")} side="top"><button onClick={() => ui.go("guide")} aria-label={tr("Guide")} className={foot}><CircleQuestionMark size={17} /></button></Tip>
        <Tip label={tr("Settings")} side="top"><button onClick={() => ui.open("settings")} aria-label={tr("Settings")} className={foot}><Settings2 size={17} /></button></Tip>
      </div>
    </div>
  );
}
