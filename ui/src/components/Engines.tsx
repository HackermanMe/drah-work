// Les abonnements : lequel fait travailler qui, ce qu'il en reste, comment en ajouter un.
import { useState } from "react";
import { RadioGroup } from "radix-ui";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { actions, useStore, type Agent, type Engine, type Quota } from "@/lib/api";
import { engineName, listOf, displayName, plural, when } from "@/lib/util";
import { ui } from "@/lib/ui";
import { Faces } from "./Face";
import { Code, run, Tip } from "./shared";

const NONE: Engine[] = [], NOBODY: Agent[] = [];
// Gemini CLI n'accepte plus que les comptes d'entreprise : seuls ceux qui l'ont déjà le voient.
export const useEngines = () => (useStore((s) => s.hub?.engines) ?? NONE).filter((e) => e.installed || e.id !== "gemini");
const missing = (e: Engine, refused?: Record<string, string>) => (!e.installed ? "à ajouter" : refused?.[e.id] ? "à reconnecter" : "");

// Un outil s'installe et se connecte une fois, dans un terminal. De retour sur la page, il apparaît tout seul.
export const Setup = ({ e, className }: { e: Engine; className?: string }) => (
  <div className={cn("arrive grid gap-2 rounded-xl bg-muted p-3 text-[13.5px]", className)}>
    <p className="text-pretty">{e.installed ? <>{e.label} n'est pas connecté à ton compte. Dans un terminal :</> : <>Il te faut {e.plan}. Dans {e.install.startsWith("irm") ? "PowerShell" : "un terminal"}, installe {e.label} puis connecte-toi :</>}</p>
    {!e.installed && <Code text={e.install} className="bg-card" />}
    <Code text={e.login} className="bg-card" />
    <p className="text-[12.5px] text-muted-foreground">Reviens ensuite sur cette page, il apparaîtra tout seul.</p>
  </div>
);

// Sur quel abonnement un nouvel agent travaille.
export function EnginePicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const list = useEngines(), refused = useStore((s) => s.hub?.usage.refused), e = list.find((x) => x.id === value);
  return (
    <div className="grid gap-2">
      <RadioGroup.Root value={value} onValueChange={onChange} aria-label="Abonnement" className="grid grid-cols-[repeat(auto-fit,minmax(118px,1fr))] gap-2">
        {list.map((x) => (
          <RadioGroup.Item key={x.id} value={x.id} className="rounded-xl px-3 py-2 text-left ring-1 ring-border transition-shadow hover:ring-input data-[state=checked]:bg-mine data-[state=checked]:ring-2 data-[state=checked]:ring-primary">
            <span className="block text-[14px] leading-snug font-medium">{x.name}</span><span className={cn("block text-[12.5px]", missing(x, refused) ? "font-medium text-primary" : "text-muted-foreground")}>{missing(x, refused) || x.label}</span>
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
      {e && missing(e, refused) ? <Setup e={e} /> : e?.note && <p className="text-[12.5px] text-pretty text-muted-foreground">{e.note}</p>}
    </div>
  );
}

// ---------- Ce qu'il en reste ----------
const SPAN: Record<Quota["id"], string> = { five_hour: "5 heures", seven_day: "Semaine" };
export const percent = (used: number) => `${Math.round(used * 100)} %`;
const Meter = ({ q, label, className }: { q: Quota; label: string; className?: string }) => (
  <span role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(q.used * 100)} className={cn("block h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted", className)}>
    <span className={cn("block h-full rounded-full transition-[width] duration-500", q.used >= 0.9 ? "bg-destructive" : "bg-primary")} style={{ width: `${Math.max(3, q.used * 100)}%` }} />
  </span>
);

// Dans la colonne de gauche : la part la plus entamée, d'un coup d'œil.
export function Gauge() {
  const plans = useStore((s) => s.hub?.usage.plans), limits = useStore((s) => s.hub?.usage.limits), list = Object.entries(plans ?? {}).filter(([, l]) => l.length);
  return list.map(([id, l]) => {
    const top = l.reduce((a, b) => (b.used > a.used ? b : a)), stop = limits?.find((x) => x.engine === id && !x.scope), name = engineName(id);
    const tip = stop ? `Limite atteinte, repart ${when(stop.until)}` : l.map((q) => `${SPAN[q.id]} : ${percent(q.used)}${q.until ? `, repart ${when(q.until)}` : ""}`).join(". ");
    return (
      <Tip key={id} label={tip} side="top"><button onClick={() => ui.open("settings", "plans")} className="flex w-full items-center gap-2 rounded-[10px] px-2 py-1 text-[12px] text-rail-muted hover:bg-rail-on/70 hover:text-rail-foreground">
        <span className="shrink-0">{name}</span><Meter q={stop ? { ...top, used: 1 } : top} label={`Part utilisée de l'abonnement ${name}`} className="bg-rail-on [&>span]:bg-rail-foreground/70" /><span className="shrink-0">{stop ? when(stop.until) : percent(top.used)}</span>
      </button></Tip>
    );
  });
}

function Plan({ e }: { e: Engine }) {
  const usage = useStore((s) => s.hub?.usage), agents = useStore((s) => s.hub?.agents) ?? NOBODY, [open, setOpen] = useState(false);
  const crew = agents.filter((a) => !a.remote && a.hosted && (a.engine || "claude") === e.id).map((a) => a.name), what = missing(e, usage?.refused), windows = usage?.plans[e.id] ?? [], stops = usage?.limits.filter((l) => l.engine === e.id) ?? [];
  return (
    <section className="grid gap-3 border-t pt-4">
      <div className="flex min-h-9 items-center gap-3">
        <div className="min-w-0 flex-1"><h3 className="text-[15px] leading-snug font-semibold">{e.name}</h3><p className="text-[13px] text-pretty text-muted-foreground">{e.label}{!what && `, ${crew.length ? plural(crew.length, "agent") : "prêt"}`}</p></div>
        {crew.length > 0 && <Faces names={crew} size={24} />}
        {what && <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>{e.installed ? "Reconnecter" : "Ajouter"}</Button>}
      </div>
      {what && open && <Setup e={e} />}
      {windows.length > 0 && <dl className="grid gap-2 text-[13px]">{windows.map((q) => (
        <div key={q.id} className="flex flex-wrap items-center gap-x-3"><dt className="w-16 text-muted-foreground">{SPAN[q.id]}</dt><dd className="flex min-w-32 flex-1 items-center gap-3"><Meter q={q} label={`${e.name}, ${SPAN[q.id].toLowerCase()}`} /><span className="w-11 text-right font-medium">{percent(q.used)}</span></dd><dd className="w-44 text-muted-foreground max-sm:pl-19">{q.until ? `repart ${when(q.until)}` : ""}</dd></div>
      ))}</dl>}
      {stops.map((l) => <div key={l.scope} className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13.5px]"><p className="min-w-0 flex-1 basis-56 text-pretty">Limite{l.scope && ` ${l.scope[0].toUpperCase()}${l.scope.slice(1)}`} atteinte{l.waiting.length > 0 && <> : {listOf(l.waiting.map(displayName))} {l.waiting.length > 1 ? "reprennent" : "reprend"} {when(l.until)}</>}.</p><Tip label="Si tu as changé de compte ou acheté des crédits"><Button variant="outline" size="sm" onClick={() => run(actions.limits({ engine: e.id, scope: l.scope, action: "retry" }), "Nouvel essai.")}>Réessayer</Button></Tip></div>)}
      {e.note && !what && <p className="text-[12.5px] text-pretty text-muted-foreground">{e.note}</p>}
    </section>
  );
}

export function Plans() {
  const list = useEngines();
  return <div className="grid gap-5"><p className="pr-8 text-pretty">Chaque agent travaille avec l'abonnement que tu lui donnes, celui qui est déjà connecté sur cet ordinateur. Tu peux les mélanger : Claude pour le serveur, Gemini pour le site.</p>{list.map((e) => <Plan key={e.id} e={e} />)}</div>;
}
