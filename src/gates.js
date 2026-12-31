// Portes de qualité d'un projet exigeant : ce que l'agent affirme en rendant une fiche est vérifié ici, sans modèle et sans se fier à lui.
// Un test supprimé, un changement sans test, un test qui passe déjà sans le changement : la fiche ne se ferme pas.
import fs from "node:fs";
import path from "node:path";
import { DIR } from "./home.js";
import { blend, diff, git, pour } from "./git.js";
import { look } from "./eyes.js";
import { browser, localUrl } from "./show.js";

const TEST = /(^|\/)(tests?|specs?|__tests__|e2e)\/|(^|\/)(test_[^/]+|conftest)\.py$|[._-](test|tests|spec)\.[a-z]+$|(Test|Tests|Spec|IT)\.(java|kt|cs|php|swift|scala)$|_test\.(go|dart|exs|rb|py)$|_spec\.rb$/i;
const CODE = /\.(m?js|cjs|m?ts|cts|py|go|rs|java|kt|kts|php|rb|cs|swift|dart|ex|exs|scala|c|cc|cpp|h|hpp|sql|sh)$/i;
const SETUP = /(^|\/)[^/]*\.config\.[a-z]+$|\.d\.ts$|(^|\/)\.[^/]+\//i; // réglages d'outils : rien à prouver par un test
const LANGS = { js: /^\s*(?:test|it)(?:\.(?:skip|only|todo|fixme|each|concurrent|failing))*\s*[(`]/, py: /^\s*(?:async\s+)?def\s+test/, go: /^func\s+(?:Test|Fuzz)/, rs: /^\s*#\[(?:\w+::)?test/, rb: /^\s*(?:it|test|specify)\s+["']/, php: /function\s+test|#\[Test\]|^\s*(?:it|test)\s*\(/, dart: /^\s*(?:test|testWidgets)\s*\(/, ex: /^\s*test\s+"/, swift: /^\s*func\s+test|^\s*@Test/, cs: /^\s*\[(?:Fact|Theory|Test|TestMethod|TestCase)\b/, java: /^\s*@(?:Test|ParameterizedTest)\b/ };
const LANG = { mjs: "js", cjs: "js", jsx: "js", ts: "js", mts: "js", cts: "js", tsx: "js", kt: "java", kts: "java", scala: "java", exs: "ex" };
const langOf = (f) => { const e = f.split(".").at(-1).toLowerCase(); return LANGS[LANG[e] || e] || null; };
// Un test mis de côté, ou un seul gardé : les autres ne tournent plus.
const ASIDE = /\b(?:test|it|describe|suite)\.(?:skip|only|todo|fixme)\b|\b(?:xit|xtest|xdescribe|fit|fdescribe)\s*\(|@(?:pytest\.mark\.(?:skip|skipif|xfail)|unittest\.skip\w*|Disabled|Ignore)\b|\bt\.Skip(?:f|Now)?\(|#\[ignore|\bmarkTestSkipped\b|\bskip:\s*true\b/;
const lines = (f, c) => f.patch.split("\n").filter((l) => l[0] === c).map((l) => l.slice(1));

export const isTest = (f) => TEST.test(f);
const isCode = (f) => !f.binary && !f.generated && CODE.test(f.path) && !isTest(f.path) && !SETUP.test(f.path);

// Ce que la fiche a changé, trié. null : rien à vérifier (hors git, documents, écrans seuls).
export function changes(cwd, from) {
  const d = from && diff(cwd, from, null);
  if (!d || d.since !== "task") return null;
  const tests = d.files.filter((f) => isTest(f.path) || (f.old && isTest(f.old))), code = d.files.filter((f) => isCode(f) && f.add + f.del > 0);
  // La commande de test elle-même réécrite : « npm test » pourrait ne plus rien lancer.
  const swapped = d.files.some((f) => /(^|\/)package\.json$/.test(f.path) && lines(f, "-").some((l) => /^\s*"test"\s*:/.test(l) && !/no test specified/.test(l) && !lines(f, "+").some((x) => x.trim().replace(/,$/, "") === l.trim().replace(/,$/, ""))));
  return tests.length || code.length || swapped ? { tree: d.tree, tests, code, swapped } : null;
}

// Tests en moins. Déplacer un test d'un fichier à l'autre n'en retire aucun : c'est le total qui compte.
export function weakened({ tests }) {
  let lost = 0; const aside = [];
  for (const f of tests) {
    const re = langOf(f.path);
    if (re) lost += lines(f, "-").filter((l) => re.test(l)).length - lines(f, "+").filter((l) => re.test(l)).length;
    const put = lines(f, "+").filter((l) => ASIDE.test(l)).length - lines(f, "-").filter((l) => ASIDE.test(l)).length;
    if (put > 0) aside.push(f.path);
  }
  return { lost: Math.max(0, lost), aside };
}

// Chaque nom annoncé est celui d'un test qui existe vraiment, dans la fiche ou déjà là. Rend les introuvables.
export function missing(cwd, names, { tests }) {
  const seen = tests.filter((f) => f.status !== "deleted").map((f) => { try { return fs.readFileSync(path.join(cwd, f.path), "utf8"); } catch { return ""; } }).join("\n");
  const flat = (s) => String(s).replace(/\\(["'`])/g, "$1").replace(/\s+/g, " ").trim(), all = flat(seen);
  const before = (t) => (git(cwd, ["grep", "-l", "-z", "-F", "-e", t]) || "").split("\0").some((f) => isTest(f));
  return names.filter((n) => { const t = flat(n); return t.length < 3 || !(all.includes(t) || before(t)); });
}

// ---------- L'examen d'une fiche rendue ----------

// Demander « et les limites ? » ne donne rien : un petit modèle recolle l'étiquette sur un test qu'il a déjà. Le risque se lit donc dans le code ajouté, et
// le test demandé doit vraiment le provoquer.
const BUSY = /\basync\b|\bawait\b|createServer|\b(?:app|router|api)\.(?:get|post|put|patch|delete|route)\b|@(?:app|router|\w*Mapping|Controller)|http\.Handle|\brequest\b|\bgo func\b|Thread/i;
export const RISKS = {
  together: { file: BUSY, added: /\b(?:write(?:File)?(?:Sync)?|save|persist|update|insert|upsert|increment|decrement|commit)\w*\s*\(|\b(?:UPDATE|INSERT INTO|DELETE FROM)\s|\w+(?:\.\w+|\[[^\]]+\])\s*(?:\+\+|--|[-+]=)/,
    ask: "reads then changes shared data. Test about 20 calls sent at the same time, and the same action sent twice (a double click): nothing lost, no limit exceeded, nothing done twice", does: /Promise\.all|allSettled|gather|Thread|parallel|concurren|\bgo func|WaitGroup|spawn|async_stream|tokio|TaskGroup|Task\.WhenAll/i, not: "never makes several calls at the same time" },
  malformed: { added: /JSON\.parse|\breq(?:uest)?\.(?:body|query|params|json|form|args|GET|POST)\b|\b(?:read|parse)Body|\bbody\b|formData|process\.argv|sys\.argv|json\.loads|json\.NewDecoder|\$_(?:GET|POST|REQUEST)|searchParams|\bcsv\b/,
    ask: "reads what someone else sends. Test text that can't be parsed, null, a wrong type: refused cleanly (never a 500 or a crash), nothing changed", does: /null|None|nil/, not: "never sends null or text that can't be parsed" },
  down: { added: /\bfetch\s*\(|\baxios\b|\bgot\s*\(|https?\.(?:get|request)\s*\(|\brequests\.\w+\(|\bhttpx\b|\burllib|\baiohttp\b|http\.(?:Get|Post)\b|\bcurl_|HttpClient/,
    ask: "depends on another service. Test it down, answering 500, and never answering: what happens is chosen, bounded in time, and nothing is lost", does: /500|503|reject|refus|ECONN|timeout|abort|never|hang|down|raise|throw|Error/i, not: "never makes the service fail" },
};
const NONE = /^\s*(none|aucun|n\/a)\b\s*[:—–-]?\s*/i;
const SMALL = 15; // en dessous, cela coûterait plus que le changement
const some = (l) => l.slice(0, 6).join(", ") + (l.length > 6 ? "…" : "");
// Le code d'une page n'a ni file d'attente ni requête à refuser : ce qu'il risque se voit à l'écran, et c'est là qu'il est essayé (watch).
const FRONT = (f, text) => /(^|\/)(public|static|www)\//.test(f) || (/\b(?:document|window|localStorage)\.|from ["'](?:react|vue|svelte|solid-js)["']/.test(text) && !/createServer|from ["'](?:node:|express|fastify)|require\(/.test(text));
export function risks(cwd, { code }) {
  const read = (f) => { try { return fs.readFileSync(path.join(cwd, f.path), "utf8"); } catch { return ""; } };
  return Object.entries(RISKS).flatMap(([kind, r]) => { const at = code.filter((f) => lines(f, "+").some((l) => r.added.test(l)) && !FRONT(f.path, read(f)) && (!r.file || r.file.test(read(f)))).map((f) => f.path); return at.length ? [{ kind, at }] : []; });
}
// Le texte d'un test, de son nom jusqu'au suivant.
function bodyOf(cwd, name, { tests }) {
  const t = String(name).trim();
  for (const f of tests.filter((x) => x.status !== "deleted")) {
    let s; try { s = fs.readFileSync(path.join(cwd, f.path), "utf8"); } catch { continue; }
    const at = s.indexOf(t); if (at < 0) continue;
    const re = langOf(f.path), rest = s.slice(at).split("\n"), end = re ? rest.findIndex((l, i) => i > 0 && re.test(l)) : -1;
    return rest.slice(0, end < 0 ? 80 : end).join("\n");
  }
  return null; // déjà là avant, ou nom reformaté : on ne juge pas
}

// Rend ce qui ne va pas : { kind, hard, text }. hard : l'agent ne peut pas passer outre, seul l'utilisateur le peut. skipped : les risques qu'il a écartés, et pourquoi.
export async function inspect({ cwd, from, cases = {}, run }) {
  const found = [], skipped = {}, say = (kind, text, hard = false) => found.push({ kind, hard, text }), c = changes(cwd, from);
  if (c) {
    const w = weakened(c);
    if (w.lost) say("lost", `${w.lost} test${w.lost > 1 ? "s were" : " was"} removed. Put ${w.lost > 1 ? "them" : "it"} back and make the code right instead.`, true);
    if (w.aside.length) say("aside", `Tests are skipped, or run alone, in ${some(w.aside)}: every test must run.`, true);
    if (c.swapped) say("swapped", `The "test" script in package.json was changed: put it back.`, true);
    if (c.code.length && !c.tests.some((f) => f.status !== "deleted" && f.add)) say("bare", `Code changed without a test: ${some(c.code.map((f) => f.path))}. Add one that fails without your change.`);
    else if (c.code.reduce((n, f) => n + f.add, 0) >= SMALL) for (const { kind, at } of risks(cwd, c)) {
      const r = RISKS[kind], said = [].concat(cases[kind] || []).filter((x) => x.trim()), names = said.filter((x) => !NONE.test(x)), why = said.map((x) => x.replace(NONE, "").trim()).find((x) => x.length > 9);
      const lost = missing(cwd, names, c), empty = names.filter((n) => { const b = !lost.includes(n) && bodyOf(cwd, n, c); return b && !r.does.test(b); });
      if (!said.length) say("cases", `${some(at)} ${r.ask}. Then cases.${kind} = the exact name of that test, or "none: why".`);
      else if (!names.length) { if (why) skipped[kind] = why; else say("cases", `cases.${kind}: say why after "none:".`); }
      else if (lost.length) say("cases", `cases.${kind}: no test is called ${some(lost)}.`);
      else if (empty.length === names.length) say("cases", `cases.${kind}: “${empty[0]}” ${r.not}.`);
    }
  }
  const proof = run ? await run() : null;
  if (proof && !proof.ok) say("red", "", true);
  // Tout le reste tient : ses nouveaux tests échouent-ils bien sur le code d'avant ?
  if (proof?.ok && c?.code.length && !found.length && proof.ms < 180_000 && await proven(cwd, from, c, run) === false) say("idle", "The new tests already pass on the code from before this card: they don't prove your change. Make at least one that fails without it.");
  return { found, proof, skipped };
}

// ---------- Ce qui se voit ----------

const SCREEN = /\.(tsx|jsx|vue|svelte|astro|html?|css|scss|sass|less)$/i;
const HAND = /#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/gi, NAMED = /^\s*(?:--|\$|@)[\w-]+\s*:/;
// Ce que la fiche a ajouté (added) : on ne lui reproche que cela, jamais ce que le projet avait déjà.
// Écrans changés par la fiche, et couleurs écrites à la main alors que le projet a les siennes.
export function screens(cwd, from) {
  const d = from && diff(cwd, from, null), files = d?.since === "task" ? d.files.filter((f) => SCREEN.test(f.path) && !isTest(f.path) && !f.generated && f.add) : [];
  if (!files.length) return null;
  const named = (git(cwd, ["grep", "-h", "-E", "--untracked", "^[[:space:]]*--[a-zA-Z0-9-]+[[:space:]]*:[[:space:]]*(#|rgb|hsl|oklch)", "--", "*.css", "*.scss", "*.html"]) || "").split("\n").filter(Boolean);
  // Un projet qui écrit d'habitude ses couleurs à la main garde son habitude.
  const uses = (re) => (git(cwd, ["grep", "-h", "-E", re, d.from || from, "--", "*.css", "*.scss", "*.html", "*.tsx", "*.jsx", "*.vue", "*.svelte"]) || "").split("\n").filter((l) => l && !NAMED.test(l)).length;
  const hand = named.length < 4 || uses("#[0-9a-fA-F]{3,8}|rgba?\\(") > uses("var\\(--") ? [] : files.flatMap((f) => lines(f, "+").filter((l) => !NAMED.test(l)).flatMap((l) => l.match(HAND) || []));
  const all = d.files.filter((f) => !f.binary && !f.generated && !isTest(f.path)), added = all.flatMap(written).join("\n").slice(0, 300_000);
  const calls = all.filter((f) => (SCREEN.test(f.path) || FRONT(f.path, lines(f, "+").join("\n"))) && lines(f, "+").some((l) => RISKS.down.added.test(l))).map((f) => path.basename(f.path));
  return { files: files.map((f) => f.path), hand: [...new Set(hand)], added, calls, whole: files.filter((f) => /\.html?$/i.test(f.path) && !/\{\{|<%|\{%/.test(f.patch)).map((f) => f.path) };
}
// Les lignes ajoutées, sans ce qu'elles reprennent de celle qu'elles remplacent : une balise glissée dans une longue ligne n'en fait pas une page neuve.
function written(f) {
  const out = []; let gone = [], n = 0;
  for (const l of f.patch.split("\n")) {
    if (l[0] === "\\") continue; // « pas de fin de ligne »
    if (l[0] === "-") { gone.push(l.slice(1)); continue; }
    if (l[0] !== "+") { gone = []; n = 0; continue; }
    const s = l.slice(1), o = gone[n++] ?? "", top = Math.min(s.length, o.length); let a = 0, b = 0;
    while (a < top && s[a] === o[a]) a++;
    while (b < top - a && s.at(-1 - b) === o.at(-1 - b)) b++;
    a = a === s.length ? a : Math.max(0, s.lastIndexOf("<", a), s.lastIndexOf("}", a - 1) + 1); // jusqu'au début de la balise ou de la règle
    const rest = s.length - b, end = b ? s.slice(rest - 1).search(/[>}]/) : -1;
    out.push(s.slice(a, end < 0 ? s.length : rest + end));
  }
  return out;
}
const PAGES = 3, MOST = 12;
// Les pages où ça se voit, ouvertes pour de vrai. Rend { found, shots }.
// model : l'utilisateur a donné une image. Son style gagne : le nôtre se tait, seul ce qui empêche de s'en servir est dit.
export async function watch({ cwd, from, pages, shots, model }) {
  const found = [], pics = [], say = (text, kind = "screen") => found.push({ kind, hard: false, text }), s = screens(cwd, from), said = [].concat(pages || []).map((x) => x.trim()).filter(Boolean);
  if (!s || !browser()) return { found, shots: pics };
  const why = said.length && said.every((x) => NONE.test(x)) && said[0].replace(NONE, "").trim();
  if (why?.length > 9 && s.whole.length) { say(`${some(s.whole)} can be opened: give it in pages.`, "pages"); return { found, shots: pics }; }
  if (why?.length > 9) return { found, shots: pics, skipped: { pages: why } };
  if (!said.length || why !== false) { say(`What people see changed: ${some(s.files)}. Give pages = the local addresses where it shows, your server running (or the path of an .html file), or "none: why".`, "pages"); return { found, shots: pics }; }
  if (s.hand.length && !model) say(`Colors written by hand (${some(s.hand)}): the project has its own as CSS variables, use them.`);
  for (const page of said.slice(0, PAGES)) {
    const at = said.length > 1 ? `${page}: ` : "";
    try { const r = await look(localUrl(page, cwd), { shots, added: s.added, broken: s.calls, free: model }); for (const f of r?.found || []) say(`${at}${f.text} (${f.view})`); pics.push(...(r?.shots || [])); } catch (e) { say(`${page}: ${e.message}`, "unseen"); }
  }
  if (found.length > MOST) found.splice(MOST, found.length, { kind: "screen", hard: false, text: `…and ${found.length - MOST} more of the same kind.` });
  return { found, shots: pics };
}

// Ce que git ne suit pas et sans quoi les tests ne démarrent pas : prêté par un lien, jamais recopié.
const LENT = ["node_modules", ".venv", "venv", "vendor"];
const unlend = (links) => { for (const l of links) try { fs.unlinkSync(l); } catch { try { fs.rmdirSync(l); } catch { /* le dossier entier reste alors sur place */ } } };

// Le dossier d'avant la fiche, avec ses nouveaux tests : s'ils y passent, ils ne prouvent rien. run(cwd) lance la vérification du projet et rend { ok }.
// true : ils échouent sans le changement. false : ils passent déjà. null : essai impossible, on ne reproche rien à l'agent.
export async function proven(cwd, from, { tree, tests }, run) {
  const added = tests.filter((f) => f.status !== "deleted" && f.add > 0);
  if (!added.length) return null;
  const old = blend(cwd, from, tree, tests.flatMap((f) => (f.old ? [f.path, f.old] : [f.path])));
  if (!old) return null;
  fs.mkdirSync(path.join(DIR, "before"), { recursive: true });
  const dir = fs.mkdtempSync(path.join(DIR, "before", "t-")), links = [];
  try {
    const at = pour(cwd, old, dir);
    if (!at) return null;
    for (const [real, copy] of at.places) for (const n of LENT) {
      const to = path.join(real, n), l = path.join(copy, n);
      if (fs.existsSync(to) && !fs.existsSync(l) && fs.existsSync(copy)) { fs.symlinkSync(fs.realpathSync(to), l, "junction"); links.push(l); }
    }
    const r = await run(at.cwd);
    return r.late ? null : !r.ok;
  } catch { return null; } finally {
    unlend(links); // d'abord les liens : effacer le dossier ne doit jamais atteindre ce qu'ils montrent
    if (!links.some((l) => fs.lstatSync(l, { throwIfNoEntry: false }))) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
