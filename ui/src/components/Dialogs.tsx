// Les quatre fenêtres d'ajout : un agent, un sujet pour le chef, un étage, et l'ambiance d'un étage.
import { useEffect, useMemo, useState } from "react";
import { cn } from "cn";
import { ChevronRight, Dices, Folder as FolderIcon, Loader2, Paperclip, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { actions, crewOf, selectProject, useCrew, useStore, type AgentOptions, type Folder, type ProjectInfo } from "@/lib/api";
import { autoHue, engineName, MOOD_IDS, projectLabel, writeLook } from "@/lib/util";
import { ui, useUi } from "@/lib/ui";
import { EXTRA, HAIR, OUTFIT, SKIN, TONE } from "@/office/people";
import { MOODS, thumbnail, type MoodId } from "@/office/rooms";
import { sceneOf } from "@/office/scene";
import { Body, Hues } from "./Character";
import { EnginePicker } from "./Engines";
import { AttachmentStrip, useAttachments } from "./Files";
import { Stage } from "./Stage";
import { Choose, contextOptions, Field, IconAction, Key, modeHint, Pick, run, Toggle } from "./shared";

export function Dialogs() {
  const d = useUi((u) => u.dialog);
  return <>{d === "launch" && <Launch />}{d === "problem" && <Problem />}{d === "project" && <NewFloor />}{d === "project-edit" && <EditFloor />}</>;
}
const shut = (v: boolean) => !v && ui.close();

function Moods({ value, onChange }: { value: string; onChange: (m: MoodId) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Ambiance">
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
          <DialogHeader><DialogTitle>Un nouvel étage</DialogTitle><DialogDescription>Un étage par projet : ses agents y partagent la même discussion.</DialogDescription></DialogHeader>
          <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom du projet" aria-label="Nom du projet" className="h-10 text-[15px]" />
          <Moods value={mood} onChange={setMood} />
          <DialogFooter><Button type="submit" disabled={!name.trim() || busy}>Ouvrir l'étage</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const VOTES: Record<string, string> = { auto: "Ils votent les choix techniques réversibles et les appliquent. Tu vois le résultat et tu peux le changer.", advice: "Ils votent, puis te donnent leur avis : c'est toi qui tranches.", off: "Ils te demandent chaque choix." };
function EditFloor() {
  const project = useStore((s) => s.project), hub = useStore((s) => s.hub), info = project ? hub?.projectInfo[project] : undefined, tasks = useStore((s) => s.tasks), notes = useStore((s) => s.notes);
  const [d, setD] = useState<ProjectInfo>(() => info ?? { label: "", color: "", icon: "", instructions: "", mood: "", votes: "auto" }), [busy, setBusy] = useState(false);
  const put = (p: Partial<ProjectInfo>) => setD((x) => ({ ...x, ...p })), live = useMemo(() => sceneOf(hub, project, tasks, notes), [hub, project, tasks, notes]), scene = useMemo(() => (d.mood in MOODS ? { ...live, mood: d.mood as MoodId } : live), [live, d.mood]);
  if (!project) return null;
  const save = async () => { setBusy(true); const r = await run(actions.updateProject(project, d), "Étage enregistré."); setBusy(false); if (r) ui.close(); };
  return (
    <Dialog open onOpenChange={shut}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl [&>[data-slot=dialog-close]]:grid [&>[data-slot=dialog-close]]:size-7 [&>[data-slot=dialog-close]]:place-items-center [&>[data-slot=dialog-close]]:rounded-lg [&>[data-slot=dialog-close]]:bg-popover [&>[data-slot=dialog-close]]:opacity-100">
        <Stage scene={scene} height={128} />
        <DialogHeader className="px-6 pt-4 pb-3 text-left"><DialogTitle>L'étage {projectLabel(project)}</DialogTitle><DialogDescription className="sr-only">Ambiance, couleur et règles de l'équipe</DialogDescription></DialogHeader>
        <form id="floor" className="relative grid min-h-0 auto-rows-max content-start gap-5 overflow-y-auto px-6 pb-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <Moods value={scene.mood} onChange={(mood) => put({ mood })} />
          <div className="grid gap-5 sm:grid-cols-[1fr_auto]"><Field label="Nom affiché">{(id) => <Input id={id} value={d.label} maxLength={40} onChange={(e) => put({ label: e.target.value })} placeholder={project} />}</Field><div className="grid content-start gap-1"><p className="text-sm font-medium">Couleur</p><Hues value={d.color} auto={MOODS[scene.mood].hue} onChange={(color) => put({ color })} /></div></div>
          <Field label="Consignes pour toute l'équipe" hint="Chaque agent de l'étage les reçoit, chef compris.">{(id) => <Textarea id={id} value={d.instructions} maxLength={4000} className="max-h-60 min-h-24" onChange={(e) => put({ instructions: e.target.value })} placeholder="Montants en centimes, textes en français, pas de nouvelle dépendance sans accord." />}</Field>
          <div className="grid gap-2"><p className="text-sm font-medium">Quand ils hésitent entre deux solutions</p><Choose label="Votes" value={d.votes} onChange={(votes) => put({ votes })} options={[["auto", "Ils décident"], ["advice", "Ils me conseillent"], ["off", "Ils me demandent"]]} /><p className="text-[12.5px] text-pretty text-muted-foreground">{VOTES[d.votes]} Produit, argent, sécurité et suppressions te reviennent toujours.</p></div>
          <Toggle label="Relire chaque tâche finie" checked={d.review === "auto"} onChange={(on) => put({ review: on ? "auto" : "" })} hint="Le relecteur cherche ce qui casse avant que la tâche passe en « Terminé »." />
        </form>
        <DialogFooter className="border-t px-6 py-3"><Button variant="ghost" onClick={ui.close}>Annuler</Button><Button type="submit" form="floor" disabled={busy}>Enregistrer</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const any = <T,>(l: readonly T[]) => l[Math.floor(Math.random() * l.length)];
const nameOf = (path: string) => (path.trim().replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
function Launch() {
  const hub = useStore((s) => s.hub), project = useStore((s) => s.project), started = useStore((s) => s.talk.list.length > 0), here = crewOf(hub, project).filter((a) => !a.lead).length;
  const [folders, setFolders] = useState<Folder[] | null>(null), [cwd, setCwd] = useState(""), [engine, setEngine] = useState(() => hub?.engines.find((e) => e.installed)?.id ?? "claude"), [busy, setBusy] = useState(false), [o, setO] = useState<AgentOptions>(() => ({ ...hub?.settings.defaults, budget: 0, role: "", teams: false, look: "", color: "" }));
  useEffect(() => { actions.folders().then(setFolders).catch(() => setFolders([])); }, []);
  const put = (p: AgentOptions) => setO((x) => ({ ...x, ...p })), claude = engine === "claude", ready = hub?.engines.find((e) => e.id === engine)?.installed !== false, q = cwd.trim().toLowerCase(), exact = folders?.some((f) => f.path === cwd), name = nameOf(cwd), ok = exact || /^([a-z]:)?[\\/].+/i.test(cwd.trim());
  const shown = (folders || []).filter((f) => !q || exact || f.path.toLowerCase().includes(q)).slice(0, 60);
  const launch = async () => {
    if (!cwd.trim() || busy || !ready) return;
    setBusy(true);
    const r = await run(actions.launch({ ...o, cwd: cwd.trim(), engine, role: o.role?.trim() || undefined, look: o.look || undefined, color: o.color || undefined }));
    setBusy(false);
    if (r) { ui.close(); if (started) ui.openAgent(r.name); } // sinon l'accueil guide vers la suite
  };
  return (
    <Dialog open onOpenChange={shut}>
      <DialogContent className="flex max-h-[92dvh] flex-col sm:max-w-xl">
        <DialogHeader><DialogTitle>Installer un agent</DialogTitle><DialogDescription>{project ? `Il travaille dans son dossier et rejoint ${here ? `les ${here} autres` : "l'étage"}${here ? "" : ` ${projectLabel(project)}`}.` : "Il travaille dans son dossier. Tu pourras lui donner un étage ensuite."}</DialogDescription></DialogHeader>
        <form id="launch" className="relative -mx-1 -mt-1 grid min-h-0 auto-rows-max content-start gap-4 overflow-y-auto p-1" onSubmit={(e) => { e.preventDefault(); launch(); }}>
          <div className="overflow-hidden rounded-xl ring-1 ring-input focus-within:ring-2 focus-within:ring-ring">
            <input autoFocus value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="Son dossier : cherche, ou colle un chemin" aria-label="Dossier" className="h-10 w-full bg-transparent px-3.5 outline-none placeholder:text-muted-foreground" autoComplete="off" spellCheck={false} />
            <div className="h-44 overflow-y-auto border-t p-1">
              {folders === null ? <p className="flex items-center gap-2 p-2 text-[13px] text-muted-foreground"><Loader2 size={14} className="animate-spin" />Recherche de tes dossiers…</p>
                : shown.length ? shown.map((f) => <button type="button" key={f.path} onClick={() => setCwd(f.path)} aria-pressed={cwd === f.path} className={cn("flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13.5px] hover:bg-accent", cwd === f.path && "bg-mine hover:bg-mine")}><FolderIcon size={15} className="shrink-0 text-muted-foreground" /><span className="shrink-0 font-medium">{f.name}</span><span className="min-w-0 flex-1 truncate text-right text-[12.5px] text-muted-foreground">{f.parent}</span></button>)
                : <p className="p-2 text-[13px] text-muted-foreground">Aucun dossier connu ne correspond : le chemin saisi sera utilisé tel quel.</p>}
            </div>
          </div>
          {ok && name && <div className="arrive flex items-end gap-4 overflow-hidden rounded-xl bg-muted pr-3 pl-4"><Body name={name} hue={o.color ? Number(o.color) : autoHue(name)} look={o.look} loop="salut" scale={2.5} className="-mb-0.5" /><div className="min-w-0 flex-1 self-center py-3"><p className="truncate text-[15px] font-semibold">{o.label || name}</p><p className="text-[13px] text-muted-foreground">Prêt à s'installer</p></div><IconAction label="Un autre personnage" variant="outline" className="mb-3 self-center" onClick={() => put({ look: writeLook({ skin: Math.floor(Math.random() * SKIN.length), tone: Math.floor(Math.random() * TONE.length), hair: any(HAIR), extra: any(EXTRA), outfit: any(OUTFIT) }) })}><Dices /></IconAction></div>}
          <div className="grid gap-1.5"><p className="text-sm font-medium">Il travaille avec</p><EnginePicker value={engine} onChange={(v) => { setEngine(v); put({ model: v === "claude" ? hub?.settings.defaults.model : "" }); }} /></div>
          <Field label="Modèle">{(id) => <Pick id={id} value={o.model || ""} onChange={(model) => put({ model })} options={(claude ? hub?.models : hub?.engineModels[engine]) || []} />}</Field>
          <Field label="Ce qu'il fait sans demander" hint={modeHint(hub, o.permissionMode, claude)}>{(id) => <Pick id={id} value={o.permissionMode || ""} onChange={(permissionMode) => put({ permissionMode })} options={hub?.permissionModes || []} />}</Field>
          <details className="group"><summary className="flex w-fit list-none items-center gap-1 rounded text-[13.5px] font-medium text-muted-foreground hover:text-foreground"><ChevronRight size={15} className="transition-transform group-open:rotate-90" />Avancé</summary>
            <div className="mt-4 grid gap-4">
              <Field label="Rôle">{(id) => <Input id={id} value={o.role || ""} maxLength={200} onChange={(e) => put({ role: e.target.value })} placeholder="Déduit du dossier si tu ne mets rien" />}</Field>
              {claude && <>
                <div className="grid gap-4 sm:grid-cols-2"><Field label="Réflexion">{(id) => <Pick id={id} value={o.effort || ""} onChange={(effort) => put({ effort })} options={hub?.efforts || []} />}</Field><Field label="Budget, en dollars">{(id) => <Input id={id} type="number" min="0" step="0.5" value={o.budget || ""} onChange={(e) => put({ budget: Math.max(0, Number(e.target.value) || 0) })} placeholder="Sans limite" />}</Field></div>
                <Field label="Résumer sa mémoire à partir de">{(id) => <Pick id={id} value={o.autocompact ? String(o.autocompact) : ""} onChange={(v) => put({ autocompact: Number(v) || 0 })} options={contextOptions(hub?.contextLimits)} />}</Field>
                <Toggle label="Profil léger" checked={!!o.light} onChange={(light) => put({ light })} hint="Sans tes plugins, skills, serveurs MCP et règles globales. Il démarre avec deux fois moins à relire." />
                <Toggle label="Peut créer sa propre équipe" checked={!!o.teams} onChange={(teams) => put({ teams })} hint="Expérimental. Chaque coéquipier est une session de plus." />
              </>}
            </div></details>
        </form>
        <DialogFooter><Button variant="ghost" onClick={ui.close}>Annuler</Button><Button type="submit" form="launch" disabled={busy || !cwd.trim() || !ready}>{busy ? <Loader2 className="animate-spin" /> : <UserPlus />}{ok && name ? `Installer ${name}` : "Installer"}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Problem() {
  const hub = useStore((s) => s.hub), crew = useCrew(), [text, setText] = useState(""), [busy, setBusy] = useState(false), at = useAttachments();
  const lead = crew.find((a) => a.lead), model = lead?.model || hub?.settings.leadModel, label = lead?.engine && lead.engine !== "claude" ? engineName(lead.engine) : hub?.models.find((m) => m.id === model)?.label || model, alone = !crew.some((a) => !a.lead);
  const submit = async () => {
    if (!text.trim() || busy || at.uploading) return;
    setBusy(true);
    const r = await run(actions.problem(text.trim(), at.paths), "Le chef s'en occupe.");
    setBusy(false);
    if (r) { at.take(); ui.close(); ui.go("chat"); }
  };
  const pick = () => { const i = document.createElement("input"); i.type = "file"; i.multiple = true; i.onchange = () => at.add([...(i.files ?? [])]); i.click(); };
  return (
    <Dialog open onOpenChange={shut}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>Un sujet pour le chef</DialogTitle><DialogDescription>Le chef ({label}) le découpe en tâches, les répartit et suit jusqu'au bout. Pour une petite demande, écrire à un agent coûte moins cher.</DialogDescription></DialogHeader>
        <div {...at.zone} className={cn("rounded-xl bg-muted/70 focus-within:ring-2 focus-within:ring-ring", at.drag && "ring-2 ring-primary")}>
          <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} onPaste={at.onPaste} rows={8} aria-label="Sujet" className="field-sizing-content max-h-[45dvh] min-h-40 w-full resize-none bg-transparent px-4 py-3 leading-relaxed outline-none placeholder:text-muted-foreground"
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } }} placeholder="Décris le besoin ou le bug, comme à un collègue." />
          <AttachmentStrip at={at} className="px-3.5 pb-2" /><div className="px-2 pb-2"><Button type="button" size="sm" variant="ghost" className="text-muted-foreground" onClick={pick}><Paperclip />Joindre</Button></div>
        </div>
        {alone && <p className="text-[13px] text-pretty text-signal-ink">Personne d'autre à cet étage : le chef n'aura à qui confier le travail.</p>}
        <DialogFooter><Button variant="ghost" onClick={ui.close}>Annuler</Button><Button disabled={busy || !text.trim() || at.uploading} onClick={submit}>{busy && <Loader2 className="animate-spin" />}Confier au chef<Key className="bg-primary-foreground/20 text-inherit">Ctrl ⏎</Key></Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
