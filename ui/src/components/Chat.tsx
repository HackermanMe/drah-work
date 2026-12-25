// Discussion de groupe : messages regroupés, recherche, réponses, questions /btw, pièces jointes, composer avec @mentions.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { ArrowDown, ArrowUp, Copy, CornerUpLeft, FileText, Loader2, Search, X, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { actions, fileUrl, useStore, type Agent, type Message } from "@/lib/api";
import { dayOf, displayName, openQuestions, recipient, STATUS, timeOf, tint } from "@/lib/util";
import { AttachButton, AttachmentStrip, useAttachments } from "./attachments";
import { AgentAvatar, copy, IconAction, Pick, run, toast } from "./shared";
import type { Prefill } from "./Guide";
import { Markdown } from "./Markdown";
import { Choices } from "./Questions";

const KIND: Record<string, { label: string; cls: string }> = {
  bug: { label: "Bug", cls: "bg-destructive/10 text-destructive" },
  done: { label: "Terminé", cls: "bg-ok/10 text-ok" },
  help: { label: "Attend ta décision", cls: "bg-signal/15 text-signal" },
  question: { label: "Question", cls: "bg-muted text-muted-foreground" },
};
const isImage = (f: string) => /\.(png|jpe?g|gif|webp)$/i.test(f);

function Attachments({ files }: { files: string[] }) {
  if (!files.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {files.map((f) => isImage(f) ? (
        <a key={f} href={fileUrl(f)} target="_blank" rel="noopener" className="block overflow-hidden rounded-md border">
          <img src={fileUrl(f)} alt="Capture jointe" loading="lazy" className="block max-h-56 max-w-[min(420px,100%)] object-contain" />
        </a>
      ) : (
        <a key={f} href={fileUrl(f)} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-mono text-[12px] text-muted-foreground hover:bg-accent hover:text-foreground">
          <FileText size={13} />{f.split(/[\\/]/).pop()}
        </a>
      ))}
    </div>
  );
}

function jumpTo(id: number) { document.getElementById(`m${id}`)?.scrollIntoView({ block: "center" }); }

function MessageRow({ m, prev, byId, agents, names, onReply, open }: {
  m: Message; prev?: Message; byId: Map<number, Message>; agents: Map<string, Agent>; names: Set<string>; onReply: (m: Message) => void; open: boolean;
}) {
  const ref = m.reply_to ? byId.get(m.reply_to) : undefined;
  const grouped = !!prev && prev.from === m.from && prev.type === m.type && prev.to.join() === m.to.join() && !m.reply_to && Date.parse(m.ts) - Date.parse(prev.ts) < 180_000;
  const to = m.to.map(recipient).join(", ");
  const refLine = ref && (
    <button onClick={() => jumpTo(ref.id)} className="mb-1 flex max-w-full items-center gap-1.5 text-left text-[12.5px] text-muted-foreground hover:text-foreground">
      <CornerUpLeft size={12} className="shrink-0" /><span className="font-medium">{displayName(ref.from)}</span><span className="truncate">{ref.text.replace(/\s+/g, " ").slice(0, 120)}</span>
    </button>
  );
  const tools = (
    <div className="flex shrink-0 self-start opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
      <IconAction label="Répondre" className="text-muted-foreground" onClick={() => onReply(m)}><CornerUpLeft /></IconAction>
      <IconAction label="Copier le message" className="text-muted-foreground" onClick={() => copy(m.text, "Message copié.")}><Copy /></IconAction>
    </div>
  );

  if (m.from === "user") {
    return (
      <div id={`m${m.id}`} className="group flex justify-end gap-1 py-1.5">
        {tools}
        <div className="min-w-0 max-w-[min(620px,82%)]">
          <div className="mb-1 text-right text-[12px] text-muted-foreground">{m.by && <span className="font-medium text-foreground">{m.by} · </span>}à {to} · {timeOf(m.ts)}</div>
          <div className="rounded-xl bg-primary/10 px-3.5 py-2.5">{refLine}<Markdown text={m.text} names={names} /></div>
          <Attachments files={m.files || []} />
        </div>
      </div>
    );
  }
  const kind = m.btw ? { label: m.type === "question" ? "Question rapide" : "Réponse rapide", cls: "bg-muted text-muted-foreground" } : m.type === "help" && !open ? { label: "Répondu", cls: "bg-muted text-muted-foreground" } : KIND[m.type];
  return (
    <div id={`m${m.id}`} className={cn("group flex gap-3", grouped ? "py-0.5" : "pb-1 pt-3")}>
      <div className="w-8 shrink-0">{!grouped && <AgentAvatar name={m.from} agent={agents.get(m.from)} />}</div>
      <div className="min-w-0 flex-1">
        {!grouped && (
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="font-semibold">{displayName(m.from)}</span>
            <span className="text-[12.5px] text-muted-foreground">à {to}</span>
            {kind && <span className={cn("inline-flex items-center gap-1 rounded-full px-2 text-[12px] font-medium", kind.cls)}>{m.btw && <Zap size={11} />}{kind.label}</span>}
            <span className="text-[12px] text-muted-foreground">{timeOf(m.ts)}</span>
          </div>
        )}
        {refLine}
        <div className={cn("leading-relaxed", m.type === "help" && open && "mt-1 rounded-lg bg-signal/10 px-3.5 py-2.5", m.type === "bug" && "mt-1 rounded-lg bg-destructive/8 px-3.5 py-2.5")}><Markdown text={m.text} names={names} />{open && <Choices m={m} onOther={() => onReply(m)} />}</div>
        <Attachments files={m.files || []} />
        {!!m.skills?.length && <div className="mt-1.5 flex flex-wrap gap-1">{m.skills.map((s) => <span key={s} className="rounded bg-muted px-1.5 font-mono text-[12px] text-muted-foreground">skill {s}</span>)}</div>}
      </div>
      {tools}
    </div>
  );
}

const TYPES = [{ id: "", label: "Tous les messages" }, { id: "help", label: "Attend ta décision" }, { id: "question", label: "Questions" }, { id: "bug", label: "Bugs" }, { id: "done", label: "Terminés" }];

export function MessageList({ onReply, welcome, focus }: { onReply: (m: Message) => void; welcome: ReactNode; focus: { id: number; nonce: number } | null }) {
  const messages = useStore((s) => s.messages);
  const hub = useStore((s) => s.hub);
  const project = useStore((s) => s.project);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [away, setAway] = useState(false);
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState("");
  const [who, setWho] = useState("");
  const [type, setType] = useState("");
  const agents = useMemo(() => new Map((hub?.agents || []).map((a) => [a.name, a])), [hub]);
  const key = [...agents.keys()].join();
  const names = useMemo(() => new Set(key.split(",")), [key]); // stable tant que l'équipe ne change pas : le markdown n'est pas recalculé
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const waiting = useMemo(() => new Set(openQuestions(messages).map((m) => m.id)), [messages]);
  const people = useMemo(() => [...new Set(messages.map((m) => m.from))].sort(), [messages]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return !searching ? messages : messages.filter((m) => (!needle || m.text.toLowerCase().includes(needle)) && (!who || m.from === who || m.to.includes(who)) && (!type || m.type === type));
  }, [messages, searching, q, who, type]);

  const toEnd = () => { const el = scroller.current; if (el) el.scrollTop = el.scrollHeight; };
  useLayoutEffect(() => { if (stick.current) toEnd(); }, [list]);
  useEffect(() => { stick.current = true; setSearching(false); setQ(""); setWho(""); setType(""); }, [project]);
  useEffect(() => { if (focus) { setSearching(false); stick.current = false; requestAnimationFrame(() => jumpTo(focus.id)); } }, [focus]);

  if (!messages.length) return welcome;
  let day = "";
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {searching ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2 sm:px-6">
          <label className="flex h-8 min-w-40 flex-1 items-center gap-2 rounded-md border border-input px-2.5 focus-within:border-ring">
            <Search size={14} className="text-muted-foreground" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setSearching(false)} placeholder="Chercher dans les messages" aria-label="Chercher dans les messages" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground" />
          </label>
          <div className="w-44"><Pick label="Participant" value={who} onChange={setWho} options={[{ id: "", label: "Tout le monde" }, ...people.map((p) => ({ id: p, label: displayName(p) }))]} /></div>
          <div className="w-48"><Pick label="Type de message" value={type} onChange={setType} options={TYPES} /></div>
          <span className="text-[12.5px] text-muted-foreground" role="status">{list.length} résultat{list.length > 1 ? "s" : ""}</span>
          <IconAction label="Fermer la recherche" onClick={() => { setSearching(false); setQ(""); setWho(""); setType(""); }}><X /></IconAction>
        </div>
      ) : <div className="absolute right-4 top-2 z-10"><IconAction label="Chercher dans les messages" variant="outline" onClick={() => setSearching(true)}><Search /></IconAction></div>}
      <div ref={scroller} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120; setAway(!stick.current); }} className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        <div className="mx-auto max-w-[780px]">
          {list.map((m, i) => {
            const d = dayOf(m.ts), sep = d !== day;
            day = d;
            return (
              <div key={m.id}>
                {sep && <div className="py-3 text-center text-[12px] font-medium text-muted-foreground">{d}</div>}
                <MessageRow m={m} prev={sep ? undefined : list[i - 1]} byId={byId} agents={agents} names={names} onReply={onReply} open={waiting.has(m.id)} />
              </div>
            );
          })}
          {!list.length && <p className="py-12 text-center text-muted-foreground">Aucun message ne correspond.</p>}
        </div>
      </div>
      {away && <Button size="sm" variant="outline" className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-popover shadow-md" onClick={toEnd}><ArrowDown />Derniers messages</Button>}
    </div>
  );
}

// Brouillon par projet : changer de vue ou de projet ne perd pas ce qu'on écrivait.
const drafts = new Map<string, { text: string; picked: string[] }>();
let filled = 0; // dernier exemple du guide déjà placé

type ComposerProps = { replyTo: Message | null; onClearReply: () => void; prefill: Prefill | null };
export function Composer(p: ComposerProps) {
  const project = useStore((s) => s.project);
  return <ComposerFor key={project ?? ""} project={project} {...p} />;
}

function ComposerFor({ project, replyTo, onClearReply, prefill }: ComposerProps & { project: string | null }) {
  const hub = useStore((s) => s.hub);
  const crew = useMemo(() => (hub?.agents || []).filter((a) => (a.project || null) === project), [hub, project]);
  const draft = drafts.get(project ?? "");
  const [text, setText] = useState(draft?.text ?? "");
  const [picked, setPicked] = useState<string[]>(draft?.picked ?? []);
  const at = useAttachments();
  const [suggest, setSuggest] = useState<{ q: string; idx: number } | null>(null);
  const [sending, setSending] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { drafts.set(project ?? "", { text, picked }); }, [project, text, picked]);
  useEffect(() => { if (replyTo) { const to = replyTo.from === "user" ? replyTo.to : [replyTo.from]; setPicked((p) => [...new Set([...p, ...to])]); ta.current?.focus(); } }, [replyTo]);
  const selection = useRef<[number, number] | null>(null);
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto"; el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
    if (selection.current) { el.focus(); el.setSelectionRange(...selection.current); selection.current = null; } // une fois le texte affiché
  }, [text]);

  // Exemple du guide : ajouté à la suite d'un brouillon éventuel, la partie à remplacer est sélectionnée.
  useEffect(() => {
    if (!prefill || prefill.nonce === filled) return;
    filled = prefill.nonce;
    const next = text.trim() ? `${text.trimEnd()}\n${prefill.text}` : prefill.text, at = next.lastIndexOf(prefill.select);
    selection.current = [at, at + prefill.select.length];
    setText(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une fois par exemple demandé
  }, [prefill]);

  const mentioned = useMemo(() => {
    const out = new Set<string>();
    for (const [, n] of text.matchAll(/(?:^|[^\w@])@([a-z0-9][a-z0-9-]*)/gi)) {
      const k = n.toLowerCase();
      if (k === "all" || k === "tous") crew.forEach((a) => out.add(a.name));
      else if (crew.some((a) => a.name === k)) out.add(k);
    }
    return out;
  }, [text, crew]);
  const recipients = [...new Set([...picked, ...mentioned])].filter((n) => crew.some((a) => a.name === n));

  const options = suggest ? [
    ...crew.map((a) => ({ name: a.name, agent: a as Agent | undefined, hint: a.lead ? "Chef d'équipe" : STATUS[a.status].label })),
    ...(crew.length > 1 ? [{ name: "all", agent: undefined, hint: "Toute l'équipe" }] : []),
  ].filter((o) => `${o.name} ${o.agent?.label.toLowerCase() ?? ""}`.includes(suggest.q)).slice(0, 8) : [];

  const onInput = (v: string) => {
    setText(v);
    const m = v.slice(0, ta.current!.selectionStart).match(/(?:^|[^\w@])@([a-z0-9-]*)$/i);
    setSuggest(m ? { q: m[1].toLowerCase(), idx: 0 } : null);
  };
  const complete = (name: string) => {
    const el = ta.current!, caret = el.selectionStart;
    const before = text.slice(0, caret).replace(/@([a-z0-9-]*)$/i, `@${name} `);
    setText(before + text.slice(caret));
    setSuggest(null);
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = before.length; });
  };
  const send = async () => {
    if (sending || (!text.trim() && !at.files.length)) return;
    if (!recipients.length) return toast("Choisis à qui écrire : tape @ puis le nom d'un agent.", "error");
    if (at.uploading) return toast("Une pièce jointe est encore en cours d'envoi.", "error");
    setSending(true);
    if (await run(actions.send({ to: recipients, text: text.trim(), reply_to: replyTo?.id ?? null, files: at.paths }))) { setText(""); setPicked([]); at.clear(); onClearReply(); }
    setSending(false);
    ta.current?.focus();
  };

  const notes = recipients.map((r) => crew.find((a) => a.name === r)).filter((a): a is Agent => !!a && (a.status !== "idle" || a.overBudget)).map((a) =>
    `${displayName(a.name)} : ${a.overBudget ? "budget atteint, augmente-le dans ses réglages pour qu'il réponde" : a.status === "busy" ? "au travail, il lira ton message dans sa tâche en cours" : a.status === "paused" && a.hosted ? "en pause, il redémarre pour te lire" : STATUS[a.status].label.toLowerCase()}`);
  return (
    <div className="shrink-0 px-3 pb-3 pt-2 sm:px-6 sm:pb-4">
      <div className="relative mx-auto max-w-[780px]">
        {suggest && options.length > 0 && (
          <div id="mentions" className="absolute bottom-[calc(100%+4px)] z-20 w-80 max-w-full rounded-lg border bg-popover p-1 shadow-lg" role="listbox" aria-label="Agents">
            {options.map((o, i) => (
              <button key={o.name} id={`mention-${i}`} role="option" aria-selected={i === suggest.idx} tabIndex={-1} onMouseDown={(e) => { e.preventDefault(); complete(o.name); }}
                className={cn("flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-accent", i === suggest.idx && "bg-accent")}>
                {o.agent ? <AgentAvatar name={o.name} agent={o.agent} size={24} /> : <span className="flex size-6 items-center justify-center rounded-md bg-muted text-[12px] font-semibold">@</span>}
                <span className="truncate font-medium">{o.agent ? displayName(o.name) : o.name}</span>{!!o.agent?.label && <span className="truncate text-[12px] text-muted-foreground">@{o.name}</span>}<span className="ml-auto shrink-0 text-[12px] text-muted-foreground">{o.hint}</span>
              </button>
            ))}
          </div>
        )}
        <div {...at.dropZone} className={cn("rounded-xl border border-input bg-card transition-colors focus-within:border-ring", at.drag && "border-primary bg-primary/5")}>
          {(recipients.length > 0 || replyTo) && (
            <div className="flex flex-wrap items-center gap-1.5 px-3 pt-2.5 text-[12.5px] text-muted-foreground">
              {replyTo && (
                <span className="inline-flex max-w-72 items-center gap-1 rounded-full bg-muted py-0.5 pl-2 pr-1">
                  <CornerUpLeft size={12} className="shrink-0" /><span className="truncate">{displayName(replyTo.from)} : {replyTo.text.slice(0, 50)}</span>
                  <button onClick={onClearReply} aria-label="Annuler la réponse" className="rounded-full p-1 hover:bg-accent"><X size={12} /></button>
                </span>
              )}
              {recipients.length > 0 && <span>à</span>}
              {recipients.map((r) => (
                <span key={r} className="inline-flex items-center gap-1.5 rounded-full bg-muted py-0.5 pl-2 pr-1 font-medium text-foreground">
                  <span className="size-2 rounded-full" style={{ background: tint(r) }} />{displayName(r)}
                  {picked.includes(r) && !mentioned.has(r) ? <button onClick={() => setPicked((p) => p.filter((x) => x !== r))} aria-label={`Retirer ${r}`} className="rounded-full p-1 hover:bg-accent"><X size={11} /></button> : <span className="w-1" />}
                </span>
              ))}
            </div>
          )}
          <AttachmentStrip at={at} className="px-3 pt-2.5" />
          <div className="flex items-end gap-1.5 p-2">
            <AttachButton at={at} />
            <textarea ref={ta} rows={1} value={text} onChange={(e) => onInput(e.target.value)} onPaste={at.onPaste} onBlur={() => setSuggest(null)}
              aria-controls={suggest ? "mentions" : undefined} aria-activedescendant={suggest && options.length ? `mention-${suggest.idx}` : undefined}
              onKeyDown={(e) => {
                if (suggest && options.length) {
                  if (e.key === "ArrowDown") { e.preventDefault(); return setSuggest({ ...suggest, idx: (suggest.idx + 1) % options.length }); }
                  if (e.key === "ArrowUp") { e.preventDefault(); return setSuggest({ ...suggest, idx: (suggest.idx - 1 + options.length) % options.length }); }
                  if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); return complete(options[suggest.idx].name); }
                  if (e.key === "Escape") return setSuggest(null);
                }
                if (e.key === "Escape" && replyTo) return onClearReply();
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
              }}
              disabled={!crew.length} placeholder={crew.length ? "@agent, puis ton message" : "Ajoute un agent pour commencer"}
              className="max-h-[260px] min-h-8 flex-1 resize-none bg-transparent px-1 py-1.5 leading-relaxed outline-none placeholder:text-muted-foreground max-sm:text-base" aria-label="Message" />
            <Button size="icon-sm" onClick={send} disabled={sending || (!text.trim() && !at.files.length)} aria-label="Envoyer">{sending ? <Loader2 className="animate-spin" /> : <ArrowUp />}</Button>
          </div>
        </div>
        {notes.length ? <p className="mt-1.5 px-1 text-[12px] text-muted-foreground">{notes.join(" · ")}</p>
          : <p className="mt-1.5 px-1 text-[12px] text-muted-foreground max-sm:hidden">Entrée pour envoyer, Maj+Entrée pour une nouvelle ligne</p>}
      </div>
    </div>
  );
}
