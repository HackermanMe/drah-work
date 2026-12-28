// Un agent mène parfois deux tâches de front : l'une à relire ou renvoyée pendant qu'il fait la suivante, une urgente au milieu d'une autre. Chacune ne
// compte et ne livre que ses changements. Vrais dépôts git, aucun outil lancé, stockage isolé.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "drah-croisees-"))), at = (...p) => path.join(tmp, ...p);
Object.assign(process.env, { DRAH_DIR: at("data"), DRAH_NO_SCOPE: "1", DRAH_NO_TELEGRAM: "1", DRAH_NO_DAEMON: "1", DRAH_PORT: String(20000 + (process.pid % 20000)), CLAUDE_CONFIG_DIR: at("claude") });
const store = await import("../src/store.js"), copies = await import("../src/copies.js"), review = await import("../src/review.js"), { merge, treeOf } = await import("../src/git.js");
const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(), write = (d, f, s) => fs.writeFileSync(path.join(d, f), s);
const ls = (d) => fs.readdirSync(d).filter((f) => f[0] !== ".").map((f) => f.replace(".txt", "")).join(" ");

// Un dossier, l'agent qui y travaille (api), et un autre dans sa copie (web).
const shop = at("boutique"); fs.mkdirSync(shop); write(shop, "a.txt", "1\n"); git(shop, "init", "-q", "-b", "main"); git(shop, "config", "user.name", "Alex"); git(shop, "config", "user.email", "alex@localhost"); git(shop, "add", "."); git(shop, "commit", "-qm", "départ");
store.registerFolder(shop, "api"); store.joinProject("s", shop);
const web = copies.create(shop, "web"); store.registerFolder(web, "web"); store.joinProject("s", web); store.upsertAgent("web", { copyOf: { path: shop, name: "api" } });
const see = (id) => store.tasks("s").find((t) => t.id === id), set = (id, status, by = see(id).assignee) => store.changeTask("s", id, { status }, by).task.status, count = (...ids) => ids.map((id) => see(id).changes?.files ?? 0);
const start = async (title, assignee) => { await new Promise((r) => setTimeout(r, 15)); const t = store.addTask("s", { title, assignee, created_by: "user" }); store.announceTask("s", t, "user"); return t.id; };
const go = async (title, who) => { const id = await start(title, who); set(id, "doing"); return id; }, done = (id) => { if (set(id, "done") !== "done") assert.equal(set(id, "done"), "done"); }; // une seule fois en plus, si le travail d'un autre vient d'arriver

// ---- Dans une copie : la première est acceptée alors que la suivante est à moitié faite
const un = await go("Une", "web"); write(web, "une.txt", "1\n"); set(un, "review");
const deux = await go("Deux", "web"); write(web, "deux.txt", "à moitié\n");
assert.equal(set(un, "done", "user"), "done"); assert.deepEqual([ls(shop), count(un)], ["a une", [1]]);
write(web, "deux.txt", "2\n"); done(deux); assert.deepEqual([ls(shop), count(deux)], ["a deux une", [1]]);

// ---- La suivante finie d'abord : ce qui est rendu part avec elle, elle peut s'appuyer dessus
const trois = await go("Trois", "web"); write(web, "trois.txt", "1\n"); set(trois, "review");
const quatre = await go("Quatre", "web"); write(web, "quatre.txt", "1\n"); done(quatre);
assert.equal(ls(shop), "a deux quatre trois une"); set(trois, "done", "user"); assert.deepEqual(count(trois, quatre), [1, 1]);

// ---- Une urgente au milieu d'une autre, et un voisin qui finit : le brouillon reste, personne ne compte le travail d'un autre
const cinq = await go("Cinq", "web"); write(web, "cinq.txt", "à moitié\n");
const jamais = await start("Jamais commencée", "web"), six = await go("Six", "web"), voisin = await go("Voisin", "api");
write(shop, "voisin.txt", "1\n"); done(voisin); write(web, "six.txt", "1\n"); done(six);
assert.equal(ls(shop), "a deux quatre six trois une voisin");
set(jamais, "done", "user"); assert.deepEqual([ls(shop), count(jamais)], ["a deux quatre six trois une voisin", [0]], "fermée sans avoir commencé : elle ne ramène pas ce qu'il écrit pour une autre");
write(web, "cinq.txt", "1\n"); done(cinq); assert.deepEqual([ls(shop), count(cinq, six, voisin)], ["a cinq deux quatre six trois une voisin", [1, 1, 1]]);

// ---- Renvoyée alors que la suivante est en cours : seule la correction compte
const sept = await go("Sept", "web"); write(web, "sept.txt", "1\n"); set(sept, "review");
store.updateTask("s", sept, { review: { state: "done", round: 1, tree: see(sept).end.tree, from: see(sept).base.tree, findings: [{ id: 1, open: true, severity: "grave", title: "Faux", file: "sept.txt" }] } });
const huit = await go("Huit", "web"); write(web, "huit.txt", "à moitié\n");
assert.equal((await review.sendBack("s", sept, { findings: [1] })).status, "doing");
assert.equal((await review.taskDiff("s", sept)).stale, false, "rien de corrigé encore : le brouillon de la suivante n'en est pas un");
write(web, "sept.txt", "2\n"); assert.equal((await review.taskDiff("s", sept)).stale, true);
set(sept, "review"); assert.deepEqual([count(sept), set(sept, "done", "user"), ls(shop).includes("huit")], [[1], "done", false]);
write(web, "huit.txt", "1\n"); done(huit); assert.deepEqual([ls(shop).includes("huit"), count(huit)], [true, [1]]);

// ---- Dans le dossier même : ce qui est rendu est chez les autres avant d'être accepté, ce qui s'écrit n'y est pas
const neuf = await go("Neuf", "api"); write(shop, "neuf.txt", "1\n"); set(neuf, "review");
const dix = await go("Dix", "web"); assert.ok(ls(web).includes("neuf")); write(web, "dix.txt", "1\n"); done(dix);
assert.deepEqual((await review.taskDiff("s", neuf)).files.map((f) => f.path), ["neuf.txt"], "ce qui entre pendant qu'elle attend n'est pas à elle");
const onze = await go("Onze", "api"); write(shop, "onze.txt", "à moitié\n"); const urgente = await go("Urgente", "api"); write(shop, "urgente.txt", "1\n"); done(urgente);
const lit = await go("Lit", "web"); assert.deepEqual(["urgente", "onze"].map((f) => ls(web).split(" ").includes(f)), [true, false]); done(lit);
// ---- Une tâche finie, renvoyée avec des remarques : elle ne disparaît pas chez les autres, sa correction oui
await review.sendBack("s", urgente, { comment: "encore un détail" }); write(shop, "urgente.txt", "à moitié\n");
const autre = await go("Autre", "web"); write(web, "autre.txt", "1\n"); done(autre);
assert.deepEqual([fs.readFileSync(path.join(web, "urgente.txt"), "utf8").trim(), ls(web).split(" ").includes("onze"), count(autre)], ["1", false, [1]]);
write(shop, "urgente.txt", "2\n"); done(urgente); write(shop, "onze.txt", "1\n"); done(onze); set(neuf, "done", "user");
assert.deepEqual(count(neuf, onze, urgente), [1, 1, 1]);
const fin = await go("Fin", "web"); assert.deepEqual(ls(web), ls(shop)); assert.equal(fs.readFileSync(path.join(web, "urgente.txt"), "utf8").trim(), "2"); done(fin);

// ---- Modifiée depuis un autre ordinateur, qui n'a qu'une vieille image de ce qui touche à git : elle reste celle de la machine de l'agent
const la = see(fin); store.mergeTasks("s", [{ ...la, title: "Renommée là-bas", base: { tree: "vieux" }, waits: { files: ["a.txt"], by: ["api"] }, updated: new Date(Date.now() + 1000).toISOString() }]);
assert.deepEqual([see(fin).title, see(fin).base, see(fin).waits ?? null], ["Renommée là-bas", la.base, null]);

// ---- Git d'avant 2.45 : pas de fusion d'un seul appel, le même résultat par l'autre chemin (un départ inconnu y mène)
const head = treeOf(shop), tree = (f, s) => { write(shop, f, s); git(shop, "add", f); const t = git(shop, "write-tree"); git(shop, "reset", "-q", "--hard"); return t; }, x = tree("a.txt", "2\n"), y = tree("neuve.txt", "1\n"), z = tree("a.txt", "3\n");
assert.deepEqual([merge(shop, "0".repeat(40), x, y), merge(shop, "0".repeat(40), x, z).clash], [merge(shop, head, x, y), ["a.txt"]]);

console.log("✓ croisees OK");
setTimeout(() => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch { /* temporaire */ } process.exit(); }, 300);
