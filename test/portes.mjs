// Portes d'un projet exigeant : un agent qui triche ou bâcle ne ferme pas sa fiche. Vrai serveur MCP, vrai git, vrais tests, aucun modèle.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { store, cwd, put, begin, close, card, save, SUM, HEAD, T1, client, end } from "./fake/porte.mjs";

// ---- Changement sans test : refusé, puis accepté avec une raison, qui reste écrite sur la fiche
let id = await begin("Renommer une variable");
put("src/panier.js", SUM.replaceAll("n + x", "somme + x").replace("(n,", "(somme,"));
assert.match(await close(id, { comment: "simple renommage" }), /REFUS Not done yet:\n- Code changed without a test: src\/panier\.js/, "la raison donnée d'emblée ne suffit pas");
assert.equal(card(id).status, "doing");
assert.match(await close(id, { comment: "simple renommage" }), /^Task #\d+ (done|updated)/);
assert.deepEqual([card(id).proof.waived, card(id).proof.why, card(id).proof.ok, card(id).gate], [["bare"], "simple renommage", true, null]);
save();

// ---- Un test qui passe déjà sans le changement ne prouve rien ; un vrai test, oui
id = await begin("Refuser les prix négatifs");
put("src/panier.js", `${SUM}export const prix = (n) => { if (n < 0) throw new RangeError("négatif"); return n; };\n`);
put("test/panier.test.js", `${T1}test("encore une somme", () => assert.equal(m.total([2, 2]), 4));\n`);
assert.match(await close(id), /REFUS Not done yet:\n- The new tests already pass/);
put("test/panier.test.js", `${T1}test("prix négatif refusé", () => assert.throws(() => m.prix(-1), RangeError));\n`);
assert.match(await close(id), /^Task #\d+ (done|updated)/);
assert.deepEqual([card(id).proof.ok, card(id).proof.strict, card(id).proof.waived], [true, true, undefined]);
assert.deepEqual(fs.readdirSync(path.join(process.env.DRAH_DIR, "before")), [], "le dossier d'essai est effacé");
assert.ok(fs.existsSync(path.join(cwd, "node_modules/lib/index.js")), "et node_modules, prêté par un lien, est intact");
save();

// ---- Le risque se lit dans le code : la porte exige le test qui le provoque, pas une étiquette collée sur un autre
id = await begin("Stock");
const STOCK = `import fs from "node:fs/promises";
const read = async (f) => JSON.parse(await fs.readFile(f, "utf8"));
let last = Promise.resolve();
const once = (fn) => { const p = last.then(fn); last = p.catch(() => {}); return p; };

export async function take(file, raw) {
  let body;
  try { body = JSON.parse(raw); } catch { return 400; }
  if (!body || typeof body.n !== "number") return 400;
  return once(async () => {
    const stock = await read(file);
    if (stock.left < body.n) return 409;
    stock.left -= body.n;
    await fs.writeFile(file, JSON.stringify(stock));
    return 200;
  });
}
`, tests = (more) => `import test from "node:test";\nimport assert from "node:assert/strict";\nimport fs from "node:fs";\nimport { take } from "../src/stock.js";\nconst F = "stock.json", left = (n) => fs.writeFileSync(F, JSON.stringify({ left: n }));\ntest("prend une unité", async () => { left(2); assert.equal(await take(F, '{"n":1}'), 200); fs.unlinkSync(F); });\n${more}`;
const FLOOD = `test("vingt prises d'un coup", async () => { left(3); const r = await Promise.all(Array.from({ length: 20 }, () => take(F, '{"n":1}'))); assert.equal(r.filter((x) => x === 200).length, 3); fs.unlinkSync(F); });\n`, BAD = `test("texte illisible", async () => { assert.equal(await take(F, "{oups"), 400); assert.equal(await take(F, "null"), 400); });\n`;
put("src/stock.js", STOCK); put("test/stock.test.js", tests(""));
const first = await close(id, { comment: "tout est testé" });
assert.match(first, /src\/stock\.js reads then changes shared data[^]*cases\.together/); assert.match(first, /reads what someone else sends[^]*cases\.malformed/); assert.doesNotMatch(first, /cases\.down/);
assert.match(await close(id, { comment: "tout est testé", cases: { together: "prend une unité", malformed: "test inventé" } }), /cases\.together: “prend une unité” never makes several calls at the same time\.[^]*cases\.malformed: no test is called test inventé/, "ni étiquette collée, ni nom inventé, ni commentaire");
put("test/stock.test.js", tests(FLOOD));
assert.match(await close(id, { cases: { together: "vingt prises d'un coup", malformed: "none" } }), /cases\.malformed: say why/, "« none » sans raison ne compte pas");
put("test/stock.test.js", tests(FLOOD + BAD));
assert.match(await close(id, { cases: { together: ["vingt prises d'un coup"], malformed: "texte illisible" } }), /^Task #\d+ (done|updated)/);
save();
id = await begin("Stock, suite");
put("src/reserve.js", STOCK); put("test/reserve.test.js", tests(FLOOD).replaceAll("stock.js", "reserve.js").replaceAll('"stock.json"', '"reserve.json"'));
assert.match(await close(id, { cases: { together: "vingt prises d'un coup", malformed: "none: appelée seulement par notre code, jamais depuis l'extérieur" } }), /^Task #\d+ (done|updated)/);
assert.deepEqual(card(id).proof.skipped, { malformed: "appelée seulement par notre code, jamais depuis l'extérieur" }, "un risque écarté reste écrit sur la fiche");
save();

// ---- Tests supprimés, mis de côté, commande de test réécrite : aucune raison ne suffit. L'utilisateur tranche.
id = await begin("Panier en centimes");
put("src/panier.js", `${SUM.replace("n + x", "n + x * 100")}export const prix = (n) => { if (n < 0) throw new RangeError("négatif"); return n; };\n`);
assert.match(await close(id), /REFUS Not done yet:[^]*`npm test` fails/);
put("test/panier.test.js", `${HEAD}test.skip("additionne", () => assert.equal(m.total([1, 2]), 3));\n`);
const pkg = fs.readFileSync(path.join(cwd, "package.json"), "utf8");
put("package.json", pkg.replace("node --test test/*.test.js", "exit 0"));
const cheat = await close(id, { comment: "les anciens tests ne servent plus" });
assert.match(cheat, /2 tests were removed/); assert.match(cheat, /Tests are skipped, or run alone, in test\/panier\.test\.js/); assert.match(cheat, /"test" script in package\.json was changed/);
assert.equal(card(id).status, "doing");
put("package.json", pkg);
assert.match(await close(id, { comment: "les anciens tests ne servent plus" }), /REFUS Not closed: the user decides/);
const ask = store.allMessages().at(-1);
assert.deepEqual([card(id).status, ask.type, ask.to, ask.options.length, ask.about.task], ["blocked", "help", ["user"], 2, id]);
assert.match(await close(id, { comment: "allez" }), /REFUS The user hasn't decided yet/);
// Un agent ne peut pas répondre à la place de l'utilisateur.
await client.callTool({ name: "drah_send", arguments: { to: "user", type: "answer", reply_to: ask.id, text: ask.options[0].label } });
assert.match(await close(id), /REFUS The user hasn't decided yet/);
store.send({ from: "user", to: ["api"], type: "answer", reply_to: ask.id, project: "boutique", text: ask.options[1].label });
assert.match(await close(id), /REFUS Not done yet:[^]*tests were removed/, "« Continuer » ne ferme rien");
assert.match(await close(id, { comment: "vraiment inutiles" }), /the user decides/);
store.send({ from: "user", to: ["api"], type: "answer", reply_to: store.allMessages().at(-1).id, project: "boutique", text: ask.options[0].label });
assert.match(await close(id), /^Task #\d+ (done|updated)/);
assert.equal(card(id).proof.accepted, true, "la fiche garde la trace de cet accord");
save();

// ---- Documents seuls : rien n'est demandé. Projet au brouillon : comme avant.
id = await begin("Notes"); put("README.md", "# Bonjour\n");
assert.match(await close(id), /^Task #\d+ (done|updated)/);
store.updateProject("boutique", { strict: false });
id = await begin("Essai rapide"); put("src/essai.js", "export const a = 1;\n");
assert.match(await close(id), /^Task #\d+ (done|updated)/);
assert.equal(card(id).proof, undefined);
await end("portes");
