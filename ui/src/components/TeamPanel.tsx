// Panneau d'équipe (repliable) : état en direct de chaque agent, autorisations à valider, console de l'agent.
import { useEffect, useState } from "react";
import { Check, FolderOpen, Hand, Pause, Play, RotateCcw, Square, X, Zap } from "lucide-react";
import { actions, useStore, type Activity, type Agent } from "../lib/api";
import { cn, isActive, money, shortPath, STATUS, ENGINE_LABEL } from "../lib/util";
import { Avatar, Button, Dialog, inputCls, run, toast } from "./ui";
import { ActivityRow } from "./ActivityFeed";

function AgentCard({ a, onOpen }: { a: Agent; onOpen: () => void }) {
  const active = isActive(a);
  return (
    <div className="rounded-xl p-3 transition-colors hover:bg-sunken">
      <button onClick={onOpen} className="flex w-full items-center gap-2.5 text-left">
        <Avatar name={a.name} agent={a} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-semibold">{a.name}</span>
          <span className="block text-[12px] text-ink-3">{a.lead ? "Chef d'équipe" : STATUS[a.status].label}{a.engine && ENGINE_LABEL[a.engine] && ` · ${ENGINE_LABEL[a.engine]}`}{a.remote && ` · sur ${a.remote}`}{a.cost > 0 && ` · ${money(a.cost)}`}</span>
        </span>
      </button>
      {active && (
        <div className="mt-2.5">
          <div className="working-bar h-0.5 rounded-full" />
          <p className="mt-1.5 truncate font-mono text-[12px] text-ink-2" title={a.now}>{a.now || "Réfléchit…"}</p>
        </div>
      )}
      {!a.hosted && !a.remote && !a.lead && a.status === "offline" && (
        <div className="mt-2.5">
          <Button size="sm" title="Relance l'agent en arrière-plan dans son dossier"
            onClick={() => confirm(`Démarrer « ${a.name} » en arrière-plan ?\n\nIl repart d'une nouvelle session dans son dossier, avec ses messages en attente, ses cartes et les contrats, mais sans l'historique de sa conversation de terminal. Ne rouvre pas sa session de terminal en même temps.`) && run(actions.control(a.name, "start"), "Agent démarré.")}>
            <Play size={12} />Démarrer
          </Button>
        </div>
      )}
      {a.hosted && (
        <div className="mt-2.5 flex gap-1">
          {a.status === "paused" || a.status === "offline" || a.status === "disconnected"
            ? <Button size="sm" onClick={() => run(actions.control(a.name, "start"))}><Play size={12} />Démarrer</Button>
            : <>
                {active && <Button size="sm" onClick={() => run(actions.control(a.name, "interrupt"))}><Hand size={12} />Interrompre</Button>}
                <Button size="sm" variant="ghost" onClick={() => run(actions.control(a.name, "stop"))}><Pause size={12} />Pause</Button>
              </>}
        </div>
      )}
    </div>
  );
}

function Drawer({ name, onClose }: { name: string | null; onClose: () => void }) {
  const hub = useStore((s) => s.hub);
  const live = useStore((s) => s.activity);
  const a = hub?.agents.find((x) => x.name === name);
  const [past, setPast] = useState<Activity[]>([]);
  const [msg, setMsg] = useState("");
  useEffect(() => { if (name) actions.agentActivity(name).then(setPast).catch(() => setPast([])); }, [name]);
  if (!a) return <Dialog open={false} onClose={onClose} title="">{null}</Dialog>;
  const lines = [...past, ...live.filter((x) => x.agent === a.name && !past.some((p) => p.ts === x.ts && p.summary === x.summary))].slice(-300);
  const send = async () => {
    if (!msg.trim()) return;
    await run(actions.send({ to: [a.name], text: msg.trim() }));
    setMsg("");
  };
  return (
    <Dialog open={!!name} onClose={onClose} width="max-w-3xl" title={a.name} description={a.remote ? `Tourne sur la machine « ${a.remote} »` : <span className="font-mono text-[12px]">{shortPath(a.cwd)}</span>}
      footer={(
        <>
          {a.hosted && <Button variant="ghost" onClick={() => run(actions.control(a.name, "restart"), "Redémarré.")}><RotateCcw size={13} />Redémarrer</Button>}
          {!a.remote && <Button variant="ghost" onClick={() => run(actions.control(a.name, "open", { how: "vscode" }))}><FolderOpen size={13} />Ouvrir dans VS Code</Button>}
          <Button variant="danger" onClick={() => { if (confirm(`Retirer l'agent « ${a.name} » ? Son dossier n'est pas touché.`)) { run(actions.control(a.name, "forget"), "Agent retiré."); onClose(); } }}><Square size={13} />Retirer</Button>
        </>
      )}>
      {a.hosted && (
        <div className="mb-4 grid grid-cols-2 gap-3">
          <label className="text-[12.5px] text-ink-2">Modèle
            <select className={cn(inputCls, "mt-1")} value={a.model} onChange={(e) => run(actions.control(a.name, "settings", { model: e.target.value }), "Modèle changé (au prochain démarrage).")}>
              {(a.engine && a.engine !== "claude" ? hub?.engineModels?.[a.engine] : hub?.models)?.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </label>
          <label className="text-[12.5px] text-ink-2">Autorisations
            <select className={cn(inputCls, "mt-1")} value={a.permissionMode} onChange={(e) => run(actions.control(a.name, "settings", { permissionMode: e.target.value }), "Réglage enregistré (au prochain démarrage).")}>
              {hub?.permissionModes.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
          </label>
        </div>
      )}
      {a.hosted && (a.engine || "claude") === "claude" && !a.lead && (
        <label className="mb-4 flex items-center gap-2 text-[13px] text-ink-2">
          <input type="checkbox" checked={!!a.teams} onChange={(e) => run(actions.control(a.name, "settings", { teams: e.target.checked }), e.target.checked ? "Équipe native activée (redémarre l'agent)." : "Équipe native désactivée.")} />
          Peut lancer sa propre équipe (agent teams) : plus de tokens
        </label>
      )}
      <div className="mb-3 h-72 overflow-y-auto rounded-xl bg-sunken px-3 py-2">
        {lines.length ? lines.map((l, i) => <ActivityRow key={i} a={l} showAgent={false} />) : <p className="py-6 text-center text-[13px] text-ink-3">Aucune activité enregistrée.</p>}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input value={msg} onChange={(e) => setMsg(e.target.value)} placeholder={`Écrire directement à ${a.name}`} className={inputCls} aria-label="Message direct" />
        <Button variant="primary" type="submit"><Zap size={13} />Envoyer</Button>
      </form>
    </Dialog>
  );
}

export function TeamPanel({ collapsed, className }: { collapsed: boolean; className?: string }) {
  const hub = useStore((s) => s.hub);
  const project = useStore((s) => s.project);
  const [open, setOpen] = useState<string | null>(null);
  if (collapsed) return null;
  const crew = (hub?.agents || []).filter((a) => (a.project || null) === project).sort((a, b) => Number(b.lead) - Number(a.lead));
  const approvals = (hub?.approvals || []).filter((x) => crew.some((a) => a.name === x.agent));
  const decide = (id: string, allow: boolean) => run(actions.approve(id, allow)).then(() => allow || toast("Refusé."));
  return (
    <aside className={cn("flex h-full w-[300px] shrink-0 flex-col border-l border-line bg-panel", className)} aria-label="Équipe">
      <div className="flex h-14 shrink-0 items-center border-b border-line px-4 text-[14px] font-semibold">Équipe<span className="ml-2 font-normal text-ink-3">{crew.length}</span></div>
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {approvals.map((x) => (
          <div key={x.id} className="pop rounded-xl bg-signal-soft p-3.5">
            <p className="text-[12.5px] font-semibold"><span>{x.agent}</span> demande l'autorisation</p>
            <p className="mt-1 break-words font-mono text-[12px] text-ink-2">{x.summary}</p>
            <div className="mt-2 flex gap-1.5">
              <Button size="sm" variant="primary" onClick={() => decide(x.id, true)}><Check size={13} />Autoriser</Button>
              <Button size="sm" onClick={() => decide(x.id, false)}><X size={13} />Refuser</Button>
            </div>
          </div>
        ))}
        {crew.map((a) => <AgentCard key={a.name} a={a} onOpen={() => setOpen(a.name)} />)}
        {!crew.length && <p className="px-2 py-8 text-center text-[13px] text-ink-3">Personne dans ce projet. Lance un agent avec le bouton « Lancer un agent ».</p>}
      </div>
      <Drawer name={open} onClose={() => setOpen(null)} />
    </aside>
  );
}
