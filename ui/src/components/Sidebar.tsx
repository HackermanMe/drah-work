// Colonne de gauche : projet courant, vues, équipe en direct. Toujours la même, en colonne ou en tiroir.
import { cn } from "cn";
import { BookOpen, Check, ChevronsUpDown, FolderPlus, Hand, MoreHorizontal, Palette, Pause, Play, Plus, Rocket, Search, Settings2, Trash2, UserPlus, WifiOff, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { actions, selectProject, useStore, type Agent } from "@/lib/api";
import { displayName, ENGINE_LABEL, isActive, isPaused, projectLabel, shortPath, STATUS } from "@/lib/util";
import { ProjectTile } from "./Appearance";
import { AgentAvatar, confirmAction, IconAction, run } from "./shared";

export type View = "chat" | "map" | "board" | "notes" | "activity";
export interface NavItem { id: View; label: string; icon: LucideIcon; count?: number; alert?: boolean }

function ProjectSwitcher({ onNew, onEdit }: { onNew: () => void; onEdit: () => void }) {
  const hub = useStore((s) => s.hub);
  const current = useStore((s) => s.project);
  const waitingIn = (p: string) => (hub?.approvals || []).filter((x) => hub?.agents.some((a) => a.name === x.agent && a.project === p)).length;
  const elsewhere = (hub?.projects || []).filter((p) => p !== current).reduce((n, p) => n + waitingIn(p), 0);

  const remove = async () => {
    if (!current || !(await confirmAction({ title: `Supprimer le projet « ${projectLabel(current)} » ?`, description: "Ses tâches, ses contrats et son chef d'équipe sont supprimés définitivement. Ses agents et leurs dossiers sont conservés, sans projet.", action: "Supprimer le projet", destructive: true }))) return;
    await run(actions.deleteProject(current), "Projet supprimé."); // l'état suivant bascule sur un projet restant
  };
  return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button className="flex w-full items-center gap-2.5 rounded-lg p-2 text-left transition-colors hover:bg-accent data-[state=open]:bg-accent">
            <ProjectTile project={current} />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold leading-tight">{current ? projectLabel(current) : "Aucun projet"}</span>
              <span className="block text-[12px] text-muted-foreground">Agent Bridge</span>
            </span>
            {elsewhere > 0 && <span className="rounded-full bg-signal/15 px-1.5 text-[12px] font-medium text-signal" title="Autorisations en attente dans d'autres projets">{elsewhere}</span>}
            <ChevronsUpDown size={15} className="text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          <DropdownMenuLabel className="text-muted-foreground">Projets</DropdownMenuLabel>
          {hub?.projects.map((p) => (
            <DropdownMenuItem key={p} onSelect={() => selectProject(p)}>
              <Check className={cn(p !== current && "opacity-0")} /><ProjectTile project={p} size={18} /><span className="flex-1 truncate">{projectLabel(p)}</span>
              {waitingIn(p) > 0 && <span className="rounded-full bg-signal/15 px-1.5 text-[12px] text-signal">{waitingIn(p)}</span>}
              <span className="text-[12px] text-muted-foreground">{hub.agents.filter((a) => a.project === p).length} agent(s)</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onNew}><FolderPlus />Nouveau projet…</DropdownMenuItem>
          {current && <DropdownMenuItem onSelect={onEdit}><Palette />Personnaliser le projet…</DropdownMenuItem>}
          {current && <DropdownMenuItem variant="destructive" onSelect={remove}><Trash2 />Supprimer « {projectLabel(current)} »…</DropdownMenuItem>}
        </DropdownMenuContent>
      </DropdownMenu>
  );
}

function AgentRow({ a, selected, onSelect }: { a: Agent; selected: boolean; onSelect: () => void }) {
  const active = isActive(a);
  const line = a.overBudget ? "Budget atteint" : active ? a.now || "Réfléchit…" : `${STATUS[a.status].label}${a.engine && ENGINE_LABEL[a.engine] ? ` · ${ENGINE_LABEL[a.engine]}` : ""}${a.remote ? ` · sur ${a.remote}` : ""}`;
  return (
    <li className={cn("group flex items-center rounded-lg pr-1 transition-colors hover:bg-accent", selected && "bg-accent")}>
      <button onClick={onSelect} aria-pressed={selected} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left">
        <AgentAvatar name={a.name} agent={a} size={30} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-medium leading-tight">{displayName(a.name)}</span>
          <span className={cn("block truncate text-[12px] text-muted-foreground", active && "text-primary", a.overBudget && "text-signal")} title={line}>{line}</span>
        </span>
      </button>
      {a.hosted && !a.remote && (active
        ? <IconAction label={`Interrompre ${displayName(a.name)}`} onClick={() => run(actions.control(a.name, "interrupt"), "Interrompu.")}><Hand /></IconAction>
        : isPaused(a)
          ? <IconAction label={`Démarrer ${displayName(a.name)}`} onClick={() => run(actions.control(a.name, "start"))}><Play /></IconAction>
          : <IconAction label={`Mettre ${displayName(a.name)} en pause`} onClick={() => run(actions.control(a.name, "stop"))}><Pause /></IconAction>)}
    </li>
  );
}

export function Sidebar({ nav, view, onView, selected, onAgent, onLaunch, onPalette, onSettings, onGuide, onNewProject, onEditProject }: {
  nav: NavItem[]; view: View; onView: (v: View) => void; selected: string | null; onAgent: (name: string) => void; onLaunch: () => void; onPalette: () => void; onSettings: () => void; onGuide: () => void; onNewProject: () => void; onEditProject: () => void;
}) {
  const hub = useStore((s) => s.hub);
  const project = useStore((s) => s.project);
  const connected = useStore((s) => s.connected);
  const crew = (hub?.agents || []).filter((a) => (a.project || null) === project);
  const free = (hub?.agents || []).filter((a) => !a.project && !a.lead && !a.remote);
  const hosted = crew.filter((a) => a.hosted && !a.remote);
  const team = async (action: "start" | "stop" | "interrupt", ok: string) => { await run(actions.team(action), ok); };
  return (
    <div className="flex h-full w-full flex-col bg-sidebar">
      <div className="grid gap-2 p-2">
        <ProjectSwitcher onNew={onNewProject} onEdit={onEditProject} />
        <Button variant="outline" size="sm" className="justify-start font-normal text-muted-foreground" onClick={onPalette}><Search />Rechercher, agir…<kbd className="ml-auto font-mono text-[11px]">Ctrl K</kbd></Button>
      </div>
      <nav className="grid gap-0.5 px-2 pb-3" aria-label="Vues">
        {nav.map((v) => (
          <button key={v.id} onClick={() => onView(v.id)} aria-current={view === v.id ? "page" : undefined}
            className={cn("flex h-8 items-center gap-2.5 rounded-md px-2 text-[13.5px] transition-colors", view === v.id ? "bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground")}>
            <v.icon size={16} />{v.label}
            {!!v.count && <span className={cn("ml-auto rounded-full px-1.5 text-[12px]", v.alert && "bg-signal/15 font-medium text-signal")}>{v.count}</span>}
          </button>
        ))}
      </nav>
      <div className="flex items-center gap-0.5 border-t px-2 pb-1 pt-2">
        <h2 className="flex-1 px-2 text-[12.5px] font-medium text-muted-foreground">Équipe</h2>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Actions sur toute l'équipe" title="Actions sur toute l'équipe" disabled={!hosted.length}><MoreHorizontal /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => team("start", "L'équipe démarre.")}><Play />Démarrer toute l'équipe</DropdownMenuItem>
            <DropdownMenuItem disabled={!hosted.some((a) => a.status === "busy")} onSelect={() => team("interrupt", "Tours en cours interrompus.")}><Hand />Interrompre les tours en cours</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => team("stop", "L'équipe est mise en pause.")}><Pause />Mettre toute l'équipe en pause</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label="Ajouter un agent" title="Ajouter un agent"><Plus /></Button></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-96 w-64">
            <DropdownMenuItem onSelect={onLaunch}><Rocket />Lancer un nouvel agent…</DropdownMenuItem>
            {project && free.length > 0 && <><DropdownMenuSeparator /><DropdownMenuLabel className="text-muted-foreground">Agents sans projet</DropdownMenuLabel></>}
            {project && free.map((a) => (
              <DropdownMenuItem key={a.name} onSelect={() => run(actions.member(a.name, project), `${displayName(a.name)} rejoint ${projectLabel(project)}.`)}>
                <UserPlus /><span className="truncate">{displayName(a.name)}</span><span className="ml-auto truncate font-mono text-[11.5px] text-muted-foreground">{shortPath(a.cwd)}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2 pb-2">
        {crew.map((a) => <AgentRow key={a.name} a={a} selected={selected === a.name} onSelect={() => onAgent(a.name)} />)}
        {hub && !crew.length && <li className="px-2 py-3 text-[13px] text-muted-foreground">{project ? "Personne dans ce projet. Ajoute un agent avec le bouton +." : "Crée un projet pour réunir tes agents."}</li>}
      </ul>
      <div className="flex flex-wrap items-center gap-1 border-t p-2">
        <Button variant="ghost" size="sm" className="flex-1 justify-start font-normal" onClick={onSettings}><Settings2 />Réglages</Button>
        <Button variant="ghost" size="sm" className="font-normal" onClick={onGuide}><BookOpen />Guide</Button>
        {!connected && <span className="flex items-center gap-1 px-1 text-[12px] text-destructive" role="status"><WifiOff size={14} />Démon arrêté</span>}
      </div>
    </div>
  );
}
