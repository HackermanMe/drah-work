// La fiche d'un agent : ce qu'il fait en direct, qui il est, comment il travaille.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { ChevronRight, ListPlus, MessageCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { actions, useAgent, useStore, type Activity, type Agent, type AgentOptions } from "@/lib/api";
import { turnsOf } from "@/lib/turns";
import { displayName, doing, engineName, engineOf, hueOf, isActive, isPaused, listOf, money, moodOf, shareText, shortPath, tagOf, tokens } from "@/lib/util";
import { ui, useUi } from "@/lib/ui";
import { MOODS } from "@/office/rooms";
import { css } from "@/office/pixels";
import { acts, inTerminal, isLocal } from "./acts";
import { Body, Character } from "./Character";
import { Mainly } from "./Floor";
import { TurnCard } from "./Journal";
import { MoreButton, openMenuAt } from "./Menu";
import { Subs } from "./Subs";
import { agentItems, engineItems } from "./menus";
import { contextOptions, Field, IconAction, modeHint, ModelField, offered, Pick, run, Tip, Toggle } from "./shared";
import { jobOf, JOBS } from "@/lib/jobs";
import { LOCALE, tr, trn, trx } from "@/lib/i18n";

// Fiche ouverte : l'agent à son poste, dans le décor de son étage.
function Header({ a }: { a: Agent }) {
  const m = MOODS[moodOf(a.project)], { text, tone } = doing(a), local = isLocal(a);
  return (
    <header>
      <div className="relative flex h-24 items-end overflow-hidden px-5" style={{ background: `linear-gradient(${css(m.wall)} 72%, ${css(m.trim)} 72%, ${css(m.trim)} 75%, ${css(m.floor)} 75%)` }}>
        <Body name={a.name} hue={hueOf(a.name)} look={a.look} role={a.lead ? "lead" : undefined} loop={isActive(a) ? "travail" : isPaused(a) ? "pause" : "libre"} scale={3} className="mb-1" />
        <div className="absolute top-2 right-2 flex gap-1 [&_button]:bg-card/90 [&_button]:hover:bg-card"><MoreButton label={tr("Other actions")} items={() => agentItems(a.name).filter((x) => x === "-" || !("label" in x) || ![tr("Write to {0}", displayName(a.name)), tr("Give it a task"), tr("Its profile"), tr("Change its character")].includes(x.label)).filter((x, i, l) => !(x === "-" && (i === 0 || l[i - 1] === "-")))} /><IconAction label={tr("Close")} keys={tr("Esc")} onClick={ui.closeAgent}><X /></IconAction></div>
      </div>
      <div className="px-5 pt-3 pb-3.5">
        <h2 className="flex items-baseline gap-2 text-[18px] font-semibold tracking-tight"><span className="truncate">{displayName(a.name)}</span>{a.lead && <span className="shrink-0 text-[13px] font-normal text-muted-foreground">{tr("team lead")}</span>}</h2>
        <p className={cn("truncate text-[13.5px] first-letter:uppercase", tone === "active" ? "text-primary" : tone === "you" ? "font-medium text-signal-ink" : tone === "bad" ? "text-destructive" : "text-muted-foreground")} title={text}>{text}</p>
        <p className="truncate text-[12.5px] text-muted-foreground" title={a.cwd}>{a.label && `${a.name}, `}{a.copyOf ? tr("git copy of {0}", shortPath(a.copyOf.path)) : local ? shortPath(a.cwd || "") : tr("on the computer {0}", a.remote)}{(a.engine || "claude") !== "claude" && `, ${engineName(a.engine)}`}</p>
        <div className="mt-3 flex gap-2"><Button size="sm" className="rounded-full px-4" onClick={() => ui.write({ to: [a.name] })}><MessageCircle />{tr("Write")}</Button><Button size="sm" variant="outline" onClick={() => ui.openTask(null, { assignee: a.name })}><ListPlus />{tr("Assign")}</Button><Mainly a={a} className="ml-auto" /></div>
        {!local && <p className="mt-2.5 text-[12.5px] text-muted-foreground">{tr("It is run from its own computer, but you can write to it.")}</p>}
        {inTerminal(a) && <p className="mt-2.5 text-[12.5px] text-pretty text-muted-foreground">{tr("It works in a terminal open next to this: close it to bring it in here.")}</p>}
      </div>
    </header>
  );
}

const Stat = ({ label, hint, children }: { label: string; hint: string; children: ReactNode }) => <Tip label={hint} side="bottom"><div className="min-w-0 flex-1"><dt className="text-[12px] text-muted-foreground">{label}</dt><dd className="truncate text-[14px] font-medium">{children}</dd></div></Tip>;

function Live({ a }: { a: Agent }) {
  const live = useStore((s) => s.activity), tasks = useStore((s) => s.tasks), [past, setPast] = useState<Activity[]>([]), auto = useStore((s) => s.hub?.autoContext), limit = a.autocompact || auto || 150_000, full = a.context / limit, local = isLocal(a), claude = (a.engine || "claude") === "claude";
  useEffect(() => { let on = true; setPast([]); actions.agentActivity(a.name).then((x) => on && setPast(x)).catch(() => {}); return () => { on = false; }; }, [a.name]);
  const turns = useMemo(() => {
    const seen = new Set(past.map((p) => `${p.ts}${p.kind}${p.id ?? ""}`));
    return turnsOf([...past, ...live.filter((x) => x.agent === a.name && !seen.has(`${x.ts}${x.kind}${x.id ?? ""}`))].slice(-500)).reverse().slice(0, 40);
  }, [past, live, a.name]);
  const [verify, setVerify] = useState(""), hosted = local && a.hosted, unchecked = hosted && !a.lead && !a.verify;
  useEffect(() => { let on = true; setVerify(""); if (unchecked) actions.notebook(a.name).then((r) => on && setVerify(r.verify), () => {}); return () => { on = false; }; }, [a.name, unchecked]);
  // Un seul conseil à la fois : ce qui presse, puis ce qui coûte à chaque étape, puis ce qui évite un aller-retour.
  const link = (text: string) => <b className="font-medium underline underline-offset-2">{text}</b>, advice: { text: ReactNode; run: () => void; urgent?: boolean } | null = !hosted ? null
    : full > 0.6 ? { urgent: true, run: () => acts.fresh(a), text: trx("Its memory is filling up. {0} before the next topic will cost less.", link(tr("Clearing it"))) }
    : claude && !a.light && !a.lead && a.start > 30_000 ? { run: () => acts.light(a), text: trx("Each of its conversations starts with {0} tokens to reread at every step, mostly your plugins and MCP servers. {1} leaves them out.", tokens(a.start), link(tr("The light profile"))) }
    : verify ? { run: () => run(actions.control(a.name, "settings", { verify }), tr("Saved.")), text: trx("Nothing checks its work when it says it's done. {0} first, and it fixes its own mistakes.", link(tr("Run {0}", verify))) } : null;
  const mine = tasks.filter((t) => t.assignee === a.name && t.status !== "done").sort((x, y) => Number(y.status === "doing") - Number(x.status === "doing"));
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
      {local && <dl className="flex gap-3 pt-3"> {/* seul ce que son outil donne */}
        {(claude || a.context > 0) && <Stat label={tr("Memory")} hint={tr("What it rereads at each step. The fuller it is, the more it costs: clear it before an unrelated topic.")}>{a.context ? <>{tokens(a.context)}<span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-muted"><span className={cn("block h-full rounded-full", full > 0.7 ? "bg-signal" : "bg-primary")} style={{ width: `${Math.min(100, Math.round(full * 100))}%` }} /></span></> : tr("empty")}</Stat>}
        {(claude || a.cost > 0) && <Stat label={tr("Spent")} hint={tr("What it would cost at API prices: your plan charges nothing more.")}>{a.cost > 0 ? `${money(a.cost)}${a.budget ? tr(" of {0}", money(a.budget)) : ""}` : tr("nothing")}</Stat>}
        <Stat label={tr("Turns")} hint={tr("How many times it has worked since it was created.")}>{a.turns || 0}</Stat>
      </dl>}
      {advice && <button onClick={advice.run} className={cn("mt-3 w-full rounded-xl px-3 py-2 text-left text-[13px] text-pretty", advice.urgent ? "bg-signal-soft text-signal-ink hover:bg-signal/30" : "bg-muted hover:bg-accent")}>{advice.text}</button>}
      <Subs a={a} className="mt-4" />
      {(mine.length > 0 || a.waiting?.length > 0) && <section className="mt-4"><h3 className="mb-1 text-[13px] font-medium text-muted-foreground">{tr("On its desk")}</h3>
        {mine.slice(0, 4).map((t) => <button key={t.id} data-menu={`task:${t.id}`} onClick={() => ui.openTask(t.id)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-[13.5px] hover:bg-muted"><span className={cn("size-2 shrink-0 rounded-full", t.status === "doing" ? "bg-primary" : t.status === "blocked" ? "bg-destructive" : t.status === "review" ? "bg-signal" : "bg-idle")} /><span className="truncate">{t.title}</span></button>)}
        {mine.length > 4 && <button onClick={() => ui.go("board")} className="px-2 py-1 text-[13px] text-primary hover:underline">{tr("and {0} more", mine.length - 4)}</button>}
        {a.waiting?.length > 0 && <p className="px-2 py-1 text-[13px] text-muted-foreground">{trn(a.waiting.length, "{0} message to read", "{0} messages to read")}{isActive(a) && tr(", as soon as it's done with what it's doing")}</p>}</section>}
      {local && <h3 className="mt-4 text-[13px] font-medium text-muted-foreground">{tr("Its latest turns")}</h3>}
      {turns.map((t, i) => <TurnCard key={t.key} t={t} face={false} full={i === 0 && t.live} />)}
      {local && !turns.length && <p className="py-6 text-center text-[13px] text-muted-foreground">{tr("It hasn't done anything yet.")}</p>}
    </div>
  );
}

// Barre du bas d'un formulaire : elle n'apparaît que s'il y a quelque chose à enregistrer.
const SaveBar = ({ note, busy, off, onCancel }: { note?: string; busy: boolean; off?: boolean; onCancel: () => void }) => <div className="arrive flex items-center gap-2 border-t px-5 py-3"><span className="flex-1 text-[12.5px] text-pretty text-muted-foreground">{note}</span><Button type="button" variant="ghost" size="sm" onClick={onCancel}>{tr("Cancel")}</Button><Button type="submit" size="sm" disabled={busy || off}>{tr("Save")}</Button></div>;

// Ce qu'il a appris de son dossier. Chaque nouvelle conversation commence par ces lignes, au lieu de tout redécouvrir : il les écrit, tu peux les corriger.
function Notebook({ a }: { a: Agent }) {
  const [saved, setSaved] = useState<string | null>(null), [text, setText] = useState(""), [max, setMax] = useState(3000), [busy, setBusy] = useState(false), kept = useRef("");
  useEffect(() => { // relu à la fin de chacun de ses tours, sans écraser ce que tu es en train d'écrire
    let on = true;
    actions.notebook(a.name).then((r) => { if (!on) return; const was = kept.current; kept.current = r.text; setMax(r.max); setSaved(r.text); setText((t) => (t === was ? r.text : t)); }, () => { if (on) setSaved((s) => s ?? ""); });
    return () => { on = false; };
  }, [a.name, a.turns]);
  const save = async () => { setBusy(true); const r = await run(actions.control(a.name, "notebook", { text }).then(() => true), tr("Saved, for its next conversation.")); setBusy(false); if (r) { kept.current = text.trim(); setSaved(kept.current); setText(kept.current); } };
  if (saved === null) return null;
  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="flex min-h-0 flex-1 flex-col gap-3 px-5 pt-4 pb-5">
        <p className="text-[13px] text-pretty text-muted-foreground">{tr("What it has learned about this folder. Every new conversation starts from it instead of exploring again. It keeps it up to date; correct it if it is wrong.")}</p>
        <Textarea value={text} maxLength={max} onChange={(e) => setText(e.target.value)} aria-label={tr("Notebook")} placeholder={tr("Empty for now. It writes here on its own once it has worked: how to run the tests, where things are, the traps.")} className="field-sizing-fixed min-h-40 flex-1 resize-none leading-relaxed" />
        <p className="text-right text-[12px] text-muted-foreground tabular-nums">{tr("{0} of {1} characters", text.length.toLocaleString(LOCALE), max.toLocaleString(LOCALE))}</p>
      </div>
      {text.trim() !== saved && <SaveBar busy={busy} onCancel={() => setText(saved)} />}
    </form>
  );
}

// Les changements s'appliquent ensemble : chaque enregistrement ne redémarre l'agent qu'une fois.
function Options({ a, profile }: { a: Agent; profile?: boolean }) {
  const hub = useStore((s) => s.hub), [busy, setBusy] = useState(false), engine = a.engine || "claude", claude = engine === "claude", acp = !!hub?.engines.find((e) => e.id === engine)?.acp, [suggested, setSuggested] = useState("");
  const saved = useMemo<Required<Omit<AgentOptions, "icon">>>(() => ({ model: a.model, permissionMode: a.permissionMode, effort: a.effort, autocompact: a.autocompact, budget: a.budget, role: a.role || "", light: !!a.light, teams: !!a.teams, label: a.label, color: a.color, look: a.look, job: a.job ?? "", instructions: a.instructions, verify: a.verify }),
    [a.model, a.permissionMode, a.effort, a.autocompact, a.budget, a.role, a.light, a.teams, a.label, a.color, a.look, a.job, a.instructions, a.verify]);
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [saved]);
  useEffect(() => { if (!profile && acp) actions.models(engine).catch(() => {}); }, [profile, acp, engine]);
  useEffect(() => { if (!profile && !a.lead) actions.notebook(a.name).then((r) => setSuggested(r.verify), () => {}); }, [profile, a.name, a.lead]);
  const put = (p: AgentOptions) => setDraft((d) => ({ ...d, ...p }));
  const changed = Object.fromEntries(Object.entries(draft).filter(([k, v]) => v !== saved[k as keyof typeof saved])) as AgentOptions, dirty = Object.keys(changed).length > 0;
  const restarts = !isPaused(a) && Object.keys(changed).some((k) => !["budget", "role", "job", "label", "color", "look", "instructions", "verify"].includes(k));
  const save = async () => { setBusy(true); await run(actions.control(a.name, "settings", changed as Record<string, unknown>), restarts ? tr("Saved, it's restarting.") : tr("Saved.")); setBusy(false); };
  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="relative grid min-h-0 flex-1 auto-rows-max content-start gap-5 overflow-y-auto px-5 pt-4 pb-6">
        {profile ? <>
          <Character name={a.name} role={a.lead ? "lead" : undefined} look={draft.look} color={draft.color} onChange={put} />
          <Field label={tr("Display name")} hint={tr("You write to it with @{0}.", tagOf(a.name, draft.label))}>{(id) => <Input id={id} value={draft.label} maxLength={40} onChange={(e) => put({ label: e.target.value })} placeholder={a.name} />}</Field>
          <Field label={tr("Job")} hint={tr("Fills in the role and the instructions below. You can then change them. Its model stays the same.")}>{(id) => <Pick id={id} value={draft.job} onChange={(v) => { const j = jobOf(v); put({ job: v, ...(j ? { role: j.role, instructions: j.instructions } : { instructions: "" }) }); }} options={[{ id: "", label: draft.instructions ? tr("Custom") : tr("None in particular") }, ...JOBS]} />}</Field>
          <Field label={tr("Role")} hint={tr("The others read it to know who to turn to.")}>{(id) => <Input id={id} value={draft.role} maxLength={200} onChange={(e) => put({ role: e.target.value })} placeholder={tr("API and database")} />}</Field>
          <Field label={tr("Standing instructions")} hint={tr("On top of its folder's own instructions (CLAUDE.md, AGENTS.md…) and the floor's.")}>{(id) => <Textarea id={id} value={draft.instructions} maxLength={4000} className="max-h-72 min-h-28" onChange={(e) => put({ instructions: e.target.value })} placeholder={tr("Write a test for every route. Don't touch the migrations without asking me.")} />}</Field>
        </> : <>
          <Subscription a={a} />
          <ModelField label={tr("Model")} hint={draft.model !== saved.model && a.context > 40_000 ? tr("The new model will read its whole conversation again: {0} tokens. If the topic is over, clear its memory first.", tokens(a.context)) : undefined} model={draft.model} effort={draft.effort} onChange={put} options={offered(hub, engine)} only={!!hub?.settings.allowed[engine]} onManage={() => ui.open("settings", "models")} />
          <Field label={tr("What it does without asking")} hint={modeHint(hub, draft.permissionMode, engine)}>{(id) => <Pick id={id} value={draft.permissionMode} onChange={(permissionMode) => put({ permissionMode })} options={hub?.permissionModes || []} />}</Field>
          {!a.lead && <Field label={tr("Check before a task is done")} hint={<>{tr("This command runs in its folder when it says it has finished. If it fails, the task stays open and the agent gets the error.")}{suggested && suggested !== draft.verify && <> <button type="button" onClick={() => put({ verify: suggested })} className="font-medium text-primary hover:underline">{tr("Use {0}", suggested)}</button></>}</>}>{(id) => <Input id={id} value={draft.verify} maxLength={200} onChange={(e) => put({ verify: e.target.value })} placeholder={suggested || "npm test"} spellCheck={false} autoComplete="off" className="font-mono" />}</Field>}
          {claude && <Field label={tr("Budget, in dollars")} hint={tr("Once reached, it stops and tells you.")}>{(id) => <Input id={id} type="number" min="0" step="0.5" inputMode="decimal" value={draft.budget || ""} onChange={(e) => put({ budget: Math.max(0, Number(e.target.value) || 0) })} placeholder={tr("No limit")} />}</Field>}
          <details className="group"><summary className="flex w-fit list-none items-center gap-1 rounded text-[13.5px] font-medium text-muted-foreground hover:text-foreground"><ChevronRight size={15} className="transition-transform group-open:rotate-90" />{tr("Advanced")}</summary><div className="mt-4 grid gap-5">
            <Field label={tr("Compact its memory at")} hint={tr("Automatic also starts afresh with each new task: it's the cheapest. A lower limit compacts more often, and that costs more than it saves.")}>{(id) => <Pick id={id} value={draft.autocompact ? String(draft.autocompact) : ""} onChange={(v) => put({ autocompact: Number(v) || 0 })} options={contextOptions(hub)} />}</Field>
            {claude && !a.lead && <Toggle label={tr("Light profile")} checked={draft.light} onChange={(light) => put({ light })} hint={tr("Without your plugins, skills, MCP servers and global rules. It starts with half as much to reread.")} />}
            {claude && !a.lead && <Toggle label={tr("Can create its own team")} checked={draft.teams} onChange={(teams) => put({ teams })} hint={tr("Experimental. Each teammate is one more session.")} />}
          </div></details>
        </>}
      </div>
      {dirty && <SaveBar busy={busy} onCancel={() => setDraft(saved)} note={restarts ? tr("It will restart, without forgetting anything.") : "instructions" in changed ? tr("Taken into account as soon as it's free.") : ""} />}
    </form>
  );
}

function Subscription({ a }: { a: Agent }) {
  const now = useStore(() => engineOf(a.engine)), share = shareText(useStore((s) => s.hub?.usage.plans[a.engine || "claude"])), kept = (a.kept ?? []).map(engineName);
  if (!now) return null;
  return (
    <div className="grid gap-1">
      <p className="text-sm font-medium">{tr("Plan")}</p>
      <div className="flex items-center gap-3"><p className="min-w-0 flex-1">{tr("{0}, with {1}", now.name, now.label)}</p><Button type="button" variant="outline" size="sm" aria-haspopup="menu" onClick={(e) => openMenuAt(e.currentTarget, engineItems(a), true)}>{tr("Change")}</Button></div>
      {share && <p className="text-[12.5px] text-muted-foreground">{share}</p>}
      {kept.length > 0 && <p className="text-[12.5px] text-pretty text-muted-foreground">{tr("Its conversation on {0} is kept: it picks it up again if it comes back.", listOf(kept))}</p>}
    </div>
  );
}

export function AgentSheet({ name }: { name: string }) {
  const a = useAgent(name), ready = useStore((s) => !!s.hub), tab = useUi((u) => u.agentTab);
  useEffect(() => { if (ready && !a) ui.closeAgent(); }, [ready, a]); // agent retiré entre-temps
  if (!a) return null;
  const own = isLocal(a) && (a.hosted || a.status === "offline"), panel = "flex min-h-0 flex-col", tabs: [string, string][] = [["live", tr("Live")], ["profile", tr("Identity")], ...(a.lead ? [] : [["notebook", tr("Notebook")] as [string, string]]), ["options", tr("Settings")]];
  return (
    <section className="flex h-full flex-col bg-card" aria-label={tr("{0}'s profile", displayName(name))}>
      <Header a={a} />
      {own ? (
        <Tabs value={tabs.some(([id]) => id === tab) ? tab : "live"} onValueChange={ui.agentTab} className="min-h-0 flex-1 gap-0 border-t">
          <TabsList className="mx-5 mt-3 grid w-auto auto-cols-fr grid-flow-col">{tabs.map(([id, label]) => <TabsTrigger key={id} value={id} className="px-1.5">{label}</TabsTrigger>)}</TabsList>
          <TabsContent value="live" className={panel}><Live a={a} /></TabsContent><TabsContent value="profile" className={panel}><Options a={a} profile /></TabsContent><TabsContent value="notebook" className={panel}><Notebook key={a.name} a={a} /></TabsContent><TabsContent value="options" className={panel}><Options a={a} /></TabsContent>
        </Tabs>
      ) : <div className="flex min-h-0 flex-1 flex-col border-t"><Live a={a} /></div>}
    </section>
  );
}
