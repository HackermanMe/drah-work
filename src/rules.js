// Consignes de projet partagées entre outils : les consignes vivent dans AGENTS.md (Codex, Gemini),
// et CLAUDE.md se contente de l'importer (Claude Code ne lit que CLAUDE.md).
import fs from "node:fs";
import path from "node:path";
import { tr } from "./i18n.js";

const IMPORT = "@AGENTS.md\n";
const read = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };

export function shareRules(dir, write = false) {
  const claude = path.join(dir, "CLAUDE.md"), agents = path.join(dir, "AGENTS.md");
  const c = read(claude), a = read(agents);
  if (c === null && a === null) return { dir, status: "rien", note: tr("neither CLAUDE.md nor AGENTS.md") };
  if (a !== null && c?.trim() === "@AGENTS.md") return { dir, status: "ok", note: tr("already shared") };
  if (a !== null && c !== null) return { dir, status: "manuel", note: tr("CLAUDE.md and AGENTS.md each have their own content: merge them by hand") };
  if (a !== null) { if (write) fs.writeFileSync(claude, IMPORT); return { dir, status: "fait", note: tr("CLAUDE.md created: it imports AGENTS.md") }; }
  if (write) { fs.writeFileSync(agents, c); fs.writeFileSync(claude, IMPORT); }
  return { dir, status: "fait", note: tr("instructions moved to AGENTS.md, CLAUDE.md imports them") };
}
