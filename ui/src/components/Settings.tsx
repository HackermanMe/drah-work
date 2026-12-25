// Réglages : toi, les agents, ton téléphone, les autres machines. Tout s'applique aussitôt.
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "cn";
import { Bot, ChevronRight, Copy, Download, ExternalLink, Gauge, MonitorSmartphone, Power, Smartphone, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { actions, useStore, type Me, type Settings as Saved } from "@/lib/api";
import { install, setNotify, useDesktop } from "@/lib/desktop";
import { canWriteVoices, keepWriting, speechMode, writesVoices, type Mode } from "@/lib/speech";
import { ago, displayName } from "@/lib/util";
import { ui, useUi, type SettingsTab } from "@/lib/ui";
import { Character } from "./Character";
import { Plans } from "./Engines";
import { Choose, Code, confirmAction, contextOptions, copy, Field, Pick, run, Toggle } from "./shared";

const IDLE = [{ id: "", label: "Jamais" }, ...[10, 30, 60, 120].map((n) => ({ id: String(n), label: n < 60 ? `Après ${n} minutes` : `Après ${n / 60} heure${n > 60 ? "s" : ""}` }))];
const TABS: [SettingsTab, string, typeof Bot][] = [["you", "Toi et l'écran", UserRound], ["plans", "Abonnements", Gauge], ["agents", "Agents", Bot], ["phone", "Téléphone", Smartphone], ["machines", "Autres machines", MonitorSmartphone]];
const Part = ({ title, children }: { title?: string; children: ReactNode }) => <section className="grid gap-5 not-first:border-t not-first:pt-5">{title && <h3 className="text-[15px] font-semibold">{title}</h3>}{children}</section>;
const Line = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><div className="min-w-0 flex-1 basis-44"><p className="text-sm font-medium">{label}</p>{hint && <p className="text-[12.5px] text-pretty text-muted-foreground">{hint}</p>}</div>{children}</div>;

export function Settings() {
  const open = useUi((u) => u.dialog === "settings"), tab = useUi((u) => u.tab);
  return (
    <Dialog open={open} onOpenChange={(v) => !v && ui.close()}>
      <DialogContent className="h-[min(680px,92dvh)] gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <Tabs orientation="vertical" value={tab} onValueChange={(v) => ui.tab(v as SettingsTab)} className="min-h-0 min-w-0 flex-1 gap-0 max-sm:flex-col">
          <div className="flex min-w-0 shrink-0 flex-col bg-muted/60 p-3 max-sm:pr-12 sm:w-52"><DialogTitle className="px-2 pt-1 pb-3 max-sm:hidden">Réglages</DialogTitle><DialogDescription className="sr-only">Enregistrés dès que tu les changes</DialogDescription>
            <TabsList className="h-fit w-full bg-transparent p-0 [scrollbar-width:none] max-sm:fade-x max-sm:flex-row! max-sm:justify-start max-sm:overflow-x-auto max-sm:px-5 sm:items-stretch">{TABS.map(([id, label, Icon]) => <TabsTrigger key={id} value={id} ref={id === tab ? (e) => e?.scrollIntoView({ block: "nearest", inline: "center" }) : undefined} className="h-9 flex-none justify-start gap-2.5 rounded-lg px-2.5 data-[state=active]:bg-card max-sm:w-auto!"><Icon className="max-sm:hidden" />{label}</TabsTrigger>)}</TabsList></div>
          {([["you", <You key="y" />], ["plans", <Plans key="s" />], ["agents", <Agents key="a" />], ["phone", <Phone key="p" />], ["machines", <Machines key="m" />]] as [SettingsTab, ReactNode][]).map(([id, view]) => <TabsContent key={id} value={id} className="relative grid min-h-0 auto-rows-max content-start gap-5 overflow-y-auto px-6 py-5">{view}</TabsContent>)}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function You() {
  const hub = useStore((s) => s.hub), me = hub?.settings.me, u = { theme: useUi((x) => x.theme), vivid: useUi((x) => x.vivid), calm: useUi((x) => x.calm) }, d = useDesktop(), [label, setLabel] = useState(me?.label ?? "");
  const save = (p: Partial<Me>) => run(actions.saveSettings({ me: p }));
  useEffect(() => setLabel(me?.label ?? ""), [me?.label]);
  const stop = async () => { if (await confirmAction({ title: "Arrêter Agent Bridge ?", description: "Tous les agents s'arrêtent et cette page se déconnecte. Relance avec la commande bridge : ils reprennent là où ils en étaient.", action: "Arrêter", destructive: true })) { await run(actions.shutdown(), "Agent Bridge s'arrête."); ui.close(); } };
  if (!me) return null;
  return (
    <>
      <Part><Character name="user" role="you" look={me.look} color={me.color} onChange={save} /><Field label="Ton nom" hint="Les agents et ceux que tu invites le voient.">{(id) => <Input id={id} value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} onBlur={() => label.trim() !== me.label && save({ label: label.trim() })} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} placeholder="Toi" className="max-w-72" />}</Field></Part>
      <Part title="L'écran">
        <Line label="Thème"><Choose label="Thème" value={u.theme} onChange={ui.theme} options={[["light", "Clair"], ["dark", "Sombre"], ["system", "Système"]]} /></Line>
        <Line label="Couleurs" hint="Chaque étage a la sienne."><Choose label="Couleurs" value={String(u.vivid)} onChange={(v) => ui.vivid(Number(v))} options={[["1.3", "Vives"], ["1", "Normales"], ["0.45", "Sobres"]]} /></Line>
        <Line label="Mouvement" hint="Au calme, plus rien ne s'anime de soi-même."><Choose label="Mouvement" value={u.calm ? "1" : "0"} onChange={(v) => ui.calm(v === "1")} options={[["0", "Vivant"], ["1", "Calme"]]} /></Line>
      </Part>
      <Part title="Sur cet ordinateur">
        <Toggle label="Me prévenir quand on a besoin de moi" checked={d.notify} onChange={setNotify} hint={d.blocked ? "Bloqué par le navigateur : autorise les notifications pour cette page." : "Questions et autorisations de tous les étages, avec les réponses en boutons."} />
        <Line label="Application de bureau" hint={d.installed ? "Installée : tu es dans sa fenêtre." : d.canInstall ? "Sa propre fenêtre et son icône." : "Dans Chrome ou Edge, clique l'icône d'installation à droite de l'adresse."}>{d.canInstall && <Button variant="outline" size="sm" onClick={install}><Download />Installer</Button>}</Line>
        {hub?.autostart != null && <Toggle label="Démarrer avec Windows" checked={hub.autostart} onChange={(on) => run(actions.autostart(on), on ? "Agent Bridge démarrera avec Windows." : "Démarrage automatique désactivé.")} hint="Sans fenêtre. Les agents dorment jusqu'à leur prochain message." />}
        <Line label={`Agent Bridge ${hub?.version ?? ""}`} hint="Les agents continuent même quand cette page est fermée."><Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={stop}><Power />Tout arrêter</Button></Line>
      </Part>
    </>
  );
}

function Agents() {
  const hub = useStore((s) => s.hub), s = hub?.settings, save = (p: Parameters<typeof actions.saveSettings>[0]) => run(actions.saveSettings(p)), def = (p: Partial<Saved["defaults"]>) => save({ defaults: p });
  return (
    <>
      <Part>
        <Field label="Endormir un agent inactif" hint="Libère la mémoire de l'ordinateur. Il se réveille tout seul au prochain message.">{(id) => <Pick id={id} value={s?.idleMinutes ? String(s.idleMinutes) : ""} onChange={(v) => save({ idleMinutes: Number(v) || 0 })} options={IDLE} />}</Field>
        <Field label="Modèle du chef d'équipe" hint="Découper et suivre demande un bon modèle. Un chef déjà en place garde le sien.">{(id) => <Pick id={id} value={s?.leadModel || ""} onChange={(leadModel) => save({ leadModel })} options={hub?.models || []} />}</Field>
        <Field label="Modèle du relecteur" hint="Un autre modèle que celui de tes agents repère d'autres erreurs. Il lit, il ne touche à rien.">{(id) => <Pick id={id} value={s?.reviewModel || ""} onChange={(reviewModel) => save({ reviewModel })} options={[...(hub?.models || []), ...(hub?.engines || []).filter((e) => e.id !== "claude" && e.installed && e.reviewer).map((e) => ({ id: e.id, label: `${e.name}, avec ${e.label}` }))]} />}</Field>
      </Part>
      <Part title="Pour les prochains agents">
        <Field label="Modèle">{(id) => <Pick id={id} value={s?.defaults.model || ""} onChange={(model) => def({ model })} options={hub?.models || []} />}</Field>
        <Field label="Ce qu'ils font sans demander" hint={hub?.permissionModes.find((m) => m.id === s?.defaults.permissionMode)?.hint}>{(id) => <Pick id={id} value={s?.defaults.permissionMode || ""} onChange={(permissionMode) => def({ permissionMode })} options={hub?.permissionModes || []} />}</Field>
        <details className="group"><summary className="flex w-fit list-none items-center gap-1 rounded text-[13.5px] font-medium text-muted-foreground hover:text-foreground"><ChevronRight size={15} className="transition-transform group-open:rotate-90" />Avancé</summary><div className="mt-4 grid gap-5">
          <Field label="Réflexion">{(id) => <Pick id={id} value={s?.defaults.effort || ""} onChange={(effort) => def({ effort })} options={hub?.efforts || []} />}</Field>
          <Field label="Résumer leur mémoire à partir de">{(id) => <Pick id={id} value={s?.defaults.autocompact ? String(s.defaults.autocompact) : ""} onChange={(v) => def({ autocompact: Number(v) || 0 })} options={contextOptions(hub?.contextLimits)} />}</Field>
          <Toggle label="Profil léger" checked={!!s?.defaults.light} onChange={(light) => def({ light })} hint="Sans tes plugins, skills, serveurs MCP et règles globales. Deux fois moins à relire au départ." />
        </div></details>
      </Part>
    </>
  );
}

// Un vocal envoyé du téléphone est écrit par le navigateur de l'ordinateur : il faut une fenêtre ouverte et la dictée acceptée une fois.
function Voices() {
  const [mode, setMode] = useState<Mode | null>(null), [on, setOn] = useState(false), [busy, setBusy] = useState(false), look = () => Promise.all([speechMode(), writesVoices()]).then(([m, w]) => { setMode(m); setOn(!!w); });
  useEffect(() => { look(); }, []);
  if (!mode) return null;
  if (!canWriteVoices()) return <Line label="Écrire mes vocaux" hint="Ce navigateur ne sait pas le faire : ouvre Agent Bridge dans Chrome. Sinon, le bot te demandera le texte." >{null}</Line>;
  const change = async (v: boolean) => { setBusy(true); await keepWriting(v); await look(); setBusy(false); };
  return <Toggle label="Écrire mes vocaux" checked={on} disabled={busy} onChange={change} hint={`${mode === "cloud" ? "Avec le service en ligne de ton navigateur, qui reçoit alors ta voix" : "Sur cet ordinateur, sans envoyer ta voix ailleurs"}. Garde une fenêtre d'Agent Bridge ouverte, sinon le bot te demande le texte.`} />;
}

function Phone() {
  const tg = useStore((s) => s.hub?.telegram), away = useStore((s) => !!s.hub?.settings.awayOnly), [token, setToken] = useState(""), [invite, setInvite] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const connect = async () => { setBusy(true); if (await run(actions.telegram({ token: token.trim() }))) setToken(""); setBusy(false); };
  const off = async () => { if (await confirmAction({ title: "Déconnecter Telegram ?", description: "Tu ne recevras plus rien sur ton téléphone. Il faudra recoller le jeton pour reconnecter.", action: "Déconnecter", destructive: true })) run(actions.telegram({ action: "off" }), "Telegram déconnecté."); };
  const remove = async (h: { id: number; name: string }) => { if (await confirmAction({ title: `Retirer ${h.name} ?`, description: "Cette personne ne pourra plus écrire à tes agents ni donner d'autorisation. Les codes non utilisés sont annulés. Retire-la aussi du groupe Telegram : elle peut encore y lire les messages.", action: "Retirer", destructive: true }) && (await run(actions.telegram({ action: "remove", id: h.id }), `Accès coupé pour ${h.name}.`))) setInvite(null); };
  if (tg?.paired) return (
    <>
      <Part>
        <p>Relié à <strong className="font-semibold">@{tg.bot}</strong>{!!tg.humans?.length && !tg.group && <>, avec {tg.humans.map((h) => h.name).join(", ")}</>}.</p>
        <Toggle label="Seulement quand je suis loin de l'écran" checked={away} onChange={(awayOnly) => run(actions.saveSettings({ awayOnly }))} hint="Rien ne sonne tant que cette page est sous tes yeux." />
        <Toggle label="Recevoir aussi les échanges entre agents" checked={tg.mirror} onChange={(v) => run(actions.telegram({ action: "mirror", value: v }))} hint="Sinon, seulement ce qui t'est adressé et les autorisations." />
        <Voices />
      </Part>
      <Part title="Travailler à plusieurs">{!tg.group ? <p className="text-[13px] text-pretty text-muted-foreground">Le bot est dans ta conversation privée. Pour inviter quelqu'un, déconnecte-le puis relie-le avec « Dans un groupe ».</p> : <>
        <p className="text-[13px] text-pretty text-muted-foreground">Chaque personne envoie son code dans le groupe, puis <span className="font-mono text-[12.5px]">/suivre @agent</span> pour être prévenue. Elle peut écrire à tous tes agents et donner leurs autorisations : n'invite que des gens de confiance.</p>
        {!!tg.humans?.length && <ul className="divide-y rounded-xl ring-1 ring-border">{tg.humans.map((h) => <li key={h.id} className="flex min-h-11 items-center gap-3 px-3.5 py-1.5"><div className="min-w-0 flex-1"><p className="truncate font-medium">{h.name}</p>{!!h.follows.length && <p className="truncate text-[12.5px] text-muted-foreground">Suit {h.follows.map(displayName).join(", ")}</p>}</div>{tg.humans!.length > 1 && <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" aria-label={`Retirer ${h.name}`} onClick={() => remove(h)}>Retirer</Button>}</li>)}</ul>}
        {invite ? <Code text={invite} /> : <Button variant="outline" size="sm" className="w-fit" onClick={async () => { const r = await run(actions.telegram({ action: "invite" })); if (r?.code) setInvite(`/start ${r.code}`); }}>Créer un code d'invitation</Button>}</>}</Part>
      <Button variant="ghost" size="sm" className="-ml-3 w-fit text-destructive hover:text-destructive" onClick={off}>Déconnecter Telegram</Button>
    </>
  );
  if (tg?.bot && tg.pairCode) { const url = `https://t.me/${tg.bot}?start=${tg.pairCode}`; return (
    <Part title="Dernière étape"><p>Ouvre le lien, puis appuie sur Démarrer dans Telegram.</p>
      <div className="flex flex-wrap gap-2"><Button asChild size="sm"><a href={url} target="_blank" rel="noopener"><ExternalLink />Ouvrir Telegram</a></Button><Button asChild size="sm" variant="outline"><a href={`https://t.me/${tg.bot}?startgroup=${tg.pairCode}`} target="_blank" rel="noopener">Dans un groupe</a></Button><Button size="sm" variant="outline" onClick={() => copy(url, "Lien copié.")}><Copy />Copier le lien</Button></div>
      <Button variant="ghost" size="sm" className="w-fit" onClick={off}>Utiliser un autre bot</Button></Part>
  ); }
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); connect(); }}>
      <Part title="Ton équipe dans Telegram"><p className="text-pretty text-muted-foreground">Depuis ton téléphone : écris, envoie un vocal, une photo ou un fichier, réagis, réponds aux questions d'un bouton. Leurs réponses arrivent mises en forme, avec les fichiers.</p>
        <Field label="Jeton du bot" hint={<>Dans Telegram, écris à <span className="font-mono">@BotFather</span>, crée un bot, puis colle son jeton ici.</>}>{(id) => <Input id={id} type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="123456:ABC…" className="font-mono" autoComplete="off" />}</Field>
        <Button type="submit" size="sm" className="w-fit" disabled={busy || !token.trim()}>Relier</Button></Part>
    </form>
  );
}

function Machines() {
  const hub = useStore((s) => s.hub);
  return (
    <>
      <Part><p className="text-pretty">Cette machine s'appelle <strong className="font-semibold">{hub?.machine}</strong>. Relie-en une autre pour partager un étage : discussion, tâches et accords. Chaque agent travaille chez lui.</p>
        {!!hub?.peers.length && <ul className="divide-y rounded-xl ring-1 ring-border">{hub.peers.map((p, i) => <li key={i} className="flex items-center gap-3 px-3.5 py-2.5"><span className={cn("size-2 shrink-0 rounded-full", p.ok ? "bg-ok" : "bg-destructive")} /><div className="min-w-0 flex-1"><p className="truncate font-medium">{p.name || "Invitation en attente"}</p><p className="truncate text-[12.5px] text-muted-foreground">{p.projects.join(", ")}{p.error ? `, ${p.error}` : p.at ? `, vue ${ago(p.at)}` : ""}</p></div><span className="text-[12.5px] text-muted-foreground">{p.ok ? "reliée" : "injoignable"}</span></li>)}</ul>}</Part>
      <Part title="Relier une machine"><div className="grid gap-2 text-[13px] text-muted-foreground"><p>Ici, dans un terminal :</p><Code text="bridge link offer <projet> --url http://<adresse>:7778" /><p>Puis sur l'autre machine :</p><Code text="bridge link join <code>" /></div></Part>
    </>
  );
}
