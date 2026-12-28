// Travail en équipe : numéros de message que tous les outils savent écrire, un réveil par personne concernée, tâches à plusieurs. Vrais serveurs MCP, stockage isolé.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src"), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-equipe-"));
Object.assign(process.env, { DRAH_DIR: path.join(tmp, "data"), DRAH_NO_SCOPE: "1", DRAH_NO_TELEGRAM: "1", DRAH_NO_DAEMON: "1", DRAH_PORT: String(20000 + (process.pid % 20000)), DRAH_AGENT: "" });
const store = await import("../src/store.js"), votes = await import("../src/votes.js");

const clients = [];
async function member(name) {
  const cwd = path.join(tmp, name);
  fs.mkdirSync(cwd);
  store.registerFolder(cwd); store.joinProject("shop", cwd);
  const client = new Client({ name, version: "0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(SRC, "server.js")], cwd, env: { ...process.env }, stderr: "inherit" }));
  clients.push(client);
  return Object.assign(async (tool, args = {}) => { const r = await client.callTool({ name: tool, arguments: args }); return (r.isError ? "REFUS " : "") + r.content[0].text; }, { agent: name, client });
}
const [api, web, ops] = await Promise.all(["api", "web", "ops"].map(member));
const woken = (a) => store.shouldWake(store.unread(a.agent), a.agent), last = () => store.allMessages().at(-1), num = (s) => Number(/#(\d+)/.exec(s)[1]);
const read = (...list) => { for (const a of list) store.markRead(a.agent, store.unread(a.agent).map((m) => m.id)); };
// Ce qu'un outil qui arrondit à 12 chiffres fait d'un nombre.
const rounded = (n) => Number(Number(n).toPrecision(12));

// ---- Un message se désigne par un numéro court, qu'aucun arrondi n'abîme
const asked = num(await api("drah_send", { to: "web", type: "question", text: "Quel port ?" })), question = last();
assert.ok(asked < 1000 && rounded(asked) === asked);
assert.notEqual(rounded(question.id), question.id, "l'identifiant complet, lui, ne survit pas à l'arrondi");
assert.match(store.formatDelivery("web", [question]), new RegExp(`Message #${asked} from api`));
assert.match(await web("drah_send", { to: "api", type: "answer", text: "3000", reply_to: String(asked) }), /^Sent/, "numéro envoyé en texte");
assert.equal(last().reply_to, question.id);
assert.match(await web("drah_send", { to: "api", type: "answer", text: "3000", reply_to: 999_999 }), /REFUS Message #999999 not found/, "une réponse à rien ne part pas en silence");
assert.equal(store.messageAt(question.id).id, question.id, "les conversations d'avant citent l'identifiant complet");
read(api, web, ops);

// ---- Voter : en texte, sans numéro, avec un numéro abîmé ; le vote n'attend plus l'échéance
const ballot = num(await api("drah_vote", { question: "Format des dates ?", options: ["ISO 8601", "Timestamp"], voters: ["web", "ops"] })), vote = last();
assert.match(store.formatDelivery("web", [vote]), new RegExp(`drah_vote\\(id=${ballot}, choice=`));
assert.match(await web("drah_vote", { id: String(ballot), choice: "2", why: "Plus court" }), /Vote recorded/);
assert.match(await ops("drah_vote", { id: rounded(vote.id), choice: 2 }), /Vote recorded/, "un seul vote l'attend : c'est lui");
votes.tick();
assert.deepEqual([last().type, last().choice], ["verdict", 1], "clos dès la dernière voix");
assert.match(await web("drah_vote", { choice: 1 }), /REFUS No vote is waiting for you/);
await Promise.all([api("drah_vote", { question: "A ?", options: ["x", "y"], voters: ["web"] }), ops("drah_vote", { question: "B ?", options: ["x", "y"], voters: ["web"] })]);
assert.match(await web("drah_vote", { choice: 1 }), /REFUS Which vote\?.*A \?.*B \?|REFUS Which vote\?.*B \?.*A \?/s, "deux votes : il doit dire lequel");
for (const v of votes.pending()) votes.cast({ from: "web", id: v.id, choice: 1 });
votes.tick(); read(api, web, ops);

// ---- Un pilote découpe d'un coup : deux fiches créées dans la même milliseconde gardent chacune leur numéro
const clock = Date.now, instant = clock(); Date.now = () => instant;
const twins = [1, 2, 3].map((n) => store.addTask("shop", { title: `Jumelle ${n}`, assignee: "web", created_by: "user" }).id); Date.now = clock;
assert.equal(new Set(twins).size, 3); for (const id of twins) store.deleteTask("shop", id);

// ---- Un message ne réveille que ceux qui ont quelque chose à faire
assert.match(await api("drah_send", { to: "web", text: "Je vois ça avec @ops" }), /→ web\.[\s\S]*In copy, not woken: ops/);
assert.deepEqual([woken(web), woken(ops), store.unread("ops").length], [true, false, 1], "cité, il est en copie : il lira au prochain tour");
read(api, web, ops);
store.send({ from: "user", to: ["web"], text: "Vois ça avec @ops", project: "shop" });
assert.ok(woken(ops), "l'utilisateur, lui, réveille ceux qu'il cite");
read(api, web, ops);
await api("drah_send", { to: "web", type: "question", text: "Quel champ ?" });
const field = store.refOf(last().id);
await web("drah_send", { to: ["api", "ops"], type: "answer", text: "total", reply_to: field });
assert.deepEqual([woken(api), woken(ops)], [true, false], "une réponse ne réveille que celui qui demandait");
read(api, web, ops);

// ---- Question à plusieurs : un seul réveil, avec toutes les réponses
const all = num(await api("drah_send", { to: "all", type: "question", text: "Qui utilise /v1 ?" }));
assert.ok(woken(web) && woken(ops));
await web("drah_send", { to: "api", type: "answer", text: "Pas moi", reply_to: all });
assert.ok(!woken(api), "il manque une réponse");
await ops("drah_send", { to: "api", type: "react", text: "👍", reply_to: all });
assert.ok(woken(api), "tout le monde a répondu, même d'un émoji");
read(api, web, ops);
const late = store.send({ from: "api", to: ["web", "ops"], type: "question", text: "Et /v2 ?", project: "shop" });
fs.appendFileSync(path.join(process.env.DRAH_DIR, "messages.jsonl"), JSON.stringify({ id: late.id + 1, ts: new Date(Date.now() - 4 * 60_000).toISOString(), project: "shop", from: "web", to: ["api"], type: "answer", text: "Moi", reply_to: late.id }) + "\n");
assert.ok(woken(api), "un absent ne bloque pas les autres plus de trois minutes");
read(api, web, ops);

// ---- Une tâche à plusieurs : un pilote découpe, chacun a sa part, l'ensemble est vérifié une fois
store.noteSet("shop", "panier", "GET /panier", "api");
const main = store.addTask("shop", { title: "Panier complet", details: "Pour les invités aussi", assignee: "api", created_by: "user", contract: "panier", with: ["web", "ops", "api", "web"] });
store.announceTask("shop", main, "user");
assert.deepEqual(main.with, ["web", "ops"], "sans doublon ni le pilote");
assert.match(last().text, new RegExp(`GET /panier[\\s\\S]*You lead this task with web, ops|GET /panier[\\s\\S]*Tu pilotes cette tâche avec web, ops[\\s\\S]*part_of=${main.id}`));
assert.deepEqual([woken(api), woken(web), woken(ops)], [true, false, false], "les coéquipiers ne sont pas réveillés pour rien");
const request = { id: last().id, fromUser: true, about: last().about }, open = store.toConclude("shop", "api"), reply = (...m) => store.answered("shop", "api", m, open);
assert.deepEqual([open, store.toConclude("shop", "web"), reply(request)], [[main.id], [], request]);
read(api);
const partWeb = num(await api("drah_task", { action: "add", title: "Écran", assignee: "web", part_of: String(main.id) }));
assert.match(last().text, /Panier complet/);
assert.match(last().text, /GET \/panier/, "la part hérite du contrat");
assert.match(last().text, /(The whole request|La demande entière)[^\n]*\nPour les invités aussi/, "et de la demande : le pilote n'a rien à recopier");
await new Promise((r) => setTimeout(r, 5)); store.announceTask("shop", store.addTask("shop", { title: "Écran, suite", assignee: "web", created_by: "api", part_of: main.id }), "api");
assert.doesNotMatch(last().text, /Pour les invités aussi/, "une fois suffit"); store.deleteTask("shop", store.tasks("shop").at(-1).id);
const partOps = num(await api("drah_task", { action: "add", title: "Déploiement", assignee: "ops", part_of: main.id, depends_on: [partWeb] }));
assert.deepEqual([woken(web), woken(ops)], [true, false], "celui qui attend l'écran n'est pas dérangé");
assert.match(await api("drah_task", { action: "update", id: main.id, status: "done" }), /REFUS Not yet: parts of this task are still open \(#\d+ web, #\d+ ops\)/);
read(web);
await web("drah_task", { action: "update", id: partWeb, status: "done" });
assert.ok(woken(ops), "sa part se débloque toute seule");
assert.ok(!woken(api), "le pilote n'est pas réveillé à chaque part");
assert.equal(reply(request), null, "« j'attends les autres » ne part pas à l'utilisateur");
assert.equal(reply({ id: 1, fromUser: true }).id, 1, "il répond quand même à une vraie question");
await ops("drah_task", { action: "update", id: partOps, status: "done" });
assert.ok(woken(api), "toutes les parts sont finies");
assert.match(last().text, /Écran \(web\)[\s\S]*Déploiement \(ops\)/);
assert.match(last().text, /(answer to the user|réponse à l'utilisateur)/);
assert.equal(reply({ id: 2, about: last().about }), null, "pas encore terminée");
assert.match(await api("drah_task", { action: "update", id: main.id, status: "done" }), /updated/);
assert.equal(reply({ id: 2 }).id, request.id, "la conclusion répond à sa demande, quel que soit le message qui a réveillé le pilote");
assert.deepEqual(store.toConclude("shop", "api"), [], "et ne part qu'une fois");
read(api, web, ops);

// Le pilote a la dernière part : il l'apprend tout de suite, sans s'écrire à lui-même.
const solo = store.addTask("shop", { title: "Recherche", assignee: "api", created_by: "user", with: ["web"] });
const [mine, theirs] = [num(await api("drah_task", { action: "add", title: "Index", part_of: solo.id })), num(await api("drah_task", { action: "add", title: "Barre", assignee: "web", part_of: solo.id }))];
await web("drah_task", { action: "update", id: theirs, status: "done" });
assert.match(await api("drah_task", { action: "update", id: mine, status: "done" }), new RegExp(`last part of #${solo.id}`));
assert.match(await api("drah_task", { action: "add", title: "X", part_of: 12 }), /REFUS Task #12 not found/);
assert.match(await api("drah_task", { action: "add", title: "X", with: ["fantome"] }), /REFUS Unknown agent: fantome/);
read(api, web, ops);

// L'utilisateur ajoute du renfort en route : seul le pilote est prévenu. Changer de pilote ne le laisse pas dans sa propre équipe.
store.changeTask("shop", solo.id, { with: ["web", "ops"] }, "user");
assert.deepEqual([last().to, woken(ops)], [["api"], false]);
assert.deepEqual(store.changeTask("shop", solo.id, { assignee: "web" }, "user").task.with, ["ops"]);

// ---- Métiers : l'architecte passe avant le partage, le testeur à la fin. Chacun n'est réveillé qu'à son moment.
const archi = await member("archi"), crew = [api, web, ops, archi], up = () => crew.filter(woken).map((a) => a.agent), of = (id) => store.tasks("shop").find((t) => t.id === id), close = (a, id, more = {}) => a("drah_task", { action: "update", id, status: "done", ...more });
store.upsertAgent("archi", { job: "architect" }); store.upsertAgent("ops", { job: "tests" }); read(...crew);
const pay = store.addTask("shop", { title: "Paiement échelonné", details: "En trois fois", assignee: "api", created_by: "user", with: ["web", "archi", "ops"] }), next = store.addTask("shop", { title: "Annonce", assignee: "web", created_by: "user", depends_on: [pay.id] });
store.announceTask("shop", pay, "user");
const plan = of(pay.id).plan;
assert.deepEqual([up(), of(plan).assignee, of(plan).contract, of(pay.id).contract], [["archi"], "archi", "paiement-echelonne", "paiement-echelonne"]);
assert.match(await close(archi, plan), /REFUS Not yet: the contract isn't written.*paiement-echelonne/);
await archi("drah_note", { action: "set", key: "paiement-echelonne", content: "# Paiement\nPOST /echeances" }); read(archi);
await close(archi, plan);
assert.deepEqual(up(), ["api"]);
assert.match(last().text, /POST \/echeances/); assert.match(last().text, /(with|avec) web\./, "ni l'architecte ni le testeur ne reçoivent de part"); assert.match(last().text, /ops (checks the whole and closes|vérifie l'ensemble et termine)/);
read(api);
const screen = num(await api("drah_task", { action: "add", title: "Écran", assignee: "web", part_of: pay.id })); read(web);
await close(web, screen);
assert.deepEqual(up(), ["api"]); read(api);
assert.match(await close(api, pay.id), /Handed in: ops/);
const check = of(pay.id).check.id;
assert.deepEqual([up(), of(pay.id).status, of(check).assignee], [["ops"], "review", "ops"]);
assert.match(await close(api, pay.id), /Handed in: ops/, "le pilote ne peut pas conclure à sa place");
assert.equal(of(pay.id).check.round, 1); read(ops);
// Un problème : une fiche pour l'auteur du code, puis le testeur repasse, sans réveiller le pilote.
const bug = num(await ops("drah_task", { action: "add", title: "Montant arrondi", assignee: "web", part_of: pay.id })); read(web);
await close(ops, check, { comment: "12 tests, 1 échec" });
assert.deepEqual([of(pay.id).status, of(pay.id).check.said, up()], ["review", "12 tests, 1 échec", []]);
await close(web, bug);
assert.deepEqual([up(), of(check).status, of(pay.id).check.round], [["ops"], "todo", 2]); assert.match(last().text, /last check are fixed|dernière vérification sont corrigés/); read(ops);
// Corrigé pendant qu'il teste encore : il ne donne pas son accord sans avoir revu.
const quick = num(await ops("drah_task", { action: "add", title: "Libellé", assignee: "web", part_of: pay.id })); read(web); await close(web, quick);
assert.deepEqual(up(), [], "il n'a pas fini de chercher");
await close(ops, check);
assert.deepEqual([of(pay.id).status, of(pay.id).check.round, up()], ["review", 3, ["ops"]]); read(ops);
// Trois fois de suite : l'utilisateur décide, l'équipe ne tourne pas en rond.
const third = num(await ops("drah_task", { action: "add", title: "Encore", assignee: "web", part_of: pay.id })); read(web); await close(ops, check); await close(web, third);
assert.deepEqual([up(), last().to, last().type, of(check).status], [[], ["user"], "help", "todo"]);
await close(ops, check, { comment: "14 tests, tout passe" });
assert.deepEqual([of(pay.id).status, of(pay.id).check.ok, of(pay.id).check.said, up()], ["done", true, "14 tests, tout passe", ["web"]], "terminée, et ce qui l'attendait démarre");
assert.match(last().text, /Annonce/); read(...crew); await close(web, next.id); read(...crew);
// Sans autre coéquipier : un seul fait, le testeur vérifie. L'utilisateur peut conclure avant lui.
const small = store.addTask("shop", { title: "Bouton", assignee: "api", created_by: "user", with: ["ops"] }); store.announceTask("shop", small, "user");
assert.doesNotMatch(last().text, /drah_task add/); read(api); await close(api, small.id);
store.changeTask("shop", small.id, { status: "done" }, "user");
assert.deepEqual([of(small.id).status, of(of(small.id).check.id).status, of(small.id).check.ok], ["done", "done", undefined]);
read(...crew);

// ---- L'architecte donne lui-même les parts : toute la fonctionnalité en quatre réveils, un par personne
const since = store.allMessages().length, woke = () => store.allMessages().slice(since).filter((m) => store.isUrgent(m, m.to[0]) && m.to[0] !== "user").map((m) => m.to[0]);
const cart = store.addTask("shop", { title: "Panier partagé", details: "À plusieurs", assignee: "api", created_by: "user", with: ["web", "archi", "ops"] }); store.announceTask("shop", cart, "user");
assert.match(last().text, new RegExp(`part_of=${cart.id}[^.]*api, web`), "il sait à qui donner les parts, et le testeur n'en a pas"); read(archi);
await archi("drah_note", { action: "set", key: of(cart.id).contract, content: "# Panier\nPOST /paniers" });
assert.match(await archi("drah_task", { action: "add", title: "Route", assignee: "api", part_of: cart.id }), /goes out when you close your own card/);
const route = store.tasks("shop").at(-1).id, basket = num(await archi("drah_task", { action: "add", title: "Écran du panier", assignee: "web", part_of: cart.id }));
assert.deepEqual(up(), [], "les parts attendent l'accord");
await close(archi, of(cart.id).plan);
assert.deepEqual([up(), of(cart.id).status], [["api", "web"], "doing"], "ils codent en même temps, sans que personne ait à découper");
assert.match(last().text, /POST \/paniers/); assert.match(last().text, /archi wrote the contract|contrat est de archi/); read(api, web);
await close(api, route); assert.deepEqual(up(), []);
await close(web, basket);
assert.deepEqual([up(), of(cart.id).status], [["ops"], "review"], "le testeur est appelé directement : le pilote relirait la même chose"); read(ops);
await close(ops, of(cart.id).check.id, { comment: "tout passe" });
assert.deepEqual([of(cart.id).status, up(), woke()], ["done", [], ["archi", "api", "web", "ops"]]);

// Sans testeur : le pilote reste celui qui vérifie l'ensemble, une fois.
const plain = store.addTask("shop", { title: "Avis", assignee: "api", created_by: "user", with: ["web", "archi"] }); store.announceTask("shop", plain, "user"); read(archi);
await archi("drah_note", { action: "set", key: of(plain.id).contract, content: "# Avis" });
const lone = num(await archi("drah_task", { action: "add", title: "Liste", assignee: "web", part_of: plain.id }));
await close(archi, of(plain.id).plan); assert.deepEqual(up(), ["web"]); read(web);
await close(web, lone); assert.deepEqual(up(), ["api"]); read(api); await close(api, plain.id); assert.equal(of(plain.id).status, "done");

// ---- Vérification demandée par le chef : la fiche attend les corrections, revient au testeur, et l'utilisateur tranche au bout de trois fois
const gone = store.addTask("shop", { title: "Export", assignee: "web", created_by: "user" }), final = store.addTask("shop", { title: "Vérifier l'export", assignee: "ops", created_by: "user", depends_on: [gone.id] });
for (const t of [gone, final]) store.announceTask("shop", t, "user");
read(web); await close(web, gone.id); assert.deepEqual(up(), ["ops"]); assert.match(last().text, /One card per problem|Une fiche par problème/); read(ops);
for (const round of [2, 3, 4]) {
  const pb = num(await ops("drah_task", { action: "add", title: `Défaut ${round}`, assignee: "web" }));
  assert.match(await close(ops, final.id), /This card waits for #\d+ \(web\)/);
  assert.deepEqual([of(final.id).status, of(final.id).round], ["todo", round]);
  read(web); await close(web, pb);
  assert.deepEqual([up(), last().to], round < 4 ? [["ops"], ["ops"]] : [[], ["user"]]);
  if (round < 4) assert.match(last().text, /last check are fixed|dernière vérification sont corrigés/);
  read(ops);
}
assert.equal(last().type, "help"); await close(ops, final.id); assert.equal(of(final.id).status, "done"); read(...crew);

// ---- Retirer une vérification ou un agent ne laisse personne attendre pour rien
const plan2 = store.addTask("shop", { title: "Badge", assignee: "api", created_by: "user", with: ["web", "archi"] }); store.announceTask("shop", plan2, "user"); read(archi);
store.releaseJobs("shop", "archi");
assert.deepEqual([of(plan2.id).plan, up()], [null, ["api"]], "sans architecte, le pilote découpe lui-même");
store.deleteTask("shop", plan2.id); read(...crew);

// ---- La vérification choisie par l'utilisateur passe avant qu'une fiche ne se ferme
const home = path.join(tmp, "web"), state = (s) => fs.writeFileSync(path.join(home, "etat.txt"), s), ship = () => { const t = store.addTask("shop", { title: "Pied de page", assignee: "web", created_by: "user" }); return t.id; };
fs.writeFileSync(path.join(home, "verif.mjs"), 'import fs from "node:fs"; const s = fs.readFileSync("etat.txt", "utf8"); console.log(`essai ${s} CI=${process.env.CI} ${process.env.DRAH_AGENT ?? "sans"}`); process.exit(s === "bon" ? 0 : 1);');
store.upsertAgent("web", { verify: "node verif.mjs" });
state("cassé"); const foot = ship();
assert.match(await close(web, foot), /REFUS Not done yet: `node verif\.mjs` fails[\s\S]*essai cassé CI=1 sans/, "la fin de la sortie lui revient");
assert.deepEqual([of(foot).status, of(foot).proof.ok], ["todo", false]);
assert.match(await close(web, foot), /REFUS Not done yet/, "sans explication, elle reste ouverte");
state("bon"); assert.match(await close(web, foot), /Task #\d+ done|updated/);
assert.deepEqual([of(foot).status, of(foot).proof.ok, of(foot).proof.cmd], ["done", true, "node verif.mjs"]);
state("cassé"); const foreign = ship(); await close(web, foreign);
assert.match(await close(web, foreign, { comment: "L'échec vient du serveur de test, éteint" }), /done|updated/, "l'échec n'est pas de son fait : il le dit, et l'utilisateur le voit");
assert.deepEqual([of(foreign).status, of(foreign).proof.ok], ["done", false]);
assert.match(await web("drah_task", { action: "update", id: store.addTask("shop", { title: "X", assignee: "api", created_by: "user" }).id, status: "done" }), /updated/, "seule sa propre fiche est vérifiée dans son dossier");
store.upsertAgent("web", { verify: "" }); read(...crew);

// ---- Le carnet : ce qu'un agent sait de son dossier, lu par l'architecte sans réveiller personne
assert.match(await web("drah_profile", { notebook: "- `npm test` exige `docker compose up`" }), /Notebook saved/);
assert.match(await archi("drah_agent", { name: "web" }), /What it knows of its folder:\n- `npm test` exige/);
store.saveNotebook(store.agent("web"), "- `npm test` exige `docker compose up`\n- Le port 3000 est pris");
assert.match(await web("drah_profile", { notebook: "- Autre chose" }), /REFUS Someone changed this notebook[\s\S]*port 3000/, "ce qu'un collègue y a mis ne se perd pas");
assert.match(await web("drah_profile", { notebook: "- Autre chose" }), /Notebook saved/, "il l'a lu : sa version passe");
assert.match(await web("drah_profile", { notebook: "x".repeat(3100) }), /REFUS .*3100/);
store.upsertAgent("web-copie", { cwd: path.join(tmp, "copie"), copyOf: { path: home, name: "web" } });
assert.equal(store.notebook(store.agent("web-copie")), "- Autre chose", "un collègue en copie part du même savoir");
store.forgetAgent("web-copie");
assert.match(await api("drah_team"), /archi[^\n]*\[architect\][\s\S]*ops[^\n]*\[tester\]|ops[^\n]*\[tester\][\s\S]*archi[^\n]*\[architect\]/, "on sait à qui confier un contrat ou une vérification");
read(...crew);

// ---- Une réponse attendue sur place revient tout de suite, même si le moteur l'a déjà livrée
const wait = api("drah_send", { to: "web", type: "question", text: "Prêt ?", wait_seconds: 20 }), t0 = Date.now();
while (last().text !== "Prêt ?") await new Promise((r) => setTimeout(r, 20));
store.send({ from: "web", to: ["api"], type: "answer", text: "Prêt.", reply_to: last().id, project: "shop" });
read(api);
assert.match(await wait, /Prêt\./);
assert.ok(Date.now() - t0 < 8000);

// ---- Une fiche ou un curseur abîmé par une coupure de courant se répare, quelle que soit la langue
fs.writeFileSync(path.join(process.env.DRAH_DIR, "cursors", "ops.json"), Buffer.alloc(200));
fs.writeFileSync(path.join(process.env.DRAH_DIR, "agents", "abime.json"), Buffer.alloc(200));
process.env.DRAH_LANG = "en";
await new Promise((r) => setTimeout(r, 1100)); // la langue est relue une fois par seconde
assert.deepEqual(store.unread("ops"), []);
assert.equal(store.upsertAgent("abime", { cwd: tmp }).cwd, tmp);

for (const c of clients) await c.close();
fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
console.log("✓ équipe OK");
process.exit(0);
