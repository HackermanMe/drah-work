// Un seul menu pour toute l'application : clic droit, bouton « … » et touche Menu du clavier ouvrent le même, décrit par des données.
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { cn } from "cn";
import { Check, MoreHorizontal, type LucideIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Face } from "./Face";
import { IconAction, Keys } from "./shared";
import { tr } from "@/lib/i18n";

export type Item = "-" | { title: string } | { emojis: string[]; mine?: string[]; pick: (emoji: string) => void }
  | { label: string; icon?: LucideIcon; face?: string; keys?: string; hint?: string; danger?: boolean; off?: boolean; on?: boolean; run?: () => void; sub?: Item[] };

type At = { x: number; y: number; w?: number; h?: number; end?: boolean };
let show: (at: At, items: Item[]) => void = () => {};
export const openMenu = (at: At, items: Item[]) => show(at, items);
export function openMenuAt(el: Element, items: Item[], end = false) { const r = el.getBoundingClientRect(); show({ x: r.x, y: r.y, w: r.width, h: r.height, end }, items); }

function Rows({ items, act }: { items: Item[]; act: (f?: () => void) => void }) {
  return items.map((it, i) => {
    if (it === "-") return <DropdownMenuSeparator key={i} />;
    if ("title" in it) return <DropdownMenuLabel key={i} className="px-2.5 text-[12px] font-medium text-muted-foreground">{it.title}</DropdownMenuLabel>;
    if ("emojis" in it) return (
      <div key={i} className="flex max-w-[272px] flex-wrap gap-0.5 px-1 py-0.5">
        {it.emojis.map((e) => <DropdownMenuItem key={e} onSelect={() => act(() => it.pick(e))} aria-label={tr("React with {0}", e)} className={cn("size-9 justify-center rounded-full p-0 text-[19px] transition-transform focus:scale-115", it.mine?.includes(e) && "bg-mine")}>{e}</DropdownMenuItem>)}
      </div>
    );
    const inner = <>{it.face ? <Face name={it.face} size={20} className="-mx-0.5" /> : it.icon ? <it.icon /> : null}<span className="min-w-0 truncate">{it.label}</span>{it.hint && <span className="ml-auto max-w-32 truncate pl-3 text-[12px] text-muted-foreground">{it.hint}</span>}</>;
    if (it.sub) return (
      <DropdownMenuSub key={i}>
        <DropdownMenuSubTrigger disabled={it.off || !it.sub.length} className="gap-2.5 rounded-lg px-2.5 text-[13.5px] data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg:not([class*='text-'])]:text-muted-foreground">{inner}</DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="max-h-80 overflow-y-auto"><Rows items={it.sub} act={act} /></DropdownMenuSubContent>
      </DropdownMenuSub>
    );
    return <DropdownMenuItem key={i} disabled={it.off} variant={it.danger ? "destructive" : "default"} onSelect={() => act(it.run)}>{inner}{it.on && <Check className="ml-auto" />}{it.keys && <Keys keys={it.keys} className="ml-auto pl-4" />}</DropdownMenuItem>;
  });
}

export function MenuHost() {
  const [m, setM] = useState<{ at: At; items: Item[]; n: number } | null>(null);
  const [open, setOpen] = useState(false);
  const back = useRef<HTMLElement | null>(null), chosen = useRef(false);
  useEffect(() => { show = (at, items) => { back.current = document.activeElement as HTMLElement; chosen.current = false; setM((x) => ({ at, items, n: (x?.n ?? 0) + 1 })); setOpen(true); }; }, []);
  if (!m) return null;
  const { x, y, w = 0, h = 0, end } = m.at;
  return (
    <DropdownMenu key={m.n} open={open} onOpenChange={setOpen} modal={false}>
      <DropdownMenuTrigger asChild><span aria-hidden="true" tabIndex={-1} className="pointer-events-none fixed" style={{ left: x, top: y, width: w, height: h }} /></DropdownMenuTrigger>
      <DropdownMenuContent align={end ? "end" : "start"} side="bottom" sideOffset={h ? 5 : 1} collisionPadding={8} className="max-w-80 min-w-52"
        onCloseAutoFocus={(e) => { e.preventDefault(); if (!chosen.current) back.current?.focus({ preventScroll: true }); }}>
        <Rows items={m.items} act={(f) => { chosen.current = true; f?.(); }} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Clic droit n'importe où : le menu de l'élément marqué data-menu. Le menu du navigateur reste sur les liens, images, champs et textes sélectionnés, ou avec Maj.
export function contextMenu(e: MouseEvent, itemsFor: (key: string) => Item[]) {
  const t = e.target as HTMLElement, picked = getSelection();
  if (e.shiftKey || t.closest("a, input, textarea, img, video, audio") || (picked && !picked.isCollapsed && picked.containsNode(t, true))) return;
  const key = t.closest<HTMLElement>("[data-menu]")?.dataset.menu, items = key ? itemsFor(key) : [];
  if (!items.length) return;
  e.preventDefault();
  openMenu({ x: e.clientX, y: e.clientY }, items);
}

export const MoreButton = ({ label, items, className }: { label: string; items: () => Item[]; className?: string }) => (
  <IconAction label={label} aria-haspopup="menu" className={className} onClick={(e) => { e.stopPropagation(); openMenuAt(e.currentTarget, items(), true); }}><MoreHorizontal /></IconAction>
);
