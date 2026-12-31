// Le visage de chacun : le même personnage qu'à l'étage, en portrait, avec un point qui dit ce qu'il fait.
import { cn } from "cn";
import { guestOf, useAgent, useStore } from "@/lib/api";
import { doing, DOT, hueOf, isActive, parseLook } from "@/lib/util";
import { person, type Role } from "@/office/people";

// Agrandi sans flou une fois pour toutes, puis réduit par le navigateur : net à toutes les tailles d'écran.
const made = new Map<string, string>();
export function faceUrl(name: string, hue: number, look?: string, role?: Role) {
  const key = `${name}|${hue}|${look}|${role}`;
  let url = made.get(key);
  if (!url) {
    const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true })!;
    c.width = c.height = 108;
    x.imageSmoothingEnabled = false;
    x.drawImage(person(name, hue, parseLook(look), role).portrait(), 0, 0, 108, 108);
    made.set(key, (url = c.toDataURL()));
  }
  return url;
}

// Portrait d'une apparence donnée, sans dépendre d'un agent existant (éditeur de personnage, guide).
export const Portrait = ({ name, hue, look, role, size = 34, className }: { name: string; hue: number; look?: string; role?: Role; size?: number; className?: string }) => (
  <span className={cn("relative inline-block shrink-0 align-top select-none", className)} style={{ width: size, height: size }} aria-hidden="true">
    <img src={faceUrl(name, hue, look, role)} alt="" draggable={false} className="pointer-events-none size-full rounded-[29%]" style={{ background: `oklch(0.84 0.075 ${hue})` }} />
  </span>
);

export function Face({ name, size = 34, state, className }: { name: string; size?: number; state?: boolean; className?: string }) {
  const a = useStore((s) => s.cast.get(name));
  const look = useStore((s) => (name === "user" ? s.hub?.settings.me.look : a?.look ?? guestOf(s.hub, name)?.me?.look));
  useStore((s) => (name === "user" ? s.hub?.settings.me.color || s.project : "")); // sans couleur choisie, je porte celle du projet
  const role: Role = name === "user" || name.startsWith("user@") ? "you" : name === "relecteur" ? "reviewer" : a?.lead ? "lead" : undefined;
  return (
    <span className={cn("relative inline-block shrink-0 align-top", className)} style={{ width: size, height: size }}>
      <Portrait name={name} hue={hueOf(name)} look={look} role={role} size={size} />
      {state && <Dot name={name} size={size} />}
    </span>
  );
}

function Dot({ name, size }: { name: string; size: number }) {
  const a = useAgent(name);
  if (!a) return null;
  const s = Math.max(9, Math.round(size * 0.3)), { tone } = doing(a);
  return <span className={cn("absolute -right-0.5 -bottom-0.5 rounded-full border-2 border-(--around,var(--card))", DOT[tone], isActive(a) && tone === "active" && "working")} style={{ width: s, height: s }} />;
}

// Quelques visages côte à côte.
export const Faces = ({ names, size = 22, max = 5 }: { names: string[]; size?: number; max?: number }) => (
  <span className="flex items-center pl-1">
    {names.slice(0, max).map((n) => <Face key={n} name={n} size={size} className="-ml-1 rounded-[29%] ring-2 ring-(--around,var(--card))" />)}
    {names.length > max && <span className="ml-1 text-[12px] text-muted-foreground">+{names.length - max}</span>}
  </span>
);
