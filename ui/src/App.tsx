// Mise en page : projets à gauche, vue centrale (discussion, tableau, notes, activité), équipe à droite.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity as Pulse, KanbanSquare, MessagesSquare, NotebookPen, PanelRightClose, PanelRightOpen, Plus, Siren } from "lucide-react";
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
  const [view, setView] = useState<View>("chat");
  const [left, setLeft] = useState(stored("bridge.left", "0") === "1");
  const [right, setRight] = useState(stored("bridge.right", "0") === "1");
  const [dark, setDark] = useState(stored("bridge.dark", matchMedia("(prefers-color-scheme: dark)").matches ? "1" : "0") === "1");
  const [dialog, setDialog] = useState<null | "launch" | "problem" | "telegram">(null);
  const [palette, setPalette] = useState(false);
  const [replyTo, setReplyTo] = useState<Message | null>(null);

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
  const cost = crew.reduce((n, a) => n + (a.cost || 0), 0);
  const commands = useMemo<Cmd[]>(() => [
    { id: "problem", label: "Soumettre un problème", hint: "Chef d'équipe", run: () => setDialog("problem") },
    { id: "launch", label: "Lancer un agent", run: () => setDialog("launch") },
    { id: "telegram", label: "Telegram", run: () => setDialog("telegram") },
    ...VIEWS.map((v) => ({ id: v.id, label: `Aller à ${v.label}`, run: () => setView(v.id) })),
    { id: "theme", label: dark ? "Thème clair" : "Thème sombre", run: () => setDark((d) => !d) },
  ], [dark]);
  const onSent = useCallback(() => setView("chat"), []);

  return (
    <div className="flex h-dvh bg-bg text-ink">
      <Sidebar collapsed={left} onToggle={() => setLeft((v) => !v)} onTelegram={() => setDialog("telegram")} onPalette={() => setPalette(true)} dark={dark} onTheme={() => setDark((d) => !d)} />
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-5">
          <h1 className="truncate text-[15px] font-semibold tracking-tight">{project ?? "Aucun projet"}</h1>
          {working > 0 && <span className="flex items-center gap-1.5 rounded-full bg-busy-soft px-2.5 py-0.5 text-[12px] font-medium text-busy"><span className="size-1.5 animate-pulse rounded-full bg-busy" />{working} au travail</span>}
          {cost > 0 && <span className="text-[12px] text-ink-3">{money(cost)}</span>}
          <nav className="ml-4 flex gap-0.5" aria-label="Vues">
            {VIEWS.map((v) => (
              <button key={v.id} onClick={() => setView(v.id)} aria-current={view === v.id}
                className={cn("flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors", view === v.id ? "bg-sunken text-ink" : "text-ink-3 hover:text-ink")}>
                <v.icon size={15} />{v.label}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Button onClick={() => setDialog("launch")}><Plus size={15} />Lancer un agent</Button>
            <Button variant="primary" onClick={() => setDialog("problem")} disabled={!project}><Siren size={15} />Soumettre un problème</Button>
            <IconButton label={right ? "Masquer l'équipe (Ctrl+.)" : "Afficher l'équipe (Ctrl+.)"} onClick={() => setRight((v) => !v)}>
              {right ? <PanelRightOpen size={17} /> : <PanelRightClose size={17} />}
            </IconButton>
          </div>
        </header>
        <div className="flex min-h-0 flex-1 flex-col">
          {view === "chat" && <><MessageList onReply={setReplyTo} /><Composer replyTo={replyTo} onClearReply={() => setReplyTo(null)} prefill={null} /></>}
          {view === "board" && <Board />}
          {view === "notes" && <Notes />}
          {view === "activity" && <ActivityFeed />}
        </div>
      </main>
      <TeamPanel collapsed={right} />
      <LaunchDialog open={dialog === "launch"} onClose={() => setDialog(null)} />
      <ProblemDialog open={dialog === "problem"} onClose={() => setDialog(null)} onSent={onSent} />
      <TelegramDialog open={dialog === "telegram"} onClose={() => setDialog(null)} />
      <CommandPalette open={palette} onClose={() => setPalette(false)} commands={commands} />
      <Toaster />
    </div>
  );
}
