// Relecture : ce que la tâche a changé, le relecteur, le renvoi à l'agent, l'automatique et le contrat. Vrais dépôts git, faux relecteur.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync, fork } from "node:child_process";
import { fileURLToPath } from "node:url";

// Deux moitiés indépendantes, lancées ensemble : chacune a son dossier, son port et ses dépôts.
const part = process.argv[2];
if (!part) {
  const codes = await Promise.all(["demande", "auto"].map((p) => new Promise((ok) => fork(fileURLToPath(import.meta.url), [p]).on("exit", ok))));
  if (codes.some((c) => c !== 0)) process.exit(1);
  console.log("✓ relecture OK");
  process.exit(0);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-relecture-"));
const OUT = path.join(tmp, "relecteur.jsonl");
Object.assign(process.env, { DRAH_DIR: path.join(tmp, "data"), DRAH_NO_SCOPE: "1", DRAH_NO_TELEGRAM: "1", DRAH_PORT: String(20000 + (process.pid % 20000)),
  DRAH_CLAUDE_BIN: path.join(here, "fake", "claude-live.mjs"), FAKE_OUT: path.join(tmp, "recu.jsonl"), DRAH_REVIEW_BIN: path.join(here, "fake", "claude-review.mjs"), DRAH_REVIEW_OUT: OUT });
delete process.env.DRAH_AGENT;
const store = await import("../src/store.js");
const { samePath } = await import("../src/home.js");
const runtime = await import("../src/runtime.js");
const review = await import("../src/review.js");
const { startHub } = await import("../src/hub.js");
const { call } = await import("../src/client.js");
await startHub();

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 30_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await pause(40); } throw new Error(`délai dépassé : ${what}`); };
const P = "shop", get = (t) => store.tasks(P).find((x) => x.id === t.id);
const replies = (...list) => fs.writeFileSync(`${OUT}.reponses`, JSON.stringify(list));
const asked = () => (fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8").split("\n").slice(0, -1).map((l) => JSON.parse(l)) : []);
const git = (d, ...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "core.autocrlf=false", ...a], { cwd: d, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const mk = (n, files) => { const d = path.join(tmp, n); fs.mkdirSync(d); for (const [f, c] of Object.entries(files)) fs.writeFileSync(path.join(d, f), c); git(d, "init", "-q"); git(d, "add", "-A"); git(d, "commit", "-qm", "départ"); return d; };
const write = (d, f, c) => fs.writeFileSync(path.join(d, f), c);
const reviewed = (t, round) => until(`relecture ${round} de #${t.id}`, () => { review.tick(); const r = get(t).review; return r?.state === "done" && r.round === round && r; });
const inbox = (n) => store.unread(n).filter((m) => store.shouldWake([m]));
const clean = { summary: "Rien à signaler.", contract: "respecte", previous: [], findings: [] };
const bug = (over = {}) => ({ summary: "Un problème.", contract: "ecart", previous: [], findings: [{ file: "a.js", line: 2, severity: "grave", title: "Total faux", scenario: "Deux articles à 10 : 0 au lieu de 20.", ...over }] });

const API = mk("api", { "a.js": "un\ndeux\ntrois\n", "vieux.js": "x\n" }), WEB = mk("web", { "page.js": "page\n" });
const api = runtime.launch({ cwd: API, project: P, start: false }), web = runtime.launch({ cwd: WEB, project: P, start: false });
for (const n of [api, web]) store.upsertAgent(n, { hosted: false }); // le test joue le rôle des agents
store.noteSet(P, "panier", "GET /panier → { total }", api);
const task = (title, over = {}) => { const t = store.addTask(P, { title, assignee: api, created_by: "user", ...over }); store.announceTask(P, t, "user"); return t; };

let msg;
if (part === "demande") {
// 1. Le diff montre ce que la tâche a changé, rien de plus : ni le travail non commité d'avant, ni les secrets, commits compris.
write(API, "avant.js", "déjà là\n");
const objects = git(API, "count-objects"), status = git(API, "status", "--porcelain");
const t1 = task("Calcul du total", { contract: "panier" });
assert.ok(get(t1).base.tree, "pas de photo au début de la tâche");
assert.equal(git(API, "count-objects") + git(API, "status", "--porcelain"), objects + status, "le dépôt de l'utilisateur a été touché");
store.changeTask(P, t1.id, { status: "doing" }, api);
write(API, "a.js", "un\nDEUX\ntrois\n"); write(API, "été neuf.js", "n\n"); write(API, ".env", "CLE=secrete\n");
git(API, "add", "a.js"); git(API, "commit", "-qm", "pendant la tâche");
let r = store.changeTask(P, t1.id, { status: "review" }, api);
assert.equal(r.reviewing, false, "relecture lancée sans qu'on la demande");
assert.deepEqual(get(t1).changes, { files: 2, add: 2, del: 1 });
let d = await review.taskDiff(P, t1.id);
assert.deepEqual([d.since, d.files.map((f) => `${f.status} ${f.path}`).sort()], ["task", ["added été neuf.js", "modified a.js"]]);

// 2. À la demande : le relecteur est en lecture seule, hors de l'équipe, et reçoit tâche, contrat, lignes numérotées et l'autre côté.
store.addTask(P, { title: "Page panier", assignee: web, created_by: "user", contract: "panier" });
replies(bug(), { summary: "Corrigé.", contract: "respecte", previous: [{ id: 1, fixed: true, why: "La somme est faite." }], findings: [] });
await call("/api/tasks/review", { project: P, id: t1.id });
let rv = await reviewed(t1, 1);
let q = asked().at(-1);
assert.deepEqual([q.args[q.args.indexOf("--tools") + 1], q.agent, samePath(q.cwd, API)], ["Read,Grep,Glob", null, true]);
assert.ok(q.args.includes("--strict-mcp-config") && q.args.slice(q.args.indexOf("--add-dir")).includes(WEB), "l'autre côté du contrat n'est pas lisible");
for (const s of ["Calcul du total", "GET /panier", "+    2 DEUX", "-      deux", "Page panier"]) assert.ok(q.prompt.includes(s), `absent du message au relecteur : ${s}`);
assert.ok(!q.prompt.includes("secrete") && !q.prompt.includes("avant.js"), "secret ou travail d'avant envoyé au relecteur");
assert.deepEqual([rv.findings.length, rv.contract, rv.cost, get(t1).status], [1, "ecart", 0.05, "review"]);
assert.equal(store.agent(api).cost, 0.05, "coût de la relecture non compté");
await assert.rejects(call("/api/tasks/review", { project: P, id: t1.id }), /Rien n'a changé/, "deuxième relecture payée pour rien");

// 3. Renvoi : problème choisi, remarque sur une ligne, commentaire. Une seule vérification ensuite, puis l'utilisateur décide.
await assert.rejects(call("/api/tasks/back", { project: P, id: t1.id }), /Choisis un problème/);
store.markRead(api, store.unread(api).map((m) => m.id));
await call("/api/tasks/back", { project: P, id: t1.id, findings: [1], remarks: [{ file: "été neuf.js", line: 1, text: "Renomme ce fichier" }], comment: "Reste simple." });
[msg] = inbox(api);
for (const s of ["`a.js:2` — Total faux", "Deux articles à 10", "`été neuf.js:1` — Renomme ce fichier", "Reste simple.", `id=${t1.id}, status="review"`]) assert.ok(msg.text.includes(s), `absent du renvoi : ${s}`);
assert.equal(get(t1).status, "doing");
write(API, "a.js", "un\nDEUX\ntrois\nquatre\n");
r = store.changeTask(P, t1.id, { status: "done", comment: "Somme corrigée." }, api);
assert.deepEqual([r.reviewing, r.task.status], [true, "review"], "correction acceptée sans vérification");
rv = await reviewed(t1, 2);
q = asked().at(-1);
assert.ok(q.prompt.includes("Somme corrigée.") && q.prompt.includes("+    4 quatre") && !q.prompt.includes("DEUX\n-"), "la vérification doit porter sur la correction");
assert.deepEqual([rv.findings[0].open, get(t1).status, rv.cost], [false, "review", 0.1]);
assert.equal(asked().length, 2);
// Accepter fige les modifications : la suite du travail n'y apparaît pas.
await call("/api/tasks/update", { project: P, id: t1.id, patch: { status: "done" } });
write(API, "a.js", "tout changé\n");
assert.ok(!(await review.taskDiff(P, t1.id)).files.some((f) => f.patch.includes("tout changé")));

// 4. Deux tâches livrées ensemble : la seconde ne s'attribue pas le travail de la première.
const [x, y] = [task("Première"), task("Seconde")];
store.changeTask(P, x.id, { status: "doing" }, api); write(API, "x.js", "x\n"); store.changeTask(P, x.id, { status: "review" }, api);
store.changeTask(P, y.id, { status: "doing" }, api); write(API, "y.js", "y\n"); store.changeTask(P, y.id, { status: "done" }, api);
assert.deepEqual((await Promise.all([x, y].map((t) => review.taskDiff(P, t.id)))).map((d) => d.files.map((f) => f.path)), [["x.js"], ["y.js"]]);

} else {
// 5. Automatique : grave → l'agent corrige → vérifié → terminé tout seul, et la tâche suivante part à ce moment-là.
await call("/api/projects/update", { name: P, review: "auto" });
const t2 = task("Remise"), next = store.addTask(P, { title: "Afficher la remise", assignee: web, created_by: "user", depends_on: [t2.id] });
replies(bug({ title: "Remise négative" }), { ...clean, previous: [{ id: 1, fixed: true, why: "ok" }] });
store.markRead(api, store.unread(api).map((m) => m.id)); store.markRead(web, store.unread(web).map((m) => m.id));
write(API, "remise.js", "r\n");
assert.equal(store.changeTask(P, t2.id, { status: "done" }, api).task.status, "review");
assert.equal(inbox(web).length, 0, "tâche suivante livrée avant la relecture");
const suite = task("Suite"); store.changeTask(P, suite.id, { status: "doing" }, api); write(API, "suite.js", "brouillon\n"); // l'agent n'attend pas : il est déjà sur une autre
store.markRead(api, store.unread(api).map((m) => m.id));
await until("renvoi automatique", () => { review.tick(); return get(t2).status === "doing"; });
[msg] = inbox(api);
assert.ok(msg.from === store.REVIEWER && msg.text.includes("Remise négative"));
write(API, "remise.js", "r2\n");
store.changeTask(P, t2.id, { status: "done" }, api);
await until("acceptation automatique", () => { review.tick(); return get(t2).status === "done"; });
const reread = asked().at(-1).prompt;
assert.ok(reread.includes("r2") && !reread.includes("suite.js"), "la vérification lit la correction, pas le brouillon de la tâche suivante");
assert.deepEqual((await review.taskDiff(P, t2.id)).files.map((f) => f.path), ["remise.js"]);
store.changeTask(P, suite.id, { status: "done" }, "user"); assert.equal(get(suite).changes.files, 1);
await until("tâche suivante débloquée", () => inbox(web).some((m) => m.text.includes(`#${next.id}`)));

// 6. Toujours faux après une correction : la décision revient à l'utilisateur, avec des réponses prêtes. Trancher dans le tableau ferme la question.
const t3 = task("Taxe");
replies(bug(), { ...bug({ line: 4 }), previous: [{ id: 1, fixed: false, why: "Toujours zéro." }] }); // redit le même problème, deux lignes plus bas
write(API, "taxe.js", "1\n"); store.changeTask(P, t3.id, { status: "done" }, api);
await until("renvoi", () => { review.tick(); return get(t3).status === "doing"; });
write(API, "taxe.js", "2\n"); store.changeTask(P, t3.id, { status: "done" }, api);
const ask = await until("question à l'utilisateur", () => { review.tick(); return store.allMessages().find((m) => m.type === "help" && m.text.includes(`#${t3.id}`)); });
assert.equal(get(t3).review.findings.length, 1, "problème annoncé deux fois");
assert.ok(ask.options.length === 2 && store.isOpenQuestion(ask) && get(t3).status === "review");
store.markRead(api, store.unread(api).map((m) => m.id));
await call("/api/tasks/update", { project: P, id: t3.id, patch: { status: "done" } });
assert.equal(store.isOpenQuestion(ask), false, "question restée ouverte");
assert.equal(inbox(api).length, 0, "agent réveillé pour rien");

// 7. Mineur seulement : terminé sans tour de plus. Rien changé : terminé sans relecteur. Relecteur en panne : l'utilisateur est prévenu.
const t4 = task("Libellé"); replies(bug({ severity: "mineur" })); write(API, "l.js", "1\n");
store.changeTask(P, t4.id, { status: "done" }, api);
await until("mineur accepté", () => { review.tick(); return get(t4).status === "done"; });
assert.equal(get(t4).review.findings[0].open, true);
// Renvoyée avec une simple remarque, rendue sans rien changer : pas de deuxième relecture payée pour le même code.
await call("/api/tasks/back", { project: P, id: t4.id, comment: "Vérifie le libellé." });
const paid = asked().length, same = store.changeTask(P, t4.id, { status: "review", comment: "Déjà correct." }, api);
review.tick();
assert.deepEqual([same.reviewing, same.task.status, asked().length], [false, "review", paid], "même code relu deux fois");
const n = asked().length, t5 = task("Réponse sans code");
assert.equal(store.changeTask(P, t5.id, { status: "done" }, api).task.status, "done");
assert.equal(asked().length, n);
const t6 = task("Panne"); replies("vide"); write(API, "p.js", "1\n"); store.changeTask(P, t6.id, { status: "done" }, api);
await until("panne signalée", () => { review.tick(); return store.allMessages().some((m) => m.type === "help" && m.text.includes(`#${t6.id}`) && m.text.includes("Limite d'utilisation")); });
assert.deepEqual([get(t6).status, get(t6).review.state], ["review", "error"]);
assert.equal(store.changeTask(P, t6.id, { status: "done" }, api).task.status, "done", "tâche bloquée pour toujours");

// 8. Arrêt à la demande, et reprise d'une relecture coupée par un redémarrage du moteur.
const t7 = task("Longue"); replies("lent", clean); write(API, "q.js", "1\n"); store.changeTask(P, t7.id, { status: "done" }, api);
await until("relecture en cours", () => { review.tick(); return get(t7).review.state === "running" && asked().length === n + 2; });
await call("/api/tasks/review", { project: P, id: t7.id, stop: true });
await until("arrêt", () => get(t7).review.state === "error");
store.updateTask(P, t7.id, { review: { ...get(t7).review, state: "running" } });
review.start();
await until("reprise", () => get(t7).status === "done");

// 9. Contrat : écarts trouvés dans les deux dossiers, transformés en tâches ; une nouvelle version efface la vérification.
replies({ summary: "Un écart.", gaps: [{ agent: web, file: path.join(WEB, "page.js"), line: 1, severity: "grave", title: "Lit « montant »", scenario: "Le contrat dit « total »." }] });
await call("/api/notes/check", { project: P, key: "panier" });
const check = await until("contrat vérifié", () => { const c = store.noteList(P).find((x) => x.key === "panier").check; return c?.state === "done" && c; });
assert.deepEqual([check.gaps[0].agent, check.gaps[0].file, check.sides.sort()], [web, "page.js", [api, web].sort()]);
const { tasks: made } = await call("/api/notes/check", { project: P, key: "panier", fix: true });
const fix = store.tasks(P).find((t) => t.id === made[0]);
assert.ok(made.length === 1 && fix.assignee === web && fix.contract === "panier" && fix.details.includes("montant"));
await assert.rejects(call("/api/notes/check", { project: P, key: "panier", fix: true }), /Aucun écart/, "tâches créées deux fois");
store.noteSet(P, "panier", "v2", api);
assert.equal(store.noteList(P).find((x) => x.key === "panier").check, null);

}

// 10. Dossier sans git : aucune erreur, une explication, et la tâche se termine normalement.
const NU = path.join(tmp, "nu"); fs.mkdirSync(NU);
const nu = runtime.launch({ cwd: NU, project: P, start: false }), t8 = task("Sans git", { assignee: nu });
assert.equal(store.changeTask(P, t8.id, { status: "done" }, nu).task.status, "done");
assert.match((await review.taskDiff(P, t8.id)).error, /git init/);

process.exit(0);
