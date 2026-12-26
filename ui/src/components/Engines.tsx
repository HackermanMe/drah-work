// Les abonnements : lequel fait travailler qui, ce qu'il en reste, comment en ajouter un.
import { useEffect, useState } from "react";
import { RadioGroup } from "radix-ui";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { actions, useStore, type Agent, type Engine, type Quota } from "@/lib/api";
import { engineName, listOf, displayName, shareText, SPAN, percent, top, when } from "@/lib/util";
import { ui } from "@/lib/ui";
import { Faces } from "./Face";
import { Code, run, Tip } from "./shared";
import { tr, trn } from "@/lib/i18n";

const NONE: Engine[] = [], NOBODY: Agent[] = [];
// Gemini CLI n'accepte plus que les comptes d'entreprise : seuls ceux qui l'ont déjà le voient.
export const useEngines = () => (useStore((s) => s.hub?.engines) ?? NONE).filter((e) => e.installed || e.id !== "gemini");
const missing = (e: Engine, refused?: Record<string, string>) => (!e.installed ? tr("to add") : refused?.[e.id] ? tr("to reconnect") : "");

// Un outil s'installe et se connecte une fois, dans un terminal. De retour sur la page, il apparaît tout seul.
export const Setup = ({ e, className }: { e: Engine; className?: string }) => (
  <div className={cn("arrive grid gap-2 rounded-xl bg-muted p-3 text-[13.5px]", className)}>
    <p className="text-pretty">{e.installed ? <>{tr("{0} isn't connected to your account. In a terminal:", e.label)}</> : <>{tr("You need {0}. In {1}, install {2} then sign in:", e.plan, e.install.startsWith("irm") ? "PowerShell" : tr("a terminal"), e.label)}</>}</p>
    {!e.installed && <Code text={e.install} className="bg-card" />}
    <Code text={e.login} className="bg-card" />
    <p className="text-[12.5px] text-muted-foreground">{tr("Then come back to this page, it will show up on its own.")}</p>
  </div>
);

// Sur quel abonnement un nouvel agent travaille.
export function EnginePicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const list = useEngines(), refused = useStore((s) => s.hub?.usage.refused), plans = useStore((s) => s.hub?.usage.plans), e = list.find((x) => x.id === value), note = e && [shareText(plans?.[e.id]), e.note].filter(Boolean).join(" ");
  return (
    <div className="grid gap-2">
      <RadioGroup.Root value={value} onValueChange={onChange} aria-label={tr("Plan")} className="grid grid-cols-[repeat(auto-fit,minmax(118px,1fr))] gap-2">
        {list.map((x) => (
          <RadioGroup.Item key={x.id} value={x.id} className="rounded-xl px-3 py-2 text-left ring-1 ring-border transition-shadow hover:ring-input data-[state=checked]:bg-mine data-[state=checked]:ring-2 data-[state=checked]:ring-primary">
            <span className="block text-[14px] leading-snug font-medium">{x.name}</span><span className={cn("block text-[12.5px]", missing(x, refused) ? "font-medium text-primary" : "text-muted-foreground")}>{missing(x, refused) || x.label}</span>
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
      {e && missing(e, refused) ? <Setup e={e} /> : note && <p className="text-[12.5px] text-pretty text-muted-foreground">{note}</p>}
    </div>
  );
}

// ---------- Ce qu'il en reste ----------
const span = (q: Quota) => SPAN[q.id]?.[0] ?? q.id;
const Meter = ({ q, label, className }: { q: Quota; label: string; className?: string }) => (
  <span role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(q.used * 100)} className={cn("block h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted", className)}>
    <span className={cn("block h-full rounded-full transition-[width] duration-500", q.used >= 0.9 ? "bg-destructive" : "bg-primary")} style={{ width: `${Math.max(3, q.used * 100)}%` }} />
  </span>
);

// Dans la colonne de gauche : pour chaque abonnement au travail, sa fenêtre la plus entamée.
export function Gauge() {
  const plans = useStore((s) => s.hub?.usage.plans), limits = useStore((s) => s.hub?.usage.limits);
  const working = useStore((s) => (s.hub?.agents ?? NOBODY).filter((a) => a.hosted && !a.remote).map((a) => a.engine || "claude").join());
  return Object.entries(plans ?? {}).map(([id, all]) => {
    const l = all.filter((q) => !q.group), most = top(l), stop = limits?.find((x) => x.engine === id && !x.scope), name = engineName(id);
    if (!most || !(stop || working.split(",").includes(id))) return null;
    const tip = stop ? tr("Limit reached, starts again {0}", when(stop.until)) : l.map((q) => `${tr("{0}: {1}", span(q), percent(q.used))}${q.until ? tr(", starts again {0}", when(q.until)) : ""}`).join(". ");
    return (
      <Tip key={id} label={tip} side="top"><button onClick={() => ui.open("settings", "plans")} className="flex w-full items-center gap-2 rounded-[10px] px-2 py-1 text-[12px] text-rail-muted hover:bg-rail-on/70 hover:text-rail-foreground">
        <span className="min-w-13 shrink-0 text-left">{name}</span><Meter q={stop ? { ...most, used: 1 } : most} label={tr("Share of the {0} plan used", name)} className="bg-rail-on [&>span]:bg-rail-foreground/70" /><span className="min-w-8 shrink-0 text-right">{stop ? when(stop.until) : percent(most.used)}</span>
      </button></Tip>
    );
  });
}

const Meters = ({ of, list }: { of: string; list: Quota[] }) => <dl className="grid gap-2 text-[13px]">{list.map((q) => (
  <div key={q.id} className="flex flex-wrap items-center gap-x-3"><dt className="w-16 text-muted-foreground">{span(q)}</dt><dd className="flex min-w-32 flex-1 items-center gap-3"><Meter q={q} label={`${of}, ${span(q).toLowerCase()}`} /><span className="w-11 text-right font-medium">{percent(q.used)}</span></dd><dd className="w-52 text-muted-foreground max-sm:w-full max-sm:pl-19">{q.until ? tr("starts again {0}", when(q.until)) : ""}</dd></div>
))}</dl>;

function Plan({ e, reading }: { e: Engine; reading: boolean }) {
  const usage = useStore((s) => s.hub?.usage), agents = useStore((s) => s.hub?.agents) ?? NOBODY, [open, setOpen] = useState(false);
  const crew = agents.filter((a) => !a.remote && a.hosted && (a.engine || "claude") === e.id).map((a) => a.name), what = missing(e, usage?.refused), windows = usage?.plans[e.id] ?? [], groups = [...new Set(windows.map((q) => q.group))], stops = usage?.limits.filter((l) => l.engine === e.id) ?? [];
  return (
    <section className="grid gap-3 border-t pt-4">
      <div className="flex min-h-9 items-center gap-3">
        <div className="min-w-0 flex-1"><h3 className="text-[15px] leading-snug font-semibold">{e.name}</h3><p className="text-[13px] text-pretty text-muted-foreground">{e.label}{!what && `, ${crew.length ? trn(crew.length, "{0} agent", "{0} agents") : tr("ready")}`}</p></div>
        {crew.length > 0 && <Faces names={crew} size={24} />}
        {what && <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>{e.installed ? tr("Reconnect") : tr("Add")}</Button>}
      </div>
      {what && open && <Setup e={e} />}
      {groups.map((g) => <div key={g ?? ""} className="grid gap-1.5">{g && <p className="text-[13px]">{tr("{0} models, counted separately", g)}</p>}<Meters of={g ?? e.name} list={windows.filter((q) => q.group === g)} /></div>)}
      {!what && !windows.length && <p className="text-[13px] text-pretty text-muted-foreground">{reading ? tr("Reading the share used…") : /gemini|antigravity/.test(e.id) ? tr("{0} doesn't give the share used for this account.", e.label) : tr("The share used will show up after its next job.")}</p>}
      {stops.map((l) => <div key={l.scope} className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13.5px]"><p className="min-w-0 flex-1 basis-56 text-pretty">{((what) => (l.waiting.length ? tr("{0}: {1}.", what, trn(l.waiting.length, "{1} picks up again {2}", "{1} pick up again {2}", listOf(l.waiting.map(displayName)), when(l.until))) : `${what}.`))(l.scope ? tr("{0} limit reached", l.scope[0].toUpperCase() + l.scope.slice(1)) : tr("Limit reached"))}</p><Tip label={tr("If you changed accounts or bought credits")}><Button variant="outline" size="sm" onClick={() => run(actions.limits({ engine: e.id, scope: l.scope, action: "retry" }), tr("Trying again."))}>{tr("Try again")}</Button></Tip></div>)}
      {e.note && !what && <p className="text-[12.5px] text-pretty text-muted-foreground">{e.note}</p>}
    </section>
  );
}

export function Plans() {
  const list = useEngines(), [reading, setReading] = useState(true);
  useEffect(() => { actions.readUsage().catch(() => {}).finally(() => setReading(false)); }, []);
  return <div className="grid gap-5"><p className="pr-8 text-pretty">{tr("Each agent works with the plan you give it, the one already connected on this computer. You can mix them: Claude for the server, Gemini for the website.")}</p>{list.map((e) => <Plan key={e.id} e={e} reading={reading} />)}</div>;
}
