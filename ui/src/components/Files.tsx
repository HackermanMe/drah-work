// Fichiers de la discussion : tout s'ouvre dans la visionneuse. Et ceux qu'on s'apprête à envoyer.
import { useCallback, useState, type ClipboardEvent, type DragEvent } from "react";
import { cn } from "cn";
import { FileArchive, FileCode, FileText, Loader2, X } from "lucide-react";
import { actions, fileUrl } from "@/lib/api";
import { fileName } from "@/lib/util";
import { toast } from "./shared";
import { isPacked, isPicture, isSound, isVideo, Viewer } from "./Viewer";
import { tr } from "@/lib/i18n";

const Icon = ({ f }: { f: string }) => { const I = /\.(zip|gz|tar)$/i.test(f) ? FileArchive : /\.(pdf|txt|md|docx|odt|log|csv|xlsx|ods)$/i.test(f) ? FileText : FileCode; return <I size={18} className="shrink-0 text-muted-foreground" />; };

const MOST = 4; // au-delà, le reste attend dans la visionneuse
export function Files({ files }: { files?: string[] }) {
  const [shown, setShown] = useState<number | null>(null);
  if (!files?.length) return null;
  const pictures = files.filter(isPicture), papers = files.filter((f) => !isPicture(f) && !isVideo(f) && !isSound(f)), all = [...pictures, ...papers], one = pictures.length === 1;
  return (
    <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)] gap-1.5 first:mt-0">
      {pictures.length > 0 && <div className={cn("grid gap-1.5", !one && "w-[min(440px,72vw)] max-w-full grid-cols-2")}>{pictures.slice(0, MOST).map((f, i) => { const more = i === MOST - 1 ? pictures.length - MOST : 0; return (
        <button key={f} onClick={() => setShown(i)} aria-label={more ? tr("See the {0} images", pictures.length) : tr("Enlarge {0}", fileName(f))} className={cn("relative cursor-zoom-in overflow-hidden rounded-[10px] border bg-muted", one ? "w-fit max-w-[440px]" : "aspect-[4/3]", pictures.length === 3 && i === 0 && "col-span-2 aspect-[2/1]")}>
          <img src={fileUrl(f)} alt={fileName(f)} loading="lazy" className={cn("block", one ? "max-h-96 max-w-full" : "size-full object-cover object-top")} />
          {more > 0 && <span className="absolute inset-0 grid place-items-center bg-black/60 text-[22px] font-semibold text-white">+{more}</span>}
        </button>
      ); })}</div>}
      {files.filter(isVideo).map((f) => <video key={f} src={fileUrl(f)} controls preload="metadata" className="max-h-96 w-full max-w-[440px] rounded-[10px] border bg-black" />)}
      {files.filter(isSound).map((f) => <audio key={f} src={fileUrl(f)} controls preload="metadata" className="h-10 w-72 max-w-full" />)}
      {papers.map((f) => (
        <button key={f} type="button" onClick={() => setShown(all.indexOf(f))} className="flex w-fit max-w-full items-center gap-2.5 rounded-[10px] border bg-background/60 px-3 py-2 text-left text-[13px] hover:bg-accent"><Icon f={f} /><span className="min-w-0"><span className="block truncate font-medium">{fileName(f)}</span><span className="block text-[12px] text-muted-foreground">{isPacked(f) ? tr("{0} file, to save", ext(f)) : tr("{0} file, click to read", ext(f))}</span></span></button>
      ))}
      <Viewer files={all} at={shown} onAt={setShown} />
    </div>
  );
}
const ext = (f: string) => (f.split(".").pop() || "").toUpperCase();

// ---------- Pièces jointes en préparation : choisir, coller ou déposer ----------
type Pending = { id: number; name: string; preview: string | null; path: string | null };
let seq = 0;
export function useAttachments() {
  const [files, setFiles] = useState<Pending[]>([]), [drag, setDrag] = useState(false);
  const drop = (l: Pending[]) => l.forEach((y) => y.preview && URL.revokeObjectURL(y.preview));
  const remove = useCallback((id: number) => setFiles((x) => { drop(x.filter((y) => y.id === id)); return x.filter((y) => y.id !== id); }), []);
  const add = async (list: File[]) => {
    for (const f of list) {
      if (f.size > 15 * 1024 * 1024) { toast(tr("{0} is over 15 MB.", f.name), "error"); continue; }
      const id = ++seq;
      setFiles((x) => [...x, { id, name: f.name || "capture.png", preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : null, path: null }]);
      try { const r = await actions.upload(f); setFiles((x) => x.map((y) => (y.id === id ? { ...y, path: r.path } : y))); } catch (e) { toast((e as Error).message, "error"); remove(id); }
    }
  };
  return {
    files, drag, add, remove, take: () => { setFiles((x) => { drop(x); return []; }); }, uploading: files.some((f) => !f.path), paths: files.flatMap((f) => f.path ?? []),
    onPaste: (e: ClipboardEvent) => { const l = [...e.clipboardData.files]; if (l.length) { e.preventDefault(); add(l); } },
    zone: {
      onDragOver: (e: DragEvent) => { if (!e.dataTransfer.types.includes("Files")) return; e.preventDefault(); setDrag(true); }, onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false); },
      onDrop: (e: DragEvent) => { setDrag(false); if (e.dataTransfer.files.length) { e.preventDefault(); add([...e.dataTransfer.files]); } },
    },
  };
}
export type Attachments = ReturnType<typeof useAttachments>;

export function AttachmentStrip({ at, className }: { at: Attachments; className?: string }) {
  const [shown, setShown] = useState<number | null>(null), ready = at.files.filter((f) => f.path && isPicture(f.path));
  if (!at.files.length) return null;
  return (
    <><ul className={cn("flex flex-wrap gap-2", className)}>
      {at.files.map((f) => (
        <li key={f.id} className={cn("arrive relative overflow-hidden rounded-[10px] border bg-muted", !f.path && "opacity-60")}>
          {f.preview ? <button type="button" disabled={!ready.includes(f)} onClick={() => setShown(ready.indexOf(f))} aria-label={tr("Enlarge {0}", f.name)} className="block cursor-zoom-in"><img src={f.preview} alt="" className="block h-16 max-w-36 object-cover object-top" /></button> : <span className="flex max-w-56 items-center gap-2 py-2.5 pr-9 pl-3 text-[13px]"><Icon f={f.name} /><span className="truncate">{f.name}</span></span>}
          {!f.path && <Loader2 size={16} className="absolute inset-0 m-auto animate-spin" />}
          <button type="button" onClick={() => at.remove(f.id)} aria-label={tr("Remove {0}", f.name)} className="absolute top-1 right-1 rounded-full bg-black/65 p-1 text-white hover:bg-black"><X size={12} /></button>
        </li>
      ))}
    </ul><Viewer files={ready.map((f) => f.path!)} at={shown} onAt={setShown} /></>
  );
}
