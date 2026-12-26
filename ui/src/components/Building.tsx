// Tout l'immeuble, en coupe : un étage par projet, vivant. On clique pour y descendre.
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Plus } from "lucide-react";
import { actions, crewOf, hooks, useStore, type Note, type Task } from "@/lib/api";
import { projectLabel } from "@/lib/util";
import { ui } from "@/lib/ui";
import { bake, css, rgb, type Sprite } from "@/office/pixels";
import { hourOf } from "@/office/rooms";
import { MoreButton } from "./Menu";
import { projectItems } from "./menus";
import { mood } from "./Rail";
import { LiveStage } from "./Stage";
import { tr, trn } from "@/lib/i18n";

const NONE: Note[] = [], NO_TASKS: Task[] = [];
const HUES = { K: rgb("#2b2540"), k: rgb("#4a4268"), M: rgb("#8b93ad"), m: rgb("#646c88"), W: rgb("#e9edf5"), R: rgb("#ff6b5e"), B: rgb("#5d84c9"), N: rgb("#8a5c40"), n: rgb("#6b4632"), G: rgb("#4f9d5d"), g: rgb("#357a48"), l: rgb("#86c67c"), Y: rgb("#ffd98a"), y: rgb("#e8b85c") };
// Ce qui pousse sur le toit et devant l'entrée.
const DRAW: Record<string, string[]> = {
  antenne: ["...R...", "...M...", ".M.M.M.", "..MMM..", "...M...", "...M...", "...M...", "...M...", "...M...", "..KKK.."],
  citerne: ["....NNNN....", "..NNnnnnNN..", ".NNNNNNNNNN.", ".NnNNnNNnNN.", ".NnNNnNNnNN.", ".nnnnnnnnnn.", ".NnNNnNNnNN.", ".NnNNnNNnNN.", ".NNNNNNNNNN.", ".K.K.KK.K.K.", ".K..K..K..K.", ".K.K.KK.K.K."],
  parabole: ["..WWW....", ".WWWWW...", "WWWWWMM..", "WWWWM..R.", ".WWMM....", "..MMM....", "....MM...", "....MM...", "...KKKK.."],
  arbre: ["....GGG....", "..GGGlGGG..", ".GGlGGGGGG.", "GGGGGgGGlGG", "GGgGGGGGGGG", ".GGGGgGGGG.", "..gGGGGGg..", "....nNn....", ".....N.....", ".....N.....", "....nNn...."],
  banc: ["NNNNNNNNNNNN", "............", "NNNNNNNNNNNN", ".K........K.", ".K........K."],
  lune: ["..YYYY..", ".YYYy...", "YYYy....", "YYY.....", "YYY.....", "YYYy....", ".YYYy...", "..YYYY.."],
  soleil: ["..YYYY..", ".YYYYYY.", "YYYYYYYY", "YYYYYYYY", "YYYYYYYY", "YYYYYYYY", ".YYYYYY.", "..YYYY.."],
  nuage: ["......WWWW.......", "...WWWWWWWW......", ".WWWWWWWWWWWWWW..", "WWWWWWWWWWWWWWWWW"],
  lampadaire: [".KKKK.", "KYYYYK", ".YYYY.", "..KK..", "..KK..", "..KK..", "..KK..", "..KK..", "..KK..", "..KK..", ".KKKK."],
};
const drawn = new Map<string, Sprite>();
function Prop({ name, left, right, top, scale = 2, bottom = top === undefined ? 0 : undefined }: { name: keyof typeof DRAW; left?: string; right?: string; top?: number; scale?: number; bottom?: number }) {
  let s = drawn.get(name);
  if (!s) { const rows = DRAW[name]; drawn.set(name, (s = bake([{ rows, x: 1, y: 1 }], Math.max(...rows.map((r) => r.length)) + 2, rows.length + 2, HUES, !/lune|soleil|nuage/.test(name)))); }
  return <img src={s.toDataURL()} alt="" aria-hidden="true" draggable={false} width={s.width * scale} height={s.height * scale} className="pixel absolute max-w-none" style={{ left, right, top, bottom }} />;
}

function Floor({ p, tasks }: { p: string; tasks: Task[] }) {
  const hub = useStore((s) => s.hub), here = useStore((s) => s.project === p), notes = useStore((s) => (s.project === p ? s.notes : NONE)), live = useStore((s) => (s.project === p ? s.tasks : tasks));
  const crew = crewOf(hub, p), asks = (hub?.questions.filter((q) => q.project === p).length ?? 0) + (hub?.approvals.filter((x) => crew.some((a) => a.name === x.agent)).length ?? 0), enter = () => ui.project(p, "chat");
  return (
    <li className="group relative border-b-4 border-[#17121f]" data-menu={`project:${p}`}>
      <LiveStage project={p} tasks={live} notes={notes} height={160} onEmpty={enter} onZone={enter} onActor={(id) => { enter(); if (crew.some((a) => a.name === id)) ui.openAgent(id); }} className="cursor-pointer" />
      <div className="absolute bottom-2.5 left-3 flex items-center gap-1">
        <button onClick={enter} aria-current={here ? "page" : undefined} className="flex h-8 items-center gap-2 rounded-lg bg-[#17121f]/92 px-3 text-[13.5px] text-white transition-colors hover:bg-[#17121f]"><span className="font-semibold">{projectLabel(p)}</span><span className="text-white/75">{mood(crew)}</span>
          {asks > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-signal px-1.5 text-[11.5px] font-semibold text-signal-key" aria-label={trn(asks, "{0} decision to make", "{0} decisions to make")}>{asks}</span>}<ArrowRight size={15} className="opacity-60 transition-transform group-hover:translate-x-0.5" /></button>
        <MoreButton label={tr("Actions for {0}", projectLabel(p))} items={() => projectItems(p)} className="size-8 bg-[#17121f]/92 text-white opacity-0 group-hover:opacity-100 hover:bg-[#17121f] hover:text-white focus-visible:opacity-100" />
      </div>
    </li>
  );
}

export function Building() {
  const list = useStore((s) => s.hub?.projects), [tasks, setTasks] = useState<Record<string, Task[]>>({}), key = list?.join("\n") ?? "";
  useEffect(() => {
    let on = true;
    const load = () => { Promise.all(key.split("\n").filter(Boolean).map(async (p) => [p, await actions.tasksOf(p).catch(() => NO_TASKS)] as const)).then((l) => on && setTasks(Object.fromEntries(l))); };
    load();
    hooks.tasks.add(load);
    return () => { on = false; hooks.tasks.delete(load); };
  }, [key]);
  const hour = useMemo(() => { const d = new Date(); return hourOf(d.getHours() + d.getMinutes() / 60); }, []), [high, mid, low] = hour.sky.map((c) => css(c));
  return (
    <div className="min-h-0 flex-1 overflow-y-auto"><div className="flex min-h-full flex-col">
      <div className="relative flex min-h-40 flex-1 items-end justify-center overflow-hidden border-b-8 border-[#2b2540] pb-6" style={{ background: `linear-gradient(${high}, ${mid} 60%, ${low})` }}>
        <Prop name={hour.dark > 0.55 ? "lune" : "soleil"} right="22%" top={26} scale={4} />
        {[[8, 30, 0], [44, 62, 40], [71, 18, 75]].map(([x, y, d]) => <span key={x} className="drift absolute" style={{ left: `${x}%`, top: y, animationDelay: `-${d}s`, opacity: 0.85 - hour.dark * 0.6 }}><Prop name="nuage" scale={4} /></span>)}
        <Prop name="citerne" left="9%" scale={4} /><Prop name="antenne" left="26%" scale={4} /><Prop name="parabole" right="12%" scale={4} />
        <button onClick={() => ui.open("project")} className="flex h-11 items-center gap-2 rounded-xl border-2 border-dashed border-white/80 bg-[#17121f]/55 px-5 text-[15px] font-medium text-white transition-colors hover:bg-[#17121f]/85"><Plus size={18} />{tr("Add a floor")}</button>
      </div>
      <ul className="shrink-0">{list?.map((p) => <Floor key={p} p={p} tasks={tasks[p] ?? NO_TASKS} />)}</ul>
      <div className="relative h-24 shrink-0 border-t-8 border-[#8b93ad] bg-[#5b6484]">
        <div className="absolute inset-x-0 bottom-0 h-10 bg-[#3f4660]" />
        <Prop name="arbre" left="6%" bottom={40} scale={4} /><Prop name="banc" left="17%" bottom={40} scale={3} /><Prop name="lampadaire" left="46%" bottom={40} scale={3} /><Prop name="arbre" right="22%" bottom={40} scale={4} /><Prop name="lampadaire" right="8%" bottom={40} scale={3} />
      </div>
    </div></div>
  );
}
