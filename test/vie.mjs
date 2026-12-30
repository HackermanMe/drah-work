// Vie de l'étage : le bavardage est reconnu, une scène y répond sans réveiller personne, le travail va toujours à l'agent, et rien n'arrive sur un étage vide.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url)), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-vie-")), out = path.join(tmp, "scene.jsonl"), got = path.join(tmp, "recu.jsonl");
Object.assign(process.env, { DRAH_DIR: path.join(tmp, "data"), DRAH_NO_SCOPE: "1", DRAH_NO_TELEGRAM: "1", DRAH_NO_DAEMON: "1", DRAH_PORT: String(20000 + (process.pid % 20000)), DRAH_LANG: "fr", DRAH_LIFE_PACE: "0",
  DRAH_CLAUDE_BIN: path.join(here, "fake", "claude.mjs"), FAKE_OUT: got, FAKE_LIMIT: path.join(tmp, "limite"), DRAH_REVIEW_BIN: path.join(here, "fake", "claude-review.mjs"), DRAH_REVIEW_OUT: out });
const store = await import("../src/store.js"), runtime = await import("../src/runtime.js"), life = await import("../src/life.js"), presence = await import("../src/presence.js");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 20_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await pause(20); } throw new Error(`délai dépassé : ${what}`); };
const mk = (n, o = {}) => { const d = path.join(tmp, n); fs.mkdirSync(d, { recursive: true }); return runtime.launch({ cwd: d, project: "shop", start: false, ...o }); };
const next = (...answers) => fs.writeFileSync(`${out}.reponses`, JSON.stringify(answers)), prompts = () => (fs.existsSync(out) ? fs.readFileSync(out, "utf8").split("\n").slice(0, -1).map((l) => JSON.parse(l)) : []);
const received = () => (fs.existsSync(got) ? fs.readFileSync(got, "utf8") : ""), all = () => store.allMessages();
mk("api", { label: "Api", role: "Prix" }); mk("web", { label: "Site" }); mk("tests");
const msg = (text, more = {}) => ({ id: Date.now() * 1000, ts: new Date().toISOString(), from: "user", to: ["api"], type: "request", project: "shop", text, ...more });

// 1. Le premier tri.
for (const t of ["Salut, comment a été ta journée ?", "ça va ?", "Ça va Api ?", "raconte-moi un secret", "Une blague !", "Merci beaucoup", "Salut tout le monde", "comment s’est passée votre journée", "How was your day?", "what's new?", "Bonne année à tous"]) assert.ok(life.smallTalk(msg(t), []), t);
for (const t of ["corrige le panier", "ça va, ajoute la livraison", "Montre-moi les prix", "salut, regarde src/prix.js", "bonjour, lance les tests", "le secret est dans .env.local", "Vas-y", "ok", "bonjour, il en est où le panier ?", `salut ${"x".repeat(230)}`]) assert.ok(!life.smallTalk(msg(t), []), t);
assert.ok(!life.smallTalk(msg("ça va ?", { files: ["a.png"] }), []) && !life.smallTalk(msg("ça va ?", { to: ["inconnu"] }), []) && !life.smallTalk(msg("ça va ?", { from: "web" }), []));

runtime.startDelivery();
life.start();

// 2. Une question sur sa journée : réponse, pique, réplique, rires. Personne n'est réveillé, ni maintenant ni plus tard.
{
  const t = store.addTask("shop", { title: "Double remboursement", assignee: "api", created_by: "user" });
  store.updateTask("shop", t.id, { status: "done", comment: "La base refuse le doublon." });
  next({ work: false, lines: [{ from: "api", to: "user", text: "Bien : le double remboursement est réglé. @web parle à l'aspirateur, mais chut." }, { from: "Site", to: "api", text: "C'est lui qui a commencé." }, { from: "tests", on: 2, react: "😂" }, { from: "intrus", text: "Moi aussi" }, { from: "tests", on: 9, react: "pas un émoji" }] });
  const q = store.send({ from: "user", to: ["api"], text: "Salut, comment a été ta journée ?", project: "shop" });
  await until("la scène", () => all().find((m) => m.type === "react"));
  await pause(200);
  const said = all().filter((m) => m.id > q.id), [answer, back, laugh] = said;
  assert.equal(said.length, 3);
  assert.deepEqual([answer.from, answer.to, answer.reply_to, answer.type], ["api", ["user"], q.id, "answer"]);
  assert.deepEqual([back.from, back.to, back.quiet], ["web", ["api"], ["api"]]);
  assert.deepEqual([laugh.from, laugh.on, laugh.text, laugh.quiet], ["tests", back.id, "😂", ["web"]]);
  assert.ok(said.every((m) => m.fun));
  for (const n of ["api", "web", "tests"]) { assert.deepEqual(store.unread(n), [], `rien ne reste à lire pour ${n}`); assert.equal(runtime.get(n).state, "stopped", `${n} n'a pas été réveillé`); }
  assert.equal(received(), "", "aucune session de travail n'a été touchée");
  const p = prompts().at(-1);
  assert.match(p.prompt, /finished “Double remboursement” \(La base refuse le doublon\.\)/);
  assert.equal(p.args[p.args.indexOf("--model") + 1], "haiku");
  assert.equal(p.args[p.args.indexOf("--tools") + 1], "", "aucun outil");
  assert.ok(!fs.readdirSync(p.cwd).length, "écrite dans un dossier vide");
  assert.equal(store.agent("api").cost, 0.05, "son coût se voit");
}

// 3. La suite d'une plaisanterie en est une aussi ; et si le modèle y voit du travail, l'agent reçoit le message comme d'habitude, avec la phrase à laquelle il répond.
{
  const joke = all().find((m) => m.from === "web");
  assert.ok(life.smallTalk(store.send({ from: "user", to: ["tests"], text: "Et toi alors ?", project: "shop", quiet: ["tests"] })));
  next({ work: true, lines: [] });
  store.send({ from: "user", to: ["web"], text: "Tu me montres ça ?", project: "shop", reply_to: joke.id });
  await until("remis à l'agent", () => received().includes("Tu me montres ça ?"));
  assert.match(received(), /in reply to your message #\d+ “C'est lui qui a commencé\.”/);
}

// 4. Pas de réponse exploitable : l'agent répond lui-même, le message ne se perd pas.
{
  next("rien");
  store.send({ from: "user", to: ["tests"], text: "Bonjour, ça va ?", project: "shop" });
  await until("remis à l'agent", () => received().includes("Bonjour, ça va ?"));
}

// 5. Il attend une décision : « merci, ça va » est peut-être la réponse, elle va à l'agent.
{
  await until("tout le monde a fini", () => ["web", "tests"].every((n) => runtime.get(n).state !== "busy"));
  const n = prompts().length;
  store.send({ from: "api", to: ["user"], type: "help", text: "Je continue ?", project: "shop" });
  store.send({ from: "user", to: ["api"], text: "Merci, ça va", project: "shop" });
  await until("remis à l'agent", () => received().includes("Merci, ça va"));
  assert.equal(prompts().length, n);
}

// 6. Toute seule : seulement si l'utilisateur est là, que rien ne l'attend et que l'équipe a travaillé. Jamais adressée à lui, jamais deux de suite.
{
  const file = path.join(store.DIR, "life.json"), due = (more = {}) => store.writeJson(file, { next: 1, ...more }), n = () => prompts().length, later = Date.now() + 100_000;
  await until("au repos", () => runtime.get("api").state !== "busy");
  const scene = { work: false, lines: [{ from: "web", to: "tests", text: "Qui a pris mon mug ?" }, { from: "tests", to: "web", text: "Quel mug ?" }, { from: "api", on: 2, react: "😂" }] }, before = n();
  store.writeJson(file, {});
  await life.tick(later);
  assert.ok(store.readJson(file).next > Date.now() + 30 * 60_000, "pas de scène dès l'ouverture");
  due(); presence.gone(); await life.tick(later);
  assert.equal(n(), before, "personne devant l'écran");
  presence.here(); due({ at: later }); await life.tick(later);
  assert.equal(n(), before, "l'équipe n'a rien fait depuis la dernière");
  due({ day: new Date().toDateString(), count: 5 }); await life.tick(later);
  assert.equal(n(), before, "assez pour aujourd'hui");
  const help = store.send({ from: "api", to: ["user"], type: "help", text: "Je publie ?", project: "shop" });
  due(); await life.tick(later);
  assert.equal(n(), before, "une décision attend l'utilisateur");
  store.send({ from: "user", to: ["api"], type: "answer", text: "Oui", reply_to: help.id, project: "shop", quiet: ["api"] });
  next(scene); due(); const from = all().at(-1).id;
  await life.tick(later);
  const said = all().filter((m) => m.id > from && m.fun);
  assert.deepEqual(said.map((m) => [m.from, m.to[0], m.type]), [["web", "tests", "info"], ["tests", "web", "info"], ["api", "tests", "react"]]);
  assert.match(prompts().at(-1).prompt, /Nobody asked anything/);
  await life.tick(later);
  assert.equal(n(), before + 1, "une seule");
  assert.ok(["web", "tests", "api"].every((a) => !store.unread(a).some((m) => m.fun)));
}

runtime.stopAll();
console.log("✓ vie OK");
process.exit(0);
