// Les quatre fenêtres d'ajout : un agent, un sujet pour le chef, un étage, et l'ambiance d'un étage.
import { useEffect, useMemo, useState } from "react";
import { cn } from "cn";
import { ArrowUp, ChevronRight, Copy, Dices, Folder as FolderIcon, FolderOpen, History, Loader2, Paperclip, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { actions, crewOf, selectProject, useCrew, useStore, type AgentOptions, type Folder, type Inside, type ProjectInfo, type Start } from "@/lib/api";
import { autoHue, displayName, engineName, MOOD_IDS, projectLabel, writeLook } from "@/lib/util";
import { getUi, ui, useUi } from "@/lib/ui";
import { EXTRA, HAIR, OUTFIT, SKIN, TONE } from "@/office/people";
import { MOODS, thumbnail, type MoodId } from "@/office/rooms";
import { sceneOf } from "@/office/scene";
import { Body, Hues } from "./Character";
import { EngineNote, EnginePicker } from "./Engines";
import { AttachmentStrip, useAttachments } from "./Files";
import { Stage } from "./Stage";
import { Choose, confirmAction, contextOptions, everyModel, Field, IconAction, Key, modeHint, ModelField, modelIn, Pick, postOf, run, splitTool, startOf, Toggle, withTool } from "./shared";
import { jobOf, JOBS } from "@/lib/jobs";
import { tr, trn } from "@/lib/i18n";

export function Dialogs() {
  const d = useUi((u) => u.dialog);
  return <>{d === "launch" && <Launch />}{d === "problem" && <Problem />}{d === "project" && <NewFloor />}{d === "project-edit" && <EditFloor />}</>;
}
const shut = (v: boolean) => !v && ui.close();

function Moods({ value, onChange }: { value: string; onChange: (m: MoodId) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={tr("Style")}>
      {MOOD_IDS.map((m) => (
        <button key={m} type="button" role="radio" aria-checked={value === m} onClick={() => onChange(m)} className={cn("overflow-hidden rounded-xl bg-muted text-left ring-1 ring-border transition-shadow hover:ring-input", value === m && "ring-3 ring-primary hover:ring-primary")}>
          <img src={thumbnail(m)} alt="" className="pixel block aspect-[124/66] w-full object-cover" /><span className="block px-2.5 py-1.5 text-[13px] font-medium">{MOODS[m].label}</span>
        </button>
      ))}
    </div>
  );
}

function NewFloor() {
  const n = useStore((s) => s.hub?.projects.length ?? 0), [name, setName] = useState(""), [mood, setMood] = useState<MoodId>(MOOD_IDS[n % MOOD_IDS.length]), [busy, setBusy] = useState(false);
  const create = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    const r = await run(actions.createProject(name.trim()).then(async (x) => { await actions.updateProject(x.project, { mood }); return x; }));
    setBusy(false);
    if (r) { ui.close(); await selectProject(r.project); ui.go("chat"); }
  };
  return (
    <Dialog open onOpenChange={shut}>
      <DialogContent className="sm:max-w-md">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); create(); }}>
          <DialogHeader><DialogTitle>{tr("A new floor")}</DialogTitle><DialogDescription>{tr("One floor per project: its agents share the same chat.")}</DialogDescription></DialogHeader>
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("Project name")} aria-label={tr("Project name")} className="h-10 text-[15px]" />
          <Moods value={mood} onChange={setMood} />
          <DialogFooter><Button type="submit" disabled={!name.trim() || busy}>{tr("Open the floor")}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const VOTES: Record<string, string> = { auto: tr("They vote on technical choices that can be undone, and apply them. You see the result and can change it."), advice: tr("They vote, then give you their opinion: you decide."), off: tr("They ask you about every choice.") };
function EditFloor() {
  const project = useStore((s) => s.project), hub = useStore((s) => s.hub), info = project ? hub?.projectInfo[project] : undefined, tasks = useStore((s) => s.tasks), notes = useStore((s) => s.notes);
  const [d, setD] = useState<ProjectInfo>(() => info ?? { label: "", color: "", icon: "", instructions: "", mood: "", votes: "auto" }), [busy, setBusy] = useState(false);
  const put = (p: Partial<ProjectInfo>) => setD((x) => ({ ...x, ...p })), live = useMemo(() => sceneOf(hub, project, tasks, notes), [hub, project, tasks, notes]), scene = useMemo(() => (d.mood in MOODS ? { ...live, mood: d.mood as MoodId } : live), [live, d.mood]);
  if (!project) return null;
  const save = async () => { setBusy(true); const r = await run(actions.updateProject(project, d), tr("Floor saved.")); setBusy(false); if (r) ui.close(); };
  return (
    <Dialog open onOpenChange={shut}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl [&>[data-slot=dialog-close]]:grid [&>[data-slot=dialog-close]]:size-7 [&>[data-slot=dialog-close]]:place-items-center [&>[data-slot=dialog-close]]:rounded-lg [&>[data-slot=dialog-close]]:bg-popover [&>[data-slot=dialog-close]]:opacity-100">
        <Stage scene={scene} height={128} />
        <DialogHeader className="px-6 pt-4 pb-3 text-left"><DialogTitle>{tr("The {0} floor", projectLabel(project))}</DialogTitle><DialogDescription className="sr-only">{tr("Style, color and team rules")}</DialogDescription></DialogHeader>
        <form id="floor" className="relative grid min-h-0 auto-rows-max content-start gap-5 overflow-y-auto px-6 pb-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <Moods value={scene.mood} onChange={(mood) => put({ mood })} />
          <div className="grid gap-5 sm:grid-cols-[1fr_auto]"><Field label={tr("Display name")}>{(id) => <Input id={id} value={d.label} maxLength={40} onChange={(e) => put({ label: e.target.value })} placeholder={project} />}</Field><div className="grid content-start gap-1"><p className="text-sm font-medium">{tr("Color")}</p><Hues value={d.color} auto={MOODS[scene.mood].hue} onChange={(color) => put({ color })} /></div></div>
          <Field label={tr("Instructions for the whole team")} hint={tr("Every agent on the floor gets them, team lead included.")}>{(id) => <Textarea id={id} value={d.instructions} maxLength={4000} className="max-h-60 min-h-24" onChange={(e) => put({ instructions: e.target.value })} placeholder={tr("Amounts in cents, texts in English, no new dependency without approval.")} />}</Field>
          <div className="grid gap-2"><p className="text-sm font-medium">{tr("When they hesitate between two solutions")}</p><Choose label={tr("Votes")} value={d.votes} onChange={(votes) => put({ votes })} options={[["auto", tr("They decide")], ["advice", tr("They advise me")], ["off", tr("They ask me")]]} /><p className="text-[12.5px] text-pretty text-muted-foreground">{tr("{0} Product, money, security and deletions always come back to you.", VOTES[d.votes])}</p></div>
          <Toggle label={tr("Demanding: prove the work before closing a task")} checked={!!d.strict} onChange={(strict) => put({ strict })} hint={tr("The project's tests must pass, a change to the code comes with a test that fails without it, and no test is removed or skipped. Turn it off for a draft.")} />
          <Toggle label={tr("Review every finished task")} checked={d.review === "auto"} onChange={(on) => put({ review: on ? "auto" : "" })} hint={tr("The reviewer looks for what breaks before the task moves to “Done”.")} />
          <Toggle label={tr("One git branch per finished task")} checked={!!d.branches} onChange={(branches) => put({ branches })} hint={tr("Its changes alone, on drah-work/agent/task, ready for a pull request. Your folder and your own branch don't move.")} />
        </form>
        <DialogFooter className="border-t px-6 py-3"><Button variant="ghost" onClick={ui.close}>{tr("Cancel")}</Button><Button type="submit" form="floor" disabled={busy}>{tr("Save")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const any = <T,>(l: readonly T[]) => l[Math.floor(Math.random() * l.length)];
const plain = (p: string) => p.trim().replace(/^"|"$/g, "").replace(/[\\/]+/g, "/").replace(/\/$/, "").toLowerCase();
const samePath = (a = "", b = "") => !!plain(b) && plain(a) === plain(b);
const nameOf = (path: string) => (path.trim().replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const ending = (p: string) => { const s = p.split(/([\\/])/); return s.length > 9 ? `…${s.slice(-6).join("")}` : p; }; // d'un long chemin, c'est la fin qui dit où l'on est
const whole = (p: string) => /^(~|[a-z]:)?[\\/].+/i.test(p.trim()); // un chemin complet, pas un début de recherche

// Le dossier de l'agent : ceux où un outil de cet ordinateur a déjà travaillé, une recherche, un chemin collé, ou de dossier en dossier.
function FolderPick({ cwd, onChange }: { cwd: string; onChange: (path: string) => void }) {
  const [recent, setRecent] = useState<Folder[] | null>(null), [open, setOpen] = useState<Inside | null>(null), [error, setError] = useState("");
  const walk = (path: string, choose = true) => actions.inside(path).then((r) => { setError(""); setOpen(r); if (choose) onChange(r.path); }, (e: Error) => setError(e.message));
  useEffect(() => { const got = (l: Folder[]) => { setRecent(l); if (!l.length) walk("", false); }; actions.folders().then(got, () => got([])); /* eslint-disable-next-line react-hooks/exhaustive-deps -- à l'ouverture seulement */ }, []);
  const type = (v: string) => { onChange(v); setError(""); if (whole(v) && /[\\/]$/.test(v)) walk(v, false); };
  const q = cwd.trim().toLowerCase(), here = open && (!q || q.startsWith(open.path.toLowerCase())) ? open : null, exact = recent?.some((f) => f.path === cwd);
  const shown = here ? here.folders.filter((f) => q.length <= here.path.length + 1 || f.path.toLowerCase().startsWith(q)) : (recent ?? []).filter((f) => !q || exact || f.path.toLowerCase().includes(q)).slice(0, 60);
  return (
    <div className="overflow-hidden rounded-xl ring-1 ring-input focus-within:ring-2 focus-within:ring-ring">
      <div className="flex items-center gap-1 pr-1.5">
        <input autoFocus value={cwd} onChange={(e) => type(e.target.value)} placeholder={tr("Its folder: search, or paste a path")} aria-label={tr("Folder")} className="h-10 min-w-0 flex-1 bg-transparent px-3.5 outline-none placeholder:text-muted-foreground" autoComplete="off" spellCheck={false} />
        {here && recent?.length ? <Button type="button" variant="ghost" size="sm" onClick={() => { setOpen(null); onChange(""); }}><History />{tr("Recent")}</Button> : !here && <Button type="button" variant="ghost" size="sm" onClick={() => walk(whole(cwd) ? cwd : "", whole(cwd))}><FolderOpen />{tr("Browse")}</Button>}
      </div>
      {here && <div className="flex items-center gap-1 border-t bg-muted/60 px-1 py-1 text-[12.5px] text-muted-foreground">
        {here.up && <IconAction label={tr("Up one folder")} className="size-7" onClick={() => walk(here.up!)}><ArrowUp /></IconAction>}
        <span className="min-w-0 flex-1 truncate px-1.5" title={here.path}>{ending(here.path)}</span>
        {here.disks.length > 1 && here.disks.map((d) => <Button key={d} type="button" variant="ghost" size="xs" onClick={() => walk(d, false)}>{d.slice(0, 2)}</Button>)}
      </div>}
      <div className={cn("overflow-y-auto border-t p-1", here ? "h-36" : "h-44")}>
        {error ? <p role="alert" className="p-2 text-[13px] text-destructive">{error}</p>
          : recent === null ? <p className="flex items-center gap-2 p-2 text-[13px] text-muted-foreground"><Loader2 size={14} className="animate-spin" />{tr("Looking for your folders…")}</p>
          : shown.length ? shown.map((f) => <button type="button" key={f.path} onClick={() => (here ? walk(f.path) : onChange(f.path))} aria-pressed={cwd === f.path} className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13.5px] hover:bg-accent", cwd === f.path && "bg-mine hover:bg-mine")}><FolderIcon size={15} className="shrink-0 text-muted-foreground" /><span className={cn("font-medium", here ? "min-w-0 flex-1 truncate" : "shrink-0")}>{f.name}</span>{here ? <ChevronRight size={14} className="shrink-0 text-muted-foreground" /> : <span className="min-w-0 flex-1 truncate text-right text-[12.5px] text-muted-foreground">{f.parent}</span>}</button>)
          : <p className="p-2 text-[13px] text-pretty text-muted-foreground">{here ? q && samePath(q, here.path) ? tr("No folder inside: this one will be used.") : tr("No folder by that name here.") : tr("No known folder matches: the path you typed will be used as is.")}</p>}
      </div>
    </div>
  );
}

function Launch() {
  const hub = useStore((s) => s.hub), project = useStore((s) => s.project), started = useStore((s) => s.talk.list.length > 0), here = crewOf(hub, project).filter((a) => !a.lead).length;
  const [cwd, setCwd] = useState(() => getUi().folder), [engine, setEngine] = useState(() => hub?.usualEngine ?? "claude"), [busy, setBusy] = useState(false), [o, setO] = useState<AgentOptions>(() => ({ ...hub?.settings.defaults, budget: 0, role: "", instructions: "", teams: false, look: "", color: "" }));
  const [chosen, setChosen] = useState<Start | null>(null), [asking, setAsking] = useState(false), [why, setWhy] = useState(""); // modèle choisi à la main ; l'outil dit-il ce qu'il propose, ou pourquoi il ne peut pas
  const put = (p: AgentOptions) => setO((x) => ({ ...x, ...p })), claude = engine === "claude", tool = hub?.engines.find((e) => e.id === engine), ready = !!tool?.installed, some = !!hub?.engines.some((e) => e.installed), job = jobOf(o.job), begin = chosen ?? startOf(hub, engine, job?.id), owner = hub?.agents.find((a) => !a.remote && (a.hosted || a.status !== "offline") && samePath(a.cwd, cwd)), name = owner ? `${owner.copyOf?.name ?? owner.name}-${job?.id || 2}` : nameOf(cwd), ok = whole(cwd), acp = ready && !!tool?.acp, [proof, setProof] = useState({ cmd: "", on: true }), alone = !owner;
  useEffect(() => { // la commande de ses tests, d'après ce que le dossier déclare lui-même
    let on = true;
    const got = (cmd: string) => { if (on) setProof((p) => ({ ...p, cmd })); }, t = setTimeout(() => (ok && alone ? actions.inside(cwd.trim()).then((r) => got(r.verify), () => got("")) : got("")), 250);
    return () => { on = false; clearTimeout(t); };
  }, [cwd, ok, alone]);
  useEffect(() => {
    setWhy("");
    if (!acp) return;
    let on = true;
    setAsking(true);
    actions.models(engine).then((r) => { if (on) setWhy(r.error ?? ""); }, () => {}).finally(() => { if (on) setAsking(false); });
    return () => { on = false; setAsking(false); };
  }, [engine, acp]);
  const launch = async () => {
    if (!ok || busy || !ready) return;
    setBusy(true);
    const go = (track = false) => actions.launch({ ...o, ...begin, track, verify: proof.cmd && proof.on ? proof.cmd : undefined, ...(owner ? { copy: true, as: job?.id } : {}), cwd: cwd.trim(), engine, role: o.role?.trim() || undefined, instructions: o.instructions || undefined, look: o.look || undefined, color: o.color || undefined });
    const r = await run(go().catch(async (e: Error & { fix?: string }) => {
      if (e.fix !== "git") throw e;
      return await confirmAction({ title: tr("Let git track this folder?"), description: tr("A second agent needs its own copy, and git makes it. Drah Work will save a first version of the folder on this computer. Nothing is sent, and files holding keys or passwords (.env, .pem, .key) are left out."), action: tr("Track the folder") }) ? go(true) : undefined;
    }));
    setBusy(false);
    if (r) { ui.close(); if (started) ui.openAgent(r.name); } // sinon l'accueil guide vers la suite
  };
  return (
    <Dialog open onOpenChange={shut}>
      <DialogContent className="flex max-h-[92dvh] flex-col sm:max-w-xl">
        <DialogHeader><DialogTitle>{tr("Set up an agent")}</DialogTitle><DialogDescription>{project ? (here ? trn(here, "It works in its folder and joins the other agent.", "It works in its folder and joins the {0} others.") : tr("It works in its folder and joins the {0} floor.", projectLabel(project))) : tr("It works in its folder. You can give it a floor later.")}</DialogDescription></DialogHeader>
        <form id="launch" className="relative -mx-1 -mt-1 grid min-h-0 auto-rows-max content-start gap-4 overflow-y-auto p-1" onSubmit={(e) => { e.preventDefault(); launch(); }}>
          <FolderPick cwd={cwd} onChange={setCwd} />
          {owner && <p className="arrive flex items-start gap-2 rounded-xl bg-mine px-3.5 py-2.5 text-[13.5px] text-pretty"><Copy size={15} className="mt-0.5 shrink-0" />{tr("{0} already works in this folder. This agent gets its own git copy: neither gets in the other's way, and its finished work comes back here.", displayName(owner.name))}</p>}
          {ok && name && <div className="arrive flex items-end gap-4 overflow-hidden rounded-xl bg-muted pr-3 pl-4"><Body name={name} hue={o.color ? Number(o.color) : autoHue(name)} look={o.look} loop="salut" scale={2.5} className="-mb-0.5" /><div className="min-w-0 flex-1 self-center py-3"><p className="truncate text-[15px] font-semibold">{o.label || name}</p><p className="text-[13px] text-muted-foreground">{tr("Ready to move in")}</p></div><IconAction label={tr("Another character")} variant="outline" className="mb-3 self-center" onClick={() => put({ look: writeLook({ skin: Math.floor(Math.random() * SKIN.length), tone: Math.floor(Math.random() * TONE.length), hair: any(HAIR), extra: any(EXTRA), outfit: any(OUTFIT) }) })}><Dices /></IconAction></div>}
          {!some && <div className="grid gap-1.5"><p className="text-sm font-medium">{tr("It works with")}</p><EnginePicker value={engine} why={why} onChange={(v) => { setEngine(v); setChosen(null); }} /></div>}
          <Field label={tr("Job")} hint={job && (job.id === "architect" ? tr("On a shared task, it writes the contract before the work is split.") : job.id === "tests" ? tr("On a shared task, it checks the whole at the end and says whether it's good.") : job.role)}>{(id) => <Pick id={id} value={o.job ?? ""} onChange={(v) => { const j = jobOf(v); put({ job: v, role: j?.role ?? "", instructions: j?.instructions ?? "" }); setChosen(null); }} options={[{ id: "", label: tr("Guessed from the folder") }, ...JOBS]} />}</Field>
          {ready && <><ModelField label={tr("Model")} hint={asking ? tr("Asking {0} what it offers…", tool!.label) : !chosen && !job ? tr("Your starting model.") : undefined} model={withTool(engine, begin.model)} effort={begin.effort} options={everyModel(hub)} only={!!hub?.settings.allowed.claude || !hub?.engines.some((e) => e.id === "claude" && e.installed)} onManage={() => ui.open("settings", "models", cwd.trim())}
            onChange={(v) => { const [to, model] = splitTool(hub, v.model); setEngine(to); setChosen({ model, effort: v.effort }); }} /><EngineNote id={engine} why={why} /></>}
          <Field label={tr("What it does without asking")} hint={modeHint(hub, o.permissionMode, engine)}>{(id) => <Pick id={id} value={o.permissionMode || ""} onChange={(permissionMode) => put({ permissionMode })} options={hub?.permissionModes || []} />}</Field>
          {proof.cmd && <Toggle label={tr("Check its work with {0}", proof.cmd)} checked={proof.on} onChange={(on) => setProof((p) => ({ ...p, on }))} hint={tr("This command runs in its folder when it says it has finished. If it fails, the task stays open and the agent gets the error.")} />}
          <details className="group"><summary className="flex w-fit list-none items-center gap-1 rounded text-[13.5px] font-medium text-muted-foreground hover:text-foreground"><ChevronRight size={15} className="transition-transform group-open:rotate-90" />{tr("Advanced")}</summary>
            <div className="mt-4 grid gap-4">
              <Field label={tr("Role")}>{(id) => <Input id={id} value={o.role || ""} maxLength={200} onChange={(e) => put({ role: e.target.value })} placeholder={tr("Guessed from the folder if you leave this empty")} />}</Field>
              <Field label={tr("Compact its memory at")}>{(id) => <Pick id={id} value={o.autocompact ? String(o.autocompact) : ""} onChange={(v) => put({ autocompact: Number(v) || 0 })} options={contextOptions(hub)} />}</Field>
              {claude && <>
                <Field label={tr("Budget, in dollars")}>{(id) => <Input id={id} type="number" min="0" step="0.5" value={o.budget || ""} onChange={(e) => put({ budget: Math.max(0, Number(e.target.value) || 0) })} placeholder={tr("No limit")} />}</Field>
                <Toggle label={tr("Light profile")} checked={!!o.light} onChange={(light) => put({ light })} hint={tr("Without your plugins, skills, MCP servers and global rules. It starts with half as much to reread.")} />
                <Toggle label={tr("Can create its own team")} checked={!!o.teams} onChange={(teams) => put({ teams })} hint={tr("Experimental. Each teammate is one more session.")} />
              </>}
            </div></details>
        </form>
        <DialogFooter><Button variant="ghost" onClick={ui.close}>{tr("Cancel")}</Button><Button type="submit" form="launch" disabled={busy || !ok || !ready}>{busy ? <Loader2 className="animate-spin" /> : <UserPlus />}{ok && name ? tr("Set up {0}", name) : tr("Set up")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Problem() {
  const hub = useStore((s) => s.hub), crew = useCrew(), [text, setText] = useState(""), [busy, setBusy] = useState(false), at = useAttachments();
  const lead = crew.find((a) => a.lead), model = lead?.model || postOf(hub, "lead").model, label = lead?.engine && lead.engine !== "claude" ? engineName(lead.engine) : modelIn(everyModel(hub, false, true), model)?.label || model, alone = !crew.some((a) => !a.lead);
  const submit = async () => {
    if (!text.trim() || busy || at.uploading) return;
    setBusy(true);
    const r = await run(actions.problem(text.trim(), at.paths), tr("The team lead is on it."));
    setBusy(false);
    if (r) { at.take(); ui.close(); ui.go("chat"); }
  };
  const pick = () => { const i = document.createElement("input"); i.type = "file"; i.multiple = true; i.onchange = () => at.add([...(i.files ?? [])]); i.click(); };
  return (
    <Dialog open onOpenChange={shut}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>{tr("A topic for the team lead")}</DialogTitle><DialogDescription>{tr("The team lead ({0}) splits it into tasks, hands them out and follows them through. For a small request, writing to one agent costs less.", label)}</DialogDescription></DialogHeader>
        <div {...at.zone} className={cn("rounded-xl bg-muted/70 focus-within:ring-2 focus-within:ring-ring", at.drag && "ring-2 ring-primary")}>
          <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} onPaste={at.onPaste} rows={8} aria-label={tr("Topic")} className="field-sizing-content max-h-[45dvh] min-h-40 w-full resize-none bg-transparent px-4 py-3 leading-relaxed outline-none placeholder:text-muted-foreground"
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } }} placeholder={tr("Describe the need or the bug, as you would to a colleague.")} />
          <AttachmentStrip at={at} className="px-3.5 pb-2" /><div className="px-2 pb-2"><Button type="button" size="sm" variant="ghost" className="text-muted-foreground" onClick={pick}><Paperclip />{tr("Attach")}</Button></div>
        </div>
        {alone && <p className="text-[13px] text-pretty text-signal-ink">{tr("Nobody else on this floor: the team lead will have no one to give the work to.")}</p>}
        <DialogFooter><Button variant="ghost" onClick={ui.close}>{tr("Cancel")}</Button><Button disabled={busy || !text.trim() || at.uploading} onClick={submit}>{busy && <Loader2 className="animate-spin" />}{tr("Give it to the team lead")}<Key className="bg-primary-foreground/20 text-inherit">Ctrl ⏎</Key></Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
