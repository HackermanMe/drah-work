// Mise en page : projet, vues et équipe à gauche ; travail au centre ; inspecteur d'agent à droite.
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { cn } from "cn";
import { Activity as Pulse, BookOpen, Bot, Download, FolderPlus, KanbanSquare, Menu, MessagesSquare, Monitor, Moon, Network, NotebookPen, Palette, Pause, Play, Rocket, Send, Settings2, Siren, Smartphone, Sun, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { actions, useStore, type Message } from "@/lib/api";
import { badge, install, useDesktop } from "@/lib/desktop";
import { isActive, money, openQuestions, projectLabel } from "@/lib/util";
import { ActivityFeed } from "@/components/ActivityFeed";
import { AgentInspector } from "@/components/AgentInspector";
import { Approvals } from "@/components/Approvals";
import { Board } from "@/components/Board";
import { Composer, MessageList } from "@/components/Chat";
import { CommandPalette, type Cmd } from "@/components/CommandPalette";
import { LaunchDialog, ProblemDialog, ProjectDialog, ProjectSettingsDialog } from "@/components/Dialogs";
import { GuideDialog, Welcome, type Prefill } from "@/components/Guide";
import { Notes } from "@/components/Notes";
import { QuestionsMenu } from "@/components/Questions";
import { SettingsDialog, type SettingsTab, type Theme } from "@/components/Settings";
import { ConfirmHost, run } from "@/components/shared";
import { Sidebar, type NavItem, type View } from "@/components/Sidebar";

const MindMap = lazy(() => import("@/components/MindMap")); // chargée à la première ouverture

const VIEWS: NavItem[] = [
  { id: "chat", label: "Discussion", icon: MessagesSquare }, { id: "map", label: "Mind map", icon: Network },
  { id: "board", label: "Tableau", icon: KanbanSquare },  { id: "notes", label: "Notes", icon: NotebookPen }, { id: "activity", label: "Activité", icon: Pulse },
];
const stored = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const store = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* stockage indisponible */ } };
const fromHash = (): View => VIEWS.find((v) => `#${v.id}` === location.hash)?.id ?? "chat";

function useMedia(query: string) {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => { const m = matchMedia(query), h = () => setOn(m.matches); h(); m.addEventListener("change", h); return () => m.removeEventListener("change", h); }, [query]);
  return on;
}

type Shown = "launch" | "problem" | "settings" | "project" | "project-edit" | "guide";

export default function App() {
  const hub = useStore((s) => s.hub);
  const project = useStore((s) => s.project);
  const messages = useStore((s) => s.messages);
  const tasks = useStore((s) => s.tasks);
  // La vue suit l'URL (#board, #notes…) : lien direct et bouton Retour du navigateur.
  const [view, setViewState] = useState<View>(fromHash);
  const setView = useCallback((v: View) => { setViewState(v); if (location.hash !== `#${v}`) history.pushState(null, "", `#${v}`); }, []);
  useEffect(() => { const h = () => setViewState(fromHash()); addEventListener("popstate", h); return () => removeEventListener("popstate", h); }, []);

  const wide = useMedia("(min-width: 1024px)"), roomy = useMedia("(min-width: 1280px)"), sysDark = useMedia("(prefers-color-scheme: dark)");
  const [theme, setTheme] = useState<Theme>(() => (stored("bridge.theme") as Theme) || (stored("bridge.dark") === "1" ? "dark" : "light"));
  const dark = theme === "dark" || (theme === "system" && sysDark);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark); store("bridge.theme", theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#111317" : "#fafbfc"); // barre de titre de l'application installée
  }, [dark, theme]);
  const { canInstall } = useDesktop();

  const [sidebar, setSidebar] = useState(() => stored("bridge.sidebar") !== "0");
  useEffect(() => store("bridge.sidebar", sidebar ? "1" : "0"), [sidebar]);
  const [drawer, setDrawer] = useState(false);
  const toggleSidebar = useCallback(() => (wide ? setSidebar((v) => !v) : setDrawer((v) => !v)), [wide]);
  const [agent, setAgent] = useState<string | null>(null);
  const [lastAgent, setLastAgent] = useState<string | null>(null);
  const openAgent = useCallback((name: string) => { setAgent(name); setLastAgent(name); setDrawer(false); }, []);
  const closeAgent = useCallback(() => setAgent(null), []);
  useEffect(() => { setAgent(null); setReplyTo(null); setDrawer(false); }, [project]);

  const [dialog, setDialog] = useState<null | Shown>(null);
  const [tab, setTab] = useState<SettingsTab>("general");
  const [palette, setPalette] = useState(false);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [noteFocus, setNoteFocus] = useState<{ key: string; nonce: number } | null>(null);
  const [msgFocus, setMsgFocus] = useState<{ id: number; nonce: number } | null>(null);
  const show = useCallback((d: Shown, t?: SettingsTab) => { if (t) setTab(t); setDrawer(false); setDialog(d); }, []);

  const crew = useMemo(() => (hub?.agents || []).filter((a) => (a.project || null) === project), [hub, project]);
  const toggleAgent = useCallback(() => {
    if (agent) return setAgent(null);
    const next = crew.find((a) => a.name === lastAgent) ?? crew[0];
    if (next) openAgent(next.name);
  }, [agent, crew, lastAgent, openAgent]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const act = k === "k" ? () => setPalette((v) => !v) : k === "b" ? toggleSidebar : k === "." ? toggleAgent : null;
      if (act) { e.preventDefault(); act(); }
    };
    addEventListener("keydown", h);
    return () => removeEventListener("keydown", h);
  }, [toggleSidebar, toggleAgent]);

  // Questions restées sans réponse de ta part. Les autorisations ont leur propre bandeau.
  const helps = useMemo(() => openQuestions(messages), [messages]);
  const [asking, setAsking] = useState(false);
  const openTasks = tasks.filter((t) => t.status !== "done").length;
  const nav = VIEWS.map((v) => (v.id === "chat" ? { ...v, count: helps.length, alert: true } : v.id === "board" ? { ...v, count: openTasks } : v));
  const working = crew.filter(isActive).length;
  const cost = crew.reduce((n, a) => n + (a.cost || 0), 0);
  const attention = hub?.approvals.length || 0;
  useEffect(() => { if (!helps.length) setAsking(false); }, [helps.length]);
  useEffect(() => { const n = attention + helps.length; document.title = `${n ? `(${n}) ` : ""}${project ? projectLabel(project) : "Agent Bridge"}`; badge(n); }, [attention, helps.length, project, hub]);

  useEffect(() => { const h = () => setAsking(true); addEventListener("bridge:questions", h); return () => removeEventListener("bridge:questions", h); }, []); // clic sur une notification

  const go = useCallback((v: View) => { setView(v); setDrawer(false); }, [setView]);
  const openContract = useCallback((key: string) => { setNoteFocus({ key, nonce: Date.now() }); setView("notes"); }, [setView]);
  const launchDialog = useCallback(() => show("launch"), [show]);
  const [prefill, setPrefill] = useState<Prefill | null>(null);
  const guide = { onProject: () => show("project"), onLaunch: () => show("launch"), onPrompt: (p: Prefill) => { setDialog(null); go("chat"); setPrefill(p); } };
  const commands = useMemo<Cmd[]>(() => [
    ...(project ? [{ id: "problem", group: "Actions", icon: Siren, label: "Soumettre un problème", run: () => show("problem") }] : []),
    { id: "launch", group: "Actions", icon: Rocket, label: "Lancer un agent", run: () => show("launch") },
    { id: "project", group: "Actions", icon: FolderPlus, label: "Nouveau projet", run: () => show("project") },
    ...(crew.some((a) => a.hosted) ? [
      { id: "start", group: "Actions", icon: Play, label: "Démarrer toute l'équipe", run: () => { run(actions.team("start"), "L'équipe démarre."); } },
      { id: "stop", group: "Actions", icon: Pause, label: "Mettre toute l'équipe en pause", run: () => { run(actions.team("stop"), "L'équipe est mise en pause."); } },
    ] : []),
    ...VIEWS.map((v) => ({ id: v.id, group: "Aller à", icon: v.icon, label: v.label, run: () => setView(v.id) })),
    { id: "guide", group: "Aller à", icon: BookOpen, label: "Guide", run: () => show("guide") },
    ...(project ? [{ id: "project-edit", group: "Réglages", icon: Palette, label: "Personnaliser le projet", run: () => show("project-edit") }] : []),
    { id: "settings", group: "Réglages", icon: Settings2, label: "Réglages généraux", run: () => show("settings", "general") },
    { id: "defaults", group: "Réglages", icon: Bot, label: "Réglages des nouveaux agents", run: () => show("settings", "agents") },
    { id: "telegram", group: "Réglages", icon: Smartphone, label: "Telegram", run: () => show("settings", "telegram") },
    { id: "machines", group: "Réglages", icon: Monitor, label: "Machines reliées", run: () => show("settings", "machines") },
    { id: "theme", group: "Réglages", icon: dark ? Sun : Moon, label: dark ? "Passer au thème clair" : "Passer au thème sombre", run: () => setTheme(dark ? "light" : "dark") },
    ...(canInstall ? [{ id: "install", group: "Réglages", icon: Download, label: "Installer l'application", run: install }] : []),
    { id: "sidebar", group: "Affichage", icon: Menu, label: "Afficher ou masquer la barre latérale", keys: "Ctrl B", run: toggleSidebar },
    { id: "inspector", group: "Affichage", icon: Users, label: "Afficher ou masquer le détail d'un agent", keys: "Ctrl .", run: toggleAgent },
  ], [project, crew, dark, canInstall, setView, show, toggleSidebar, toggleAgent]);

  const side = <Sidebar nav={nav} view={view} onView={go} selected={agent} onAgent={openAgent} onLaunch={() => show("launch")} onPalette={() => { setDrawer(false); setPalette(true); }} onSettings={() => show("settings")} onGuide={() => show("guide")} onNewProject={() => show("project")} onEditProject={() => show("project-edit")} />;
  return (
    <TooltipProvider delayDuration={400}>
      <div className="relative flex h-dvh overflow-hidden">
        {wide && sidebar && <aside className="w-64 shrink-0 border-r" aria-label="Projet et équipe">{side}</aside>}
        <main className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-13 shrink-0 items-center gap-2 border-b px-3 sm:px-4">
            <Button variant="ghost" size="icon-sm" onClick={toggleSidebar} aria-label="Afficher ou masquer la barre latérale" title="Barre latérale (Ctrl+B)"><Menu /></Button>
            <h1 className="truncate text-[15px] font-semibold">{!wide && project ? projectLabel(project) : VIEWS.find((v) => v.id === view)!.label}</h1>
            {helps.length > 0 && (
              <QuestionsMenu questions={helps} open={asking} onOpenChange={setAsking} onOther={(m) => { go("chat"); setReplyTo(m); setMsgFocus({ id: m.id, nonce: Date.now() }); }} />
            )}
            <p className="hidden truncate text-[12.5px] text-muted-foreground md:block">{[working > 0 && `${working} au travail`, cost > 0 && money(cost)].filter(Boolean).join(", ")}</p>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => show("launch")} aria-label="Lancer un agent"><Rocket /><span className="max-md:hidden">Lancer un agent</span></Button>
              <Button size="sm" onClick={() => show("problem")} disabled={!project} aria-label="Soumettre un problème"><Send /><span className="max-md:hidden">Soumettre un problème</span></Button>
            </div>
          </header>
          <Approvals />
          <div className="flex min-h-0 flex-1 flex-col">
            {view === "chat" && <><MessageList key={project} onReply={setReplyTo} welcome={hub ? <Welcome {...guide} /> : <div className="flex-1" />} focus={msgFocus} /><Composer replyTo={replyTo} onClearReply={() => setReplyTo(null)} prefill={prefill} /></>}
            {view === "map" && <Suspense fallback={<div className="flex-1" />}><MindMap key={project} onAgent={openAgent} onContract={openContract} onLaunch={launchDialog} onQuestion={() => setAsking(true)} /></Suspense>}
            {view === "board" && <Board onOpenContract={openContract} />}
            {view === "notes" && <Notes focus={noteFocus} />}
            {view === "activity" && <ActivityFeed />}
          </div>
          {!wide && (
            <nav className="flex shrink-0 border-t bg-sidebar pb-[env(safe-area-inset-bottom)]" aria-label="Vues">
              {nav.map((v) => (
                <button key={v.id} onClick={() => go(v.id)} aria-current={view === v.id ? "page" : undefined} className={cn("relative flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 text-[12px]", view === v.id ? "font-medium text-primary" : "text-muted-foreground")}>
                  <v.icon size={18} />{v.label}{v.alert && !!v.count && <span className="absolute right-[calc(50%-16px)] top-1.5 size-2 rounded-full bg-signal" />}
                </button>
              ))}
            </nav>
          )}
        </main>
        {roomy && agent && <aside className="w-[380px] shrink-0 border-l"><AgentInspector key={agent} name={agent} onClose={closeAgent} /></aside>}
      </div>
      <Sheet open={!wide && drawer} onOpenChange={setDrawer}>
        <SheetContent side="left" showCloseButton={false} className="w-72 gap-0 p-0"><SheetTitle className="sr-only">Projet et équipe</SheetTitle><SheetDescription className="sr-only">Vues et agents du projet</SheetDescription>{side}</SheetContent>
      </Sheet>
      <Sheet open={!roomy && !!agent} onOpenChange={(v) => !v && closeAgent()}>
        <SheetContent showCloseButton={false} className="w-full gap-0 p-0 sm:max-w-md"><SheetTitle className="sr-only">Agent {agent}</SheetTitle><SheetDescription className="sr-only">Contrôles, activité et réglages</SheetDescription>{agent && <AgentInspector key={agent} name={agent} onClose={closeAgent} />}</SheetContent>
      </Sheet>
      <LaunchDialog open={dialog === "launch"} onClose={() => setDialog(null)} onLaunched={(name) => { if (messages.length) openAgent(name); /* sinon le guide reste au premier plan */ }} />
      <ProblemDialog open={dialog === "problem"} onClose={() => setDialog(null)} onSent={() => setView("chat")} />
      <ProjectDialog open={dialog === "project"} onClose={() => setDialog(null)} />
      <ProjectSettingsDialog open={dialog === "project-edit"} onClose={() => setDialog(null)} />
      <GuideDialog open={dialog === "guide"} onClose={() => setDialog(null)} {...guide} />
      <SettingsDialog open={dialog === "settings"} tab={tab} onTab={setTab} onClose={() => setDialog(null)} theme={theme} onTheme={setTheme} />
      <CommandPalette open={palette} onOpenChange={setPalette} commands={commands} onAgent={openAgent} />
      <ConfirmHost />
      <Toaster theme={dark ? "dark" : "light"} position="top-center" duration={2500} toastOptions={{ style: { fontFamily: "inherit" } }} />
    </TooltipProvider>
  );
}
