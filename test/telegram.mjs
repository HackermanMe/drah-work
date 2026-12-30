// Telegram contre un faux serveur de l'API : en groupe à plusieurs humains, puis dans une conversation privée.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import http from "node:http";
import assert from "node:assert/strict";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-telegram-"));
process.env.DRAH_DIR = path.join(tmp, "data");
process.env.DRAH_NO_SCOPE = "1";
Object.assign(process.env, { DRAH_HEAR_MS: "150", DRAH_RETRY_MS: "300", FAKE_OUT: path.join(tmp, "appels.jsonl"),
  ...Object.fromEntries([["CODEX", "codex"], ["GEMINI", "gemini"], ["ANTIGRAVITY", "agy"]].map(([k, f]) => [`DRAH_${k}_BIN`, path.join(path.dirname(fileURLToPath(import.meta.url)), "fake", `${f}.mjs`)])) }); // jamais les vrais outils
Object.assign(process.env, { PATH: "", HOME: tmp, USERPROFILE: tmp, APPDATA: tmp, LOCALAPPDATA: tmp }); // ni Copilot, Cursor… installés sur cet ordinateur

// ---------- Faux Telegram ----------
const updates = [], calls = [], refuse = new Set();
let uid = 1, mid = 100, down = false;
const of = (...methods) => calls.filter((c) => methods.includes(c.method));
const sent = () => of("sendMessage");
const last = () => sent().at(-1)?.body.text || "";
const field = (raw, name) => new RegExp(`name="${name}"\\r\\n(?:[^\\r]+\\r\\n)*\\r\\n([\\s\\S]*?)\\r\\n--`).exec(raw)?.[1];
const srv = http.createServer((req, res) => {
  let raw = "";
  req.setEncoding("latin1");
  req.on("data", (d) => (raw += d));
  req.on("end", async () => {
    raw = Buffer.from(raw, "latin1").toString("utf8");
    const method = req.url.split("/").pop();
    if (req.url.startsWith("/file/")) { res.writeHead(200); return res.end(`contenu de ${method}`); }
    const reply = (status, body) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); }, ok = (result) => reply(200, { ok: true, result });
    if (method === "getUpdates") { if (!updates.length) await new Promise((r) => setTimeout(r, 60)); return ok(updates.splice(0)); }
    if (down) return reply(502, { ok: false, description: "Bad Gateway" });
    const multipart = /^multipart/.test(req.headers["content-type"] || "");
    const body = multipart ? { raw, caption: field(raw, "caption")?.replace(/\r/g, ""), media: JSON.parse(field(raw, "media") || "null"), reply_markup: JSON.parse(field(raw, "reply_markup") || "null"), names: [...raw.matchAll(/filename="([^"]+)"/g)].map((m) => m[1]) } : raw ? JSON.parse(raw) : {};
    if (refuse.has(method)) { calls.push({ method: `${method} refusé`, body }); return reply(400, { ok: false, error_code: 400, description: "Bad Request" }); }
    const made = /^send(?!ChatAction|.*Draft)/.test(method) ? { message_id: mid++, ...(body.reply_markup ? { reply_markup: body.reply_markup } : {}) } : null;
    calls.push({ method, body, id: made?.message_id });
    if (method === "getMe") return ok({ username: "drahbot", can_read_all_group_messages: false });
    if (method === "getFile") return ok({ file_path: `f/${body.file_id}` });
    if (method === "sendMediaGroup") return ok(body.media.map((_, i) => (i ? { message_id: mid++ } : made)));
    ok(made || true);
  });
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
process.env.DRAH_TELEGRAM_API = `http://127.0.0.1:${srv.address().port}`;

const store = await import("../src/store.js");
const tg = await import("../src/telegram.js");
const text = await import("../src/telegram-text.js");
const approvals = await import("../src/approvals.js");
const votes = await import("../src/votes.js");
const usage = await import("../src/usage.js");
const runtime = await import("../src/runtime.js");
const hearing = await import("../src/transcribe.js");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 30_000) => { const from = Date.now(), end = from + ms; while (Date.now() < end) { const v = fn(); if (v) { if (process.env.LENT && Date.now() - from > 300) console.log(`${Date.now() - from} ms : ${what}`); return v; } await wait(15); } throw new Error(`délai dépassé : ${what} (dernier envoi : ${JSON.stringify(calls.at(-1))?.slice(0, 300)})`); };
const find = (re) => store.allMessages().find((m) => re.test(m.text));

// ---------- Mise en forme ----------
{
  const table = "Routes :\n| Route | Prix |\n|--|--|\n| `/a` | 12 $ |\nSuite == fin";
  assert.ok(text.needsRich(table) && !text.needsRich("**Fait**\n- a\n- b") && text.needsRich("a".repeat(4000)) && !text.needsRich("```\n| a |\n|--|\n```"));
  assert.equal(text.toRich(table), "Routes :\n\n| Route | Prix |\n|--|--|\n| `/a` | 12 \\$ |\n\nSuite \\=\\= fin");
  assert.equal(text.toRich("un\ndeux\n- <b>x\n```\na $ b\n```"), "un  \ndeux\n\n- &lt;b>x\n```\na $ b\n```");
  assert.equal(text.toHtml("## Titre\n**gras** et `a<b`\n- [x] fait\n> cité\n[f](src/a.ts) ~~non~~ 2 * 3 * 4"), "<b>Titre</b>\n<b>gras</b> et <code>a&lt;b</code>\n☑ fait\n<blockquote>cité</blockquote>\nf <s>non</s> 2 * 3 * 4");
  assert.equal(text.toHtml("Je code :\n```ts\nconst a"), 'Je code :\n<pre><code class="language-ts">const a</code></pre>', "bloc pas encore fini");
  assert.equal(text.fromEntities("lis ça  vite", [{ type: "text_link", offset: 4, length: 2, url: "https://ex.com" }, { type: "bold", offset: 6, length: 6 }]), "lis [ça](https://ex.com)  **vite**");
  assert.equal(text.fromRich([{ type: "heading", size: 2, text: "Plan" }, { type: "list", items: [{ label: "•", blocks: [{ type: "paragraph", text: ["fais ", { type: "bold", text: "ça" }] }] }] }]), "## Plan\n\n- fais **ça**");
  const parts = text.split(`\`\`\`js\n${"ligne\n".repeat(900)}\`\`\``);
  assert.ok(parts.length === 2 && parts.every((p) => p.startsWith("```js") && p.endsWith("```") && p.length < 3600), "un bloc de code coupé reste un bloc de code");
}

// ---------- Groupe ----------
const GROUP = { id: -1001, type: "supergroup", title: "Équipe" };
const ALICE = { id: 1, first_name: "Alice", username: "alice" }, BOB = { id: 2, first_name: "Bob", username: "bob" }, EVE = { id: 3, first_name: "Eve" };
let CHAT = GROUP;
const say = (from, body, extra = {}) => { const message_id = mid++; updates.push({ update_id: uid++, message: { message_id, chat: CHAT, from, text: body, ...extra } }); return message_id; };
const tap = (from, data, message_id) => updates.push({ update_id: uid++, callback_query: { id: `cb${uid}`, from, data, message: { chat: CHAT, message_id } } });
const answers = () => of("answerCallbackQuery").map((c) => c.body.text);
const agent = (name) => { const dir = path.join(tmp, name); fs.mkdirSync(dir); store.registerFolder(dir); return dir; };
store.joinProject("shop", agent("front"));
store.upsertAgent("front", { hosted: true, engine: "gemini", runState: "idle" }); // disponible, sans processus à lancer

const { pairCode, readsGroups } = await tg.configure("TOKEN");
assert.equal(readsGroups, false);
tg.startTelegram();

// Appairage dans le groupe (commande suffixée du nom du bot) : Alice devient la première humaine.
say(ALICE, `/start@drahbot ${pairCode}`);
await until("appairage", () => tg.config().chatId === GROUP.id);
assert.deepEqual(tg.config().humans.map((h) => h.name), ["Alice"]);
await until("menu des commandes", () => of("setMyCommands")[0]?.body.commands.some((c) => c.command === "agents"));

// Eve n'est pas invitée ; Alice parle à Bob, pas aux agents : ni l'un ni l'autre n'est transmis, et le bot se tait.
{
  const before = store.allMessages().length, n = calls.filter((c) => /^send/.test(c.method)).length;
  say(EVE, "@front supprime tout");
  say(ALICE, "Bob, tu manges où ?");
  await wait(300);
  assert.deepEqual([store.allMessages().length, calls.filter((c) => /^send/.test(c.method)).length], [before, n]);
}

// Bob rejoint avec un code à usage unique, puis suit l'agent front.
const { code } = tg.invite();
say(BOB, `/start ${code}`);
await until("Bob invité", () => tg.config().humans.length === 2);
assert.equal(tg.config().invites.length, 0, "code consommé");
say(BOB, "/suivre @front");
await until("Bob suit front", () => tg.config().humans.find((h) => h.id === 2)?.follows?.includes("front"));

// Alice parle à front : le message garde son autrice, un 👀 sert d'accusé de réception.
const origin = say(ALICE, "@front ajoute la pagination");
const asked = await until("message d'Alice", () => find(/pagination/));
assert.deepEqual([asked.by, asked.via, asked.to], ["Alice", "telegram", ["front"]]);
assert.match(store.formatDelivery("front", [asked]), /the human Alice .*answer briefly/);
await until("accusé", () => of("setMessageReaction").some((c) => c.body.message_id === origin && c.body.reaction[0].emoji === "👀"));

// La réponse de front cite la demande et mentionne Alice ; un besoin spontané mentionne Bob, qui suit front.
store.send({ from: "front", to: ["user"], text: "Pagination faite", type: "answer", project: "shop", reply_to: asked.id });
await until("réponse à Alice", () => /Pagination faite/.test(last()));
assert.ok(/@alice/.test(last()) && !/@bob/.test(last()));
assert.equal(sent().at(-1).body.reply_parameters.message_id, origin);
store.upsertAgent("front", { label: "Site <Front>" });
store.send({ from: "front", to: ["user"], text: "Quelle couleur pour le bouton ?", type: "help", project: "shop" });
await until("aide", () => /couleur/.test(last()));
assert.match(last(), /^🙋 <b>Site &lt;Front&gt;<\/b> te demande · @bob\n/);
store.send({ from: "front", to: ["user"], text: "Contrat **prêt** :\n```ts\nconst a = 1 < 2;\n```", type: "info", project: "shop" });
await until("markdown", () => /prêt/.test(last()));
assert.deepEqual([sent().at(-1).body.parse_mode, sent().at(-1).body.disable_notification], ["HTML", true]);
assert.match(last(), /<b>prêt<\/b> :\n<pre><code class="language-ts">const a = 1 &lt; 2;<\/code><\/pre>/);
say(ALICE, "@site-front et le nom affiché ?"); // on peut l'appeler par son nom affiché
assert.deepEqual((await until("nom affiché", () => find(/nom affiché/))).to, ["front"]);
assert.equal(find(/nom affiché/).text, "@front et le nom affiché ?", "les agents ne connaissent que le nom technique");
store.send({ from: "front", to: ["user"], text: "Vu avec @front, voir `@front` et @inconnu", type: "info", project: "shop" });
await until("nom dans le texte", () => /Vu avec/.test(last()));
assert.match(last(), /Vu avec Site &lt;Front&gt;, voir <code>@front<\/code> et @inconnu/, "le nom affiché, sans lien vers un inconnu");
// Même nom sur deux étages, accents, et un nom affiché qui est aussi le nom technique d'un autre.
{
  const mk = (name, project, label) => { fs.mkdirSync(path.join(tmp, name)); store.upsertAgent(name, { cwd: path.join(tmp, name), label }); store.joinProject(project, path.join(tmp, name)); };
  mk("a-un", "un", "Zoé B."); mk("a-deux", "deux", "Zoé B."); mk("zed", "deux", "a-un");
  assert.deepEqual([store.mentionsIn("@Zoé-B vois ça", "deux"), store.mentionsIn("@zoe-b vois ça", "un"), store.mentionsIn("@a-un", "deux"), store.mentionsIn("moi@zoé-b.fr", "un")], [["a-deux"], ["a-un"], ["a-un"], []]);
  assert.equal(store.send({ from: "user", to: [], text: "@Zoé-B : @media et @tous", project: "deux" }).text, "@a-deux : @media et @tous");
  for (const n of ["a-un", "a-deux", "zed"]) store.forgetAgent(n);
  for (const p of ["un", "deux"]) store.deleteProject(p);
}

// Question avec propositions : un bouton par réponse, un clic répond à l'agent, une seule fois, sans fermer son autre question.
const ask = (body, options) => store.send({ from: "front", to: ["user"], text: body, type: "help", project: "shop", options: store.cleanChoices(options) });
const q1 = ask("Je garde Apple Pay ?", [{ label: "Garder", detail: "deux jours de plus" }, { label: "Retirer", recommended: true }]);
const card1 = await until("boutons", () => sent().find((c) => /Apple Pay/.test(c.body.text))), rows = card1.body.reply_markup.inline_keyboard.flat();
assert.deepEqual(rows.map((r) => [r.text, r.style]), [["1. Retirer", "primary"], ["2. Garder", undefined]]);
assert.match(card1.body.text, /1\. <b>Retirer<\/b> \(conseillé\)\n2\. <b>Garder<\/b>\ndeux jours de plus/);
const q2 = ask("Je publie ce soir ?", [{ label: "Oui" }, { label: "Non" }]);
await until("deux boutons sur une ligne", () => sent().at(-1).body.reply_markup?.inline_keyboard[0].length === 2);
tap(EVE, rows[0].callback_data, card1.id);
tap(BOB, rows[0].callback_data, card1.id);
const picked = await until("choix transmis", () => store.allMessages().find((m) => m.reply_to === q1.id));
assert.deepEqual([picked.text, picked.type, picked.by, picked.to[0]], ["Retirer", "answer", "Bob", "front"]);
assert.match(store.formatDelivery("front", [picked]), /in reply to your message #\d+ “Je garde Apple Pay \?”/);
const edits = () => of("editMessageReplyMarkup").map((c) => [c.body.message_id, c.body.reply_markup.inline_keyboard[0]?.[0].text]);
await until("la réponse remplace les boutons", () => edits().some(([id, t]) => id === card1.id && t === "✓ Retirer"));
assert.ok(!store.isOpenQuestion(q1) && store.isOpenQuestion(q2), "l'autre question reste ouverte");
store.announceTask("shop", store.addTask("shop", { title: "Annonce", assignee: "front", created_by: "user" }), "user");
assert.ok(store.isOpenQuestion(q2), "l'annonce d'une tâche ne répond pas à une question");
tap(BOB, rows[1].callback_data, card1.id);
await until("second clic refusé", () => answers().includes("Déjà répondu."));
assert.equal(store.allMessages().filter((m) => m.reply_to === q1.id).length, 1);
store.send({ from: "user", to: ["front"], text: "Oui, à 20 h", type: "answer", reply_to: q2.id, project: "shop" });
await until("répondu dans l'interface : les boutons partent", () => edits().some(([, t]) => t === "✓ Oui, à 20 h"));

// Un numéro de tâche ne dit rien à quelqu'un qui lit : son titre prend la place.
const tva = store.addTask("shop", { title: "Ajouter la TVA", assignee: "front", created_by: "user" }).id;
assert.equal(store.named(`Tâche #${tva} : Ajouter la TVA. Puis #1234567, #${tva} « Ajouter la TVA » et #${tva} : à relire`, "shop"), `Tâche « Ajouter la TVA ». Puis #1234567, « Ajouter la TVA » et « Ajouter la TVA » : à relire`);
for (const said of [` : Ajouter la TVA`, " « Ajouter la TVA »", " (ajouter la TVA)", ": Ajouter la TVA", " Ajouter la TVA", " — Ajouter la TVA", " « La TVA »", ""]) assert.equal(store.named(`Finie : #${tva}${said}.`, "shop"), "Finie : « Ajouter la TVA ».", said);
store.send({ from: "front", to: ["user"], type: "info", text: `J'ai fini #${tva}, tu peux regarder.`, project: "shop" });
await until("le titre part sur Telegram", () => sent().some((c) => /J'ai fini « Ajouter la TVA », tu peux regarder/.test(c.body.text)));

// Fichiers d'un agent : l'image et le texte font une bulle, plusieurs images un album, le reste suit en document, avec leur nom.
const file = (name) => store.saveAttachment(name, Buffer.from(name)), png = file("Écran.png"), csv = file("ventes.csv");
store.send({ from: "front", to: ["user"], text: "Voici l'**écran**", type: "done", project: "shop", files: [png, csv, path.join(tmp, "absent.png")] });
await until("deux fichiers envoyés", () => of("sendDocument").length === 1);
assert.deepEqual([of("sendPhoto")[0].body.names, of("sendPhoto")[0].body.caption, of("sendDocument")[0].body.names], [["Ecran.png"], "✅ <b>Site &lt;Front&gt;</b> a terminé\nVoici l'<b>écran</b>", ["ventes.csv"]]);
store.send({ from: "front", to: ["user"], text: "Les trois pages", type: "info", project: "shop", files: [png, file("b.png"), file("c.mp4"), file("voix.ogg")] });
const album = await until("album", () => of("sendMediaGroup")[0]);
assert.deepEqual([album.body.media.map((m) => m.type), /Les trois pages/.test(album.body.media[0].caption), album.body.names.length], [["photo", "photo", "video"], true, 3]);
await until("vocal d'un agent", () => of("sendVoice").length === 1);
refuse.add("sendPhoto");
store.send({ from: "front", to: ["user"], text: "Page entière", type: "info", project: "shop", files: [png] });
await until("photo refusée : envoyée en document", () => of("sendDocument").length === 2);
refuse.clear();

// Tableau : message riche ; si Telegram le refuse, un message classique arrive quand même.
const table = "Routes :\n\n| Route | Prix |\n|--|--|\n| `/a` | 12 |";
store.send({ from: "front", to: ["user"], text: table, type: "info", project: "shop" });
const rich = await until("message riche", () => of("sendRichMessage")[0]);
assert.match(rich.body.rich_message.markdown, /^\*\*Site \\<Front\\>\*\*\n\nRoutes :\n\n\| Route \| Prix \|\n/);
refuse.add("sendRichMessage");
store.send({ from: "front", to: ["user"], text: table, type: "info", project: "shop" });
await until("repli classique", () => /<pre>Route {2}Prix\n\/a {5}12<\/pre>/.test(last()));
refuse.clear();

// Réactions, dans les deux sens : posées sous le bon message, sans message en plus ; un émoji inconnu de Telegram a un proche.
{
  const on = say(ALICE, "@front merci !"), thanks = await until("merci", () => find(/merci !/));
  await until("accusé", () => of("setMessageReaction").some((c) => c.body.message_id === on));
  const n = sent().length;
  store.react({ from: "front", on: thanks.id, emoji: "✅" });
  await until("réaction posée", () => of("setMessageReaction").some((c) => c.body.message_id === on && c.body.reaction[0]?.emoji === "👌"));
  assert.equal(sent().length, n);
  const told = store.allMessages().find((m) => m.text === "Pagination faite"), at = sent().find((c) => /Pagination faite/.test(c.body.text)).id;
  const react = (user, was, now) => updates.push({ update_id: uid++, message_reaction: { chat: CHAT, message_id: at, user, old_reaction: was.map((emoji) => ({ type: "emoji", emoji })), new_reaction: now.map((emoji) => ({ type: "emoji", emoji })) } });
  const mine = () => store.allMessages().filter((m) => m.type === "react" && m.on === told.id).map((m) => [m.text, !!m.off, m.by]);
  react(EVE, [], ["💩"]);
  react(ALICE, [], ["❤"]);
  react(ALICE, ["❤"], []);
  await until("réaction reçue puis retirée", () => mine().length === 2);
  assert.deepEqual(mine(), [["❤️", false, "Alice"], ["❤️", true, "Alice"]]);
}

// « Seulement quand je suis loin » : devant l'interface, rien ne part sauf la réponse à un message écrit du téléphone ; en partant, seules les questions encore ouvertes arrivent.
{
  const presence = await import("../src/presence.js");
  store.saveSettings({ awayOnly: true });
  presence.here();
  const n = sent().length;
  store.send({ from: "front", to: ["user"], text: "Page terminée", type: "done", project: "shop" });
  const seen = store.send({ from: "front", to: ["user"], text: "Question déjà réglée ?", type: "help", project: "shop" });
  store.send({ from: "user", to: ["front"], text: "Oui", type: "answer", reply_to: seen.id, project: "shop" });
  store.send({ from: "front", to: ["user"], text: "Quel domaine ?", type: "help", project: "shop" });
  store.send({ from: "front", to: ["user"], text: "Encore la pagination", type: "answer", reply_to: asked.id, project: "shop" });
  await until("réponse au téléphone", () => /Encore la pagination/.test(last()));
  await wait(200);
  assert.equal(sent().length, n + 1, "devant l'interface, Telegram se tait");
  presence.gone();
  await until("question en attente", () => /Quel domaine/.test(last()));
  assert.equal(sent().length, n + 2);
  store.saveSettings({ awayOnly: false });
}

// Autorisation : Eve ne peut pas décider, Bob si, et le message dit qui a tranché.
{
  const decision = approvals.request("front", "Bash", { command: "rm -rf dist" });
  const card = await until("demande affichée", () => sent().find((c) => /demande ton accord/.test(c.body.text)));
  assert.match(card.body.text, /@bob[\s\S]*rm -rf dist/);
  assert.deepEqual(card.body.reply_markup.inline_keyboard[0].map((b) => b.style), ["success", "danger"]);
  const id = approvals.list()[0].id;
  tap(EVE, `ok:${id}`, card.id);
  await until("refus d'Eve", () => answers().some((t) => /Seules les personnes invitées/.test(t)));
  assert.equal(approvals.list().length, 1, "toujours en attente");
  tap(BOB, `ok:${id}`, card.id);
  assert.equal((await decision).allow, true);
  await until("décision affichée", () => of("editMessageText").some((c) => /Autorisé par Bob/.test(c.body.text)));
}

// Retrait d'un invité : effet immédiat, codes en attente annulés, et jamais la dernière personne (le groupe entier serait accepté).
{
  const spare = tg.invite().code, q3 = ask("Encore ?", [{ label: "Oui" }, { label: "Non" }]);
  assert.equal(tg.removeHuman(BOB.id).name, "Bob");
  say(BOB, "@front je suis encore là ?");
  say(BOB, `/start ${spare}`);
  tap(BOB, `re:${q3.id}:0`, 1);
  say(ALICE, "@front après le retrait");
  await until("Alice écrit toujours", () => find(/après le retrait/));
  assert.ok(!find(/je suis encore là/) && !store.allMessages().some((m) => m.reply_to === q3.id), "une personne retirée ne compte plus");
  assert.deepEqual(tg.config().humans.map((h) => h.name), ["Alice"]);
  assert.throws(() => tg.removeHuman(ALICE.id), /dernière personne/);
  assert.throws(() => tg.removeHuman(EVE.id), /pas dans la liste/);
}

// Le groupe devient un « supergroupe » (bot nommé administrateur) : Telegram change son numéro, le lien suit.
updates.push({ update_id: uid++, message: { message_id: mid++, chat: GROUP, from: ALICE, migrate_to_chat_id: -2002 } });
await until("nouveau numéro du groupe", () => tg.config().chatId === -2002);

// ---------- Conversation privée ----------
CHAT = { id: 1, type: "private" };
const again = await tg.configure("TOKEN2");
say(ALICE, `/start ${again.pairCode}`);
await until("appairage privé", () => tg.config().chatId === 1 && /Écris comme/.test(last()));

// Sans mention : la personne avec qui on parlait. Les mises en forme de Telegram deviennent du Markdown.
say(ALICE, "Ajoute un test rapide", { entities: [{ type: "bold", offset: 10, length: 4 }] });
const plain = await until("dernier interlocuteur", () => find(/Ajoute un/));
assert.deepEqual([plain.to, plain.text, plain.project], [["front"], "Ajoute un **test** rapide", "shop"]);
store.send({ from: "front", to: ["user"], text: "Test ajouté", type: "answer", project: "shop", reply_to: plain.id });
await until("réponse", () => /Test ajouté/.test(last()));
assert.equal(sent().at(-1).body.reply_parameters, undefined, "inutile de citer le message juste au-dessus");
say(ALICE, undefined, { rich_message: { blocks: [{ type: "heading", size: 3, text: "Plan riche" }, { type: "paragraph", text: "Vas-y" }] }, reply_to_message: { message_id: sent().at(-1).id }, quote: { text: "Test" } });
const riche = await until("message riche reçu", () => find(/Plan riche/));
assert.equal(riche.text, "> Test\n\n### Plan riche\n\nVas-y");

// Personne à qui on parlait, mais un seul agent dans l'équipe : rien à choisir.
store.joinProject("shop", agent("parti"));
store.send({ from: "user", to: ["parti"], text: "Merci pour tout", project: "shop" });
store.forgetAgent("parti");
say(ALICE, "Relis le README");
assert.deepEqual((await until("envoyé au seul agent", () => find(/Relis le README/))).to, ["front"]);
assert.ok(!sent().some((c) => c.body.text === "À qui ?"));

// Deux personnes possibles : le bot demande, un bouton envoie. Un agent jamais lancé : on le dit, et on peut le lancer.
store.joinProject("shop", agent("back"));
store.upsertAgent("back", { engine: "gemini" });
store.send({ from: "back", to: ["user"], text: "Je m'occupe du paiement", type: "info", project: "shop" });
await until("back a parlé", () => /paiement/.test(last()));
const vague = say(ALICE, "Pense aux remises");
const which = await until("à qui ?", () => sent().find((c) => c.body.text === "À qui ?"));
assert.deepEqual(which.body.reply_markup.inline_keyboard.flat().map((b) => b.text), ["back", "Site <Front>"]);
tap(ALICE, "to:0", which.id);
const chosen = await until("envoyé à back", () => find(/remises/));
assert.deepEqual([chosen.to, of("deleteMessage")[0].body.message_id], [["back"], which.id]);
await until("accusé sous le message d'origine", () => of("setMessageReaction").some((c) => c.body.message_id === vague));
const asleep = await until("back n'est pas lancé", () => sent().find((c) => /n'est pas lancé : ton message l'attend/.test(c.body.text)));
tap(ALICE, asleep.body.reply_markup.inline_keyboard[0][0].callback_data, asleep.id);
await until("back démarre et répond", () => find(/Tout est prêt/) && store.agent("back").status === "idle");

// Plusieurs photos envoyées d'un coup : un seul message ; un fichier sans extension reste lisible ; un trop gros est expliqué.
say(ALICE, undefined, { media_group_id: "g1", photo: [{ file_id: "petit" }, { file_id: "p1" }], caption: "@front les maquettes" });
say(ALICE, undefined, { media_group_id: "g1", photo: [{ file_id: "p2" }] });
say(ALICE, undefined, { media_group_id: "g1", document: { file_id: "d1", file_name: "Dockerfile" } });
const shots = await until("album reçu", () => find(/maquettes/));
assert.deepEqual(shots.files.map((f) => store.shownName(f)), ["photo.jpg", "photo.jpg", "Dockerfile.txt"]);
assert.equal(fs.readFileSync(shots.files[0], "utf8"), "contenu de p1");
say(ALICE, "@front", { text: undefined, caption: "@front la vidéo", video: { file_id: "v", file_name: "demo.mp4", file_size: 30e6 } });
await until("trop gros", () => /demo\.mp4[\s\S]*20 Mo/.test(last()));

// Vocal : écrit par une fenêtre ouverte de l'interface ; sans fenêtre, le texte est demandé et le vocal reste attaché.
const listen = ({ id, file }) => { assert.ok(fs.existsSync(file)); assert.ok(hearing.take(id) && !hearing.take(id), "une seule fenêtre écoute"); setTimeout(() => hearing.done(id, { text: "relance les tests", peaks: [10, 90] }), 50); };
hearing.events.on("listen", listen);
const spoken = say(ALICE, undefined, { voice: { file_id: "vo", duration: 3 }, reply_to_message: { message_id: sent().find((c) => /Test ajouté/.test(c.body.text)).id } });
const heard = await until("vocal transcrit", () => find(/relance les tests/));
assert.deepEqual([heard.to, heard.voice.seconds, heard.voice.peaks, store.shownName(heard.voice.file)], [["front"], 3, [10, 90], "voice.ogg"]);
await until("ce qui a été compris", () => sent().some((c) => /<blockquote expandable>relance les tests/.test(c.body.text) && c.body.reply_parameters.message_id === spoken));
hearing.events.off("listen", listen);
say(ALICE, undefined, { voice: { file_id: "vo2", duration: 2 }, reply_to_message: { message_id: sent().find((c) => /Test ajouté/.test(c.body.text)).id } });
const prompt = await until("texte demandé", () => sent().find((c) => c.body.reply_markup?.force_reply));
say(ALICE, "augmente la marge", { reply_to_message: { message_id: prompt.id } });
const typed = await until("vocal écrit à la main", () => find(/augmente la marge/));
assert.deepEqual([typed.to, typed.voice.seconds], [["front"], 2]);

// Vote tranché par l'équipe : le résultat arrive sans sonner, un bouton change la décision.
const v = votes.open({ from: "front", project: "shop", question: "REST ou GraphQL ?", options: ["REST", "GraphQL"], voters: ["back"] });
votes.cast({ from: "back", id: v.id, choice: 1, why: "plus simple" });
votes.tick();
const result = await until("résultat du vote", () => sent().find((c) => /Vote terminé/.test(c.body.text)));
assert.match(result.body.text, /REST ou GraphQL \?\n<b>REST<\/b>[\s\S]*• back : REST \(plus simple\)/);
assert.deepEqual([result.body.disable_notification, result.body.reply_markup.inline_keyboard.flat().map((b) => b.text)], [true, ["Plutôt GraphQL"]]);
tap(ALICE, result.body.reply_markup.inline_keyboard[0][0].callback_data, result.id);
await until("décision changée", () => votes.verdictOf(v.id).from === "user" && edits().some(([id, t]) => id === result.id && t === "✓ GraphQL"));

// Réponse qui s'écrit : elle apparaît au fil des mots, un appui sur « Arrêter » interrompt l'agent. Rien si la demande vient de l'interface.
{
  const draft = (body) => runtime.events.emit("agent", { type: "draft", agent: "front", text: body });
  draft("Je regarde **ça**");
  const first = await until("brouillon", () => of("sendMessageDraft")[0]);
  assert.deepEqual([first.body.text, first.body.can_stop], ["<b>Site &lt;Front&gt;</b>\nJe regarde <b>ça</b>", true]);
  updates.push({ update_id: uid++, stopped_message_generation: { chat: CHAT, draft_id: first.body.draft_id } });
  await until("arrêté", () => /s'arrête/.test(last()));
  draft(null);
  store.send({ from: "user", to: ["front"], text: "depuis l'ordinateur", project: "shop" });
  draft("Je réponds à l'écran");
  await wait(200);
  draft(null);
  assert.equal(of("sendMessageDraft").length, 1);
}

// Commandes : qui fait quoi, où en est le travail.
say(ALICE, "/agents");
await until("équipe", () => /<b>shop<\/b>[\s\S]*🟢 Site &lt;Front&gt; \(<code>@front<\/code>\) : disponible/.test(last()));
say(ALICE, "/taches");
await until("tâches", () => /<b>shop<\/b>\n<i>À faire<\/i>\n• Annonce · Site/.test(last()));
say(ALICE, "/stop");
await until("personne à arrêter", () => /Personne ne travaille/.test(last()));

// Limite d'abonnement : annoncée une fois, avec un bouton par autre abonnement. Quand elle est levée, on propose de revenir.
store.upsertAgent("front", { hosted: true, runState: "idle", engine: "claude" });
store.send({ from: "user", to: ["front"], text: "refais le total", project: "shop" });
usage.set("codex", [{ id: "five_hour", used: 0.12, until: Date.now() + 36e5 }, { id: "seven_day", used: 0.41, until: Date.now() + 6e8 }]);
usage.hit(store.agent("front"), "You've hit your weekly limit · resets in 3 hours");
const limit = await until("limite annoncée", () => sent().find((c) => /limite de ton abonnement Claude est atteinte/.test(c.body.text)));
assert.match(limit.body.text, /<b>Site &lt;Front&gt;<\/b> reprendra tout seul (\S+ )?à \d\d:\d\d\. Rien n'est perdu\.\nDéjà utilisé : ChatGPT à 41 %\./, "de quoi choisir la suite");
assert.deepEqual(limit.body.reply_markup.inline_keyboard.flat().map((b) => b.text), ["Passer sur ChatGPT", "Passer sur Gemini", "Passer sur Gemini entreprise"]);
say(ALICE, "/agents");
await until("la limite se voit dans l'équipe", () => /limite de l'abonnement, reprend/.test(last()));
tap(ALICE, limit.body.reply_markup.inline_keyboard[0][0].callback_data, limit.id);
await until("passé sur Codex", () => store.agent("front").engine === "codex" && edits().some(([id, t]) => id === limit.id && t === "✓ Passé sur ChatGPT"));
await until("Codex a répondu", () => find(/Terminé côté Codex/));
usage.lift("claude");
const lifted = await until("abonnement revenu", () => sent().find((c) => /de nouveau disponible/.test(c.body.text)));
tap(ALICE, lifted.body.reply_markup.inline_keyboard[1][0].callback_data, lifted.id);
await until("laissé sur Codex", () => !store.agent("front").relayFrom && store.agent("front").engine === "codex");
say(ALICE, "/agents");
await until("part utilisée des abonnements au travail", () => /<i>Abonnement utilisé : ChatGPT à 41 %<\/i>/.test(last()));

// Coupure du réseau : le message attend et part une seule fois ; les liens entre messages survivent à un redémarrage.
down = true;
store.send({ from: "front", to: ["user"], text: "Envoyé pendant la coupure", type: "done", project: "shop" });
await wait(400);
down = false;
await until("message en retard", () => /pendant la coupure/.test(last()));
assert.equal(sent().filter((c) => /pendant la coupure/.test(c.body.text)).length, 1);
await until("liens gardés sur le disque", () => JSON.parse(fs.readFileSync(path.join(store.DIR, "telegram-links.json"), "utf8")).links.some(([id]) => id === sent().at(-1).id));

console.log("✓ telegram OK");
process.exit(0);
