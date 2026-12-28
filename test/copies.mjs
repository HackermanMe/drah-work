// Plusieurs agents sur un même dossier : chacun sa copie git, le travail fini revient sans commit ni branche, un conflit se règle dans la copie.
// Vrais dépôts git, faux Claude Code, stockage isolé.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const fake = (n) => path.join(path.dirname(fileURLToPath(import.meta.url)), "fake", n), tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "drah-copies-"))), at = (...p) => path.join(tmp, ...p);
fs.mkdirSync(at("vrai")); fs.symlinkSync(at("vrai"), at("data"), "junction"); // les copies sont rangées dans un dossier atteint par un lien
Object.assign(process.env, { DRAH_DIR: at("data"), DRAH_NO_SCOPE: "1", DRAH_NO_TELEGRAM: "1", DRAH_NO_DAEMON: "1", DRAH_PORT: String(20000 + (process.pid % 20000)), CLAUDE_CONFIG_DIR: at("claude"), DRAH_CLAUDE_BIN: fake("claude.mjs"), FAKE_OUT: at("appels.jsonl"), FAKE_LIMIT: at("limite") });
const store = await import("../src/store.js"), copies = await import("../src/copies.js"), runtime = await import("../src/runtime.js");
const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8" }).trim(), write = (d, f, s) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), s); }, read = (d, f) => fs.readFileSync(path.join(d, f), "utf8").replaceAll("\r\n", "\n");
const has = (d, f) => fs.existsSync(path.join(d, f)), lines = (...l) => `${l.join("\n")}\n`, until = async (what, fn, ms = 20_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); } throw new Error(`délai dépassé : ${what}`); };

const shop = at("shop"), page = Array.from({ length: 30 }, (_, i) => `ligne ${i + 1}`);
write(shop, "web/page.txt", lines(...page)); write(shop, "web/vieux.txt", "à retirer\n"); write(shop, ".gitignore", ".env\nnode_modules/\n");
git(shop, "init", "-q"); git(shop, "config", "user.name", "t"); git(shop, "config", "user.email", "t@localhost"); git(shop, "add", "."); git(shop, "commit", "-qm", "départ");
write(shop, "web/brouillon.txt", "pas encore commité\n"); write(shop, ".env", "CLE=1\n"); write(shop, ".worktreeinclude", ".env\n"); write(shop, "node_modules/x/index.js", "1");
git(shop, "add", "web/brouillon.txt"); // préparé par l'utilisateur : son index ne doit pas bouger
const first = store.registerFolder(path.join(shop, "web")); store.joinProject("shop", path.join(shop, "web"));
const index = () => git(shop, "diff", "--cached", "--name-status"), before = { index: index(), head: git(shop, "rev-parse", "HEAD"), branches: git(shop, "branch", "-a") };

// ---- La copie part du travail en cours, avec les seuls fichiers ignorés que le projet demande
const second = await runtime.launchCopy({ cwd: path.join(shop, "web"), as: "designer", project: "shop", start: false }), copy = store.agent(second).cwd, top = path.join(copy, "..");
assert.equal(second, "web-designer");
assert.deepEqual([read(copy, "brouillon.txt"), has(top, ".env"), has(top, "node_modules")], ["pas encore commité\n", true, false]);
assert.deepEqual(store.agent(second).copyOf, { path: path.join(shop, "web"), name: first });
assert.equal(store.agent(first).cwd, path.join(shop, "web"), "le premier agent n'est pas touché");
assert.equal(store.agent(second).project, "shop");
const third = await runtime.launchCopy({ cwd: copy, project: "shop", start: false });
assert.deepEqual([third, copies.of(third).of], ["web-2", shop], "copie d'une copie : même dossier d'origine");

// ---- Une tâche : le travail ne revient qu'à « Terminé », fusionné avec celui des autres, sans commit
const task = (title, assignee) => { const t = store.addTask("shop", { title, assignee, created_by: "user" }); store.announceTask("shop", t, "user"); return t; };
const t1 = task("Bas de page", second);
store.changeTask("shop", t1.id, { status: "doing" }, second);
write(copy, "page.txt", lines(...page.slice(0, 29), "ligne 30 du designer")); write(copy, "neuf.txt", "nouveau\n"); fs.rmSync(path.join(copy, "vieux.txt"));
write(shop, "web/page.txt", lines("ligne 1 du premier", ...page.slice(1)));
// Le dossier d'origine a changé pendant ce temps : il le reçoit et refait ses tests sur l'ensemble avant de rendre. Une seule fois.
const again = store.changeTask("shop", t1.id, { status: "review" }, second);
assert.deepEqual([again.task.status, again.retest, again.clash], ["doing", ["web/page.txt"], undefined]);
assert.equal(read(copy, "page.txt"), lines("ligne 1 du premier", ...page.slice(1, 29), "ligne 30 du designer"), "il teste ce qui arrivera vraiment");
assert.match(store.retestText(again.retest), /web\/page\.txt/);
assert.equal(store.changeTask("shop", t1.id, { status: "review" }, second).task.status, "review");
assert.equal(has(shop, "web/neuf.txt"), false, "à relire : rien ne bouge encore");
const done = store.changeTask("shop", t1.id, { status: "done" }, "user");
assert.equal(done.task.status, "done");
assert.equal(read(shop, "web/page.txt"), lines("ligne 1 du premier", ...page.slice(1, 29), "ligne 30 du designer"), "les deux changements y sont");
assert.deepEqual([read(shop, "web/neuf.txt"), has(shop, "web/vieux.txt"), has(shop, ".env")], ["nouveau\n", false, true]);
assert.deepEqual({ index: index(), head: git(shop, "rev-parse", "HEAD"), branches: git(shop, "branch", "-a") }, before, "ni commit, ni branche, ni index");
assert.equal(done.task.changes.files, 3, "la relecture ne montre que son travail");

// ---- Il commence une tâche : il reçoit d'abord ce que les autres ont fait, commits compris
git(shop, "add", "-A"); git(shop, "commit", "-qm", "suite"); write(shop, "web/api.txt", "du premier\n");
const t2 = task("Haut de page", second);
assert.deepEqual([read(copy, "api.txt"), read(copy, "page.txt").split("\n")[0]], ["du premier\n", "ligne 1 du premier"]);
assert.equal(git(copy, "rev-parse", "HEAD"), git(shop, "rev-parse", "HEAD"));
assert.equal(git(copy, "status", "--porcelain", "."), "?? web/api.txt");

// ---- Même ligne changée des deux côtés : la tâche reste ouverte, il règle le conflit chez lui
store.changeTask("shop", t2.id, { status: "doing" }, second);
write(copy, "page.txt", read(copy, "page.txt").replace("ligne 1 du premier", "titre du designer")); write(shop, "web/page.txt", read(shop, "web/page.txt").replace("ligne 1 du premier", "titre du premier"));
const kept = read(shop, "web/page.txt"), stuck = store.changeTask("shop", t2.id, { status: "done" }, second);
assert.deepEqual([stuck.task.status, stuck.clash, read(shop, "web/page.txt")], ["doing", ["web/page.txt"], kept], "le dossier d'origine n'est pas touché");
assert.match(read(copy, "page.txt"), /<{7} [\s\S]*titre du premier\n={7}\ntitre du designer\n>{7} /);
assert.deepEqual(store.changeTask("shop", t2.id, { status: "done" }, second).clash, ["web/page.txt"], "les marques y sont encore");
write(copy, "page.txt", read(copy, "page.txt").replace(/<{7}[\s\S]*?>{7}[^\n]*/, "titre des deux"));
assert.equal(store.changeTask("shop", t2.id, { status: "done" }, second).task.status, "done");
assert.equal(read(shop, "web/page.txt").split("\n")[0], "titre des deux");

// ---- Accepté par l'utilisateur alors que ça coince : l'agent est prévenu, la tâche repasse en cours
const t3 = task("Encore le titre", second);
write(copy, "page.txt", read(copy, "page.txt").replace("titre des deux", "A")); write(shop, "web/page.txt", read(shop, "web/page.txt").replace("titre des deux", "B"));
assert.equal(store.changeTask("shop", t3.id, { status: "done" }, "user").task.status, "doing");
assert.ok(store.unread(second).some((m) => m.from === store.SYSTEM && /web\/page\.txt/.test(m.text)) && store.shouldWake(store.unread(second), second));
write(copy, "page.txt", read(copy, "page.txt").replace(/<{7}[\s\S]*?>{7}[^\n]*/, "C")); store.changeTask("shop", t3.id, { status: "done" }, second);
store.markRead(second, store.unread(second).map((m) => m.id));

// ---- Demandé dans la discussion, sans tâche : revient en fin de tour
runtime.startDelivery();
runtime.get(second).start();
await until("agent prêt", () => runtime.get(second).state === "idle");
write(copy, "discussion.txt", "fait en passant\n");
store.send({ from: "user", to: [second], text: "Ajoute une note" }); runtime.flushQueue(second);
await until("retour en fin de tour", () => has(shop, "web/discussion.txt"));

// ---- Retiré : sa copie part avec lui, sauf s'il y reste du travail. Un lien vers un autre dossier n'emporte pas ce qu'il montre.
const other = copies.of(third).dir; // web-2
write(other, "web/oubli.txt", "pas ramené\n");
assert.deepEqual([copies.pending(third), copies.drop(third), has(other, "web/oubli.txt")], [true, other, true]);
fs.rmSync(path.join(other, "web/oubli.txt"));
// Un fichier au nom d'un dossier que git ne suit pas : refusé, plutôt que d'effacer ce dossier.
write(other, "node_modules", "pas un dossier\n"); assert.throws(() => copies.bring(third)); assert.ok(has(shop, "node_modules/x/index.js"));
// Relié à celui d'origine pour ne pas le réinstaller : ce n'est pas du travail, et le vrai dossier reste en place. Sous macOS et Linux, « node_modules/ » n'ignore pas un lien.
fs.rmSync(path.join(other, "node_modules")); fs.symlinkSync(path.join(shop, "node_modules"), path.join(other, "node_modules"), "junction");
write(other, "web/avec-lien.txt", "1\n"); copies.bring(third);
assert.deepEqual([has(shop, "web/avec-lien.txt"), fs.lstatSync(path.join(shop, "node_modules")).isDirectory(), has(other, "node_modules/x/index.js")], [true, true, true]);
assert.deepEqual([copies.drop(third), fs.existsSync(other), has(shop, "node_modules/x/index.js"), copies.of(third)], [null, false, true, null]);
assert.doesNotMatch(git(shop, "worktree", "list"), /web-2/);

// ---- Tâche partagée menée depuis une copie : à la dernière part, le travail de tous y est avant qu'il vérifie l'ensemble. Une branche changée entre-temps ne gêne pas.
git(shop, "add", "-A"); git(shop, "commit", "-qm", "avant la tâche partagée"); git(shop, "checkout", "-qb", "autre");
const main = store.addTask("shop", { title: "Ensemble", assignee: second, with: [first], created_by: "user", status: "doing" }), part = store.addTask("shop", { title: "Part", assignee: first, created_by: second, part_of: main.id });
store.announceTask("shop", part, second);
write(shop, "web/part.txt", "du premier\n"); store.changeTask("shop", part.id, { status: "done" }, first);
assert.equal(read(copy, "part.txt"), "du premier\n");
assert.ok(store.unread(second).some((m) => m.about?.task === main.id), "il est appelé pour vérifier");
write(copy, "colle.txt", "assemblé\n");
assert.equal(store.changeTask("shop", main.id, { status: "done" }, second).task.status, "done", "rien n'a changé depuis : pas de second passage");
assert.deepEqual([read(shop, "web/colle.txt"), git(shop, "branch", "--show-current")], ["assemblé\n", "autre"]);

// ---- Avec un testeur dans l'équipe : le travail revient dans le dossier avant son passage, pour qu'il teste ce qui y est vraiment
fs.mkdirSync(at("essais-qa")); store.registerFolder(at("essais-qa"), "qa"); store.joinProject("shop", at("essais-qa")); store.upsertAgent("qa", { job: "tests" });
const tested = store.addTask("shop", { title: "Testée", assignee: second, with: ["qa"], created_by: "user", status: "doing" });
write(copy, "teste.txt", "1\n");
assert.deepEqual([store.changeTask("shop", tested.id, { status: "done" }, second).checking, has(shop, "web/teste.txt")], ["qa", true]);
write(copy, "pas-fini.txt", "suite\n"); // il est déjà passé à autre chose
store.changeTask("shop", store.tasks("shop").find((t) => t.check_of === tested.id).id, { status: "done" }, "qa");
assert.deepEqual([store.tasks("shop").find((t) => t.id === tested.id).status, has(shop, "web/pas-fini.txt")], ["done", false], "l'accord du testeur ne ramène pas un travail en cours");
fs.rmSync(path.join(copy, "pas-fini.txt"));

// ---- Occupé sur une tâche : la suivante lui dit de finir d'abord
const busy = task("Longue", second); store.changeTask("shop", busy.id, { status: "doing" }, second); task("Suivante", second);
assert.match(store.unread(second).at(-1).text, new RegExp(`#${busy.id} `));

// ---- Dossier sans git ou sans commit : on dit quoi faire, ou on le fait si l'utilisateur accepte
const bare = at("nu"); fs.mkdirSync(bare); store.registerFolder(bare);
await assert.rejects(runtime.launchCopy({ cwd: bare, start: false }), /git init/);
git(bare, "init", "-q");
await assert.rejects(runtime.launchCopy({ cwd: bare, start: false }), /git init/);
fs.rmSync(path.join(bare, ".git"), { recursive: true, force: true });
write(bare, "app.js", "1\n"); write(bare, ".env", "CLE=1\n"); write(bare, "node_modules/x.js", "1");
const added = await runtime.launchCopy({ cwd: bare, start: false, track: true });
assert.deepEqual([git(bare, "ls-files"), git(bare, "rev-list", "--count", "HEAD"), has(store.agent(added).cwd, "app.js"), has(store.agent(added).cwd, ".env")], [".gitignore\napp.js", "1", true, false]);

runtime.stopAll();
console.log("✓ copies OK");
setTimeout(() => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch { /* temporaire */ } process.exit(); }, 1500);
