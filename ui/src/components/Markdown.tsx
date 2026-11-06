// Rendu markdown des messages et des notes : GFM (tableaux, listes de tâches), code coloré, @mentions mises en valeur.
import { memo, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { tint } from "../lib/util";

function withMentions(children: ReactNode, names: Set<string>): ReactNode {
  if (typeof children === "string") {
    const parts = children.split(/(@[a-z0-9][a-z0-9-]*)/gi);
    if (parts.length === 1) return children;
    return parts.map((p, i) => {
      const n = p.startsWith("@") ? p.slice(1).toLowerCase() : "";
      if (n && (names.has(n) || ["all", "tous", "user"].includes(n)))
        return <span key={i} className="rounded px-0.5 font-medium" style={{ color: ["user", "all", "tous"].includes(n) ? "var(--accent)" : tint(n) }}>{p}</span>;
      return p;
    });
  }
  if (Array.isArray(children)) return children.map((c, i) => <span key={i}>{withMentions(c, names)}</span>);
  return children;
}

export const Markdown = memo(function Markdown({ text, names, className = "" }: { text: string; names?: Set<string>; className?: string }) {
  const known = names ?? new Set<string>();
  return (
    <div className={`md ${className}`}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeHighlight, { detect: true }]]}
        components={{
          p: ({ children }) => <p>{withMentions(children, known)}</p>,
          li: ({ children, className: c }) => <li className={c}>{withMentions(children, known)}</li>,
          a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
        }}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
