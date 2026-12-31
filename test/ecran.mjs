// Portes d'un projet exigeant, côté écran : la page est ouverte pour de vrai, mobile et ordinateur, clair et sombre. L'agent voit ses captures une fois.
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { cwd, put, images, begin, close, card, save, browser, end } from "./fake/porte.mjs";
if (!browser()) await end("ecran");

let id = await begin("Page panier");
const page = (css, body) => `<!doctype html><html lang="fr"><meta name="viewport" content="width=device-width"><title>Panier</title><style>${css}</style>${body}</html>`;
put("page.html", page("body{font:16px sans-serif;margin:0}.g{color:#bbb}.w{width:600px}button{width:16px;height:16px;padding:0;border:0}@media(prefers-color-scheme:dark){.d{background:#111}}", `<p class="g">Total</p><div class="w">Large</div><p class="d">Sombre</p><button></button><button>🛒 Payer</button><script>nimporte()</script>`));
assert.match(await close(id), /What people see changed: page\.html\. Give pages/);
const bad = await close(id, { pages: "page.html", comment: "c'est bon" });
for (const re of [/scrolls sideways \(600px for a 390px screen\), because of <div class="w">/, /“Total” is hard to read: contrast 1\.9, 4\.5 needed\. \(mobile light, mobile dark, desktop light, desktop dark\)/, /“Sombre” is hard to read[^\n]*\(mobile dark, desktop dark\)/, /Error in the page: ReferenceError: nimporte/, /no label that a screen reader/, /too small for a finger/, /Emoji used as an icon/, /No <h1>/]) assert.match(bad, re);
assert.equal(images, 2, "il voit sa page, téléphone et ordinateur");
put("page.html", page(":root{color-scheme:light dark}body{font:16px sans-serif;margin:16px;color:#1a1a1a;background:#fff}button{min-height:44px;padding:0 16px;background:#065f46;color:#fff;border:0}@media(prefers-color-scheme:dark){body{background:#111;color:#eee}}", "<h1>Panier</h1><p>Deux articles.</p><button>Payer</button>"));
assert.match(await close(id, { pages: ["page.html"] }), /^Task #\d+ (done|updated)/);
assert.equal(images, 0); assert.equal(card(id).proof.shots.length, 2); assert.ok(card(id).proof.shots.every((f) => fs.statSync(f).size > 1000), "les captures sont sur la fiche");
save();
id = await begin("Titre"); put("page.html", fs.readFileSync(path.join(cwd, "page.html"), "utf8").replace("Deux", "Trois"));
assert.match(await close(id, { pages: "page.html" }), /REFUS The checks pass\. One last look/, "rien à corriger : il regarde quand même une fois");
assert.match(await close(id, { pages: "page.html" }), /^Task #\d+ (done|updated)/);
save();
id = await begin("Style"); put("style.css", "a { color: #123456 }\n");
assert.match(await close(id), /Give pages/);
assert.match(await close(id, { pages: "http://localhost:1/", comment: "fait" }), /http:\/\/localhost:1\/: the page doesn't answer/);
assert.match(await close(id, { pages: "https://example.com/" }), /Only a local page/, "jamais une adresse extérieure");
assert.match(await close(id, { pages: "none: feuille pas encore utilisée" }), /^Task #\d+ (done|updated)/);
save();
await end("ecran");
