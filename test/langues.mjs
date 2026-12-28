// Langues : tout texte affiché est en anglais dans le code et a sa version française, et inversement. Réglage, puis langue de l'ordinateur.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-langues-"));
process.env.DRAH_DIR = tmp;
delete process.env.DRAH_LANG;

// 1. Les deux dictionnaires suivent le code. Le code est lu par TypeScript, installé avec l'interface.
const TS = path.join(ROOT, "ui/node_modules/typescript/lib/typescript.js");
if (fs.existsSync(TS)) {
  const ts = (await import(pathToFileURL(TS).href)).default;
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? walk(path.join(d, f.name)) : /\.(js|ts|tsx)$/.test(f.name) && !/^fr\.(js|ts)$/.test(f.name) ? [path.join(d, f.name)] : []));
  const dict = (file) => new Function(`return ${fs.readFileSync(path.join(ROOT, file), "utf8").replace(/^[\s\S]*?export default /, "").replace(/( as Record<string, string>)?;\s*$/, "")}`)();
  const marks = (s) => [...new Set(s.match(/\{\d\}/g))].sort().join();
  const FRENCH = /[éèêàùçôîâûœÉÈÀÇ«»]/;
  // Français voulu dans le code : la typographie, les commandes Telegram et les mots que d'anciennes versions ont enregistrés.
  const WANTED = new Set(["« ", " »", "à", "arrêter", "tâches", "taches", "équipe", "Français", "Ablodé !"]);

  for (const [name, dirs, file] of [["moteur", ["src", "bin"], "src/fr.js"], ["interface", ["ui/src"], "ui/src/lib/fr.ts"]]) {
    const FR = dict(file), keys = new Set(), strings = new Set(), left = [];
    for (const f of dirs.flatMap((d) => walk(path.join(ROOT, d)))) {
      const sf = ts.createSourceFile(f, fs.readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : f.endsWith("ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS);
      const visit = (n) => {
        if (ts.isNewExpression(n) && n.expression.getText() === "RegExp") return; // reconnaît les deux langues
        if (ts.isCallExpression(n) && /^tr[nx]?$/.test(n.expression.getText())) {
          const many = n.expression.getText() === "trn";
          for (const a of n.arguments.slice(many ? 1 : 0, many ? 3 : 1)) { const add = (x) => { if (ts.isStringLiteral(x)) keys.add(x.text); else if (ts.isConditionalExpression(x)) { add(x.whenTrue); add(x.whenFalse); } }; add(a); }
        }
        if (ts.isStringLiteralLike(n) || ts.isJsxText(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) {
          strings.add(n.text);
          if (FRENCH.test(n.text) && !WANTED.has(n.text)) left.push(`${path.relative(ROOT, f)}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${n.text.trim().slice(0, 120)}`);
        }
        ts.forEachChild(n, visit);
      };
      visit(sf);
    }
    assert.deepEqual([...keys].filter((k) => !(k in FR)), [], `${name} : textes sans version française`);
    assert.deepEqual(Object.keys(FR).filter((k) => !strings.has(k)), [], `${name} : traductions qui ne servent plus`);
    assert.deepEqual(Object.entries(FR).filter(([en, fr]) => marks(en) !== marks(fr)).map(([en]) => en), [], `${name} : valeurs {0} différentes entre les deux langues`);
    assert.deepEqual(left, [], `${name} : français écrit dans le code`);
  }
} else console.log("  (interface non installée : dictionnaires non vérifiés)");

// 2. Le choix de la langue.
const { lang, tr, trn, quoted } = await import("../src/i18n.js");
const system = Intl.DateTimeFormat().resolvedOptions().locale.startsWith("fr") ? "fr" : "en", wait = () => new Promise((r) => setTimeout(r, 1050));
assert.equal(lang(), system, "sans réglage : la langue de l'ordinateur");
process.env.DRAH_LANG = "en";
assert.deepEqual([lang(), quoted("a"), trn(0, "{0} task", "{0} tasks")], ["en", "“a”", "0 tasks"]);
fs.writeFileSync(path.join(tmp, "settings.json"), JSON.stringify({ language: "fr" }));
await wait();
assert.deepEqual([lang(), quoted("a"), tr("Unknown {0}", 3)], ["fr", "« a »", "Unknown 3"], "le réglage l'emporte, un texte inconnu reste tel quel");
fs.rmSync(tmp, { recursive: true, force: true });
console.log("✓ langues OK");
