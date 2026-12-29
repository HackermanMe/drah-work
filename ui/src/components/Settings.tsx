// Réglages : toi, les agents, ton téléphone, les autres machines. Tout s'applique aussitôt.
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "cn";
import { Bot, ChevronRight, Copy, Download, ExternalLink, Gauge, Lock, MonitorSmartphone, Power, Smartphone, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { actions, useStore, type Me, type Peer, type Settings as Saved } from "@/lib/api";
import { install, setNotify, useDesktop } from "@/lib/desktop";
import { canWriteVoices, keepWriting, speechMode, writesVoices, type Mode } from "@/lib/speech";
import { ago, displayName, projectLabel } from "@/lib/util";
import { ui, useUi, type SettingsTab } from "@/lib/ui";
import { Character } from "./Character";
import { Plans } from "./Engines";
import { Choose, Code, confirmAction, contextOptions, copy, everyModel, Field, IconAction, modeHint, ModelField, Pick, postOf, run, toast, Toggle } from "./shared";
import { FETES } from "@/office/fetes";
import { tr, trn, trx } from "@/lib/i18n";

const IDLE = [{ id: "", label: tr("Never") }, ...[10, 30, 60, 120].map((n) => ({ id: String(n), label: n < 60 ? tr("After {0} minutes", n) : trn(n / 60, "After {0} hour", "After {0} hours") }))];
const TABS: [SettingsTab, string, typeof Bot][] = [["you", tr("You and the screen"), UserRound], ["plans", tr("Plans"), Gauge], ["agents", tr("Agents"), Bot], ["phone", tr("Phone"), Smartphone], ["machines", tr("Other computers"), MonitorSmartphone]];
const Part = ({ title, children }: { title?: string; children: ReactNode }) => <section className="grid gap-5 not-first:border-t not-first:pt-5">{title && <h3 className="text-[15px] font-semibold">{title}</h3>}{children}</section>;
const Line = ({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) => <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><div className="min-w-0 flex-1 basis-44"><p className="text-sm font-medium">{label}</p>{hint && <p className="text-[12.5px] text-pretty text-muted-foreground">{hint}</p>}</div>{children}</div>;

export function Settings() {
  const open = useUi((u) => u.dialog === "settings"), tab = useUi((u) => u.tab);
  return (
    <Dialog open={open} onOpenChange={(v) => !v && ui.close()}>
      <DialogContent className="h-[min(680px,92dvh)] gap-0 overflow-hidden p-0 sm:max-w-3xl">
        <Tabs orientation="vertical" value={tab} onValueChange={(v) => ui.tab(v as SettingsTab)} className="min-h-0 min-w-0 flex-1 gap-0 max-sm:flex-col">
          <div className="flex min-w-0 shrink-0 flex-col bg-muted/60 p-3 max-sm:pr-12 sm:w-52"><DialogTitle className="px-2 pt-1 pb-3 max-sm:hidden">{tr("Settings")}</DialogTitle><DialogDescription className="sr-only">{tr("Saved as soon as you change them")}</DialogDescription>
            <TabsList className="h-fit w-full bg-transparent p-0 [scrollbar-width:none] max-sm:fade-x max-sm:flex-row! max-sm:justify-start max-sm:overflow-x-auto max-sm:px-5 sm:items-stretch">{TABS.map(([id, label, Icon]) => <TabsTrigger key={id} value={id} ref={id === tab ? (e) => e?.scrollIntoView({ block: "nearest", inline: "center" }) : undefined} className="h-9 flex-none justify-start gap-2.5 rounded-lg px-2.5 data-[state=active]:bg-card max-sm:w-auto!"><Icon className="max-sm:hidden" />{label}</TabsTrigger>)}</TabsList></div>
          {([["you", <You key="y" />], ["plans", <Plans key="s" />], ["agents", <Agents key="a" />], ["phone", <Phone key="p" />], ["machines", <Machines key="m" />]] as [SettingsTab, ReactNode][]).map(([id, view]) => <TabsContent key={id} value={id} className="relative grid min-h-0 auto-rows-max content-start gap-5 overflow-y-auto px-6 py-5">{view}</TabsContent>)}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function You() {
  const hub = useStore((s) => s.hub), me = hub?.settings.me, u = { theme: useUi((x) => x.theme), vivid: useUi((x) => x.vivid), calm: useUi((x) => x.calm), fete: useUi((x) => x.fete) }, d = useDesktop(), [label, setLabel] = useState(me?.label ?? "");
  const save = (p: Partial<Me>) => run(actions.saveSettings({ me: p }));
  useEffect(() => setLabel(me?.label ?? ""), [me?.label]);
  const stop = async () => { if (await confirmAction({ title: tr("Stop Drah Work?"), description: tr("All the agents stop and this page disconnects. Start it again with the drah command: they pick up where they left off."), action: tr("Stop"), destructive: true })) { await run(actions.shutdown(), tr("Drah Work is stopping.")); ui.close(); } };
  if (!me) return null;
  return (
    <>
      <Part><Character name="user" role="you" look={me.look} color={me.color} onChange={save} /><Field label={tr("Your name")} hint={tr("The agents and the people you invite see it.")}>{(id) => <Input id={id} value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} onBlur={() => label.trim() !== me.label && save({ label: label.trim() })} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} placeholder={tr("You")} className="max-w-72" />}</Field></Part>
      <Part title={tr("The screen")}>
        <Line label={tr("Language")} hint={tr("Your agents write to you in it too.")}><Choose label={tr("Language")} value={hub.settings.language || "auto"} onChange={(v) => run(actions.saveSettings({ language: v === "auto" ? "" : v }))} options={[["auto", tr("Automatic")], ["en", "English"], ["fr", "Français"]]} /></Line>
        <Line label={tr("Theme")}><Choose label={tr("Theme")} value={u.theme} onChange={ui.theme} options={[["light", tr("Light")], ["dark", tr("Dark")], ["system", tr("System")]]} /></Line>
        <Line label={tr("Colors")} hint={tr("Each floor has its own.")}><Choose label={tr("Colors")} value={String(u.vivid)} onChange={(v) => ui.vivid(Number(v))} options={[["1.3", tr("Vivid")], ["1", tr("Balanced")], ["0.45", tr("Muted")]]} /></Line>
        <Line label={tr("Motion")} hint={tr("When calm, nothing moves on its own.")}><Choose label={tr("Motion")} value={u.calm ? "1" : "0"} onChange={(v) => ui.calm(v === "1")} options={[["0", tr("Lively")], ["1", tr("Calm")]]} /></Line>
        <Line label={tr("Holidays")} hint={tr("Your floors dress up on the day. Pick one to see it now.")}><div className="w-60 max-w-full"><Pick label={tr("Holidays")} value={u.fete} onChange={ui.fete} options={[{ id: "auto", label: tr("On their date") }, { id: "", label: tr("Never") }, ...Object.entries(FETES).map(([id, f]) => ({ id, label: f.name, group: tr("See it now") }))]} /></div></Line>
      </Part>
      <Part title={tr("On this computer")}>
        <Toggle label={tr("Tell me when I'm needed")} checked={d.notify} onChange={setNotify} hint={d.blocked ? tr("Blocked by the browser: allow notifications for this page.") : tr("Questions and permission requests from every floor, with the answers as buttons.")} />
        <Line label={tr("Desktop app")} hint={d.installed ? tr("Installed: you're in its window.") : d.canInstall ? tr("Its own window and icon.") : tr("In Chrome or Edge, click the install icon on the right of the address.")}>{d.canInstall && <Button variant="outline" size="sm" onClick={install}><Download />{tr("Install")}</Button>}</Line>
        {hub?.autostart != null && <Toggle label={tr("Start with Windows")} checked={hub.autostart} onChange={(on) => run(actions.autostart(on), on ? tr("Drah Work will start with Windows.") : tr("Automatic start is off."))} hint={tr("No window. The agents sleep until their next message.")} />}
        <Line label={`Drah Work ${hub?.version ?? ""}`} hint={<>{tr("It updates itself when nobody is working.")} <a href={`https://github.com/HackermanMe/drah-work/releases/tag/v${hub?.version ?? ""}`} target="_blank" rel="noopener" className="font-medium text-primary hover:underline">{tr("What's new")}</a></>}><Button variant="outline" size="sm" className="text-destructive hover:text-destructive" onClick={stop}><Power />{tr("Stop everything")}</Button></Line>
      </Part>
    </>
  );
}

function Agents() {
  const hub = useStore((s) => s.hub), s = hub?.settings, save = (p: Parameters<typeof actions.saveSettings>[0]) => run(actions.saveSettings(p)), def = (p: Partial<Saved["defaults"]>) => save({ defaults: p });
  const lead = postOf(hub, "lead"), reviewer = postOf(hub, "review"), tools = hub?.engines.filter((e) => e.installed) ?? [], claude = tools.some((e) => e.id === "claude");
  return (
    <>
      <Part>
        <Field label={tr("Put an idle agent to sleep")} hint={tr("Frees the computer's memory. It wakes up on its own at the next message.")}>{(id) => <Pick id={id} value={s?.idleMinutes ? String(s.idleMinutes) : ""} onChange={(v) => save({ idleMinutes: Number(v) || 0 })} options={IDLE} />}</Field>
        <ModelField label={tr("The team lead's model")} hint={tr("Splitting work and following it up takes a good model. A team lead already in place keeps its own.")} model={lead.model} effort={lead.effort} onChange={(v) => save({ leadModel: v.model, leadEffort: v.effort })} options={everyModel(hub)} />
        <ModelField label={tr("The reviewer's model")} hint={tr("A different model from your agents' catches other mistakes. It reads, it touches nothing.")} model={reviewer.model} effort={reviewer.effort} onChange={(v) => save({ reviewModel: v.model, reviewEffort: v.effort })} options={everyModel(hub, true)} />
      </Part>
      <Part title={tr("For the next agents")}>
        {tools.map((e) => { const now = e.id === "claude" ? s!.defaults : s!.others[e.id]; return <ModelField key={e.id} label={tools.length > 1 ? tr("Model with {0}", e.name) : tr("Model")} model={now?.model ?? ""} effort={now?.effort ?? ""} onChange={(v) => (e.id === "claude" ? def(v) : save({ others: { [e.id]: v } }))} options={hub?.engineModels[e.id] ?? []} />; })}
        <Field label={tr("What they do without asking")} hint={modeHint(hub, s?.defaults.permissionMode, claude ? "claude" : hub?.usualEngine)}>{(id) => <Pick id={id} value={s?.defaults.permissionMode || ""} onChange={(permissionMode) => def({ permissionMode })} options={hub?.permissionModes || []} />}</Field>
        <details className="group"><summary className="flex w-fit list-none items-center gap-1 rounded text-[13.5px] font-medium text-muted-foreground hover:text-foreground"><ChevronRight size={15} className="transition-transform group-open:rotate-90" />{tr("Advanced")}</summary><div className="mt-4 grid gap-5">
          <Field label={tr("Compact their memory at")}>{(id) => <Pick id={id} value={s?.defaults.autocompact ? String(s.defaults.autocompact) : ""} onChange={(v) => def({ autocompact: Number(v) || 0 })} options={contextOptions(hub)} />}</Field>
          {claude && <Toggle label={tr("Light profile")} checked={!!s?.defaults.light} onChange={(light) => def({ light })} hint={tr("With Claude: without your plugins, skills, MCP servers and global rules. Half as much to reread at the start.")} />}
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
  if (!canWriteVoices()) return <Line label={tr("Write down my voice notes")} hint={tr("This browser can't do it: open Drah Work in Chrome. Otherwise, the bot will ask you for the text.")} >{null}</Line>;
  const change = async (v: boolean) => { setBusy(true); await keepWriting(v); await look(); setBusy(false); };
  return <Toggle label={tr("Write down my voice notes")} checked={on} disabled={busy} onChange={change} hint={tr(mode === "cloud" ? "With your browser's online service, which then receives your voice. Keep a Drah Work window open, otherwise the bot asks you for the text." : "On this computer, without sending your voice anywhere else. Keep a Drah Work window open, otherwise the bot asks you for the text.")} />;
}

function Phone() {
  const tg = useStore((s) => s.hub?.telegram), away = useStore((s) => !!s.hub?.settings.awayOnly), [token, setToken] = useState(""), [invite, setInvite] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const connect = async () => { setBusy(true); if (await run(actions.telegram({ token: token.trim() }))) setToken(""); setBusy(false); };
  const off = async () => { if (await confirmAction({ title: tr("Disconnect Telegram?"), description: tr("Nothing will reach your phone anymore. You'll have to paste the token again to reconnect."), action: tr("Disconnect"), destructive: true })) run(actions.telegram({ action: "off" }), tr("Telegram disconnected.")); };
  const remove = async (h: { id: number; name: string }) => { if (await confirmAction({ title: tr("Remove {0}?", h.name), description: tr("This person can no longer write to your agents or grant permissions. Unused codes are canceled. Remove them from the Telegram group too: they can still read the messages there."), action: tr("Remove"), destructive: true }) && (await run(actions.telegram({ action: "remove", id: h.id }), tr("Access removed for {0}.", h.name)))) setInvite(null); };
  if (tg?.paired) return (
    <>
      <Part>
        <p>{trx(tg.humans?.length && !tg.group ? "Connected to {0}, with {1}." : "Connected to {0}.", <strong className="font-semibold">@{tg.bot}</strong>, tg.humans?.map((h) => h.name).join(", "))}</p>
        <Toggle label={tr("Only when I'm away from the screen")} checked={away} onChange={(awayOnly) => run(actions.saveSettings({ awayOnly }))} hint={tr("Nothing rings while this page is in front of you.")} />
        <Toggle label={tr("Also get what the agents say to each other")} checked={tg.mirror} onChange={(v) => run(actions.telegram({ action: "mirror", value: v }))} hint={tr("Otherwise, only what is addressed to you and permission requests.")} />
        <Voices />
      </Part>
      <Part title={tr("Working with other people")}>{!tg.group ? <p className="text-[13px] text-pretty text-muted-foreground">{tr("The bot is in your private chat. To invite someone, disconnect it, then connect it again with “In a group”.")}</p> : <>
        <p className="text-[13px] text-pretty text-muted-foreground">{trx("Each person sends their code in the group, then {0} to be told. They can write to all your agents and grant their permissions: only invite people you trust.", <span className="font-mono text-[12.5px]">{tr("/follow @agent")}</span>)}</p>
        {!!tg.humans?.length && <ul className="divide-y rounded-xl ring-1 ring-border">{tg.humans.map((h) => <li key={h.id} className="flex min-h-11 items-center gap-3 px-3.5 py-1.5"><div className="min-w-0 flex-1"><p className="truncate font-medium">{h.name}</p>{!!h.follows.length && <p className="truncate text-[12.5px] text-muted-foreground">{tr("Follows {0}", h.follows.map(displayName).join(", "))}</p>}</div>{tg.humans!.length > 1 && <Button variant="ghost" size="sm" className="text-destructive hover:text-destructive" aria-label={tr("Remove {0}", h.name)} onClick={() => remove(h)}>{tr("Remove")}</Button>}</li>)}</ul>}
        {invite ? <Code text={invite} /> : <Button variant="outline" size="sm" className="w-fit" onClick={async () => { const r = await run(actions.telegram({ action: "invite" })); if (r?.code) setInvite(`/start ${r.code}`); }}>{tr("Create an invitation code")}</Button>}</>}</Part>
      <Button variant="ghost" size="sm" className="-ml-3 w-fit text-destructive hover:text-destructive" onClick={off}>{tr("Disconnect Telegram")}</Button>
    </>
  );
  if (tg?.bot && tg.pairCode) { const url = `https://t.me/${tg.bot}?start=${tg.pairCode}`; return (
    <Part title={tr("Last step")}><p>{tr("Open the link, then tap Start in Telegram.")}</p>
      <div className="flex flex-wrap gap-2"><Button asChild size="sm"><a href={url} target="_blank" rel="noopener"><ExternalLink />{tr("Open Telegram")}</a></Button><Button asChild size="sm" variant="outline"><a href={`https://t.me/${tg.bot}?startgroup=${tg.pairCode}`} target="_blank" rel="noopener">{tr("In a group")}</a></Button><Button size="sm" variant="outline" onClick={() => copy(url, tr("Link copied."))}><Copy />{tr("Copy the link")}</Button></div>
      <Button variant="ghost" size="sm" className="w-fit" onClick={off}>{tr("Use another bot")}</Button></Part>
  ); }
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); connect(); }}>
      <Part title={tr("Your team in Telegram")}><p className="text-pretty text-muted-foreground">{tr("From your phone: write, send a voice note, a photo or a file, react, answer questions with a button. Their answers arrive formatted, with the files.")}</p>
        <Field label={tr("Bot token")} hint={<>{trx("In Telegram, write to {0}, create a bot, then paste its token here.", <span className="font-mono">@BotFather</span>)}</>}>{(id) => <Input id={id} type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="123456:ABC…" className="font-mono" autoComplete="off" />}</Field>
        <Button type="submit" size="sm" className="w-fit" disabled={busy || !token.trim()}>{tr("Connect")}</Button></Part>
    </form>
  );
}

// Relier deux ordinateurs : l'un invite et donne un code, l'autre le colle.
function Invite() {
  const hub = useStore((s) => s.hub), here = useStore((s) => s.project), [project, setProject] = useState(here ?? hub?.projects[0] ?? ""), [list, setList] = useState<{ name: string; address: string }[]>([]), [address, setAddress] = useState(""), [code, setCode] = useState("");
  useEffect(() => { actions.addresses().then((l) => { setList(l); setAddress(l[0]?.address ?? ""); }).catch(() => {}); }, []);
  if (!hub?.projects.length) return <p className="text-muted-foreground">{tr("Create a floor first: that's what you share.")}</p>;
  if (code) return <div className="arrive grid gap-2 text-[13.5px]"><p className="text-pretty">{tr("On the other computer, open Drah Work, Settings, Other computers, and paste this code:")}</p><Code text={code} /><p className="text-[12.5px] text-pretty text-muted-foreground">{tr("It opens the floor {0} to one computer only. Send it privately. If Windows asks whether Node.js may use the network, accept for private networks.", projectLabel(project))}</p><Button variant="outline" size="sm" className="w-fit" onClick={() => setCode("")}>{tr("Done")}</Button></div>;
  return (
    <form className="grid gap-4" onSubmit={async (e) => { e.preventDefault(); const r = await run(actions.link({ action: "offer", project, address })); if (r?.code) setCode(r.code); }}>
      <Field label={tr("Floor to share")}>{(id) => <Pick id={id} value={project} onChange={setProject} options={hub.projects.map((p) => ({ id: p, label: projectLabel(p) }))} />}</Field>
      <Field label={tr("Address of this computer")} hint={tr("Both must be on the same network, or on the same Tailscale or VPN. What they exchange is encrypted.")}>{(id) => <><Input id={id} value={address} list="addresses" onChange={(e) => setAddress(e.target.value)} placeholder="192.168.1.20" /><datalist id="addresses">{list.map((a) => <option key={a.address} value={a.address}>{a.name}</option>)}</datalist></>}</Field>
      <Button type="submit" className="w-fit" disabled={!address.trim()}>{tr("Create the invitation code")}</Button>
    </form>
  );
}
function Join() {
  const [code, setCode] = useState("");
  return (
    <form className="flex items-end gap-2" onSubmit={async (e) => { e.preventDefault(); const r = await run(actions.link({ action: "join", code })); if (r?.name) { setCode(""); toast(tr("Connected to {0}. Put your agents on the floor {1}.", r.name, r.projects?.[0] ?? "")); } }}>
      <div className="flex-1"><Field label={tr("Code received")}>{(id) => <Input id={id} value={code} onChange={(e) => setCode(e.target.value)} placeholder="drah2.…" spellCheck={false} autoComplete="off" />}</Field></div>
      <Button type="submit" disabled={!code.trim()}>{tr("Join")}</Button>
    </form>
  );
}
function Machines() {
  const hub = useStore((s) => s.hub);
  const drop = async (p: Peer) => { if (await confirmAction({ title: p.name ? tr("Disconnect {0}?", p.name) : tr("Cancel this invitation?"), description: tr("Nothing is deleted on either side: they just stop sharing."), action: tr("Remove"), destructive: true })) run(actions.link({ action: "remove", id: p.id }), tr("Link removed.")); };
  return (
    <>
      <Part><p className="text-pretty">{trx("This computer is called {0}. Connect another one to share a floor: chat, tasks and contracts. Each agent works on its own computer.", <strong className="font-semibold">{hub?.machine}</strong>)}</p>
        {!!hub?.peers.length && <ul className="divide-y rounded-xl ring-1 ring-border">{hub.peers.map((p, i) => <li key={i} className="flex items-center gap-3 px-3.5 py-2.5"><span className={cn("size-2 shrink-0 rounded-full", p.ok ? "bg-ok" : p.name ? "bg-destructive" : "bg-idle")} /><div className="min-w-0 flex-1"><p className="truncate font-medium">{p.name || tr("Invitation pending")}</p><p className={cn("text-[12.5px] text-muted-foreground", p.sealed ? "truncate" : "text-pretty")}>{p.projects.join(", ")}{p.error ? `, ${p.error}` : p.at ? tr(", seen {0}", ago(p.at)) : ""}</p></div><span className="flex shrink-0 items-center gap-1.5 text-[12.5px] text-muted-foreground">{!p.sealed ? tr("stopped") : p.ok ? <><Lock className="size-3.5 text-ok" />{tr("connected, encrypted")}</> : p.name ? tr("unreachable") : ""}</span><IconAction label={tr("Remove this link")} onClick={() => drop(p)}><X /></IconAction></li>)}</ul>}</Part>
      <Part title={tr("Invite a computer")}><Invite /></Part>
      <Part title={tr("Join a computer")}><Join /></Part>
    </>
  );
}
