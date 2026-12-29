// Une branche par tâche, si l'étage l'a choisi : à « Terminé », ses seuls changements, en commits posés sur le dernier de l'utilisateur. Chez lui rien ne
// bouge, ni dossier, ni index, ni branche en cours. « Commiter sur ma branche » pose les mêmes commits sur la sienne, quand il le décide.
import * as store from "./store.js";
import { commits, git, graft, merge, treeOf } from "./git.js";
import { tr } from "./i18n.js";

// drah-work/<agent>/<tâche> : l'outil d'abord, pour les retrouver et les ranger d'un geste. L'agent porte son nom affiché ; sans lettres latines, son nom
// technique, et la tâche son numéro.
const plain = (s, other) => { const x = store.slug(s || ""); return x !== "agent" || /agent/i.test(s) ? x.slice(0, 50).replace(/-+$/, "") : other; };
const nameOf = (t) => `drah-work/${plain(store.card(t.assignee)?.label, t.assignee)}/${plain(t.title, `task-${t.id}`)}`;
const tipOf = (top, name) => git(top, ["rev-parse", "-q", "--verify", `refs/heads/${name}`])?.trim() || null;
const open = (top, name) => (git(top, ["worktree", "list", "--porcelain"]) || "").split(/\r?\n/).includes(`branch refs/heads/${name}`); // l'utilisateur y travaille
// Efface une branche, seulement si c'est encore exactement celle qu'on a faite.
const forget = (b) => { for (const [top, tip] of Object.entries(b?.in || {})) if (tipOf(top, b.name) === tip && !open(top, b.name)) git(top, ["update-ref", "-d", `refs/heads/${b.name}`, tip]); };

// Les fiches dont le travail va ensemble, dans l'ordre où elles ont été finies : la tâche, ses parts, sa vérification, et ce dont elles dépendent.
function family(t, all) {
  const out = new Set(), add = (x) => {
    if (out.has(x)) return;
    out.add(x);
    for (const y of all) if ([y.part_of, y.check_of].includes(x.id) || (x.depends_on || []).map(Number).includes(y.id)) add(y);
  };
  add(t);
  const list = [...out].filter((x) => x.status === "done" && x.base && x.end?.top).sort((a, b) => (a.end.at < b.end.at ? -1 : 1));
  return [...new Set(list.map((x) => x.end.top))].map((top) => [top, list.filter((x) => x.end.top === top)]); // un dépôt après l'autre
}

// Pose ces changements l'un après l'autre sur un commit : { steps: [{ id, tree, message }], tree }, ou { clash } si l'un repose sur des lignes qui n'y sont pas.
// whole : ce qui n'est pas encore commité et dont il a besoin vient alors juste avant, dans un commit à part.
export const startOf = (t) => (t.with?.length && t.own) || t.base; // une tâche à plusieurs : le pilote ne compte que ce qu'il y a fait lui-même
function chain(top, onto, list, whole = false) {
  const steps = [];
  let tree = treeOf(top, onto);
  for (const x of list) {
    const from = startOf(x), to = x.end.sub ? graft(top, from.tree, x.end.tree, x.end.sub) : x.end.tree, apply = () => to && merge(top, from.tree, tree, to);
    let m = apply();
    if (m?.clash.length && whole && from.head) {
      const w = merge(top, from.head, tree, from.tree);
      if (w && !w.clash.length) { steps.push({ id: 0, tree: tree = w.tree, message: `${tr("Changes not committed yet, needed by what follows")}\n` }); m = apply(); }
    }
    if (!m) throw new Error(tr("Git no longer has what this task changed: it is too old, or its folder has moved."));
    if (m.clash.length) return { clash: m.clash };
    if (m.tree !== tree) steps.push({ id: x.id, tree: tree = m.tree, message: `${x.title.replace(/\s+/g, " ").trim()}\n${x.comment ? `\n${x.comment.trim().slice(0, 4000)}\n` : ""}` });
  }
  return { steps, tree };
}

// Une tâche vient d'être terminée. Une part attend que l'ensemble le soit : une seule branche par tâche, un commit par part.
export function record(project, id) {
  const all = store.tasks(project), t = all.find((x) => x.id === Number(id));
  if (!t || t.part_of || t.check_of || t.plan_of) return;
  let branch = null;
  try {
    const mine = new Set([t, ...all.filter((x) => [x.part_of, x.check_of].includes(t.id))].map((x) => x.id)), made = [], lost = [];
    for (const [top, list] of family(t, all)) {
      const head = git(top, ["rev-parse", "HEAD"])?.trim(), c = chain(top, head, list, true);
      if (c.clash) lost.push(...c.clash); else if (c.steps.some((s) => mine.has(s.id))) made.push({ top, head, steps: c.steps });
    }
    const had = t.branch?.in || {}, free = (name) => made.every(({ top }) => { const tip = tipOf(top, name); return !tip || (tip === had[top] && !open(top, name)); });
    const name = [nameOf(t), `${nameOf(t)}-${t.id}`].find(free), at = {};
    if (t.branch && t.branch.name !== name) forget(t.branch);
    for (const { top, head, steps } of name ? made : []) {
      const tip = commits(top, head, steps);
      if (!tip || git(top, ["update-ref", "-m", "drah-work", `refs/heads/${name}`, tip, had[top] && tipOf(top, name) ? had[top] : ""]) === null) throw new Error(tr("Git couldn't make the branch {0}.", name));
      at[top] = tip;
    }
    branch = Object.keys(at).length ? { name, in: at } : lost.length ? { lost: lost.slice(0, 20) } : null;
  } catch (e) { branch = { error: e.message }; }
  if (branch || t.branch) store.updateTask(project, id, { branch });
}

// Commite une tâche terminée sur la branche en cours. Les fichiers du dossier, qui ont déjà ces changements, ne bougent pas : seul l'historique avance.
export function land(project, id) {
  const all = store.tasks(project), t = all.find((x) => x.id === Number(id)), groups = t?.status === "done" ? family(t, all) : [], plans = [];
  if (!groups.some(([, list]) => list.some((x) => x.changes?.files))) throw new Error(tr("This task changed no file that git tracks."));
  const late = groups.flatMap(([, list]) => list).find((x) => x.waits);
  if (late) throw new Error(tr("“{0}” isn't in the folder yet: {1} is changing the same lines.", late.title, late.waits.by.join(", ")));
  // Tout vérifier d'abord, dans chaque dépôt : un refus dans l'un ne laisse pas l'autre à moitié fait.
  for (const [top, list] of groups) {
    const branch = git(top, ["symbolic-ref", "-q", "--short", "HEAD"])?.trim(), head = git(top, ["rev-parse", "HEAD"])?.trim();
    if (!branch || git(top, ["rev-parse", "-q", "--verify", "MERGE_HEAD"]) !== null) throw new Error(tr("The folder {0} isn't on a branch, or a merge is under way there.", top));
    const c = chain(top, head, list);
    if (c.clash) throw new Error(tr("This task builds on changes that aren't committed yet, in: {0}. Commit them first, then try again.", c.clash.slice(0, 5).join(", ")));
    const had = t.branch?.in?.[top], tip = had && git(top, ["rev-parse", `${had}~${c.steps.length}`])?.trim() === head && treeOf(top, had) === c.tree ? had : commits(top, head, c.steps);
    if (!tip) throw new Error(tr("Git couldn't make the commit."));
    const names = (args) => (git(top, [...args, "-z", "--name-only", "--no-renames"]) || "").split("\0").filter(Boolean), files = names(["diff-tree", "-r", head, tip]), staged = new Set(names(["diff", "--cached"])), both = files.filter((f) => staged.has(f));
    if (both.length) throw new Error(tr("These files are already staged: {0}. Commit or unstage them first.", both.slice(0, 5).join(", ")));
    plans.push({ top, branch, head, tip, files, count: c.steps.length });
  }
  for (const p of plans.filter((x) => x.count)) {
    const move = (to, from) => git(p.top, ["update-ref", "-m", `drah-work: ${t.title}`, "HEAD", to, from]) !== null;
    if (!move(p.tip, p.head)) throw new Error(tr("The folder {0} keeps changing: try again in a moment.", p.top));
    if (git(p.top, ["reset", "-q", "--pathspec-from-file=-", "--pathspec-file-nul"], { GIT_LITERAL_PATHSPECS: "1" }, 60_000, `${p.files.join("\0")}\0`) === null) { move(p.head, p.tip); throw new Error(tr("Git is busy in the folder {0}: try again in a moment.", p.top)); }
  }
  const branch = [...new Set(plans.map((p) => p.branch))].join(", ");
  for (const [, list] of groups) for (const x of list) { forget(x.branch); store.updateTask(project, x.id, { landed: branch, branch: null }); }
  return { branch, commits: plans.reduce((n, p) => n + p.count, 0) };
}
