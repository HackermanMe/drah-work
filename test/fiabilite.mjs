// Non-régression : messages perdus, relances inutiles, coût faux, blocages. Faux Claude Code, stockage isolé.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fork, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const self = fileURLToPath(import.meta.url);
if (process.argv[2] === "child") { // écrit un seul champ de la fiche partagée et vérifie qu'il y reste
  const store = await import("../src/store.js");
  let lost = 0;
  for (let i = 1; i <= 80; i++) { store.upsertAgent("partage", { [process.argv[3]]: i }); if (store.agent("partage")[process.argv[3]] !== i) lost++; }
  process.send(lost, () => process.exit(0));
} else {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-fiabilite-"));
  Object.assign(process.env, { DRAH_DIR: path.join(tmp, "data"), DRAH_NO_SCOPE: "1", DRAH_NO_TELEGRAM: "1", DRAH_PORT: String(20000 + (process.pid % 20000)),
    DRAH_CLAUDE_BIN: path.join(path.dirname(self), "fake", "claude-live.mjs"), FAKE_OUT: path.join(tmp, "recu.jsonl") });
  const store = await import("../src/store.js");
  const runtime = await import("../src/runtime.js");
  const { startHub } = await import("../src/hub.js");
  const { call, VERSION } = await import("../src/client.js");
  await startHub();
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (what, fn, ms = 30_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await pause(40); } throw new Error(`délai dépassé : ${what}`); };
  const mk = (n) => { const d = path.join(tmp, n); fs.mkdirSync(d); return d; };
  const received = () => (fs.existsSync(process.env.FAKE_OUT) ? fs.readFileSync(process.env.FAKE_OUT, "utf8").split("\n").slice(0, -1).map((l) => JSON.parse(l)) : []);
  const toAgent = (n) => store.allMessages().filter((m) => m.to.includes(n));

  // 1. Une fiche d'agent corrompue ne bloque plus toute l'équipe, et elle est recréée à l'usage.
  fs.writeFileSync(path.join(process.env.DRAH_DIR, "agents", "casse.json"), Buffer.alloc(300));
  const t0 = Date.now();
  store.agents();
  assert.ok(Date.now() - t0 < 1000, `lecture bloquée ${Date.now() - t0} ms par un fichier corrompu`);
  store.upsertAgent("casse", { cwd: tmp });
  assert.equal(store.agent("casse").cwd, tmp);

  // 2. Le moteur et le serveur MCP peuvent écrire la même fiche.
  const losts = await Promise.all(["a", "b"].map((k) => new Promise((ok) => { fork(self, ["child", k]).on("message", ok); })));
  assert.deepEqual(losts, [0, 0], "écritures perdues");

  // 3. Un message lu n'est jamais relivré, même après des milliers de messages.
  store.upsertAgent("vieux", { cwd: mk("vieux"), created: new Date(Date.now() - 1e7).toISOString() });
  const base = (Date.now() - 5e6) * 1000;
  const old = Array.from({ length: 2300 }, (_, i) => ({ id: base + i, from: "user", to: ["vieux"], type: "request", text: "" }));
  store.markRead("vieux", old.map((m) => m.id));
  assert.equal(store.unread("vieux", old).length, 0);

  // Le même dossier, atteint par un lien : c'est le même agent.
  fs.symlinkSync(path.join(tmp, "vieux"), path.join(tmp, "raccourci"), "junction");
  assert.equal(store.agentByCwd(path.join(tmp, "raccourci"))?.name, "vieux");

  // 4. Tâches : une tâche en attente ne réveille personne ; elle part complète, contrat à jour compris, au bon moment.
  const api = runtime.launch({ cwd: mk("api"), project: "shop", start: false });
  const web = runtime.launch({ cwd: mk("web"), project: "shop", start: false });
  store.noteSet("shop", "contrat", "GET /v1", api);
  const t1 = await call("/api/tasks", { project: "shop", title: "Back", assignee: api });
  await pause(5);
  const t2 = await call("/api/tasks", { project: "shop", title: "Front", details: "Écran de connexion", assignee: web, depends_on: [t1.id], contract: "contrat" });
  assert.equal(toAgent(api).length, 1);
  assert.equal(toAgent(web).length, 0, "tâche en attente : pas de réveil");
  store.noteSet("shop", "contrat", "GET /v2", api);
  assert.deepEqual(store.notifyContractChange("shop", "contrat", api), [], "contrat modifié : pas de réveil non plus");
  store.updateTask("shop", t2.id, { status: "blocked" });
  await call("/api/tasks/update", { project: "shop", id: t1.id, patch: { status: "done" } });
  await call("/api/tasks/update", { project: "shop", id: t1.id, patch: { status: "done" } });
  assert.equal(toAgent(web).length, 1, "débloquée une seule fois, même si elle était en « bloqué »");
  assert.match(toAgent(web)[0].text, /Écran de connexion[\s\S]*GET \/v2/);
  assert.equal(store.tasks("shop").find((t) => t.id === t2.id).status, "todo");
  store.changeTask("shop", t2.id, { assignee: api }, web);
  assert.match(toAgent(api).at(-1).text, /Front/, "le nouvel assigné est prévenu");
  for (const n of [api, web]) store.markRead(n, toAgent(n).map((m) => m.id));

  // 5. Deux agents qui s'interrogent mutuellement ne se bloquent plus.
  const first = call("/internal/ask", { from: api, to: web, question: "Quel port ?", project: "shop" }, 20_000);
  await until("question posée", () => store.allMessages().some((m) => m.btw));
  const second = await call("/internal/ask", { from: web, to: api, question: "Quel champ ?", project: "shop" }, 3000);
  assert.match(second.note, /already waiting for your answer[\s\S]*Quel port/);
  store.send({ from: web, to: [api], type: "answer", text: "3000", project: "shop" });
  assert.equal((await first).answer, "3000");

  // 6. Coût : Claude Code renvoie un cumul par session ; accents coupés entre deux paquets.
  const x = runtime.launch({ cwd: mk("x") });
  const say = (text) => { store.send({ from: "user", to: [x], text }); runtime.flushQueue(x); };
  const turns = (n) => until(`${n} tours`, () => store.agent(x).turns === n && runtime.get(x).state === "idle");
  await until("prêt", () => runtime.get(x).state === "idle");
  say("un"); await turns(1);
  say("deux"); await turns(2);
  assert.equal(store.agent(x).cost, 2, "2 tours à 1 $ = 2 $, pas 1 + 2");
  assert.equal(store.allMessages().findLast((m) => m.from === x).text, "Terminé à l'été");

  // 7. « Redémarrer » relance même si l'arrêt est lent ; un message reçu pendant l'arrêt n'est pas perdu.
  const before = runtime.get(x).proc;
  runtime.get(x).restart();
  say("trois");
  await turns(3);
  assert.notEqual(runtime.get(x).proc, before);
  assert.equal(store.agent(x).cost, 3, "coût juste après une reprise");

  // 8. Plantage en plein travail : le message est relivré au démarrage suivant.
  say("PLANTE");
  await until("plantage", () => runtime.get(x).state === "stopped");
  assert.equal(store.unread(x).length, 1);
  runtime.flushQueue(x);
  await turns(4);
  assert.equal(received().filter((r) => r.text.includes("PLANTE")).length, 2);

  // Budget atteint : l'utilisateur est prévenu une fois, les messages attendent, puis repartent quand il l'augmente.
  await call("/api/agents/control", { name: x, action: "settings", budget: 5 });
  say("cinq"); await turns(5);
  say("six");
  await pause(300);
  assert.equal(store.unread(x).length, 1, "budget atteint : le message attend");
  assert.equal(store.allMessages().filter((m) => m.from === x && m.type === "help").length, 1);
  await call("/api/agents/control", { name: x, action: "settings", budget: 0 });
  await turns(6);

  // Nouvelle session : la conversation est vidée, l'agent tourne toujours.
  const sid = store.agent(x).sessionId;
  await call("/api/agents/control", { name: x, action: "new-session" });
  await until("nouvelle session", () => store.agent(x).sessionId && store.agent(x).sessionId !== sid && runtime.get(x).state === "idle");

  // Pause automatique, et réglages invalides ignorés.
  await call("/api/settings", { idleMinutes: 10, defaults: { effort: "low", permissionMode: "inconnu" } });
  assert.deepEqual([store.settings().idleMinutes, store.settings().defaults.effort, store.settings().defaults.permissionMode], [10, "low", "auto"]);
  runtime.pauseIdle();
  assert.ok(!runtime.get(x).stopping, "inactif depuis peu : reste actif");
  runtime.pauseIdle(Date.now() + 11 * 60_000);
  await until("pause automatique", () => !runtime.get(x).proc);
  await call("/api/team", { project: null, action: "start" });
  await until("reprise d'équipe", () => runtime.get(x).state === "idle");

  // 9. Agent retiré pendant qu'il tourne : pas de fiche fantôme.
  runtime.get(x).stop();
  store.forgetAgent(x);
  await until("arrêt", () => !runtime.get(x).proc);
  assert.equal(store.agent(x), null);

  // 10. Claude Code introuvable : l'agent n'est pas affiché actif.
  const fake = process.env.DRAH_CLAUDE_BIN, alone = { PATH: "", HOME: tmp, USERPROFILE: tmp, LOCALAPPDATA: tmp, APPDATA: tmp };
  const saved = Object.keys(alone).map((k) => [k, process.env[k]]); // le vrai Claude Code de cette machine ne doit pas être trouvé
  delete process.env.DRAH_CLAUDE_BIN;
  Object.assign(process.env, alone);
  const y = runtime.launch({ cwd: mk("y"), engine: "claude" });
  await until("échec du lancement", () => runtime.get(y).state === "stopped");
  for (const [k, v] of saved) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  assert.ok(!runtime.get(y).proc && store.activity(y).some((e) => e.kind === "error"));

  // 11. Le chef d'équipe et les agents « profil léger » ne chargent pas la configuration personnelle.
  process.env.DRAH_CLAUDE_BIN = path.join(path.dirname(fake), "claude.mjs");
  fs.rmSync(process.env.FAKE_OUT);
  const lead = runtime.ensureLead("shop");
  runtime.get(lead).start();
  const light = runtime.launch({ cwd: mk("leger"), light: true }), full = runtime.launch({ cwd: mk("complet") });
  await until("trois lancements", () => received().length === 3);
  const seen = (n) => received().find((r) => r.args[r.args.indexOf("--name") + 1] === n), args = (n) => seen(n).args;
  assert.ok(args(lead).includes("--strict-mcp-config") && args(lead).includes("Read,Grep,Glob,ToolSearch"));
  assert.ok(args(light).includes("--strict-mcp-config") && !args(light).includes("--tools"));
  assert.ok(!args(full).includes("--strict-mcp-config"), "profil complet par défaut");
  // Ce qui ne sert à rien ici n'est pas envoyé : tout ce qu'un agent reçoit est relu à chaque appel du modèle.
  for (const n of [light, full]) assert.equal(args(n)[args(n).indexOf("--disallowedTools") + 1], "AskUserQuestion,ScheduleWakeup,ReportFindings,ListAgents");
  assert.deepEqual([seen(light).bundled, seen(full).bundled, seen(full).shell], ["1", null, null], "le profil complet garde les réglages de l'utilisateur");
  assert.ok(process.platform === "win32" || seen(light).shell === null, "PowerShell n'est retiré que là où Claude Code le propose en plus de Bash");

  // 12. Personnalisation : consignes du projet et de l'agent transmises ; nom, couleur et icône n'interrompent pas l'agent.
  process.env.DRAH_CLAUDE_BIN = fake;
  assert.equal((await call("/api/projects", { name: "Ma Boutique" })).project, "ma-boutique");
  const z = runtime.launch({ cwd: mk("perso"), project: "ma-boutique" }), h = runtime.get(z);
  await until("agent personnalisé prêt", () => h.state === "idle");
  const avant = h.proc, prompt = () => fs.readFileSync(path.join(process.env.DRAH_DIR, "runtime", `${z}.prompt.md`), "utf8");
  await call("/api/agents/control", { name: z, action: "settings", label: "Paiements", color: "140", icon: "database" });
  await call("/api/agents/control", { name: z, action: "settings", color: "rouge", icon: "../x" }); // valeurs refusées
  const a = store.agent(z);
  assert.deepEqual([a.label, a.color, a.icon, h.proc === avant && !h.stopping], ["Paiements", "140", "database", true]);
  h.setState("busy");
  assert.doesNotMatch(prompt(), /own git branch/);
  await call("/api/projects/update", { name: "ma-boutique", instructions: "Réponds en français.", branches: true });
  await call("/api/agents/control", { name: z, action: "settings", instructions: "Couvre chaque route par un test." });
  assert.ok(h.proc === avant && !h.stopping, "un tour en cours n'est pas coupé");
  h.setState("idle");
  await until("redémarrage avec les consignes", () => h.proc && h.proc !== avant && h.state === "idle");
  assert.match(prompt(), /own git branch[\s\S]*whole project:\nRéponds en français\.[\s\S]*for you:\nCouvre chaque route par un test\./, "une branche par tâche : l'agent le sait, sinon il annonce que rien n'est commité");
  await call("/api/projects/update", { name: "ma-boutique", branches: false });
  const st = await call("/api/state");
  assert.deepEqual([st.projectInfo["ma-boutique"].label, st.projectInfo["ma-boutique"].instructions], ["Ma Boutique", "Réponds en français."]);

  // 13. Démarrage avec Windows : activé, relu dans le registre, désactivé sans laisser de trace (nom d'essai, jamais l'entrée réelle).
  if (process.platform === "win32") {
    process.env.DRAH_AUTOSTART_NAME = `AgentBridgeEssai${process.pid}`;
    const auto = await import("../src/autostart.js?essai");
    const inRegistry = () => spawnSync("reg", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", "/v", process.env.DRAH_AUTOSTART_NAME], { encoding: "utf8" });
    try {
      assert.equal(auto.enabled(), false);
      assert.equal(auto.setAutostart(true), true);
      assert.ok(inRegistry().stdout.includes(auto.command()), "commande enregistrée telle quelle, guillemets compris");
    } finally { auto.setAutostart(false); }
    assert.notEqual(inRegistry().status, 0);
  } else assert.equal((await call("/api/state")).autostart, null);

  // 14. Mise à jour : une version plus récente remplace le moteur, jamais l'inverse ; une session d'avant la 4.0 ne peut pas l'arrêter.
  const root = path.join(path.dirname(self), ".."), next = path.join(tmp, "suivante"), port = Number(process.env.DRAH_PORT) + 1, env = { ...process.env, DRAH_DIR: path.join(tmp, "maj"), DRAH_PORT: String(port) };
  const version = () => fetch(`http://127.0.0.1:${port}/api/ping`, { headers: { connection: "close" } }).then((r) => r.json()).then((p) => p.version, () => null);
  const post = (route, body) => fetch(`http://127.0.0.1:${port}${route}`, { method: "POST", headers: { "content-type": "application/json", "x-bridge-token": fs.readFileSync(path.join(env.DRAH_DIR, "token"), "utf8").trim() }, body: JSON.stringify(body) }).then((r) => r.status);
  const start = (dir) => spawnSync(process.execPath, [path.join(dir, "bin", "drah.js"), "start"], { env }), install = (v) => fs.writeFileSync(path.join(next, "package.json"), JSON.stringify({ type: "module", version: v }));
  const becomes = async (v) => { for (let i = 0; i < 60 && (await version()) !== v; i++) await pause(150); assert.equal(await version(), v); };
  for (const d of ["src", "bin"]) fs.cpSync(path.join(root, d), path.join(next, d), { recursive: true });
  install("98.0.0");
  try {
    start(root);
    assert.equal(await version(), VERSION);
    assert.equal(await post("/api/shutdown", {}), 409);
    start(next);
    assert.equal(await version(), "98.0.0");
    start(root);
    assert.equal(await version(), "98.0.0", "une ancienne session ne remplace pas le moteur");
    install("99.0.0");
    assert.equal(await post("/api/restart", {}), 200);
    await becomes("99.0.0");
    // Même numéro, code changé : la commande et le bouton remplacent le moteur. Rien de changé : il reste en place.
    const pid = () => fetch(`http://127.0.0.1:${port}/api/ping`, { headers: { connection: "close" } }).then((r) => r.json()).then((p) => p.pid, () => null), first = await pid();
    start(next);
    assert.equal(await pid(), first, "même code : le moteur n'est pas relancé pour rien");
    fs.appendFileSync(path.join(next, "src", "client.js"), "\n// modifié\n");
    assert.equal(await post("/api/restart", {}), 200);
    for (let i = 0; i < 60 && [first, null].includes(await pid()); i++) await pause(150);
    assert.ok(await pid(), "le moteur est revenu");
    assert.notEqual(await pid(), first, "même numéro mais code plus récent : le moteur est remplacé");
  } finally { await post("/api/shutdown", { version: "99.0.0" }).catch(() => {}); }
  await becomes(null);

  runtime.stopAll();
  await pause(300);
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* dossier encore verrouillé */ }
  console.log("✓ fiabilité OK");
  process.exit(0);
}
