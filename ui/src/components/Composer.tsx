// Le champ de message : parler, écrire, joindre, programmer. À qui l'on écrit est toujours affiché, et se change d'un clic.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "cn";
import { ArrowUp, CalendarClock, ChevronDown, Clock, Mic, Paperclip, Plus, Trash2, UsersRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { actions, reloadBoard, guestsOf, useCrew, useStore, type Agent, type Later } from "@/lib/api";
import { commands, type Command } from "@/lib/commands";
import { displayName, doing, isMine, plain, store, stored, TAG, tagged, tagOf, when } from "@/lib/util";
import { ui, useMedia, useUi } from "@/lib/ui";
import { Face, Faces } from "./Face";
import { AttachmentStrip, useAttachments } from "./Files";
import { openMenuAt, type Item } from "./Menu";
import { Quote } from "./Row";
import { Field, IconAction, Pick, run, toast } from "./shared";
import { Recorder, VoicePlayer, type Take } from "./Voice";
import { tr, trn } from "@/lib/i18n";

export function Composer() {
  const project = useStore((s) => s.project);
  return <ComposerOf key={project ?? ""} project={project} />;
}

const bare = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
// Destinataires cités dans le texte ; @tous vaut pour toute l'équipe.
function mentioned(text: string, crew: Agent[]) {
  const out = new Set<string>();
  for (const [, n] of text.matchAll(TAG)) {
    const k = n.toLowerCase(), one = tagged(n, crew);
    if (k === "all" || k === "tous") crew.forEach((a) => out.add(a.name));
    else if (one) out.add(one);
  }
  return [...out];
}
let written = 0; // dernière demande d'écriture déjà traitée

function ComposerOf({ project }: { project: string | null }) {
  const crew = useCrew(), hub = useStore((s) => s.hub), floor = useStore((s) => s.project), guests = useMemo(() => guestsOf(hub, floor), [hub, floor]), there = (n: string) => crew.some((a) => a.name === n) || guests.some((g) => g.id === n), at = useAttachments(), replyTo = useUi((u) => u.replyTo), write = useUi((u) => u.write), later = useStore((s) => s.later);
  const narrow = useMedia("(max-width: 640px)"), draftKey = `draft.${project ?? ""}`, ta = useRef<HTMLTextAreaElement>(null), file = useRef<HTMLInputElement>(null), selection = useRef<[number, number] | null>(null);
  const [text, setText] = useState(() => stored(draftKey) ?? ""), [picked, setPicked] = useState<string[] | null>(null), [take, setTake] = useState<Take | null>(null), [recording, setRecording] = useState(false);
  const [suggest, setSuggest] = useState<{ kind: "@" | "/"; q: string; i: number } | null>(null), [timing, setTiming] = useState(false);
  useEffect(() => { store(draftKey, text); }, [draftKey, text]); // un brouillon survit à un changement d'étage comme à un rechargement

  // Dernier interlocuteur, sinon le chef, sinon le seul agent présent.
  const last = useStore((s) => { const m = s.talk.list.findLast((x) => !x.about && (isMine(x) || x.to.includes("user"))); return m && (isMine(m) ? m.to : [m.from]).filter(there).join(); });
  const cited = useMemo(() => mentioned(text, crew), [text, crew]);
  const to = useMemo(() => {
    const usual = replyTo ? (isMine(replyTo) ? replyTo.to : [replyTo.from]) : cited.length ? [] : last ? last.split(",") : [crew.find((a) => a.lead)?.name ?? (crew.length === 1 ? crew[0].name : "")];
    return [...new Set([...(picked ?? usual), ...cited])].filter(there);
  }, [picked, replyTo, cited, last, crew, guests]); // eslint-disable-line react-hooks/exhaustive-deps -- « there » suit crew et guests

  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 280)}px`;
    if (selection.current) { el.focus(); el.setSelectionRange(...selection.current); selection.current = null; }
  }, [text, recording]);

  // Demandes venues d'ailleurs : écrire à quelqu'un, répondre, reprendre un exemple du guide, dicter.
  useEffect(() => {
    if (!write || write.n === written) return;
    written = write.n;
    if (write.to) setPicked(write.to);
    if (write.voice) return setRecording(true);
    if (write.text) {
      const next = text.trim() ? `${text.trimEnd()}\n${write.text}` : write.text, i = write.select ? next.lastIndexOf(write.select) : -1;
      selection.current = i < 0 ? [next.length, next.length] : [i, i + write.select!.length];
      if (next !== text) return setText(next);
    }
    ta.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une fois par demande
  }, [write]);
  useEffect(() => { const h = (e: Event) => at.add((e as CustomEvent<File[]>).detail); addEventListener("drah:files", h); return () => removeEventListener("drah:files", h); }); // fichiers déposés sur un personnage

  const send = async (body = text, voice = take, plan: { at?: string; every?: Later["every"] } = {}) => {
    if (!body.trim() && !at.files.length) return voice && toast(tr("Write in a few words what you said: agents read, they don't listen."), "error");
    if (!to.length) return chooseWho();
    if (at.uploading) return toast(tr("A file is still being sent."), "error");
    const was = { text: body, picked, replyTo };
    setText(""); setPicked(null); setTake(null); setSuggest(null); ui.noReply();
    ta.current?.focus();
    const ok = await run(actions.send({ to, text: body.trim(), reply_to: was.replyTo?.id ?? null, files: at.paths, ...(voice ? { voice: voice.voice } : {}), ...plan }).then(() => true));
    if (!ok) { setText((t) => t || was.text); setPicked(was.picked); setTake(voice); if (was.replyTo) ui.reply(was.replyTo); return; } // rien ne se perd si l'envoi échoue
    at.take();
    if (plan.at) { reloadBoard(); toast(tr("Goes out {0}.", when(plan.at))); }
  };
  const recorded = useCallback((t: Take, now: boolean) => {
    setRecording(false);
    const full = [text.trim(), t.text].filter(Boolean).join(" ");
    if (now && full) { sendRef.current(full, t); return; }
    setTake(t);
    setText(full);
    selection.current = [full.length, full.length];
    if (!full) requestAnimationFrame(() => ta.current?.focus());
  }, [text]);
  const sendRef = useRef(send);
  sendRef.current = send;
  const cancelled = useCallback(() => { setRecording(false); requestAnimationFrame(() => ta.current?.focus()); }, []);

  // ---------- Menus ----------
  const who = useRef<HTMLButtonElement>(null);
  const chooseWho = () => who.current && openMenuAt(who.current, [
    { title: tr("Who to write to") }, ...crew.map((a): Item => ({ label: displayName(a.name), face: a.name, hint: doing(a).text, on: to.includes(a.name), run: () => { setPicked(to.includes(a.name) && to.length > 1 ? to.filter((n) => n !== a.name) : [a.name]); ta.current?.focus(); } })),
    ...guests.map((g): Item => ({ label: displayName(g.id), face: g.id, hint: tr("on {0}", g.machine), on: to.includes(g.id), run: () => { setPicked([g.id]); ta.current?.focus(); } })),
    ...(crew.length > 1 ? ["-", { label: tr("The whole team"), icon: UsersRound, on: to.length === crew.length, run: () => setPicked(crew.map((a) => a.name)) }] as Item[] : []),
    ...(crew.length > 2 && to.length < crew.length ? [{ label: tr("Add someone"), icon: Plus, sub: crew.filter((a) => !to.includes(a.name)).map((a) => ({ label: displayName(a.name), face: a.name, run: () => setPicked([...to, a.name]) })) }] as Item[] : []),
  ]);
  const planItems = (): Item[] => {
    const now = new Date(), later = (m: number) => new Date(Date.now() + m * 60_000), tomorrow = new Date(now), monday = new Date(now);
    tomorrow.setDate(now.getDate() + 1); tomorrow.setHours(9, 0, 0, 0);
    monday.setDate(now.getDate() + ((8 - now.getDay()) % 7 || 7)); monday.setHours(9, 0, 0, 0);
    const go = (d: Date) => () => { send(text, take, { at: d.toISOString() }); }, off = !text.trim() || at.files.length > 0;
    return [{ title: at.files.length ? tr("A scheduled message only keeps the text") : tr("Send later") }, { label: tr("In 30 minutes"), off, run: go(later(30)) }, { label: tr("In 2 hours"), off, run: go(later(120)) }, { label: tr("Tomorrow at 9:00"), off, run: go(tomorrow) }, ...(monday.getTime() !== tomorrow.getTime() ? [{ label: tr("Monday at 9:00"), off, run: go(monday) }] : []), "-", { label: tr("Choose, repeat…"), icon: CalendarClock, off, run: () => setTiming(true) }];
  };
  const plus = (el: HTMLElement) => openMenuAt(el, [{ label: tr("Attach a file"), icon: Paperclip, hint: tr("or paste, or drop"), run: () => file.current?.click() }, { label: tr("Voice note"), icon: Mic, keys: "V", run: () => setRecording(true) }, { label: tr("Send later"), icon: Clock, sub: planItems().slice(1) }, "-",
    ...commands().filter((c) => ["task", "problem"].includes(c.id)).map((c): Item => ({ label: c.label, icon: c.icon, keys: c.keys, run: () => c.run("") }))]);
  const planned = (el: HTMLElement) => openMenuAt(el, later.flatMap((l): Item[] => [{ title: tr("{0}{1} · {2} to {3}", when(l.at), l.every ? { day: tr(", every day"), weekday: tr(", on weekdays"), week: tr(", every week") }[l.every] : "", l.by === "user" ? tr("you") : displayName(l.by), l.to.map(displayName).join(", ")) }, { label: plain(l.text).slice(0, 60), icon: Trash2, hint: tr("cancel"), run: () => run(actions.unschedule(l.id), tr("Message canceled.")) }]), true);

  // ---------- Suggestions : @ pour quelqu'un, / pour une action ----------
  type Hint = { id: string; tag?: string; label: string; hint: string; face?: string; cmd?: Command };
  const hints: Hint[] = !suggest ? [] : suggest.kind === "@"
    ? [...crew.map((a) => ({ id: a.name, tag: tagOf(a.name), label: displayName(a.name), hint: a.lead ? tr("team lead") : doing(a).text, face: a.name })), ...(crew.length > 1 ? [{ id: tr("all"), tag: undefined, label: tr("all"), hint: tr("the whole team") }] : [])].filter((h) => bare(`${h.id} ${h.label} ${h.tag ?? ""}`).includes(suggest.q)).slice(0, 8)
    : commands().filter((c) => c.slash && !c.off && bare(`${c.slash} ${c.label}`).includes(suggest.q)).slice(0, 9).map((c) => ({ id: c.slash!, label: `/${c.slash}`, hint: c.hint ?? c.label, cmd: c }));
  const onInput = (v: string) => {
    setText(v);
    const before = v.slice(0, ta.current!.selectionStart), a = before.match(/(?<![\p{L}\p{N}_@])@([\p{L}\p{N}-]*)$/u), c = before.match(/^\/([\p{L}-]*)$/u);
    setSuggest(a ? { kind: "@", q: bare(a[1]), i: 0 } : c ? { kind: "/", q: bare(c[1]), i: 0 } : null);
  };
  const complete = (h: Hint) => {
    setSuggest(null);
    if (h.cmd) { setText(""); return h.cmd.run(""); }
    const el = ta.current!, caret = el.selectionStart, before = text.slice(0, caret).replace(/@[\p{L}\p{N}-]*$/u, `@${h.tag ?? h.id} `);
    selection.current = [before.length, before.length];
    setText(before + text.slice(caret));
  };
  const onKey = (e: KeyboardEvent) => {
    if (suggest && hints.length) {
      const d = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
      if (d) { e.preventDefault(); return setSuggest({ ...suggest, i: (suggest.i + d + hints.length) % hints.length }); }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); return complete(hints[suggest.i]); }
      if (e.key === "Escape") { e.preventDefault(); return setSuggest(null); }
    }
    if (e.key === "Escape") return replyTo ? ui.noReply() : ta.current?.blur();
    if (e.key === "ArrowUp" && !text) { const rows = document.querySelectorAll<HTMLElement>("[data-row]"); if (rows.length) { e.preventDefault(); rows[rows.length - 1].focus(); } return; }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const c = text.match(/^\/([\p{L}-]+)(?:\s+([\s\S]*))?$/u), cmd = c && commands().find((x) => x.slash && bare(x.slash) === bare(c[1]) && !x.off); // « /tâche Corriger le menu »
      if (cmd) { setText(""); return cmd.run(c[2]?.trim() ?? ""); }
      send();
    }
  };

  if (!crew.length) return <div className="flex items-center gap-3 rounded-2xl bg-card px-4 py-3 text-muted-foreground shadow-lift"><span className="flex-1">{tr("Nobody to write to yet.")}</span><Button size="sm" variant="ink" onClick={() => ui.open("launch")}><Plus />{tr("Set up an agent")}</Button></div>;
  const full = !!text.trim() || at.files.length > 0 || !!take, only = to.length === 1 ? crew.find((a) => a.name === to[0]) : undefined;
  const warn = crew.filter((a) => to.includes(a.name)).flatMap((a) => a.overBudget ? [tr("{0} has reached its budget: raise it in its profile", displayName(a.name))] : a.status === "paused" && a.hosted ? [tr("{0} is asleep, your message wakes it up", displayName(a.name))] : ["offline", "disconnected"].includes(a.status) && !a.hosted ? [tr("{0} is away, it will read this when it's back", displayName(a.name))] : []);
  return (
    <div className="relative">
      {suggest && hints.length > 0 && (
        <div id="hints" role="listbox" aria-label={suggest.kind === "@" ? tr("Agents") : tr("Commands")} className="float arrive absolute bottom-[calc(100%+6px)] left-0 z-20 w-88 max-w-full rounded-xl bg-popover p-1">
          {hints.map((h, i) => (
            <button key={h.id} id={`hint-${i}`} role="option" aria-selected={i === suggest.i} tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); complete(h); }} onMouseMove={() => i !== suggest.i && setSuggest({ ...suggest, i })} className={cn("flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left", i === suggest.i && "bg-accent")}>
              {h.face ? <Face name={h.face} size={24} /> : <span className="grid size-6 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground">{h.cmd ? <h.cmd.icon size={14} /> : <UsersRound size={14} />}</span>}
              <span className="truncate font-medium">{h.label}</span><span className="ml-auto truncate pl-3 text-[12.5px] text-muted-foreground">{h.hint}</span>
            </button>
          ))}
        </div>
      )}
      <div {...at.zone} className={cn("rounded-2xl bg-card shadow-lift ring-1 ring-border transition-shadow focus-within:ring-2 focus-within:ring-ring", at.drag && "ring-2 ring-primary")}>
        {recording ? <Recorder onDone={recorded} onCancel={cancelled} /> : <>
          {(replyTo || at.files.length > 0 || take) && <div className="grid grid-cols-[minmax(0,1fr)] gap-2 px-2.5 pt-2.5">
            {replyTo && <div className="flex items-center gap-1"><Quote m={replyTo} onClick={() => ui.jump(replyTo.id)} className="mb-0" /><IconAction label={tr("Stop replying to this message")} onClick={ui.noReply}><X /></IconAction></div>}
            <AttachmentStrip at={at} />
            {take && <div className="arrive flex w-fit items-center gap-1 rounded-xl bg-mine py-1 pr-1 pl-2.5"><VoicePlayer v={take.voice} src={take.url} /><IconAction label={tr("Remove the voice note")} onClick={() => setTake(null)}><X /></IconAction></div>}
          </div>}
          <div className="flex items-end gap-1 p-1.5">
            <IconAction label={tr("Attach, schedule…")} className="size-9 shrink-0 rounded-full text-muted-foreground" onClick={(e) => plus(e.currentTarget)}><Plus className="size-[18px]!" /></IconAction>
            <button ref={who} onClick={chooseWho} aria-label={tr("To {0}. Change who gets it", to.map(displayName).join(", ") || tr("choose"))} className={cn("flex h-9 shrink-0 items-center gap-1.5 rounded-full pr-2 pl-1.5 text-[13px] font-medium hover:bg-muted", !to.length && "bg-mine pl-3")}>
              {only ? <><Face name={only.name} size={24} /><span className="max-w-28 truncate max-sm:hidden">{displayName(only.name)}</span></> : to.length ? <Faces names={to} size={24} max={4} /> : tr("To whom?")}<ChevronDown size={13} className="text-muted-foreground" />
            </button>
            <textarea ref={ta} rows={1} value={text} onChange={(e) => onInput(e.target.value)} onKeyDown={onKey} onPaste={at.onPaste} onBlur={() => setSuggest(null)} aria-label={tr("Message")}
              aria-controls={suggest ? "hints" : undefined} aria-activedescendant={suggest && hints.length ? `hint-${suggest.i}` : undefined}
              placeholder={take ? tr("Write in a few words what you said") : replyTo ? tr("Your answer") : narrow ? tr("Message") : only ? tr("Write a message, @ for someone, / to act") : to[0]?.startsWith("user@") ? tr("Write to {0}", displayName(to[0])) : tr("Write to the team")}
              className="max-h-[280px] min-h-9 min-w-0 flex-1 resize-none bg-transparent px-1.5 py-[7px] leading-[22px] outline-none placeholder:truncate placeholder:text-muted-foreground max-sm:text-base" />
            <IconAction label={full ? tr("Send") : tr("Voice note")} keys={full ? tr("Enter") : "V"} variant="default" className="size-9 shrink-0 rounded-full transition-transform active:scale-92" onClick={() => (full ? send() : setRecording(true))}
              onContextMenu={(e) => { if (!full) return; e.preventDefault(); e.stopPropagation(); openMenuAt(e.currentTarget, planItems(), true); }}>{full ? <ArrowUp className="size-[18px]!" /> : <Mic className="size-[18px]!" />}</IconAction>
          </div>
        </>}
        <input ref={file} type="file" multiple hidden onChange={(e) => { at.add([...(e.target.files ?? [])]); e.target.value = ""; }} />
      </div>
      {(warn.length > 0 || later.length > 0) && <div className="flex items-center gap-3 px-2 pt-1.5 text-[12.5px] text-muted-foreground"><span className="min-w-0 flex-1 truncate">{warn.join(". ")}</span>
        {later.length > 0 && <button onClick={(e) => planned(e.currentTarget)} className="flex shrink-0 items-center gap-1.5 rounded-md hover:text-foreground"><Clock size={13} />{trn(later.length, "{0} message scheduled, {1}", "{0} messages scheduled, {1}", when(later.reduce((a, b) => (a.at < b.at ? a : b)).at))}</button>}</div>}
      {timing && <PlanDialog onClose={() => setTiming(false)} onPlan={(d, every) => { setTiming(false); send(text, take, { at: d, every }); }} />}
    </div>
  );
}

function PlanDialog({ onClose, onPlan }: { onClose: () => void; onPlan: (at: string, every: Later["every"]) => void }) {
  const iso = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  const [at, setAt] = useState(() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return iso(d); }), [every, setEvery] = useState<Later["every"]>("");
  const past = !at || new Date(at).getTime() < Date.now();
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>{tr("Send later")}</DialogTitle><DialogDescription>{tr("The message goes out even if this window is closed, as long as Drah Work is running.")}</DialogDescription></DialogHeader>
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!past) onPlan(new Date(at).toISOString(), every); }}>
          <Field label={tr("When")}>{(id) => <Input id={id} type="datetime-local" value={at} min={iso(new Date())} onChange={(e) => setAt(e.target.value)} />}</Field>
          <Field label={tr("Repeat")}>{(id) => <Pick id={id} value={every} onChange={(v) => setEvery(v as Later["every"])} options={[{ id: "", label: tr("Just once") }, { id: "day", label: tr("Every day") }, { id: "weekday", label: tr("Monday to Friday") }, { id: "week", label: tr("Every week") }]} />}</Field>
          <DialogFooter><Button type="button" variant="ghost" onClick={onClose}>{tr("Cancel")}</Button><Button type="submit" disabled={past}>{tr("Schedule")}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
