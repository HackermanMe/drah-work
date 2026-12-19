// Colonne des projets : repliable (Ctrl+B), voyants d'équipe, création de projet, Telegram, thème.
import { useState } from "react";
import { FolderPlus, Trash2, Moon, PanelLeftClose, PanelLeftOpen, Search, Send, Sun, WifiOff } from "lucide-react";
import { actions, selectProject, useStore } from "../lib/api";
import { cn } from "../lib/util";
import { IconButton, Kbd, inputCls, run } from "./ui";

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" className="fill-ink" />
      <path d="M10.5 16 21 9.5M10.5 16 21 22.5" stroke="#8a93a8" strokeWidth="2" strokeLinecap="round" />
      <circle cx="9" cy="16" r="4" fill="#f7f7f5" /><circle cx="22.5" cy="9" r="3.4" fill="#9db0ea" /><circle cx="22.5" cy="23" r="3.4" fill="#e0b25a" />
    </svg>
  );
}

export function Sidebar({ collapsed, onToggle, onTelegram, onPalette, dark, onTheme, className }: {
  className?: string; collapsed: boolean; onToggle: () => void; onTelegram: () => void; onPalette: () => void; dark: boolean; onTheme: () => void;
}) {
  const hub = useStore((s) => s.hub);
  const current = useStore((s) => s.project);
  const connected = useStore((s) => s.connected);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");

  const create = async () => {
    if (!name.trim()) return setAdding(false);
    const r = await run(actions.createProject(name));
    setName(""); setAdding(false);
    if (r) selectProject(r.project);
  };

  return (
    <nav className={cn("flex h-full shrink-0 flex-col border-r border-line bg-panel transition-[width] duration-200", collapsed ? "w-[60px]" : "w-[248px]", className)} aria-label="Projets">
      <div className={cn("flex h-14 shrink-0 items-center gap-2.5 px-4", collapsed && "justify-center px-0")}>
        {!collapsed && <><Logo /><span className="flex-1 text-[14.5px] font-semibold tracking-tight">Agent Bridge</span></>}
        <IconButton label={collapsed ? "Déplier (Ctrl+B)" : "Replier (Ctrl+B)"} onClick={onToggle}>
          {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
        </IconButton>
      </div>

      {!collapsed && (
        <button onClick={onPalette} className="mx-3 mb-3 flex h-8 items-center gap-2 rounded-lg border border-line bg-sunken px-2.5 text-[13px] text-ink-3 hover:border-line-strong">
          <Search size={14} /><span className="flex-1 text-left">Rechercher, agir…</span><Kbd>Ctrl K</Kbd>
        </button>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-2">
        {!collapsed && <div className="px-2 pb-1.5 pt-1 text-[12px] font-medium text-ink-3">Projets</div>}
        {hub?.projects.map((p) => {
          const crew = hub.agents.filter((a) => a.project === p);
          const working = crew.filter((a) => a.status === "busy" || a.status === "starting").length;
          const waiting = hub.approvals.filter((x) => crew.some((a) => a.name === x.agent)).length;
          const remove = () => {
            if (!confirm(`Supprimer le projet « ${p} » ?\n\nSes cartes, ses contrats et son chef d'équipe sont supprimés. Ses agents et leurs dossiers sont conservés, sans projet.`)) return;
            run(actions.deleteProject(p), "Projet supprimé.");
            if (p === current) selectProject(null);
          };
          return (
            <div key={p} className="group relative">
            <button onClick={() => selectProject(p)} title={p}
              className={cn("group mb-0.5 flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors",
                p === current ? "bg-accent-soft text-ink" : "text-ink-2 hover:bg-sunken hover:text-ink", collapsed && "justify-center")}>
              <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-md text-[12px] font-semibold uppercase",
                p === current ? "bg-accent text-accent-ink" : "bg-sunken text-ink-2")}>{p.slice(0, 2)}</span>
              {!collapsed && (
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium">{p}</span>
                  <span className="mt-0.5 flex items-center gap-1">
                    <span className="text-[11.5px] text-ink-3">{working ? `${working} au travail` : crew.length ? `${crew.length} agent${crew.length > 1 ? "s" : ""}` : "vide"}</span>
                  </span>
                </span>
              )}
              {waiting > 0 && <span className="flex size-5 items-center justify-center rounded-full bg-alert text-[11px] font-semibold text-white" title="Autorisations en attente">{waiting}</span>}
            </button>
            {!collapsed && <IconButton label={`Supprimer le projet ${p}`} onClick={remove} className="absolute right-1.5 top-1/2 -translate-y-1/2 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"><Trash2 size={14} /></IconButton>}
            </div>
          );
        })}

        {!collapsed && (adding ? (
          <form className="px-1 pt-1" onSubmit={(e) => { e.preventDefault(); create(); }}>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={create} onKeyDown={(e) => e.key === "Escape" && setAdding(false)}
              placeholder="Nom du projet" className={inputCls} aria-label="Nom du nouveau projet" />
          </form>
        ) : (
          <button onClick={() => setAdding(true)} className="mt-1 flex w-full items-center gap-2 rounded-lg px-2 py-2 text-[13px] text-ink-3 hover:bg-sunken hover:text-ink">
            <FolderPlus size={15} /> Nouveau projet
          </button>
        ))}
        {collapsed && <IconButton label="Nouveau projet" className="mx-auto mt-1 flex" onClick={() => { onToggle(); setAdding(true); }}><FolderPlus size={16} /></IconButton>}
      </div>

      <div className={cn("flex shrink-0 items-center gap-1 border-t border-line p-2", collapsed && "flex-col")}>
        <button onClick={onTelegram} title="Telegram" className={cn("flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-[12.5px] text-ink-2 hover:bg-sunken", collapsed && "flex-none justify-center")}>
          <Send size={15} className={hub?.telegram.paired ? "text-link" : ""} />
          {!collapsed && <span className="truncate">{hub?.telegram.paired ? `@${hub.telegram.bot}` : "Relier Telegram"}</span>}
        </button>
        {!connected && <span title="Démon injoignable : relance « bridge »" className="text-alert"><WifiOff size={15} /></span>}
        <IconButton label={dark ? "Thème clair" : "Thème sombre"} onClick={onTheme}>{dark ? <Sun size={16} /> : <Moon size={16} />}</IconButton>
      </div>
    </nav>
  );
}
