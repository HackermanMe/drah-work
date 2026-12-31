// Ce qu'un projet avait déjà ne se reproche pas, l'image donnée par l'utilisateur gagne, et une page dont les données sont en panne le dit.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import assert from "node:assert/strict";
import { store, cwd, put, begin, close, card, save, browser, end } from "./fake/porte.mjs";
if (!browser()) await end("existant");

const page = (css, body) => `<!doctype html><html lang="fr"><meta name="viewport" content="width=device-width"><title>Panier</title><style>${css}</style>${body}</html>`;
// Page d'avant, avec ses défauts et ses habitudes : la fiche n'en ajoute aucun, on ne lui en reproche aucun. Ce qu'elle ajoute de mal, si.
const old = page("body{font:16px sans-serif;margin:0}.g{color:#bbb}.w{width:600px}", '<p class="g">Vieux gris</p><div class="w">Vieux large</div><button class="i"></button><button>🛒 Vieux panier</button><!--ici-->');
put("vieux.html", old); save(); let id = await begin("Ajout propre");
put("vieux.html", old.replace("<!--ici-->", '<p class="neuf">Livré demain</p><!--ici-->'));
assert.match(await close(id, { pages: "vieux.html" }), /REFUS The checks pass\. One last look/, "rien de l'existant ne lui est reproché");
put("vieux.html", old.replace("<!--ici-->", '<p class="neuf" style="color:#ccc">Livré demain</p>'));
const own = await close(id, { pages: "vieux.html" });
assert.match(own, /“Livré demain” is hard to read/); assert.ok(!/Vieux|scrolls|<h1>/.test(own), own);
assert.match(await close(id, { pages: "none: pas la peine de regarder" }), /vieux\.html can be opened/, "une page qui s'ouvre ne s'esquive pas");
save();

// Une page qui charge des données : pas de cas de serveur réclamés, mais elle doit parler quand rien n'arrive.
const srv = http.createServer((q, r) => { if (q.url === "/favicon.ico") return void r.writeHead(404).end(); if (q.url === "/api") { r.setHeader("content-type", "application/json"); return void r.end('["Ada"]'); } r.setHeader("content-type", q.url.endsWith(".js") ? "text/javascript" : "text/html; charset=utf-8"); r.end(fs.readFileSync(path.join(cwd, "public", q.url === "/" ? "gens.html" : q.url.slice(1)))); });
await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const at = `http://127.0.0.1:${srv.address().port}/`;
fs.mkdirSync(path.join(cwd, "public"), { recursive: true });
const people = (more) => `const l = document.querySelector("ul");\nconst draw = (x) => { l.textContent = x; };\n${"// des lignes\n".repeat(20)}fetch("/api").then((r) => { if (!r.ok) throw new Error("non"); return r.json(); }).then((x) => draw(JSON.parse(JSON.stringify(x)).join()))${more};\n`;
id = await begin("Gens"); put("public/gens.html", page("body{font:16px sans-serif;margin:16px;color:#111;background:#fff}", '<h1>Gens</h1><ul></ul><script src="gens.js"></script>')); put("public/gens.js", people(".catch(() => {})")); put("test/gens.test.js", 'import test from "node:test";\nimport fs from "node:fs";\ntest("gens", () => { fs.readFileSync("public/gens.js"); });\n');
const mute = await close(id, { pages: at });
assert.match(mute, /every request answers 500\), the page says nothing/); assert.ok(!/cases\./.test(mute), mute);
put("public/gens.js", people(".catch(() => draw(\"Impossible de charger les gens. Réessaie.\"))"));
assert.match(await close(id, { pages: at }), /^Task #\d+ (done|updated)/);
srv.close(); srv.closeAllConnections(); save();

// L'utilisateur donne une image à suivre : nos goûts se taisent, et l'agent compare à l'image.
const pic = store.saveAttachment("maquette.png", fs.readFileSync(card(id).proof.shots[0]));
store.send({ from: "user", to: ["api"], project: "boutique", text: "Fais comme ça", files: [pic] });
id = await begin("Comme l'image"); put("copie.html", page("body{font:16px sans-serif;margin:16px;color:#111;background:#fff}button{min-height:44px;font:inherit;color:#111;background:#eee}", "<h1>Copie</h1><button>🎁 Offrir</button>"));
const like = await close(id, { pages: "copie.html" });
assert.match(like, /The checks pass/); assert.ok(like.includes(pic) && /open it and compare/.test(like), like);
assert.match(await close(id, { pages: "copie.html" }), /^Task #\d+ (done|updated)/);
save();
await end("existant");
