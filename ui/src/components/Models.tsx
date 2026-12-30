// Les agents et leurs modèles : qui utilise quoi, ce qu'ils font seuls, et les modèles que l'utilisateur permet. Le reste ne sert jamais, même en relais.
import { useState } from "react";
import { Check, ChevronDown, ChevronRight, Plus } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { actions, useCrew, useStore, type Engine, type HubState, type Option, type Settings, type Start } from "@/lib/api";
import { displayName, listOf } from "@/lib/util";
import { ui } from "@/lib/ui";
import { tr, trn } from "@/lib/i18n";
import { Another } from "./Engines";
import { Face, Portrait } from "./Face";
import { Choose, confirmAction, contextOptions, Effort, everyModel, Field, isOff, levelName, modeHint, ModelField, modelIn, ModelPick, offered, Pick, postOf, run, splitTool, startOf, toast, Toggle, useModel, withTool } from "./shared";

const IDLE = [{ id: "", label: tr("Never") }, ...[10, 30, 60, 120].map((n) => ({ id: String(n), label: n < 60 ? tr("After {0} minutes", n) : trn(n / 60, "After {0} hour", "After {0} hours") }))];
const save = (p: Parameters<typeof actions.saveSettings>[0]) => run(actions.saveSettings(p));
const startWith = (engine: string, v: Start) => (engine === "claude" ? { defaults: v } : { others: { [engine]: v } });

function Post({ face, name, hint, now, options, only, onChange }: { face: React.ReactNode; name: string; hint: string; now: Start; options: Option[]; only: boolean; onChange: (v: Start) => void }) {
  const m = useModel({ ...now, options, onChange });
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {face}
      <div className="min-w-0 flex-1 basis-40"><h4 className="text-sm font-medium">{name}</h4><p className="text-[12.5px] text-pretty text-muted-foreground">{hint}</p></div>
      <div className="grid w-56 gap-1 max-sm:w-full" role="group" aria-label={name}>
        <ModelPick value={m.value} onChange={m.pick} options={options} only={only} label={tr("Model")} />
        {!!m.levels.length && <Popover><PopoverTrigger asChild><button type="button" className="flex w-fit items-center gap-1 rounded px-1 text-[12.5px] text-muted-foreground hover:text-foreground">{tr("Effort: {0}", levelName(m.level).toLowerCase())}<ChevronDown size={13} /></button></PopoverTrigger><PopoverContent align="end" className="w-80 p-4"><Effort {...m} /></PopoverContent></Popover>}
      </div>
    </div>
  );
}

// Le modèle que « par défaut » désigne aujourd'hui, quand l'outil le dit.
const twin = (l: Option[]) => { const d = l.find((m) => !m.id); return l.find((m) => m.id && ((d?.full && m.full === d.full) || (d?.real && m.label === d.real)))?.id; };
const idOf = (l: Option[], model: string) => (model ? modelIn(l, model)?.id ?? model : twin(l) ?? "");
const FEW = 12; // au-delà, seuls les modèles cochés sont affichés, et les autres se cherchent

function Tool({ e, hub }: { e: Engine; hub: HubState }) {
  const [asking, setAsking] = useState(false), list = hub.engineModels[e.id] ?? [], named = list.filter((m) => m.id), only = hub.settings.allowed[e.id], mode = !only ? "all" : only.length ? "some" : "none", chosen = offered(hub, e.id);
  const mine = hub.agents.filter((a) => a.hosted && !a.remote && (a.engine || "claude") === e.id), long = named.length > FEW;
  const set = async (next: string[] | null) => {
    const moved = next ? mine.filter((a) => !next.includes(idOf(list, a.model))).map((a) => displayName(a.name)) : [];
    if (moved.length && !(await confirmAction({ title: trn(moved.length, "{0} agent uses it", "{0} agents use it"), description: next!.length ? trn(moved.length, "{1} moves to another model you allow and keeps its conversation.", "{1} move to another model you allow and keep their conversations.", listOf(moved)) : trn(moved.length, "{1} moves to your starting model, on another tool.", "{1} move to your starting model, on another tool.", listOf(moved)), action: tr("Go on") }))) return;
    save({ allowed: { [e.id]: next } });
  };
  const flip = (id: string) => set(only!.includes(id) ? only!.filter((x) => x !== id) : [...only!, id]);
  // Tout est coché au départ ; dans une longue liste, seulement ce qui sert déjà.
  const choose = () => { const used = [...new Set([...mine.map((a) => a.model), startOf(hub, e.id).model].map((m) => idOf(list, m)).filter(Boolean))]; set(!long ? named.map((m) => m.id) : used.length ? used : [named[0].id]); };
  const ask = async () => { setAsking(true); const r = await run(actions.models(e.id)); setAsking(false); if (r?.error) toast(r.error, "error"); };
  return (
    <section className="grid gap-2.5" aria-label={e.name}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0"><h4 className="text-sm font-medium">{e.name}</h4>{e.label !== e.name && <p className="text-[12.5px] text-muted-foreground">{e.label}</p>}</div>
        <Choose label={tr("Models allowed with {0}", e.name)} value={mode} onChange={(v) => (v === "all" ? set(null) : v === "none" ? set([]) : choose())} options={[["all", tr("All of them")], ...(named.length ? [["some", tr("I choose")] as ["some", string]] : []), ["none", tr("None of them")]]} size="sm" />
      </div>
      {!named.length && e.acp && mode !== "none" && (list[0]?.fixed ? <p className="text-[12.5px] text-pretty text-muted-foreground">{tr("With your account, it chooses the model itself: there is nothing to pick here.")}</p> : <Button variant="outline" size="sm" className="w-fit" disabled={asking} onClick={ask}>{asking ? tr("Asking…") : tr("See its models")}</Button>)}
      {mode === "some" && <div className="arrive flex flex-wrap gap-1.5">
        {[...(long ? [] : named), ...chosen.filter((m) => long || !named.some((n) => n.id === m.id))].map((m) => { const on = only!.includes(m.id); return (
          <button key={m.id} type="button" aria-pressed={on} onClick={() => flip(m.id)} className={cn("inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium ring-1", on ? "bg-mine ring-transparent hover:ring-primary" : "text-muted-foreground ring-input hover:bg-accent hover:text-foreground")}>{on && <Check size={14} className="shrink-0" />}{m.label}</button>
        ); })}
        <More list={named.filter((m) => !only!.includes(m.id))} onAdd={flip} />
      </div>}
    </section>
  );
}

// Ajouter un modèle : l'un de ceux que l'outil propose, ou un nom exact qu'il ne liste pas.
function More({ list, onAdd }: { list: Option[]; onAdd: (id: string) => void }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(""), add = (id: string) => { setOpen(false); setText(""); onAdd(id); }, name = text.trim();
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild><button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-primary hover:bg-accent"><Plus size={14} />{tr("Add")}</button></PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0"><Command><CommandInput value={text} onValueChange={setText} placeholder={tr("Find a model, or its exact name")} /><CommandList className="max-h-72">
        {!name && !list.length && <CommandEmpty>{tr("They are all here. Type the exact name of another one.")}</CommandEmpty>}
        <CommandGroup>{list.map((m) => <CommandItem key={m.id} value={`${m.label} ${m.id}`} onSelect={() => add(m.id)}><span className="min-w-0 flex-1 truncate">{m.label}</span></CommandItem>)}</CommandGroup>
        {name && !list.some((m) => m.id === name) && <CommandGroup forceMount><CommandItem forceMount value={`__${name}`} onSelect={() => add(name)}>{tr("Allow “{0}”", name)}</CommandItem></CommandGroup>}
      </CommandList></Command></PopoverContent>
    </Popover>
  );
}

// Ce que les agents font seuls, et quand ils se reposent.
function Habits({ hub }: { hub: HubState }) {
  const s = hub.settings, def = (p: Partial<Settings["defaults"]>) => save({ defaults: p }), claude = hub.engines.some((e) => e.id === "claude" && e.installed);
  return (
    <section className="grid gap-5 border-t pt-5"><h3 className="text-[15px] font-semibold">{tr("How they work")}</h3>
      <Field label={tr("What new agents do without asking")} hint={modeHint(hub, s.defaults.permissionMode, claude ? "claude" : hub.usualEngine)}>{(id) => <Pick id={id} value={s.defaults.permissionMode || ""} onChange={(permissionMode) => def({ permissionMode })} options={hub.permissionModes} />}</Field>
      <Field label={tr("Put an idle agent to sleep")} hint={tr("Frees the computer's memory. It wakes up on its own at the next message.")}>{(id) => <Pick id={id} value={s.idleMinutes ? String(s.idleMinutes) : ""} onChange={(v) => save({ idleMinutes: Number(v) || 0 })} options={IDLE} />}</Field>
      <details className="group"><summary className="flex w-fit list-none items-center gap-1 rounded text-[13.5px] font-medium text-muted-foreground hover:text-foreground"><ChevronRight size={15} className="transition-transform group-open:rotate-90" />{tr("Advanced, for new agents")}</summary><div className="mt-4 grid gap-5">
        <Field label={tr("Compact their memory at")}>{(id) => <Pick id={id} value={s.defaults.autocompact ? String(s.defaults.autocompact) : ""} onChange={(v) => def({ autocompact: Number(v) || 0 })} options={contextOptions(hub)} />}</Field>
        {claude && <Toggle label={tr("Light profile")} checked={!!s.defaults.light} onChange={(light) => def({ light })} hint={tr("With Claude: without your plugins, skills, MCP servers and global rules. Half as much to reread at the start.")} />}
      </div></details>
    </section>
  );
}

export function Models() {
  const hub = useStore((s) => s.hub), lead = useCrew().find((a) => a.lead);
  if (!hub) return null;
  const tools = hub.engines.filter((e) => e.installed), first = hub.usualEngine, start = startOf(hub, first), others = tools.filter((e) => e.id !== first && !isOff(hub, e.id)), only = !!hub.settings.allowed.claude || !tools.some((e) => e.id === "claude");
  if (!tools.length) return <div className="grid justify-items-start gap-3"><p className="pr-8 text-pretty">{tr("The models come from your tools. Add one first: Claude Code, Codex, Copilot…")}</p><Button size="sm" onClick={() => ui.tab("plans")}><Plus />{tr("Add a tool")}</Button></div>;
  return (
    <>
      <section className="grid gap-4"><h3 className="text-[15px] font-semibold">{tr("Who uses what")}</h3>
        <Post face={<Portrait name="nouveau" hue={25} look="3-boucle-4-rien-veste" size={40} />} name={tr("New agents")} hint={tr("Where each one starts. You can change it for any of them.")} now={{ model: withTool(first, start.model), effort: start.effort }} options={everyModel(hub)} only={only}
          onChange={(v) => { const [engine, model] = splitTool(hub, v.model); save({ startEngine: engine, ...startWith(engine, { model, effort: v.effort }) }); }} />
        <Post face={lead ? <Face name={lead.name} size={40} /> : <Portrait name="chef" hue={85} role="lead" size={40} />} name={tr("Team lead")} hint={tr("Splitting work takes a good model. One already in place keeps its own.")} now={postOf(hub, "lead")} options={everyModel(hub)} only={only} onChange={(v) => save({ leadModel: v.model, leadEffort: v.effort })} />
        <Post face={<Face name="relecteur" size={40} />} name={tr("Reviewer")} hint={tr("A different model from your agents' catches other mistakes.")} now={postOf(hub, "review")} options={everyModel(hub, true)} only={only} onChange={(v) => save({ reviewModel: v.model, reviewEffort: v.effort })} />
      </section>
      <Habits hub={hub} />
      <section className="grid gap-4 border-t pt-5"><div><h3 className="text-[15px] font-semibold">{tr("Allowed models")}</h3><p className="mt-0.5 text-[13px] text-pretty text-muted-foreground">{tr("The rest is never used, even when a plan runs out. With “All of them”, a new model is there as soon as it comes out.")}</p></div>
        {tools.map((e) => <Tool key={e.id} e={e} hub={hub} />)}
      </section>
      <section className="grid gap-3 border-t pt-5"><div><h3 className="text-[15px] font-semibold">{tr("Add other models")}</h3><p className="mt-0.5 text-[13px] text-pretty text-muted-foreground">{tr("Cursor, Copilot, Kimi, GLM, DeepSeek, or a model on your computer. Choose one, the steps follow.")}</p></div><Another /></section>
      {others.length > 0 && <details className="group border-t pt-4"><summary className="flex w-fit list-none items-center gap-1 rounded text-[13.5px] font-medium text-muted-foreground hover:text-foreground"><ChevronRight size={15} className="transition-transform group-open:rotate-90" />{tr("When an agent moves to another tool")}</summary>
        <div className="mt-4 grid gap-5">{others.map((e) => { const now = startOf(hub, e.id); return <ModelField key={e.id} label={tr("It starts with, on {0}", e.name)} model={now.model} effort={now.effort} onChange={(v) => save(startWith(e.id, v))} options={offered(hub, e.id)} only={!!hub.settings.allowed[e.id]} />; })}</div></details>}
    </>
  );
}
