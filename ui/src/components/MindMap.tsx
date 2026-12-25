// Mind map du projet, tenue à jour en direct : le projet au centre, ses agents de part et d'autre, leurs tâches en branches, les contrats en dessous.
// On y agit : ouvrir, créer, et confier une tâche à un autre agent en la glissant sur lui.
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "cn";
import { Background, Handle, Position, ReactFlow, ReactFlowProvider, useNodesState, useReactFlow, type Edge, type Node, type NodeProps } from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import { CheckCheck, FileText, Maximize, MessageCircleQuestion, Minus, Plus, Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { actions, useStore, type Agent, type Note } from "@/lib/api";
import { displayName, isActive, openQuestions, projectLabel, STATUS, tint } from "@/lib/util";
import { ProjectTile } from "./Appearance";
import { COLS, TaskDialog, waitingFor } from "./Board";
import { isReviewing, ReviewBadge } from "./Review";
import { AgentAvatar, Empty, IconAction, run } from "./shared";

type Data = { kind: "project" | "agent" | "task" | "note" | "done"; side: 1 | -1 | 0; dim?: boolean; drop?: boolean; content: ReactNode };
type N = Node<Data>;
const W = { project: 200, agent: 210, task: 236, note: 200, done: 130 };
const H = { project: 60, agent: 58, task: 56, note: 40, done: 32 };
const X = { agent: 200, task: 480 }, TASK = 74, GAP = 26, AGENT = 64;

// Poignées invisibles : une vers le centre (branche), une vers l'extérieur (dépendances entre tâches).
const Box = memo(function Box({ data }: NodeProps<N>) {
  const { kind, side, dim, drop, content } = data;
  const dot = "!size-px !min-h-0 !min-w-0 !border-0 !bg-transparent";
  const inner = side === 1 ? Position.Left : Position.Right, outer = side === 1 ? Position.Right : Position.Left;
  return (
    <div className={cn("rounded-lg border bg-card text-left transition-[opacity,box-shadow,border-color] duration-150", kind === "project" && "border-primary/40", kind === "done" && "border-dashed bg-transparent", dim && "opacity-30", drop && "border-primary ring-2 ring-primary")} style={{ width: W[kind] }}>
      {kind === "project" ? <>
        <Handle id="r" type="source" position={Position.Right} className={dot} /><Handle id="l" type="source" position={Position.Left} className={dot} /><Handle id="b" type="source" position={Position.Bottom} className={dot} /><Handle id="v" type="source" position={Position.Bottom} className={dot} style={{ left: 16 }} />
      </> : kind === "note" ? <Handle id="in" type="target" position={side ? Position.Left : Position.Top} className={dot} /> : <>
        <Handle id="in" type="target" position={inner} className={dot} /><Handle id="out" type="source" position={outer} className={dot} /><Handle id="dep" type="target" position={outer} className={dot} />{kind === "agent" && <Handle id="v" type="source" position={Position.Bottom} className={dot} style={{ left: 16 }} />}
      </>}
      {content}
    </div>
  );
});
const nodeTypes = { box: Box };
const press = "w-full rounded-[inherit] text-left";

interface Props { onAgent: (name: string) => void; onContract: (key: string) => void; onLaunch: () => void; onQuestion: () => void }

function Map({ onAgent, onContract, onLaunch, onQuestion }: Props) {
  const project = useStore((s) => s.project);
  const hub = useStore((s) => s.hub);
  const tasks = useStore((s) => s.tasks);
  const notes = useStore((s) => s.notes);
  const messages = useStore((s) => s.messages);
  const asking = useMemo(() => openQuestions(messages).map((m) => m.from).join(), [messages]); // agents qui attendent une décision
  const flow = useReactFlow();
  const [edit, setEdit] = useState<{ open: boolean; id: number | null; assignee?: string }>({ open: false, id: null });
  const [focus, setFocus] = useState<string | null>(null); // survol : on ne garde nets que les éléments liés
  const [target, setTarget] = useState<string | null>(null);
  const dragging = useRef(false);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => { if (!frame) return; const o = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width))); o.observe(frame); return () => o.disconnect(); }, [frame]);
  const narrow = width < 640; // écran étroit : un arbre vertical, lisible sans zoomer

  const { base, edges, ties } = useMemo(() => {
    const crew = (hub?.agents || []).filter((a) => a.project === project);
    const open = tasks.filter((t) => t.status !== "done");
    // Une tâche confiée à quelqu'un qui n'est plus dans le projet reste visible.
    const names = [...crew.map((a) => a.name), ...new Set(open.map((t) => t.assignee).filter((n) => !crew.some((a) => a.name === n)))];
    const blocks = names.map((name) => {
      const mine = open.filter((t) => t.assignee === name), done = tasks.filter((t) => t.status === "done" && t.assignee === name).length;
      return { name, agent: crew.find((a) => a.name === name), mine, done, height: Math.max(AGENT, mine.length * TASK + (done ? 40 : 0)) };
    });
    // Chaque agent va du côté le moins chargé.
    const sides: Record<"1" | "-1", typeof blocks> = { 1: [], [-1]: [] } as never;
    const size = { 1: 0, [-1]: 0 } as Record<number, number>;
    for (const b of blocks) { const s = narrow || size[1] <= size[-1] ? 1 : -1; sides[s].push(b); size[s] += b.height + GAP; }

    const nodes: N[] = [], links: Edge[] = [], tie: [string, string][] = [];
    const place = (id: string, kind: Data["kind"], side: Data["side"], x: number, y: number, content: ReactNode, draggable = false) =>
      nodes.push({ id, type: "box", position: { x: side === -1 ? -x - W[kind] : x, y }, draggable, initialWidth: W[kind], initialHeight: H[kind], data: { kind, side, content } });
    place("project", "project", 0, -W.project / 2, -30, (
      <div className="flex items-center gap-3 p-3"><ProjectTile project={project} size={36} /><span className="min-w-0 truncate text-[15px] font-semibold">{project && projectLabel(project)}</span></div>
    ));
    for (const side of [1, -1] as const) {
      let y = -(size[side] - GAP) / 2;
      for (const b of sides[side]) {
        const id = `a:${b.name}`, a: Agent | undefined = b.agent, active = !!a && isActive(a);
        place(id, "agent", side, X.agent, y + (b.height - AGENT) / 2, (
          <div className="flex items-center gap-1 pr-1.5">
            <button className={cn(press, "flex min-w-0 items-center gap-2.5 p-2.5")} disabled={!a} onClick={() => onAgent(b.name)}>
              <AgentAvatar name={b.name} agent={a} size={34} />
              <span className="min-w-0"><span className="block truncate font-medium leading-tight">{displayName(b.name)}</span>
                <span className={cn("block truncate text-[12px] text-muted-foreground", active && "text-primary")}>{!a ? "Hors du projet" : active ? a.now || "Réfléchit…" : STATUS[a.status].label}</span></span>
            </button>
            {asking.split(",").includes(b.name) && <IconAction label={`${displayName(b.name)} attend ta décision`} className="nodrag text-signal" onClick={onQuestion}><MessageCircleQuestion /></IconAction>}
            {a && <IconAction label={`Nouvelle tâche pour ${displayName(b.name)}`} className="nodrag" onClick={() => setEdit({ open: true, id: null, assignee: b.name })}><Plus /></IconAction>}
          </div>
        ));
        links.push({ id, source: "project", sourceHandle: side === 1 ? "r" : "l", target: id, targetHandle: "in", animated: active, style: { stroke: tint(b.name), strokeWidth: 2.5 } });
        let ty = y + (b.height - (b.mine.length * TASK + (b.done ? 40 : 0))) / 2;
        for (const t of b.mine) {
          const col = COLS.find((c) => c.id === t.status)!, waits = waitingFor(t, tasks), tid = `t:${t.id}`;
          place(tid, "task", side, X.task, ty, (
            <button className={cn(press, "block px-3 py-2")} onClick={() => setEdit({ open: true, id: t.id })}>
              <span className="block truncate text-[13px] font-medium">{t.title}</span>
              <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted-foreground"><span className={cn("size-2 shrink-0 rounded-full", col.dot)} /><span className={cn("truncate", !waits.length && "shrink-0")}>{waits.length ? `Attend ${waits.map((w) => w.title).join(", ")}` : (t.status === "review" || isReviewing(t)) && t.review?.state ? <ReviewBadge t={t} /> : col.label}</span>{!waits.length && t.contract && <span className="ml-auto flex min-w-0 items-center gap-1"><FileText size={11} className="shrink-0" /><span className="truncate font-mono text-[11.5px]">{t.contract}</span></span>}</span>
            </button>
          ), true);
          links.push({ id: tid, source: id, sourceHandle: "out", target: tid, targetHandle: "in", style: { stroke: tint(b.name), strokeWidth: 1.5 } });
          for (const w of waits) links.push({ id: `d:${w.id}-${t.id}`, source: `t:${w.id}`, sourceHandle: "out", target: tid, targetHandle: "dep", data: { cross: !b.mine.some((m) => m.id === w.id) && sides[side === 1 ? "-1" : "1"].some((o) => o.mine.some((m) => m.id === w.id)) }, style: { stroke: "var(--signal)", strokeWidth: 1.5, strokeDasharray: "4 4" } });
          tie.push([id, tid], ...waits.map((w): [string, string] => [`t:${w.id}`, tid]));
          if (t.contract) tie.push([`n:${t.contract}`, tid]);
          ty += TASK;
        }
        if (b.done) {
          place(`f:${b.name}`, "done", side, X.task, ty + 2, <span className="flex items-center gap-1.5 px-3 py-1.5 text-[12px] text-muted-foreground"><CheckCheck size={13} className="text-ok" />{b.done} terminée{b.done > 1 ? "s" : ""}</span>);
          links.push({ id: `f:${b.name}`, source: id, sourceHandle: "out", target: `f:${b.name}`, targetHandle: "in", style: { stroke: "var(--border)", strokeWidth: 1.5 } });
          tie.push([id, `f:${b.name}`]);
        }
        y += b.height + GAP;
      }
    }
    // Contrats et notes : colonne centrale, sous le projet. Un contrat attendu mais pas écrit apparaît en pointillés.
    const keys: { key: string; note?: Note }[] = [...notes.map((n) => ({ key: n.key, note: n })), ...[...new Set(open.map((t) => t.contract).filter((k): k is string => !!k && !notes.some((n) => n.key === k)))].map((key) => ({ key }))];
    keys.forEach(({ key, note }, i) => {
      const id = `n:${key}`, gaps = note?.check?.gaps?.length ?? 0;
      place(id, "note", 0, -W.note / 2, 70 + i * 56, (
        <button className={cn(press, "flex items-center gap-2 px-3 py-2")} onClick={() => onContract(key)}>
          <FileText size={15} className="shrink-0 text-muted-foreground" /><span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{key}</span><span className={cn("text-[12px] text-muted-foreground", (!note || gaps > 0) && "text-signal")}>{!note ? "à écrire" : gaps ? `${gaps} écart${gaps > 1 ? "s" : ""}` : `v${note.v}`}</span>{note?.check?.state === "done" && !gaps && <CheckCheck size={13} className="shrink-0 text-ok" aria-label="Code vérifié" />}
        </button>
      ));
      links.push({ id, source: "project", sourceHandle: "b", target: id, targetHandle: "in", style: { stroke: "var(--input)", strokeWidth: 1.5 } });
    });
    if (narrow) {
      // Même contenu, dans l'ordre de lecture : projet, agents avec leurs tâches en retrait, puis contrats.
      let y = 0;
      for (const n of nodes) {
        const { kind } = n.data, task = kind === "task" || kind === "done";
        n.position = { x: kind === "project" ? 0 : task ? 64 : 32, y };
        n.draggable = false; // le doigt fait défiler ; on réassigne en ouvrant la tâche
        if (kind === "note") n.data.side = 1;
        y += H[kind] + 14;
      }
      for (const e of links) if (e.targetHandle === "in") Object.assign(e, { type: "smoothstep", sourceHandle: "v" });
    }
    return { base: nodes, edges: links, ties: tie };
  }, [hub, project, tasks, notes, onAgent, onContract, onQuestion, narrow, asking]);

  const near = useMemo(() => (focus ? new Set([focus, ...ties.flatMap(([a, b]) => (a === focus ? [b] : b === focus ? [a] : []))]) : null), [focus, ties]);
  const styled = useMemo(() => base.map((n) => ({ ...n, data: { ...n.data, dim: !!near && n.id !== "project" && !near.has(n.id), drop: n.id === target } })), [base, near, target]);
  // Une dépendance d'un côté à l'autre traverse la carte : montrée seulement au survol d'une des deux tâches.
  const shown = useMemo(() => edges.filter((e) => !e.data?.cross || focus === e.source || focus === e.target).map((e) => (near && !(near.has(e.source) && near.has(e.target)) && !(e.source === "project" && near.has(e.target)) ? { ...e, style: { ...e.style, opacity: 0.2 } } : e)), [edges, near, focus]);
  const [nodes, setNodes, onNodesChange] = useNodesState<N>(styled);
  // Pendant un glissement, la position suivie est celle de la souris ; ensuite la disposition calculée reprend.
  useEffect(() => { setNodes((cur) => styled.map((n) => { const was = cur.find((c) => c.id === n.id); return dragging.current && was ? { ...was, data: n.data } : was ? { ...n, measured: was.measured } : n; })); }, [styled, setNodes]);

  // Recadre quand la structure change (agent ou tâche en plus) ou que la place change (panneau ouvert), pas à chaque mise à jour d'état.
  const shape = base.map((n) => n.id).join();
  const fit = { padding: { x: "32px", top: "72px", bottom: "44px" } as const, maxZoom: 1, duration: 200 };
  const showAll = () => narrow ? flow.setViewport({ x: 16, y: 72, zoom: Math.min(1, (width - 32) / (64 + W.task + 20)) }, { duration: 200 }) : flow.fitView(fit);
  useEffect(() => { const t = setTimeout(showAll, 60); return () => clearTimeout(t); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [shape, width]);

  const under = (n: N) => flow.getIntersectingNodes(n).find((x) => x.id.startsWith("a:"))?.id ?? null;
  const drop = async (n: N) => {
    dragging.current = false;
    const to = under(n)?.slice(2), t = tasks.find((x) => `t:${x.id}` === n.id);
    setTarget(null);
    if (t && to && to !== t.assignee && hub?.agents.some((a) => a.name === to && a.project === project)) await run(actions.updateTask(t.id, { assignee: to }), `« ${t.title} » confiée à ${displayName(to)}.`);
    setNodes(base);
  };
  const crewless = !hub?.agents.some((a) => a.project === project);
  if (crewless && !tasks.length && !notes.length) return <Empty title="Rien à cartographier pour l'instant" action={<Button size="sm" onClick={onLaunch}><Rocket />Lancer un agent</Button>}>Le projet, ses agents, leurs tâches et leurs contrats se dessineront ici au fur et à mesure.</Empty>;
  return (
    <div ref={setFrame} className="relative min-h-0 flex-1">
      <ReactFlow nodes={nodes} edges={shown} nodeTypes={nodeTypes} onNodesChange={onNodesChange} fitView fitViewOptions={fit} minZoom={0.25} maxZoom={1.5} style={{ "--xy-background-color": "var(--background)", "--xy-attribution-background-color": "transparent" } as CSSProperties}
        nodesConnectable={false} nodesFocusable={false} edgesFocusable={false} elementsSelectable={false} deleteKeyCode={null} nodeDragThreshold={6} proOptions={{ hideAttribution: false }}
        onNodeMouseEnter={(_, n) => !dragging.current && n.id !== "project" && setFocus(n.id)} onNodeMouseLeave={() => setFocus(null)}
        onNodeDragStart={() => { dragging.current = true; setFocus(null); }} onNodeDrag={(_, n) => setTarget(under(n))} onNodeDragStop={(_, n) => drop(n)}>
        <Background gap={22} size={1} color="var(--border)" />
      </ReactFlow>
      <div className="absolute right-3 top-3 flex items-center gap-1 rounded-lg border bg-popover p-1">
        <Button size="sm" variant="ghost" onClick={() => setEdit({ open: true, id: null })}><Plus />Nouvelle tâche</Button>
        <IconAction label="Dézoomer" onClick={() => flow.zoomOut({ duration: 150 })}><Minus /></IconAction>
        <IconAction label="Zoomer" onClick={() => flow.zoomIn({ duration: 150 })}><Plus /></IconAction>
        <IconAction label="Tout afficher" onClick={showAll}><Maximize /></IconAction>
      </div>
      <p className="pointer-events-none absolute bottom-3 left-4 max-w-[60%] text-[12px] text-muted-foreground max-sm:hidden">Glisse une tâche sur un agent pour la lui confier. Survole un élément pour voir ce qui lui est lié.</p>
      <TaskDialog open={edit.open} assignee={edit.assignee} task={tasks.find((t) => t.id === edit.id) ?? null} onClose={() => setEdit((e) => ({ ...e, open: false }))} />
    </div>
  );
}

export default function MindMap(p: Props) {
  return <ReactFlowProvider><Map {...p} /></ReactFlowProvider>;
}
