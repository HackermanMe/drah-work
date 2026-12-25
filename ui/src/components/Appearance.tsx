// Personnalisation partagée par les agents et les projets : nom affiché, couleur, icône.
import { cn } from "cn";
import { Input } from "@/components/ui/input";
import { useStore } from "@/lib/api";
import { ICONS } from "@/lib/icons";
import { projectLabel } from "@/lib/util";
import { Field } from "./shared";
import { Logo } from "./Logo";

const COLORS: [string, string][] = [["", "Automatique"], ["25", "Rouge"], ["50", "Orange"], ["85", "Ocre"], ["140", "Vert"], ["185", "Turquoise"], ["235", "Bleu ciel"], ["262", "Bleu"], ["300", "Violet"], ["350", "Rose"]];
export const solid = (hue: string) => `oklch(0.52 0.13 ${hue})`;

export interface Look { label: string; color: string; icon: string }
export function AppearanceFields({ value, onChange, placeholder, auto, hint }: { value: Look; onChange: (p: Partial<Look>) => void; placeholder: string; auto: string; hint?: string }) {
  const cell = "flex size-8 items-center justify-center rounded-md transition-colors [@media(pointer:coarse)]:size-10";
  return (
    <>
      <Field label="Nom affiché" hint={hint}>{(id) => <Input id={id} value={value.label} maxLength={40} onChange={(e) => onChange({ label: e.target.value })} placeholder={placeholder} />}</Field>
      <fieldset><legend className="mb-1.5 text-sm font-medium">Couleur</legend>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Couleur">
          {COLORS.map(([hue, name]) => (
            <button key={name} type="button" role="radio" aria-checked={value.color === hue} aria-label={name} title={name} onClick={() => onChange({ color: hue })} className={cn(cell, "hover:bg-accent", value.color === hue && "bg-accent ring-2 ring-primary")}>
              <span className={cn("size-5 rounded-full", !hue && "border-2 border-dashed border-background")} style={{ background: hue ? solid(hue) : auto }} />
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset><legend className="mb-1.5 text-sm font-medium">Icône</legend>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Icône">
          <button type="button" role="radio" aria-checked={!value.icon} onClick={() => onChange({ icon: "" })} className={cn(cell, "w-auto px-2.5 text-[12.5px] text-muted-foreground hover:bg-accent [@media(pointer:coarse)]:w-auto", !value.icon && "bg-accent text-foreground ring-2 ring-primary")}>Aucune</button>
          {Object.entries(ICONS).map(([key, [Icon, name]]) => (
            <button key={key} type="button" role="radio" aria-checked={value.icon === key} aria-label={name} title={name} onClick={() => onChange({ icon: key })} className={cn(cell, "text-muted-foreground hover:bg-accent hover:text-foreground", value.icon === key && "bg-accent text-foreground ring-2 ring-primary")}><Icon size={17} /></button>
          ))}
        </div>
      </fieldset>
    </>
  );
}

// Tuile d'un projet : le logo tant qu'il n'est pas personnalisé.
export function ProjectTile({ project, size = 28 }: { project: string | null; size?: number }) {
  const info = useStore((s) => (project ? s.hub?.projectInfo[project] : undefined));
  if (!info || (!info.color && !info.icon)) return <Logo size={size} />;
  const Icon = ICONS[info.icon]?.[0];
  return (
    <span className="inline-flex shrink-0 items-center justify-center rounded-[28%] font-semibold text-white" aria-hidden="true" style={{ width: size, height: size, fontSize: size * 0.42, background: info.color ? solid(info.color) : "var(--primary)" }}>
      {Icon ? <Icon size={size * 0.56} /> : projectLabel(project!).slice(0, 1).toUpperCase()}
    </span>
  );
}
