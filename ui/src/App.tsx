// Mise en page : les étages à gauche, celui du projet en couverture, le travail au centre, une fiche à droite quand on l'ouvre.
import { useEffect, useLayoutEffect, useState, type DragEvent } from "react";
import { cn } from "cn";
import { Activity, FileText, Menu, MessagesSquare, PanelTopClose, PanelTopOpen, Plus, Search, SquareKanban, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { actions, useStore, VERSION } from "@/lib/api";
import { onKeyDown } from "@/lib/commands";
import { badge } from "@/lib/desktop";
import { projectHue, projectLabel } from "@/lib/util";
import { ROOMY, ui, useMedia, useUi, type View } from "@/lib/ui";
import { AgentSheet } from "@/components/AgentSheet";
import { Agreements } from "@/components/Agreements";
import { Building } from "@/components/Building";
import { useDues } from "@/components/Cards";
import { Dialogs } from "@/components/Dialogs";
import { Floor } from "@/components/Floor";
import { Guard } from "@/components/Guard";
import { Guide } from "@/components/Guide";
import { Journal } from "@/components/Journal";
import { contextMenu, MenuHost, openMenuAt } from "@/components/Menu";
import { addItems, itemsFor } from "@/components/menus";
import { Palette, Shortcuts } from "@/components/Palette";
import { Rail } from "@/components/Rail";
import { Settings } from "@/components/Settings";
import { ConfirmHost, IconAction, PixelObject, toast, SidePanel } from "@/components/shared";
import { Tasks, TaskSheet } from "@/components/Tasks";
import { Thread } from "@/components/Thread";
import { Tray } from "@/components/Tray";
import { tr, trx } from "@/lib/i18n";

const TABS: { id: View; label: string; icon: LucideIcon; keys: string }[] = [
  { id: "chat", label: tr("Chat"), icon: MessagesSquare, keys: "Alt 1" }, { id: "board", label: tr("Tasks"), icon: SquareKanban, keys: "Alt 2" }, { id: "notes", label: tr("Contracts"), icon: FileText, keys: "Alt 3" }, { id: "journal", label: tr("Activity"), icon: Activity, keys: "Alt 4" },
];
const ALONE: Partial<Record<View, string>> = { tower: tr("The whole building"), guide: tr("Guided tour") };
const current = (view: View, tab: View) => view === tab || (view === "branches" && tab === "board");
const useLeft = () => useStore((s) => s.tasks.filter((t) => t.status !== "done").length);

function Bar({ wide }: { wide: boolean }) {
  const project = useStore((s) => s.project), label = useStore((s) => (s.project ? projectLabel(s.project) : "Drah Work")), left = useLeft(), view = useUi((u) => u.view), floor = useUi((u) => u.floor), rail = useUi((u) => u.rail), alone = ALONE[view];
  return (
    <header className="@container z-10 flex h-[50px] shrink-0 items-center gap-1 border-b bg-card px-2 sm:px-4">
      {(!wide || !rail) && <IconAction label={tr("Floors and team")} keys={wide ? "Ctrl B" : undefined} side="bottom" className="mr-1" onClick={() => (wide ? ui.rail() : ui.drawer(true))}><Menu /></IconAction>}
      <h1 className="mr-3 min-w-0 truncate @max-3xl:mr-1 text-[17px] font-[620] tracking-[-0.01em]" data-menu={project && !alone ? `project:${project}` : undefined}>{alone ?? label}</h1>
      {wide && !alone && project && <nav aria-label={tr("Views")} className="flex gap-0.5">
        {TABS.map((t) => <button key={t.id} onClick={() => ui.go(t.id)} aria-current={current(view, t.id) ? "page" : undefined} title={t.keys} className={cn("flex h-8 items-center gap-2 rounded-lg px-3 @max-3xl:px-2 text-[14px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground", current(view, t.id) && "bg-mine font-medium text-foreground hover:bg-mine")}><t.icon size={16} className="@max-3xl:hidden" />{t.label}{t.id === "board" && left > 0 && <span className="text-[13px]">{left}</span>}</button>)}
      </nav>}
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <Tray />
        {!alone && project && <>
          {view === "chat" && <IconAction label={tr("Search the chat")} keys="Ctrl F" side="bottom" onClick={() => ui.search(true)}><Search /></IconAction>}
          <IconAction label={floor ? tr("Fold the floor away") : tr("Show the floor")} keys="Alt 0" side="bottom" onClick={ui.fold}>{floor ? <PanelTopClose /> : <PanelTopOpen />}</IconAction>
        </>}
        <Button variant="ink" size="sm" aria-haspopup="menu" className="ml-1 @max-2xl:px-2.5" onClick={(e) => openMenuAt(e.currentTarget, addItems(), true)}><Plus /><span className="@max-2xl:sr-only">{tr("Add")}</span></Button>
      </div>
    </header>
  );
}

function BottomNav() {
  const view = useUi((u) => u.view), left = useLeft();
  return (
    <nav aria-label={tr("Views")} className="flex shrink-0 border-t bg-card pb-[env(safe-area-inset-bottom)]">
      {TABS.map((t) => <button key={t.id} onClick={() => ui.go(t.id)} aria-current={current(view, t.id) ? "page" : undefined} className={cn("flex min-h-13 flex-1 flex-col items-center justify-center gap-0.5 text-[12px] text-muted-foreground", current(view, t.id) && "font-medium text-primary")}><t.icon size={19} />{t.label}{t.id === "board" && left > 0 && ` ${left}`}</button>)}
    </nav>
  );
}

// Le moteur ne répond plus, ou pas encore.
function Offline({ late }: { late: boolean }) {
  const stale = useStore((s) => s.stale), [step, setStep] = useState<"ask" | "wait" | "hand">("ask");
  if (!late && !stale) return null;
  // Un moteur d'avant la 4.0 ne sait pas se redémarrer lui-même : la commande prend le relais.
  const restart = () => { setStep("wait"); setTimeout(() => setStep("hand"), 20_000); actions.restart().catch(() => setStep("hand")); };
  return (
    <div className="m-auto flex max-w-sm flex-col items-center px-6 text-center" role="status">
      <PixelObject name="chat2" scale={5} className="mb-4" /><h2 className="text-[18px] font-semibold">{stale ? tr("Drah Work {0} is installed", VERSION) : tr("Drah Work isn't answering")}</h2>
      {stale && step !== "hand" ? <>
        <p className="mt-1.5 text-pretty text-muted-foreground">{stale === VERSION ? tr("The one before the update is still running. The team stops during the restart and keeps its memory.") : tr("Version {0} is still running. The team stops during the restart and keeps its memory.", stale)}</p>
        <Button className="mt-4" disabled={step === "wait"} onClick={restart}>{step === "wait" ? tr("Restarting…") : tr("Restart")}</Button>
      </> : <p className="mt-1.5 text-pretty text-muted-foreground">{trx(stale ? "Run {0} in a terminal. This page will follow on its own." : "Run {0} in a terminal. This page reconnects on its own.", <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[13px]">drah</code>)}</p>}
    </div>
  );
}

// Titre de l'onglet et pastille de l'application : le nombre de décisions qui t'attendent.
function Badge() {
  const n = useDues().length, name = useStore((s) => (s.project ? projectLabel(s.project) : "Drah Work"));
  useEffect(() => { document.title = `${n ? `(${n}) ` : ""}${name}`; badge(n); }, [n, name]);
  return null;
}

// Mise à jour faite pendant que la page était ouverte, ou fermée : le dire une fois.
function Updated() {
  const version = useStore((s) => s.hub?.version);
  useEffect(() => {
    if (!version) return;
    try { const was = localStorage.getItem("bridge.version"); localStorage.setItem("bridge.version", version); if (was && was !== version) toast(tr("Drah Work is up to date: version {0}.", version)); } catch { /* stockage refusé */ }
  }, [version]);
  return null;
}

export default function App() {
  const ready = useStore((s) => !!s.hub), stale = useStore((s) => !!s.stale), connected = useStore((s) => s.connected), project = useStore((s) => s.project), hue = useStore((s) => projectHue(s.project));
  const view = useUi((u) => u.view), rail = useUi((u) => u.rail), drawer = useUi((u) => u.drawer), agent = useUi((u) => u.agent), theme = useUi((u) => u.theme), vivid = useUi((u) => u.vivid), calm = useUi((u) => u.calm);
  const wide = useMedia("(min-width: 900px)"), roomy = useMedia(ROOMY), night = useMedia("(prefers-color-scheme: dark)"), dark = theme === "dark" || (theme === "system" && night), alone = view in ALONE;

  // Toute l'interface prend la couleur de l'étage.
  useLayoutEffect(() => {
    const r = document.documentElement;
    r.style.setProperty("--h", String(hue));
    r.style.setProperty("--c", String(vivid));
    r.classList.toggle("dark", dark);
    r.classList.toggle("calm", calm);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? `oklch(0.215 ${0.055 * vivid} ${hue})` : `oklch(0.3 ${0.085 * vivid} ${hue})`);
  }, [hue, vivid, dark, calm]);
  useEffect(() => { addEventListener("keydown", onKeyDown); return () => removeEventListener("keydown", onKeyDown); }, []);
  const [late, setLate] = useState(false);
  useEffect(() => { if (connected) return setLate(false); const t = setTimeout(() => setLate(true), 1500); return () => clearTimeout(t); }, [connected]);
  // Un fichier lâché n'importe où rejoint le message en cours, au lieu de remplacer la page.
  const files = (e: DragEvent) => e.dataTransfer.types.includes("Files");
  const drop = (e: DragEvent) => { if (!files(e) || e.defaultPrevented) return; e.preventDefault(); if (!project) return; const list = [...e.dataTransfer.files]; ui.write({}); requestAnimationFrame(() => dispatchEvent(new CustomEvent("drah:files", { detail: list }))); };

  return (
    <TooltipProvider delayDuration={450}>
      <div className="flex h-dvh overflow-hidden" onContextMenu={(e) => contextMenu(e, itemsFor)} onDragOver={(e) => files(e) && e.preventDefault()} onDrop={drop}>
        {wide && rail && !stale && <aside aria-label={tr("Floors and team")} className="w-[236px] shrink-0"><Rail /></aside>}
        <main className="flex min-w-0 flex-1 flex-col">
          {ready && late && <p role="status" className="shrink-0 bg-signal px-4 py-1.5 text-center text-[13.5px] font-medium text-signal-key">{trx("Drah Work is stopped. Run {0} in a terminal: everything picks up again here.", <code className="font-mono">drah</code>)}</p>}
          {!ready ? <Offline late={late} /> : <>
            {!alone && project && <Guard close={() => ui.floor(0)}><Floor /></Guard>}
            <div className="flex min-h-0 flex-1">
              <div className="flex min-w-0 flex-1 flex-col">
                <Bar wide={wide} />
                <Guard key={view + project}>
                  {view === "chat" ? <Thread /> : view === "board" || view === "branches" ? <Tasks /> : view === "notes" ? <Agreements /> : view === "journal" ? <Journal /> : view === "tower" ? <Building /> : <Guide />}
                </Guard>
              </div>
              {roomy && agent && !alone && <SidePanel id="agent" label={tr("Profile")} usual="clamp(380px, 30vw, 460px)"><Guard key={agent} close={ui.closeAgent}><AgentSheet name={agent} /></Guard></SidePanel>}
            </div>
            {!wide && project && <BottomNav />}
          </>}
        </main>
      </div>
      <Sheet open={!wide && drawer} onOpenChange={ui.drawer}><SheetContent side="left" showCloseButton={false} className="w-[272px] gap-0 border-0 p-0"><SheetTitle className="sr-only">{tr("Floors and team")}</SheetTitle><SheetDescription className="sr-only">{tr("Pick a project or a teammate")}</SheetDescription><Rail /></SheetContent></Sheet>
      <Sheet open={(!roomy || alone) && !!agent} onOpenChange={(v) => !v && ui.closeAgent()}><SheetContent showCloseButton={false} className="w-full gap-0 p-0 sm:max-w-[400px]"><SheetTitle className="sr-only">{tr("Agent profile")}</SheetTitle><SheetDescription className="sr-only">{tr("What it's doing, who it is, how it works")}</SheetDescription>{agent && <Guard key={agent} close={ui.closeAgent}><AgentSheet name={agent} /></Guard>}</SheetContent></Sheet>
      <Guard close={() => { ui.closeTask(); ui.close(); ui.palette(false); }}><TaskSheet /><Dialogs /><Settings /><Palette /><Shortcuts /></Guard><MenuHost /><ConfirmHost /><Badge /><Updated />
      <Toaster theme={dark ? "dark" : "light"} position="top-center" duration={2600} toastOptions={{ style: { fontFamily: "inherit" } }} />
    </TooltipProvider>
  );
}
