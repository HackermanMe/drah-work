// Une branche par tâche terminée : ses seuls changements, sur le dernier commit de l'utilisateur. Son dossier, son index et sa branche ne bougent pas,
// jusqu'à ce qu'il choisisse de commiter la tâche chez lui. Vrais dépôts git, aucun outil lancé, stockage isolé.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "drah-branches-"))), at = (...p) => path.join(tmp, ...p);
Object.assign(process.env, { DRAH_DIR: at("data"), DRAH_LANG: "en", DRAH_NO_SCOPE: "1", DRAH_NO_TELEGRAM: "1", DRAH_NO_DAEMON: "1", DRAH_PORT: String(20000 + (process.pid % 20000)), CLAUDE_CONFIG_DIR: at("claude") });
const store = await import("../src/store.js"), copies = await import("../src/copies.js"), branches = await import("../src/branches.js"), { plan } = await import("../src/lines.js");
const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(), lines = (...l) => `${l.join("\n")}\n`;
const write = (d, f, s) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), s); };
const repo = (name, files) => {
  const dir = at(name);
  for (const [f, s] of Object.entries(files)) write(dir, f, s);
  git(dir, "init", "-q", "-b", "main"); git(dir, "config", "user.name", "Alex"); git(dir, "config", "user.email", "alex@localhost"); git(dir, "add", "."); git(dir, "commit", "-qm", "départ");
  return dir;
};
const agent = (dir, name, project, label) => { store.registerFolder(dir, name); store.joinProject(project, dir); if (label) store.upsertAgent(name, { label }); return name; };
const mate = (host, name, project, label) => {
  const dir = copies.create(store.agent(host).cwd, name);
  agent(dir, name, project, label); store.upsertAgent(name, { copyOf: { path: store.agent(host).cwd, name: host } });
  return dir;
};
const card = (project, title, assignee, more = {}) => { const t = store.addTask(project, { title, assignee, created_by: "user", ...more }); store.announceTask(project, t, "user"); return t.id; };
const go = (project, id, by) => store.changeTask(project, id, { status: "doing" }, by), close = (project, id, by, comment) => store.changeTask(project, id, { status: "done", ...(comment ? { comment } : {}) }, by), see = (project, id) => store.tasks(project).find((t) => t.id === id);
const files = (dir, ref) => git(dir, "diff", "--name-status", `main...${ref}`).split(/\r?\n/).filter(Boolean).map((l) => l.replace("\t", " ")), log = (dir, ref) => git(dir, "log", "--reverse", "--format=%s", `main..${ref}`).split(/\r?\n/).filter(Boolean);
const mine = (dir) => ({ head: git(dir, "rev-parse", "HEAD"), branch: git(dir, "branch", "--show-current"), index: git(dir, "diff", "--cached", "--name-status"), status: git(dir, "status", "--porcelain") });

const page = Array.from({ length: 20 }, (_, i) => `ligne ${i + 1}`), site = repo("site", { "page.txt": lines(...page), "prix.txt": "10\n", "vieux.txt": "à retirer\n", ".gitignore": ".env\n" });
agent(site, "api", "s", "Zoé Backend");
const web = mate("api", "web", "s", "Web");
write(site, "perso.txt", "à moi, pas encore commité\n"); write(site, ".env", "CLE=1\n"); write(site, "prepare.txt", "préparé\n"); git(site, "add", "prepare.txt");

// ---- Réglage éteint, comme au départ : aucune branche
const rien = card("s", "Sans branche", "web"); go("s", rien, "web"); write(web, "rien.txt", "1\n"); close("s", rien, "web");
assert.deepEqual([see("s", rien).branch, git(site, "branch", "--list", "drah-work/*")], [undefined, ""]);
store.updateProject("s", { branches: true });

// ---- Une tâche dans une copie : sa branche n'a que ses changements, le message dit ce qui a été fait, et rien ne bouge chez l'utilisateur
const t1 = card("s", "Bas de page : numéros", "web"); go("s", t1, "web");
write(web, "page.txt", lines(...page.with(19, "ligne 20, page 1"))); fs.rmSync(path.join(web, "vieux.txt")); write(web, "neuf/numero.txt", "1\n");
const before = mine(site);
close("s", t1, "web", "Numéros ajoutés.\nTests : 12 réussis.");
const b1 = "drah-work/web/bas-de-page-numeros";
assert.deepEqual([see("s", t1).branch.name, files(site, b1), log(site, b1)], [b1, ["A neuf/numero.txt", "M page.txt", "D vieux.txt"], ["Bas de page : numéros"]]);
assert.equal(git(site, "log", "-1", "--format=%an <%ae>%n%B", b1), "Alex <alex@localhost>\nBas de page : numéros\n\nNuméros ajoutés.\nTests : 12 réussis.");
assert.equal(git(site, "merge-base", "main", b1), before.head);
const after = mine(site);
assert.deepEqual({ ...after, status: "" }, { ...before, status: "" }, "ni commit, ni branche en cours, ni index");
assert.match(after.status, /D vieux\.txt/); assert.match(after.status, /A {2}prepare\.txt/);
assert.equal(execFileSync("git", ["fsck", "--connectivity-only", "--no-dangling"], { cwd: site, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(), "", "le dépôt a tout ce qu'il lui faut, sans nos photos");

// ---- Dans le dossier même : le travail non commité de l'utilisateur et des autres n'y est pas mêlé ; le nom affiché, sans accent
const t2 = card("s", "Prix d'été", "api"); go("s", t2, "api"); write(site, "prix.txt", "9\n"); close("s", t2, "api");
const b2 = "drah-work/zoe-backend/prix-d-ete";
assert.deepEqual([see("s", t2).branch.name, files(site, b2)], [b2, ["M prix.txt"]]);
// ---- Elle repose sur des lignes pas encore commitées : elles viennent avant, à part
const t3 = card("s", "Encore les numéros", "web"); go("s", t3, "web"); write(web, "page.txt", lines(...page.with(19, "ligne 20, page 1 sur 2"))); close("s", t3, "web");
assert.deepEqual(log(site, "drah-work/web/encore-les-numeros"), ["Changes not committed yet, needed by what follows", "Encore les numéros"]);
assert.equal(git(site, "diff", "--stat", "--name-only", "drah-work/web/encore-les-numeros~1", "drah-work/web/encore-les-numeros"), "page.txt");
// ---- Titre sans lettres latines, nom déjà pris par une branche de l'utilisateur, tâche qui ne change rien
git(site, "branch", "drah-work/web/titre", "main");
const t4 = card("s", "修正", "web"); go("s", t4, "web"); write(web, "a.txt", "a\n"); close("s", t4, "web");
const t5 = card("s", "Titre", "web"); go("s", t5, "web"); write(web, "b.txt", "b\n"); close("s", t5, "web");
const t6 = card("s", "Question", "web"); go("s", t6, "web"); close("s", t6, "web");
assert.deepEqual([see("s", t4).branch.name, see("s", t5).branch.name, see("s", t6).branch, git(site, "rev-parse", "drah-work/web/titre") === before.head], [`drah-work/web/task-${t4}`, `drah-work/web/titre-${t5}`, undefined, true]);
// ---- Rouverte puis refermée : la même branche, avec le tout, sans ce que d'autres ont fait entre-temps
go("s", t2, "api"); write(site, "prix.txt", "8\n"); close("s", t2, "api");
assert.deepEqual([see("s", t2).branch.name, files(site, b2), git(site, "show", `${b2}:prix.txt`), log(site, b2)], [b2, ["M prix.txt"], "8", ["Prix d'été"]]);

// ---- Commiter sur sa branche : un commit, le dossier ne bouge pas, la branche de la tâche s'efface
const dossier = () => fs.readdirSync(site, { recursive: true }).filter((f) => !/^\.git($|[\\/])/.test(f) && fs.statSync(path.join(site, f)).isFile()).sort().map((f) => [f, fs.readFileSync(path.join(site, f), "utf8")]), avant = dossier();
assert.throws(() => branches.land("s", t3), /page\.txt/, "elle repose sur la première, qui n'y est pas encore");
// Le plan : ce qui reste à commiter, sans la tâche qui n'a rien changé, et rien ne bouge chez lui
const intact = mine(site), vu = await plan("s");
assert.deepEqual([vu.left, vu.repos.map((r) => [r.top, r.name, r.branch, r.dirty > 0, r.log.map((l) => l.title)]), vu.homes], [[rien, t1, t2, t3, t4, t5], [[path.resolve(site), "site", "main", true, ["départ"]]], { api: path.resolve(site), web: path.resolve(site) }]);
assert.deepEqual(mine(site), intact);
const fait = branches.land("s", t1);
assert.deepEqual([fait, git(site, "log", "-1", "--format=%s"), git(site, "branch", "--list", b1), see("s", t1).landed, see("s", t1).branch], [{ branch: "main", commits: 1 }, "Bas de page : numéros", "", "main", null]);
assert.deepEqual(dossier(), avant);
assert.deepEqual([git(site, "diff", "--cached", "--name-only"), git(site, "diff", "--name-only")], ["prepare.txt", "page.txt\nprix.txt"], "ce qui était préparé le reste ; le reste du travail attend son tour");
assert.deepEqual(branches.land("s", t3), { branch: "main", commits: 1 });
assert.deepEqual([git(site, "diff", "--name-only"), git(site, "show", "main:page.txt").split("\n").at(-1), branches.land("s", t3).commits], ["prix.txt", "ligne 20, page 1 sur 2", 0], "déjà commitée : rien de plus");
assert.deepEqual([(await plan("s")).left, (await plan("s")).repos[0].log.map((l) => l.task)], [[rien, t2, t4, t5], [t3, t1, undefined]], "les commits retrouvent leur tâche");
// Commitée à la main, puis le même fichier retouché : elle n'est plus à commiter
git(site, "add", "a.txt"); git(site, "commit", "-qm", "à la main"); assert.deepEqual((await plan("s")).left, [rien, t2, t5]);
write(site, "a.txt", "a\nla suite\n"); assert.deepEqual((await plan("s")).left, [rien, t2, t5]); write(site, "a.txt", "a\n");
// ---- Refus : fichiers déjà préparés, tête détachée. Rien n'a bougé
git(site, "add", "prix.txt"); const tete = mine(site);
assert.throws(() => branches.land("s", t2), /prix\.txt/); assert.deepEqual(mine(site), tete);
git(site, "reset", "-q", "prix.txt"); git(site, "checkout", "-q", "--detach"); assert.throws(() => branches.land("s", t2), /isn't on a branch/); git(site, "checkout", "-q", "main");
assert.throws(() => branches.land("s", t6), /changed no file/);
// ---- Un travail qui attend encore d'entrer dans le dossier ne peut pas y être commité
const t7 = card("s", "Prix ici", "api"), t8 = card("s", "Prix là", "web"); go("s", t7, "api"); go("s", t8, "web");
write(site, "prix.txt", "7\n"); write(web, "prix.txt", "6\n"); close("s", t8, "web");
assert.deepEqual([see("s", t8).waits.by, files(site, see("s", t8).branch.name).includes("M prix.txt")], [["api"], true]);
assert.throws(() => branches.land("s", t8), /isn't in the folder yet/); assert.ok((await plan("s")).left.includes(t8));

// ---- Une tâche à plusieurs, dans deux dépôts : une branche du même nom dans chacun, un commit par part, et ce que le pilote a corrigé à la fin
const serveur = repo("serveur", { "route.txt": "v1\n" }), appli = repo("appli", { "ecran.txt": "v1\n", "style.txt": "v1\n" });
agent(serveur, "srv", "d", "Serveur"); agent(appli, "app", "d", "Appli"); const deco = mate("app", "deco", "d", "Déco"); store.updateProject("d", { branches: true });
const tout = card("d", "Paiement", "app", { with: ["srv", "deco"] }); go("d", tout, "app");
const parts = [["srv", "Route"], ["app", "Écran"], ["deco", "Style"]].map(([who, title]) => { const id = card("d", title, who, { part_of: tout, created_by: "app" }); go("d", id, who); return id; });
write(serveur, "route.txt", "v2\n"); close("d", parts[0], "srv"); write(appli, "ecran.txt", "v2\n"); close("d", parts[1], "app"); write(deco, "style.txt", "v2\n");
assert.equal(git(appli, "branch", "--list", "drah-work/*"), "", "une part seule n'a pas de branche");
if (close("d", parts[2], "deco").task.status !== "done") close("d", parts[2], "deco");
write(appli, "ecran.txt", "v2, collé\n"); close("d", tout, "app");
const b = "drah-work/appli/paiement";
assert.deepEqual([see("d", tout).branch.name, log(serveur, b), log(appli, b), files(appli, b), git(appli, "show", `${b}:ecran.txt`)], [b, ["Route"], ["Écran", "Style", "Paiement"], ["M ecran.txt", "M style.txt"], "v2, collé"]);
assert.deepEqual(branches.land("d", tout), { branch: "main", commits: 4 });
assert.deepEqual([git(serveur, "status", "--porcelain"), git(appli, "status", "--porcelain"), git(appli, "branch", "--list", "drah-work/*"), log(appli, "main~3").length], ["", "", "", 0]);

// ---- Deux agents dans deux dossiers du même dépôt : chacun ses fichiers, même quand ils travaillent en même temps
const mono = repo("mono", { "back/api.txt": "1\n", "front/page.txt": "1\n" });
agent(path.join(mono, "back"), "back", "m"); agent(path.join(mono, "front"), "front", "m"); store.updateProject("m", { branches: true });
const x = card("m", "Côté serveur", "back"), y = card("m", "Côté page", "front"); go("m", x, "back"); go("m", y, "front");
write(mono, "back/api.txt", "2\n"); write(mono, "front/page.txt", "2\n"); git(mono, "add", "front/page.txt"); close("m", x, "back"); close("m", y, "front");
assert.deepEqual([files(mono, "drah-work/back/cote-serveur"), files(mono, "drah-work/front/cote-page")], [["M back/api.txt"], ["M front/page.txt"]]);

// ---- Dossier que git ne suit pas : rien ne casse
fs.mkdirSync(at("nu")); agent(at("nu"), "nu", "n"); store.updateProject("n", { branches: true });
const z = card("n", "Sans git", "nu"); go("n", z, "nu"); write(at("nu"), "x.txt", "1\n");
assert.deepEqual([close("n", z, "nu").task.status, see("n", z).branch], ["done", undefined]);
assert.deepEqual(await plan("n"), { repos: [], homes: { nu: null }, left: [] });

console.log("✓ branches OK");
setTimeout(() => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch { /* temporaire */ } process.exit(); }, 300);
