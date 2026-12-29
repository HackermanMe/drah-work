// Plusieurs agents sur le même dépôt : ce qui est fini circule, ce qui s'écrit reste chez son auteur, et le dernier à finir accorde les lignes communes.
// Vrais dépôts git, aucun outil lancé, stockage isolé.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "drah-separation-"))), at = (...p) => path.join(tmp, ...p);
Object.assign(process.env, { DRAH_DIR: at("data"), DRAH_NO_SCOPE: "1", DRAH_NO_TELEGRAM: "1", DRAH_NO_DAEMON: "1", DRAH_PORT: String(20000 + (process.pid % 20000)), CLAUDE_CONFIG_DIR: at("claude") });
const store = await import("../src/store.js"), copies = await import("../src/copies.js");
const git = (cwd, ...a) => execFileSync("git", a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(), lines = (...l) => `${l.join("\n")}\n`;
const write = (d, f, s) => { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), s); };
const read = (d, f) => { try { return fs.readFileSync(path.join(d, f), "utf8").replaceAll("\r\n", "\n"); } catch { return null; } };
const kept = () => Object.keys(store.readJson(at("data", "copies.json"), {})).filter((k) => /^[@~]/.test(k));
const repo = (name, files) => {
  const dir = at(name);
  for (const [f, s] of Object.entries(files)) write(dir, f, s);
  git(dir, "init", "-q", "-b", "main"); git(dir, "config", "user.name", "Alex"); git(dir, "config", "user.email", "alex@localhost"); git(dir, "add", "."); git(dir, "commit", "-qm", "départ");
  return dir;
};
const agent = (dir, name, project) => { store.registerFolder(dir, name); store.joinProject(project, dir); return name; };
// Un agent de plus dans un dossier déjà occupé, comme runtime.launchCopy, sans lancer d'outil.
const mate = (host, name, project) => {
  const dir = copies.create(store.agent(host).cwd, name);
  agent(dir, name, project); store.upsertAgent(name, { copyOf: { path: store.agent(host).cwd, name: host } });
  return dir;
};
const card = (project, title, assignee, more = {}) => { const t = store.addTask(project, { title, assignee, created_by: "user", ...more }); store.announceTask(project, t, "user"); return t.id; };
const go = (project, id, by) => store.changeTask(project, id, { status: "doing" }, by), close = (project, id, by) => store.changeTask(project, id, { status: "done" }, by), see = (project, id) => store.tasks(project).find((t) => t.id === id);

// ---------- Une part chacun, dans le même dépôt ----------
const prix = ["// prix", "function total(l) {", "  return l.length;", "}", "", "", "", "", "// fin"], shop = repo("boutique", { "prix.js": lines(...prix), "page.js": lines("page"), "notes.md": lines("notes") });
agent(shop, "api", "s");
const web = mate("api", "web", "s");
const main = card("s", "Remise", "api", { with: ["web"] }); go("s", main, "api");
const calcul = card("s", "Calcul", "api", { part_of: main, created_by: "api" }), page = card("s", "Page", "web", { part_of: main, created_by: "api" });
go("s", calcul, "api"); go("s", page, "web");
// Le brouillon d'api, à moitié fait, ne part pas chez web, qui finit sans rien retester. Son travail à lui entre tout de suite, sans gêner api.
write(shop, "prix.js", lines(...prix.with(2, "  return pasFini(;"))); write(shop, "remise.js", "à moitié\n");
write(web, "page.js", lines("page", "remise")); write(web, "prix.js", lines(...prix.with(8, "// fin, vue par web")));
let r = close("s", page, "web");
assert.deepEqual([r.task.status, r.retest, r.clash, r.task.waits], ["done", undefined, undefined, undefined]);
assert.deepEqual([read(web, "remise.js"), read(web, "prix.js")], [null, lines(...prix.with(8, "// fin, vue par web"))], "rien du brouillon chez lui");
assert.deepEqual([read(shop, "page.js"), read(shop, "prix.js")], [lines("page", "remise"), lines(...prix.with(2, "  return pasFini(;").with(8, "// fin, vue par web"))], "son travail est dans le dossier, à côté du brouillon");
// Un agent de plus part de ce qui est fini, et de rien d'autre.
const mobile = mate("api", "mobile", "s");
assert.deepEqual([read(mobile, "page.js"), read(mobile, "remise.js"), read(mobile, "prix.js")], [lines("page", "remise"), null, lines(...prix.with(8, "// fin, vue par web"))]);
write(shop, "prix.js", lines(...prix.with(2, "  return l.length * 0.9;").with(8, "// fin, vue par web"))); write(shop, "remise.js", "fini\n");
r = close("s", calcul, "api");
assert.deepEqual([r.task.status, r.task.changes], ["done", { files: 2, add: 2, del: 1 }], "sa fiche ne montre que son travail, pas celui de web arrivé entre-temps");
// Toutes les parts rendues : ce qu'il corrige en vérifiant l'ensemble reste un brouillon jusqu'à ce qu'il ferme la tâche.
write(shop, "notes.md", lines("notes", "à moitié"));
const seul = card("s", "Écran", "mobile"); go("s", seul, "mobile");
assert.deepEqual([read(mobile, "remise.js"), read(mobile, "notes.md")], ["fini\n", lines("notes")]);
write(shop, "notes.md", lines("notes", "remise de 10 %"));
r = close("s", main, "api");
assert.deepEqual([r.task.status, r.task.changes.files], ["done", 4], "la tâche montre le travail de tous");

// ---------- Les mêmes lignes : le premier fini attend, le dernier accorde, personne n'est réveillé pour rien ----------
const titre = card("s", "Titre", "api"), couleur = card("s", "Couleur", "web"); go("s", titre, "api"); go("s", couleur, "web");
write(shop, "page.js", lines("page, titre en cours", "remise")); write(web, "page.js", lines("page en bleu", "remise")); write(web, "couleurs.js", "bleu\n");
store.markRead("web", store.unread("web").map((m) => m.id));
r = close("s", couleur, "web");
assert.deepEqual([r.task.status, r.task.waits, r.clash], ["done", { files: ["page.js"], by: ["api"] }, undefined]);
assert.deepEqual([read(shop, "page.js"), read(shop, "couleurs.js")], [lines("page, titre en cours", "remise"), null], "tout ou rien : le dossier n'a pas la moitié d'un travail");
// Les autres, eux, ont déjà ce travail fini. Ce qu'ils finissent à leur tour, sans toucher à ces lignes, entre sans l'attendre.
write(mobile, "ecran.js", "écran\n");
r = close("s", seul, "mobile");
assert.deepEqual([r.task.status, r.retest], ["doing", ["couleurs.js", "notes.md", "page.js"]], "il reteste avec ce que les autres ont fini");
assert.deepEqual([read(mobile, "page.js"), read(mobile, "couleurs.js")], [lines("page en bleu", "remise"), "bleu\n"]);
r = close("s", seul, "mobile");
assert.deepEqual([r.task.status, r.task.waits, read(shop, "ecran.js")], ["done", undefined, "écran\n"]);
assert.deepEqual([read(shop, "page.js"), read(shop, "couleurs.js"), see("s", couleur).waits.by], [lines("page, titre en cours", "remise"), null, ["api"]], "le travail bloqué, lui, attend toujours en entier");
// Une tâche qui dépend de celle qui attend n'entre pas avant elle ; une tâche sur les lignes d'api attend pour elle-même ; la suivante passe encore.
const theme = card("s", "Thème", "mobile", { depends_on: [couleur] }); go("s", theme, "mobile"); write(mobile, "theme.js", "importe couleurs.js\n");
r = close("s", theme, "mobile"); assert.deepEqual([r.task.status, r.task.waits?.by, read(shop, "theme.js")], ["done", ["api"], null]);
write(shop, "notes.md", lines("notes d'api", "remise de 10 %")); const note = card("s", "Note", "mobile"); go("s", note, "mobile"); write(mobile, "notes.md", lines("notes de mobile", "remise de 10 %"));
r = close("s", note, "mobile"); assert.deepEqual([r.task.status, r.task.waits], ["done", { files: ["notes.md"], by: ["api"] }]);
const libre = card("s", "Libre", "web"); store.markRead("web", store.unread("web").map((m) => m.id)); go("s", libre, "web"); write(web, "libre.js", "libre\n"); r = close("s", libre, "web"); if (r.retest) r = close("s", libre, "web");
assert.deepEqual([r.task.status, r.task.waits, r.task.changes.files, read(shop, "libre.js"), read(shop, "theme.js")], ["done", undefined, 1, "libre\n", null]);
const autre = mate("api", "neuf", "s"); assert.deepEqual([read(autre, "libre.js"), read(autre, "theme.js"), read(autre, "page.js")], ["libre\n", "importe couleurs.js\n", lines("page en bleu", "remise")], "un nouveau part de tout ce qui est fini");
// L'utilisateur commite pendant ce temps : rien ne se perd, rien ne change pour ceux qui ont fini.
write(shop, "LISEZMOI.md", "commité\n"); git(shop, "add", "-A"); git(shop, "commit", "-qm", "en passant");
write(shop, "page.js", lines("page, titre final", "remise"));
r = close("s", titre, "api");
assert.deepEqual([r.task.status, r.clash], ["doing", ["notes.md", "page.js"]]); write(shop, "notes.md", lines("notes des deux", "remise de 10 %"));
assert.match(read(shop, "page.js"), /<{7} [^\n]*\npage en bleu\n={7}\npage, titre final\n>{7} [^\n]*\nremise\n/, "d'abord les autres, puis lui");
assert.deepEqual([read(shop, "couleurs.js"), read(shop, "ecran.js"), see("s", couleur).waits, see("s", seul).waits ?? null], ["bleu\n", "écran\n", null, null]);
assert.deepEqual([read(shop, "theme.js"), read(shop, "libre.js"), see("s", theme).waits, see("s", note).waits], ["importe couleurs.js\n", "libre\n", null, null]);
assert.deepEqual(close("s", titre, "api").clash, ["page.js"], "les marques y sont encore");
write(shop, "page.js", lines("page en bleu, titre final", "remise"));
r = close("s", titre, "api");
assert.deepEqual([r.task.status, r.task.changes.files, kept()], ["done", 3, []], "son travail, et ce que l'utilisateur a écrit au même endroit ; ni celui de web, ni celui de mobile");
assert.deepEqual(store.unread("web"), [], "web n'a pas été réveillé");

// ---------- Commité pendant une tâche : ce n'est plus du brouillon, les autres le reçoivent ----------
const long = card("s", "Longue", "api"); go("s", long, "api");
write(shop, "commite.js", "oui\n"); git(shop, "add", "-A"); git(shop, "commit", "-qm", "moitié"); write(shop, "reste.js", "pas encore\n");
const lit = card("s", "Suite", "web"); go("s", lit, "web");
assert.deepEqual([read(web, "commite.js"), read(web, "reste.js"), git(web, "rev-parse", "HEAD") === git(shop, "rev-parse", "HEAD")], ["oui\n", null, true]);

// ---------- Fiche supprimée au milieu : ce qui l'attendait entre, et l'agent accorde ----------
write(shop, "couleurs.js", "vert, à moitié\n"); write(web, "couleurs.js", "rouge\n");
assert.deepEqual(close("s", lit, "web").task.waits?.by, ["api"]);
store.markRead("api", store.unread("api").map((m) => m.id)); store.deleteTask("s", long);
assert.match(read(shop, "couleurs.js"), /<{7} [^\n]*\nrouge\n={7}\nvert, à moitié\n>{7}/);
assert.ok(store.unread("api").some((m) => m.from === store.SYSTEM && /couleurs\.js/.test(m.text)) && store.shouldWake(store.unread("api"), "api"));

// ---------- Sans fiche, à la demande de l'utilisateur : même règle, le temps du tour ----------
store.upsertAgent("api", { hosted: true, runState: "busy", claudePid: process.pid, state: "busy" });
write(shop, "couleurs.js", "rouge et vert\n"); copies.receive("api"); copies.begin("api");
assert.deepEqual(kept(), ["~api"]);
write(shop, "demande.js", "à moitié\n"); write(shop, "page.js", lines("page demandée", "remise"));
const vite = card("s", "Vite", "web"); go("s", vite, "web"); write(web, "vite.js", "fait\n");
r = close("s", vite, "web");
assert.deepEqual([r.task.status, read(web, "demande.js"), read(shop, "vite.js"), read(web, "couleurs.js")], ["done", null, "fait\n", "rouge et vert\n"]);
assert.equal(copies.receive("api"), null); assert.deepEqual(kept(), []);
const apres = card("s", "Après", "web");
assert.deepEqual([read(web, "demande.js"), read(web, "page.js")], ["à moitié\n", lines("page demandée", "remise")], "tour fini : les autres l'ont");
store.deleteTask("s", apres); store.upsertAgent("api", { hosted: false, runState: "stopped", state: "idle" });

// ---------- Deux dossiers d'un même dépôt, un agent dans chacun, et une copie ----------
const mono = repo("mono", { "back/api.txt": "api\n", "front/page.txt": "page\n" });
agent(path.join(mono, "back"), "back", "m"); agent(path.join(mono, "front"), "front", "m");
const design = mate("front", "design", "m"), b1 = card("m", "Back", "back"), f1 = card("m", "Front", "front"), d1 = card("m", "Design", "design");
go("m", b1, "back"); go("m", f1, "front"); go("m", d1, "design");
write(mono, "back/api.txt", "api, à moitié\n"); write(mono, "front/page.txt", "page, à moitié\n"); write(design, "page.txt", "page dessinée\n");
r = close("m", d1, "design");
assert.deepEqual([r.task.status, r.task.waits], ["done", { files: ["front/page.txt"], by: ["front"] }]);
r = close("m", b1, "back");
assert.deepEqual([r.task.status, r.clash, r.task.changes.files], ["done", undefined, 1], "back n'a rien à accorder : ces lignes sont à front");
r = close("m", f1, "front");
assert.deepEqual([r.task.status, r.clash], ["doing", ["front/page.txt"]]);
// L'agent s'en va avant d'avoir accordé : l'utilisateur sait quoi faire, et rien n'est perdu.
write(mono, "front/page.txt", "page accordée\n"); close("m", f1, "front");
const f2 = card("m", "Encore", "front"), d2 = card("m", "Encore", "design"); go("m", f2, "front"); go("m", d2, "design");
write(mono, "front/page.txt", "front\n"); write(design, "page.txt", "design\n"); close("m", d2, "design");
store.releaseJobs("m", "front");
assert.ok(store.allMessages().some((m) => m.type === "help" && m.to.includes("user") && /front\/page\.txt/.test(m.text)));
assert.match(read(mono, "front/page.txt"), /design\n={7}\nfront/);

console.log("✓ separation OK");
setTimeout(() => { try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch { /* temporaire */ } process.exit(); }, 300);
