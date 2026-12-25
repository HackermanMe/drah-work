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
import { ConfirmHost, IconAction, PixelObject } from "@/components/shared";
import { Tasks, TaskSheet } from "@/components/Tasks";
import { Thread } from "@/components/Thread";
import { Tray } from "@/components/Tray";

const TABS: { id: View; label: string; icon: LucideIcon; keys: string }[] = [
  { id: "chat", label: "Discussion", icon: MessagesSquare, keys: "Alt 1" }, { id: "board", label: "Tâches", icon: SquareKanban, keys: "Alt 2" }, { id: "notes", label: "Accords", icon: FileText, keys: "Alt 3" }, { id: "journal", label: "Journal", icon: Activity, keys: "Alt 4" },
];
const ALONE: Partial<Record<View, string>> = { tower: "Tout l'immeuble", guide: "Visite guidée" };
const current = (view: View, tab: View) => view === tab || (view === "map" && tab === "board");
const useLeft = () => useStore((s) => s.tasks.filter((t) => t.status !== "done").length);

function Bar({ wide }: { wide: boolean }) {
  const project = useStore((s) => s.project), label = useStore((s) => (s.project ? projectLabel(s.project) : "Agent Bridge")), left = useLeft(), view = useUi((u) => u.view), floor = useUi((u) => u.floor), rail = useUi((u) => u.rail), alone = ALONE[view];
  return (
    <header className="@container z-10 flex h-[50px] shrink-0 items-center gap-1 border-b bg-card px-2 sm:px-4">
      {(!wide || !rail) && <IconAction label="Étages et équipe" keys={wide ? "Ctrl B" : undefined} side="bottom" className="mr-1" onClick={() => (wide ? ui.rail() : ui.drawer(true))}><Menu /></IconAction>}
      <h1 className="mr-3 min-w-0 truncate @max-3xl:mr-1 text-[17px] font-[620] tracking-[-0.01em]" data-menu={project && !alone ? `project:${project}` : undefined}>{alone ?? label}</h1>
      {wide && !alone && project && <nav aria-label="Vues" className="flex gap-0.5">
        {TABS.map((t) => <button key={t.id} onClick={() => ui.go(t.id)} aria-current={current(view, t.id) ? "page" : undefined} title={t.keys} className={cn("flex h-8 items-center gap-2 rounded-lg px-3 @max-3xl:px-2 text-[14px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground", current(view, t.id) && "bg-mine font-medium text-foreground hover:bg-mine")}><t.icon size={16} className="@max-3xl:hidden" />{t.label}{t.id === "board" && left > 0 && <span className="text-[13px]">{left}</span>}</button>)}
      </nav>}
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <Tray />
        {!alone && project && <>
          {view === "chat" && <IconAction label="Chercher dans la discussion" keys="Ctrl F" side="bottom" onClick={() => ui.search(true)}><Search /></IconAction>}
          <IconAction label={floor ? "Replier l'étage" : "Déplier l'étage"} keys="Alt 0" side="bottom" onClick={ui.fold}>{floor ? <PanelTopClose /> : <PanelTopOpen />}</IconAction>
        </>}
        <Button variant="ink" size="sm" aria-haspopup="menu" className="ml-1 @max-2xl:px-2.5" onClick={(e) => openMenuAt(e.currentTarget, addItems(), true)}><Plus /><span className="@max-2xl:sr-only">Ajouter</span></Button>
      </div>
    </header>
  );
}

function BottomNav() {
  const view = useUi((u) => u.view), left = useLeft();
  return (
    <nav aria-label="Vues" className="flex shrink-0 border-t bg-card pb-[env(safe-area-inset-bottom)]">
      {TABS.map((t) => <button key={t.id} onClick={() => ui.go(t.id)} aria-current={current(view, t.id) ? "page" : undefined} className={cn("flex min-h-13 flex-1 flex-col items-center justify-center gap-0.5 text-[12px] text-muted-foreground", current(view, t.id) && "font-medium text-primary")}><t.icon size={19} />{t.label}{t.id === "board" && left > 0 && ` ${left}`}</button>)}
    </nav>
  );
}

// Le démon ne répond plus, ou pas encore.
function Offline({ late }: { late: boolean }) {
  const stale = useStore((s) => s.stale), [step, setStep] = useState<"ask" | "wait" | "hand">("ask");
  if (!late && !stale) return null;
  // Un démon d'avant la 4.0 ne sait pas se redémarrer lui-même : la commande prend le relais.
  const restart = () => { setStep("wait"); setTimeout(() => setStep("hand"), 20_000); actions.restart().catch(() => setStep("hand")); };
  return (
    <div className="m-auto flex max-w-sm flex-col items-center px-6 text-center" role="status">
      <PixelObject name="chat2" scale={5} className="mb-4" /><h2 className="text-[18px] font-semibold">{stale ? `Agent Bridge ${VERSION} est installé` : "Agent Bridge ne répond pas"}</h2>
      {stale && step !== "hand" ? <>
        <p className="mt-1.5 text-pretty text-muted-foreground">La {stale} tourne encore. L'équipe s'arrête le temps du redémarrage et garde sa mémoire.</p>
        <Button className="mt-4" disabled={step === "wait"} onClick={restart}>{step === "wait" ? "Redémarrage…" : "Redémarrer"}</Button>
      </> : <p className="mt-1.5 text-pretty text-muted-foreground">Lance <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[13px]">bridge</code> dans un terminal. Cette page {stale ? "suivra" : "se reconnecte"} toute seule.</p>}
    </div>
  );
}

// Titre de l'onglet et pastille de l'application : le nombre de décisions qui t'attendent.
function Badge() {
  const n = useDues().length, name = useStore((s) => (s.project ? projectLabel(s.project) : "Agent Bridge"));
  useEffect(() => { document.title = `${n ? `(${n}) ` : ""}${name}`; badge(n); }, [n, name]);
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
  const drop = (e: DragEvent) => { if (!files(e) || e.defaultPrevented) return; e.preventDefault(); if (!project) return; const list = [...e.dataTransfer.files]; ui.write({}); requestAnimationFrame(() => dispatchEvent(new CustomEvent("bridge:files", { detail: list }))); };

  return (
    <TooltipProvider delayDuration={450}>
      <div className="flex h-dvh overflow-hidden" onContextMenu={(e) => contextMenu(e, itemsFor)} onDragOver={(e) => files(e) && e.preventDefault()} onDrop={drop}>
        {wide && rail && !stale && <aside aria-label="Étages et équipe" className="w-[236px] shrink-0"><Rail /></aside>}
        <main className="flex min-w-0 flex-1 flex-col">
          {ready && late && <p role="status" className="shrink-0 bg-signal px-4 py-1.5 text-center text-[13.5px] font-medium text-signal-key">Agent Bridge est arrêté. Lance <code className="font-mono">bridge</code> dans un terminal : tout reprendra ici.</p>}
          {!ready ? <Offline late={late} /> : <>
            {!alone && project && <Guard close={() => ui.floor(0)}><Floor /></Guard>}
            <div className="flex min-h-0 flex-1">
              <div className="flex min-w-0 flex-1 flex-col">
                <Bar wide={wide} />
                <Guard key={view + project}>
                  {view === "chat" ? <Thread /> : view === "board" || view === "map" ? <Tasks /> : view === "notes" ? <Agreements /> : view === "journal" ? <Journal /> : view === "tower" ? <Building /> : <Guide />}
                </Guard>
              </div>
              {roomy && agent && !alone && <aside aria-label="Fiche" className="w-[380px] shrink-0 border-l"><Guard key={agent} close={ui.closeAgent}><AgentSheet name={agent} /></Guard></aside>}
            </div>
            {!wide && project && <BottomNav />}
          </>}
        </main>
      </div>
      <Sheet open={!wide && drawer} onOpenChange={ui.drawer}><SheetContent side="left" showCloseButton={false} className="w-[272px] gap-0 border-0 p-0"><SheetTitle className="sr-only">Étages et équipe</SheetTitle><SheetDescription className="sr-only">Choisir un projet ou un collègue</SheetDescription><Rail /></SheetContent></Sheet>
      <Sheet open={(!roomy || alone) && !!agent} onOpenChange={(v) => !v && ui.closeAgent()}><SheetContent showCloseButton={false} className="w-full gap-0 p-0 sm:max-w-[400px]"><SheetTitle className="sr-only">Fiche d'un agent</SheetTitle><SheetDescription className="sr-only">Ce qu'il fait, qui il est, comment il travaille</SheetDescription>{agent && <Guard key={agent} close={ui.closeAgent}><AgentSheet name={agent} /></Guard>}</SheetContent></Sheet>
      <Guard close={() => { ui.closeTask(); ui.close(); ui.palette(false); }}><TaskSheet /><Dialogs /><Settings /><Palette /><Shortcuts /></Guard><MenuHost /><ConfirmHost /><Badge />
      <Toaster theme={dark ? "dark" : "light"} position="top-center" duration={2600} toastOptions={{ style: { fontFamily: "inherit" } }} />
    </TooltipProvider>
  );
}
