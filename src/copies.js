// Plusieurs agents sur un même dossier : chacun travaille dans sa copie git (git worktree), et son travail fini revient dans le dossier d'origine.
// Ni commit, ni branche, ni index touchés : là-bas, seuls les fichiers changent, comme si l'agent y avait travaillé. Un conflit se règle chez le dernier à finir.
// Une branche par tâche, si l'étage l'a choisi : branches.js.
import fs from "node:fs";
import path from "node:path";
import { COPIES as DIR, DIR as HOME, isCopy, samePath } from "./home.js";
import { git, merge, put, SECRETS, snapshot, topOf, treeOf } from "./git.js";
import { tr } from "./i18n.js";
import * as store from "./store.js";

const FILE = path.join(HOME, "copies.json"); // { nom: { of, dir, base, clash } } — base : dernier état commun aux deux. « @dossier » : ce qui attend d'y entrer ; « ~nom » : tour sans fiche
const change = (fn) => store.mutate(FILE, {}, fn, undefined, 90_000); // une seule fusion à la fois, même entre processus
const read = () => { try { return store.readJson(FILE, {}); } catch { return {}; } };
export const of = (name) => read()[name] || null;
const fault = { read: (dir) => new Error(tr("Git couldn't read the folder {0}.", dir)), write: (dir) => new Error(tr("Git couldn't write in the folder {0}.", dir)),
  merge: (name) => new Error(tr("Git couldn't merge the work of {0}. Git 2.38 or later is needed.", name)), busy: (dir) => new Error(tr("The folder {0} keeps changing: try again in a moment.", dir)),
  held: (by) => new Error(tr("{0} is still changing the same lines, and other finished work already waits there. Leave this task open and end your turn: close it once they are done.", by.join(", "))) };
const within = (dir, p) => { const r = path.relative(dir, p); return !r.startsWith("..") && !path.isAbsolute(r); };
const real = (p) => { try { return fs.realpathSync.native(p); } catch { return p; } };

// ---------- L'état commun d'un dossier : ce qui y est fini, et rien d'autre ----------
// Le premier agent travaille dans le dossier même. Son brouillon, à moitié fait, casserait les tests des autres : il ne part pas chez eux.

// Ce qui s'écrit en ce moment dans le dossier même, le plus ancien d'abord : { who, cwd, project, id, tree, head }. tree : la photo prise juste avant.
const locals = (top) => store.agents().filter((a) => a.cwd && !a.copyOf && !a.remote && !a.lead && within(top, real(a.cwd)));
const drafts = (all, top) => locals(top).flatMap((a) => {
  const cards = a.project ? store.draftsOf(a.project, a.name).map((t) => ({ ...(t.since || t.own || t.base), id: t.id })) : [], turn = all[`~${a.name}`];
  return (cards.length || !turn || !(a.status === "busy" || all[`@${top}`]?.clash) ? cards : [turn]).map((d) => ({ ...d, who: a.name, cwd: a.cwd, project: a.project }));
}).sort((a, b) => (a.at < b.at ? -1 : 1));
const touches = (top, d, files) => files.some((f) => within(real(d.cwd), path.join(top, f)));

// { live: le dossier tel qu'il est, base: sans les brouillons, tree: avec ce qui attend d'y entrer, left: ce qui attend ne passe plus }
function common(all, top) {
  const live = snapshot(top);
  if (!live) return null;
  const open = drafts(all, top), wait = all[`@${top}`]?.to && all[`@${top}`], head = open.length && !wait ? treeOf(top) : null;
  let base = live;
  for (const d of open) {
    // Commité, ou arrivé d'une autre branche entre-temps : ce n'est plus du brouillon, tout le monde le reçoit.
    const seen = d.head && head && d.head !== head ? merge(top, d.head, d.tree, head) : null, start = seen && !seen.clash.length ? seen.tree : d.tree;
    const now = samePath(d.cwd, top) ? live : snapshot(d.cwd), m = !now ? null : now === base ? { tree: start, clash: [] } : merge(top, now, base, start);
    if (m && !m.clash.length) base = m.tree;
  }
  const m = wait && merge(top, wait.from, base, wait.to), whole = m && !m.clash.length;
  return { live, open, base, tree: whole ? m.tree : base, left: !!wait && !whole };
}

// Un travail fini (de base à « to ») entre dans le dossier. Si quelqu'un y écrit encore aux mêmes lignes, il attend que celui-là ait fini : le dernier
// à finir accorde les deux, avec les siennes fraîches en tête. Un autre travail attend déjà : celui-ci entre sans lui s'il ne touche pas aux mêmes lignes
// et n'en dépend pas. card : la fiche finie. null : le dossier vient de changer, à refaire.
function enter(all, top, { live, open, base, tree, left }, to, card) {
  const key = `@${top}`, wait = !left && all[key]?.to && all[key];
  let m = live === base ? { tree: to, clash: [] } : merge(top, base, live, to), whole = !left;
  if (!m) throw fault.merge(card?.who || top);
  if (m.clash.length && wait && !leans(card, wait.cards)) {
    const own = merge(top, tree, base, to), fits = own && !own.clash.length && merge(top, base, live, own.tree);
    if (fits) m = fits;
    if (fits && !fits.clash.length) { to = own.tree; whole = false; }
  }
  if (m.clash.length) {
    const near = open.filter((d) => touches(top, d, m.clash)), by = [...new Set((near.length ? near : open).map((d) => d.who))];
    if (left) throw by.length ? fault.held(by) : fault.busy(top);
    all[key] = { ...all[key], from: base, to, cards: [...(all[key]?.cards || []), ...(card ? [card] : [])] };
    if (card) store.setWait(card, { files: m.clash.slice(0, 20), by });
    return { files: 0, waits: by };
  }
  if (snapshot(top) !== live) return null;
  const files = put(top, live, m.tree);
  if (!files) throw fault.write(top);
  advance(all, top, open, base, to);
  if (whole) clear(all, key);
  return { files: files.length };
}
// Sa tâche dépend d'une de celles qui attendent.
function leans(card, cards = []) {
  const on = card ? (store.tasks(card.project).find((t) => t.id === card.id)?.depends_on || []).map(Number) : [];
  return cards.some((c) => c.project === card?.project && on.includes(c.id));
}
// Ce qui vient d'entrer n'est pas le travail de ceux qui écrivent là, ni de ceux dont la tâche attend d'être acceptée : leur point de départ avance d'autant.
function advance(all, top, open, from, to) {
  const move = (tree) => { const m = merge(top, from, tree, to); return m && !m.clash.length ? m.tree : tree; };
  for (const d of open) if (d.id) store.moveStart(d.project, d.id, move); else all[`~${d.who}`].tree = move(d.tree);
  for (const a of locals(top)) if (a.project) for (const t of store.resting(a.project, a.name)) store.moveStart(a.project, t.id, move);
}
function clear(all, key) {
  for (const c of all[key]?.cards || []) store.setWait(c, null);
  if (all[key]?.clash) all[key] = { clash: all[key].clash }; else delete all[key];
}

// Il travaille dans le dossier même, et d'autres en ont une copie.
export const shares = (a, all = read()) => !!a?.cwd && !a.remote && !a.copyOf && !a.lead && Object.values(all).some((c) => c.dir && within(c.of, real(a.cwd)));
// Son tour commence sans fiche : ce qu'il écrit est un brouillon jusqu'à la fin du tour.
export function begin(name) {
  const a = store.agent(name), all = read(), key = `~${name}`;
  if (!shares(a, all) || all[key] || (a.project && store.draftsOf(a.project, name).length)) return;
  const tree = snapshot(a.cwd);
  if (tree) change((x) => { x[key] = { tree, head: treeOf(a.cwd), at: new Date().toISOString() }; });
}

// Celui qui travaille dans le dossier même a fini : ce qui attendait à cause de lui entre maintenant, et il accorde ce qui se chevauche.
// Rend { files, clash }, ou null si rien n'attendait : le plus souvent, sans un seul appel à git. id : la fiche qu'il ferme.
export function receive(name, id) {
  const a = store.card(name), had = read(), turn = `~${name}`;
  if (!a?.cwd || a.remote || a.copyOf) return null;
  const top = Object.keys(had).some((k) => k[0] === "@") && topOf(a.cwd), key = `@${top}`;
  if (!had[key]) { if (had[turn]) change((all) => { delete all[turn]; }); return null; }
  return change((all) => {
    if (all[key]?.clash) {
      const left = marked({ dir: top, clash: all[key].clash });
      if (left.length) return { clash: left, again: true };
      delete all[key].clash;
    }
    const w = all[key], now = w?.to && common(all, top), m = now && merge(top, w.from, w.to, now.live);
    if (!w?.to) { delete all[key]; delete all[turn]; return null; }
    if (!m) throw now ? fault.merge(top) : fault.read(top);
    // Ces lignes sont aussi celles d'un autre, encore au travail dans son coin du même dépôt, ou d'une tâche que lui-même n'a pas finie : elles attendent encore.
    if (m.clash.length && now.open.some((d) => (d.who !== name || (id && d.id !== id)) && touches(top, d, m.clash))) { delete all[turn]; return null; }
    const files = put(top, now.live, m.tree);
    if (!files) throw fault.write(top);
    advance(all, top, now.open, w.from, w.to);
    if (m.clash.length) w.clash = m.clash; else delete all[turn];
    clear(all, key);
    return m.clash.length ? { files, clash: m.clash } : files.length ? { files } : null;
  });
}
// Rien à recevoir ni à refermer pour lui : inutile de lancer git, ni un fil à part.
export const expects = (name) => Object.keys(read()).some((k) => k[0] === "@" || k === `~${name}`);

export function create(cwd, name) {
  let top = topOf(cwd);
  if (top && isCopy(top)) top = of(path.basename(top))?.of; // copie d'une copie : même dossier d'origine
  const sub = git(cwd, ["rev-parse", "--show-prefix"])?.trim(), dir = path.join(DIR, name), head = top && treeOf(top);
  if (!head) throw new Error(tr("Another agent already works in this folder. To add one more, git must track the folder: run “git init” in it, then make a first commit."));
  if (fs.existsSync(dir)) throw new Error(tr("The folder {0} already exists: move it or delete it first.", dir));
  fs.mkdirSync(DIR, { recursive: true });
  if (git(top, ["-c", "core.longpaths=true", "worktree", "add", "--detach", dir, "HEAD"], {}, 120_000) === null) throw new Error(tr("Git couldn't create the copy of this folder."));
  const base = change((all) => common(all, top)?.tree); // ce qui n'est pas commité compris, mais pas ce qu'un autre est en train d'écrire
  if (!base || !put(dir, head, base)) { remove(top, dir); throw new Error(tr("Git couldn't create the copy of this folder.")); }
  include(top, dir);
  change((all) => { all[name] = { of: top, dir, base }; });
  return path.join(dir, sub);
}

// Un dossier que git ne suit pas encore ne peut pas être copié. track : le suit, avec un premier commit, quand l'utilisateur l'a demandé.
export const tracked = (cwd) => treeOf(cwd) !== null;
const IGNORED = ["node_modules/", ".venv/", "venv/", "__pycache__/", "dist/", "build/", "target/", ".next/", ".env", ".env.*", "!.env.example", "*.pem", "*.key", "*.log", ".DS_Store"];
export function track(cwd) {
  if (tracked(cwd)) return;
  const fresh = git(cwd, ["rev-parse", "--show-toplevel"]) === null;
  if (fresh && git(cwd, ["init", "-q"]) === null) throw new Error(tr("Git couldn't start tracking this folder. Is git installed?"));
  const top = git(cwd, ["rev-parse", "--show-toplevel"])?.trim() || cwd, ignore = path.join(top, ".gitignore");
  if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, `${IGNORED.join("\n")}\n`);
  const who = git(top, ["config", "user.email"])?.trim() ? [] : ["-c", "user.name=Drah Work", "-c", "user.email=drah@localhost"];
  if (git(top, ["add", "-A", "--", ".", ...SECRETS], {}, 120_000) !== null && git(top, [...who, "commit", "-q", "--allow-empty", "-m", tr("First commit")], {}, 60_000) !== null) return;
  if (fresh) fs.rmSync(path.join(top, ".git"), { recursive: true, force: true }); // rien à moitié fait
  throw new Error(tr("Git couldn't make the first commit of this folder."));
}

// Fichiers ignorés par git dont le projet a besoin (.env…) : ceux que « .worktreeinclude » nomme, comme dans Claude Code.
function include(top, dir) {
  if (!fs.existsSync(path.join(top, ".worktreeinclude"))) return;
  const list = (args) => new Set((git(top, ["ls-files", "-z", "--others", "--ignored", ...args]) || "").split("\0").filter(Boolean));
  const ignored = list(["--exclude-standard"]);
  for (const f of list(["--exclude-from=.worktreeinclude"])) if (ignored.has(f)) { try { fs.cpSync(path.join(top, f), path.join(dir, f)); } catch { /* fichier occupé : l'agent le demandera */ } }
}

// Marques laissées par un conflit, pas encore retirées.
const marked = (c) => (c.clash || []).filter((f) => { try { return /^(<{7}|>{7}) /m.test(fs.readFileSync(path.join(c.dir, f), "utf8")); } catch { return false; } });

// Ramène le travail de la copie. Rend { files }, { files: 0, waits: [qui y écrit encore] }, ou { clash: [fichiers modifiés des deux côtés] }, à régler dans la copie.
// card : la fiche finie, { project, id }. only : son travail à elle seule, { from, to }, si l'agent en a déjà commencé une autre dans sa copie ; la suite y
// reste. Sans copie : voir receive().
export function bring(name, card = null, only = null) {
  if (!of(name)) return receive(name, card?.id);
  return change((all) => {
    const c = all[name], left = marked(c), who = card && { ...card, who: name };
    if (left.length) return { clash: left, again: true };
    for (let i = 0; i < 5; i++) {
      const mine = snapshot(c.dir, c.base), now = common(all, c.of);
      if (!mine || !now) throw fault.read(mine ? c.of : c.dir);
      const part = only && merge(c.of, only.from, now.tree, only.to);
      if (part && !part.clash.length) {
        const got = enter(all, c.of, now, part.tree, who), base = got && merge(c.of, only.from, c.base, only.to);
        if (!got) continue;
        if (base && !base.clash.length) c.base = base.tree;
        return got;
      }
      if (mine === c.base) return { files: 0 };
      const m = merge(c.of, c.base, now.tree, mine);
      if (!m) throw fault.merge(name);
      if (m.clash.length) {
        const got = { clash: m.clash, base: now.tree, was: c.base, head: treeOf(c.of) };
        if (!put(c.dir, mine, m.tree)) throw fault.write(c.dir);
        Object.assign(c, { base: now.tree, clash: m.clash });
        return got;
      }
      const got = enter(all, c.of, now, m.tree, who);
      if (!got) continue; // quelqu'un vient d'y écrire : on recommence avec son changement
      Object.assign(c, { base: mine, clash: undefined, tested: undefined });
      return got;
    }
    throw fault.busy(c.of);
  });
}

// La copie reçoit ce que les autres ont fini. Rend { files, clash, base, was, head } — de l'état commun « was » à « base », posé sur le commit « head » —, ou null si elle est à jour.
// Au début d'une tâche, un conflit ne bouge rien : il se réglera au retour. settle : la tâche se termine, il se règle maintenant, marques comprises.
// once : une seule fois pour cette tâche. Des voisins qui finissent sans arrêt ne doivent pas la retenir ouverte.
export function refresh(name, { settle = false, once = null } = {}) {
  if (!of(name)) return settle ? receive(name, once) : null;
  return change((all) => {
    const c = all[name];
    if (once && c.tested === once) return null;
    const mine = snapshot(c.dir, c.base), theirs = common(all, c.of)?.tree;
    if (!mine || !theirs || theirs === c.base || marked(c).length || (once && mine === c.base)) return null;
    const m = merge(c.of, c.base, theirs, mine);
    if (!m || (m.clash.length && !settle)) return null;
    const files = put(c.dir, mine, m.tree), was = c.base;
    if (!files) return null;
    Object.assign(c, { base: theirs, clash: m.clash.length ? m.clash : undefined, ...(once ? { tested: once } : {}) });
    // Les commits faits à côté deviennent aussi le point de départ de la copie, sauf si l'agent a commité dans la sienne.
    const [head, tree] = git(c.of, ["rev-parse", "HEAD", "HEAD^{tree}"])?.trim().split(/\r?\n/) || [];
    if (head && git(c.dir, ["merge-base", "--is-ancestor", "HEAD", head]) !== null) git(c.dir, ["reset", "-q", head]);
    return { files, clash: c.clash, base: theirs, was, head: tree };
  });
}

// Du travail pas encore ramené.
export const pending = (name) => { const c = of(name); return !!c && fs.existsSync(c.dir) && snapshot(c.dir, c.base) !== c.base; };

function remove(top, dir) {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { return false; } // encore ouvert quelque part
  git(top, ["worktree", "prune"]);
  return true;
}
// L'agent est retiré : sa copie aussi, sauf s'il y reste du travail. Rend le dossier gardé, ou null.
export function drop(name) {
  const c = of(name);
  if (!c) return null;
  if (pending(name)) return c.dir;
  if (remove(c.of, c.dir)) change((all) => { delete all[name]; });
  return null;
}
// Au démarrage : copies d'agents retirés dont le dossier était encore ouvert, et tours coupés avec le moteur.
export function sweep() {
  const all = read(), stale = Object.keys(all).filter((k) => k[0] === "~" && (store.card(k.slice(1))?.hosted ?? true));
  if (stale.length) change((x) => { for (const k of stale) delete x[k]; });
  for (const n of Object.keys(all)) if (!/^[@~]/.test(n) && !store.card(n)) drop(n);
}
