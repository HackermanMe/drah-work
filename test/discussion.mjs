// Vie de la discussion : temps réel, « écrit… », réactions, fichiers, vocaux, votes, rappels, contrats. Stockage isolé.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const here = path.dirname(fileURLToPath(import.meta.url)), SRC = path.join(here, "..", "src");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-discussion-"));
Object.assign(process.env, { DRAH_DIR: path.join(tmp, "data"), DRAH_NO_SCOPE: "1", DRAH_NO_TELEGRAM: "1", DRAH_NO_DAEMON: "1", DRAH_PORT: String(20000 + (process.pid % 20000)),
  DRAH_CLAUDE_BIN: path.join(here, "fake", "claude-ecrit.mjs"), FAKE_OUT: path.join(tmp, "recu.jsonl") });
const store = await import("../src/store.js");
const runtime = await import("../src/runtime.js");
const votes = await import("../src/votes.js");
const later = await import("../src/later.js");
const { startHub, PORT } = await import("../src/hub.js");
const { call, TOKEN } = await import("../src/client.js");
await startHub();
runtime.startDelivery();
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 30_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await pause(15); } throw new Error(`délai dépassé : ${what}`); };
const mk = (n) => { const d = path.join(tmp, n); fs.mkdirSync(d, { recursive: true }); return d; };
const refuse = (fn, re) => assert.rejects(async () => fn(), (e) => re.test(e.message) || assert.fail(`message inattendu : ${e.message}`));

// Une fenêtre ouverte : événements reçus, horodatés.
const seen = [];
{
  const res = await fetch(`http://127.0.0.1:${PORT}/api/events?t=${TOKEN}`), reader = res.body.getReader(), dec = new TextDecoder();
  (async () => {
    for (let buf = ""; ;) {
      const { value, done } = await reader.read();
      if (done) return;
      buf += dec.decode(value, { stream: true });
      for (let i; (i = buf.indexOf("\n\n")) >= 0; buf = buf.slice(i + 2)) { const m = /^event: (\w+)\ndata: ([\s\S]*)$/.exec(buf.slice(0, i)); if (m) seen.push({ ev: m[1], data: JSON.parse(m[2]), at: Date.now() }); }
    }
  })();
}
const events = (ev) => seen.filter((x) => x.ev === ev);
await until("état à l'ouverture", () => events("state").length);

const api = runtime.launch({ cwd: mk("api"), project: "shop" });
const web = runtime.launch({ cwd: mk("web"), project: "shop", start: false }), mobile = runtime.launch({ cwd: mk("mobile"), project: "shop", start: false });
await until("api prêt", () => runtime.get(api).state === "idle");

// 1. Temps réel : un message écrit par un autre processus s'affiche tout de suite, et seuls les agents modifiés sont renvoyés.
{
  await pause(200);
  const states = events("state").length;
  // Le meilleur de quelques essais : on mesure la vitesse du moteur, pas la charge de la machine.
  let best = Infinity;
  for (let i = 0; i < 5 && best >= 400; i++) {
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", `import * as s from ${JSON.stringify(pathToFileURL(path.join(SRC, "store.js")).href)}; s.send({ from: "web", to: ["mobile"], text: "venu d'ailleurs ${i}", type: "info", project: "shop" }); console.log(Date.now());`], { env: process.env, encoding: "utf8" });
    const got = await until("message d'un autre processus", () => events("message").find((x) => x.data.text === `venu d'ailleurs ${i}`));
    best = Math.min(best, got.at - Number(r.stdout));
  }
  assert.ok(best < 400, `affiché en ${best} ms`);
  store.upsertAgent(web, { role: "Site public" });
  const part = await until("agent modifié", () => events("agents").findLast((x) => x.data.set.some((a) => a.role === "Site public")));
  assert.deepEqual([part.data.set.map((a) => a.name), part.data.gone], [["web"], []]);
  assert.equal(events("state").length, states, "l'état complet n'est pas renvoyé pour un seul agent");
}

// 2. « écrit… » : la réponse se lit pendant qu'elle s'écrit ; un commentaire suivi d'un outil disparaît ; le message final arrive avant la fin du brouillon.
// Trois essais : une machine chargée peut sauter un morceau, ce que l'interface supporte très bien.
for (let left = 2; left >= 0; left--) try {
  const from = seen.length;
  const ask = await call("/api/send", { to: [api], text: "Montre-moi", project: "shop" });
  const final = await until("réponse", () => store.allMessages().find((m) => m.from === api && m.reply_to === ask.id));
  assert.equal(final.text, "Voilà la réponse complète.");
  await until("fin du brouillon", () => seen.slice(from).filter((x) => x.ev === "draft" && x.data.text === null).length === 2);
  const mine = seen.slice(from), drafts = mine.filter((x) => x.ev === "draft").map((x) => x.data.text);
  assert.ok(drafts[0]?.startsWith("Je regarde") && drafts.some((t) => t?.startsWith("Voilà la réponse")), JSON.stringify(drafts));
  assert.ok(mine.findIndex((x) => x.ev === "message" && x.data.id === final.id) < mine.findLastIndex((x) => x.ev === "draft"), "pas de trou entre le brouillon et le message");
  const typing = mine.filter((x) => x.ev === "agents").flatMap((x) => x.data.set).filter((a) => a.name === api).map((a) => a.typing);
  assert.ok(typing.includes("user") && typing.includes("web"), `écrit à : ${typing}`);
  assert.equal(runtime.liveState(api).typing, null);
  const sent = typing.indexOf("web");
  assert.ok(typing.slice(sent, typing.lastIndexOf("user")).includes(null), `« écrit » s'arrête dès que le message est parti : ${typing}`);
  break;
} catch (e) { if (!left) throw e; }

// 3. Réactions : personne n'est réveillé, un deuxième clic la retire, l'auteur la lit à son prochain tour, une question reste ouverte.
{
  const m = store.allMessages().findLast((x) => x.from === api), q = store.send({ from: api, to: ["user"], type: "help", text: "Je publie ?", project: "shop", options: store.cleanChoices([{ label: "Oui" }, { label: "Non" }]) });
  await call("/api/react", { id: m.id, emoji: "🎉" });
  await call("/api/react", { id: m.id, emoji: "👀" });
  await call("/api/react", { id: m.id, emoji: "👀" });
  await call("/api/react", { id: q.id, emoji: "👍" });
  assert.ok(store.isOpenQuestion(q), "réagir ne répond pas à une question");
  assert.deepEqual((await call("/api/state")).questions.find((x) => x.id === q.id), { id: q.id, project: "shop", from: api });
  assert.ok(!store.shouldWake(store.unread(api), api));
  await pause(120);
  assert.equal(runtime.get(api).state, "idle", "une réaction ne coûte pas de tour");
  const text = store.formatDelivery(api, store.unread(api));
  assert.match(text, /Reactions to your messages.*🎉 from the user on “Voilà la réponse complète\.”; 👍/);
  assert.doesNotMatch(text, /👀/, "réaction retirée");
  await refuse(() => call("/api/react", { id: m.id, emoji: "bravo" }), /un seul émoji/);
  await refuse(() => call("/api/react", { id: 12, emoji: "👍" }), /introuvable/);
  // Un émoji en guise de réponse devient une réaction, pas un message.
  const thanks = await call("/api/send", { to: [api], text: "MERCI", project: "shop" });
  const r = await until("réaction de l'agent", () => store.allMessages().find((x) => x.type === "react" && x.from === api));
  assert.deepEqual([r.on, r.text, store.allMessages().some((x) => x.from === api && x.reply_to === thanks.id)], [thanks.id, "👍", false]);
}

// 4. Fichiers : copie partagée, secrets refusés, rien d'exécutable servi, lecture par morceaux.
{
  const dir = store.agent(api).cwd;
  fs.writeFileSync(path.join(dir, "Rapport final.html"), "<script>alert(1)</script>");
  for (const n of [".env", ".env.local", "cle.pem", "id_rsa"]) { fs.writeFileSync(path.join(dir, n), "x"); assert.throws(() => store.shareFile(n, dir), /secret/, n); }
  fs.writeFileSync(path.join(dir, "outil.exe"), "x");
  assert.throws(() => store.shareFile("outil.exe", dir), /non accepté/);
  assert.throws(() => store.shareFile("absent.txt", dir), /introuvable/);
  const f = store.shareFile("Rapport final.html", dir);
  assert.ok(store.isAttachment(f) && store.shownName(f) === "Rapport-final.html");
  const get = (p, headers = {}) => fetch(`http://127.0.0.1:${PORT}/api/file?t=${TOKEN}&path=${encodeURIComponent(p)}`, { headers });
  const r = await get(f);
  assert.match(r.headers.get("content-type"), /^text\/plain/);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  assert.match(r.headers.get("content-security-policy"), /sandbox/);
  const cut = await get(f, { range: "bytes=1-6" });
  assert.deepEqual([cut.status, await cut.text(), cut.headers.get("content-range")], [206, "script", "bytes 1-6/25"]);
  assert.equal((await get(path.join(dir, "Rapport final.html"))).status, 404, "seules les pièces jointes sont servies");
}

// 5. Note vocale : l'audio reste dans l'interface, l'agent lit la transcription et sait que c'en est une.
{
  const { path: file } = await call("/api/upload", { name: "vocal.weba", data: Buffer.from("son").toString("base64") });
  const voice = { file, seconds: 4.4, peaks: [3, 250, -8, "x"] };
  await refuse(() => call("/api/send", { to: [mobile], text: " ", voice, project: "shop" }), /Transcription vide/);
  const m = await call("/api/send", { to: [mobile], text: "ajoute un bouton retour", voice, project: "shop" });
  assert.deepEqual(m.voice, { file, seconds: 4, peaks: [3, 100, 0, 0] });
  const text = store.formatDelivery(mobile, [m]);
  assert.match(text, /voice note transcribed[\s\S]*bouton retour/);
  assert.ok(!text.includes(file), "le fichier audio n'est pas à ouvrir");
  const outside = await call("/api/send", { to: [mobile], text: "x", voice: { ...voice, file: path.join(tmp, "ailleurs.weba") }, project: "shop" });
  assert.equal(outside.voice, undefined);
}

// 6. Votes : réservés aux coéquipiers concernés, clos dès que tous ont voté, l'auteur seul est réveillé, l'utilisateur garde la main.
{
  const base = { from: api, project: "shop", question: "Format des dates ?", options: ["ISO 8601", "Timestamp"] };
  assert.throws(() => votes.open({ ...base, voters: [] }), /voters required/);
  assert.throws(() => votes.open({ ...base, voters: ["inconnu"] }), /Not in your team/);
  assert.throws(() => votes.open({ ...base, options: ["Une"], voters: [web] }), /2 to 4 options/);
  const v = votes.open({ ...base, voters: [web, mobile] });
  assert.ok(store.shouldWake([v], web));
  assert.match(store.formatDelivery(web, [v]), /1\. ISO 8601 \(api's choice\)\n2\. Timestamp\n→ Vote now with drah_vote/);
  assert.throws(() => votes.open({ ...base, voters: [web] }), /still open/);
  assert.throws(() => votes.cast({ from: web, id: v.id, choice: 3, why: "" }), /from 1 to 2/);
  votes.cast({ from: web, id: v.id, choice: 2, why: "Plus simple à trier" });
  votes.tick();
  assert.equal(votes.verdictOf(v.id), null, "il manque une voix");
  votes.cast({ from: mobile, id: v.id, choice: 2, why: "Pareil" });
  votes.tick(); votes.tick();
  const all = store.allMessages(), end = all.filter((m) => m.type === "verdict" && m.on === v.id);
  assert.deepEqual([end.length, end[0].choice], [1, 1]);
  assert.match(end[0].text, /\*\*Timestamp\*\* \(2 voix sur 3\)[\s\S]*web : Timestamp — Plus simple à trier/);
  assert.deepEqual([store.shouldWake(end, api), store.shouldWake(end, web)], [true, false], "seul l'auteur attend le résultat");
  assert.ok(!store.unread(api).some((m) => m.type === "ballot"), "les voix ne sont pas livrées une par une");
  // L'utilisateur change la décision : tout le monde est prévenu.
  const over = await call("/api/vote", { id: v.id, choice: 0 });
  assert.match(over.text, /changé la décision.*ISO 8601, au lieu de Timestamp/);
  assert.ok(store.shouldWake([over], web) && store.shouldWake([over], api));
  assert.deepEqual(votes.decisions("shop").map((d) => [d.question, d.answer, d.by]), [["Format des dates ?", "ISO 8601", "user"]]);
  // Égalité et absents à l'échéance : le choix de l'auteur l'emporte.
  const tie = votes.open({ ...base, question: "Nom de la route ?", options: ["/orders", "/commandes"], voters: [web, mobile] });
  votes.cast({ from: web, id: tie.id, choice: 2, why: "" });
  votes.tick(Date.now() + 11 * 60_000);
  assert.equal(votes.verdictOf(tie.id).choice, 0);
  assert.match(votes.verdictOf(tie.id).text, /1 voix sur 2, sans réponse de mobile/);
  // « Me demander » : l'avis de l'équipe devient une question à l'utilisateur. « Jamais » : pas de vote.
  await call("/api/projects/update", { name: "shop", votes: "advice", mood: "serre" });
  const adv = votes.open({ ...base, question: "Quelle base ?", options: ["SQLite", "Postgres"], voters: [web] });
  votes.cast({ from: web, id: adv.id, choice: 1, why: "" });
  votes.tick();
  const q = store.allMessages().findLast((m) => m.type === "help");
  assert.deepEqual([q.from, q.options.map((o) => [o.label, !!o.recommended])], [api, [["SQLite", true], ["Postgres", false]]]);
  assert.ok(votes.verdictOf(adv.id).advice && store.isOpenQuestion(q));
  await call("/api/projects/update", { name: "shop", votes: "off" });
  assert.throws(() => votes.open({ ...base, voters: [web] }), /turned votes off/);
  await call("/api/projects/update", { name: "shop", votes: "auto" });
  assert.deepEqual([store.projectInfo("shop").votes, store.projectInfo("shop").mood], ["auto", "serre"]);
}

// 7. Rappels et envois programmés.
{
  later.add({ to: mobile, by: mobile, text: "la CI est-elle verte ?", at: Date.now() + 60_000, project: "shop" });
  const { later: mine } = await call("/api/send", { to: [web], text: "Lance les tests", at: new Date(Date.now() + 60_000).toISOString(), every: "day", project: "shop" });
  later.tick();
  assert.equal(store.allMessages().filter((m) => /CI est-elle verte|Lance les tests/.test(m.text)).length, 0, "pas avant l'heure");
  later.tick(Date.now() + 61_000);
  later.tick(Date.now() + 61_000);
  const sent = store.allMessages().filter((m) => /CI est-elle verte|Lance les tests/.test(m.text));
  assert.deepEqual(sent.map((m) => [m.from, m.to[0]]), [[store.SYSTEM, mobile], ["user", web]]);
  assert.ok(store.shouldWake(sent, mobile));
  const left = later.list("shop");
  assert.deepEqual([left.length, left[0].id, Date.parse(left[0].at) - Date.parse(mine.at)], [1, mine.id, 864e5]);
  assert.equal(new Date(later.nextTime(new Date(2026, 0, 2, 9).toISOString(), "weekday", new Date(2026, 0, 2, 9, 1).getTime())).getDate(), 5, "du vendredi au lundi");
  await call("/api/later", undefined).catch(() => {});
  for (let i = 0; i < 5; i++) later.add({ to: api, by: api, text: `r${i}`, at: Date.now() + 9e6 });
  assert.throws(() => later.add({ to: api, by: api, text: "un de trop", at: Date.now() + 9e6 }), /already have 5 reminders/);
}

// 8. Contrats : un enregistrement sans changement ne réveille personne ; sinon seules les lignes modifiées partent.
{
  const long = Array.from({ length: 60 }, (_, i) => `| GET | /route/${i} | liste numéro ${i} |`);
  store.noteSet("shop", "api", long.join("\n"), api);
  store.addTask("shop", { title: "Écran", assignee: web, created_by: api, contract: "api" });
  store.notifyContractChange("shop", "api", api);
  const count = () => store.allMessages().filter((m) => /contrat a changé/.test(m.text)).length, n = count();
  store.noteSet("shop", "api", long.join("\n"), api);
  assert.deepEqual([store.notifyContractChange("shop", "api", api), store.noteVersion("shop", "api"), count()], [[], 1, n]);
  long[30] = "| GET | /route/30 | renvoie 404 si absent |";
  store.noteSet("shop", "api", long.join("\n"), api);
  assert.deepEqual(store.notifyContractChange("shop", "api", api), [web]);
  const t = store.allMessages().findLast((m) => /contrat a changé/.test(m.text)).text;
  assert.match(t, /v2, lignes modifiées depuis la v1[\s\S]*\n-\| GET \| \/route\/30 \| liste numéro 30 \|\n\+\| GET \| \/route\/30 \| renvoie 404/);
  assert.ok(t.length < 500 && !t.includes("/route/10 "), `${t.length} caractères`);
  const d = await call("/api/notes/diff?project=shop&key=api");
  assert.deepEqual([d.v, d.from, d.lines.filter(([s]) => s !== " ").length], [2, 1, 2]);
  assert.deepEqual(store.lineDiff("a\nb\nc", "a\nc\nd"), [[" ", "a"], ["-", "b"], [" ", "c"], ["+", "d"]]);
}

// 9. Tâches depuis l'interface : dans l'ordre des clics, sans figer le moteur pendant que git travaille ; chaque message dit de quoi il parle.
{
  const told = (who) => store.allMessages().findLast((m) => m.to.includes(who) && m.about)?.about;
  assert.deepEqual(told(web), { note: "api", v: 2 });
  spawnSync("git", ["init", "-q"], { cwd: store.agent(web).cwd });
  const a = await call("/api/tasks", { project: "shop", title: "Route du panier", assignee: web });
  assert.deepEqual(told(web), { task: a.id });
  const b = await call("/api/tasks", { project: "shop", title: "Écran du panier", assignee: mobile, depends_on: [a.id] });
  assert.notEqual(told(mobile)?.task, b.id, "livrée seulement quand la première est finie");
  let gap, done;
  const finish = async (id) => {
    let last = Date.now();
    gap = 0;
    const beat = setInterval(() => { gap = Math.max(gap, Date.now() - last); last = Date.now(); }, 5);
    [, done] = await Promise.all(["doing", "done"].map((status) => call("/api/tasks/update", { project: "shop", id, patch: { status } })));
    clearInterval(beat);
  };
  await finish(a.id);
  assert.deepEqual([done.status, store.tasks("shop").find((t) => t.id === a.id).status], ["done", "done"]);
  assert.ok(done.base?.tree && done.end?.tree, "photo au début et à la fin");
  assert.deepEqual(told(mobile), { task: b.id, after: a.id });
  // Le meilleur de trois essais : c'est git qu'on surveille, pas la charge de la machine.
  for (let i = 0; i < 2 && gap >= 500; i++) await finish((await call("/api/tasks", { project: "shop", title: `Essai ${i}`, assignee: web })).id);
  assert.ok(gap < 500, `moteur figé ${gap} ms`);
}

// 10. Les outils des agents, par un vrai serveur MCP.
{
  const client = new Client({ name: "discussion", version: "0" }), dir = mk("outils");
  store.registerFolder(dir); store.joinProject("shop", dir);
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(SRC, "server.js")], cwd: dir, env: { ...process.env, DRAH_AGENT: "" }, stderr: "inherit" }));
  const tool = async (name, args) => { const r = await client.callTool({ name, arguments: args }); return Object.assign(r.content[0].text, { err: !!r.isError, all: r.content }); };
  const target = store.allMessages().findLast((m) => m.from === "user" && store.isTalk(m));
  assert.match(String(await tool("drah_send", { to: "user", type: "react", text: "👀", reply_to: target.id })), /Reaction added/);
  assert.equal(store.allMessages().findLast((m) => m.type === "react").on, target.id); // un message de l'équipe peut arriver juste après
  fs.writeFileSync(path.join(dir, "export.csv"), "a,b"); fs.writeFileSync(path.join(dir, ".env"), "SECRET=1");
  await tool("drah_send", { to: "user", type: "done", text: "Export prêt", files: ["export.csv"] });
  assert.ok(store.isAttachment(store.allMessages().findLast((m) => m.text === "Export prêt").files[0]), "fichier montré à l'utilisateur : copié dans la discussion");
  const before = store.allMessages().length;
  assert.match(String(await tool("drah_send", { to: "user", text: "Voilà", files: [".env"] })), /secret/);
  assert.equal(store.allMessages().length, before, "rien n'est envoyé");
  const v = /#(\d+)/.exec(String(await tool("drah_vote", { question: "Nom du paquet ?", options: ["sdk", "client"], voters: [web] })))[1];
  assert.equal(store.messageAt(v).type, "vote");
  votes.cast({ from: web, id: v, choice: 1, why: "" }); votes.tick();
  assert.match(String(await tool("drah_note", { action: "get", key: "decisions" })), /Nom du paquet \? → sdk \(vote\)[\s\S]*Format des dates \? → ISO 8601 \(the user\)/);
  assert.match(String(await tool("drah_later", { minutes: 20, text: "vérifie le déploiement" })), /Reminder set/);
  assert.match(String(await tool("drah_history", { limit: 50 })), /Export prêt/);
  assert.doesNotMatch(String(await tool("drah_history", { limit: 50 })), /\(react|\(ballot/);
  assert.match(String(await tool("drah_show", { page: "https://example.com" })), /Only a local page/);
  if ((await import("../src/show.js")).browser()) {
    fs.writeFileSync(path.join(dir, "page.html"), "<h1 style='font-size:90px'>Bonjour</h1>");
    const r = await tool("drah_show", { page: "page.html", caption: "La page", width: 400, height: 320 });
    assert.equal(r.all?.[1]?.mimeType, "image/png");
    const m = store.allMessages().at(-1);
    assert.deepEqual([m.text, m.to, fs.readFileSync(m.files[0]).subarray(1, 4).toString()], ["La page", ["user"], "PNG"]);
  } else console.log("  (aucun navigateur : capture non testée)");
  await client.close();
}

runtime.stopAll();
await pause(200);
try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* dossier encore verrouillé */ }
console.log("✓ discussion OK");
process.exit(0);
