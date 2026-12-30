// Briques communes à toutes les vues : boutons d'icône, champs, confirmations, notifications, états vides.
import { useEffect, useId, useRef, useState, type ComponentProps, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { cn } from "cn";
import { Check, ChevronDown, Copy } from "lucide-react";
import { RadioGroup } from "radix-ui";
import { toast as sonner } from "sonner";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { HubState, Option, Start } from "@/lib/api";
import { stored, store } from "@/lib/util";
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

// ---------- Panneau de droite, dont on tire le bord : souris, doigt ou flèches. Sa largeur est retenue ; un double clic rend celle d'origine. ----------
export function SidePanel({ id, label, usual, className, children }: { id: string; label: string; usual: string; className?: string; children: ReactNode }) {
  const [width, setWidth] = useState(() => Number(stored(`panel.${id}`)) || 0), [held, setHeld] = useState(false), box = useRef<HTMLElement>(null), now = () => box.current?.offsetWidth ?? 0;
  const set = (w: number) => { setWidth(w); store(`panel.${id}`, w ? String(Math.round(w)) : ""); };
  const move = (e: PointerEvent) => { if (held) setWidth(Math.max(320, box.current!.getBoundingClientRect().right - e.clientX)); };
  const drop = () => { if (held) { setHeld(false); if (width) set(now()); } };
  const keys = (e: KeyboardEvent) => { const d = e.key === "ArrowLeft" ? 24 : e.key === "ArrowRight" ? -24 : 0; if (d) { e.preventDefault(); set(now() + d); } };
  return (
    <aside ref={box} aria-label={label} style={{ width: width || usual }} className={cn("relative max-w-[62%] min-w-[320px] shrink-0 border-l", className)}>
      <div role="separator" aria-orientation="vertical" aria-label={tr("Width of the panel")} title={tr("Drag to resize, double-click to reset")} tabIndex={0} onKeyDown={keys} onDoubleClick={() => set(0)}
        onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setHeld(true); }} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}
        className={cn("absolute inset-y-0 -left-[5px] z-10 w-[9px] cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:left-1 after:w-0.5 after:transition-colors hover:after:bg-primary focus-visible:after:bg-ring", held && "after:bg-primary")} />
      {children}
    </aside>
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
// Un même modèle existe chez plusieurs outils : une fois la liste refermée, on voit encore chez lequel.
const withName = (o?: Option) => (o?.tool ? <>{o.label} <span className="text-muted-foreground">{o.tool}</span></> : undefined);
// Radix interdit la valeur vide, utilisée ici pour « par défaut ».
const NONE = "__none";
export function Pick({ id, value, onChange, options, placeholder, disabled, label }: {
  id?: string; value: string; onChange: (v: string) => void; options: Option[]; placeholder?: string; disabled?: boolean; label?: string;
}) {
  // Un modèle retiré de la liste reste affiché tel quel, au lieu d'un champ vide.
  const all = value && !options.some((o) => o.id === value) ? [...options, { id: value, label: value }] : options;
  const empty = options.some((o) => o.id === ""), groups = [...new Set(all.map((o) => o.group))];
  const row = (o: Option) => <SelectItem key={o.id} value={o.id || NONE} disabled={o.installed === false}>{o.label}{o.installed === false && tr(" (not installed)")}</SelectItem>;
  return (
    <Select value={value || (empty ? NONE : "")} onValueChange={(v) => onChange(v === NONE ? "" : v)} disabled={disabled}>
      <SelectTrigger id={id} className="w-full" aria-label={label}><SelectValue placeholder={placeholder}>{groups.length > 1 ? withName(all.find((o) => o.id === value)) : undefined}</SelectValue></SelectTrigger>
      <SelectContent position="popper">
        {groups.length > 1 ? groups.map((g) => <SelectGroup key={g ?? ""}>{g && <SelectLabel>{g}</SelectLabel>}{all.filter((o) => o.group === g).map(row)}</SelectGroup>) : all.map(row)}
      </SelectContent>
    </Select>
  );
}
// Certains agents donnent accès à cent modèles : au-delà d'une quinzaine, on cherche au lieu de faire défiler.
function Search({ id, label, value, onChange, options, onOther, onManage }: { id?: string; label?: string; value: string; onChange: (v: string) => void; options: Option[]; onOther?: () => void; onManage?: () => void }) {
  const [open, setOpen] = useState(false), groups = [...new Set(options.map((o) => o.group))], choose = (f: () => void) => { setOpen(false); f(); };
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild><button id={id} aria-label={label} type="button" role="combobox" aria-expanded={open} className="flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-input px-3 text-left text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50"><span className="truncate">{withName(options.find((o) => o.id === value)) ?? options.find((o) => o.id === value)?.label ?? value}</span><ChevronDown size={16} className="shrink-0 text-muted-foreground opacity-50" /></button></PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
        <Command><CommandInput placeholder={tr("Find a model")} /><CommandList className="max-h-72">
          <CommandEmpty>{tr("No model by that name.")}</CommandEmpty>
          {groups.map((g) => <CommandGroup key={g ?? ""} heading={g}>{options.filter((o) => o.group === g).map((o) => <CommandItem key={o.id} value={`${o.label} ${o.id} ${g ?? ""}`} onSelect={() => choose(() => onChange(o.id))}><span className="min-w-0 flex-1 truncate">{o.label}</span>{o.id === value && <Check />}</CommandItem>)}</CommandGroup>)}
          {(onOther || onManage) && <CommandGroup forceMount>{onOther && <CommandItem forceMount value={OTHER} onSelect={() => choose(onOther)}>{tr("Another model…")}</CommandItem>}{onManage && <CommandItem forceMount value={MANAGE} onSelect={() => choose(onManage)}>{tr("Models and tools…")}</CommandItem>}</CommandGroup>}
        </CommandList></Command>
      </PopoverContent>
    </Popover>
  );
}
// Un modèle de la liste donnée par l'outil, ou n'importe quel autre, écrit comme l'outil l'attend (GLM, une version précise…).
const OTHER = "__other", MANAGE = "__manage";
export function ModelPick({ id, value, onChange, options, only, onManage, label }: { id?: string; label?: string; value: string; onChange: (v: string) => void; options: Option[]; only?: boolean; onManage?: () => void }) { // only : rien d'autre que cette liste
  const [typing, setTyping] = useState(false), last = options.at(-1)?.group;
  if (!typing && options.length > 15) return <Search id={id} label={label} value={value} onChange={onChange} options={options} onOther={only ? undefined : () => setTyping(true)} onManage={onManage} />;
  if (!typing) return <Pick id={id} label={label} value={value} onChange={(v) => (v === OTHER ? setTyping(true) : v === MANAGE ? onManage?.() : onChange(v))} options={[...options, ...(only ? [] : [{ id: OTHER, label: tr("Another model…"), group: last }]), ...(onManage ? [{ id: MANAGE, label: tr("Models and tools…"), group: last }] : [])]} />;
  return <Input id={id} autoFocus defaultValue={value} spellCheck={false} autoComplete="off" placeholder={tr("Its exact name, for example glm-5")} onBlur={(e) => { setTyping(false); onChange(e.target.value.trim()); }}
    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setTyping(false); } }} />;
}
// Un modèle enregistré peut être un raccourci, son nom complet, ou le nom d'un de ses niveaux d'effort.
export const modelIn = (options: Option[], model: string) => options.find((o) => o.id === model) ?? options.find((o) => (o.id && o.full === model) || Object.values(o.ids ?? {}).includes(model));
const LEVEL: Record<string, string> = { none: tr("No thinking"), minimal: tr("Minimal"), low: tr("Low"), medium: tr("Medium"), high: tr("High"), xhigh: tr("Very high"), max: tr("Max"), ultra: tr("Ultra") };
// Les niveaux que ce modèle accepte, du plus rapide au plus poussé, sur une seule ligne. Automatique : son outil décide.
export const levelName = (l: string) => (l ? LEVEL[l] ?? l : tr("Automatic"));
export function Effort({ levels, level: value, setLevel: onChange, auto }: { levels: string[]; level: string; setLevel: (v: string) => void; auto: boolean }) {
  const at = levels.indexOf(value), id = useId();
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm"><span id={id} className="font-medium">{tr("Effort")}</span><span className="text-[13px] text-muted-foreground">{at < 0 ? tr("Automatic") : LEVEL[value] ?? value}</span></div>
      <RadioGroup.Root value={at < 0 ? "" : value} onValueChange={onChange} aria-labelledby={id} orientation="horizontal" className="flex items-center gap-1">
        {auto && <button type="button" aria-pressed={at < 0} onClick={() => onChange("")} className={cn("mr-1 h-7 shrink-0 rounded-md px-2.5 text-[12.5px] font-medium ring-1 ring-input hover:bg-accent", at < 0 ? "bg-mine ring-primary" : "text-muted-foreground")}>{tr("Auto")}</button>}
        {levels.map((l, i) => <Tip key={l} label={LEVEL[l] ?? l}><RadioGroup.Item value={l} aria-label={LEVEL[l] ?? l} className="group flex h-7 min-w-0 flex-1 items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"><span className={cn("h-2 w-full rounded-full transition-colors group-hover:bg-primary/45", i <= at ? "bg-primary group-hover:bg-primary" : "bg-muted")} /></RadioGroup.Item></Tip>)}
      </RadioGroup.Root>
      <p className="flex justify-between text-[12px] text-muted-foreground"><span className={cn(auto && "pl-15")}>{tr("faster, cheaper")}</span><span>{tr("thinks more")}</span></p>
    </div>
  );
}
// Le modèle choisi dans une liste et ses niveaux : changer de modèle garde l'effort s'il l'accepte.
export function useModel({ model, effort, options, onChange }: { model: string; effort: string; options: Option[]; onChange: (v: Start) => void }) {
  const now = modelIn(options, model), level = (now?.ids && Object.entries(now.ids).find(([, id]) => id === model)?.[0]) || effort;
  return { value: now?.id ?? model, level, levels: now?.efforts ?? [], auto: !now?.ids,
    pick: (v: string) => { const o = options.find((x) => x.id === v); onChange({ model: o?.ids?.[level] ?? v, effort: !o?.ids && o?.efforts?.includes(level) ? level : "" }); },
    setLevel: (v: string) => onChange(now?.ids ? { model: now.ids[v], effort: "" } : { model, effort: v }) };
}
// Un modèle, puis son effort : un modèle n'apparaît qu'une fois, même quand son outil lui donne un nom par niveau.
export function ModelField({ label, hint, model, effort, options, only, onManage, onChange }: { label: string; hint?: ReactNode; model: string; effort: string; options: Option[]; only?: boolean; onManage?: () => void; onChange: (v: { model: string; effort: string }) => void }) {
  const m = useModel({ model, effort, options, onChange });
  return (
    <>
      <Field label={label} hint={hint}>{(id) => <ModelPick id={id} value={m.value} onChange={m.pick} options={options} only={only} onManage={onManage} />}</Field>
      {!!m.levels.length && <Effort {...m} />}
    </>
  );
}
// Réglage de départ d'un agent, selon son outil et ce que son métier demande : le moteur l'a déjà calculé.
export const startOf = (hub: HubState | null, engine: string, job = ""): Start => hub?.starts[engine]?.[hub.jobLevels[job] ?? ""] ?? { model: "", effort: "" };
// Ce que l'utilisateur permet : tout, sauf s'il a choisi (Réglages, Modèles). Un nom qu'il a écrit lui-même n'est dans aucune liste.
export const isOff = (hub: HubState | null, engine: string) => hub?.settings.allowed[engine]?.length === 0;
export const offered = (hub: HubState | null, engine: string): Option[] => { const l = hub?.engineModels[engine] ?? [], only = hub?.settings.allowed[engine]; return only ? only.map((id) => l.find((m) => m.id === id) ?? { id, label: id }) : l; };
// Un modèle écrit avec son outil : « antigravity:gemini-… ». Un modèle Claude s'écrit seul.
export const withTool = (engine: string, id: string) => (engine === "claude" ? id : id ? `${engine}:${id}` : engine);
export const splitTool = (hub: HubState | null, v: string): [string, string] => { const [e, ...m] = v.split(":"); return hub?.engines.some((x) => x.id === e) ? [e, m.join(":")] : ["claude", v]; };
// Les modèles permis de tous les outils installés. all : même ceux qui ne le sont plus, pour nommer un choix passé.
export const everyModel = (hub: HubState | null, reviewing = false, all = false): Option[] => (hub?.engines ?? []).filter((e) => e.installed && (!reviewing || e.reviewer)).flatMap((e) =>
  (all ? hub?.engineModels[e.id] ?? [] : offered(hub, e.id)).map((m) => ({ ...m, ...(m.ids ? { ids: Object.fromEntries(Object.entries(m.ids).map(([l, id]) => [l, withTool(e.id, id)])) } : {}), id: withTool(e.id, m.id), label: m.id || e.id === "claude" ? m.label : tr("{0}, default model", e.name), group: toolName(e), ...(m.id ? { tool: e.name } : {}) })));
// Qui tient un poste ici, écrit comme dans les réglages : le modèle choisi ou celui qui le remplace, si son outil n'est pas là ou n'est plus permis.
export const postOf = (hub: HubState | null, kind: "lead" | "review"): Start => { const p = hub?.roles[kind]; return p ? { model: withTool(p.engine, p.model), effort: p.effort } : { model: "", effort: "" }; };
export const toolName = (e: { name: string; label: string }) => (e.name === e.label ? e.name : tr("{0}, with {1}", e.name, e.label));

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
export const contextOptions = (hub: HubState | null): Option[] => (hub?.contextLimits ?? [0]).map((n) => ({ id: n ? String(n) : "", label: n ? `${n.toLocaleString(LOCALE)} tokens` : tr("Automatic ({0} tokens)", (hub?.autoContext ?? 0).toLocaleString(LOCALE)) }));

// Claude Code et les agents branchés par le protocole commun demandent un accord en route. Codex, Antigravity et Gemini CLI ne le peuvent pas : ce choix fixe d'avance ce qu'ils peuvent faire.
const ALONE: Record<string, string> = { plan: tr("It reads and suggests, it changes nothing."), default: tr("It changes nothing: with this plan it can't ask for your go-ahead along the way."), acceptEdits: tr("It edits files. Anything that would need your go-ahead is denied."), auto: tr("It edits files and runs commands without asking you."), bypassPermissions: tr("No limits: it can do anything on this computer.") };
export function modeHint(hub: HubState | null, mode = "", engine = "claude") {
  const acp = hub?.engines.find((e) => e.id === engine)?.acp;
  if (acp && mode === "auto") return tr("It works in its folder without asking you. A file elsewhere, a command that wipes, publishes or deploys: it waits for your go-ahead.");
  return acp || engine === "claude" ? hub?.permissionModes.find((m) => m.id === mode)?.hint : ALONE[mode];
}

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
