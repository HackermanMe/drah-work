// Briques communes à toutes les vues : boutons d'icône, champs, confirmations, notifications, états vides.
import { useEffect, useId, useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "cn";
import { Copy } from "lucide-react";
import { toast as sonner } from "sonner";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { HubState, Option } from "@/lib/api";
import { objects } from "@/office/rooms";
import { LOCALE, tr } from "@/lib/i18n";

export const toast = (text: string, tone: "info" | "error" = "info", undo?: () => void) =>
  (tone === "error" ? sonner.error(text) : sonner.success(text, undo && { action: { label: tr("Undo"), onClick: undo }, duration: 5000 }));
export async function run<T>(p: Promise<T>, ok?: string): Promise<T | undefined> {
  try { const r = await p; if (ok) toast(ok); return r; } catch (e) { toast((e as Error).message, "error"); return undefined; }
}
export const copy = (text: string, ok = tr("Copied.")) => navigator.clipboard.writeText(text).then(() => toast(ok), () => toast(tr("The browser refused to copy."), "error"));

export const Code = ({ text, className }: { text: string; className?: string }) => <div className={cn("flex items-center gap-2 rounded-lg bg-muted py-1 pr-1 pl-3", className)}><code className="w-0 flex-1 truncate font-mono text-[12.5px]" title={text}>{text}</code><Button type="button" size="icon-sm" variant="ghost" aria-label={tr("Copy")} onClick={() => copy(text, tr("Command copied."))}><Copy /></Button></div>;

export const Key = ({ children, className }: { children: ReactNode; className?: string }) => <kbd className={cn("key", className)}>{children}</kbd>;
export const Keys = ({ keys, className }: { keys: string; className?: string }) => <span className={cn("inline-flex gap-1", className)}>{keys.split(" ").map((k) => <Key key={k}>{k}</Key>)}</span>;

export function Tip({ label, keys, side, children }: { label: string; keys?: string; side?: "top" | "right" | "bottom" | "left"; children: ReactNode }) {
  return <Tooltip><TooltipTrigger asChild>{children}</TooltipTrigger><TooltipContent side={side}>{label}{keys && <span className="ml-1.5 opacity-65">{keys}</span>}</TooltipContent></Tooltip>;
}
export function IconAction({ label, keys, side, children, ...p }: ComponentProps<typeof Button> & { label: string; keys?: string; side?: "top" | "right" | "bottom" | "left" }) {
  return <Tip label={label} keys={keys} side={side}><Button type="button" variant="ghost" size="icon-sm" aria-label={label} {...p}>{children}</Button></Tip>;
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
          <AlertDialogCancel>{tr("Cancel")}</AlertDialogCancel>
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
        {all.map((o) => <SelectItem key={o.id} value={o.id || NONE} disabled={o.installed === false}>{o.label}{o.installed === false && tr(" (not installed)")}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
export function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className={cn("flex gap-3", hint ? "items-start" : "items-center")}>
      <div className="grid flex-1 gap-1"><Label htmlFor={id} className="leading-snug">{label}</Label>{hint && <p className="text-[12.5px] text-muted-foreground">{hint}</p>}</div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  );
}
// Deux à quatre choix courts, tous visibles.
export function Choose<T extends string>({ label, value, onChange, options, size }: { label: string; value: T; onChange: (v: T) => void; options: [T, ReactNode][]; size?: "sm" }) {
  return (
    <ToggleGroup type="single" value={value} onValueChange={(v) => v && onChange(v as T)} aria-label={label} spacing={0.5} className="w-fit max-w-full flex-wrap rounded-lg bg-muted p-0.5">
      {options.map(([id, text]) => <ToggleGroupItem key={id} value={id} className={cn("rounded-md text-[13px] text-muted-foreground hover:bg-transparent hover:text-foreground data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-lift", size === "sm" ? "h-6.5 px-2" : "h-8 px-3")}>{text}</ToggleGroupItem>)}
    </ToggleGroup>
  );
}
export const contextOptions = (limits: number[] = [0]): Option[] => limits.map((n) => ({ id: n ? String(n) : "", label: n ? `${n.toLocaleString(LOCALE)} tokens` : tr("Automatic") }));

// Seul Claude peut demander un accord en route : pour les autres, ce choix fixe d'avance ce qu'ils peuvent faire.
const ALONE: Record<string, string> = { plan: tr("It reads and suggests, it changes nothing."), default: tr("It changes nothing: with this plan it can't ask for your go-ahead along the way."), acceptEdits: tr("It edits files. Anything that would need your go-ahead is denied."), auto: tr("It edits files and runs commands without asking you."), bypassPermissions: tr("No limits: it can do anything on this computer.") };
export const modeHint = (hub: HubState | null, mode = "", claude = true) => (claude ? hub?.permissionModes.find((m) => m.id === mode)?.hint : ALONE[mode]);

// ---------- Objets du décor, réutilisés dans l'interface ----------
const drawn = new Map<string, string>();
export function PixelObject({ name, scale = 3, className }: { name: keyof ReturnType<typeof objects>; scale?: number; className?: string }) {
  const s = objects()[name];
  let url = drawn.get(name);
  if (!url) drawn.set(name, (url = s.toDataURL()));
  return <img src={url} alt="" aria-hidden="true" draggable={false} width={s.width * scale} height={s.height * scale} className={cn("pixel shrink-0 select-none", className)} />;
}

export function Empty({ object, title, children, action }: { object?: keyof ReturnType<typeof objects>; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="m-auto flex max-w-sm flex-col items-center px-6 py-12 text-center">
      {object && <PixelObject name={object} scale={4} className="mb-4" />}
      <h3 className="text-[16px] font-semibold">{title}</h3>
      {children && <p className="mt-1.5 text-pretty text-muted-foreground">{children}</p>}
      {action && <div className="mt-4 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
