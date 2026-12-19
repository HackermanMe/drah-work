// Consignes de projet partagées entre moteurs : les consignes vivent dans AGENTS.md (Codex, Gemini),
// et CLAUDE.md se contente de l'importer (Claude Code ne lit que CLAUDE.md).
import fs from "node:fs";
import path from "node:path";

const IMPORT = "@AGENTS.md\n";
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };

export function shareRules(dir, write = false) {
  const claude = path.join(dir, "CLAUDE.md"), agents = path.join(dir, "AGENTS.md");
  const c = read(claude), a = read(agents);
  if (c === null && a === null) return { dir, status: "rien", note: "ni CLAUDE.md ni AGENTS.md" };
  if (a !== null && c?.trim() === "@AGENTS.md") return { dir, status: "ok", note: "déjà partagé" };
  if (a !== null && c !== null) return { dir, status: "manuel", note: "CLAUDE.md et AGENTS.md ont chacun leur contenu : à fusionner à la main" };
  if (a !== null) { if (write) fs.writeFileSync(claude, IMPORT); return { dir, status: "fait", note: "CLAUDE.md créé : il importe AGENTS.md" }; }
  if (write) { fs.writeFileSync(agents, c); fs.writeFileSync(claude, IMPORT); }
  return { dir, status: "fait", note: "consignes déplacées dans AGENTS.md, CLAUDE.md les importe" };
}
