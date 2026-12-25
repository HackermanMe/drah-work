// Telegram en groupe à plusieurs humains, contre un faux serveur de l'API Telegram.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import assert from "node:assert/strict";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-telegram-"));
process.env.BRIDGE_DIR = path.join(tmp, "data");
process.env.BRIDGE_NO_SCOPE = "1";

const updates = [], sent = [], answers = [], edits = [], files = [], reactions = [];
let uid = 1, mid = 100;
const srv = http.createServer((req, res) => {
  let body = "";
  req.setEncoding("latin1");
  req.on("data", (d) => (body += d));
  req.on("end", async () => {
    const method = req.url.split("/").pop();
    const ok = (result) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ ok: true, result })); };
    if (method === "sendPhoto" || method === "sendDocument") { files.push({ method, body }); return ok({ message_id: mid++ }); }
    const b = body ? JSON.parse(Buffer.from(body, "latin1").toString("utf8")) : {};
    if (method === "setMessageReaction") { reactions.push(b); return ok(true); }
    if (method === "getMe") return ok({ username: "bridgebot", can_read_all_group_messages: false });
    if (method === "getUpdates") { if (!updates.length) await new Promise((r) => setTimeout(r, 100)); return ok(updates.splice(0)); }
    if (method === "sendMessage") { const m = { ...b, message_id: mid++ }; sent.push(m); return ok(m); }
    if (method === "answerCallbackQuery") { answers.push(b); return ok(true); }
    if (method === "editMessageText") { edits.push(b); return ok(true); }
    ok(true);
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
process.env.BRIDGE_TELEGRAM_API = `http://127.0.0.1:${srv.address().port}`;

const store = await import("../src/store.js");
const tg = await import("../src/telegram.js");
const approvals = await import("../src/approvals.js");
const until = async (what, fn, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } throw new Error(`délai dépassé : ${what}`); };

const GROUP = { id: -1001, type: "supergroup", title: "Équipe" };
const ALICE = { id: 1, first_name: "Alice", username: "alice" }, BOB = { id: 2, first_name: "Bob", username: "bob" }, EVE = { id: 3, first_name: "Eve" };
const say = (from, text, extra = {}) => updates.push({ update_id: uid++, message: { message_id: mid++, chat: GROUP, from, text, ...extra } });
const lastSent = () => sent.at(-1)?.text || "";

const dir = path.join(tmp, "front");
fs.mkdirSync(dir);
store.registerFolder(dir);
store.joinProject("shop", dir);

const { pairCode, readsGroups } = await tg.configure("TOKEN");
assert.equal(readsGroups, false);
tg.startTelegram();

// Appairage dans le groupe (commande suffixée du nom du bot) : Alice devient la première humaine.
say(ALICE, `/start@bridgebot ${pairCode}`);
await until("appairage", () => tg.config().chatId === GROUP.id);
assert.deepEqual(tg.config().humans.map((h) => h.name), ["Alice"]);

// Eve n'est pas invitée : ignorée.
const before = store.allMessages().length;
say(EVE, "@front supprime tout");
await new Promise((r) => setTimeout(r, 400));
assert.equal(store.allMessages().length, before, "un membre non invité ne parle pas aux agents");

// Bob rejoint avec un code à usage unique, puis suit l'agent front.
const { code } = tg.invite();
say(BOB, `/start ${code}`);
await until("Bob invité", () => tg.config().humans.length === 2);
assert.equal(tg.config().invites.length, 0, "code consommé");
say(BOB, "/suivre @front");
await until("Bob suit front", () => tg.config().humans.find((h) => h.id === 2)?.follows?.includes("front"));

// Alice parle à front : le message garde son autrice.
say(ALICE, "@front ajoute la pagination");
const asked = await until("message d'Alice", () => store.allMessages().find((m) => m.from === "user" && /pagination/.test(m.text)));
assert.equal(asked.by, "Alice");
assert.deepEqual(asked.to, ["front"]);
assert.match(store.formatDelivery("front", [asked]), /l'humain Alice/);

// La réponse de front mentionne Alice (qui a demandé), un besoin spontané mentionne Bob (qui suit front).
store.send({ from: "front", to: ["user"], text: "Pagination faite", type: "answer", project: "shop", reply_to: asked.id });
await until("réponse à Alice", () => /Pagination faite/.test(lastSent()));
assert.match(lastSent(), /@alice/);
assert.doesNotMatch(lastSent(), /@bob/);
store.send({ from: "front", to: ["user"], text: "Quelle couleur pour le bouton ?", type: "help", project: "shop" });
await until("aide", () => /couleur/.test(lastSent()));
assert.match(lastSent(), /@bob/);
store.send({ from: "front", to: ["user"], text: "Contrat **prêt** :\n```ts\nconst a = 1 < 2;\n```", type: "info", project: "shop" });
await until("markdown", () => /prêt/.test(lastSent()));
assert.equal(sent.at(-1).parse_mode, "HTML");
assert.match(lastSent(), /<b>prêt<\/b>/);
assert.match(lastSent(), /<pre>const a = 1 &lt; 2;<\/pre>/);

// Question avec propositions : un bouton par réponse, un clic répond à l'agent, une seule fois, sans fermer son autre question.
const q1 = store.send({ from: "front", to: ["user"], text: "Je garde Apple Pay ?", type: "help", project: "shop", options: store.cleanChoices([{ label: "Garder" }, { label: "Retirer", recommended: true }]) });
await until("boutons", () => /Apple Pay/.test(lastSent()));
const asked1 = sent.at(-1), rows = asked1.reply_markup.inline_keyboard.flat();
assert.deepEqual(rows.map((r) => r.text), ["⭐ Retirer", "Garder"]);
const q2 = store.send({ from: "front", to: ["user"], text: "Je publie ce soir ?", type: "help", project: "shop", options: store.cleanChoices([{ label: "Oui" }, { label: "Non" }]) });
const tap = (from, data) => updates.push({ update_id: uid++, callback_query: { id: `cb${uid}`, from, data, message: { chat: GROUP, message_id: asked1.message_id } } });
tap(EVE, rows[0].callback_data);
tap(BOB, rows[0].callback_data);
const picked = await until("choix transmis", () => store.allMessages().find((m) => m.reply_to === q1.id));
assert.deepEqual([picked.text, picked.type, picked.by, picked.to[0]], ["Retirer", "answer", "Bob", "front"]);
assert.match(store.formatDelivery("front", [picked]), /réponse à ton message #\d+ « Je garde Apple Pay \? »/);
assert.ok(!store.isOpenQuestion(q1) && store.isOpenQuestion(q2), "l'autre question reste ouverte");
store.announceTask("shop", store.addTask("shop", { title: "Annonce", assignee: "front", created_by: "user" }), "user");
assert.ok(store.isOpenQuestion(q2), "l'annonce d'une tâche ne répond pas à une question");
tap(BOB, rows[1].callback_data);
await until("second clic refusé", () => answers.some((a) => a.text === "Déjà répondu."));
assert.equal(store.allMessages().filter((m) => m.reply_to === q1.id).length, 1);

// Fichiers d'un agent : une image part en photo, le reste en document, avec leur nom. Un vocal reçu obtient une réponse utile.
const png = store.saveAttachment("Écran.png", Buffer.from("image")), csv = store.saveAttachment("ventes.csv", Buffer.from("a,b"));
store.send({ from: "front", to: ["user"], text: "Voici l'écran", type: "done", project: "shop", files: [png, csv, path.join(tmp, "absent.png")] });
await until("deux fichiers envoyés", () => files.length === 2);
assert.deepEqual(files.map((f) => [f.method, /filename="([^"]+)"/.exec(f.body)[1]]), [["sendPhoto", "Ecran.png"], ["sendDocument", "ventes.csv"]]);
const quiet = store.allMessages().length;
say(ALICE, undefined, { voice: { file_id: "v", duration: 3 } });
await until("vocal expliqué", () => /dictée de ton clavier/.test(lastSent()));
assert.equal(store.allMessages().length, quiet);

// Réaction d'un agent : posée sous le message Telegram de l'utilisateur, sans message en plus.
{
  say(ALICE, "@front merci !");
  const thanks = await until("merci", () => store.allMessages().find((m) => /merci !/.test(m.text))), origin = mid - 1;
  await until("accusé", () => /Envoyé à front/.test(lastSent()));
  const n = sent.length;
  store.react({ from: "front", on: thanks.id, emoji: "👍" });
  await until("réaction posée", () => reactions.length === 1);
  assert.deepEqual([reactions[0].message_id <= origin, reactions[0].reaction, sent.length], [true, [{ type: "emoji", emoji: "👍" }], n]);
}

// « Seulement en mon absence » : devant l'interface, rien ne part ; en partant, seules les questions encore ouvertes arrivent.
{
  const presence = await import("../src/presence.js");
  store.saveSettings({ awayOnly: true });
  presence.here();
  const n = sent.length;
  store.send({ from: "front", to: ["user"], text: "Page terminée", type: "done", project: "shop" });
  const seen = store.send({ from: "front", to: ["user"], text: "Question déjà réglée ?", type: "help", project: "shop" });
  store.send({ from: "user", to: ["front"], text: "Oui", type: "answer", reply_to: seen.id, project: "shop" });
  store.send({ from: "front", to: ["user"], text: "Quel domaine ?", type: "help", project: "shop" });
  await new Promise((r) => setTimeout(r, 1800));
  assert.equal(sent.length, n, "devant l'interface, Telegram se tait");
  presence.gone();
  await until("question en attente", () => /Quel domaine/.test(lastSent()));
  assert.equal(sent.length, n + 1);
  store.saveSettings({ awayOnly: false });
}

// Autorisation : Eve ne peut pas décider, Bob si, et le message dit qui a tranché.
const decision = approvals.request("front", "Bash", { command: "rm -rf dist" });
await until("demande affichée", () => sent.some((m) => /demande l'autorisation/.test(m.text)));
const card = sent.find((m) => /demande l'autorisation/.test(m.text));
assert.match(card.text, /@bob/);
const id = approvals.list()[0].id;
const click = (from, data) => updates.push({ update_id: uid++, callback_query: { id: `cb${uid}`, from, data, message: { chat: GROUP, message_id: card.message_id } } });
click(EVE, `ok:${id}`);
await until("refus d'Eve", () => answers.some((a) => /Seuls les humains invités/.test(a.text)));
assert.equal(approvals.list().length, 1, "toujours en attente");
click(BOB, `ok:${id}`);
assert.equal((await decision).allow, true);
await until("décision affichée", () => edits.some((e) => /Autorisé par Bob/.test(e.text)));

// Retrait d'un invité : effet immédiat, codes en attente annulés, et jamais la dernière personne (le groupe entier serait accepté).
const spare = tg.invite().code;
assert.equal(tg.removeHuman(BOB.id).name, "Bob");
const count = () => store.allMessages().filter((m) => m.from === "user").length, n = count();
say(BOB, "@front je suis encore là ?");
say(BOB, `/start ${spare}`);
tap(BOB, `re:${q2.id}:0`);
say(ALICE, "@front après le retrait");
await until("Alice écrit toujours", () => count() === n + 1);
assert.deepEqual(tg.config().humans.map((h) => h.name), ["Alice"]);
assert.ok(store.isOpenQuestion(q2) === false && !store.allMessages().some((m) => m.reply_to === q2.id), "le clic d'une personne retirée ne compte pas");
assert.throws(() => tg.removeHuman(ALICE.id), /dernière personne/);
assert.throws(() => tg.removeHuman(EVE.id), /pas dans la liste/);

console.log("✓ telegram OK");
process.exit(0);
