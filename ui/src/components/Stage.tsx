// Un étage à l'écran : le décor est dessiné par l'outil ; les noms, les bulles et les zones sont de vrais boutons posés par-dessus.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent } from "react";
import { cn } from "cn";
import { hooks, useStore, type Message, type Note, type Task } from "@/lib/api";
import { displayName, plain } from "@/lib/util";
import { useUi } from "@/lib/ui";
import { Office, type Scene, type Zone } from "@/office/engine";
import { FETES, feteNow } from "@/office/fetes";
import { sceneOf } from "@/office/scene";
import { Tip } from "./shared";
import { tr, trn } from "@/lib/i18n";

export interface Say { text: string; n: number }
const ZONES: Record<Zone["id"], { label: string; keys?: string }> = { ascenseur: { label: tr("Take the elevator"), keys: "I" }, tableau: { label: tr("Task board"), keys: "Alt 2" }, contrat: { label: tr("Project contracts"), keys: "Alt 3" }, chef: { label: tr("Your desk: what's waiting for you") } };

export function Stage({ scene, height, says, puffs, onActor, onZone, onDropOn, onReady, onEmpty, names = true, label, className }: {
  scene: Scene; height: number; says?: Record<string, Say>; puffs?: { id: number; who: string; emoji: string }[]; names?: boolean; label?: string; className?: string;
  onActor?: (id: string, el: HTMLElement) => void; onZone?: (id: Zone["id"]) => void; onDropOn?: (id: string, data: DataTransfer) => void; onReady?: (o: Office | null) => void; onEmpty?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), layer = useRef<HTMLDivElement>(null);
  const office = useRef<Office | null>(null), tags = useRef(new Map<string, HTMLElement>()), settle = useRef(() => {});
  const [zones, setZones] = useState<Zone[]>([]), [scale, setScale] = useState(2), [over, setOver] = useState<string | null>(null);
  const calm = useUi((u) => u.calm) || matchMedia("(prefers-reduced-motion: reduce)").matches;

  useLayoutEffect(() => {
    const spots = new Map<string, { x: number; y: number; on: boolean }>(), put = new WeakMap<HTMLElement, string>();
    let camera = NaN;
    // Pose les étiquettes : dans le cadre, et l'une au-dessus de l'autre quand deux personnes se tiennent côte à côte.
    settle.current = () => {
      const o = office.current, l = layer.current;
      if (!o || !l) return;
      const k = o.scale, taken: { x: number; y: number; w: number }[] = [];
      if (camera !== o.camera) { camera = o.camera; l.style.transform = `translate3d(${Math.round(-camera * k)}px,0,0)`; }
      for (const [id, s] of [...spots].sort((a, b) => a[1].x - b[1].x)) {
        const e = tags.current.get(id);
        if (!e) continue;
        const seen = s.x > o.camera - 4 && s.x < o.camera + o.shown + 4;
        if (!s.on || (!seen && !e.dataset.keep)) { if (put.get(e) !== "") { put.set(e, ""); e.style.visibility = "hidden"; } continue; }
        const w = (e.firstElementChild as HTMLElement).offsetWidth, x0 = s.x * k, half = w / 2 + 3, view = camera * k;
        const x = Math.max(view + half, Math.min(x0, view + o.shown * k - half));
        let y = s.y * k;
        for (const t of taken) if (Math.abs(t.x - x) < (t.w + w) / 2 + 2 && Math.abs(t.y - y) < 19) y = t.y - 20;
        y = Math.max(22, y);
        taken.push({ x, y, w });
        const css = `translate3d(${Math.round(x)}px,${Math.round(y)}px,0)`, key = `${css}${Math.round(x0 - x)}${Math.round(s.y * k - y)}`;
        if (put.get(e) === key) continue;
        put.set(e, key);
        e.style.visibility = "";
        e.style.transform = css;
        e.style.setProperty("--dx", `${Math.round(x0 - x)}px`);
        e.style.setProperty("--dy", `${Math.round(s.y * k - y)}px`);
      }
    };
    const o = new Office(canvas.current!, { place: (id, x, y, on) => { spots.set(id, { x, y, on }); }, pan: () => settle.current(), layout: setZones });
    office.current = o;
    onReady?.(o);
    const seen = new IntersectionObserver(([e]) => o.visible(e.isIntersecting), { rootMargin: "80px" });
    seen.observe(box.current!);
    return () => { seen.disconnect(); o.destroy(); office.current = null; onReady?.(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- un seul outil par étage affiché
  }, []);
  useLayoutEffect(() => {
    const o = office.current!, size = () => { o.resize(box.current!.clientWidth, height); setScale(o.scale); }, ro = new ResizeObserver(size);
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, [height]);
  useEffect(() => { office.current!.calm = calm; }, [calm]);
  useEffect(() => { office.current!.update(scene); }, [scene]);
  useEffect(() => settle.current(), [says, scene.actors.length]); // une bulle est plus large qu'un nom

  // Un étage plus large que l'écran se fait glisser, comme une carte.
  const grab = useRef<{ x: number; moved: boolean } | null>(null);
  const move = (e: PointerEvent) => { const g = grab.current; if (!g) return; const dx = e.clientX - g.x; if (Math.abs(dx) > 3) g.moved = true; if (g.moved) { office.current?.pan(-dx / office.current.scale); g.x = e.clientX; } };
  const drop = (id: string) => onDropOn && ({
    onDragOver: (e: DragEvent) => { e.preventDefault(); setOver(id); }, onDragLeave: () => setOver(null), onDrop: (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); setOver(null); onDropOn(id, e.dataTransfer); },
  });
  return (
    <div ref={box} className={cn("relative overflow-hidden bg-[#1c1628] select-none", className)}>
      <canvas ref={canvas} className="pixel block touch-pan-y" aria-hidden="true"
        onPointerDown={(e) => { grab.current = { x: e.clientX, moved: false }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { move(e); const b = e.currentTarget.getBoundingClientRect(), kid = onActor && office.current?.kidAt(e.clientX - b.x, e.clientY - b.y); e.currentTarget.title = (kid && kid.label) || ""; e.currentTarget.style.cursor = kid ? "pointer" : ""; }}
        onPointerUp={(e) => { const b = e.currentTarget.getBoundingClientRect(); const kid = onActor && office.current?.kidAt(e.clientX - b.x, e.clientY - b.y), of = kid && tags.current.get(kid.of)?.firstElementChild as HTMLElement | undefined; if (!grab.current?.moved) { if (of) onActor!(kid!.of, of); else if (!office.current?.pet(e.clientX - b.x, e.clientY - b.y)) onEmpty?.(); } grab.current = null; }}
        onWheel={(e) => { const d = e.deltaX || (e.shiftKey ? e.deltaY : 0); if (d) office.current?.pan(d / 2); }} />
      <div ref={layer} className="pointer-events-none absolute inset-0 w-0 will-change-transform">
        {onZone && zones.map((z) => (
          <Tip key={z.id} label={ZONES[z.id].label} keys={ZONES[z.id].keys} side="bottom">
            <button aria-label={ZONES[z.id].label} onClick={() => onZone(z.id)} className="pointer-events-auto absolute rounded-md transition-colors hover:bg-white/15 focus-visible:bg-white/20" style={{ left: z.x * scale, top: z.y * scale, width: z.w * scale, height: z.h * scale }} />
          </Tip>
        ))}
        {scene.actors.map((a) => {
          const say = says?.[a.id], hue = a.hue;
          return (
            <div key={a.id} ref={(e) => { if (e) tags.current.set(a.id, e); else tags.current.delete(a.id); }} style={{ visibility: "hidden" }} className="absolute top-0 left-0 w-0 hover:z-10" data-keep={say || a.waiting ? 1 : undefined} data-menu={`agent:${a.id}`}>
              <button onClick={(e) => onActor?.(a.id, e.currentTarget)} tabIndex={onActor ? 0 : -1} aria-label={`${displayName(a.name)}, ${a.role === "you" && a.guest ? (a.status === "absent" ? tr("not connected") : tr("connected")) : tr({ travail: "at work", libre: "free", pause: "asleep", absent: "away" }[a.status])}${a.subs?.length ? `, ${trn(a.subs.length, "{0} sub-agent at work", "{0} sub-agents at work")}` : ""}`} {...drop(a.id)}
                className={cn("pointer-events-auto absolute bottom-0 left-0 block max-w-60 -translate-x-1/2 rounded-md text-[11.5px] leading-[17px] font-semibold whitespace-nowrap", !names && !say && "opacity-0", say ? "z-10 bg-white px-2 py-0.5 text-[#1c1b26] shadow-lg" : "px-1.5 text-white", a.status === "absent" && "opacity-60", over === a.id && "ring-3 ring-white")}
                style={say ? undefined : { background: `oklch(0.42 0.12 ${hue})` }}>
                {say ? <span className="arrive flex gap-1.5" key={say.n}><span style={{ color: `oklch(0.47 0.14 ${hue})` }}>{displayName(a.name)}</span><span className="truncate font-normal">{say.text}</span></span> : displayName(a.name)}
                <span className="absolute -translate-x-1/2" style={{ width: 20 * scale, height: 29 * scale, top: "calc(100% + var(--dy, 0px))", left: "calc(50% + var(--dx, 0px))" }} />
              </button>
              {puffs?.filter((p) => p.who === a.id).map((p) => <span key={p.id} className="soar absolute bottom-5 -left-3 text-[22px]">{p.emoji}</span>)}
            </div>
          );
        })}
      </div>
      {label && height > 120 && <p className="pointer-events-none absolute top-1.5 left-1.5 rounded-md bg-[#17121f]/85 px-2 py-0.5 text-[12px] font-semibold text-white">{label}</p>}
    </div>
  );
}

// Étage d'un projet réel : ce qui se passe dans la discussion se joue à l'écran.
export function LiveStage({ project, tasks, notes, ...p }: { project: string | null; tasks: Task[]; notes: Note[] } & Omit<Parameters<typeof Stage>[0], "scene" | "says" | "puffs">) {
  const hub = useStore((s) => s.hub), talk = useStore((s) => (s.project === project ? s.talk : undefined));
  const fete = useUi((u) => u.fete), scene = useMemo(() => ({ ...sceneOf(hub, project, tasks, notes, talk), fete }), [hub, project, tasks, notes, talk, fete]);
  const named = () => { const id = feteNow(fete); return id && FETES[id].title(); }, [label, setLabel] = useState(named);
  useEffect(() => { const look = () => setLabel(named()), t = setInterval(look, 1000); look(); return () => clearInterval(t); }, [fete]); // eslint-disable-line react-hooks/exhaustive-deps -- minuit peut passer pendant que la page est ouverte
  const office = useRef<Office | null>(null), n = useRef(0);
  const [says, setSays] = useState<Record<string, Say>>({}), [puffs, setPuffs] = useState<{ id: number; who: string; emoji: string }[]>([]);
  useEffect(() => {
    const timers = new Set<number>(), later = (f: () => void, ms: number) => { const t = window.setTimeout(() => { timers.delete(t); f(); }, ms); timers.add(t); };
    const say = (who: string, text: string) => {
      const id = ++n.current;
      setSays((s) => ({ ...s, [who]: { text, n: id } }));
      later(() => setSays((s) => { if (s[who]?.n !== id) return s; const { [who]: _, ...rest } = s; return rest; }), 6000);
    };
    const onMessage = (m: Message) => {
      if ((m.project || null) !== project || m.auto) return;
      if (m.type === "react") {
        const who = m.off ? undefined : m.fun ? m.from : m.to[0] ?? "user", id = ++n.current;
        if (m.fun) office.current?.laugh(m.from);
        if (who) { setPuffs((l) => [...l.slice(-6), { id, who, emoji: m.text }]); later(() => setPuffs((l) => l.filter((x) => x.id !== id)), 1900); }
        return;
      }
      if (m.type === "ballot" || m.type === "verdict") return;
      say(m.from, plain(m.text).slice(0, 90));
      office.current?.follow(m.from === "user" ? m.to[0] : m.from);
      for (const to of new Set(m.to)) if ((m.type === "question" || (m.fun && to !== "user")) && m.to.length === 1) office.current?.visit(m.from, to); else office.current?.send(m.from, to);
    };
    const onTasks = (now: Task[], before: Task[]) => { for (const t of now) if (t.status === "done" && before.some((b) => b.id === t.id && b.status !== "done")) office.current?.cheer(t.assignee); };
    hooks.message.add(onMessage);
    hooks.tasks.add(onTasks);
    return () => { hooks.message.delete(onMessage); hooks.tasks.delete(onTasks); timers.forEach(clearTimeout); };
  }, [project]);
  // Étage plus large que l'écran : on arrive là où il se passe quelque chose, puis on suit qui t'attend.
  const first = useRef(true), waiting = scene.actors.find((a) => a.waiting)?.id, star = waiting ?? scene.actors.find((a) => a.status === "travail")?.id;
  useEffect(() => { if (first.current && star) office.current?.look(star, true); else if (waiting) office.current?.follow(waiting); first.current = false; }, [waiting]); // eslint-disable-line react-hooks/exhaustive-deps -- à l'arrivée, puis à chaque nouvelle demande
  return <Stage {...p} label={label} scene={scene} says={says} puffs={puffs} onReady={(o) => { office.current = o; p.onReady?.(o); }} />;
}

