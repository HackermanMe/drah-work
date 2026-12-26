// Le fil de la discussion : collé en bas, il remonte sans à-coup, dit ce que tu as manqué et se parcourt au clavier.
import { startTransition, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "cn";
import { ArrowDown, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getStore, loadOlder, useCrew, useStore, type Message } from "@/lib/api";
import { extraOf, type Talk } from "@/lib/talk";
import { dayOf, displayName, isMine, listOf, moodOf, store, stored } from "@/lib/util";
import { ui, useUi } from "@/lib/ui";
import { objects, type MoodId } from "@/office/rooms";
import { Dock } from "./Cards";
import { Composer } from "./Composer";
import { Face } from "./Face";
import { openMenuAt } from "./Menu";
import { EMOJIS, messageItems, react, taskFrom } from "./menus";
import { Draft, Row } from "./Row";
import { copy, IconAction, toast } from "./shared";
import { Welcome } from "./Welcome";
import { tr, trn, trx } from "@/lib/i18n";

const FIRST = 30, PAGE = 60; // les derniers messages tout de suite, la suite en remontant

// ---------- Fond : les objets de l'étage, à peine visibles ----------
const SCATTER: Record<MoodId, string[]> = { atelier: ["feuille", "tasse", "cactus", "livres", "plante"], serre: ["plante", "cactus", "bouilloire", "haute", "tasse"], nuit: ["lampe", "chat2", "tasse", "livres", "feuille"], littoral: ["plante", "tasse", "chat", "livres", "cactus"], chalet: ["bouilloire", "chat2", "livres", "tasse", "lampe"], station: ["robot", "lampe", "feuille", "cactus", "tasse"] };
const SPOTS = [[14, 12], [104, 28], [58, 82], [146, 104], [20, 142]];
const tiles = new Map<MoodId, string>();
function wallpaper(mood: MoodId) {
  let url = tiles.get(mood);
  if (!url) {
    const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true })!, all = objects();
    c.width = c.height = 192;
    x.imageSmoothingEnabled = false;
    x.filter = "grayscale(1)";
    SCATTER[mood].forEach((n, i) => { const s = all[n]; x.drawImage(s, SPOTS[i][0], SPOTS[i][1], s.width * 2, s.height * 2); });
    tiles.set(mood, (url = `url(${c.toDataURL()})`));
  }
  return url;
}

// ---------- Dernier message vu, par projet ----------
interface Mark { id: number; at: number; back: number } // `back` : quand on est revenu ; ce qui arrive ensuite arrive sous nos yeux
const readMark = (p: string | null): Mark => { const [id, at] = (stored(`seen.${p ?? ""}`) ?? "").split("|").map(Number); return { id: id || 0, at: at || 0, back: Date.now() }; };

// ---------- Recherche ----------
type Filter = "all" | "you" | "pins" | "files" | "votes";
const FILTERS: [Filter, string][] = [["all", tr("All")], ["you", tr("For you")], ["votes", tr("Decisions")], ["files", tr("Files")], ["pins", tr("Pinned")]];
const KEEP: Record<Filter, (m: Message, t: Talk) => boolean> = { all: () => true, you: (m) => m.to.includes("user"), votes: (m) => m.type === "vote" || m.type === "help", files: (m) => !!m.files?.length || !!m.voice, pins: (m, t) => extraOf(t, m.id).reactions.some((r) => r.emoji === "📌") };
const bare = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const joins = (m: Message, p?: Message) => !!p && p.from === m.from && p.type === m.type && p.by === m.by && !p.about && !m.about && m.type !== "vote" && m.type !== "help" && !m.reply_to && p.to.join() === m.to.join() && Date.parse(m.ts) - Date.parse(p.ts) < 180_000;
export const focusField = () => ui.write({});
let jumped = 0;

export function Thread() {
  const project = useStore((s) => s.project);
  return <ThreadOf key={project ?? ""} project={project} />;
}

function ThreadOf({ project }: { project: string | null }) {
  const talk = useStore((s) => s.talk), older = useStore((s) => s.older), ready = useStore((s) => s.ready), cast = useStore((s) => s.cast), questions = useStore((s) => s.hub?.questions), mood = useStore(() => moodOf(project));
  const searching = useUi((u) => u.search), jump = useUi((u) => u.jump);
  const box = useRef<HTMLDivElement>(null), top = useRef<HTMLDivElement>(null), since = useRef(0);
  const [count, setCount] = useState(FIRST), [away, setAway] = useState(false), [filter, setFilter] = useState<Filter>("all"), [q, setQ] = useState(""), [mark, setMark] = useState(() => readMark(project));

  const waits = useMemo(() => new Set(questions?.map((x) => x.id)), [questions]);
  const list = useMemo(() => {
    if (!searching) return talk.list;
    const needle = bare(q.trim());
    return talk.list.filter((m) => KEEP[filter](m, talk) && (!needle || bare(m.text).includes(needle)));
  }, [talk, searching, q, filter]);
  const from = Math.max(0, list.length - count), shown = from ? list.slice(from) : list, lastMine = useMemo(() => talk.list.findLast((m) => isMine(m) && !m.about)?.id, [talk]);
  const firstNew = searching || !mark.id ? undefined : shown.find((m) => m.id > mark.id && !isMine(m) && Date.parse(m.ts) < mark.back)?.id, lastId = talk.raw.at(-1)?.id ?? 0;

  // Tout ce qui est à l'écran est vu ; en revenant sur la fenêtre, le repère montre où reprendre.
  useEffect(() => {
    const see = () => { if (ready && !away && document.visibilityState === "visible" && lastId) store(`seen.${project ?? ""}`, `${lastId}|${Date.now()}`); };
    const back = () => { if (document.visibilityState === "visible") { setMark(readMark(project)); see(); } };
    see();
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [ready, away, lastId, project]);

  // On remonte : d'abord ce qui est déjà en mémoire, ensuite la page précédente.
  useEffect(() => {
    if (!top.current) return;
    const io = new IntersectionObserver(([e]) => { if (!e.isIntersecting) return; if (from > 0) startTransition(() => setCount((c) => c + PAGE)); else if (older && !searching) loadOlder().catch(() => {}); }, { root: box.current, rootMargin: "1800px 0px 0px" });
    io.observe(top.current);
    return () => io.disconnect();
  }, [from, older, searching, shown.length]);
  const find = useUi((u) => u.find);
  useEffect(() => { if (searching) { setQ(find); loadOlder(true).catch(() => {}); } else { setQ(""); setFilter("all"); } }, [searching, find]);

  useEffect(() => {
    if (!jump || jump.n === jumped || !ready) return;
    const i = talk.list.findIndex((m) => m.id === jump.id);
    if (i < 0 && older) { loadOlder(true).catch(() => {}); return; } // le fil se complète, puis on réessaie
    jumped = jump.n;
    if (i < 0) { toast(tr("This message is no longer in the thread."), "error"); return; }
    setCount((c) => Math.max(c, talk.list.length - i + 20));
    const go = (left: number) => requestAnimationFrame(() => { const el = document.getElementById(`m${jump.id}`); el?.scrollIntoView({ block: "center" }); if (left) return go(left - 1); el?.classList.add("flash"); setTimeout(() => el?.classList.remove("flash"), 1700); });
    go(3); // les lignes lointaines prennent leur vraie hauteur en approchant
  }, [jump, ready, talk, older]);

  const toEnd = () => { box.current!.scrollTo({ top: 0 }); setMark(readMark(project)); };
  const onScroll = () => { const far = box.current!.scrollTop < -140; if (far !== away) { if (far) since.current = lastId; setAway(far); } };
  const fresh = away ? talk.list.filter((m) => m.id > since.current && !isMine(m)).length : 0;

  // Au clavier : flèches pour choisir un message, une lettre pour agir dessus.
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const row = e.target as HTMLElement, id = Number(row.dataset?.row), m = id ? getStore().talk.byId.get(id) : undefined;
    if (!m || e.ctrlKey || e.metaKey || e.altKey) return;
    const rows = [...box.current!.querySelectorAll<HTMLElement>("[data-row]")], at = rows.indexOf(row);
    const act = ({ ArrowUp: () => rows[at - 1]?.focus(), ArrowDown: () => (rows[at + 1] ? rows[at + 1].focus() : focusField()), Escape: focusField, Enter: () => openMenuAt(row, messageItems(id)),
      r: () => ui.reply(m), e: () => openMenuAt(row, [{ emojis: EMOJIS, pick: (x) => react(id, x) }]), c: () => copy(m.text, tr("Message copied.")), t: () => taskFrom(m), p: () => react(id, "📌") } as Record<string, () => void>)[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (act) { e.preventDefault(); e.stopPropagation(); act(); }
  };

  let day = "";
  const rows: ReactNode[] = [];
  shown.forEach((m, i) => {
    const d = dayOf(m.ts), prev = d === day ? shown[i - 1] : undefined;
    if (d !== day) rows.push(<p key={`d${m.id}`} className="pt-5 pb-1 text-center text-[12.5px] font-medium text-muted-foreground [overflow-anchor:none] first-letter:uppercase">{(day = d)}</p>);
    if (m.id === firstNew) rows.push(<Missed key="new" mark={mark} />);
    rows.push(<Row key={m.id} m={m} x={extraOf(talk, m.id)} joined={joins(m, m.id === firstNew ? undefined : prev)} last={m.id === lastMine} waits={waits.has(m.id)} to={m.reply_to ? talk.byId.get(m.reply_to) : undefined} cast={cast} />);
  });
  const empty = ready && !talk.list.length, nobody = !useCrew().length && empty;
  return (
    <section aria-label={tr("Chat")} className="relative isolate flex min-h-0 flex-1 flex-col">
      <div aria-hidden="true" className="absolute inset-0 -z-10 opacity-[.055] dark:opacity-[.075]" style={{ backgroundImage: wallpaper(mood), imageRendering: "pixelated" }} />
      {searching && <SearchBar q={q} setQ={setQ} filter={filter} setFilter={setFilter} n={list.length} />}
      {empty ? <div className="flex min-h-0 flex-1 overflow-y-auto"><Welcome /></div> : (
        <div ref={box} onScroll={onScroll} onKeyDown={onKey} className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto px-3 sm:px-6" role="log" aria-label={tr("Messages")}>
          <div className="mx-auto w-full max-w-[820px] shrink-0 pb-3">
            <div ref={top} className="h-px [overflow-anchor:none]" />{/* jamais une ancre : le navigateur le suivrait, et la page sauterait à chaque ajout */}
            {rows}
            {ready && searching && !list.length && <p className="py-16 text-center text-muted-foreground">{q ? tr("Nothing matches “{0}”.", q) : tr("Nothing matches.")}</p>}
            {!searching && <Writing project={project} />}
          </div>
        </div>
      )}
      {!nobody && <div className="relative shrink-0 px-3 pb-3 sm:px-6 sm:pb-4">
        {away && <Button size="sm" variant="outline" className="float absolute -top-11 left-1/2 z-10 -translate-x-1/2 rounded-full border-transparent bg-popover px-3.5" onClick={toEnd}><ArrowDown />{fresh ? trn(fresh, "{0} new message", "{0} new messages") : tr("Latest messages")}</Button>}
        <div className="mx-auto max-w-[820px]"><Dock /><Composer /></div>
      </div>}
    </section>
  );
}

function SearchBar({ q, setQ, filter, setFilter, n }: { q: string; setQ: (v: string) => void; filter: Filter; setFilter: (f: Filter) => void; n: number }) {
  return (
    <div className="arrive flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b bg-card px-4 py-2 sm:px-6">
      <label className="flex h-8 min-w-48 flex-1 items-center gap-2 rounded-lg bg-muted px-2.5 focus-within:ring-2 focus-within:ring-ring"><Search size={15} className="text-muted-foreground" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && ui.search(false)} placeholder={tr("Search the chat")} aria-label={tr("Search the chat")} className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground" /></label>
      <div className="flex gap-1" role="group" aria-label={tr("Filter")}>{FILTERS.map(([id, label]) => <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)} className={cn("h-7 rounded-full px-2.5 text-[13px] text-muted-foreground hover:bg-muted", filter === id && "bg-mine font-medium text-foreground hover:bg-mine")}>{label}</button>)}</div>
      <span role="status" className="min-w-16 text-right text-[12.5px] text-muted-foreground">{n > 0 && trn(n, "{0} message", "{0} messages")}</span><IconAction label={tr("Close")} keys={tr("Esc")} onClick={() => ui.search(false)}><X /></IconAction>
    </div>
  );
}

// Reprise après une absence : l'essentiel, compté ici même, sans rien demander aux agents.
function Missed({ mark }: { mark: Mark }) {
  const talk = useStore((s) => s.talk), tasks = useStore((s) => s.tasks), notes = useStore((s) => s.notes), gone = Date.now() - mark.at > 20 * 60_000;
  const facts = useMemo(() => {
    if (!gone) return [];
    const after = (ts: string) => Date.parse(ts) > mark.at, out: { key: string; text: ReactNode; go: () => void }[] = [];
    for (const t of tasks.filter((x) => x.status === "done" && after(x.updated)).slice(-4)) out.push({ key: `t${t.id}`, text: trx("{0} finished {1}", displayName(t.assignee), <b className="font-medium">{t.title}</b>), go: () => ui.openTask(t.id) });
    for (const n of notes.filter((x) => after(x.updated)).slice(0, 3)) out.push({ key: `n${n.key}`, text: trx("The contract {0} is now v{1}", <b className="font-medium">{n.key}</b>, n.v), go: () => ui.openNote(n.key, n.v > 1 ? n.v - 1 : undefined) });
    for (const m of talk.raw.filter((x) => x.type === "verdict" && !x.advice && x.from === "bridge" && after(x.ts)).slice(-3)) { const v = talk.byId.get(m.on ?? 0); if (v) out.push({ key: `v${m.id}`, text: trx("The team chose {0}", <b className="font-medium">{v.options?.[m.choice ?? 0]?.label}</b>), go: () => ui.jump(v.id) }); }
    return out;
  }, [gone, mark.at, talk, tasks, notes]);
  return (
    <div className="py-3">
      <div className="flex items-center gap-3 text-[12.5px] font-medium text-primary"><span className="h-px flex-1 bg-primary/30" />{facts.length ? tr("While you were away") : tr("New messages")}<span className="h-px flex-1 bg-primary/30" /></div>
      {facts.length > 0 && <ul className="mx-auto mt-2 w-fit max-w-full rounded-2xl bg-card px-1.5 py-1.5 text-[13.5px] shadow-lift">{facts.map((f) => <li key={f.key}><button onClick={f.go} className="w-full rounded-lg px-2.5 py-1 text-left hover:bg-accent">{f.text}</button></li>)}</ul>}
    </div>
  );
}

// Bas du fil : les réponses qui s'écrivent, et qui écrit à qui.
function Writing({ project }: { project: string | null }) {
  const drafts = useStore((s) => s.drafts), agents = useStore((s) => s.hub?.agents);
  const here = agents?.filter((a) => (a.project || null) === project) ?? [], live = here.filter((a) => a.name in drafts), quiet = here.filter((a) => a.typing && !(a.name in drafts));
  return (
    <>
      {live.map((a) => <Draft key={a.name} name={a.name} text={drafts[a.name]} />)}
      {quiet.length > 0 && <p className="arrive flex items-center gap-2 pt-3 text-[13px] text-muted-foreground" aria-live="polite">{quiet.slice(0, 3).map((a) => <Face key={a.name} name={a.name} size={22} />)}{trn(quiet.length, "{1} is writing", "{1} are writing", listOf(quiet.map((a) => displayName(a.name))))}<span className="dots"><i /><i /><i /></span></p>}
    </>
  );
}

