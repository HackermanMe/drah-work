// Le plan des branches : dans chaque dépôt de l'étage, la branche de l'utilisateur, ses derniers commits, et les tâches finies qui n'y sont pas encore.
// Lecture seule : rien ne bouge dans son dépôt. Git est appelé sans attendre, plusieurs à la fois, et ce qui ne change plus n'est demandé qu'une fois.
import path from "node:path";
import { execFile } from "node:child_process";
import * as store from "./store.js";
import { startOf } from "./branches.js";
import { OBJECTS } from "./git.js";

let busy = 0;
const queue = [], next = () => { busy--; queue.shift()?.(); };
async function git(cwd, args, env = {}) {
  if (busy >= 6) await new Promise((r) => queue.push(r));
  busy++;
  return new Promise((ok) => execFile("git", ["-c", "core.quotepath=off", "--no-optional-locks", ...args], { cwd, env: { ...process.env, ...env }, timeout: 15_000, maxBuffer: 64e6, windowsHide: true }, (e, out) => { next(); ok(e ? null : out); }));
}
const names = (out) => (out || "").split("\0").filter(Boolean), same = (s) => s.replace(/\s+/g, " ").trim(); // le titre d'une tâche, comme il est écrit dans son commit
// Ce qu'on a déjà demandé, tant que la réponse vaut encore.
const memo = (ttl, fn) => { const had = new Map(); return (key, ...a) => { const k = had.get(key); if (k && Date.now() - k.at < ttl) return k.v; if (had.size > 2000) had.clear(); const v = fn(key, ...a); had.set(key, { at: Date.now(), v }); v.then((x) => { if (x === null) had.delete(key); }); return v; }; }; // un refus se redemande

// Le dépôt d'un dossier, ou null : pas de git, ou dossier qu'un dépôt parent ignore.
const placeOf = memo(30_000, async (cwd) => {
  const [out, ignored] = await Promise.all([git(cwd, ["rev-parse", "--show-toplevel", "--git-path", "objects"]), git(cwd, ["check-ignore", "-q", "."])]), [top, objects] = out?.split(/\r?\n/) || [];
  return top && ignored === null ? { top: path.resolve(top), objects: path.resolve(cwd, objects) } : null;
});
// Les fichiers qu'une tâche a changés, entre deux photos : ils ne changent plus. null : photo trop ancienne, effacée.
const filesOf = memo(Infinity, async (key, top, from, to, sub) => { const out = await git(top, ["diff-tree", "-r", "-z", "--name-only", "--no-renames", from, to, "--", sub || "."], { GIT_ALTERNATE_OBJECT_DIRECTORIES: OBJECTS }); return out === null ? null : names(out); });
// Une fois posée sur ce commit, change-t-elle encore quelque chose ? Rend ce que donnerait l'ensemble (git 2.45 et plus ; null avec un plus ancien).
const onto = memo(Infinity, async (key, place, from, head, to) => (await git(place.top, ["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", `--merge-base=${from}`, head, to], { GIT_OBJECT_DIRECTORY: OBJECTS, GIT_ALTERNATE_OBJECT_DIRECTORIES: place.objects }))?.split("\0")[0] ?? null);
// Déjà dans la branche de l'utilisateur, même commitée à la main : plus rien à commiter dans ses fichiers, ou l'y ajouter ne changerait rien.
async function within(place, t, dirty, head) {
  const from = startOf(t).tree, to = t.end.tree, files = await filesOf(`${from} ${to} ${t.end.sub || ""}`, place.top, from, to, t.end.sub);
  return !files || (!!dirty && !files.some((f) => dirty.has(f))) || (!!head && !t.end.sub && await onto(`${from} ${head} ${to}`, place, from, head, to) === head);
}

// { repos: [{ top, name, branch, dirty, log: [{ id, title, at, task }] }], homes: { agent: dépôt ou null }, left: [tâches finies, pas encore commitées] }
export async function plan(project) {
  const all = store.tasks(project), crew = store.agents().filter((a) => (a.project || null) === (project || null) && !a.lead && !a.remote && a.cwd);
  const homes = Object.fromEntries(await Promise.all(crew.map(async (a) => [a.name, (await placeOf(a.copyOf?.path || a.cwd))?.top || null])));
  const closed = all.filter((t) => t.status === "done" && !t.landed && t.base && t.end?.top && t.changes?.files).slice(-60);
  const places = (await Promise.all([...new Set([...Object.values(homes), ...closed.map((t) => t.end.top)])].filter(Boolean).map((top) => placeOf(top)))).filter(Boolean), left = [];
  const repos = await Promise.all(places.map(async (place) => {
    const { top } = place, [status, tree, log, branch] = await Promise.all([
      git(top, ["status", "--porcelain", "-z", "-uall", "--no-renames"]), git(top, ["rev-parse", "-q", "--verify", "HEAD^{tree}"]),
      git(top, ["log", "-n", "8", "-z", "--format=%h%x09%cI%x09%s"]), git(top, ["symbolic-ref", "-q", "--short", "HEAD"])]);
    const dirty = status === null ? null : new Set(names(status).map((l) => l.slice(3)));
    await Promise.all(closed.filter((t) => t.end.top === top).map(async (t) => { if (t.waits || !(await within(place, t, dirty, tree?.trim()))) left.push(t.id); }));
    return { top, name: path.basename(top), branch: branch?.trim() || null, dirty: dirty?.size ?? 0, log: names(log).map((l) => {
      const [id, at, ...s] = l.split("\t"), title = s.join("\t");
      return { id, title, at, task: all.findLast((t) => t.landed && same(t.title) === title)?.id };
    }) };
  }));
  return { repos, homes, left: left.sort((a, b) => a - b) };
}
