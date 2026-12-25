// Réglages : apparence, défauts des nouveaux agents, chef d'équipe, Telegram, machines reliées, démon.
import { useState, type ReactNode } from "react";
import { cn } from "cn";
import { Copy, Download, ExternalLink, Power } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { actions, useStore, type Settings as Saved } from "@/lib/api";
import { install, setNotify, useDesktop } from "@/lib/desktop";
import { ago, displayName } from "@/lib/util";
import { confirmAction, contextOptions, copy, Field, Pick, run, Toggle } from "./shared";

export type Theme = "light" | "dark" | "system";
export type SettingsTab = "general" | "agents" | "telegram" | "machines";
const IDLE = [{ id: "", label: "Jamais" }, ...[10, 30, 60, 120].map((n) => ({ id: String(n), label: n < 60 ? `Après ${n} minutes` : `Après ${n / 60} heure${n > 60 ? "s" : ""}` }))];

export function SettingsDialog({ open, tab, onTab, onClose, theme, onTheme }: { open: boolean; tab: SettingsTab; onTab: (t: SettingsTab) => void; onClose: () => void; theme: Theme; onTheme: (t: Theme) => void }) {
  const hub = useStore((s) => s.hub);
  const s = hub?.settings;
  const save = (p: { defaults?: Partial<Saved["defaults"]>; leadModel?: string; reviewModel?: string; idleMinutes?: number }) => run(actions.saveSettings(p), "Réglage enregistré.");
  const def = (p: Partial<Saved["defaults"]>) => save({ defaults: p });
  const stop = async () => {
    if (await confirmAction({ title: "Arrêter Agent Bridge ?", description: "Tous les agents en arrière-plan s'arrêtent et cette page se déconnecte. Relance avec la commande bridge : ils reprennent leur conversation.", action: "Arrêter", destructive: true })) { await run(actions.shutdown(), "Agent Bridge s'arrête."); onClose(); }
  };
  const Panel = ({ id, children }: { id: SettingsTab; children: ReactNode }) => <TabsContent value={id} className="relative grid min-h-0 content-start gap-5 overflow-y-auto px-1 pb-1">{children}</TabsContent>;
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="flex h-[min(640px,90dvh)] flex-col sm:max-w-xl">
        <DialogHeader><DialogTitle>Réglages</DialogTitle><DialogDescription>Enregistrés dès que tu les changes.</DialogDescription></DialogHeader>
        <Tabs value={tab} onValueChange={(v) => onTab(v as SettingsTab)} className="min-h-0 flex-1 gap-5">
          <TabsList className="w-full"><TabsTrigger value="general">Général</TabsTrigger><TabsTrigger value="agents">Agents</TabsTrigger><TabsTrigger value="telegram">Telegram</TabsTrigger><TabsTrigger value="machines">Machines</TabsTrigger></TabsList>
          {Panel({ id: "general", children: <>
            <Field label="Thème">{() => (
              <ToggleGroup type="single" variant="outline" value={theme} onValueChange={(v) => v && onTheme(v as Theme)} aria-label="Thème"><ToggleGroupItem value="light">Clair</ToggleGroupItem><ToggleGroupItem value="dark">Sombre</ToggleGroupItem><ToggleGroupItem value="system">Système</ToggleGroupItem></ToggleGroup>
            )}</Field>
            <Field label="Mettre en pause un agent inactif" hint="Libère la mémoire de l'ordinateur. L'agent redémarre tout seul au prochain message.">{(id) => <Pick id={id} value={s?.idleMinutes ? String(s.idleMinutes) : ""} onChange={(v) => save({ idleMinutes: Number(v) || 0 })} options={IDLE} />}</Field>
            <Desktop />
            {hub?.autostart != null && <Toggle label="Démarrer avec Windows" checked={hub.autostart} onChange={(on) => run(actions.autostart(on), on ? "Agent Bridge démarrera avec Windows." : "Démarrage automatique désactivé.")} hint="Le démon se lance sans fenêtre à l'ouverture de ta session. Les agents restent en pause jusqu'à leur prochain message." />}
            <div className="flex flex-wrap items-center gap-3 border-t pt-5"><div className="min-w-0 flex-1 basis-52"><p className="text-sm font-medium">Agent Bridge {hub?.version}</p><p className="text-[12.5px] text-muted-foreground">Le démon fait tourner les agents même quand cette page est fermée.</p></div><Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={stop}><Power />Arrêter</Button></div>
          </> })}
          {Panel({ id: "agents", children: <>
            <Field label="Modèle du chef d'équipe" hint="Découper et suivre demande un bon modèle. Un chef déjà créé garde le sien, modifiable dans ses réglages.">{(id) => <Pick id={id} value={s?.leadModel || ""} onChange={(leadModel) => save({ leadModel })} options={hub?.models || []} />}</Field>
            <Field label="Relecteur" hint="Lit les modifications d'une tâche avant que tu l'acceptes, sans rien toucher. Un autre modèle que celui de tes agents repère d'autres erreurs. Seuls les modèles Claude indiquent leur coût.">{(id) => <Pick id={id} value={s?.reviewModel || ""} onChange={(reviewModel) => save({ reviewModel })} options={[...(hub?.models || []), ...(hub?.engines || []).filter((e) => e.id !== "claude" && e.installed && e.reviewer)]} />}</Field>
            <div className="border-t pt-5"><h3 className="text-[15px] font-semibold">Nouveaux agents</h3><p className="text-[12.5px] text-muted-foreground">Proposés par défaut au lancement, sans effet sur les agents existants.</p></div>
            <Field label="Modèle">{(id) => <Pick id={id} value={s?.defaults.model || ""} onChange={(model) => def({ model })} options={hub?.models || []} />}</Field>
            <Field label="Autorisations" hint={hub?.permissionModes.find((m) => m.id === s?.defaults.permissionMode)?.hint}>{(id) => <Pick id={id} value={s?.defaults.permissionMode || ""} onChange={(permissionMode) => def({ permissionMode })} options={hub?.permissionModes || []} />}</Field>
            <Field label="Effort de réflexion">{(id) => <Pick id={id} value={s?.defaults.effort || ""} onChange={(effort) => def({ effort })} options={hub?.efforts || []} />}</Field>
            <Field label="Résumer la conversation à partir de">{(id) => <Pick id={id} value={s?.defaults.autocompact ? String(s.defaults.autocompact) : ""} onChange={(v) => def({ autocompact: Number(v) || 0 })} options={contextOptions(hub?.contextLimits)} />}</Field>
            <Toggle label="Profil léger" checked={!!s?.defaults.light} onChange={(light) => def({ light })} hint="Sans tes serveurs MCP, plugins, skills et réglages globaux. Contexte de départ environ deux fois plus petit." />
          </> })}
          {Panel({ id: "telegram", children: <Telegram /> })}
          {Panel({ id: "machines", children: <>
            <p className="text-[13.5px]">Cette machine s'appelle <strong>{hub?.machine}</strong>.</p>
            {hub?.peers.length ? (
              <ul className="divide-y rounded-md border">{hub.peers.map((p, i) => (
                <li key={i} className="flex items-center gap-3 px-3 py-2.5"><span className={cn("size-2 shrink-0 rounded-full", p.ok ? "bg-ok" : "bg-destructive")} /><div className="min-w-0 flex-1"><p className="truncate font-medium">{p.name || "Invitation en attente"}</p><p className="truncate text-[12.5px] text-muted-foreground">{p.projects.join(", ")}{p.error ? ` · ${p.error}` : p.at ? ` · vue ${ago(p.at)}` : ""}</p></div><span className="text-[12.5px] text-muted-foreground">{p.ok ? "Reliée" : "Injoignable"}</span></li>
              ))}</ul>
            ) : <p className="text-[13px] text-muted-foreground">Aucune autre machine reliée. Le lien partage un projet avec un autre ordinateur : discussion, tâches et contrats.</p>}
            <div className="grid gap-2 text-[13px] text-muted-foreground"><p>Pour relier une machine, crée une invitation dans un terminal ici :</p><Code text="bridge link offer <projet> --url http://<adresse>:7778" /><p>puis, sur l'autre machine :</p><Code text="bridge link join <code>" /></div>
          </> })}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

const Code = ({ text }: { text: string }) => <div className="flex items-center gap-2 rounded-md bg-muted py-1 pl-3 pr-1"><code className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-foreground">{text}</code><Button size="icon-sm" variant="ghost" aria-label="Copier" onClick={() => copy(text, "Copié.")}><Copy /></Button></div>;

function Desktop() {
  const d = useDesktop();
  return (
    <div className="grid gap-4 border-t pt-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-52"><p className="text-sm font-medium">Application de bureau</p>
          <p className="text-[12.5px] text-muted-foreground">{d.installed ? "Installée : tu es dans sa fenêtre." : d.canInstall ? "Sa propre fenêtre et son icône dans la barre des tâches." : "Dans Chrome ou Edge, clique l'icône d'installation à droite de la barre d'adresse. Si elle est déjà installée, ouvre-la depuis le menu Démarrer."}</p></div>
        {d.canInstall && <Button variant="outline" size="sm" onClick={install}><Download />Installer</Button>}
      </div>
      <Toggle label="Me prévenir quand un agent a besoin de moi" checked={d.notify} onChange={setNotify}
        hint={d.blocked ? "Notifications bloquées par le navigateur : autorise-les pour cette page dans ses réglages de site." : "Questions et autorisations de tous les projets, avec les réponses en boutons. La fenêtre doit rester ouverte, même réduite."} />
    </div>
  );
}

function Telegram() {
  const tg = useStore((s) => s.hub?.telegram);
  const [token, setToken] = useState("");
  const [invite, setInvite] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const connect = async () => { setBusy(true); if (await run(actions.telegram({ token: token.trim() }))) setToken(""); setBusy(false); };
  const off = async () => { if (await confirmAction({ title: "Déconnecter Telegram ?", description: "Tu ne recevras plus ni messages ni demandes d'autorisation sur ton téléphone. Il faudra recoller le jeton pour reconnecter.", action: "Déconnecter", destructive: true })) run(actions.telegram({ action: "off" }), "Telegram déconnecté."); };
  const remove = async (h: { id: number; name: string }) => {
    if (await confirmAction({ title: `Retirer ${h.name} ?`, description: "Cette personne ne pourra plus écrire à tes agents ni accepter leurs autorisations. Les codes d'invitation non utilisés sont annulés. Retire-la aussi du groupe Telegram : elle peut encore y lire les messages.", action: "Retirer", destructive: true })) { if (await run(actions.telegram({ action: "remove", id: h.id }), `Accès coupé pour ${h.name}.`)) setInvite(null); }
  };
  if (tg?.paired) return (
    <>
      <p className="text-[13.5px]">Relié à <strong>@{tg.bot}</strong>{!!tg.humans?.length && !tg.group && <>, avec {tg.humans.map((h) => h.name).join(", ")}</>}.</p>
      <Toggle label="Recevoir aussi les échanges entre agents" checked={tg.mirror} onChange={(v) => run(actions.telegram({ action: "mirror", value: v }))} hint="Sinon, seulement ce qui t'est adressé et les autorisations." />
      <div className="grid gap-2 border-t pt-5"><p className="text-sm font-medium">Travailler à plusieurs</p>{!tg.group ? <p className="text-[12.5px] text-muted-foreground">Le bot est relié à ta conversation privée, où personne d'autre ne peut écrire. Pour inviter quelqu'un, déconnecte-le puis relie-le avec « Dans un groupe ».</p> : <><p className="text-[12.5px] text-muted-foreground">Chaque personne envoie son code dans le groupe, puis <span className="font-mono">/suivre @agent</span> pour être mentionnée quand cet agent a besoin d'elle. Une personne invitée peut écrire à tous tes agents et accepter leurs autorisations : n'invite que des gens de confiance.</p>
          {!!tg.humans?.length && <ul className="divide-y rounded-md border">{tg.humans.map((h) => (
            <li key={h.id} className="flex min-h-11 items-center gap-3 px-3 py-1.5"><div className="min-w-0 flex-1"><p className="truncate font-medium">{h.name}</p>{!!h.follows.length && <p className="truncate text-[12.5px] text-muted-foreground">Suit {h.follows.map(displayName).join(", ")}</p>}</div>
              {tg.humans!.length > 1 && <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" aria-label={`Retirer ${h.name}`} onClick={() => remove(h)}>Retirer</Button>}</li>
          ))}</ul>}
        {invite ? <Code text={invite} /> : <Button variant="outline" size="sm" className="w-fit" onClick={async () => { const r = await run(actions.telegram({ action: "invite" })); if (r?.code) setInvite(`/start ${r.code}`); }}>Créer un code d'invitation</Button>}</>}</div>
      <Button variant="ghost" size="sm" className="w-fit text-destructive hover:text-destructive" onClick={off}>Déconnecter Telegram</Button>
    </>
  );
  if (tg?.bot && tg.pairCode) {
    const url = `https://t.me/${tg.bot}?start=${tg.pairCode}`;
    return (
      <>
        <p className="text-[13.5px]">Dernière étape : ouvre le lien, puis appuie sur Démarrer dans Telegram.</p>
        <div className="flex flex-wrap gap-2"><Button asChild size="sm"><a href={url} target="_blank" rel="noopener"><ExternalLink />Ouvrir Telegram</a></Button><Button asChild size="sm" variant="outline"><a href={`https://t.me/${tg.bot}?startgroup=${tg.pairCode}`} target="_blank" rel="noopener">Dans un groupe</a></Button><Button size="sm" variant="outline" onClick={() => copy(url, "Lien copié.")}><Copy />Copier le lien</Button></div>
        <Button variant="ghost" size="sm" className="w-fit" onClick={off}>Utiliser un autre bot</Button>
      </>
    );
  }
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); connect(); }}>
      <p className="text-[13.5px]">Pilote ton équipe depuis ton téléphone : messages, photos et autorisations.</p>
      <Field label="Jeton du bot" hint={<>Crée un bot avec <span className="font-mono">@BotFather</span> dans Telegram, puis colle son jeton ici.</>}>{(id) => <Input id={id} type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="123456:ABC…" className="font-mono" autoComplete="off" />}</Field>
      <Button type="submit" size="sm" className="w-fit" disabled={busy || !token.trim()}>Relier</Button>
    </form>
  );
}
