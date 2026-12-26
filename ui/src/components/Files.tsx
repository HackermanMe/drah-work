// Fichiers de la discussion : images et vidéos affichées, sons à écouter, documents à ouvrir. Et ceux qu'on s'apprête à envoyer.
import { useCallback, useEffect, useState, type ClipboardEvent, type DragEvent } from "react";
import { cn } from "cn";
import { ChevronLeft, ChevronRight, Download, ExternalLink, FileArchive, FileCode, FileText, Loader2, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { actions, fileUrl } from "@/lib/api";
import { fileName } from "@/lib/util";
import { IconAction, toast } from "./shared";
import { tr } from "@/lib/i18n";

const has = (re: RegExp) => (f: string) => re.test(f);
export const isPicture = has(/\.(png|jpe?g|gif|webp|avif|svg)$/i), isVideo = has(/\.(mp4|webm|mov)$/i), isSound = has(/\.(weba|ogg|oga|mp3|m4a|wav)$/i);
const Icon = ({ f }: { f: string }) => { const I = /\.(zip|gz|tar)$/i.test(f) ? FileArchive : /\.(pdf|txt|md|docx|odt|log|csv|xlsx|ods)$/i.test(f) ? FileText : FileCode; return <I size={18} className="shrink-0 text-muted-foreground" />; };

export function Files({ files }: { files?: string[] }) {
  const [shown, setShown] = useState<number | null>(null);
  if (!files?.length) return null;
  const pictures = files.filter(isPicture);
  return (
    <div className="mt-1.5 grid gap-1.5 first:mt-0">
      {pictures.length > 0 && <div className={cn("grid gap-1.5", pictures.length > 1 && "grid-cols-2")}>{pictures.map((f, i) => (
        <button key={f} onClick={() => setShown(i)} aria-label={tr("Enlarge {0}", fileName(f))} className={cn("overflow-hidden rounded-[10px] border bg-muted", pictures.length === 1 && "w-fit max-w-[440px]")}>
          <img src={fileUrl(f)} alt={fileName(f)} loading="lazy" className={cn("block", pictures.length > 1 ? "h-36 w-full object-cover" : "max-h-80 max-w-full")} />
        </button>
      ))}</div>}
      {files.filter(isVideo).map((f) => <video key={f} src={fileUrl(f)} controls preload="metadata" className="max-h-80 w-full max-w-[440px] rounded-[10px] border bg-black" />)}
      {files.filter(isSound).map((f) => <audio key={f} src={fileUrl(f)} controls preload="metadata" className="h-10 w-72 max-w-full" />)}
      {files.filter((f) => !isPicture(f) && !isVideo(f) && !isSound(f)).map((f) => (
        <a key={f} href={fileUrl(f)} target="_blank" rel="noopener" className="flex w-fit max-w-full items-center gap-2.5 rounded-[10px] border bg-background/60 px-3 py-2 text-[13px] hover:bg-accent"><Icon f={f} /><span className="truncate font-medium">{fileName(f)}</span></a>
      ))}
      <Viewer files={pictures} at={shown} onAt={setShown} />
    </div>
  );
}

// Visionneuse : flèches du clavier pour passer d'une image à l'autre.
function Viewer({ files, at, onAt }: { files: string[]; at: number | null; onAt: (i: number | null) => void }) {
  const f = at === null ? null : files[at], step = useCallback((d: number) => at !== null && onAt((at + d + files.length) % files.length), [at, files.length, onAt]);
  useEffect(() => {
    if (at === null) return;
    const h = (e: KeyboardEvent) => { if (e.key === "ArrowRight") step(1); else if (e.key === "ArrowLeft") step(-1); };
    addEventListener("keydown", h);
    return () => removeEventListener("keydown", h);
  }, [at, step]);
  const nav = "absolute top-1/2 -translate-y-1/2 bg-popover/90 hover:bg-popover";
  return (
    <Dialog open={!!f} onOpenChange={(v) => !v && onAt(null)}>
      <DialogContent showCloseButton={false} className="flex max-h-[94dvh] w-auto max-w-[94vw] flex-col gap-2 p-2.5 sm:max-w-[94vw]">
        {f && <>
          <div className="flex items-center gap-1 pl-2"><DialogTitle className="min-w-0 flex-1 truncate text-[14px]">{fileName(f)}</DialogTitle><DialogDescription className="sr-only">{tr("Full-size image")}</DialogDescription>
            <IconAction label={tr("Open in a tab")} asChild><a href={fileUrl(f)} target="_blank" rel="noopener"><ExternalLink /></a></IconAction>
            <IconAction label={tr("Save")} asChild><a href={fileUrl(f)} download={fileName(f)}><Download /></a></IconAction><IconAction label={tr("Close")} onClick={() => onAt(null)}><X /></IconAction></div>
          <img src={fileUrl(f)} alt={fileName(f)} className="min-h-0 rounded-xl object-contain" />
          {files.length > 1 && <><IconAction label={tr("Previous image")} className={cn(nav, "left-4")} onClick={() => step(-1)}><ChevronLeft /></IconAction><IconAction label={tr("Next image")} className={cn(nav, "right-4")} onClick={() => step(1)}><ChevronRight /></IconAction></>}
        </>}
      </DialogContent>
    </Dialog>
  );
}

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
  if (!at.files.length) return null;
  return (
    <ul className={cn("flex flex-wrap gap-2", className)}>
      {at.files.map((f) => (
        <li key={f.id} className={cn("arrive relative overflow-hidden rounded-[10px] border bg-muted", !f.path && "opacity-60")}>
          {f.preview ? <img src={f.preview} alt={f.name} className="block h-16 max-w-36 object-cover" /> : <span className="flex max-w-56 items-center gap-2 py-2.5 pr-9 pl-3 text-[13px]"><Icon f={f.name} /><span className="truncate">{f.name}</span></span>}
          {!f.path && <Loader2 size={16} className="absolute inset-0 m-auto animate-spin" />}
          <button type="button" onClick={() => at.remove(f.id)} aria-label={tr("Remove {0}", f.name)} className="absolute top-1 right-1 rounded-full bg-black/65 p-1 text-white hover:bg-black"><X size={12} /></button>
        </li>
      ))}
    </ul>
  );
}
