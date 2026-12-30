// Le flux de travail, avec le vrai moteur et de faux agents qui jouent leur rôle : une fonctionnalité complète comptée en tours, une fiche à la fois,
// une conversation neuve quand la suite n'a plus besoin de l'ancienne, un seul rappel, et la reprise après une coupure. Stockage isolé.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-flux-"));
Object.assign(process.env, { DRAH_DIR: path.join(tmp, "data"), DRAH_NO_SCOPE: "1", DRAH_NO_TELEGRAM: "1", DRAH_STALL_MS: "300", DRAH_PORT: String(20000 + (process.pid % 20000)),
  DRAH_CLAUDE_BIN: path.join(here, "fake", "claude-equipe.mjs"), FAKE_OUT: path.join(tmp, "recu.jsonl") });
const store = await import("../src/store.js"), runtime = await import("../src/runtime.js");

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 30_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await pause(30); } throw new Error(`délai dépassé : ${what}\n${JSON.stringify(store.tasks("shop").map((t) => [t.title, t.assignee, t.status]))}`); };
const turns = (who) => (fs.existsSync(process.env.FAKE_OUT) ? fs.readFileSync(process.env.FAKE_OUT, "utf8").split("\n").slice(0, -1).map((l) => JSON.parse(l)) : []).filter((t) => !who || t.me === who);
const of = (id) => store.tasks("shop").find((t) => t.id === id), idle = () => ["api", "web", "archi", "ops"].every((n) => ["idle", "stopped"].includes(runtime.get(n).state));
const give = (title, more) => { const t = store.addTask("shop", { title, created_by: "user", ...more }); store.announceTask("shop", t, "user"); return t.id; };
const closed = (id) => until(`${of(id).title} terminée`, () => of(id).status === "done" && idle());

for (const [n, job] of [["api", ""], ["web", ""], ["archi", "architect"], ["ops", "tests"]]) { const cwd = path.join(tmp, n); fs.mkdirSync(cwd); runtime.launch({ cwd, project: "shop", job, light: true, start: false }); }
runtime.startDelivery();
const pump = setInterval(() => runtime.flushQueue(), 60); // le vrai moteur réagit au journal ; ici, sans attendre le système de fichiers

// ---- 1. Une fonctionnalité à quatre : quatre tours, un par personne, et les deux développeurs en même temps
store.saveNotebook(store.agent("web"), "- Les composants sont dans `lib/`");
const cart = give("Panier partagé", { assignee: "api", with: ["web", "archi", "ops"] });
await closed(cart);
assert.deepEqual(turns().map((t) => t.me).sort(), ["api", "archi", "ops", "web"], "un seul tour chacun : ni découpage, ni relais, ni suivi");
assert.deepEqual([turns()[0].me, turns().at(-1).me], ["archi", "ops"]);
const [a, w] = ["api", "web"].map((n) => turns(n)[0]);
assert.ok(["api", "web"].every((n) => fs.existsSync(`${process.env.FAKE_OUT}.${n}.ensemble`)), "les deux parts avancent en même temps");
for (const t of turns()) assert.equal(t.doing.length, 1, `${t.me} : sa fiche est déjà « En cours » quand il la lit`);
assert.match(w.text, /What you know of this folder[\s\S]*lib\/[\s\S]*Part de web[\s\S]*POST \/v1/, "son carnet, sa part et le contrat, dès le premier message");
assert.doesNotMatch(a.text, /What you know/);
const cards = store.tasks("shop"); assert.equal(cards.length, 5, "la tâche, le contrat, deux parts, la vérification");
// Le compteur : ce que chaque fiche a coûté, une réponse comptée une seule fois.
for (const t of cards.filter((x) => x.id !== cart)) { const { ms, ...s } = t.spent; assert.deepEqual(s, { turns: 1, read: 2000, cached: 10_000, out: 500, cost: 0 }); assert.ok(ms >= 200); }
assert.equal(of(cart).spent, undefined, "la tâche elle-même n'a réveillé personne");
// L'utilisateur lit une conclusion, de celui qui a vérifié l'ensemble : ni « l'accord est écrit », ni « ma part est faite ».
const told = store.allMessages().filter((m) => m.to.includes("user"));
assert.deepEqual(told.map((m) => [m.from, m.type, m.text]), [["ops", "answer", "Fini."]]);
assert.equal(store.allMessages().find((m) => m.id === told[0].reply_to)?.from, "user", "elle répond à sa demande");

// ---- 2. La suite du même travail garde la conversation ; une tâche sans rapport en ouvre une neuve, plus courte
const same = give("Trier le panier", { assignee: "web", depends_on: [cart] }); await closed(same);
assert.equal(turns("web")[1].session, turns("web")[0].session, "elle prolonge ce qu'il vient de faire");
const other = give("Page de contact", { assignee: "web" }); await closed(other);
const fresh = turns("web")[2];
assert.notEqual(fresh.session, turns("web")[0].session, "sans rapport : une conversation neuve");
assert.match(fresh.text, /What you know of this folder[\s\S]*This is a new task, in a new conversation/);
assert.equal(of(other).spent.cached, 10_000, "il repart de 12 000 tokens au lieu de 92 000");
assert.equal(turns("web").length, 3);

// ---- 3. Une fiche à la fois : la deuxième attend la fin de la première, mais l'utilisateur, lui, est entendu tout de suite
const slow = give("Pagination LENT", { assignee: "api" }), later = give("Mentions légales", { assignee: "api" });
await until("première fiche lue", () => turns("api").length === 2);
store.send({ from: "user", to: ["api"], text: "Garde vingt lignes par page", project: "shop" });
await closed(slow); await closed(later);
const [, first, said, second] = turns("api");
assert.match(first.text, /Pagination/); assert.doesNotMatch(first.text, /Mentions/);
assert.match(said.text, /vingt lignes/); assert.doesNotMatch(said.text, /Mentions/, "elle n'est pas glissée au milieu de l'autre");
assert.match(second.text, /Mentions légales/);

// ---- 4. Il s'arrête sans fermer sa fiche : un rappel, puis l'utilisateur est prévenu, et personne n'insiste
const left = give("OUBLI", { assignee: "api" }); await until("fiche commencée", () => of(left).status === "doing" && turns("api").length === 5 && idle());
runtime.nudge(); assert.equal(turns("api").length, 5, "il vient de s'arrêter : on lui laisse un instant");
await pause(400); runtime.nudge(); await until("rappel", () => turns("api").length === 6 && idle());
assert.match(turns("api").at(-1).text, /still open|encore ouverte/);
await pause(400); runtime.nudge();
const ask = store.allMessages().at(-1); assert.deepEqual([ask.type, ask.to, ask.options.length], ["help", ["user"], 2]);
await pause(400); runtime.nudge(); runtime.nudge(); assert.equal(store.allMessages().at(-1).id, ask.id); assert.equal(turns("api").length, 6);
store.changeTask("shop", left, { status: "done" }, "user");
// Il attend une réponse, ou l'utilisateur est déjà avec lui : pas de rappel.
const asks = give("OUBLI avec question", { assignee: "api" }); await until("fiche commencée", () => turns("api").length === 7 && idle());
store.send({ from: "api", to: ["user"], type: "help", text: "Quel prix ?", project: "shop" });
await pause(400); runtime.nudge(); await pause(200); assert.equal(turns("api").length, 7);
store.changeTask("shop", asks, { status: "done" }, "user");

// ---- 5. Coupé en plein travail : il reprend où il en était, avec la même fiche
const crash = give("Facture PLANTE", { assignee: "ops" }); await closed(crash);
const [, hit, again] = turns("ops");
assert.match(hit.text, /Facture/); assert.match(again.text, /You were cut off in the middle of this[\s\S]*Facture/);
assert.equal(hit.session, again.session);
// Moteur arrêté net (coupure de courant) : le tour qu'il n'a pas fini lui est remis au démarrage suivant.
const lost = store.send({ from: "user", to: ["ops"], text: "Où en est la facture ?", project: "shop" }); store.markRead("ops", [lost.id]); store.upsertAgent("ops", { turn: [lost.id] });
runtime.startDelivery(); await until("tour remis", () => turns("ops").length === 4 && idle());
assert.match(turns("ops").at(-1).text, /cut off[\s\S]*Où en est la facture/); assert.equal(store.agent("ops").turn, null);

// ---- 6. Une fiche supprimée ou confiée à un autre avant d'être lue ne réveille personne
// ---- Un pilote sans testeur : « j'attends les autres » ne part jamais, même si la dernière part vient de finir, et la fiche compte aussi son tour de vérification.
for (const title of ["Duo", "Duo LENT"]) {
  const from = store.allMessages().length, duo = give(title, { assignee: "api", with: ["web"] }); await closed(duo);
  assert.deepEqual(store.allMessages().slice(from).filter((m) => m.to.includes("user")).map((m) => [m.from, m.text]), [["api", "Tout marche ensemble."]], title);
  assert.equal(of(duo).spent.turns, 2, `${title} : ses deux tours`);
}

runtime.get("web").stop(); await until("web arrêté", () => !runtime.get("web").proc); clearInterval(pump);
const count = turns("web").length, dead = store.addTask("shop", { title: "Abandonnée", assignee: "web", created_by: "user" });
store.announceTask("shop", dead, "user"); store.deleteTask("shop", dead.id); runtime.flushQueue("web"); await pause(500);
assert.equal(store.unread("web").length, 0); assert.equal(turns("web").length, count);

// ---- 7. Le chef : un nouveau problème repart à neuf, une précision sur le même continue la conversation
const lead = runtime.ensureLead("shop"), tell = async (text, more) => { const n = turns(lead).length; store.send({ from: "user", to: [lead], text, project: "shop", ...more }); runtime.flushQueue(lead); await until(text, () => turns(lead).length > n && runtime.get(lead).state === "idle"); return turns(lead).at(-1); };
const one = await tell("Ajoute les avis", { fresh: true }), more = await tell("Avec des photos"), two = await tell("Ajoute l'export", { fresh: true });
assert.equal(more.session, one.session); assert.notEqual(two.session, one.session); assert.match(two.text, /new conversation[\s\S]*Avec des photos/);

runtime.stopAll(); await pause(300);
try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* dossier encore verrouillé */ }
console.log("✓ flux OK");
process.exit(0);
