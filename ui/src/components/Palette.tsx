// Ctrl K : une seule recherche pour agir, aller quelque part ou retrouver quelqu'un, une tâche, un accord. Et l'aide des raccourcis (?).
import { useState } from "react";
import { ListChecks, FileText, MessageCircle, Search, type LucideIcon } from "lucide-react";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { crewOf, useStore } from "@/lib/api";
import { commands, type Group } from "@/lib/commands";
import { displayName, doing, projectLabel } from "@/lib/util";
import { ui, useUi } from "@/lib/ui";
import { Face } from "./Face";
import { Windows } from "./Rail";
import { Keys } from "./shared";
import { COLS } from "./Tasks";

const bare = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
// Tous les mots tapés doivent s'y trouver ; un début de mot passe devant.
const score = (value: string, search: string, keywords: string[] = []) => {
  const text = bare(`${value} ${keywords.join(" ")}`), words = bare(search).split(/\s+/).filter(Boolean);
  if (!words.every((w) => text.includes(w))) return 0;
  return bare(value).startsWith(words[0] ?? "") ? 1 : words.some((w) => text.includes(` ${w}`)) ? 0.6 : 0.3;
};
const GROUPS: Group[] = ["Agir", "Aller à", "Affichage"];

export function Palette() { return useUi((u) => u.palette) ? <PaletteOf /> : null; }
function PaletteOf() {
  const hub = useStore((s) => s.hub), project = useStore((s) => s.project), tasks = useStore((s) => s.tasks), notes = useStore((s) => s.notes), [q, setQ] = useState("");
  const go = (f: () => void) => () => { ui.palette(false); f(); }, crew = crewOf(hub, project), all = commands().filter((c) => !c.off && !c.hidden), typed = q.trim();
  const row = (id: string, label: string, icon: React.ReactNode, act: () => void, hint?: React.ReactNode, words?: string) => <CommandItem key={id} value={`${label} ${id}`} keywords={words ? [words] : undefined} onSelect={go(act)}><span className="grid w-6 shrink-0 place-items-center">{icon}</span><span className="truncate">{label}</span>{hint && <span className="ml-auto shrink-0 truncate pl-4 text-[12.5px] text-muted-foreground">{hint}</span>}</CommandItem>;
  const icon = (I: LucideIcon) => <I className="text-muted-foreground" />;
  return (
    <Dialog open onOpenChange={ui.palette}>
      <DialogContent showCloseButton={false} className="top-[12dvh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-[600px]">
        <DialogTitle className="sr-only">Chercher, agir</DialogTitle><DialogDescription className="sr-only">Tape un nom ou une action, puis Entrée</DialogDescription>
        <Command filter={score} loop className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-[12px]">
          <CommandInput autoFocus value={q} onValueChange={setQ} placeholder="Un collègue, une tâche, une action…" />
          <CommandList className="max-h-[min(460px,62dvh)]">
            <CommandEmpty>Rien à ce nom.</CommandEmpty>
            <CommandGroup heading="À cet étage">{crew.map((a) => row(a.name, displayName(a.name), <Face name={a.name} size={24} />, () => ui.openAgent(a.name), doing(a).text, `${a.name} agent fiche`))}
              {typed && crew.map((a) => row(`écrire-${a.name}`, `Écrire à ${displayName(a.name)}`, icon(MessageCircle), () => ui.write({ to: [a.name] }), undefined, a.name))}</CommandGroup>
            {GROUPS.map((g) => <CommandGroup key={g} heading={g}>{all.filter((c) => c.group === g).map((c) => row(c.id, c.label, icon(c.icon), () => c.run(""), c.keys ? <Keys keys={c.keys} /> : c.hint, c.words))}</CommandGroup>)}
            {(hub?.projects.length ?? 0) > 1 && <CommandGroup heading="Étages">{hub!.projects.filter((p) => p !== project).map((p) => row(`étage-${p}`, projectLabel(p), <Windows project={p} crew={crewOf(hub, p)} size={0.62} />, () => ui.project(p, "chat"), undefined, "projet étage"))}</CommandGroup>}
            {typed && tasks.length > 0 && <CommandGroup heading="Tâches">{tasks.map((t) => row(`tâche-${t.id}`, t.title, icon(ListChecks), () => ui.openTask(t.id), COLS.find((c) => c.id === t.status)?.label, `#${t.id} ${displayName(t.assignee)}`))}</CommandGroup>}
            {typed && notes.length > 0 && <CommandGroup heading="Accords">{notes.map((n) => row(`accord-${n.key}`, n.key, icon(FileText), () => ui.openNote(n.key), `v${n.v}`))}</CommandGroup>}
            {typed && <CommandGroup forceMount><CommandItem forceMount value={`chercher ${typed}`} onSelect={go(() => { ui.go("chat"); ui.search(true, typed); })}><span className="grid w-6 shrink-0 place-items-center"><Search className="text-muted-foreground" /></span><span className="truncate">Chercher « {typed} » dans la discussion</span></CommandItem></CommandGroup>}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

// Les raccourcis, groupés par endroit où ils servent.
const LOCAL: [string, [string, string][]][] = [
  ["Partout", [["Choisir la réponse à une décision", "1 2 3 4"], ["Fermer ce qui est ouvert", "Échap"]]],
  ["Dans le champ de message", [["Envoyer", "Entrée"], ["Aller à la ligne", "Maj Entrée"], ["Choisir à qui", "@"], ["Agir sans quitter le clavier", "/"], ["Remonter aux messages", "↑"]]],
  ["Sur un message", [["Passer de l'un à l'autre", "↑ ↓"], ["Répondre", "R"], ["Réagir", "E"], ["Copier", "C"], ["En faire une tâche", "T"], ["Épingler", "P"], ["Tout le menu", "Entrée"]]],
];
export function Shortcuts() {
  const open = useUi((u) => u.dialog === "keys");
  if (!open) return null;
  const all = commands().filter((c) => c.keys), sections: [string, [string, string][]][] = [...GROUPS.map((g): [string, [string, string][]] => [g, all.filter((c) => c.group === g).map((c) => [c.label, c.keys!])]), ...LOCAL];
  return (
    <Dialog open onOpenChange={(v) => !v && ui.close()}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-3xl">
        <DialogHeader><DialogTitle>Raccourcis clavier</DialogTitle><DialogDescription>À la souris : clic droit sur un message, une tâche, un collègue ou un étage. Glisse une tâche ou un fichier sur quelqu'un pour le lui confier.</DialogDescription></DialogHeader>
        <div className="min-h-0 overflow-y-auto sm:columns-2 sm:gap-10">
          {sections.map(([title, rows]) => <section key={title} className="mb-5 break-inside-avoid"><h3 className="mb-1.5 text-[14px] font-semibold">{title}</h3><dl className="grid gap-1">{rows.map(([label, keys]) => <div key={label} className="flex items-center gap-3 py-0.5"><dt className="min-w-0 flex-1 truncate text-muted-foreground">{label}</dt><dd><Keys keys={keys} /></dd></div>)}</dl></section>)}
        </div>
      </DialogContent>
    </Dialog>
  );
}
