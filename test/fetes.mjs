// Fêtes de l'étage : elles ne reviennent qu'une fois par an, alors leurs dates se vérifient ici. Une fiche de pays mal remplie aussi.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";

const UI = path.join(path.dirname(fileURLToPath(import.meta.url)), "../ui"), VITE = path.join(UI, "node_modules/vite/dist/node/index.js"), src = (p) => path.join(UI, "src", p);
if (!fs.existsSync(VITE)) { console.log("✓ fêtes : ignoré, l'interface n'est pas installée"); process.exit(); }
const out = fs.mkdtempSync(path.join(os.tmpdir(), "drah-fetes-"));
globalThis.document = { documentElement: { lang: "fr" } };
await (await import(pathToFileURL(VITE).href)).build({
  configFile: false, root: UI, logLevel: "error", publicDir: false, resolve: { alias: { "@": src("") } },
  build: { outDir: out, emptyOutDir: false, minify: false, lib: { entry: { fetes: src("office/fetes.ts"), pays: src("office/pays.ts") }, formats: ["es"], fileName: (_, n) => `${n}.mjs` } },
});
const load = (n) => import(pathToFileURL(path.join(out, `${n}.mjs`)).href), { FETES, feteNow } = await load("fetes"), { PAYS } = await load("pays");
const on = (y, m, d, h = 12) => feteNow("auto", new Date(y, m - 1, d, h));

assert.deepEqual([on(2026, 12, 17), on(2026, 12, 18), on(2026, 12, 26, 23), on(2026, 12, 27)], [undefined, "noel", "noel", undefined]);
assert.deepEqual([on(2026, 12, 30), on(2026, 12, 31, 0), on(2027, 1, 1, 0), on(2027, 1, 5, 23), on(2027, 1, 6, 0)], [undefined, "an", "an", "an", undefined], "le Nouvel An passe d'une année à l'autre");
assert.deepEqual([on(2027, 2, 14), on(2027, 2, 15), on(2026, 10, 31), on(2026, 11, 1)], ["coeur", undefined, "halloween", undefined]);
assert.deepEqual([on(2027, 4, 26), on(2027, 4, 27), on(2027, 4, 28)], [undefined, "togo", undefined]);
assert.deepEqual([feteNow("", new Date(2027, 0, 1)), feteNow(undefined, new Date(2027, 0, 1)), feteNow("togo", new Date(2027, 0, 1))], [undefined, undefined, "togo"], "jamais, étages d'exemple, choisie dans les réglages");
for (const [id, f] of Object.entries(FETES)) assert.ok(f.name && f.title() && f.duo.length === 2, id);
for (const p of PAYS) assert.ok(p.drapeau.every((r) => r.length === p.drapeau[0].length && [...r].every((k) => p.couleurs[k])) && p.guirlande.length === 3 && p.guirlande.every((k) => p.couleurs[k]), p.titre);

fs.rmSync(out, { recursive: true, force: true });
console.log("✓ fêtes OK");
