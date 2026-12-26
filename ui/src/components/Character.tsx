// Le personnage de chacun : on voit le résultat à chaque clic, et le dé en propose un autre.
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "cn";
import { Dices, RotateCcw, Shirt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getStore } from "@/lib/api";
import { autoHue, fullLook, parseLook, projectHue, solid, writeLook } from "@/lib/util";
import { ui, useUi } from "@/lib/ui";
import { EXTRA, H, HAIR, OUTFIT, person, SKIN, TONE, W, type Look, type Pose, type Role } from "@/office/people";
import { css } from "@/office/pixels";
import { Portrait } from "./Face";
import { IconAction } from "./shared";
import { tr } from "@/lib/i18n";

const HUES: [string, string][] = [["25", tr("Red")], ["50", tr("Orange")], ["85", tr("Ochre")], ["140", tr("Green")], ["185", tr("Turquoise")], ["235", tr("Sky blue")], ["262", tr("Blue")], ["300", tr("Purple")], ["350", tr("Pink")]];
const NAMES: Record<string, string> = { court: tr("Short"), carre: tr("Bob"), chignon: tr("Bun"), afro: tr("Afro"), long: tr("Long"), meche: tr("Side-swept"), barbe: tr("Beard"), bonnet: tr("Beanie"), foulard: tr("Headscarf"), rien: tr("None"), lunettes: tr("Glasses"), casque: tr("Headphones"), moustache: tr("Mustache"), pull: tr("Sweater"), mariniere: tr("Striped shirt"), salopette: tr("Overalls"), veste: tr("Jacket") };

// Le personnage en pied, qui cligne des yeux, travaille ou dort.
const LOOPS: Record<string, Pose[]> = { fixe: ["stand"], libre: ["stand", "stand", "stand", "blink", "stand", "mug", "mug", "sip", "mug", "stand"], travail: ["type1", "type2"], pause: ["sleep"], salut: ["wave", "stand", "wave", "stand", "stand", "stand", "blink", "stand", "stand"] };
const frames = new Map<string, string>();
export function Body({ name, hue, look, role, loop = "libre", scale = 4, className }: { name: string; hue: number; look?: string; role?: Role; loop?: keyof typeof LOOPS; scale?: number; className?: string }) {
  const still = useUi((u) => u.calm) || matchMedia("(prefers-reduced-motion: reduce)").matches, [i, setI] = useState(0), poses = LOOPS[loop];
  useEffect(() => { if (still || poses.length < 2) return; const t = setInterval(() => { if (document.visibilityState === "visible") setI((x) => x + 1); }, loop === "travail" ? 190 : 320); return () => clearInterval(t); }, [still, poses, loop]);
  const pose = poses[still ? 0 : i % poses.length], key = `${name}|${hue}|${look}|${role}|${pose}`;
  let url = frames.get(key);
  if (!url) { if (frames.size > 400) frames.clear(); frames.set(key, (url = person(name, hue, parseLook(look), role).get(pose).toDataURL())); }
  return <img src={url} alt="" aria-hidden="true" decoding="sync" draggable={false} width={W * scale} height={H * scale} className={cn("pixel shrink-0 select-none", className)} />;
}

export function Hues({ value, auto, onChange }: { value: string; auto: number; onChange: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={tr("Color")}>
      {([["", tr("Automatic")], ...HUES] as [string, string][]).map(([h, label]) => (
        <button key={label} type="button" role="radio" aria-checked={value === h} aria-label={label} title={label} onClick={() => onChange(h)} className={cn("grid size-8 place-items-center rounded-full hover:bg-accent", value === h && "ring-2 ring-foreground")}>
          <span className="grid size-6 place-items-center rounded-full text-[11px] font-semibold text-white" style={{ background: solid(h || auto) }}>{!h && "A"}</span>
        </button>
      ))}
    </div>
  );
}

const Line = ({ label, children }: { label: string; children: ReactNode }) => <div className="grid gap-1.5"><p className="text-[13px] font-medium">{label}</p><div className="flex flex-wrap gap-1" role="radiogroup" aria-label={label}>{children}</div></div>;
const any = <T,>(l: readonly T[]) => l[Math.floor(Math.random() * l.length)];

export function Character({ name, role, look, color, onChange }: { name: string; role?: Role; look: string; color: string; onChange: (p: { look?: string; color?: string }) => void }) {
  const open = useUi((u) => u.dressing), l = fullLook(name, look), auto = name === "user" ? projectHue(getStore().project) : autoHue(name), hue = color ? Number(color) : auto;
  const put = (p: Partial<Look>) => onChange({ look: writeLook({ ...l, ...p }) });
  const cell = (on: boolean) => cn("grid place-items-center rounded-lg p-0.5 hover:bg-accent", on && "bg-mine ring-2 ring-primary hover:bg-mine");
  const face = <K extends "hair" | "extra">(k: K, v: Look[K]) => <button key={v} type="button" role="radio" aria-checked={l[k] === v} aria-label={NAMES[v]} title={NAMES[v]} onClick={() => put({ [k]: v } as Partial<Look>)} className={cell(l[k] === v)}><Portrait name={name} hue={hue} look={writeLook({ ...l, [k]: v })} role={role} size={36} /></button>;
  const paint = (k: "skin" | "tone", list: typeof SKIN) => list.map((c, i) => <button key={i} type="button" role="radio" aria-checked={l[k] === i} aria-label={tr("Shade {0}", i + 1)} onClick={() => put({ [k]: i })} className={cn("grid size-8 place-items-center rounded-full hover:bg-accent", l[k] === i && "ring-2 ring-foreground")}><span className="size-6 rounded-full ring-1 ring-black/10" style={{ background: css(c) }} /></button>);
  return (
    <section aria-label={tr("Character")} className="grid gap-4">
      <div className="flex items-end gap-4 overflow-hidden rounded-2xl px-4 pt-3" style={{ background: `linear-gradient(oklch(0.84 0.075 ${hue}) 82%, oklch(0.68 0.09 ${hue}) 82%)` }}>
        <Body name={name} hue={hue} look={look} role={role} loop="salut" scale={4} className="-mb-1" />
        <div className="mb-8 ml-auto flex gap-1.5">{(look || color) && open && <IconAction label={tr("Back to the original look")} variant="outline" className="border-transparent" onClick={() => onChange({ look: "", color: "" })}><RotateCcw /></IconAction>}<Button type="button" size="sm" variant="outline" aria-expanded={open} className="border-transparent" onClick={() => ui.dress(!open)}><Shirt />{open ? tr("Done") : tr("Dress up")}</Button><Button type="button" size="sm" variant="ink" onClick={() => onChange({ color: any(HUES)[0], look: writeLook({ skin: Math.floor(Math.random() * SKIN.length), tone: Math.floor(Math.random() * TONE.length), hair: any(HAIR), extra: any(EXTRA), outfit: any(OUTFIT) }) })}><Dices />{tr("Random")}</Button></div>
      </div>
      {open && <>
      <Line label={tr("Clothing color")}><Hues value={color} auto={auto} onChange={(v) => onChange({ color: v })} /></Line>
      <Line label={tr("Outfit")}>{OUTFIT.map((v) => <button key={v} type="button" role="radio" aria-checked={l.outfit === v} aria-label={NAMES[v]} title={NAMES[v]} onClick={() => put({ outfit: v })} className={cn(cell(l.outfit === v), "px-2")}><Body name={name} hue={hue} look={writeLook({ ...l, outfit: v })} role={role} loop="fixe" scale={1.5} /></button>)}</Line>
      <Line label={tr("Hairstyle")}>{HAIR.map((v) => face("hair", v))}</Line>
      <Line label={tr("Accessory")}>{EXTRA.map((v) => face("extra", v))}</Line>
      <div className="flex flex-wrap gap-x-6 gap-y-4"><Line label={tr("Skin")}>{paint("skin", SKIN)}</Line><Line label={tr("Hair")}>{paint("tone", TONE)}</Line></div></>}
    </section>
  );
}
