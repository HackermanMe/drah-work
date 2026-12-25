// Inspecteur d'un agent : contrôles, consommation, activité en direct et tous ses réglages.
import { useEffect, useMemo, useState } from "react";
import { cn } from "cn";
import { AppWindow, ArrowUp, Eraser, FolderOpen, Hand, LogOut, MoreHorizontal, Pause, Play, RotateCcw, SquareTerminal, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { actions, useStore, type Activity, type Agent, type AgentOptions } from "@/lib/api";
import { autoTint, displayName, ENGINE_LABEL, isActive, isPaused, money, projectLabel, shortPath, STATUS, tokens } from "@/lib/util";
import { ActivityRow, useStickToEnd } from "./ActivityFeed";
import { AppearanceFields } from "./Appearance";
import { AgentAvatar, confirmAction, contextOptions, Field, IconAction, Pick, run, Toggle } from "./shared";

const Metric = ({ label, value, hint, warn }: { label: string; value: string; hint: string; warn?: boolean }) => (
  <div title={hint}><dt className="text-[12px] text-muted-foreground">{label}</dt><dd className={cn("font-medium", warn && "text-signal")}>{value}</dd></div>
);

function Live({ a }: { a: Agent }) {
  const live = useStore((s) => s.activity);
  const [past, setPast] = useState<Activity[]>([]);
  const [msg, setMsg] = useState("");
  const [sending, setSending] = useState(false);
  useEffect(() => { let on = true; setPast([]); actions.agentActivity(a.name).then((x) => on && setPast(x)).catch(() => {}); return () => { on = false; }; }, [a.name]);
  const lines = useMemo(() => {
    const seen = new Set(past.map((p) => `${p.ts}${p.kind}`));
    return [...past, ...live.filter((x) => x.agent === a.name && !seen.has(`${x.ts}${x.kind}`))].slice(-300);
  }, [past, live, a.name]);
  const scroll = useStickToEnd<HTMLDivElement>(lines.length);
  const send = async () => {
    if (!msg.trim() || sending) return;
    setSending(true);
    if (await run(actions.send({ to: [a.name], text: msg.trim() }))) setMsg("");
    setSending(false);
  };
  return (
    <>
      <div {...scroll} className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
        {lines.map((l, i) => <ActivityRow key={i} a={l} showAgent={false} />)}
        {!lines.length && <p className="py-8 text-center text-[13px] text-muted-foreground">Aucune activité enregistrée.</p>}
      </div>
      <form className="flex gap-2 border-t p-3" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <Input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={`Écrire à ${displayName(a.name)}`} aria-label={`Message direct à ${displayName(a.name)}`} />
        <Button type="submit" size="icon" disabled={!msg.trim() || sending} aria-label="Envoyer"><ArrowUp /></Button>
      </form>
    </>
  );
}

// Les changements s'appliquent ensemble : chaque enregistrement redémarre l'agent une seule fois.
function Options({ a, profile }: { a: Agent; profile?: boolean }) {
  const hub = useStore((s) => s.hub);
  const saved = useMemo<Required<AgentOptions>>(() => ({ model: a.model, permissionMode: a.permissionMode, effort: a.effort, autocompact: a.autocompact, budget: a.budget, role: a.role || "", light: !!a.light, teams: !!a.teams, label: a.label, color: a.color, icon: a.icon, instructions: a.instructions }),
    [a.model, a.permissionMode, a.effort, a.autocompact, a.budget, a.role, a.light, a.teams, a.label, a.color, a.icon, a.instructions]);
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  useEffect(() => setDraft(saved), [saved]);
  const put = (p: AgentOptions) => setDraft((d) => ({ ...d, ...p }));
  const changed = Object.fromEntries(Object.entries(draft).filter(([k, v]) => v !== saved[k as keyof AgentOptions])) as AgentOptions;
  const dirty = Object.keys(changed).length > 0;
  const claude = (a.engine || "claude") === "claude";
  const restarts = !isPaused(a) && Object.keys(changed).some((k) => !["budget", "role", "label", "color", "icon", "instructions"].includes(k));
  const notice = restarts ? "L'agent redémarrera, sans perdre sa conversation." : "instructions" in changed ? "Consignes prises en compte dès que l'agent est libre." : "";
  const save = async () => { setBusy(true); await run(actions.control(a.name, "settings", changed as Record<string, unknown>), restarts ? "Enregistré : l'agent redémarre." : "Enregistré."); setBusy(false); };
  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="relative grid min-h-0 flex-1 content-start gap-5 overflow-y-auto p-4">
        {profile ? <>
          <AppearanceFields value={draft} onChange={put} placeholder={a.name} auto={autoTint(a.name)} hint={`Pour l'écran seulement : on lui écrit toujours avec @${a.name}.`} />
          <Field label="Rôle" hint="Lu par les autres agents pour savoir à qui s'adresser.">{(id) => <Input id={id} value={draft.role} maxLength={200} onChange={(e) => put({ role: e.target.value })} />}</Field>
          <Field label="Consignes permanentes" hint="Ajoutées à celles du projet et à son CLAUDE.md, à chaque session.">{(id) => <Textarea id={id} value={draft.instructions} maxLength={4000} className="min-h-32 max-h-72" onChange={(e) => put({ instructions: e.target.value })} placeholder="Écris un test pour chaque route. Ne touche pas aux migrations sans me demander." />}</Field>
        </> : <>
        <Field label="Modèle">{(id) => <Pick id={id} value={draft.model} onChange={(model) => put({ model })} options={(claude ? hub?.models : hub?.engineModels[a.engine!]) || []} />}</Field>
        <Field label="Autorisations" hint={hub?.permissionModes.find((m) => m.id === draft.permissionMode)?.hint}>{(id) => <Pick id={id} value={draft.permissionMode} onChange={(permissionMode) => put({ permissionMode })} options={hub?.permissionModes || []} />}</Field>
        {claude && <Field label="Effort de réflexion" hint={hub?.efforts.find((m) => m.id === draft.effort)?.hint}>{(id) => <Pick id={id} value={draft.effort} onChange={(effort) => put({ effort })} options={hub?.efforts || []} />}</Field>}
        {claude && <Field label="Résumer la conversation à partir de" hint="Le contexte est relu à chaque appel : plus la limite est basse, moins un agent qui travaille longtemps coûte cher.">
          {(id) => <Pick id={id} value={draft.autocompact ? String(draft.autocompact) : ""} onChange={(v) => put({ autocompact: Number(v) || 0 })} options={contextOptions(hub?.contextLimits)} />}</Field>}
        {claude && <Field label="Budget (en $)" hint="Atteint, l'agent s'arrête après son tour et te prévient. Vide : sans limite.">
          {(id) => <Input id={id} type="number" min="0" step="0.5" inputMode="decimal" value={draft.budget || ""} onChange={(e) => put({ budget: Math.max(0, Number(e.target.value) || 0) })} placeholder="Sans limite" />}</Field>}
        {claude && !a.lead && <Toggle label="Profil léger" checked={draft.light} onChange={(light) => put({ light })} hint="Sans tes serveurs MCP, plugins, skills et réglages globaux, y compris tes règles d'autorisation. Contexte de départ environ deux fois plus petit." />}
        {claude && !a.lead && <Toggle label="Peut lancer sa propre équipe" checked={draft.teams} onChange={(teams) => put({ teams })} hint="Agent teams de Claude Code, expérimental. Chaque coéquipier est une session de plus." />}
        </>}
      </div>
      {dirty && (
        <div className="flex items-center gap-2 border-t p-3">
          <span className="flex-1 text-[12.5px] text-muted-foreground">{notice}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => setDraft(saved)}>Annuler</Button>
          <Button type="submit" size="sm" disabled={busy}>Enregistrer</Button>
        </div>
      )}
    </form>
  );
}

export function AgentInspector({ name, onClose }: { name: string; onClose: () => void }) {
  const hub = useStore((s) => s.hub);
  const [tab, setTab] = useState("live");
  const a = hub?.agents.find((x) => x.name === name);
  useEffect(() => { if (hub && !a) onClose(); }, [hub, a, onClose]); // agent retiré entre-temps
  if (!a) return null;
  const paused = isPaused(a), local = !a.remote;
  const control = (action: string, ok?: string, extra = {}) => run(actions.control(a.name, action, extra), ok);
  const start = async () => {
    if (!a.hosted && !(await confirmAction({ title: `Démarrer « ${displayName(a.name)} » en arrière-plan ?`, description: "Il repart d'une nouvelle session dans son dossier, avec ses messages, ses tâches et les contrats, mais sans l'historique de sa conversation de terminal. Ne rouvre pas sa session de terminal en même temps.", action: "Démarrer" }))) return;
    control("start");
  };
  const fresh = async () => {
    if (await confirmAction({ title: "Vider la conversation ?", description: `${displayName(a.name)} oublie sa conversation et repart avec un contexte minimal. Son dossier, ses tâches, les contrats et la discussion du projet ne changent pas.`, action: "Vider la conversation" })) control("new-session", "Conversation vidée.");
  };
  const forget = async () => {
    if (!(await confirmAction({ title: `Retirer l'agent « ${displayName(a.name)} » ?`, description: "Il est arrêté et disparaît du bridge, avec ses réglages. Son dossier et son code ne sont pas touchés.", action: "Retirer l'agent", destructive: true }))) return;
    if (await control("forget", "Agent retiré.")) onClose();
  };
  return (
    <section className="flex h-full flex-col bg-background" aria-label={`Agent ${displayName(a.name)}`}>
      <header className="flex items-start gap-3 px-4 pb-3 pt-4">
        <AgentAvatar name={a.name} agent={a} size={38} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[15px] font-semibold leading-tight">{displayName(a.name)}</h2>
          <p className="truncate text-[12.5px] text-muted-foreground">{a.lead ? "Chef d'équipe · " : ""}{STATUS[a.status].label}{a.engine && ENGINE_LABEL[a.engine] ? ` · ${ENGINE_LABEL[a.engine]}` : ""}</p>
          <p className="truncate font-mono text-[12px] text-muted-foreground" title={a.cwd}>{a.label && `@${a.name} · `}{local ? shortPath(a.cwd || "") : `machine ${a.remote}`}</p>
        </div>
        <IconAction label="Fermer" onClick={onClose}><X /></IconAction>
      </header>
      {local ? (
        <div className="flex gap-1.5 px-4 pb-3">
          {paused || !a.hosted
            ? <Button size="sm" onClick={start} disabled={!a.hosted && a.status !== "offline"} title={!a.hosted && a.status !== "offline" ? "Une session est ouverte dans ce dossier : ferme-la d'abord." : undefined}><Play />Démarrer</Button>
            : isActive(a)
              ? <Button size="sm" onClick={() => control("interrupt", "Interrompu.")}><Hand />Interrompre</Button>
              : <Button size="sm" variant="outline" onClick={() => control("stop")}><Pause />Pause</Button>}
          {a.hosted && isActive(a) && <Button size="sm" variant="outline" onClick={() => control("stop")}><Pause />Pause</Button>}
          {a.hosted && <Button size="sm" variant="outline" onClick={fresh}><Eraser />Vider</Button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="icon-sm" variant="outline" className="ml-auto" aria-label="Plus d'actions" title="Plus d'actions"><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {a.hosted && !paused && <><DropdownMenuItem onSelect={() => control("restart", "Redémarrage…")}><RotateCcw />Redémarrer</DropdownMenuItem><DropdownMenuSeparator /></>}
              <DropdownMenuItem onSelect={() => control("open", "VS Code s'ouvre.", { how: "vscode" })}><AppWindow />Ouvrir dans VS Code</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => control("open", "Dossier ouvert.", { how: "explorer" })}><FolderOpen />Ouvrir le dossier</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => control("open", "Terminal ouvert : cette session prend la main.", { how: "terminal" })}><SquareTerminal />Reprendre dans un terminal</DropdownMenuItem>
              <DropdownMenuSeparator />
              {a.project && !a.lead && <DropdownMenuItem onSelect={() => run(actions.member(a.name, null), `${displayName(a.name)} quitte ${projectLabel(a.project!)}.`)}><LogOut />Sortir du projet</DropdownMenuItem>}
              <DropdownMenuItem variant="destructive" onSelect={forget}><Trash2 />Retirer l'agent…</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : <p className="px-4 pb-3 text-[13px] text-muted-foreground">Cet agent se pilote depuis sa machine. Tu peux lui écrire ici.</p>}
      <dl className="grid grid-cols-3 gap-3 border-y px-4 py-2.5">
        <Metric label="Contexte" value={a.context ? tokens(a.context) : "–"} warn={a.context > 150_000} hint="Tokens relus à chaque appel du modèle. « Vider » le remet à zéro." />
        <Metric label="Coût" value={a.cost > 0 ? `${money(a.cost)}${a.budget ? ` / ${a.budget}` : ""}` : "–"} warn={a.overBudget} hint="Estimation de Claude Code. Non suivi pour Gemini et Codex." />
        <Metric label="Tours" value={String(a.turns || 0)} hint="Nombre de tours terminés" />
      </dl>
      {a.hosted && local ? (
        <Tabs value={tab} onValueChange={setTab} className="min-h-0 flex-1 gap-0">
          <TabsList className="mx-4 my-3 w-auto"><TabsTrigger value="live">Activité</TabsTrigger><TabsTrigger value="profile">Profil</TabsTrigger><TabsTrigger value="options">Réglages</TabsTrigger></TabsList>
          <TabsContent value="live" className="flex min-h-0 flex-col"><Live a={a} /></TabsContent>
          <TabsContent value="profile" className="flex min-h-0 flex-col"><Options a={a} profile /></TabsContent>
          <TabsContent value="options" className="flex min-h-0 flex-col"><Options a={a} /></TabsContent>
        </Tabs>
      ) : <Live a={a} />}
    </section>
  );
}
