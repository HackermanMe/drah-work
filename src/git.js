// Modifications d'une tâche : une photo du dossier (fichiers suivis et nouveaux) prise à son début, comparée à maintenant.
// Tout est écrit dans ~/.agent-bridge : l'index, les objets et l'historique du dépôt de l'utilisateur ne sont jamais touchés.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const DIR = path.join(process.env.BRIDGE_DIR || path.join(os.homedir(), ".agent-bridge"), "snapshots");
const OBJECTS = path.join(DIR, "objects");
const EMPTY = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"; // arbre vide de git : dépôt sans aucun commit
// Secrets : jamais copiés ni montrés à un relecteur, même s'ils ne sont pas ignorés par git.
const SECRETS = [".env", ".env.local", ".env.*.local", "*.pem", "*.key", "id_rsa", "id_ed25519"].map((g) => `:(exclude,glob)**/${g}`);

const git = (cwd, args, env = {}) => {
  const r = spawnSync("git", ["-c", "core.quotepath=off", "-c", "core.safecrlf=false", ...args], { cwd, env: { ...process.env, ...env }, encoding: "utf8", timeout: 15_000, maxBuffer: 64e6, windowsHide: true });
  return r.status === 0 ? r.stdout : null;
};

function repo(cwd) {
  const out = git(cwd, ["rev-parse", "--git-path", "index", "--git-path", "objects"]);
  if (!out || git(cwd, ["check-ignore", "-q", "."]) !== null) return null; // hors dépôt, ou dossier ignoré par le dépôt parent
  const [index, objects] = out.trim().split(/\r?\n/).map((p) => path.resolve(cwd, p));
  return { index, env: { GIT_OBJECT_DIRECTORY: OBJECTS, GIT_ALTERNATE_OBJECT_DIRECTORIES: objects } };
}

// Identifiant de l'état actuel du dossier, ou null s'il n'est pas suivi par git.
export function snapshot(cwd, r = cwd && fs.existsSync(cwd) ? repo(cwd) : null) {
  if (!r) return null;
  fs.mkdirSync(OBJECTS, { recursive: true });
  const index = path.join(DIR, `${process.pid}-${Math.random().toString(36).slice(2)}.index`);
  try {
    if (fs.existsSync(r.index)) fs.copyFileSync(r.index, index); // dates déjà connues : seuls les fichiers modifiés sont relus
    const env = { ...r.env, GIT_INDEX_FILE: index };
    if (git(cwd, ["add", "-A", "--", ".", ...SECRETS], env) === null) return null;
    return git(cwd, ["write-tree"], env)?.trim() || null;
  } finally { fs.rmSync(index, { force: true }); fs.rmSync(`${index}.lock`, { force: true }); }
}

const known = (cwd, env, tree) => !!tree && git(cwd, ["cat-file", "-e", `${tree}^{tree}`], env) !== null;
const MAX_FILE = 200_000;
const GENERATED = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|composer\.lock|go\.sum|dist\/.*|.*\.min\.(js|css)|.*\.(map|snap))$/;

// Différences entre deux photos, fichier par fichier. Sans photo de départ (ou trop ancienne) : ce qui n'est pas commité.
export function diff(cwd, from, to) {
  const r = repo(cwd);
  if (!r) return null;
  const b = known(cwd, r.env, to) ? to : snapshot(cwd, r);
  if (!b) return null;
  const compare = (a) => git(cwd, ["-c", "diff.noprefix=false", "-c", "diff.mnemonicPrefix=false", "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--relative", "-M", a, b, "--", ".", ...SECRETS], r.env);
  let since = "task", out = from ? compare(from) : null; // null : pas de photo de départ, ou effacée depuis
  if (out === null) { since = "commit"; out = compare(git(cwd, ["rev-parse", "-q", "--verify", "HEAD^{tree}"])?.trim() || EMPTY); }
  if (out === null) return null;
  const files = out.split(/^(?=diff --git )/m).filter(Boolean).map((part) => {
    const at = part.indexOf("\n@@"), head = at < 0 ? part : part.slice(0, at), body = at < 0 ? "" : part.slice(at + 1);
    const name = (re) => head.match(re)?.[1].replace(/\t$/, "");
    const plus = name(/^\+\+\+ b\/(.+)$/m), minus = name(/^--- a\/(.+)$/m), both = head.match(/^diff --git a\/(.+) b\/\1$/m)?.[1];
    const file = name(/^rename to (.+)$/m) || plus || minus || both || "?", old = name(/^rename from (.+)$/m);
    const count = (c) => body.split("\n").filter((l) => l[0] === c).length;
    return { path: file, ...(old ? { old } : {}), status: /^new file/m.test(head) ? "added" : /^deleted file/m.test(head) ? "deleted" : old ? "renamed" : "modified",
      add: count("+"), del: count("-"), ...(/^Binary files/m.test(head) ? { binary: true } : {}), ...(GENERATED.test(file) ? { generated: true } : {}), ...(body.length > MAX_FILE ? { cut: true } : {}), patch: body.slice(0, MAX_FILE) };
  });
  return { since, tree: b, files };
}

export const tally = (files) => ({ files: files.length, add: files.reduce((n, f) => n + f.add, 0), del: files.reduce((n, f) => n + f.del, 0) });

// Photos de plus de 30 jours : git rafraîchit la date de celles qui servent encore.
export function prune(now = Date.now()) {
  let dirs = [];
  try { dirs = fs.readdirSync(OBJECTS).filter((d) => /^[0-9a-f]{2}$/.test(d)); } catch { return; }
  for (const d of dirs) for (const f of fs.readdirSync(path.join(OBJECTS, d))) {
    const p = path.join(OBJECTS, d, f);
    try { if (now - fs.statSync(p).mtimeMs > 30 * 864e5) fs.rmSync(p, { force: true }); } catch { /* en cours d'écriture */ }
  }
}
