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
import { tr } from "@/lib/i18n";

const bare = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
// Tous les mots tapés doivent s'y trouver ; un début de mot passe devant.
const score = (value: string, search: string, keywords: string[] = []) => {
  const text = bare(`${value} ${keywords.join(" ")}`), words = bare(search).split(/\s+/).filter(Boolean);
  if (!words.every((w) => text.includes(w))) return 0;
  return bare(value).startsWith(words[0] ?? "") ? 1 : words.some((w) => text.includes(` ${w}`)) ? 0.6 : 0.3;
};
const GROUPS: Group[] = ["Do", "Go to", "Display"];

export function Palette() { return useUi((u) => u.palette) ? <PaletteOf /> : null; }
function PaletteOf() {
  const hub = useStore((s) => s.hub), project = useStore((s) => s.project), tasks = useStore((s) => s.tasks), notes = useStore((s) => s.notes), [q, setQ] = useState("");
  const go = (f: () => void) => () => { ui.palette(false); f(); }, crew = crewOf(hub, project), all = commands().filter((c) => !c.off && !c.hidden), typed = q.trim();
  const row = (id: string, label: string, icon: React.ReactNode, act: () => void, hint?: React.ReactNode, words?: string) => <CommandItem key={id} value={`${label} ${id}`} keywords={words ? [words] : undefined} onSelect={go(act)}><span className="grid w-6 shrink-0 place-items-center">{icon}</span><span className="truncate">{label}</span>{hint && <span className="ml-auto shrink-0 truncate pl-4 text-[12.5px] text-muted-foreground">{hint}</span>}</CommandItem>;
  const icon = (I: LucideIcon) => <I className="text-muted-foreground" />;
  return (
    <Dialog open onOpenChange={ui.palette}>
      <DialogContent showCloseButton={false} className="top-[12dvh] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-[600px]">
        <DialogTitle className="sr-only">{tr("Search or act")}</DialogTitle><DialogDescription className="sr-only">{tr("Type a name or an action, then Enter")}</DialogDescription>
        <Command filter={score} loop className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-[12px]">
          <CommandInput autoFocus value={q} onValueChange={setQ} placeholder={tr("A teammate, a task, an action…")} />
          <CommandList className="max-h-[min(460px,62dvh)]">
            <CommandEmpty>{tr("Nothing by that name.")}</CommandEmpty>
            <CommandGroup heading={tr("On this floor")}>{crew.map((a) => row(a.name, displayName(a.name), <Face name={a.name} size={24} />, () => ui.openAgent(a.name), doing(a).text, `${a.name} ${tr("agent profile")}`))}
              {typed && crew.map((a) => row(`write-${a.name}`, tr("Write to {0}", displayName(a.name)), icon(MessageCircle), () => ui.write({ to: [a.name] }), undefined, a.name))}</CommandGroup>
            {GROUPS.map((g) => <CommandGroup key={g} heading={tr(g)}>{all.filter((c) => c.group === g).map((c) => row(c.id, c.label, icon(c.icon), () => c.run(""), c.keys ? <Keys keys={c.keys} /> : c.hint, c.words))}</CommandGroup>)}
            {(hub?.projects.length ?? 0) > 1 && <CommandGroup heading={tr("Floors")}>{hub!.projects.filter((p) => p !== project).map((p) => row(`${tr("floor")}-${p}`, projectLabel(p), <Windows project={p} crew={crewOf(hub, p)} size={0.62} />, () => ui.project(p, "chat"), undefined, tr("project floor")))}</CommandGroup>}
            {typed && tasks.length > 0 && <CommandGroup heading={tr("Tasks")}>{tasks.map((t) => row(`${tr("task")}-${t.id}`, t.title, icon(ListChecks), () => ui.openTask(t.id), COLS.find((c) => c.id === t.status)?.label, `#${t.id} ${displayName(t.assignee)}`))}</CommandGroup>}
            {typed && notes.length > 0 && <CommandGroup heading={tr("Contracts")}>{notes.map((n) => row(`${tr("contract")}-${n.key}`, n.key, icon(FileText), () => ui.openNote(n.key), `v${n.v}`))}</CommandGroup>}
            {typed && <CommandGroup forceMount><CommandItem forceMount value={`search ${typed}`} onSelect={go(() => { ui.go("chat"); ui.search(true, typed); })}><span className="grid w-6 shrink-0 place-items-center"><Search className="text-muted-foreground" /></span><span className="truncate">{tr("Search the chat for “{0}”", typed)}</span></CommandItem></CommandGroup>}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

// Les raccourcis, groupés par endroit où ils servent.
const LOCAL: [string, [string, string][]][] = [
  [tr("Everywhere"), [[tr("Choose the answer to a decision"), "1 2 3 4"], [tr("Close what is open"), tr("Esc")]]],
  [tr("In the message field"), [[tr("Send"), tr("Enter")], [tr("New line"), tr("Shift Enter")], [tr("Choose who gets it"), "@"], [tr("Act without leaving the keyboard"), "/"], [tr("Go up to the messages"), "↑"]]],
  [tr("On a message"), [[tr("Move from one to the next"), "↑ ↓"], [tr("Reply"), "R"], [tr("React"), "E"], [tr("Copy"), "C"], [tr("Turn it into a task"), "T"], [tr("Pin"), "P"], [tr("The whole menu"), tr("Enter")]]],
];
export function Shortcuts() {
  const open = useUi((u) => u.dialog === "keys");
  if (!open) return null;
  const all = commands().filter((c) => c.keys), sections: [string, [string, string][]][] = [...GROUPS.map((g): [string, [string, string][]] => [tr(g), all.filter((c) => c.group === g).map((c) => [c.label, c.keys!])]), ...LOCAL];
  return (
    <Dialog open onOpenChange={(v) => !v && ui.close()}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-3xl">
        <DialogHeader><DialogTitle>{tr("Keyboard shortcuts")}</DialogTitle><DialogDescription>{tr("With the mouse: right-click a message, a task, a teammate or a floor. Drop a task or a file on someone to hand it over.")}</DialogDescription></DialogHeader>
        <div className="min-h-0 overflow-y-auto sm:columns-2 sm:gap-10">
          {sections.map(([title, rows]) => <section key={title} className="mb-5 break-inside-avoid"><h3 className="mb-1.5 text-[14px] font-semibold">{title}</h3><dl className="grid gap-1">{rows.map(([label, keys]) => <div key={label} className="flex items-center gap-3 py-0.5"><dt className="min-w-0 flex-1 truncate text-muted-foreground">{label}</dt><dd><Keys keys={keys} /></dd></div>)}</dl></section>)}
        </div>
      </DialogContent>
    </Dialog>
  );
}
