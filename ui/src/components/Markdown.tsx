// Mise en forme d'un message ou d'un accord : listes, tableaux, code coloré ; mentions à la couleur de chacun, tâches par leur titre, chemins qui s'ouvrent dans VS Code.
import { createContext, memo, useContext, useMemo, useRef, type ComponentProps, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { Copy } from "lucide-react";
import { useStore, type Agent } from "@/lib/api";
import { ui } from "@/lib/ui";
import { displayName, hueOf, named, tagged } from "@/lib/util";
import { IconAction, copy } from "./shared";
import { tr } from "@/lib/i18n";

interface Node { type: string; value?: string; children?: Node[]; data?: object }
const TEAM = new Set(["all", "tous", "user"]);

// Un retour à la ligne se voit, comme dans une messagerie ; @nom prend la couleur de la personne et le nom que l'utilisateur lui a donné.
const chatText = (crew: Agent[]) => () => (tree: Node) => {
  const walk = (n: Node) => {
    n.children = n.children?.flatMap((c): Node[] => {
      if (c.type !== "text") { walk(c); return [c]; }
      return c.value!.split(/(\n|(?<![\p{L}\p{N}_@])@[\p{L}\p{N}][\p{L}\p{N}-]*|#\d{5,8}\b(?: « [^»]+ »)?)/giu).filter(Boolean).map((v): Node => {
        if (v === "\n") return { type: "break" };
        if (/^#\d{5}/.test(v)) return { type: "task", data: { hName: "a", hProperties: { href: `#tache-${parseInt(v.slice(1), 10)}` } }, children: [{ type: "text", value: v }] };
        const said = v[0] === "@" ? v.slice(1).toLowerCase() : "", name = TEAM.has(said) ? said : said && tagged(said, crew);
        if (!name) return { type: "text", value: v };
        return { type: "mention", data: { hName: "span", hProperties: { className: "who font-medium", style: `--who-h:${name === "all" || name === "tous" ? "var(--h)" : hueOf(name)}` } }, children: [{ type: "text", value: name === "all" || name === "tous" ? v : `@${displayName(name)}` }] };
      });
    });
  };
  walk(tree);
};

// Dossier de l'auteur, pour ouvrir « src/api.ts:42 » au bon endroit. Vide : agent d'une autre machine.
const Base = createContext("");
const PATH = /^(?!https?:)([\w@.()[\]\\/-]*[\w)\]]\.[a-z][a-z0-9]{0,6})(?::(\d+))?(?:[:-]\d+)?$/i;
function Code({ children, className, node: _, ...p }: ComponentProps<"code"> & { node?: unknown }) {
  const cwd = useContext(Base), text = typeof children === "string" ? children : "", m = !className && cwd ? PATH.exec(text) : null;
  if (!m || !/[\\/]/.test(m[1])) return <code className={className} {...p}>{children}</code>;
  const full = /^([a-z]:)?[\\/]/i.test(m[1]) ? m[1] : `${cwd}/${m[1]}`;
  return <a href={`vscode://file/${encodeURI(full.replace(/\\/g, "/").replace(/^\//, ""))}${m[2] ? `:${m[2]}` : ""}`} title={tr("Open in VS Code")} className="no-underline"><code className="hover:underline">{text}</code></a>;
}
function Pre({ children }: ComponentProps<"pre">) {
  const ref = useRef<HTMLPreElement>(null);
  return <div className="group/code relative"><pre ref={ref}>{children}</pre><IconAction label={tr("Copy the code")} className="absolute top-1 right-1 size-7 bg-muted text-muted-foreground opacity-0 group-hover/code:opacity-100 focus-visible:opacity-100" onClick={() => copy(ref.current?.textContent ?? "", tr("Code copied."))}><Copy /></IconAction></div>;
}
// « #2483889 » ne dit rien à personne : le titre de la tâche prend sa place, et s'ouvre d'un clic.
function TaskRef({ id, children }: { id: number; children: ReactNode }) {
  const title = useStore((s) => s.tasks.find((t) => t.id === id)?.title);
  return title ? <button type="button" onClick={() => ui.openTask(id)} className="text-left font-medium text-primary hover:underline">« {title} »</button> : <>{children}</>;
}
const paint = rehypeHighlight(), PAINT = [() => paint]; // le colorateur prépare 37 langages : une fois pour toutes, pas à chaque message
const COMPONENTS = { code: Code, pre: Pre, a: ({ href, children }: ComponentProps<"a">) => href?.startsWith("#tache-") ? <TaskRef id={Number(href.slice(7))}>{children}</TaskRef> : <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> };

export const Markdown = memo(function Markdown({ text, cwd = "", className = "" }: { text: string; cwd?: string; className?: string }) {
  const cast = useStore((s) => s.cast), plugins = useMemo(() => [remarkGfm, chatText([...cast.values()])], [cast]);
  return <Base.Provider value={cwd}><div className={`md ${className}`}><ReactMarkdown remarkPlugins={plugins} rehypePlugins={PAINT} components={COMPONENTS} urlTransform={(u) => (/^(https?:|mailto:|vscode:|#|\/)/i.test(u) ? u : "")}>{named(text, (t) => `#${t.id}`)}</ReactMarkdown></div></Base.Provider>;
});
