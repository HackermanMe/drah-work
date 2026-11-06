// Discussion de groupe : messages regroupés, réponses, questions /btw, pièces jointes, composer avec @mentions.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Copy, CornerUpLeft, FileText, Loader2, MessagesSquare, Paperclip, X, Zap } from "lucide-react";
import { actions, fileUrl, useStore, type Agent, type Message } from "../lib/api";
import { cn, dayOf, displayName, STATUS, timeOf, tint } from "../lib/util";
import { Avatar, Empty, toast } from "./ui";
import { Markdown } from "./Markdown";

const KIND: Record<string, { label: string; cls: string }> = {
  bug: { label: "Bug", cls: "bg-alert-soft text-alert" },
  done: { label: "Terminé", cls: "bg-ok-soft text-ok" },
  help: { label: "Attend ta décision", cls: "bg-busy-soft text-busy" },
  question: { label: "Question", cls: "bg-accent-soft text-accent" },
};
const isImage = (f: string) => /\.(png|jpe?g|gif|webp)$/i.test(f);

function Attachments({ files }: { files: string[] }) {
  if (!files.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {files.map((f) => isImage(f) ? (
        <a key={f} href={fileUrl(f)} target="_blank" rel="noopener" className="block overflow-hidden rounded-lg border border-line">
          <img src={fileUrl(f)} alt="Capture jointe" loading="lazy" className="block max-h-56 max-w-[min(420px,100%)] object-contain" />
        </a>
      ) : (
        <a key={f} href={fileUrl(f)} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-sunken px-2.5 py-1.5 font-mono text-[12px] text-ink-2 hover:text-ink">
          <FileText size={13} />{f.split(/[\\/]/).pop()}
        </a>
      ))}
    </div>
  );
}

function MessageRow({ m, prev, byId, agents, names, onReply }: {
  m: Message; prev?: Message; byId: Map<number, Message>; agents: Map<string, Agent>; names: Set<string>; onReply: (m: Message) => void;
}) {
  const ref = m.reply_to ? byId.get(m.reply_to) : undefined;
  const grouped = !!prev && prev.from === m.from && prev.type === m.type && !m.reply_to && Date.parse(m.ts) - Date.parse(prev.ts) < 180_000;
  const to = m.to.map((t) => (t === "user" ? "toi" : t)).join(", ");
  const copy = () => navigator.clipboard.writeText(m.text).then(() => toast("Message copié."));
  const refLine = ref && (
    <button onClick={() => document.getElementById(`m${ref.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" })}
      className="mb-1 flex max-w-xl items-center gap-1.5 truncate text-left text-[12.5px] opacity-75 hover:opacity-100">
      <CornerUpLeft size={12} className="shrink-0" /><span className="font-medium">{displayName(ref.from)}</span><span className="truncate">{ref.text.replace(/\s+/g, " ").slice(0, 120)}</span>
    </button>
  );

  if (m.from === "user") {
    return (
      <div id={`m${m.id}`} className="group flex justify-end py-1.5">
        <div className="max-w-[min(680px,82%)]">
          <div className="mb-1 text-right text-[12px] text-ink-3">à {to} · {timeOf(m.ts)}</div>
          <div className="rounded-2xl rounded-br-md bg-accent px-3.5 py-2.5 text-accent-ink [&_.md_a]:!text-accent-ink [&_.md_code]:!border-white/25 [&_.md_code]:!bg-white/15">
            {refLine}
            <Markdown text={m.text} names={names} />
          </div>
          <Attachments files={m.files || []} />
        </div>
      </div>
    );
  }

  const agent = agents.get(m.from);
  const kind = m.btw ? { label: m.type === "question" ? "Question rapide" : "Réponse rapide", cls: "bg-sunken text-ink-2" } : KIND[m.type];
  return (
    <div id={`m${m.id}`} className={cn("group relative -mx-3 flex gap-3 rounded-xl px-3 hover:bg-raised", grouped ? "py-0.5" : "pb-1 pt-2.5")}>
      <div className="w-8 shrink-0">{!grouped && <Avatar name={m.from} agent={agent} />}</div>
      <div className="min-w-0 flex-1">
        {!grouped && (
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="font-semibold" style={{ color: tint(m.from) }}>{m.from}</span>
            <span className="text-[12.5px] text-ink-3">à {to}</span>
            {kind && <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-px text-[11.5px] font-medium", kind.cls)}>{m.btw && <Zap size={11} />}{kind.label}</span>}
            <span className="text-[12px] text-ink-3">{timeOf(m.ts)}</span>
          </div>
        )}
        <div className="text-ink-3">{refLine}</div>
        <div className={cn("text-[14px] leading-relaxed", m.type === "help" && "rounded-lg border-l-3 border-busy bg-busy-soft px-3 py-2", m.type === "bug" && "border-l-3 border-alert pl-3")}>
          <Markdown text={m.text} names={names} />
        </div>
        <Attachments files={m.files || []} />
        {!!m.skills?.length && <div className="mt-1.5 flex flex-wrap gap-1">{m.skills.map((s) => <span key={s} className="rounded-md bg-sunken px-1.5 py-px font-mono text-[11.5px] text-ink-2">skill {s}</span>)}</div>}
      </div>
      <div className="absolute -top-3 right-3 hidden items-center rounded-lg border border-line bg-panel shadow-sm group-hover:flex">
        <button onClick={() => onReply(m)} className="flex items-center gap-1 px-2 py-1 text-[12px] text-ink-2 hover:text-ink"><CornerUpLeft size={13} />Répondre</button>
        <button onClick={copy} className="border-l border-line px-2 py-1 text-ink-3 hover:text-ink" aria-label="Copier"><Copy size={13} /></button>
      </div>
    </div>
  );
}

export function MessageList({ onReply }: { onReply: (m: Message) => void }) {
  const messages = useStore((s) => s.messages);
  const hub = useStore((s) => s.hub);
  const project = useStore((s) => s.project);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const agents = useMemo(() => new Map((hub?.agents || []).map((a) => [a.name, a])), [hub]);
  const names = useMemo(() => new Set(agents.keys()), [agents]);
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);
  useEffect(() => { stick.current = true; }, [project]);

  if (!messages.length) {
    return (
      <div className="flex flex-1 items-center">
        <Empty icon={<MessagesSquare size={20} />} title="La discussion de l'équipe s'affichera ici">
          Soumets un problème au chef d'équipe, ou écris à un agent avec <span className="font-mono">@</span>. Les agents se parlent entre eux ici, et tu peux intervenir à tout moment.
        </Empty>
      </div>
    );
  }
  let day = "";
  return (
    <div ref={scroller} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120; }}
      className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
      <div className="mx-auto max-w-[920px]">
        {messages.map((m, i) => {
          const d = dayOf(m.ts);
          const sep = d !== day;
          day = d;
          return (
            <div key={m.id}>
              {sep && <div className="my-4 flex items-center gap-3 text-[12px] font-medium text-ink-3"><span className="h-px flex-1 bg-line" />{d}<span className="h-px flex-1 bg-line" /></div>}
              <MessageRow m={m} prev={sep ? undefined : messages[i - 1]} byId={byId} agents={agents} names={names} onReply={onReply} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

type Pending = { id: number; name: string; preview: string | null; path: string | null };
let pendingSeq = 0;

export function Composer({ replyTo, onClearReply, prefill }: { replyTo: Message | null; onClearReply: () => void; prefill: { to: string; nonce: number } | null }) {
  const hub = useStore((s) => s.hub);
  const project = useStore((s) => s.project);
  const crew = useMemo(() => (hub?.agents || []).filter((a) => (a.project || null) === project), [hub, project]);
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [files, setFiles] = useState<Pending[]>([]);
  const [suggest, setSuggest] = useState<{ q: string; idx: number } | null>(null);
  const [drag, setDrag] = useState(false);
  const [sending, setSending] = useState(false);
  const ta = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { if (replyTo) { if (replyTo.from !== "user") setPicked((p) => [...new Set([...p, replyTo.from])]); ta.current?.focus(); } }, [replyTo]);
  useEffect(() => { if (prefill) { setPicked((p) => [...new Set([...p, prefill.to])]); ta.current?.focus(); } }, [prefill]);
  useEffect(() => { setPicked([]); setText(""); setFiles([]); }, [project]);

  const mentioned = useMemo(() => {
    const out = new Set<string>();
    for (const [, n] of text.matchAll(/(?:^|[^\w@])@([a-z0-9][a-z0-9-]*)/gi)) {
      const k = n.toLowerCase();
      if (k === "all" || k === "tous") crew.forEach((a) => out.add(a.name));
      else if (crew.some((a) => a.name === k)) out.add(k);
    }
    return out;
  }, [text, crew]);
  const recipients = [...new Set([...picked, ...mentioned])];

  const options = suggest ? [
    ...crew.map((a) => ({ name: a.name, agent: a as Agent | undefined, hint: a.lead ? "Chef d'équipe" : STATUS[a.status].label })),
    ...(crew.length > 1 ? [{ name: "all", agent: undefined, hint: "Toute l'équipe" }] : []),
  ].filter((o) => o.name.includes(suggest.q)).slice(0, 8) : [];

  const onInput = (v: string) => {
    setText(v);
    const el = ta.current!;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
    const m = v.slice(0, el.selectionStart).match(/(?:^|[^\w@])@([a-z0-9-]*)$/i);
    setSuggest(m ? { q: m[1].toLowerCase(), idx: 0 } : null);
  };
  const complete = (name: string) => {
    const el = ta.current!;
    const before = text.slice(0, el.selectionStart).replace(/@([a-z0-9-]*)$/i, `@${name} `);
    setText(before + text.slice(el.selectionStart));
    setSuggest(null);
    requestAnimationFrame(() => { el.focus(); el.selectionStart = el.selectionEnd = before.length; });
  };

  const addFiles = async (list: File[]) => {
    for (const f of list) {
      if (f.size > 15 * 1024 * 1024) { toast(`${f.name} dépasse 15 Mo.`, "error"); continue; }
      const id = ++pendingSeq;
      setFiles((x) => [...x, { id, name: f.name || "capture.png", preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : null, path: null }]);
      try {
        const r = await actions.upload(f);
        setFiles((x) => x.map((y) => (y.id === id ? { ...y, path: r.path } : y)));
      } catch (e) {
        toast((e as Error).message, "error");
        setFiles((x) => x.filter((y) => y.id !== id));
      }
    }
  };

  const send = async () => {
    if (sending || (!text.trim() && !files.length)) return;
    if (!recipients.length) return toast("Choisis à qui écrire : tape @ puis le nom d'un agent.", "error");
    if (files.some((f) => !f.path)) return toast("La pièce jointe est encore en cours d'envoi.");
    setSending(true);
    try {
      await actions.send({ to: recipients, text: text.trim(), reply_to: replyTo?.id ?? null, files: files.map((f) => f.path!) });
      setText(""); setPicked([]); setFiles([]); onClearReply();
      if (ta.current) ta.current.style.height = "auto";
    } catch (e) { toast((e as Error).message, "error"); } finally { setSending(false); }
  };

  const notIdle = recipients.map((r) => crew.find((a) => a.name === r)).filter((a): a is Agent => !!a && a.status !== "idle");

  return (
    <div className="relative shrink-0 px-6 pb-5 pt-2">
      <div className="relative mx-auto max-w-[920px]">
        {suggest && options.length > 0 && (
          <div className="pop absolute bottom-[calc(100%+4px)] z-20 w-80 rounded-xl border border-line bg-panel p-1 shadow-float" role="listbox">
            {options.map((o, i) => (
              <button key={o.name} role="option" aria-selected={i === suggest.idx} onMouseDown={(e) => { e.preventDefault(); complete(o.name); }}
                className={cn("flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left", i === suggest.idx && "bg-accent-soft")}>
                {o.agent ? <Avatar name={o.name} agent={o.agent} size={24} /> : <span className="flex size-6 items-center justify-center rounded-md bg-sunken text-[11px] font-semibold">@</span>}
                <span className="font-medium">@{o.name}</span><span className="ml-auto text-[12px] text-ink-3">{o.hint}</span>
              </button>
            ))}
          </div>
        )}
        <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); addFiles([...e.dataTransfer.files]); }}
          className={cn("rounded-2xl border bg-panel shadow-sm transition-colors focus-within:border-accent focus-within:ring-3 focus-within:ring-accent/12", drag ? "border-accent bg-accent-soft" : "border-line")}>
          {(recipients.length > 0 || replyTo) && (
            <div className="flex flex-wrap items-center gap-1.5 px-3.5 pt-2.5 text-[12.5px] text-ink-3">
              {replyTo && (
                <span className="inline-flex max-w-72 items-center gap-1 rounded-full bg-sunken py-0.5 pl-2 pr-1 text-ink-2">
                  <CornerUpLeft size={12} /><span className="truncate">{displayName(replyTo.from)} : {replyTo.text.slice(0, 50)}</span>
                  <button onClick={onClearReply} aria-label="Annuler la réponse" className="rounded-full p-0.5 hover:bg-line"><X size={12} /></button>
                </span>
              )}
              {recipients.length > 0 && <span>à</span>}
              {recipients.map((r) => (
                <span key={r} className="inline-flex items-center gap-1 rounded-full py-0.5 pl-2 pr-1 font-medium" style={{ background: `color-mix(in oklch, ${tint(r)} 14%, transparent)`, color: tint(r) }}>
                  @{r}{picked.includes(r) && <button onClick={() => setPicked((p) => p.filter((x) => x !== r))} aria-label={`Retirer ${r}`} className="rounded-full p-0.5 hover:bg-black/10"><X size={11} /></button>}
                </span>
              ))}
            </div>
          )}
          {files.length > 0 && (
            <div className="flex flex-wrap gap-2 px-3.5 pt-2.5">
              {files.map((f) => (
                <div key={f.id} className={cn("relative overflow-hidden rounded-lg border border-line bg-sunken", !f.path && "opacity-60")}>
                  {f.preview ? <img src={f.preview} alt="" className="block h-16 max-w-36 object-cover" /> : <span className="block px-3 py-5 text-[12px]">{f.name}</span>}
                  {!f.path && <Loader2 size={16} className="absolute inset-0 m-auto animate-spin text-ink" />}
                  <button onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))} aria-label="Retirer la pièce jointe"
                    className="absolute right-1 top-1 rounded-full bg-black/60 p-0.5 text-white"><X size={12} /></button>
                </div>
              ))}
            </div>
          )}
          <div className="flex items-end gap-1.5 p-2">
            <label className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-ink-3 hover:bg-sunken hover:text-ink" title="Joindre une capture ou un fichier (ou colle avec Ctrl+V)">
              <Paperclip size={17} />
              <input type="file" multiple hidden accept="image/*,.pdf,.txt,.log,.json,.md,.csv" onChange={(e) => { addFiles([...(e.target.files || [])]); e.target.value = ""; }} />
            </label>
            <textarea ref={ta} rows={1} value={text} onChange={(e) => onInput(e.target.value)}
              onPaste={(e) => { const fl = [...e.clipboardData.files]; if (fl.length) { e.preventDefault(); addFiles(fl); } }}
              onBlur={() => setTimeout(() => setSuggest(null), 120)}
              onKeyDown={(e) => {
                if (suggest && options.length) {
                  if (e.key === "ArrowDown") { e.preventDefault(); return setSuggest({ ...suggest, idx: (suggest.idx + 1) % options.length }); }
                  if (e.key === "ArrowUp") { e.preventDefault(); return setSuggest({ ...suggest, idx: (suggest.idx - 1 + options.length) % options.length }); }
                  if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); return complete(options[suggest.idx].name); }
                  if (e.key === "Escape") return setSuggest(null);
                }
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
              }}
              placeholder={crew.length ? "Écris à l'équipe : @ pour mentionner, Ctrl+V pour coller une capture" : "Lance un agent dans l'onglet Équipe pour commencer"}
              className="max-h-[260px] min-h-8 flex-1 resize-none bg-transparent px-1 py-1.5 text-[14px] leading-relaxed outline-none placeholder:text-ink-3" aria-label="Message" />
            <button onClick={send} disabled={sending || (!text.trim() && !files.length)} aria-label="Envoyer (Entrée)"
              className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-ink transition hover:brightness-110 disabled:bg-sunken disabled:text-ink-3">
              {sending ? <Loader2 size={16} className="animate-spin" /> : <ArrowUp size={17} />}
            </button>
          </div>
        </div>
        <div className="mt-1.5 min-h-[18px] px-1 text-[12px] text-ink-3">
          {notIdle.length
            ? notIdle.map((a) => `${a.name} : ${a.status === "busy" ? "au travail, il lira ton message dans sa tâche en cours" : a.status === "paused" ? "en pause, il redémarre pour te lire" : STATUS[a.status].label.toLowerCase()}`).join(" · ")
            : "Entrée pour envoyer · Maj+Entrée pour une nouvelle ligne"}
        </div>
      </div>
    </div>
  );
}
