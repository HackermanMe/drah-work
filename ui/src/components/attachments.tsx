// Pièces jointes : même comportement (choisir, coller, déposer) dans la discussion et pour un problème.
import { useCallback, useState, type ClipboardEvent, type DragEvent } from "react";
import { cn } from "cn";
import { Loader2, Paperclip, X } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { actions } from "@/lib/api";
import { toast } from "./shared";

type Pending = { id: number; name: string; preview: string | null; path: string | null };
let seq = 0;

export function useAttachments() {
  const [files, setFiles] = useState<Pending[]>([]);
  const [drag, setDrag] = useState(false);
  const remove = useCallback((id: number) => setFiles((x) => x.filter((y) => { if (y.id === id && y.preview) URL.revokeObjectURL(y.preview); return y.id !== id; })), []);
  const clear = useCallback(() => setFiles((x) => { x.forEach((y) => y.preview && URL.revokeObjectURL(y.preview)); return []; }), []);
  const add = async (list: File[]) => {
    for (const f of list) {
      if (f.size > 15 * 1024 * 1024) { toast(`${f.name} dépasse 15 Mo.`, "error"); continue; }
      const id = ++seq;
      setFiles((x) => [...x, { id, name: f.name || "capture.png", preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : null, path: null }]);
      try {
        const r = await actions.upload(f);
        setFiles((x) => x.map((y) => (y.id === id ? { ...y, path: r.path } : y)));
      } catch (e) { toast((e as Error).message, "error"); remove(id); }
    }
  };
  return {
    files, drag, add, remove, clear, uploading: files.some((f) => !f.path), paths: files.flatMap((f) => f.path ?? []),
    onPaste: (e: ClipboardEvent) => { const l = [...e.clipboardData.files]; if (l.length) { e.preventDefault(); add(l); } },
    dropZone: {
      onDragOver: (e: DragEvent) => { e.preventDefault(); setDrag(true); }, onDragLeave: () => setDrag(false),
      onDrop: (e: DragEvent) => { e.preventDefault(); setDrag(false); add([...e.dataTransfer.files]); },
    },
  };
}
type Attachments = ReturnType<typeof useAttachments>;

export const AttachButton = ({ at }: { at: Attachments }) => (
  <label className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "cursor-pointer text-muted-foreground focus-within:ring-2 focus-within:ring-ring")} title="Joindre un fichier, ou colle une capture avec Ctrl+V">
    <Paperclip /><span className="sr-only">Joindre un fichier</span>
    <input type="file" multiple className="sr-only" accept="image/*,.pdf,.txt,.log,.json,.md,.csv" onChange={(e) => { at.add([...(e.target.files || [])]); e.target.value = ""; }} />
  </label>
);

export function AttachmentStrip({ at, className }: { at: Attachments; className?: string }) {
  if (!at.files.length) return null;
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {at.files.map((f) => (
        <div key={f.id} className={cn("relative overflow-hidden rounded-md border bg-muted", !f.path && "opacity-60")}>
          {f.preview ? <img src={f.preview} alt={f.name} className="block h-16 max-w-36 object-cover" /> : <span className="block max-w-44 truncate py-5 pl-3 pr-8 text-[12.5px]">{f.name}</span>}
          {!f.path && <Loader2 size={16} className="absolute inset-0 m-auto animate-spin" />}
          <button type="button" onClick={() => at.remove(f.id)} aria-label={`Retirer ${f.name}`} className="absolute right-1 top-1 rounded-full bg-black/65 p-1 text-white hover:bg-black"><X size={12} /></button>
        </div>
      ))}
    </div>
  );
}
