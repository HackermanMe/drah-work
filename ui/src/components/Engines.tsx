// Les abonnements et les agents : lequel fait travailler qui, ce qu'il en reste, comment en ajouter un, même inconnu de Drah Work.
import { useEffect, useMemo, useState } from "react";
import { RadioGroup } from "radix-ui";
import { cn } from "cn";
import { ArrowUpRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { actions, useStore, type Agent, type Engine, type Quota } from "@/lib/api";
import { ago, engineName, listOf, displayName, shareText, SPAN, percent, upFront, when } from "@/lib/util";
import { ui } from "@/lib/ui";
import { Faces } from "./Face";
import { Code, confirmAction, Field, Pick, run, Tip, Toggle } from "./shared";
import { tr, trn } from "@/lib/i18n";

const NONE: Engine[] = [], NOBODY: Agent[] = [];
export const useEngines = () => { const all = useStore((s) => s.hub?.engines) ?? NONE; return useMemo(() => upFront(all), [all]); };
const missing = (e: Engine, refused?: Record<string, string>) => (!e.installed ? tr("to add") : refused?.[e.id] ? tr("to reconnect") : "");

// Un outil s'installe et se connecte une fois, dans un terminal. De retour sur la page, il apparaît tout seul. why : ce qu'il a répondu lui-même.
export function Setup({ e, why, className }: { e: Engine; why?: string; className?: string }) {
  const where = e.install.startsWith("irm") ? "PowerShell" : tr("a terminal");
  return (
    <div className={cn("arrive grid gap-2 rounded-xl bg-muted p-3 text-[13.5px]", className)}>
      <p className="text-pretty">{e.own && !e.installed ? tr("Its command wasn't found on this computer: {0}", e.login) : why || (e.installed ? tr("{0} isn't connected to your account. In a terminal:", e.label)
        : !e.install ? tr("Install {0} from its site, then sign in, in a terminal:", e.label) : e.plan ? tr("You need {0}. In {1}, install {2} then sign in:", e.plan, where, e.label) : tr("In {0}, install {1} then sign in:", where, e.label))}</p>
      {!e.installed && e.install && <Code text={e.install} className="bg-card" />}
      {!e.own && e.login && <Code text={e.login} className="bg-card" />}
      {!e.own && <p className="text-[12.5px] text-muted-foreground">{tr("Then come back to this page, it will show up on its own.")}{(!e.installed || why) && e.site && <> <a href={e.site} target="_blank" rel="noopener" className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline">{tr("Its site")}<ArrowUpRight size={13} /></a></>}</p>}
    </div>
  );
}

// Ces modèles n'ont pas d'outil à eux : OpenCode les fait travailler et garde la clé. Un modèle local se déclare dans ses réglages, sans connexion.
const VIA = [["glm", "GLM"], ["deepseek", "DeepSeek"], ["openrouter", "OpenRouter"], ["local", "Ollama, LM Studio"]];
function Via({ id, name }: { id: string; name: string }) {
  const e = useStore((s) => s.hub?.engines)?.find((x) => x.id === "opencode"), local = id === "local";
  return e ? <div className="grid gap-2"><Setup e={{ ...e, site: "https://opencode.ai/docs/providers/", login: local ? "" : e.login }} why={local ? tr("A model on your computer works through OpenCode. Install it, then add your model as its site explains. Each agent can have its own.") : tr("{0} works through OpenCode, which keeps your key. Install it, then sign in, in a terminal. Each agent can have its own model.", name)} />
    <p className="text-[12.5px] text-pretty text-muted-foreground">{tr("Already set up in Claude Code? Nothing to add: all your Claude agents use it.")}</p></div> : null;
}

// Un agent qu'on ne voit pas dans la liste : l'un de ceux que Drah Work connaît, ou n'importe quel autre, par la commande qui le met à l'écoute.
export function Another({ onAdded }: { onAdded?: (id: string) => void }) {
  const all = useStore((s) => s.hub?.engines) ?? NONE, tools = useStore((s) => s.hub?.settings.tools), others = all.filter((e) => e.acp && !e.own && !e.installed), [id, setId] = useState(""), [name, setName] = useState(""), [command, setCommand] = useState(""), [busy, setBusy] = useState(false), e = others.find((x) => x.id === id), via = VIA.find(([v]) => v === id);
  const add = async () => {
    setBusy(true);
    const r = await run(actions.saveSettings({ tools: [...(tools ?? []), { name, command }] }), tr("{0} is added.", name.trim()));
    setBusy(false);
    if (r) { setId(""); setName(""); setCommand(""); onAdded?.(r.tools.at(-1)!.id); }
  };
  return (
    <div className="grid gap-3">
      <Pick label={tr("Another agent")} value={id} onChange={setId} placeholder={tr("Which one do you use?")} options={[...VIA.map(([v, label]) => ({ id: v, label: v === "local" ? tr("On your computer: {0}", label) : label, group: tr("Models without their own tool") })), ...others.map((x) => ({ id: x.id, label: x.name, group: tr("Known by Drah Work") })), { id: "own", label: tr("It isn't in this list"), group: tr("Any other") }]} />
      {e && <Setup e={e} />}
      {via && <Via key={id} id={id} name={via[1]} />}
      {id === "own" && <div className="arrive grid gap-3 rounded-xl bg-muted p-3">
        <p className="text-[13.5px] text-pretty">{tr("Any agent that speaks the Agent Client Protocol works. Its documentation gives the command, often its name followed by acp.")}</p>
        <Field label={tr("Its name")}>{(x) => <Input id={x} value={name} maxLength={40} onChange={(ev) => setName(ev.target.value)} className="bg-card" />}</Field>
        <Field label={tr("Its command")}>{(x) => <Input id={x} value={command} maxLength={400} onChange={(ev) => setCommand(ev.target.value)} onKeyDown={(ev) => { if (ev.key === "Enter") { ev.preventDefault(); if (name.trim() && command.trim()) add(); } }} placeholder="my-agent acp" spellCheck={false} autoComplete="off" className="bg-card font-mono" />}</Field>
        <Button type="button" size="sm" className="w-fit" disabled={busy || !name.trim() || !command.trim()} onClick={add}><Plus />{tr("Add it")}</Button>
      </div>}
    </div>
  );
}

// Sous le modèle choisi : ce qu'il reste de cet abonnement, ou comment reconnecter son outil.
export function EngineNote({ id, why }: { id: string; why?: string }) {
  const e = useEngines().find((x) => x.id === id), refused = useStore((s) => s.hub?.usage.refused), plan = useStore((s) => s.hub?.usage.plans[id]), note = e && [shareText(plan), e.note].filter(Boolean).join(" ");
  return !e ? null : why || missing(e, refused) ? <Setup e={e} why={why} /> : note ? <p className="-mt-2 text-[12.5px] text-pretty text-muted-foreground">{note}</p> : null;
}

// Aucun outil sur cet ordinateur : lequel ajouter, et comment. why : l'outil choisi a répondu qu'il ne peut pas.
const tile = "rounded-xl px-3 py-2 text-left ring-1 ring-border transition-shadow hover:ring-input data-[state=checked]:bg-mine data-[state=checked]:ring-2 data-[state=checked]:ring-primary";
export function EnginePicker({ value, onChange, why }: { value: string; onChange: (id: string) => void; why?: string }) {
  const list = useEngines(), refused = useStore((s) => s.hub?.usage.refused), plans = useStore((s) => s.hub?.usage.plans), e = list.find((x) => x.id === value), note = e && [shareText(plans?.[e.id]), e.note].filter(Boolean).join(" ");
  return (
    <div className="grid gap-2">
      <RadioGroup.Root value={value} onValueChange={onChange} aria-label={tr("Plan")} className="grid grid-cols-[repeat(auto-fit,minmax(118px,1fr))] gap-2">
        {list.map((x) => { const need = missing(x, refused); return (
          <RadioGroup.Item key={x.id} value={x.id} className={tile}>
            <span className="block truncate text-[14px] leading-snug font-medium">{x.name}</span><span className={cn("block truncate text-[12.5px]", need ? "font-medium text-primary" : "text-muted-foreground")}>{need || (x.label === x.name ? tr("ready") : x.label)}</span>
          </RadioGroup.Item>
        ); })}
        <RadioGroup.Item value="" className={tile}><span className="block truncate text-[14px] leading-snug font-medium">{tr("Another agent")}</span><span className="block truncate text-[12.5px] text-muted-foreground">{tr("Copilot, Cursor…")}</span></RadioGroup.Item>
      </RadioGroup.Root>
      {!e ? <Another onAdded={onChange} /> : why || missing(e, refused) ? <Setup e={e} why={why} /> : note && <p className="text-[12.5px] text-pretty text-muted-foreground">{note}</p>}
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

// Durée d'une fenêtre, en heures. Un nom inconnu commence par sa durée : « 24 h ».
const hours = (q: Quota) => ({ five_hour: 5, seven_day: 168, month: 720 })[q.id] ?? (parseInt(q.id, 10) || 0);
const Ring = ({ q, label }: { q: Quota; label: string }) => (
  <svg viewBox="0 0 16 16" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(q.used * 100)} className="size-4 shrink-0 -rotate-90" fill="none" strokeWidth={3}>
    <circle cx={8} cy={8} r={6} className="stroke-rail-on" /><circle cx={8} cy={8} r={6} pathLength={100} strokeDasharray={`${Math.max(3, q.used * 100)} 100`} className={cn("transition-[stroke-dasharray] duration-500", q.used >= 0.9 ? "stroke-[#ff9d8c]" : "stroke-rail-foreground/80")} />
  </svg>
);

// Dans la colonne de gauche : pour chaque abonnement au travail, sa fenêtre la plus courte en barre (les cinq heures) et la longue en anneau (la semaine).
export function Gauge() {
  const plans = useStore((s) => s.hub?.usage.plans), limits = useStore((s) => s.hub?.usage.limits);
  const working = useStore((s) => (s.hub?.agents ?? NOBODY).filter((a) => a.hosted && !a.remote).map((a) => a.engine || "claude").join());
  return Object.entries(plans ?? {}).map(([id, all]) => {
    const l = all.filter((q) => !q.group).sort((a, b) => hours(a) - hours(b)), short = l[0], long = l.length > 1 ? l.at(-1) : undefined, stop = limits?.find((x) => x.engine === id && !x.scope), name = engineName(id);
    if (!short || !(stop || working.split(",").includes(id))) return null;
    const tip = stop ? tr("Limit reached, resets {0}", when(stop.until)) : l.map((q) => `${tr("{0}: {1}", span(q), percent(q.used))}${q.until ? tr(", resets {0}", when(q.until)) : ""}`).join(". ");
    return (
      <Tip key={id} label={tip} side="top"><button onClick={() => ui.open("settings", "plans")} className="flex w-full items-center gap-2 rounded-[10px] px-2 py-1 text-[12px] text-rail-muted hover:bg-rail-on/70 hover:text-rail-foreground">
        <span className="min-w-13 shrink-0 text-left">{name}</span><Meter q={stop ? { ...short, used: 1 } : short} label={tr("Share of the {0} plan used", `${name}, ${span(short).toLowerCase()}`)} className="bg-rail-on [&>span]:bg-rail-foreground/70" /><span className="shrink-0 text-right tabular-nums">{stop ? when(stop.until) : percent(short.used)}</span>
        {!stop && long && <span className="flex shrink-0 items-center gap-1 tabular-nums"><Ring q={long} label={tr("Share of the {0} plan used", `${name}, ${span(long).toLowerCase()}`)} />{percent(long.used)}</span>}
      </button></Tip>
    );
  });
}

const Meters = ({ of, list }: { of: string; list: Quota[] }) => <dl className="grid gap-2 text-[13px]">{list.map((q) => (
  <div key={q.id} className="flex flex-wrap items-center gap-x-3"><dt className="w-16 text-muted-foreground">{span(q)}</dt><dd className="flex min-w-32 flex-1 items-center gap-3"><Meter q={q} label={`${of}, ${span(q).toLowerCase()}`} /><span className="min-w-24 text-right font-medium">{tr("{0} used", percent(q.used))}</span></dd><dd className="w-52 text-muted-foreground max-sm:w-full max-sm:pl-19">{q.until ? tr("resets {0}", when(q.until)) : ""}</dd></div>
))}</dl>;

function Plan({ e, reading }: { e: Engine; reading: boolean }) {
  const usage = useStore((s) => s.hub?.usage), agents = useStore((s) => s.hub?.agents) ?? NOBODY, tools = useStore((s) => s.hub?.settings.tools) ?? [], [open, setOpen] = useState(false);
  const drop = async () => { if (await confirmAction({ title: tr("Remove {0}?", e.name), description: tr("Drah Work forgets its command. The program stays on this computer."), action: tr("Remove"), destructive: true })) run(actions.saveSettings({ tools: tools.filter((t) => t.id !== e.id) }), tr("{0} is removed.", e.name)); };
  const crew = agents.filter((a) => !a.remote && a.hosted && (a.engine || "claude") === e.id).map((a) => a.name), what = missing(e, usage?.refused), windows = usage?.plans[e.id] ?? [], groups = [...new Set(windows.map((q) => q.group))], stops = usage?.limits.filter((l) => l.engine === e.id) ?? [];
  return (
    <section className="grid gap-3 border-t pt-4">
      <div className="flex min-h-9 items-center gap-3">
        <div className="min-w-0 flex-1"><h3 className="text-[15px] leading-snug font-semibold">{e.name}</h3><p className="text-[13px] text-pretty text-muted-foreground first-letter:uppercase">{[e.label !== e.name && e.label, !what && (crew.length ? trn(crew.length, "{0} agent", "{0} agents") : tr("ready"))].filter(Boolean).join(", ") || tr("to add")}</p></div>
        {crew.length > 0 && <Faces names={crew} size={24} />}
        {what && <Button variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>{e.installed ? tr("Reconnect") : tr("Add")}</Button>}
        {e.own && !crew.length && <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" onClick={drop}>{tr("Remove")}</Button>}
      </div>
      {what && open && <Setup e={e} />}
      {groups.map((g) => <div key={g ?? ""} className="grid gap-1.5">{g && <p className="text-[13px]">{tr("{0} models, counted separately", g)}</p>}<Meters of={g ?? e.name} list={windows.filter((q) => q.group === g)} /></div>)}
      {!what && windows.length > 0 && !!usage?.at[e.id] && <p className="text-[12px] text-muted-foreground">{tr("Read {0}, everything you do with this account included.", ago(usage.at[e.id]))}</p>}
      {!what && !windows.length && <p className="text-[13px] text-pretty text-muted-foreground">{e.acp || (!reading && /gemini|antigravity/.test(e.id)) ? tr("{0} doesn't give the share used for this account.", e.label) : reading ? tr("Reading the share used…") : tr("The share used will show up after its next job.")}</p>}
      {stops.map((l) => <div key={l.scope} className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13.5px]"><p className="min-w-0 flex-1 basis-56 text-pretty">{((what) => (l.waiting.length ? tr("{0}: {1}.", what, trn(l.waiting.length, "{1} picks up again {2}", "{1} pick up again {2}", listOf(l.waiting.map(displayName)), when(l.until))) : `${what}.`))(l.scope ? tr("{0} limit reached", l.scope[0].toUpperCase() + l.scope.slice(1)) : tr("Limit reached"))}</p><Tip label={tr("If you changed accounts or bought credits")}><Button variant="outline" size="sm" onClick={() => run(actions.limits({ engine: e.id, scope: l.scope, action: "retry" }), tr("Trying again."))}>{tr("Try again")}</Button></Tip></div>)}
      {e.note && !what && <p className="text-[12.5px] text-pretty text-muted-foreground">{e.note}</p>}
    </section>
  );
}

export function Plans() {
  const list = useEngines(), [reading, setReading] = useState(true), relay = useStore((s) => !!s.hub?.settings.relay), several = list.filter((e) => e.installed).length > 1;
  useEffect(() => { actions.readUsage().catch(() => {}).finally(() => setReading(false)); }, []);
  return <div className="grid gap-5"><p className="pr-8 text-pretty">{tr("Each agent works with the plan you give it, the one already connected on this computer. You can mix them: one for the server, another for the website.")}</p>
    {several && <Toggle label={tr("When a plan runs out, go on with another")} checked={relay} onChange={(on) => run(actions.saveSettings({ relay: on }))} hint={tr("The agent moves to the plan with the most left, with its tasks and its latest messages, then comes back as soon as its own is available. Handy with free accounts. Your code is then read by that other service.")} />}
    {list.map((e) => <Plan key={e.id} e={e} reading={reading} />)}
    <section className="grid gap-3 border-t pt-4"><div><h3 className="text-[15px] leading-snug font-semibold">{tr("Another agent")}</h3><p className="text-[13px] text-pretty text-muted-foreground">{tr("Copilot, Cursor, OpenCode, Qwen Code, Kimi… or your own. Each one signs in its own way: Drah Work never asks for your keys.")}</p></div><Another /></section></div>;
}
