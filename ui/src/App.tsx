// Mise en page : projets à gauche, vue centrale (discussion, tableau, notes, activité), équipe à droite.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity as Pulse, KanbanSquare, Menu, MessagesSquare, NotebookPen, PanelRightClose, PanelRightOpen, Plus, Siren, Users } from "lucide-react";
import { useStore, type Message } from "./lib/api";
import { cn, isActive, money } from "./lib/util";
import { Button, IconButton, Toaster } from "./components/ui";
import { Sidebar } from "./components/Sidebar";
import { MessageList, Composer } from "./components/Chat";
import { Board } from "./components/Board";
import { Notes } from "./components/Notes";
import { ActivityFeed } from "./components/ActivityFeed";
import { TeamPanel } from "./components/TeamPanel";
import { LaunchDialog, ProblemDialog, TelegramDialog } from "./components/Dialogs";
import { CommandPalette, type Cmd } from "./components/CommandPalette";

type View = "chat" | "board" | "notes" | "activity";
const VIEWS: { id: View; label: string; icon: typeof MessagesSquare }[] = [
  { id: "chat", label: "Discussion", icon: MessagesSquare }, { id: "board", label: "Tableau", icon: KanbanSquare },
  { id: "notes", label: "Notes", icon: NotebookPen }, { id: "activity", label: "Activité", icon: Pulse },
];
const stored = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
const store = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* stockage indisponible */ } };

export default function App() {
  const hub = useStore((s) => s.hub);
  const project = useStore((s) => s.project);
  // La vue suit l'URL (#board, #notes…) : lien direct et bouton Retour du navigateur.
  const fromHash = () => (VIEWS.find((v) => `#${v.id}` === location.hash)?.id ?? "chat");
  const [view, setViewState] = useState<View>(fromHash);
  const setView = useCallback((v: View) => { setViewState(v); if (location.hash !== `#${v}`) history.pushState(null, "", `#${v}`); }, []);
  useEffect(() => { const h = () => setViewState(fromHash()); addEventListener("popstate", h); return () => removeEventListener("popstate", h); }, []);
  const [left, setLeft] = useState(stored("bridge.left", "0") === "1");
  const [right, setRight] = useState(stored("bridge.right", "0") === "1");
  const [dark, setDark] = useState(stored("bridge.dark", "0") === "1") // clair par défaut ; le choix de l'utilisateur est mémorisé;
  const [dialog, setDialog] = useState<null | "launch" | "problem" | "telegram">(null);
  const [palette, setPalette] = useState(false);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [drawer, setDrawer] = useState<null | "projects" | "team">(null); // petits écrans : panneaux en tiroirs
  const [noteFocus, setNoteFocus] = useState<{ key: string; nonce: number } | null>(null);
  const messages = useStore((s) => s.messages);

  useEffect(() => { document.documentElement.classList.toggle("dark", dark); store("bridge.dark", dark ? "1" : "0"); }, [dark]);
  useEffect(() => { store("bridge.left", left ? "1" : "0"); }, [left]);
  useEffect(() => { store("bridge.right", right ? "1" : "0"); }, [right]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "k") { e.preventDefault(); setPalette((v) => !v); }
      if (k === "b") { e.preventDefault(); setLeft((v) => !v); }
      if (k === ".") { e.preventDefault(); setRight((v) => !v); }
    };
    addEventListener("keydown", h);
    return () => removeEventListener("keydown", h);
  }, []);

  const crew = (hub?.agents || []).filter((a) => (a.project || null) === project);
  const working = crew.filter(isActive).length;
  // Ce qui attend une décision humaine : autorisations, et questions « help » restées sans réponse.
  const approvals = (hub?.approvals || []).filter((x) => crew.some((a) => a.name === x.agent)).length;
  const helps = messages.filter((m, i) => m.type === "help" && m.to.includes("user")
    && !messages.slice(i + 1).some((r) => r.from === "user" && (r.reply_to === m.id || r.to.includes(m.from)))).length;
  const waiting = approvals + helps;
  const openContract = useCallback((key: string) => { setNoteFocus({ key, nonce: Date.now() }); setView("notes"); }, [setView]);
  const cost = crew.reduce((n, a) => n + (a.cost || 0), 0);
  const commands = useMemo<Cmd[]>(() => [
    { id: "problem", label: "Soumettre un problème", hint: "Chef d'équipe", run: () => setDialog("problem") },
    { id: "launch", label: "Lancer un agent", run: () => setDialog("launch") },
    { id: "telegram", label: "Telegram", run: () => setDialog("telegram") },
    ...VIEWS.map((v) => ({ id: v.id, label: `Aller à ${v.label}`, run: () => setView(v.id) })),
    { id: "theme", label: dark ? "Thème clair" : "Thème sombre", run: () => setDark((d) => !d) },
  ], [dark, setView]);
  const onSent = useCallback(() => setView("chat"), [setView]);

  const go = (v: View) => { setView(v); setDrawer(null); };
  return (
    <div className="flex h-dvh bg-bg text-ink">
      <Sidebar className="max-lg:!hidden" collapsed={left} onToggle={() => setLeft((v) => !v)} onTelegram={() => setDialog("telegram")} onPalette={() => setPalette(true)} dark={dark} onTheme={() => setDark((d) => !d)} />
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-line px-3 sm:gap-3 sm:px-6">
          <span className="contents lg:hidden"><IconButton label="Projets" onClick={() => setDrawer("projects")}><Menu size={18} /></IconButton></span>
          <h1 className="min-w-0 max-w-[40%] shrink-0 truncate text-[15px] font-semibold tracking-tight">{project ?? "Aucun projet"}</h1>
          {waiting > 0 ? (
            <button onClick={() => (approvals ? setDrawer("team") : go("chat"))}
              className="flex shrink-0 items-center gap-1.5 rounded-full bg-signal-soft px-2.5 py-0.5 text-[12.5px] font-medium text-signal">
              <span className="size-1.5 rounded-full bg-signal" />{waiting} à toi
            </button>
          ) : working > 0 && <span className="hidden shrink-0 text-[12.5px] text-ink-3 sm:inline">{working} au travail</span>}
          {cost > 0 && <span className="hidden text-[12.5px] text-ink-3 xl:inline">{money(cost)}</span>}
          <nav className="ml-3 hidden gap-0.5 md:flex" aria-label="Vues">
            {VIEWS.map((v) => (
              <button key={v.id} onClick={() => go(v.id)} aria-current={view === v.id}
                className={cn("flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] transition-colors", view === v.id ? "bg-sunken font-medium text-ink" : "text-ink-3 hover:text-ink")}>
                <v.icon size={15} />{v.label}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <Button variant="ghost" onClick={() => setDialog("launch")} aria-label="Lancer un agent"><Plus size={15} /><span className="hidden sm:inline">Lancer un agent</span></Button>
            <Button variant="primary" onClick={() => setDialog("problem")} disabled={!project} aria-label="Soumettre un problème"><Siren size={15} /><span className="hidden sm:inline">Soumettre un problème</span></Button>
            <span className="hidden xl:contents">
              <IconButton label={right ? "Afficher l'équipe (Ctrl+.)" : "Masquer l'équipe (Ctrl+.)"} onClick={() => setRight((v) => !v)}>
                {right ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}
              </IconButton>
            </span>
            <span className="contents xl:hidden"><IconButton label="Équipe" onClick={() => setDrawer("team")}><Users size={17} /></IconButton></span>
          </div>
        </header>
        <div className="flex min-h-0 flex-1 flex-col">
          {view === "chat" && <><MessageList onReply={setReplyTo} /><Composer replyTo={replyTo} onClearReply={() => setReplyTo(null)} prefill={null} /></>}
          {view === "board" && <Board onOpenContract={openContract} />}
          {view === "notes" && <Notes focus={noteFocus} />}
          {view === "activity" && <ActivityFeed />}
        </div>
        <nav className="flex shrink-0 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] md:hidden" aria-label="Vues">
          {VIEWS.map((v) => (
            <button key={v.id} onClick={() => go(v.id)} aria-current={view === v.id}
              className={cn("flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]", view === v.id ? "font-medium text-ink" : "text-ink-3")}>
              <v.icon size={18} />{v.label}
            </button>
          ))}
        </nav>
      </main>
      <TeamPanel className="max-xl:!hidden" collapsed={right} />
      {drawer && (
        <div className="fixed inset-0 z-40 flex xl:hidden" role="dialog" aria-modal="true" aria-label={drawer === "team" ? "Équipe" : "Projets"}
          onKeyDown={(e) => e.key === "Escape" && setDrawer(null)}>
          <button className="absolute inset-0 bg-black/30" aria-label="Fermer" onClick={() => setDrawer(null)} />
          {drawer === "projects"
            ? <div className="pop relative h-full shadow-float" onClick={(e) => (e.target as HTMLElement).closest("button[title]") && setDrawer(null)}>
                <Sidebar collapsed={false} onToggle={() => setDrawer(null)} onTelegram={() => setDialog("telegram")} onPalette={() => setPalette(true)} dark={dark} onTheme={() => setDark((d) => !d)} />
              </div>
            : <div className="pop relative ml-auto h-full max-w-[88vw] shadow-float"><TeamPanel collapsed={false} /></div>}
        </div>
      )}
      <LaunchDialog open={dialog === "launch"} onClose={() => setDialog(null)} />
      <ProblemDialog open={dialog === "problem"} onClose={() => setDialog(null)} onSent={onSent} />
      <TelegramDialog open={dialog === "telegram"} onClose={() => setDialog(null)} />
      <CommandPalette open={palette} onClose={() => setPalette(false)} commands={commands} />
      <Toaster />
    </div>
  );
}
