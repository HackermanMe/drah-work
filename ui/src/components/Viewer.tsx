// Une image, un document, une page de code : tout s'ouvre ici, en grand, sans quitter la discussion.
import { useCallback, useEffect, useRef, useState, type PointerEvent as Point, type ReactNode } from "react";
import { cn } from "cn";
import { ChevronLeft, ChevronRight, Copy, Download, Loader2, Maximize, X, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { fileUrl } from "@/lib/api";
import { fileName } from "@/lib/util";
import { Markdown } from "./Markdown";
import { copy, IconAction } from "./shared";
import { tr } from "@/lib/i18n";

const has = (re: RegExp) => (f: string) => re.test(f);
export const isPicture = has(/\.(png|jpe?g|gif|webp|avif|svg)$/i), isVideo = has(/\.(mp4|webm|mov)$/i), isSound = has(/\.(weba|ogg|oga|opus|mp3|m4a|wav)$/i), isPdf = has(/\.pdf$/i), isPacked = has(/\.(zip|gz|tar|docx|xlsx|pptx|odt|ods)$/i);
const LONG = 400_000, ROWS = 500, BIG = 8;
const dark = "text-white/85 hover:bg-white/15 hover:text-white";

export function Viewer({ files, at, onAt }: { files: string[]; at: number | null; onAt: (i: number | null) => void }) {
  const f = at === null ? null : files[at], many = files.length > 1, step = useCallback((d: number) => at !== null && onAt((at + d + files.length) % files.length), [at, files.length, onAt]);
  const [zoom, setZoom] = useState<Zoom | null>(null), [text, setText] = useState<string | null>(null);
  useEffect(() => { setZoom(null); setText(null); }, [f]);
  useEffect(() => {
    if (!f) return;
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("audio,video,input")) return;
      const go = ({ ArrowRight: () => many && step(1), ArrowLeft: () => many && step(-1), "+": () => zoom?.by(1.25), "=": () => zoom?.by(1.25), "-": () => zoom?.by(0.8), "0": () => zoom?.fit() } as Record<string, () => unknown>)[e.key];
      if (go) { e.preventDefault(); go(); }
    };
    addEventListener("keydown", h);
    return () => removeEventListener("keydown", h);
  }, [f, many, step, zoom]);
  const nav = cn("absolute top-1/2 size-11 -translate-y-1/2 rounded-full bg-black/55 max-sm:hidden", dark);
  return (
    <Dialog open={!!f} onOpenChange={(v) => !v && onAt(null)}>
      <DialogContent showCloseButton={false} className="flex h-dvh w-screen max-w-none flex-col gap-0 rounded-none border-0 bg-neutral-950 p-0 text-white ring-0 sm:max-w-none">
        {f && <>
          <header className="flex shrink-0 items-center gap-1 px-3 py-2 sm:px-4">
            <div className="min-w-0 flex-1"><DialogTitle className="truncate text-[14px] font-medium">{fileName(f)}</DialogTitle>{many && <p className="text-[12px] text-white/65 tabular-nums">{tr("{0} of {1}", at! + 1, files.length)}</p>}<DialogDescription className="sr-only">{tr("File shown in full size")}</DialogDescription></div>
            {zoom && <div className="flex items-center"><IconAction label={tr("Zoom out")} keys="-" className={dark} onClick={() => zoom.by(0.8)}><ZoomOut /></IconAction><button type="button" onClick={zoom.real} aria-label={tr("Real size")} className="min-w-12 rounded-md py-1 text-center text-[12.5px] tabular-nums text-white/85 hover:bg-white/15 max-sm:hidden">{Math.round(zoom.now * 100)} %</button><IconAction label={tr("Zoom in")} keys="+" className={dark} onClick={() => zoom.by(1.25)}><ZoomIn /></IconAction><IconAction label={tr("See it whole")} keys="0" className={dark} onClick={zoom.fit}><Maximize /></IconAction></div>}
            {text !== null && <IconAction label={tr("Copy the text")} className={dark} onClick={() => copy(text, tr("Text copied."))}><Copy /></IconAction>}
            <IconAction label={tr("Save")} className={dark} asChild><a href={fileUrl(f)} download={fileName(f)}><Download /></a></IconAction>
            <IconAction label={tr("Close")} keys="Esc" className={dark} onClick={() => onAt(null)}><X /></IconAction>
          </header>
          <div className="relative min-h-0 flex-1">
            {isPicture(f) ? <Picture key={f} f={f} onZoom={setZoom} onSwipe={many ? step : undefined} />
              : isVideo(f) ? <Center><video key={f} src={fileUrl(f)} controls autoPlay className="max-h-full max-w-full" /></Center>
              : isSound(f) ? <Center><audio key={f} src={fileUrl(f)} controls className="w-96 max-w-full" /></Center>
              : isPdf(f) && navigator.pdfViewerEnabled !== false ? <iframe key={f} src={`${fileUrl(f)}#view=FitH`} title={fileName(f)} className="size-full border-0 bg-white" />
              : isPdf(f) || isPacked(f) ? <Center><Alone f={f} /></Center> : <Words key={f} f={f} onText={setText} />}
            {many && <><IconAction label={tr("Previous")} className={cn(nav, "left-3")} onClick={() => step(-1)}><ChevronLeft /></IconAction><IconAction label={tr("Next")} className={cn(nav, "right-3")} onClick={() => step(1)}><ChevronRight /></IconAction></>}
          </div>
          {many && <ul className="flex shrink-0 justify-start gap-1.5 overflow-x-auto px-3 py-2.5 sm:justify-center">{files.map((x, i) => <li key={x} className="shrink-0"><button type="button" onClick={() => onAt(i)} aria-label={fileName(x)} aria-current={i === at} className={cn("grid h-12 w-16 place-items-center overflow-hidden rounded-md bg-white/10 px-1 opacity-60 hover:opacity-100", i === at && "opacity-100 ring-2 ring-white")}>{isPicture(x) ? <img src={fileUrl(x)} alt="" className="size-full object-cover object-top" /> : <span className="max-w-full truncate text-[11px] uppercase">{x.split(".").pop()}</span>}</button></li>)}</ul>}
        </>}
      </DialogContent>
    </Dialog>
  );
}

const Center = ({ children }: { children: ReactNode }) => <div className="grid size-full place-items-center p-4">{children}</div>;
const Alone = ({ f }: { f: string }) => <div className="grid max-w-sm justify-items-center gap-3 text-center"><p className="text-pretty text-white/80">{tr("This kind of file can't be shown here. Save it to open it with its own application.")}</p><Button asChild variant="secondary"><a href={fileUrl(f)} download={fileName(f)}><Download />{tr("Save")}</a></Button></div>;

// ---------- Image : molette, pincement, glisser, double clic ----------
interface Zoom { now: number; by: (k: number) => void; fit: () => void; real: () => void }
function Picture({ f, onZoom, onSwipe }: { f: string; onZoom: (z: Zoom | null) => void; onSwipe?: (d: number) => void }) {
  const box = useRef<HTMLDivElement>(null), size = useRef({ w: 0, h: 0 }), [v, setV] = useState({ s: 0, x: 0, y: 0 }), [bad, setBad] = useState(false), held = useRef(new Map<number, { x: number; y: number }>()), from = useRef({ x: 0, y: 0, moved: false });
  // Entière à l'écran, jamais agrandie de force. Une très longue page se lit en largeur, depuis le haut : entière, elle serait illisible.
  const home = useCallback(() => {
    const b = box.current, { w, h } = size.current; if (!b || !w) return { s: 0, x: 0, y: 0 };
    const cw = b.clientWidth - 24, ch = b.clientHeight - 8, long = h / w > 2.6 && h > ch, s = long ? Math.min(1, cw / w, Math.max(0.5, ch / h)) : Math.min(1, cw / w, ch / h);
    return { s, x: 0, y: long ? Math.max(0, (h * s - ch) / 2) : 0 };
  }, []);
  // L'image reste attrapable : on ne la perd jamais hors de l'écran.
  const keep = (n: { s: number; x: number; y: number }) => { const b = box.current!, mx = Math.max(0, (size.current.w * n.s - b.clientWidth) / 2 + 12), my = Math.max(0, (size.current.h * n.s - b.clientHeight) / 2 + 12); return { s: n.s, x: Math.min(mx, Math.max(-mx, n.x)), y: Math.min(my, Math.max(-my, n.y)) }; };
  const at = useCallback((k: number, px = 0, py = 0) => setV((o) => { const s = Math.min(BIG, Math.max(Math.min(home().s, 1) * 0.5, o.s * k)), r = s / o.s; return keep({ s, x: px - (px - o.x) * r, y: py - (py - o.y) * r }); }), [home]);
  const whole = useCallback(() => setV(home()), [home]), real = useCallback(() => setV((o) => keep({ ...o, s: 1 })), []);
  useEffect(() => { onZoom(v.s ? { now: v.s, by: (k) => at(k), fit: whole, real } : null); }, [v.s, at, whole, real, onZoom]);
  const mid = (e: { clientX: number; clientY: number }) => { const r = box.current!.getBoundingClientRect(); return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2] as const; };
  useEffect(() => {
    const b = box.current!, wheel = (e: WheelEvent) => { e.preventDefault(); if (e.ctrlKey || !e.shiftKey) at(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), ...mid(e)); else setV((o) => keep({ ...o, x: o.x - e.deltaY })); };
    b.addEventListener("wheel", wheel, { passive: false });
    const o = new ResizeObserver(() => size.current.w && whole()); o.observe(b);
    return () => { b.removeEventListener("wheel", wheel); o.disconnect(); };
  }, [at, whole]);
  const down = (e: Point) => { e.currentTarget.setPointerCapture(e.pointerId); held.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (held.current.size === 1) from.current = { x: e.clientX, y: e.clientY, moved: false }; };
  const move = (e: Point) => {
    const p = held.current.get(e.pointerId); if (!p) return;
    const now = { x: e.clientX, y: e.clientY }, other = [...held.current].find(([id]) => id !== e.pointerId)?.[1];
    if (other) { const gap = (a: { x: number; y: number }) => Math.hypot(a.x - other.x, a.y - other.y); at(gap(now) / Math.max(1, gap(p)), ...mid({ clientX: (now.x + other.x) / 2, clientY: (now.y + other.y) / 2 })); from.current.moved = true; }
    else setV((o) => keep({ ...o, x: o.x + now.x - p.x, y: o.y + now.y - p.y }));
    held.current.set(e.pointerId, now);
  };
  const up = (e: Point) => { const one = held.current.size === 1, dx = e.clientX - from.current.x; held.current.delete(e.pointerId); if (one && onSwipe && !from.current.moved && e.pointerType === "touch" && v.s <= home().s * 1.02 && Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(e.clientY - from.current.y)) onSwipe(dx < 0 ? 1 : -1); };
  if (bad) return <Center><p className="text-white/80">{tr("This image can't be displayed.")}</p></Center>;
  return (
    <div ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={(e) => held.current.delete(e.pointerId)} onDoubleClick={(e) => { const h = home().s; if (v.s > h * 1.02) whole(); else at((h < 0.95 ? 1 : 2) / v.s, ...mid(e)); }} className="relative size-full cursor-grab touch-none overflow-hidden select-none active:cursor-grabbing">
      {!v.s && <Loader2 className="absolute inset-0 m-auto animate-spin text-white/70" />}
      <img src={fileUrl(f)} alt={fileName(f)} draggable={false} onError={() => setBad(true)} onLoad={(e) => { const i = e.currentTarget; size.current = { w: i.naturalWidth || 800, h: i.naturalHeight || 600 }; whole(); }} style={v.s ? { width: size.current.w, height: size.current.h, marginLeft: -size.current.w / 2, marginTop: -size.current.h / 2, transform: `translate(${v.x}px, ${v.y}px) scale(${v.s})` } : { opacity: 0 }} className="absolute top-1/2 left-1/2 max-w-none bg-white/5" />
    </div>
  );
}

// ---------- Texte : lu comme un document quand c'en est un, comme du code sinon ----------
const cells = (l: string, sep: string) => { const out = [""]; let q = false; for (let i = 0; i < l.length; i++) { const c = l[i]; if (c === '"') { if (q && l[i + 1] === '"') { out[out.length - 1] += c; i++; } else q = !q; } else if (c === sep && !q) out.push(""); else out[out.length - 1] += c; } return out; };
function Words({ f, onText }: { f: string; onText: (t: string) => void }) {
  const [t, setT] = useState<string | null>(null), [bad, setBad] = useState(false);
  useEffect(() => { let on = true; fetch(fileUrl(f)).then((r) => { if (!r.ok) throw 0; return r.text(); }).then((x) => { if (on) { setT(x); onText(x); } }).catch(() => on && setBad(true)); return () => { on = false; }; }, [f, onText]);
  if (bad) return <Center><p className="text-white/80">{tr("This file can't be read.")}</p></Center>;
  if (t === null) return <Center><Loader2 className="animate-spin text-white/70" /></Center>;
  const shown = t.slice(0, LONG), paper = "mx-auto h-full overflow-auto bg-card text-card-foreground sm:rounded-t-xl";
  const cut = t.length > LONG && <p className="border-t px-6 py-3 text-[13px] text-muted-foreground">{tr("Only the beginning is shown. Save the file for the rest.")}</p>;
  if (/\.mdx?$/i.test(f)) return <div tabIndex={0} className={cn(paper, "max-w-3xl px-6 py-6 sm:px-10")}><Markdown text={shown} />{cut}</div>;
  if (/\.(csv|tsv)$/i.test(f)) {
    const l = shown.split(/\r?\n/).filter(Boolean), sep = /\.tsv$/i.test(f) ? "\t" : (l[0]?.split(";").length ?? 0) > (l[0]?.split(",").length ?? 0) ? ";" : ",", [head = [], ...rows] = l.slice(0, ROWS + 1).map((x) => cells(x, sep));
    return <div tabIndex={0} className={cn(paper, "max-w-6xl")}><table className="w-full text-[13px] tabular-nums"><thead className="sticky top-0 bg-card shadow-[0_1px_0_var(--border)]"><tr>{head.map((c, i) => <th key={i} className="px-3 py-2.5 text-left font-semibold whitespace-nowrap">{c}</th>)}</tr></thead><tbody className="divide-y">{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="max-w-96 px-3 py-2 align-top break-words">{c}</td>)}</tr>)}</tbody></table>{l.length > ROWS + 1 ? <p className="border-t px-6 py-3 text-[13px] text-muted-foreground">{tr("First {0} rows of {1}. Save the file for the rest.", ROWS, l.length - 1)}</p> : cut}</div>;
  }
  let body = shown; if (/\.json$/i.test(f) && t.length <= LONG && !t.includes("\n")) try { body = JSON.stringify(JSON.parse(t), null, 2); } catch { /* affiché tel quel */ }
  const n = body.split("\n").length;
  return <div tabIndex={0} className={cn(paper, "max-w-6xl")}><div className="flex min-w-fit font-mono text-[13px] leading-[1.6]"><pre aria-hidden className="sticky left-0 border-r bg-card px-3 py-4 text-right text-muted-foreground select-none">{Array.from({ length: n }, (_, i) => i + 1).join("\n")}</pre><pre className="px-4 py-4">{body}</pre></div>{cut}</div>;
}
