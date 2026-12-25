// Dialogues d'action : lancer un agent, soumettre un problème.
import { useEffect, useState } from "react";
import { cn } from "cn";
import { ChevronRight, Folder as FolderIcon, Loader2, Rocket, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { actions, selectProject, useStore, type AgentOptions, type Folder, type ProjectInfo } from "@/lib/api";
import { projectLabel } from "@/lib/util";
import { AppearanceFields } from "./Appearance";
import { AttachButton, AttachmentStrip, useAttachments } from "./attachments";
import { contextOptions, Field, Pick, run, Toggle } from "./shared";

export function ProjectDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [name, setName] = useState("");
  const create = async () => {
    if (!name.trim()) return;
    const r = await run(actions.createProject(name.trim()), "Projet créé.");
    if (r) { onClose(); setName(""); selectProject(r.project); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); create(); }}>
          <DialogHeader><DialogTitle>Nouveau projet</DialogTitle><DialogDescription>Un projet réunit les agents qui travaillent ensemble.</DialogDescription></DialogHeader>
          <Field label="Nom">{(id) => <Input id={id} autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="boutique" />}</Field>
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>Annuler</Button><Button type="submit" disabled={!name.trim()}>Créer le projet</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const EMPTY = { label: "", color: "", icon: "", instructions: "" };
export function ProjectSettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const project = useStore((s) => s.project);
  const info = useStore((s) => (s.project ? s.hub?.projectInfo[s.project] : undefined));
  const [d, setD] = useState<ProjectInfo>(EMPTY);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setD(info ?? EMPTY); /* eslint-disable-next-line react-hooks/exhaustive-deps -- rempli à l'ouverture seulement */ }, [open]);
  const put = (p: Partial<ProjectInfo>) => setD((x) => ({ ...x, ...p }));
  if (!project) return null;
  const save = async () => { setBusy(true); const r = await run(actions.updateProject(project, d), "Projet enregistré."); setBusy(false); if (r) onClose(); };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-lg">
        <DialogHeader><DialogTitle>Personnaliser le projet</DialogTitle><DialogDescription>Visible dans toute l'interface et partagé avec tous ses agents.</DialogDescription></DialogHeader>
        <form id="project" className="relative -mx-1 grid min-h-0 content-start gap-5 overflow-y-auto px-1 pb-1" onSubmit={(e) => { e.preventDefault(); save(); }}>
          <AppearanceFields value={d} onChange={put} placeholder={project} auto="var(--primary)" />
          <Field label="Consignes pour toute l'équipe" hint="Chaque agent lancé ici les reçoit, chef compris. Un agent au travail les applique après son tour.">{(id) => <Textarea id={id} value={d.instructions} maxLength={4000} className="min-h-32 max-h-72" onChange={(e) => put({ instructions: e.target.value })} placeholder="On vise une première version simple. Montants en centimes, textes en français, pas de nouvelle dépendance sans accord." />}</Field>
        </form>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Annuler</Button><Button type="submit" form="project" disabled={busy}>Enregistrer</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function LaunchDialog({ open, onClose, onLaunched }: { open: boolean; onClose: () => void; onLaunched: (name: string) => void }) {
  const hub = useStore((s) => s.hub);
  const project = useStore((s) => s.project);
  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [cwd, setCwd] = useState("");
  const [engine, setEngine] = useState("claude");
  const [o, setO] = useState<AgentOptions>({});
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setO({ ...hub?.settings.defaults, budget: 0, role: "", teams: false }); setEngine("claude"); setCwd(""); setMore(false);
    actions.folders().then(setFolders).catch(() => setFolders([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- les défauts sont repris à l'ouverture seulement
  }, [open]);
  const put = (p: AgentOptions) => setO((x) => ({ ...x, ...p }));
  const claude = engine === "claude";
  const q = cwd.trim().toLowerCase();
  const exact = folders?.some((f) => f.path === cwd);
  const shown = (folders || []).filter((f) => !q || exact || f.path.toLowerCase().includes(q)).slice(0, 60);
  const launch = async () => {
    if (!cwd.trim() || busy) return;
    setBusy(true);
    const r = await run(actions.launch({ ...o, cwd: cwd.trim(), engine, role: o.role?.trim() || undefined }));
    setBusy(false);
    if (r) { onClose(); onLaunched(r.name); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-xl">
        <DialogHeader><DialogTitle>Lancer un agent</DialogTitle><DialogDescription>{project ? `Il travaille dans un dossier et rejoint « ${projectLabel(project)} ».` : "Il travaille dans un dossier. Tu pourras l'ajouter à un projet ensuite."}</DialogDescription></DialogHeader>
        <form id="launch" className="relative -mx-1 grid min-h-0 content-start gap-4 overflow-y-auto px-1 pb-1" onSubmit={(e) => { e.preventDefault(); launch(); }}>
          <div className="grid gap-2">
            <Field label="Dossier">{(id) => <Input id={id} autoFocus value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="Colle un chemin, ou filtre la liste" className="font-mono text-[13px]" autoComplete="off" spellCheck={false} />}</Field>
            <div className="h-40 overflow-y-auto rounded-md border p-1">
              {folders === null ? <p className="flex items-center gap-2 p-2 text-[13px] text-muted-foreground"><Loader2 size={14} className="animate-spin" />Recherche de tes dossiers…</p>
                : shown.length ? shown.map((f) => (
                  <button type="button" key={f.path} onClick={() => setCwd(f.path)} aria-pressed={cwd === f.path} className={cn("flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] hover:bg-accent", cwd === f.path && "bg-primary/10 text-primary")}>
                    <FolderIcon size={14} className="shrink-0" /><span className="shrink-0 font-medium">{f.name}</span><span className="min-w-0 flex-1 truncate text-right font-mono text-[12px] text-muted-foreground">{f.parent}</span>
                  </button>
                )) : <p className="p-2 text-[13px] text-muted-foreground">Aucun dossier connu ne correspond : le chemin saisi sera utilisé tel quel.</p>}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Moteur">{(id) => <Pick id={id} value={engine} options={hub?.engines || []} onChange={(v) => { setEngine(v); put({ model: v === "claude" ? hub?.settings.defaults.model : "" }); }} />}</Field>
            <Field label="Modèle">{(id) => <Pick id={id} value={o.model || ""} onChange={(model) => put({ model })} options={(claude ? hub?.models : hub?.engineModels[engine]) || []} />}</Field>
          </div>
          <Field label="Autorisations" hint={claude ? hub?.permissionModes.find((m) => m.id === o.permissionMode)?.hint : "Ce moteur ne peut pas demander d'autorisation en cours de tour : le mode fixe d'avance ce qu'il peut faire. En Auto, il peut lancer des commandes."}>
            {(id) => <Pick id={id} value={o.permissionMode || ""} onChange={(permissionMode) => put({ permissionMode })} options={hub?.permissionModes || []} />}</Field>
          <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more} className="flex w-fit items-center gap-1 rounded text-[13px] font-medium text-muted-foreground hover:text-foreground"><ChevronRight size={15} className={cn("transition-transform", more && "rotate-90")} />Plus de réglages</button>
          {more && (
            <div className="grid gap-4">
              <Field label="Rôle">{(id) => <Input id={id} value={o.role || ""} maxLength={200} onChange={(e) => put({ role: e.target.value })} placeholder="Déduit du dossier si tu ne mets rien" />}</Field>
              {claude && <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Effort de réflexion">{(id) => <Pick id={id} value={o.effort || ""} onChange={(effort) => put({ effort })} options={hub?.efforts || []} />}</Field>
                  <Field label="Budget (en $)">{(id) => <Input id={id} type="number" min="0" step="0.5" value={o.budget || ""} onChange={(e) => put({ budget: Math.max(0, Number(e.target.value) || 0) })} placeholder="Sans limite" />}</Field>
                </div>
                <Field label="Résumer la conversation à partir de">{(id) => <Pick id={id} value={o.autocompact ? String(o.autocompact) : ""} onChange={(v) => put({ autocompact: Number(v) || 0 })} options={contextOptions(hub?.contextLimits)} />}</Field>
                <Toggle label="Profil léger" checked={!!o.light} onChange={(light) => put({ light })} hint="Sans tes serveurs MCP, plugins, skills et réglages globaux, y compris tes règles d'autorisation. Contexte de départ environ deux fois plus petit." />
                <Toggle label="Peut lancer sa propre équipe" checked={!!o.teams} onChange={(teams) => put({ teams })} hint="Agent teams de Claude Code, expérimental. Chaque coéquipier est une session de plus." />
              </>}
            </div>
          )}
        </form>
        <DialogFooter><Button variant="ghost" onClick={onClose}>Annuler</Button><Button type="submit" form="launch" disabled={busy || !cwd.trim()}>{busy ? <Loader2 className="animate-spin" /> : <Rocket />}Lancer l'agent</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ProblemDialog({ open, onClose, onSent }: { open: boolean; onClose: () => void; onSent: () => void }) {
  const hub = useStore((s) => s.hub);
  const project = useStore((s) => s.project);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const at = useAttachments();
  const lead = hub?.agents.find((a) => a.project === project && a.lead);
  const model = lead?.model || hub?.settings.leadModel;
  const label = hub?.models.find((m) => m.id === model)?.label || model;
  const alone = !(hub?.agents || []).some((a) => a.project === project && !a.lead);
  const submit = async () => {
    if (!text.trim() || busy || at.uploading) return;
    setBusy(true);
    const r = await run(actions.problem(text.trim(), at.paths), "Le chef d'équipe s'en occupe.");
    setBusy(false);
    if (r) { setText(""); at.clear(); onClose(); onSent(); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader><DialogTitle>Soumettre un problème</DialogTitle><DialogDescription>Le chef d'équipe ({label}) le découpe en tâches, les assigne et suit l'avancement. Pour une petite demande, écrire directement à un agent coûte moins cher.</DialogDescription></DialogHeader>
        <div {...at.dropZone} className={cn("rounded-lg border border-input focus-within:border-ring", at.drag && "border-primary bg-primary/5")}>
          <Textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} onPaste={at.onPaste} rows={8} aria-label="Problème à résoudre" className="min-h-40 max-h-[45dvh] border-0 bg-transparent shadow-none focus-visible:ring-0 dark:bg-transparent"
            onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } }} placeholder="Décris le besoin ou le bug, comme à un collègue." />
          <AttachmentStrip at={at} className="px-3 pb-2" />
          <div className="flex items-center gap-2 px-2 pb-2 text-[12px] text-muted-foreground"><AttachButton at={at} />Joindre des captures ou des fichiers</div>
        </div>
        {alone && <p className="text-[13px] text-signal">Ce projet n'a pas encore d'agent : le chef n'aura personne à qui confier le travail.</p>}
        <DialogFooter className="items-center"><span className="mr-auto text-[12px] text-muted-foreground max-sm:hidden">Ctrl+Entrée pour envoyer</span><Button variant="ghost" onClick={onClose}>Annuler</Button><Button disabled={busy || !text.trim() || at.uploading} onClick={submit}>{busy ? <Loader2 className="animate-spin" /> : <Send />}Soumettre</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
