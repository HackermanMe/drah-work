// Palette de commandes (Ctrl+K) : changer de projet ou de vue, lancer une action.
import { useEffect, useMemo, useRef, useState } from "react";
import { selectProject, useStore } from "../lib/api";
import { cn } from "../lib/util";

export interface Cmd { id: string; label: string; hint?: string; run: () => void; }

export function CommandPalette({ open, onClose, commands }: { open: boolean; onClose: () => void; commands: Cmd[] }) {
  const hub = useStore((s) => s.hub);
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (open) { setQ(""); setIdx(0); setTimeout(() => input.current?.focus(), 0); } }, [open]);
  const all = useMemo<Cmd[]>(() => [
    ...commands,
    ...(hub?.projects || []).map((p) => ({ id: `p:${p}`, label: `Projet ${p}`, hint: "Aller", run: () => selectProject(p) })),
  ], [commands, hub]);
  const list = all.filter((c) => c.label.toLowerCase().includes(q.toLowerCase())).slice(0, 10);
  if (!open) return null;
  const go = (c?: Cmd) => { if (c) { onClose(); c.run(); } };
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center bg-black/40 pt-[15vh] backdrop-blur-[2px]" onClick={onClose}>
      <div className="pop w-[min(560px,92vw)] overflow-hidden rounded-2xl border border-line bg-panel shadow-float" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Palette de commandes">
        <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setIdx(0); }} placeholder="Chercher une action ou un projet…"
          className="w-full border-b border-line bg-transparent px-4 py-3.5 text-[14.5px] outline-none placeholder:text-ink-3" aria-label="Rechercher"
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(i + 1, list.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(i - 1, 0)); }
            if (e.key === "Enter") go(list[idx]);
          }} />
        <div className="max-h-80 overflow-y-auto p-1.5" role="listbox">
          {list.map((c, i) => (
            <button key={c.id} role="option" aria-selected={i === idx} onMouseEnter={() => setIdx(i)} onClick={() => go(c)}
              className={cn("flex w-full items-center rounded-lg px-3 py-2 text-left text-[13.5px]", i === idx && "bg-accent-soft")}>
              <span className="flex-1">{c.label}</span>{c.hint && <span className="text-[12px] text-ink-3">{c.hint}</span>}
            </button>
          ))}
          {!list.length && <p className="px-3 py-6 text-center text-[13px] text-ink-3">Aucun résultat.</p>}
        </div>
      </div>
    </div>
  );
}
