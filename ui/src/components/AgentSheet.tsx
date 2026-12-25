// La fiche d'un agent : ce qu'il fait en direct, qui il est, comment il travaille.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { cn } from "cn";
import { ChevronRight, ListPlus, MessageCircle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { actions, useAgent, useStore, type Activity, type Agent, type AgentOptions } from "@/lib/api";
import { turnsOf } from "@/lib/turns";
import { displayName, doing, engineName, engineOf, hueOf, isActive, isPaused, listOf, money, moodOf, plural, shortPath, tokens } from "@/lib/util";
import { ui, useUi } from "@/lib/ui";
import { MOODS } from "@/office/rooms";
import { css } from "@/office/pixels";
import { acts, inTerminal, isLocal } from "./acts";
import { Body, Character } from "./Character";
import { Mainly } from "./Floor";
import { TurnCard } from "./Journal";
import { percent } from "./Engines";
import { MoreButton, openMenuAt } from "./Menu";
import { agentItems, engineItems } from "./menus";
import { contextOptions, Field, IconAction, modeHint, Pick, run, Tip, Toggle } from "./shared";

// Fiche ouverte : l'agent à son poste, dans le décor de son étage.
function Header({ a }: { a: Agent }) {
  const m = MOODS[moodOf(a.project)], { text, tone } = doing(a), local = isLocal(a);
  return (
    <header>
      <div className="relative flex h-24 items-end overflow-hidden px-5" style={{ background: `linear-gradient(${css(m.wall)} 72%, ${css(m.trim)} 72%, ${css(m.trim)} 75%, ${css(m.floor)} 75%)` }}>
        <Body name={a.name} hue={hueOf(a.name)} look={a.look} role={a.lead ? "lead" : undefined} loop={isActive(a) ? "travail" : isPaused(a) ? "pause" : "libre"} scale={3} className="mb-1" />
        <div className="absolute top-2 right-2 flex gap-1 [&_button]:bg-card/90 [&_button]:hover:bg-card"><MoreButton label="Autres actions" items={() => agentItems(a.name).filter((x) => x === "-" || !("label" in x) || !/^(Écrire|Lui confier|Sa fiche|Changer son)/.test(x.label)).filter((x, i, l) => !(x === "-" && (i === 0 || l[i - 1] === "-")))} /><IconAction label="Fermer" keys="Échap" onClick={ui.closeAgent}><X /></IconAction></div>
      </div>
      <div className="px-5 pt-3 pb-3.5">
        <h2 className="flex items-baseline gap-2 text-[18px] font-semibold tracking-tight"><span className="truncate">{displayName(a.name)}</span>{a.lead && <span className="shrink-0 text-[13px] font-normal text-muted-foreground">chef d'équipe</span>}</h2>
        <p className={cn("truncate text-[13.5px] first-letter:uppercase", tone === "active" ? "text-primary" : tone === "you" ? "font-medium text-signal-ink" : tone === "bad" ? "text-destructive" : "text-muted-foreground")} title={text}>{text}</p>
        <p className="truncate text-[12.5px] text-muted-foreground" title={a.cwd}>{a.label && `@${a.name}, `}{local ? shortPath(a.cwd || "") : `sur la machine ${a.remote}`}{(a.engine || "claude") !== "claude" && `, ${engineName(a.engine)}`}</p>
        <div className="mt-3 flex gap-2"><Button size="sm" className="rounded-full px-4" onClick={() => ui.write({ to: [a.name] })}><MessageCircle />Écrire</Button><Button size="sm" variant="outline" onClick={() => ui.openTask(null, { assignee: a.name })}><ListPlus />Confier</Button><Mainly a={a} className="ml-auto" /></div>
        {!local && <p className="mt-2.5 text-[12.5px] text-muted-foreground">Il se pilote depuis sa machine, mais tu peux lui écrire.</p>}
        {inTerminal(a) && <p className="mt-2.5 text-[12.5px] text-pretty text-muted-foreground">Il travaille dans un terminal ouvert à côté : ferme-le pour le faire venir ici.</p>}
      </div>
    </header>
  );
}

const Stat = ({ label, hint, children }: { label: string; hint: string; children: ReactNode }) => <Tip label={hint} side="bottom"><div className="min-w-0 flex-1"><dt className="text-[12px] text-muted-foreground">{label}</dt><dd className="truncate text-[14px] font-medium">{children}</dd></div></Tip>;

function Live({ a }: { a: Agent }) {
  const live = useStore((s) => s.activity), tasks = useStore((s) => s.tasks), [past, setPast] = useState<Activity[]>([]), limit = a.autocompact || 200_000, full = a.context / limit, local = isLocal(a), claude = (a.engine || "claude") === "claude";
  useEffect(() => { let on = true; setPast([]); actions.agentActivity(a.name).then((x) => on && setPast(x)).catch(() => {}); return () => { on = false; }; }, [a.name]);
  const turns = useMemo(() => {
    const seen = new Set(past.map((p) => `${p.ts}${p.kind}${p.id ?? ""}`));
    return turnsOf([...past, ...live.filter((x) => x.agent === a.name && !seen.has(`${x.ts}${x.kind}${x.id ?? ""}`))].slice(-500)).reverse().slice(0, 40);
  }, [past, live, a.name]);
  const mine = tasks.filter((t) => t.assignee === a.name && t.status !== "done").sort((x, y) => Number(y.status === "doing") - Number(x.status === "doing"));
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
      {local && <dl className="flex gap-3 pt-3"> {/* seul ce que son outil donne */}
        {(claude || a.context > 0) && <Stat label="Mémoire" hint="Ce qu'il relit à chaque étape. Plus elle est pleine, plus il coûte cher : vide-la avant un sujet sans rapport.">{a.context ? <>{tokens(a.context)}<span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-muted"><span className={cn("block h-full rounded-full", full > 0.7 ? "bg-signal" : "bg-primary")} style={{ width: `${Math.min(100, Math.round(full * 100))}%` }} /></span></> : "vide"}</Stat>}
        {(claude || a.cost > 0) && <Stat label="Dépensé" hint="Équivalent au tarif de l'API : ton abonnement ne facture rien de plus.">{a.cost > 0 ? `${money(a.cost)}${a.budget ? ` sur ${a.budget} $` : ""}` : "rien"}</Stat>}
        <Stat label="Tours" hint="Fois où il a travaillé depuis sa création.">{a.turns || 0}</Stat>
      </dl>}
      {full > 0.6 && a.hosted && local && <button onClick={() => acts.fresh(a)} className="mt-3 w-full rounded-xl bg-signal-soft px-3 py-2 text-left text-[13px] text-signal-ink hover:bg-signal/30">Sa mémoire se remplit. <b className="font-medium underline underline-offset-2">La vider</b> avant le prochain sujet coûtera moins cher.</button>}
      {(mine.length > 0 || a.waiting?.length > 0) && <section className="mt-4"><h3 className="mb-1 text-[13px] font-medium text-muted-foreground">Sur son bureau</h3>
        {mine.slice(0, 4).map((t) => <button key={t.id} data-menu={`task:${t.id}`} onClick={() => ui.openTask(t.id)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-[13.5px] hover:bg-muted"><span className={cn("size-2 shrink-0 rounded-full", t.status === "doing" ? "bg-primary" : t.status === "blocked" ? "bg-destructive" : t.status === "review" ? "bg-signal" : "bg-idle")} /><span className="truncate">{t.title}</span></button>)}
        {mine.length > 4 && <button onClick={() => ui.go("board")} className="px-2 py-1 text-[13px] text-primary hover:underline">et {mine.length - 4} autres</button>}
        {a.waiting?.length > 0 && <p className="px-2 py-1 text-[13px] text-muted-foreground">{plural(a.waiting.length, "message")} à lire{isActive(a) && ", dès qu'il a fini ce qu'il fait"}</p>}</section>}
      {local && <h3 className="mt-4 text-[13px] font-medium text-muted-foreground">Ses derniers tours</h3>}
      {turns.map((t, i) => <TurnCard key={t.key} t={t} face={false} full={i === 0 && t.live} />)}
      {local && !turns.length && <p className="py-6 text-center text-[13px] text-muted-foreground">Il n'a encore rien fait.</p>}
    </div>
  );
}

// Les changements s'appliquent ensemble : chaque enregistrement ne redémarre l'agent qu'une fois.
function Options({ a, profile }: { a: Agent; profile?: boolean }) {
  const hub = useStore((s) => s.hub), [busy, setBusy] = useState(false), claude = (a.engine || "claude") === "claude";
  const saved = useMemo<Required<Omit<AgentOptions, "icon">>>(() => ({ model: a.model, permissionMode: a.permissionMode, effort: a.effort, autocompact: a.autocompact, budget: a.budget, role: a.role || "", light: !!a.light, teams: !!a.teams, label: a.label, color: a.color, look: a.look, instructions: a.instructions }),
    [a.model, a.permissionMode, a.effort, a.autocompact, a.budget, a.role, a.light, a.teams, a.label, a.color, a.look, a.instructions]);
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [saved]);
  const put = (p: AgentOptions) => setDraft((d) => ({ ...d, ...p }));
  const changed = Object.fromEntries(Object.entries(draft).filter(([k, v]) => v !== saved[k as keyof typeof saved])) as AgentOptions, dirty = Object.keys(changed).length > 0;
  const restarts = !isPaused(a) && Object.keys(changed).some((k) => !["budget", "role", "label", "color", "look", "instructions"].includes(k));
  const save = async () => { setBusy(true); await run(actions.control(a.name, "settings", changed as Record<string, unknown>), restarts ? "Enregistré, il redémarre." : "Enregistré."); setBusy(false); };
  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="relative grid min-h-0 flex-1 auto-rows-max content-start gap-5 overflow-y-auto px-5 pt-4 pb-6">
        {profile ? <>
          <Character name={a.name} role={a.lead ? "lead" : undefined} look={draft.look} color={draft.color} onChange={put} />
          <Field label="Nom affiché" hint={`On lui écrit toujours avec @${a.name}.`}>{(id) => <Input id={id} value={draft.label} maxLength={40} onChange={(e) => put({ label: e.target.value })} placeholder={a.name} />}</Field>
          <Field label="Rôle" hint="Les autres le lisent pour savoir à qui s'adresser.">{(id) => <Input id={id} value={draft.role} maxLength={200} onChange={(e) => put({ role: e.target.value })} placeholder="API et base de données" />}</Field>
          <Field label="Consignes permanentes" hint="En plus de son CLAUDE.md et des consignes de l'étage.">{(id) => <Textarea id={id} value={draft.instructions} maxLength={4000} className="max-h-72 min-h-28" onChange={(e) => put({ instructions: e.target.value })} placeholder="Écris un test pour chaque route. Ne touche pas aux migrations sans me demander." />}</Field>
        </> : <>
          <Subscription a={a} />
          <Field label="Modèle">{(id) => <Pick id={id} value={draft.model} onChange={(model) => put({ model })} options={(claude ? hub?.models : hub?.engineModels[a.engine!]) || []} />}</Field>
          <Field label="Ce qu'il fait sans demander" hint={modeHint(hub, draft.permissionMode, claude)}>{(id) => <Pick id={id} value={draft.permissionMode} onChange={(permissionMode) => put({ permissionMode })} options={hub?.permissionModes || []} />}</Field>
          {claude && <Field label="Réflexion" hint={hub?.efforts.find((m) => m.id === draft.effort)?.hint}>{(id) => <Pick id={id} value={draft.effort} onChange={(effort) => put({ effort })} options={hub?.efforts || []} />}</Field>}
          {claude && <Field label="Budget, en dollars" hint="Atteint, il s'arrête et te prévient.">{(id) => <Input id={id} type="number" min="0" step="0.5" inputMode="decimal" value={draft.budget || ""} onChange={(e) => put({ budget: Math.max(0, Number(e.target.value) || 0) })} placeholder="Sans limite" />}</Field>}
          {claude && <details className="group"><summary className="flex w-fit list-none items-center gap-1 rounded text-[13.5px] font-medium text-muted-foreground hover:text-foreground"><ChevronRight size={15} className="transition-transform group-open:rotate-90" />Avancé</summary><div className="mt-4 grid gap-5">
            <Field label="Résumer sa mémoire à partir de" hint="Plus c'est bas, moins un long travail coûte cher.">{(id) => <Pick id={id} value={draft.autocompact ? String(draft.autocompact) : ""} onChange={(v) => put({ autocompact: Number(v) || 0 })} options={contextOptions(hub?.contextLimits)} />}</Field>
            {!a.lead && <Toggle label="Profil léger" checked={draft.light} onChange={(light) => put({ light })} hint="Sans tes plugins, skills, serveurs MCP et règles globales. Il démarre avec deux fois moins à relire." />}
            {!a.lead && <Toggle label="Peut créer sa propre équipe" checked={draft.teams} onChange={(teams) => put({ teams })} hint="Expérimental. Chaque coéquipier est une session de plus." />}
          </div></details>}
        </>}
      </div>
      {dirty && <div className="arrive flex items-center gap-2 border-t px-5 py-3"><span className="flex-1 text-[12.5px] text-pretty text-muted-foreground">{restarts ? "Il redémarre, sans rien oublier." : "instructions" in changed ? "Pris en compte dès qu'il est libre." : ""}</span><Button type="button" variant="ghost" size="sm" onClick={() => setDraft(saved)}>Annuler</Button><Button type="submit" size="sm" disabled={busy}>Enregistrer</Button></div>}
    </form>
  );
}

function Subscription({ a }: { a: Agent }) {
  const now = useStore(() => engineOf(a.engine)), windows = useStore((s) => s.hub?.usage.plans[a.engine || "claude"]), kept = (a.kept ?? []).map(engineName);
  if (!now) return null;
  return (
    <div className="grid gap-1">
      <p className="text-sm font-medium">Abonnement</p>
      <div className="flex items-center gap-3"><p className="min-w-0 flex-1">{now.name}, avec {now.label}</p><Button type="button" variant="outline" size="sm" aria-haspopup="menu" onClick={(e) => openMenuAt(e.currentTarget, engineItems(a), true)}>Changer</Button></div>
      {windows?.length ? <p className="text-[12.5px] text-muted-foreground">Utilisé à {windows.map((q) => `${percent(q.used)} sur ${q.id === "five_hour" ? "5 heures" : "la semaine"}`).join(", ")}.</p> : null}
      {kept.length > 0 && <p className="text-[12.5px] text-pretty text-muted-foreground">Sa conversation sur {listOf(kept)} est gardée : il la retrouve s'il y revient.</p>}
    </div>
  );
}

export function AgentSheet({ name }: { name: string }) {
  const a = useAgent(name), ready = useStore((s) => !!s.hub), tab = useUi((u) => u.agentTab);
  useEffect(() => { if (ready && !a) ui.closeAgent(); }, [ready, a]); // agent retiré entre-temps
  if (!a) return null;
  const own = isLocal(a) && (a.hosted || a.status === "offline"), panel = "flex min-h-0 flex-col";
  return (
    <section className="flex h-full flex-col bg-card" aria-label={`Fiche de ${displayName(name)}`}>
      <Header a={a} />
      {own ? (
        <Tabs value={["live", "profile", "options"].includes(tab) ? tab : "live"} onValueChange={ui.agentTab} className="min-h-0 flex-1 gap-0 border-t">
          <TabsList className="mx-5 mt-3 grid w-auto grid-cols-3"><TabsTrigger value="live">En direct</TabsTrigger><TabsTrigger value="profile">Profil</TabsTrigger><TabsTrigger value="options">Réglages</TabsTrigger></TabsList>
          <TabsContent value="live" className={panel}><Live a={a} /></TabsContent><TabsContent value="profile" className={panel}><Options a={a} profile /></TabsContent><TabsContent value="options" className={panel}><Options a={a} /></TabsContent>
        </Tabs>
      ) : <div className="flex min-h-0 flex-1 flex-col border-t"><Live a={a} /></div>}
    </section>
  );
}
