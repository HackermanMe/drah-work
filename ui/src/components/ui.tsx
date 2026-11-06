// Briques d'interface : boutons, champs, dialogues, notifications, avatars d'agents.
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { X } from "lucide-react";
import type { Agent } from "../lib/api";
import { cn, monogram, STATUS, tint } from "../lib/util";

type Variant = "primary" | "secondary" | "ghost" | "danger";
const VARIANTS: Record<Variant, string> = {
  primary: "bg-accent text-accent-ink hover:brightness-110 shadow-sm",
  secondary: "bg-panel text-ink border border-line hover:border-line-strong hover:bg-raised",
  ghost: "text-ink-2 hover:text-ink hover:bg-sunken",
  danger: "text-alert hover:bg-alert-soft",
};
export function Button({ variant = "secondary", size = "md", className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" }) {
  return <button {...p} className={cn("inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:opacity-45 whitespace-nowrap",
    size === "sm" ? "h-7 px-2.5 text-[12.5px]" : "h-[34px] px-3 text-[13.5px]", VARIANTS[variant], className)} />;
}
export function IconButton({ label, className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button {...p} aria-label={label} title={label} className={cn("inline-flex size-8 items-center justify-center rounded-lg text-ink-3 hover:text-ink hover:bg-sunken transition-colors disabled:opacity-40", className)}>{children}</button>;
}
export const inputCls = "w-full rounded-lg border border-line bg-panel px-3 py-2 text-[13.5px] text-ink placeholder:text-ink-3 outline-none transition-colors focus:border-accent focus:ring-3 focus:ring-accent/15";
export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="rounded border border-line bg-sunken px-1.5 py-px font-mono text-[11px] text-ink-3">{children}</kbd>;

// Dialogue modal natif : Échap ferme, le focus reste dedans, l'arrière-plan est inerte.
export function Dialog({ open, onClose, title, description, children, width = "max-w-lg", footer }: {
  open: boolean; onClose: () => void; title: string; description?: ReactNode; children: ReactNode; width?: string; footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className={cn("m-auto w-[calc(100%-32px)] rounded-2xl border border-line bg-panel p-0 text-ink shadow-float backdrop:bg-black/40 backdrop:backdrop-blur-[2px]", width)}>
      {open && (
        <div className="pop flex max-h-[85vh] flex-col">
          <div className="flex items-start gap-3 px-5 pt-5 pb-3">
            <div className="min-w-0 flex-1">
              <h2 className="text-[16px] font-semibold tracking-tight">{title}</h2>
              {description && <p className="mt-1 text-[13px] text-ink-2">{description}</p>}
            </div>
            <IconButton label="Fermer" onClick={onClose} className="-mr-1.5 -mt-1"><X size={16} /></IconButton>
          </div>
          <div className="min-h-0 flex-1 overflow-auto px-5 pb-5">{children}</div>
          {footer && <div className="flex justify-end gap-2 rounded-b-2xl border-t border-line bg-raised px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

// Notifications éphémères, appelables de n'importe où.
type Toast = { id: number; text: string; tone: "info" | "error" };
let push: (t: Toast) => void = () => {};
let seq = 0;
export const toast = (text: string, tone: Toast["tone"] = "info") => push({ id: ++seq, text, tone });
export function Toaster() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => {
    push = (t) => { setItems((x) => [...x, t]); setTimeout(() => setItems((x) => x.filter((y) => y.id !== t.id)), t.tone === "error" ? 6000 : 3500); };
  }, []);
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-2" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={cn("pop pointer-events-auto max-w-[90vw] rounded-xl px-4 py-2.5 text-[13.5px] shadow-float", t.tone === "error" ? "bg-alert text-white" : "bg-ink text-bg")}>{t.text}</div>
      ))}
    </div>
  );
}
export async function run<T>(p: Promise<T>, ok?: string): Promise<T | undefined> {
  try { const r = await p; if (ok) toast(ok); return r; } catch (e) { toast((e as Error).message, "error"); return undefined; }
}

// Avatar d'agent : tuile colorée, monogramme, voyant d'état, étoile pour le chef d'équipe.
export function Avatar({ name, agent, size = 32 }: { name: string; agent?: Agent; size?: number }) {
  const status = agent?.status;
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }} title={agent ? `${name} : ${STATUS[agent.status].label}` : name}>
      <span className="inline-flex size-full select-none items-center justify-center rounded-[28%] font-semibold text-white"
        style={{ background: tint(name), fontSize: size * (agent?.lead ? 0.46 : 0.36) }}>{agent?.lead ? "★" : monogram(name)}</span>
      {status && <span className={cn("absolute -right-0.5 -bottom-0.5 rounded-full border-2 border-panel", STATUS[status].dot, (status === "busy" || status === "starting") && "animate-pulse")}
        style={{ width: Math.max(9, size * 0.32), height: Math.max(9, size * 0.32) }} />}
    </span>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center px-6 py-12 text-center">
      {icon && <div className="mb-3 flex size-11 items-center justify-center rounded-xl bg-sunken text-ink-3">{icon}</div>}
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {children && <div className="mt-1.5 text-[13.5px] text-ink-2">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
