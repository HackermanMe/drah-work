// Modifications d'une tâche : une photo du dossier (fichiers suivis et nouveaux) prise à son début, comparée à maintenant.
// Tout est écrit dans ~/.drah-work : l'index, les objets et l'historique du dépôt de l'utilisateur ne sont jamais touchés.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { DIR as HOME, isCopy } from "./home.js";

const DIR = path.join(HOME, "snapshots");
export const OBJECTS = path.join(DIR, "objects");
const EMPTY = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"; // arbre vide de git : dépôt sans aucun commit
// Secrets : jamais copiés ni montrés à un relecteur, même s'ils ne sont pas ignorés par git.
export const SECRETS = [".env", ".env.local", ".env.*.local", "*.pem", "*.key", "id_rsa", "id_ed25519",
  ".agents/mcp_config.json", ".gemini/settings.json"].map((g) => `:(exclude,glob)**/${g}`); // et les réglages où Drah Work écrit le nom de l'agent

const run = (cwd, args, env = {}, more = {}) => spawnSync("git", ["-c", "core.quotepath=off", "-c", "core.safecrlf=false", ...args], { cwd, env: { ...process.env, ...env }, encoding: "utf8", timeout: 15_000, maxBuffer: 64e6, windowsHide: true, ...more });
export const git = (cwd, args, env = {}, timeout = 15_000, input) => { const r = run(cwd, args, env, { timeout, input }); return r.status === 0 ? r.stdout : null; };
export const treeOf = (cwd, commit = "HEAD") => git(cwd, ["rev-parse", "-q", "--verify", `${commit}^{tree}`])?.trim() || null;

// Une fin de tâche prend plusieurs photos à la suite : où git range ses fichiers ne se redemande pas à chaque fois (deux processus de moins par photo).
const repos = new Map(); // dossier → { at, r }, dix secondes. Un refus n'est jamais retenu : le dossier peut être suivi juste après.
function repo(cwd) {
  const k = repos.get(cwd);
  if (k && Date.now() - k.at < 10_000) return k.r;
  const r = locate(cwd);
  if (r) repos.set(cwd, { at: Date.now(), r }); else repos.delete(cwd);
  return r;
}
function locate(cwd) {
  const out = git(cwd, ["rev-parse", "--show-toplevel", "--show-prefix", "--git-path", "index", "--git-path", "objects"]);
  if (!out || git(cwd, ["check-ignore", "-q", "."]) !== null) return null; // hors dépôt, ou dossier ignoré par le dépôt parent
  const [top, sub, index, objects] = out.split(/\r?\n/);
  return { top: path.resolve(top), sub: sub.replace(/\/$/, ""), index: path.resolve(cwd, index), env: { GIT_OBJECT_DIRECTORY: OBJECTS, GIT_ALTERNATE_OBJECT_DIRECTORIES: path.resolve(cwd, objects) } };
}
// { top: la racine du dépôt, sub: ce dossier-ci dedans, vide si c'est la racine }, ou null.
export const placeOf = (cwd) => { const r = repo(cwd); return r && { top: r.top, sub: r.sub }; };
export const topOf = (cwd) => repo(cwd)?.top || null;
// Index à part, le temps d'un calcul : celui de l'utilisateur ne bouge pas.
const aside = (env, fn) => {
  const index = path.join(DIR, `${process.pid}-${Math.random().toString(36).slice(2)}.index`);
  try { return fn({ ...env, GIT_INDEX_FILE: index }, index); } finally { fs.rmSync(index, { force: true }); fs.rmSync(`${index}.lock`, { force: true }); }
};

// Un lien vers l'extérieur du dépôt, le plus souvent node_modules pour ne pas le réinstaller. Sous macOS et Linux, la règle « node_modules/ » ne l'ignore pas.
const away = (top, f) => { try { const p = path.join(top, f), to = path.relative(top, path.resolve(path.dirname(p), fs.readlinkSync(p))); return to.startsWith("..") || path.isAbsolute(to); } catch { return false; } };

// Identifiant de l'état actuel du dossier, ou null s'il n'est pas suivi par git. Une copie est toute à son agent : elle est prise en entier.
// Un nouveau lien vers l'extérieur n'est pas du travail : il n'y est pas, sauf s'il était déjà dans la photo de départ, had.
export function snapshot(cwd, had = null) {
  const r = cwd && fs.existsSync(cwd) ? repo(cwd) : null;
  if (!r) return null;
  fs.mkdirSync(OBJECTS, { recursive: true });
  return aside(r.env, (env, index) => {
    if (fs.existsSync(r.index)) { // dates déjà connues : seuls les fichiers modifiés sont relus
      const at = Math.floor(fs.statSync(r.index).mtimeMs) / 1000;
      fs.copyFileSync(r.index, index); fs.utimesSync(index, at, at); // à sa vraie date, sinon git manque un fichier réécrit dans la même seconde avec la même taille
    }
    const added = git(isCopy(r.top) ? r.top : cwd, ["add", "-A", "-v", "--", ".", ...SECRETS], env);
    if (added === null) return null;
    const links = [...added.matchAll(/^add '(.+)'\r?$/gm)].map((m) => m[1]).filter((f) => away(r.top, f) && !(had && git(r.top, ["cat-file", "-e", `${had}:${f}`], env) !== null));
    if (links.length && run(r.top, ["update-index", "--force-remove", "-z", "--stdin"], env, { input: `${links.join("\0")}\0` }).status !== 0) return null;
    return git(cwd, ["write-tree"], env)?.trim() || null;
  });
}
// Photo « from » où seul le dossier « sub » vient de « to » : ce qui a bougé ailleurs dans le même dépôt est à d'autres.
export const graft = (cwd, from, to, sub) => aside({ ...repo(cwd)?.env, GIT_LITERAL_PATHSPECS: "1" }, (env) =>
  git(cwd, ["read-tree", from], env) !== null && git(cwd, ["reset", "-q", to, "--", sub], env) !== null ? git(cwd, ["write-tree"], env)?.trim() || null : null);

// Photo « from » où seuls ces fichiers (chemins depuis cwd) sont comme dans « to » : là, changés ou absents.
export const blend = (cwd, from, to, files) => aside({ ...repo(cwd)?.env, GIT_LITERAL_PATHSPECS: "1" }, (env) =>
  git(cwd, ["read-tree", from], env) !== null && git(cwd, ["reset", "-q", to, "--", ...files], env) !== null ? git(cwd, ["write-tree"], env)?.trim() || null : null);
// Écrit une photo entière dans un dossier vide. Rend l'équivalent de cwd là-bas, et les dossiers qui se correspondent, de la racine du dépôt jusqu'à lui.
export function pour(cwd, tree, dir) {
  const r = repo(cwd);
  if (!r || aside(r.env, (env) => (git(cwd, ["read-tree", tree], env) === null ? null : git(r.top, ["-c", "core.longpaths=true", "checkout-index", "-a", `--prefix=${dir.replace(/\\/g, "/")}/`], env, 120_000))) === null) return null;
  const steps = r.sub.split("/").filter(Boolean).reduce((l, s) => [...l, l.at(-1) ? `${l.at(-1)}/${s}` : s], [""]);
  return { cwd: path.join(dir, r.sub), places: steps.map((s) => [path.join(r.top, s), path.join(dir, s)]) };
}

// Fusion de deux photos parties d'un état commun : { tree, clash } — clash : fichiers changés des deux côtés au même endroit, avec les marques de git dedans.
export function merge(cwd, base, ours, theirs) {
  const r = repo(cwd), who = { GIT_AUTHOR_NAME: "drah", GIT_AUTHOR_EMAIL: "drah@localhost", GIT_COMMITTER_NAME: "drah", GIT_COMMITTER_EMAIL: "drah@localhost" };
  if (!r) return null;
  const env = { ...r.env, ...who }, mix = (...args) => {
    const m = run(cwd, ["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", ...args], env);
    if (m.status !== 0 && m.status !== 1) return null;
    const [tree, ...clash] = m.stdout.split("\0").filter(Boolean);
    return tree ? { tree, clash: [...new Set(clash)] } : null;
  };
  const quick = mix(`--merge-base=${base}`, ours, theirs); // git 2.45 et plus : un seul appel, à même les photos
  if (quick) return quick;
  const start = known(cwd, env, base) ? base : treeOf(cwd);
  const commit = (tree, ...parent) => git(cwd, ["commit-tree", tree, "-m", "drah", ...parent.flatMap((p) => ["-p", p])], env)?.trim(); // rangés avec les photos, hors du dépôt
  const root = start && commit(start), a = root && commit(ours, root), b = root && commit(theirs, root);
  return a && b ? mix(a, b) : null;
}

// Fait passer un dossier d'une photo à une autre : seuls les fichiers qui diffèrent sont écrits. Rend leur liste, ou null.
export function put(cwd, from, to) {
  const r = repo(cwd), out = r && git(cwd, ["diff-tree", "-r", "-z", "--no-renames", "--name-status", from, to], r.env);
  if (typeof out !== "string") return null;
  const cells = out.split("\0").filter(Boolean), gone = [], fresh = [];
  for (let i = 0; i < cells.length; i += 2) (cells[i] === "D" ? gone : fresh).push(cells[i + 1]);
  // Un fichier ne prend jamais la place d'un dossier où il reste des choses que git ne suit pas : git les effacerait.
  const leaving = new Set(gone), kept = (d) => fs.readdirSync(path.join(cwd, d), { withFileTypes: true }).some((e) => (e.isDirectory() ? kept(`${d}/${e.name}`) : !leaving.has(`${d}/${e.name}`)));
  if (fresh.some((f) => fs.lstatSync(path.join(cwd, f), { throwIfNoEntry: false })?.isDirectory() && kept(f))) return null;
  return aside(r.env, (env) => {
    if (fresh.length && (git(cwd, ["read-tree", to], env) === null || run(cwd, ["-c", "core.longpaths=true", "checkout-index", "-f", "-z", "--stdin"], env, { input: `${fresh.join("\0")}\0`, timeout: 60_000 }).status !== 0)) return null;
    for (const f of gone) fs.rmSync(path.join(cwd, f), { force: true });
    return [...fresh, ...gone];
  });
}

// Des photos deviennent des commits, au nom de l'utilisateur, posés les uns sur les autres à partir d'un des siens : [{ tree, message }]. Rien n'y mène
// encore : une branche le fera. Tout est préparé à côté, puis rangé dans son dépôt d'un coup. Rend le dernier, ou null.
const NOBODY = { GIT_AUTHOR_NAME: "Drah Work", GIT_AUTHOR_EMAIL: "drah@localhost", GIT_COMMITTER_NAME: "Drah Work", GIT_COMMITTER_EMAIL: "drah@localhost" }; // git ne connaît pas l'utilisateur
export function commits(cwd, onto, list) {
  const r = repo(cwd), make = (c, parent, who) => run(cwd, ["commit-tree", c.tree, "-p", parent, "-F", "-"], { ...r.env, ...who }, { input: c.message });
  let tip = onto;
  for (const c of r ? list : []) {
    let out = make(c, tip);
    if (out.status !== 0) out = make(c, tip, NOBODY);
    if (out.status !== 0) return null;
    tip = out.stdout.trim();
  }
  if (tip === onto) return r && tip;
  const pack = run(cwd, ["pack-objects", "--revs", "--stdout", "-q"], r.env, { input: Buffer.from(`${tip}\n^${onto}\n`), encoding: "buffer", timeout: 60_000 });
  return pack.status === 0 && run(cwd, ["unpack-objects", "-q"], {}, { input: pack.stdout, timeout: 60_000 }).status === 0 ? tip : null;
}

const known = (cwd, env, tree) => !!tree && git(cwd, ["cat-file", "-e", `${tree}^{tree}`], env) !== null;
const MAX_FILE = 200_000;
const GENERATED = /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|poetry\.lock|uv\.lock|composer\.lock|go\.sum|dist\/.*|.*\.min\.(js|css)|.*\.(map|snap))$/;

// Différences entre deux photos, fichier par fichier. Sans photo de départ (ou trop ancienne) : ce qui n'est pas commité.
export function diff(cwd, from, to) {
  const r = repo(cwd);
  if (!r) return null;
  const b = known(cwd, r.env, to) ? to : snapshot(cwd);
  if (!b) return null;
  const compare = (a) => git(cwd, ["-c", "diff.noprefix=false", "-c", "diff.mnemonicPrefix=false", "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--relative", "-M", a, b, "--", ".", ...SECRETS], r.env);
  let since = "task", out = from ? compare(from) : null; // null : pas de photo de départ, ou effacée depuis
  if (out === null) { since = "commit"; out = compare(treeOf(cwd) || EMPTY); }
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
