// Palette (Ctrl+K) : actions, vues, agents et projets au clavier.
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { selectProject, useStore } from "@/lib/api";
import { displayName, projectLabel, STATUS } from "@/lib/util";
import type { LucideIcon } from "lucide-react";
import { ProjectTile } from "./Appearance";
import { AgentAvatar } from "./shared";

export interface Cmd { id: string; label: string; icon: LucideIcon; group: string; keys?: string; run: () => void }

export function CommandPalette({ open, onOpenChange, commands, onAgent }: { open: boolean; onOpenChange: (v: boolean) => void; commands: Cmd[]; onAgent: (name: string) => void }) {
  const hub = useStore((s) => s.hub);
  const project = useStore((s) => s.project);
  const go = (f: () => void) => { onOpenChange(false); f(); };
  const groups = [...new Set(commands.map((c) => c.group))];
  const crew = (hub?.agents || []).filter((a) => (a.project || null) === project);
  const others = (hub?.projects || []).filter((p) => p !== project);
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Rechercher et agir" description="Cherche une action, un agent ou un projet" showCloseButton={false}>
        <CommandInput placeholder="Une action, un agent, un projet" />
        <CommandList>
          <CommandEmpty>Aucun résultat.</CommandEmpty>
          {groups.map((g) => (
            <CommandGroup key={g} heading={g}>
              {commands.filter((c) => c.group === g).map((c) => <CommandItem key={c.id} value={c.label} onSelect={() => go(c.run)}><c.icon />{c.label}{c.keys && <kbd className="ml-auto font-mono text-[11.5px] text-muted-foreground">{c.keys}</kbd>}</CommandItem>)}
            </CommandGroup>
          ))}
          {crew.length > 0 && <CommandGroup heading="Agents">{crew.map((a) => <CommandItem key={a.name} value={`agent ${a.name} ${a.label}`} onSelect={() => go(() => onAgent(a.name))}><AgentAvatar name={a.name} agent={a} size={20} />{displayName(a.name)}<span className="ml-auto text-[12px] text-muted-foreground">{STATUS[a.status].label}</span></CommandItem>)}</CommandGroup>}
          {others.length > 0 && <CommandGroup heading="Projets">{others.map((p) => <CommandItem key={p} value={`projet ${p} ${projectLabel(p)}`} onSelect={() => go(() => selectProject(p))}><ProjectTile project={p} size={18} />{projectLabel(p)}</CommandItem>)}</CommandGroup>}
        </CommandList>
    </CommandDialog>
  );
}
