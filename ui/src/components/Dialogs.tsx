// Dialogues d'action : lancer un agent, soumettre un problème, relier Telegram.
import { useEffect, useState } from "react";
import { Copy, ExternalLink, Folder as FolderIcon, Rocket, Send } from "lucide-react";
import { actions, useStore, type Folder } from "../lib/api";
import { cn } from "../lib/util";
import { Button, Dialog, inputCls, run, toast } from "./ui";

export function LaunchDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const hub = useStore((s) => s.hub);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [cwd, setCwd] = useState("");
  const [engine, setEngine] = useState("claude");
  const [teams, setTeams] = useState(false);
  const [model, setModel] = useState("claude-sonnet-5-5");
  const [mode, setMode] = useState("auto");
  const [role, setRole] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) actions.folders().then(setFolders).catch(() => setFolders([])); }, [open]);

  const launch = async () => {
    if (!cwd.trim()) return toast("Choisis un dossier ou colle son chemin.", "error");
    setBusy(true);
    const r = await run(actions.launch({ cwd: cwd.trim(), engine, teams: engine === "claude" && teams, model, permissionMode: mode, role: role.trim() || undefined }));
    setBusy(false);
    if (r) { toast(`${r.name} démarre.`); setCwd(""); setRole(""); onClose(); }
  };
  const modeHint = hub?.permissionModes.find((m) => m.id === mode)?.hint;
  const models = engine === "claude" ? hub?.models : hub?.engineModels?.[engine];
  const pickEngine = (id: string) => { setEngine(id); setModel(id === "claude" ? "claude-sonnet-5-5" : ""); };
  return (
    <Dialog open={open} onClose={onClose} title="Lancer un agent" description="Un agent travaille dans un dossier de ton projet et rejoint la discussion."
      footer={<><Button variant="ghost" onClick={onClose}>Annuler</Button><Button variant="primary" disabled={busy} onClick={launch}><Rocket size={14} />Lancer</Button></>}>
      <div className="space-y-4">
        <div>
          <label className="text-[12.5px] font-medium text-ink-2" htmlFor="cwd">Dossier</label>
          <input id="cwd" value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="C:\Users\toi\projets\api" className={cn(inputCls, "mt-1 font-mono")} />
          {folders.length > 0 && (
            <div className="mt-2 max-h-40 space-y-0.5 overflow-y-auto rounded-xl border border-line p-1">
              {folders.slice(0, 40).map((f) => (
                <button key={f.path} onClick={() => setCwd(f.path)} className={cn("flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-sunken", cwd === f.path && "bg-accent-soft")}>
                  <FolderIcon size={14} className="shrink-0 text-ink-3" /><span className="font-medium">{f.name}</span>
                  <span className="min-w-0 flex-1 truncate text-right font-mono text-[11.5px] text-ink-3">{f.parent}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <label className="block text-[12.5px] font-medium text-ink-2">Moteur
          <select className={cn(inputCls, "mt-1")} value={engine} onChange={(e) => pickEngine(e.target.value)}>{hub?.engines?.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-[12.5px] font-medium text-ink-2">Modèle
            <select className={cn(inputCls, "mt-1")} value={model} onChange={(e) => setModel(e.target.value)}>{models?.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
          </label>
          <label className="text-[12.5px] font-medium text-ink-2">Autorisations
            <select className={cn(inputCls, "mt-1")} value={mode} onChange={(e) => setMode(e.target.value)}>{hub?.permissionModes.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
          </label>
        </div>
        {modeHint && <p className="-mt-2 text-[12.5px] text-ink-3">{modeHint}</p>}
        {engine !== "claude" && <p className="-mt-2 text-[12.5px] text-ink-3">Ce moteur ne peut pas demander d'autorisation en cours de tour : le mode fixe d'avance ce qu'il a le droit de faire. En Auto, il peut lancer des commandes.</p>}
        {engine === "claude" && (
          <label className="flex items-start gap-2 text-[13px]">
            <input type="checkbox" className="mt-0.5" checked={teams} onChange={(e) => setTeams(e.target.checked)} />
            <span>Peut lancer sa propre équipe (agent teams)<span className="block text-[12.5px] text-ink-3">Pour les grosses cartes. Chaque coéquipier est une session de plus : consomme davantage.</span></span>
          </label>
        )}
        <label className="block text-[12.5px] font-medium text-ink-2">Rôle (facultatif)
          <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Détecté automatiquement depuis le dossier" className={cn(inputCls, "mt-1")} />
        </label>
      </div>
    </Dialog>
  );
}

export function ProblemDialog({ open, onClose, onSent }: { open: boolean; onClose: () => void; onSent: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!text.trim()) return;
    setBusy(true);
    const r = await run(actions.problem(text.trim(), []));
    setBusy(false);
    if (r) { toast("Le chef d'équipe s'en occupe."); setText(""); onClose(); onSent(); }
  };
  return (
    <Dialog open={open} onClose={onClose} title="Soumettre un problème" description="Le chef d'équipe (Opus) le découpe en tâches, les assigne aux agents et suit l'avancement."
      footer={<><Button variant="ghost" onClick={onClose}>Annuler</Button><Button variant="primary" disabled={busy || !text.trim()} onClick={submit}><Send size={14} />Soumettre</Button></>}>
      <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={8} aria-label="Problème à résoudre"
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) submit(); }}
        placeholder="Décris le besoin ou le bug, comme à un collègue. Ctrl+Entrée pour envoyer." className={inputCls} />
    </Dialog>
  );
}

export function TelegramDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const tg = useStore((s) => s.hub?.telegram);
  const [token, setToken] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [invite, setInvite] = useState<string | null>(null);
  const connect = async () => {
    const r = await run(actions.telegram({ token: token.trim() }));
    if (r) { setToken(""); setLink(r.link ?? null); }
  };
  const url = link ?? (tg?.bot && tg.pairCode ? `https://t.me/${tg.bot}?start=${tg.pairCode}` : null);
  const groupUrl = tg?.bot && tg.pairCode ? `https://t.me/${tg.bot}?startgroup=${tg.pairCode}` : null;
  const makeInvite = async () => { const r = await run(actions.telegram({ action: "invite" })); if (r?.code) setInvite(`/start ${r.code}`); };
  return (
    <Dialog open={open} onClose={onClose} title="Telegram" description="Pilote ton équipe depuis ton téléphone : messages, photos et autorisations.">
      {tg?.paired ? (
        <div className="space-y-3">
          <p className="text-[13.5px]">Relié à <strong>@{tg.bot}</strong>{tg.humans && tg.humans.length > 0 && <> · {tg.humans.map((h) => h.name).join(", ")}</>}.</p>
          <div className="rounded-xl border border-line p-3 text-[13px]">
            <p className="text-ink-2">Plusieurs humains dans un groupe : chaque personne envoie un code d'invitation dans le groupe, puis <span className="font-mono">/suivre @agent</span> pour être mentionnée quand cet agent a besoin d'elle.</p>
            {invite
              ? <div className="mt-2 flex items-center gap-2"><code className="font-mono">{invite}</code><Button size="sm" onClick={() => navigator.clipboard.writeText(invite).then(() => toast("Code copié."))}><Copy size={12} />Copier</Button></div>
              : <Button size="sm" className="mt-2" onClick={makeInvite}>Inviter quelqu'un</Button>}
          </div>
          <label className="flex items-center gap-2 text-[13.5px]">
            <input type="checkbox" checked={tg.mirror} onChange={(e) => run(actions.telegram({ action: "mirror", value: e.target.checked }))} />
            Recevoir aussi les échanges entre agents
          </label>
          <Button variant="danger" onClick={() => run(actions.telegram({ action: "off" }), "Telegram déconnecté.")}>Déconnecter</Button>
        </div>
      ) : url ? (
        <div className="space-y-3">
          <p className="text-[13.5px]">Ouvre le lien, puis appuie sur Démarrer dans Telegram. À plusieurs, choisis plutôt un groupe.</p>
          <div className="flex flex-wrap gap-2">
            <a href={url} target="_blank" rel="noopener"><Button variant="primary"><ExternalLink size={14} />Ouvrir Telegram</Button></a>
            {groupUrl && <a href={groupUrl} target="_blank" rel="noopener"><Button><ExternalLink size={14} />Dans un groupe</Button></a>}
            <Button onClick={() => navigator.clipboard.writeText(url).then(() => toast("Lien copié."))}><Copy size={14} />Copier</Button>
          </div>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); connect(); }}>
          <p className="text-[13px] text-ink-2">Crée un bot avec <span className="font-mono">@BotFather</span> dans Telegram, puis colle ici le jeton qu'il te donne.</p>
          <input value={token} onChange={(e) => setToken(e.target.value)} placeholder="123456:ABC…" className={cn(inputCls, "font-mono")} aria-label="Jeton du bot" autoComplete="off" />
          <Button variant="primary" type="submit" disabled={!token.trim()}>Relier</Button>
        </form>
      )}
    </Dialog>
  );
}
