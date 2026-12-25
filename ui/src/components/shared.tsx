// Briques communes à toutes les vues, posées sur shadcn/ui : avatars, champs, confirmations, notifications.
import { useEffect, useId, useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "cn";
import { Crown } from "lucide-react";
import { toast as sonner } from "sonner";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Agent, Option } from "@/lib/api";
import { agentOf, displayName, monogram, STATUS, tint } from "@/lib/util";
import { ICONS } from "@/lib/icons";

export const toast = (text: string, tone: "info" | "error" = "info") => (tone === "error" ? sonner.error(text) : sonner.success(text));
export async function run<T>(p: Promise<T>, ok?: string): Promise<T | undefined> {
  try { const r = await p; if (ok) toast(ok); return r; } catch (e) { toast((e as Error).message, "error"); return undefined; }
}
export const copy = (text: string, ok: string) => navigator.clipboard.writeText(text).then(() => toast(ok), () => toast("Copie refusée par le navigateur.", "error"));

export function IconAction({ label, children, ...p }: ComponentProps<typeof Button> & { label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={label} {...p}>{children}</Button></TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

// ---------- Confirmation, appelable de n'importe où : if (await confirmAction({…})) … ----------
type Ask = { title: string; description: string; action: string; destructive?: boolean };
let open: (a: Ask, done: (ok: boolean) => void) => void = (_, done) => done(false);
export const confirmAction = (a: Ask) => new Promise<boolean>((done) => open(a, done));
export function ConfirmHost() {
  const [cur, setCur] = useState<{ a: Ask; done: (ok: boolean) => void } | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => { open = (a, done) => { setCur({ a, done }); setShown(true); }; }, []);
  const close = (ok: boolean) => { setShown(false); cur?.done(ok); };
  return (
    <AlertDialog open={shown} onOpenChange={(v) => { if (!v) close(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{cur?.a.title}</AlertDialogTitle>
          <AlertDialogDescription>{cur?.a.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Annuler</AlertDialogCancel>
          <AlertDialogAction variant={cur?.a.destructive ? "destructive" : "default"} onClick={() => close(true)}>{cur?.a.action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ---------- Champs ----------
export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="grid gap-1.5"><Label htmlFor={id}>{label}</Label>{children(id)}{hint && <p className="text-[12.5px] text-muted-foreground">{hint}</p>}</div>;
}
// Radix interdit la valeur vide, utilisée ici pour « par défaut ».
const NONE = "__none";
export function Pick({ id, value, onChange, options, placeholder, disabled, label }: {
  id?: string; value: string; onChange: (v: string) => void; options: Option[]; placeholder?: string; disabled?: boolean; label?: string;
}) {
  // Un modèle retiré de la liste reste affiché tel quel, au lieu d'un champ vide.
  const all = value && !options.some((o) => o.id === value) ? [...options, { id: value, label: value }] : options;
  const empty = options.some((o) => o.id === "");
  return (
    <Select value={value || (empty ? NONE : "")} onValueChange={(v) => onChange(v === NONE ? "" : v)} disabled={disabled}>
      <SelectTrigger id={id} className="w-full" aria-label={label}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent position="popper">
        {all.map((o) => <SelectItem key={o.id} value={o.id || NONE} disabled={o.installed === false}>{o.label}{o.installed === false && " (non installé)"}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
export function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className={cn("flex gap-3", hint ? "items-start" : "items-center")}>
      <div className="grid flex-1 gap-1"><Label htmlFor={id}>{label}</Label>{hint && <p className="text-[12.5px] text-muted-foreground">{hint}</p>}</div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  );
}
export const contextOptions = (limits: number[] = [0]): Option[] => limits.map((n) => ({ id: n ? String(n) : "", label: n ? `${n.toLocaleString("fr-FR")} tokens` : "Automatique" }));

// ---------- Avatar d'agent : tuile colorée, monogramme, voyant d'état, couronne pour le chef ----------
export function AgentAvatar({ name, agent, size = 32 }: { name: string; agent?: Agent; size?: number }) {
  const st = agent && STATUS[agent.status], me = agent ?? agentOf(name), Icon = me?.icon ? ICONS[me.icon]?.[0] : me?.lead ? Crown : undefined;
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }} aria-hidden="true">
      <span className="inline-flex size-full select-none items-center justify-center rounded-[28%] font-semibold text-white" style={{ background: tint(name), fontSize: size * 0.36 }}>
        {size < 18 ? null : Icon ? <Icon size={size * 0.54} /> : monogram(me?.label ? displayName(name).replace(/\s+/g, "-") : name)}
      </span>
      {st && <span className={cn("absolute -right-0.5 -bottom-0.5 rounded-full border-2 border-background", st.dot, (agent.status === "busy" || agent.status === "starting") && "working")}
        style={{ width: Math.max(9, size * 0.32), height: Math.max(9, size * 0.32) }} />}
    </span>
  );
}

export function Empty({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="m-auto flex max-w-sm flex-col items-center px-6 py-12 text-center">
      {icon && <div className="mb-3 text-muted-foreground">{icon}</div>}
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {children && <p className="mt-1.5 text-pretty text-muted-foreground">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
