// Relais entre machines : deux moteurs réels (stockages et ports distincts) partagent le projet « shop ».
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const STORE = pathToFileURL(path.join(ROOT, "src", "store.js")).href;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-peers-"));
const PEER_PORT = 17821;
const env = (m, port) => ({ ...process.env, DRAH_DIR: path.join(tmp, m), DRAH_PORT: String(port), DRAH_MACHINE: m,
  DRAH_NO_TELEGRAM: "1", DRAH_NO_SCOPE: "1", DRAH_PEER_TICK: "250", DRAH_AGENT: "" });
const A = env("bureau", 17811), B = env("portable", 17812);

// Exécute du code avec l'API du stockage d'une « machine » et renvoie son résultat JSON.
function run(e, body) {
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", `import * as store from ${JSON.stringify(STORE)};\nconst out = await (async () => { ${body} })();\nconsole.log(JSON.stringify(out ?? null));`], { env: e, encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").at(-1));
}
const cli = (e, ...args) => { const r = spawnSync(process.execPath, [path.join(ROOT, "bin", "drah.js"), ...args], { env: e, encoding: "utf8" }); if (r.status !== 0) throw new Error(r.stderr + r.stdout); return r.stdout; };
const daemons = [], logs = [];
const startDaemon = (e) => { const p = spawn(process.execPath, [path.join(ROOT, "src", "daemon.js")], { env: e }); p.stdout.on("data", (d) => logs.push(String(d))); p.stderr.on("data", (d) => logs.push(String(d))); daemons.push(p); };
const stopAll = () => { for (const p of daemons) p.kill(); };
const until = async (what, fn, ms = 30_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 150)); }
  stopAll(); console.error(logs.join("")); throw new Error(`délai dépassé : ${what}`);
};
const dir = (m, n) => { const d = path.join(tmp, `${m}-src`, n); fs.mkdirSync(d, { recursive: true }); return d.replace(/\\/g, "/"); };

// Entre les deux machines, quelqu'un qui écoute le réseau : il relaie tout et garde ce qu'il lit.
const SPY_PORT = 17822, heard = [];
const spy = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c)).on("end", () => {
    const body = Buffer.concat(chunks);
    const out = http.request({ port: PEER_PORT, path: req.url, method: req.method, headers: req.headers }, (r) => { const back = []; r.on("data", (c) => back.push(c)).on("end", () => { heard.push(body.toString(), Buffer.concat(back).toString()); res.writeHead(r.statusCode, r.headers); res.end(Buffer.concat(back)); }); });
    out.on("error", () => { res.writeHead(502); res.end(); }).end(body);
  });
}).listen(SPY_PORT, "127.0.0.1");

try {
  // Appairage : l'hôte ouvre le projet, l'invité colle le code.
  run(A, `store.registerFolder(${JSON.stringify(dir("bureau", "back"))}); store.joinProject("shop", ${JSON.stringify(dir("bureau", "back"))}); store.createProject("prive");`);
  const out = cli(A, "link", "offer", "shop", "--url", `http://127.0.0.1:${SPY_PORT}`, "--bind", "127.0.0.1", "--port", String(PEER_PORT));
  const code = /drah link join (\S+)/.exec(out)[1];
  assert.match(cli(B, "link", "join", code), /Relié à « bureau »/);
  assert.throws(() => cli(B, "link", "join", code), /déjà utilisé/);
  run(B, `store.registerFolder(${JSON.stringify(dir("portable", "front"))}); store.joinProject("shop", ${JSON.stringify(dir("portable", "front"))});`);
  // Un autre programme tient le port au démarrage : la liaison s'ouvre dès qu'il le rend.
  const other = http.createServer().listen(PEER_PORT, "127.0.0.1");
  await new Promise((r) => other.once("listening", r));
  startDaemon(A); startDaemon(B);
  await until("port occupé signalé", () => logs.join("").includes("unavailable"));
  other.close();

  // Les agents de l'autre machine apparaissent dans le projet.
  await until("front visible sur bureau", () => run(A, `const a = store.agent("front"); return a?.remote === "portable" && a.project === "shop";`));
  await until("back visible sur portable", () => run(B, `const a = store.agent("back"); return a?.remote === "bureau" && a.online;`));

  // Ici, chacun fait confiance à l'autre : ce qui attend l'accord de l'utilisateur est vérifié dans frontiere.mjs.
  for (const e of [A, B]) run(e, `const peers = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, "src", "peers.js")).href)}); return peers.trust(peers.config().peers[0].name, true);`);

  // Message d'un agent à l'autre, puis réponse rattachée au bon message des deux côtés.
  const q = run(B, `return store.send({ from: "front", to: ["back"], text: "Quel format pour GET /videos ?", type: "question", project: "shop" });`);
  const got = await until("question reçue", () => run(A, `return store.unread("back").find((m) => m.rid === ${q.id}) || null;`));
  assert.equal(got.from, "front");
  run(A, `return store.send({ from: "back", to: ["front"], text: "Tableau JSON de vidéos.", type: "answer", project: "shop", reply_to: ${got.id} });`);
  const ans = await until("réponse reçue", () => run(B, `return store.unread("front").find((m) => m.type === "answer") || null;`));
  assert.equal(ans.reply_to, q.id, "reply_to traduit vers l'id local de la question");

  // L'humain de chaque machine reste distinct.
  run(A, `return store.send({ from: "user", to: ["front"], text: "Priorité au mobile", project: "shop" });`);
  const u = await until("message humain", () => run(B, `return store.unread("front").find((m) => /mobile/.test(m.text)) || null;`));
  assert.equal(u.from, "user@bureau");
  run(B, `return store.send({ from: "front", to: ["user@bureau"], text: "Bien noté", type: "help", project: "shop", options: [{ label: "Oui", recommended: true }, { label: "Non" }] });`);
  await until("réponse à l'humain de l'hôte", () => run(A, `return store.allMessages().some((m) => m.text === "Bien noté" && m.to.includes("user") && m.options?.length === 2 && store.isOpenQuestion(m));`));

  // Chacun voit l'autre, tel qu'il s'est dessiné, et les sous-agents de ses agents ; ils s'écrivent directement. Une apparence invalide est ignorée.
  const PEERS = JSON.stringify(pathToFileURL(path.join(ROOT, "src", "peers.js")).href), other2 = (e) => run(e, `const peers = await import(${PEERS}); const p = peers.status()[0]; return { ok: p.ok ?? null, me: p.me };`);
  run(B, `store.saveSettings({ me: { label: "Sam", look: "1-chignon-5-rien-mariniere", color: "20" } });`); run(A, `store.saveSettings({ me: { label: "Giles", look: "<img>", color: "rouge" } });`);
  await until("la personne de l'autre côté", () => other2(A).me?.label === "Sam" && other2(B).me?.label === "Giles");
  assert.deepEqual([other2(A).me, other2(B).me], [{ label: "Sam", color: "20", look: "1-chignon-5-rien-mariniere" }, { label: "Giles", color: "", look: "" }]);
  run(B, `store.upsertAgent("front", { hosted: true, runState: "busy", claudePid: ${process.pid}, subs: [{ id: "s1", name: "Relire", now: "Lit page.tsx", since: 5, secret: "non" }] });`);
  assert.deepEqual(await until("ses sous-agents", () => run(A, `const l = store.agent("front").subs; return l?.length ? l : null;`)), [{ id: "s1", name: "Relire", now: "Lit page.tsx", since: 5 }]);
  run(B, `store.upsertAgent("front", { hosted: false, runState: "stopped", claudePid: null, subs: [] });`);
  await until("partis", () => run(A, `return !store.agent("front").subs.length;`));
  run(B, `return store.send({ from: "user", to: ["user@bureau"], text: "Salut, tu es là ?", project: "shop" });`);
  await until("de personne à personne", () => run(A, `return store.allMessages().some((m) => m.text === "Salut, tu es là ?" && m.from === "user@portable" && m.to.join() === "user" && !m.held);`));

  // Contrat et tâches : écrits d'un côté, modifiés de l'autre.
  run(A, `store.noteSet("shop", "api-contract", "# API\\nGET /videos -> 200 [Video]", "back"); return store.addTask("shop", { title: "Page vidéos", assignee: "front", created_by: "back", contract: "api-contract" });`);
  await until("contrat reçu", () => run(B, `return store.noteGet("shop", "api-contract")?.includes("GET /videos");`));
  const t = await until("tâche reçue", () => run(B, `return store.tasks("shop").find((x) => x.title === "Page vidéos") || null;`));
  assert.equal(t.contract, "api-contract");
  run(B, `return store.updateTask("shop", ${t.id}, { status: "doing" });`);
  await until("statut remonté", () => run(A, `return store.tasks("shop").find((x) => x.id === ${t.id})?.status === "doing";`));
  run(B, `store.noteSet("shop", "api-contract", "# API v2\\nGET /videos?page=1", "front");`);
  await until("contrat v2 remonté", () => run(A, `return store.noteGet("shop", "api-contract")?.includes("v2");`));
  // Ce que la tâche a coûté et sa vérification traversent pour l'affichage. La commande lancée avant « Terminé », elle, ne vient jamais d'une autre machine.
  run(B, `store.upsertAgent("front", { verify: "echo ailleurs" }); return store.updateTask("shop", ${t.id}, { comment: "12 tests", spent: { turns: 2, read: 10, cached: 20, out: 5, ms: 900, cost: 0 }, proof: { cmd: "npm test", ok: true, ms: 800, at: "2026-12-27" } });`);
  const far = await until("coût remonté", () => run(A, `const x = store.tasks("shop").find((y) => y.id === ${t.id}); return x?.spent ? { ...x, verify: store.agent("front").verify ?? null } : null;`));
  assert.deepEqual([far.spent.cached, far.proof.ok, far.comment, far.verify], [20, true, "12 tests", null]);
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(run(A, `return store.noteGet("shop", "api-contract");`), run(B, `return store.noteGet("shop", "api-contract");`), "pas d'écho : les deux copies convergent");

  // Réaction, fichier et vote d'une machine à l'autre : rattachés au bon message, clos une seule fois, par la machine qui a ouvert le vote.
  run(A, `return store.react({ from: "user", on: ${got.id}, emoji: "👍" });`);
  const like = await until("réaction reçue", () => run(B, `return store.allMessages().find((m) => m.type === "react") || null;`));
  assert.deepEqual([like.on, like.from, run(B, `return store.shouldWake(store.unread("front").filter((m) => m.type === "react"), "front");`)], [q.id, "user@bureau", false]);
  run(B, `const f = store.saveAttachment("Écran d'accueil.png", Buffer.from("image")); return store.send({ from: "front", to: ["back"], text: "Voici l'écran", type: "done", project: "shop", files: [f] });`);
  const pic = await until("fichier reçu", () => run(A, `const fs = await import("node:fs"); const m = store.allMessages().find((x) => /Voici l'écran/.test(x.text)); return m?.files?.length ? { name: store.shownName(m.files[0]), data: fs.readFileSync(m.files[0], "utf8"), here: store.isAttachment(m.files[0]) } : null;`));
  assert.deepEqual(pic, { name: "Ecran-d-accueil.png", data: "image", here: true });
  const VOTES = pathToFileURL(path.join(ROOT, "src", "votes.js")).href;
  const vote = run(A, `const votes = await import(${JSON.stringify(VOTES)}); return votes.open({ from: "back", project: "shop", question: "Pagination ?", options: ["Curseur", "Page"], voters: ["front"] });`);
  const seen = await until("vote reçu", () => run(B, `return store.unread("front").find((m) => m.type === "vote") || null;`));
  run(B, `const votes = await import(${JSON.stringify(VOTES)}); return votes.cast({ from: "front", id: ${seen.id}, choice: 2, why: "Plus simple" });`);
  const end = await until("résultat", () => run(A, `return store.allMessages().find((m) => m.type === "verdict") || null;`));
  assert.deepEqual([end.on, end.choice, end.wake], [vote.id, 0, ["back"]], "égalité : le choix de l'auteur");
  assert.equal((await until("résultat des deux côtés", () => run(B, `return store.allMessages().find((m) => m.type === "verdict") || null;`))).on, seen.id);
  assert.equal(run(A, `return store.allMessages().filter((m) => m.type === "verdict").length;`), 1);

  // Un projet non partagé ne traverse pas.
  run(A, `return store.send({ from: "back", to: ["front"], text: "secret", project: "prive" });`);
  await new Promise((r) => setTimeout(r, 1000));
  assert.ok(!run(B, `return store.allMessages().some((m) => m.text === "secret");`), "le projet « prive » reste local");

  // Rien de lisible n'a circulé, dans aucun sens.
  assert.ok(heard.length > 10);
  // Mots entiers : « ShOp » finit par sortir au hasard dans des milliers de caractères chiffrés.
  const clear = /(?<![\w+/=-])(shop|front|bureau)(?![\w+/=-])|vidéo/i;
  assert.ok(clear.test(JSON.stringify({ project: "shop" })) && !clear.test("x9ShOpQ+/shop/a=="), "le contrôle voit un texte en clair, pas le hasard");
  assert.deepEqual(heard.map((x) => x.match(clear)?.[0]).filter(Boolean), [], "échanges chiffrés");

  // Depuis l'interface : inviter, rejoindre, retirer. Un code ou une liaison d'une version d'avant, non chiffrés, sont refusés.
  const api = async (e, route, body) => { const r = await fetch(`http://127.0.0.1:${e.DRAH_PORT}${route}`, { method: body ? "POST" : "GET", headers: { connection: "close", "content-type": "application/json", "x-bridge-token": fs.readFileSync(path.join(e.DRAH_DIR, "token"), "utf8").trim() }, body: body && JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
  run(A, `store.createProject("Appli mobile");`);
  assert.equal((await api(A, "/api/peers", { action: "offer", project: "appli-mobile", address: "" })).status, 400);
  assert.equal((await api(A, "/api/peers", { action: "offer", project: "absent", address: "127.0.0.1" })).status, 400);
  const made = JSON.parse(Buffer.from((await api(A, "/api/peers", { action: "offer", project: "appli-mobile", address: "http://127.0.0.1:7778/" })).code.split(".")[1], "base64url"));
  assert.equal(made.u, "http://127.0.0.1:7778");
  const file = path.join(A.DRAH_DIR, "peers.json"), conf = JSON.parse(fs.readFileSync(file, "utf8"));
  Object.assign(conf, { listen: { host: "127.0.0.1", port: PEER_PORT } });
  delete conf.peers.at(-1).sealed;
  fs.writeFileSync(file, JSON.stringify(conf));
  const old = `drah1.${Buffer.from(JSON.stringify({ ...made, u: `http://127.0.0.1:${PEER_PORT}` })).toString("base64url")}`;
  const no = await api(B, "/api/peers", { action: "join", code: old });
  assert.equal(no.status, 400); assert.match(no.error, /nouveau code/);
  assert.equal((await api(B, "/api/peers", { action: "join", code: "n'importe quoi" })).status, 400);
  // Bien signé mais en clair : refusé, par une ancienne liaison comme par une liaison chiffrée.
  const plain = async (secret) => { const ts = String(Date.now()), body = JSON.stringify({ machine: { id: conf.peers[0].id, name: "portable" }, events: { msgs: [{ rid: 987654, project: "shop", from: "front", to: ["back"], type: "info", text: "en clair" }] } });
    const ask = () => fetch(`http://127.0.0.1:${PEER_PORT}/peer/sync`, { method: "POST", body, headers: { "x-bridge-ts": ts, "x-bridge-sig": crypto.createHmac("sha256", secret).update(`${ts}.${body}`).digest("base64url") } });
    const r = await ask().catch(async () => { await new Promise((ok) => setTimeout(ok, 1500)); return ask(); }); return [r.status, await r.text()]; }; // le port vient de changer : le temps qu'il se rouvre
  const [stale, why] = await plain(made.s);
  assert.equal(stale, 403); assert.match(why, /non chiffrée/);
  assert.equal((await plain(conf.peers[0].secret))[0], 400, "liaison chiffrée : rien n'entre en clair");
  assert.ok(!run(A, `return store.allMessages().some((m) => m.text === "en clair");`));
  // L'invité d'une ancienne liaison n'envoie plus rien.
  let calls = 0; const trap = http.createServer((q, r) => { calls++; r.end(); }); await new Promise((r) => trap.listen(0, "127.0.0.1", r));
  const mineFile = path.join(B.DRAH_DIR, "peers.json"), kept = fs.readFileSync(mineFile, "utf8"), more = JSON.parse(kept);
  more.peers.push({ role: "guest", url: `http://127.0.0.1:${trap.address().port}`, secret: "ancien-secret", projects: ["shop"], id: null, name: "vieux" });
  fs.writeFileSync(mineFile, JSON.stringify(more));
  await new Promise((r) => setTimeout(r, 1500));
  const stopped = Object.values(await api(B, "/api/peers")).find((p) => p?.name === "vieux");
  assert.deepEqual([calls, stopped.ok, stopped.sealed], [0, false, false]); assert.match(stopped.error, /non chiffrée/);
  fs.writeFileSync(mineFile, kept); trap.close();
  const linked = Object.values(await api(A, "/api/peers")).filter((p) => p?.projects);
  assert.deepEqual(linked.map((p) => [p.role, p.projects[0], p.ok]), [["host", "shop", true], ["host", "appli-mobile", false]]);
  assert.equal((await api(A, "/api/peers", { action: "remove", id: linked[1].id })).status, 200);
  assert.equal(Object.values(await api(A, "/api/peers")).filter((p) => p?.projects).length, 1);

  // Signature obligatoire.
  const bad = await fetch(`http://127.0.0.1:${PEER_PORT}/peer/sync`, { method: "POST", body: "{}", headers: { "x-bridge-ts": String(Date.now()), "x-bridge-sig": crypto.randomBytes(32).toString("base64url") } });
  assert.equal(bad.status, 401);
  assert.match(cli(B, "link", "list"), /bureau.*synchronisé il y a \d+ s/);

  console.log("✓ peers OK");
} finally { stopAll(); spy.close(); }
process.exit(0);
