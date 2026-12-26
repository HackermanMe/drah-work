#!/usr/bin/env node
// Commande `drah` : ouvre l'interface, lance Claude Code relié à l'équipe, et administre le tout.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { CLAUDE_DIR } from "../src/home.js";
import * as store from "../src/store.js";
import * as scope from "../src/scope.js";
import * as startup from "../src/autostart.js";
import { ENGINES, installed, unlink } from "../src/engines.js";
import { shareRules } from "../src/rules.js";
import * as peers from "../src/peers.js";
import { config as telegramConfig } from "../src/telegram.js";

const { claude, quote, samePath } = scope;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const HOOK = path.join(ROOT, "src", "hook.js").replace(/\\/g, "/");
const SETTINGS = path.join(CLAUDE_DIR, "settings.json");
const isWin = process.platform === "win32";
const NPX = /[\\/]_npx[\\/]/.test(ROOT); // essai sans installation : ce dossier peut disparaître à tout moment

// ---------- Réveil des sessions Claude Code : marche partout (terminal, extension VS Code), sans le flag des channels ----------

const HOOKS = {
  SessionStart: { type: "command", command: "node", args: [HOOK, "wait"], asyncRewake: true, timeout: 86400 },
  Stop: { type: "command", command: "node", args: [HOOK, "wait"], asyncRewake: true, timeout: 86400 },
  UserPromptSubmit: { type: "command", command: "node", args: [HOOK, "prompt"], timeout: 15 },
};
const line = (h) => [h.command, ...(h.args || [])].join(" ").replace(/\\/g, "/");
const isHere = (h) => line(h).includes(HOOK);
// Les nôtres, y compris ceux d'une version installée ailleurs ou sous l'ancien nom. Ceux de l'utilisateur ne bougent pas.
const isOurs = (h) => isHere(h) || /\/(agent-bridge|drah-work)\/src\/hook\.js/.test(line(h));
const ourHooks = () => { try { return Object.values(JSON.parse(fs.readFileSync(SETTINGS, "utf8")).hooks || {}).flat().flatMap((g) => g?.hooks || []).filter(isOurs); } catch { return []; } };
const ALBUM = store.ATTACHMENTS.replace(/\\/g, "/"); // captures envoyées par l'utilisateur : les agents doivent pouvoir les lire sans demander

function writeHooks(on) {
  let settings = {};
  if (fs.existsSync(SETTINGS)) {
    try { settings = JSON.parse(fs.readFileSync(SETTINGS, "utf8")); } catch { console.error(`✗ ${SETTINGS} n'est pas du JSON valide : réveil automatique non installé.`); return false; }
    if (on) try { fs.copyFileSync(SETTINGS, `${SETTINGS}.before-drah-work`, fs.constants.COPYFILE_EXCL); } catch { /* l'original est déjà gardé */ }
  } else if (!on) return true;
  const hooks = {};
  for (const [event, groups] of Object.entries(settings.hooks || {})) {
    const kept = (groups || []).map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isOurs(h)) })).filter((g) => g.hooks.length);
    if (kept.length) hooks[event] = kept;
  }
  if (on) for (const [event, hook] of Object.entries(HOOKS)) (hooks[event] ??= []).push({ hooks: [hook] });
  if (Object.keys(hooks).length) settings.hooks = hooks; else delete settings.hooks;
  const dirs = settings.permissions?.additionalDirectories || [];
  if (on !== dirs.includes(ALBUM)) settings.permissions = { ...settings.permissions, additionalDirectories: on ? [...dirs, ALBUM] : dirs.filter((d) => d !== ALBUM) };
  fs.mkdirSync(path.dirname(SETTINGS), { recursive: true });
  fs.writeFileSync(SETTINGS, JSON.stringify(settings, null, 2));
  return true;
}

// ---------- Installation : au premier lancement, puis après chaque changement de version ou de dossier ----------

const MARK = path.join(store.DIR, "setup");
const members = () => Object.values(store.projects()).flatMap((p) => p.members || []).filter((d) => fs.existsSync(d));
const isSetUp = () => { try { return fs.readFileSync(MARK, "utf8") === HOOK && ourHooks().every(isHere); } catch { return false; } };

// Le MCP est déclaré dossier par dossier (scope local) pour les membres d'un projet, jamais pour toutes les sessions.
function setup() {
  if (scope.claudeConfig().mcpServers?.bridge) claude(["mcp", "remove", "bridge", "-s", "user"]); // déclaration globale des toutes premières versions
  const old = ourHooks().find((h) => !isHere(h)), folders = members().filter((d) => !scope.linked(d));
  for (const d of folders) console.log(`${scope.enable(d) ? "✓" : "✗"} ${path.basename(d)} est relié à l'équipe.`);
  if (writeHooks(true)) console.log("✓ Tes sessions Claude Code (terminal et VS Code) se réveillent quand un message arrive.");
  try { startup.renew(); } catch (e) { console.error(`✗ ${e.message}`); }
  fs.writeFileSync(MARK, HOOK);
  const from = old && /^(?:\S+ )?"?(.*)\/src\/hook\.js/.exec(line(old))?.[1], name = from && path.basename(from);
  if (from && name !== path.basename(ROOT) && fs.existsSync(path.join(from, "src", "hook.js"))) console.log(`\n! L'ancienne version est encore installée. Retire-la pour qu'elle ne reprenne pas la place :  npm uninstall -g ${name}`);
}

// Rien à faire pour qui n'utilise pas Claude Code, ni pendant un simple essai avec npx.
function prepare() {
  if (NPX || scope.off() || isSetUp() || !(installed("claude") || fs.existsSync(CLAUDE_DIR))) return;
  console.log("Installation…");
  setup();
}

// npm n'exécute rien à la désinstallation : sans cette commande, Claude Code chercherait nos fichiers à chaque session.
async function uninstall() {
  await stop();
  const folders = new Set([...members(), ...store.agents().map((a) => a.cwd).filter((d) => d && fs.existsSync(d))]);
  for (const d of folders) { scope.disable(d); unlink(d); }
  writeHooks(false);
  if (startup.supported) { startup.renew(); if (startup.enabled()) startup.setAutostart(false); }
  fs.rmSync(MARK, { force: true });
  console.log(`✓ Drah Work n'est plus relié à Claude Code ni à tes dossiers. Pour finir :  npm uninstall -g drah-work\n  Tes conversations restent dans ${store.DIR} : supprime ce dossier si tu n'en veux plus.`);
}

function openBrowser(url) {
  const [cmd, args] = isWin ? ["cmd", ["/c", "start", "", url]] : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  spawn(cmd, args, { detached: true, stdio: "ignore" }).on("error", () => { /* pas de navigateur ici : l'adresse est affichée */ }).unref();
}

async function running() {
  const { ensureDaemon, HUB_URL } = await import("../src/client.js");
  prepare();
  if (await ensureDaemon()) return HUB_URL;
  console.error(`✗ Le moteur ne répond pas. Voir ${path.join(store.DIR, "logs", "hub.log")}`);
  process.exit(1);
}

async function ui() {
  const url = await running();
  console.log(`Drah Work : ${url}  (tes agents continuent en arrière-plan ; « drah stop » pour tout arrêter)`);
  if (NPX) console.log("\nPour le garder :  npm install -g drah-work  puis  drah");
  openBrowser(url);
}

// Démarre le moteur sans ouvrir l'interface : c'est ce que lance Windows à l'ouverture de session.
async function start() { console.log(`✓ Drah Work tourne : ${await running()}`); }

function autostart([sub]) {
  if (["on", "off"].includes(sub)) {
    try { startup.setAutostart(sub === "on"); } catch (e) { console.error(`✗ ${e.message}`); process.exit(1); }
  }
  console.log(startup.enabled() ? "✓ Drah Work démarre avec Windows." : "· Drah Work ne démarre pas avec l'ordinateur. drah autostart on  pour l'activer (Windows).");
}

async function stop() {
  const { call, ping, VERSION } = await import("../src/client.js");
  if (!(await ping())) return console.log("Le moteur n'est pas lancé.");
  await call("/api/shutdown", { version: VERSION }, 3000).catch(() => {});
  for (let i = 0; i < 25 && (await ping()); i++) await new Promise((r) => setTimeout(r, 200));
  console.log("✓ Moteur arrêté (les agents hébergés sont mis en pause).");
}

function launch(args) {
  prepare();
  scope.enable(process.cwd()); // lancé ici : on veut l'équipe ici, même hors projet
  const child = spawn("claude", ["--dangerously-load-development-channels", "server:drah", ...args].map(quote), {
    stdio: "inherit", shell: true, env: { ...process.env, DRAH_CHANNELS: "1" },
  });
  child.on("exit", (code) => process.exit(code ?? 0));
}

const nameHere = () => store.agents().find((a) => a.cwd && samePath(a.cwd, process.cwd()))?.name;

async function doctor() {
  const { VERSION, ping } = await import("../src/client.js");
  const ok = (b, msg, fix) => console.log(`${b ? "✓" : "✗"} ${msg}${!b && fix ? `\n    → ${fix}` : ""}`);
  const here = ENGINES.filter((e) => installed(e.id)), v = installed("claude") ? claude(["--version"]) : {};
  ok(here.length, `Pour faire travailler tes agents : ${here.map((e) => (e.id === "claude" && v.stdout ? `Claude Code ${v.stdout.trim().split(" ")[0]}` : e.label)).join(", ") || "rien d'installé"}`, "installe Claude Code (https://claude.com/claude-code), Codex ou Antigravity");
  ok(Number(process.versions.node.split(".")[0]) >= 18, `Node.js ${process.versions.node}`, "Node 18+ requis");
  const config = scope.claudeConfig(), folders = members(), missing = folders.filter((d) => !scope.linked(d, config)), hooks = ourHooks();
  if (installed("claude")) {
    ok(!missing.length, `Dossiers reliés à l'équipe : ${folders.length - missing.length} sur ${folders.length}`, `drah setup (manque : ${missing.join(", ")})`);
    ok(hooks.length >= 3 && hooks.every(isHere), "Tes sessions Claude Code se réveillent quand un message arrive", "drah setup");
  }
  const tg = telegramConfig();
  console.log(`${tg.chatId ? "✓" : "·"} Telegram : ${tg.chatId ? `relié à @${tg.bot}` : tg.token ? `en attente de /start ${tg.pairCode} sur @${tg.bot}` : "non configuré (drah telegram <jeton>)"}`);
  const d = await ping();
  console.log(`${d ? "✓" : "·"} Moteur : ${d ? `actif (v${d.version}${d.version === VERSION ? "" : `, au lieu de v${VERSION} : drah pour le relancer`})` : "arrêté (« drah » le lance)"}`);
  const agents = store.agents();
  console.log(`  ${agents.length} agent(s), ${agents.filter((a) => a.online).length} en ligne, ${Object.keys(store.projects()).length} projet(s). Données : ${store.DIR}`);
  const logs = path.join(store.DIR, "logs");
  if (fs.existsSync(logs)) console.log(`  Journal : ${logs}`);
}

async function telegram(args) {
  const tg = await import("../src/telegram.js");
  const [sub] = args;
  if (sub === "off") { tg.disable(); return console.log("✓ Telegram déconnecté."); }
  if (sub === "invite") {
    try { const { code } = tg.invite(); return console.log(`✓ Code d'invitation (usage unique) : la personne envoie dans le chat relié :\n  /start ${code}`); }
    catch (e) { console.error(`✗ ${e.message}`); process.exit(1); }
  }
  if (sub === "remove") {
    const name = args.slice(1).join(" ").toLowerCase(), found = (tg.config().humans || []).filter((h) => h.name.toLowerCase() === name || h.username?.toLowerCase() === name.replace(/^@/, ""));
    if (found.length !== 1) { console.error(`✗ ${found.length ? "Plusieurs personnes portent ce nom : utilise leur @pseudo." : "Personne de ce nom."} Reliés : ${(tg.config().humans || []).map((h) => h.name + (h.username ? ` (@${h.username})` : "")).join(", ") || "personne"}`); process.exit(1); }
    try { return console.log(`✓ ${tg.removeHuman(found[0].id).name} ne peut plus parler aux agents. Retire aussi cette personne du groupe Telegram : elle peut encore y lire les messages.`); }
    catch (e) { console.error(`✗ ${e.message}`); process.exit(1); }
  }
  if (sub === "mirror") {
    const on = args[1] !== "off";
    tg.setMirror(on);
    return console.log(on ? "✓ Tu recevras toute la conversation de tes projets sur Telegram." : "✓ Tu ne recevras plus que les messages qui te sont adressés.");
  }
  if (!sub) {
    return console.log(`Relier Telegram (2 minutes) :
  1. Sur Telegram, ouvre @BotFather, envoie /newbot et suis les étapes.
  2. Copie le jeton qu'il te donne, puis lance :  drah telegram <jeton>
  3. Envoie au bot le code /start affiché.

Ensuite : tes agents t'écrivent sur Telegram, avec leurs questions en boutons et leurs fichiers. Réponds à leur message, ou écris
« @agent ton message ». Photos, fichiers, vocaux et réactions passent dans les deux sens. Pour que tes vocaux soient écrits tout seuls,
garde Drah Work ouvert dans Chrome sur l'ordinateur (Réglages > Téléphone > Écrire mes vocaux).
drah telegram mirror  pour recevoir toute la conversation.  drah telegram off  pour couper.
À plusieurs : relie un groupe, puis  drah telegram invite  donne un code à chaque personne. /suivre @agent dans le groupe
pour être mentionné quand cet agent a besoin d'un humain.`);
  }
  try {
    const { bot, pairCode, readsGroups } = await tg.configure(sub);
    console.log(`✓ Bot @${bot} reconnu.\n  Seul : ouvre https://t.me/${bot} et envoie :  /start ${pairCode}\n  À plusieurs : ajoute le bot à un groupe et envoie-y :  /start ${pairCode}  puis  drah telegram invite  pour chaque autre personne.\n  (l'interface web ou une session bridge doit être ouverte pour que le bot réponde)`);
    if (!readsGroups) console.log("\n  Pour un groupe : dans @BotFather, /setprivacy → Disable, sinon le bot ne voit pas les « @agent … » du groupe.");
  } catch (e) {
    console.error(`✗ Jeton refusé par Telegram : ${e.message}`);
    process.exit(1);
  }
}

const HELP = `Drah Work : un bureau partagé pour tes agents de code.

  drah                      Ouvre l'interface web : lance et pilote les agents sans terminal
  drah start              Démarre le moteur sans ouvrir l'interface
  drah autostart [on|off] Démarre le moteur avec Windows
  drah stop               Arrête le moteur (agents hébergés mis en pause)
  drah claude [args…]     Lance Claude Code dans ce dossier, connecté à l'équipe (session terminal)
  drah join <projet>      Range l'agent de ce dossier dans un projet (créé si besoin)
  drah leave              Retire l'agent de ce dossier de son projet
  drah send <agent|all> <message…>   Envoie un message en ton nom
  drah log [n]            Derniers messages
  drah agents             Liste les agents et projets
  drah forget <agent>     Oublie un agent (dossier supprimé, test…)
  drah delete-project <projet>   Supprime un projet (tâches, accords, chef) ; ses agents restent
  drah agents-md [--write]  Partage CLAUDE.md et AGENTS.md entre outils (aperçu sans --write)
  drah link offer <projet> | join <code> | list | remove <machine>   Partage un projet avec une autre machine
  drah telegram [jeton|invite|remove <nom>|mirror|off]   Reçois et réponds aux agents depuis Telegram
  drah setup              Relie tes sessions Claude Code du terminal et de VS Code (fait à l'installation)
  drah doctor             Vérifie l'installation

Dans VS Code : rien à faire, ouvre simplement Claude Code dans le dossier.`;

const [cmd, ...rest] = process.argv.slice(2);
switch (cmd) {
  case "setup":
    if (NPX) { console.error("Installe d'abord Drah Work :  npm install -g drah-work"); process.exit(1); }
    setup();
    break;
  case "uninstall": await uninstall(); break;
  case "version": case "--version": case "-v": console.log((await import("../src/client.js")).VERSION); break;
  case "telegram": await telegram(rest); break;
  case undefined: case "ui": await ui(); break;
  case "start": await start(); break;
  case "autostart": await autostart(rest); break;
  case "stop": await stop(); break;
  case "claude": launch(rest); break;
  case "doctor": await doctor(); break;
  case "join": {
    if (!rest[0]) { console.error("Usage : drah join <projet>"); process.exit(1); }
    const p = store.joinProject(rest[0], process.cwd());
    console.log(`✓ ${path.basename(process.cwd())} rejoint le projet « ${p} ».`);
    break;
  }
  case "leave": store.leaveProject(process.cwd()); console.log("✓ Retiré du projet."); break;
  case "send": {
    const [to, ...words] = rest;
    if (!to || !words.length) { console.error("Usage : drah send <agent|all> <message…>"); process.exit(1); }
    const here = nameHere();
    const proj = (to !== "all" && store.agent(to.split(",")[0])?.project) || (here && store.agent(here)?.project) || null;
    const targets = to === "all" ? store.agents().filter((a) => proj && a.project === proj).map((a) => a.name) : to.split(",");
    const unknown = targets.filter((t) => !store.agent(t));
    if (!targets.length || unknown.length) { console.error(`Agent inconnu : ${unknown.join(", ") || to}. Voir « drah agents ».`); process.exit(1); }
    const m = store.send({ from: "user", to: targets, text: words.join(" "), project: proj });
    console.log(`✓ Envoyé #${m.id} → ${targets.join(", ")}`);
    break;
  }
  case "log":
    console.log(store.allMessages().filter(store.isTalk).slice(-(Number(rest[0]) || 20)).map((m) => `${m.project ? `[${m.project}] ` : ""}${store.fmt(m)}`).join("\n\n") || "Aucun message.");
    break;
  case "agents": {
    const all = store.agents();
    for (const p of [...Object.keys(store.projects()), null]) {
      const m = all.filter((a) => a.project === p);
      if (!m.length && p === null) continue;
      console.log(p ? `\n▸ ${p}` : "\n▸ sans projet");
      for (const a of m) console.log(`  ${{ idle: "●", busy: "◐", disconnected: "✗", offline: "○" }[a.status]} ${a.name.padEnd(24)} ${store.statusText(a).slice(0, 30).padEnd(30)} ${a.cwd}`);
    }
    break;
  }
  case "agents-md": {
    const write = rest.includes("--write");
    const dirs = rest.filter((a) => a !== "--write").map((d) => path.resolve(d));
    const here = nameHere();
    const proj = here && store.agent(here)?.project;
    const targets = dirs.length ? dirs : proj ? store.agents().filter((a) => a.project === proj && !a.lead).map((a) => a.cwd) : [process.cwd()];
    for (const d of [...new Set(targets)]) {
      const r = shareRules(d, write);
      console.log(`${{ fait: write ? "✓" : "→", ok: "·", manuel: "!", rien: "·" }[r.status]} ${path.basename(d).padEnd(24)} ${r.note}`);
    }
    if (!write) console.log("\nAperçu seulement. Relance avec --write pour appliquer.");
    break;
  }
  case "link": {
    const [sub, ...args] = rest;
    const flag = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
    if (sub === "offer") {
      const project = args.find((a) => !a.startsWith("--") && !["--url", "--bind", "--port"].includes(args[args.indexOf(a) - 1]));
      if (!project) { console.error("Usage : drah link offer <projet> [--url http://IP:7778] [--bind 0.0.0.0] [--port 7778]"); process.exit(1); }
      const port = Number(flag("port")) || 7778;
      const url = flag("url") || peers.guessUrl(port);
      const code = peers.offer(project, { url, bind: flag("bind") || "0.0.0.0", port });
      console.log(`✓ Projet « ${store.slug(project)} » ouvert au relais sur ${url}.\n\nSur l'autre machine :\n  drah link join ${code}\n\nCe code donne accès au projet : transmets-le par un canal privé. Le port ${port} doit être joignable depuis l'autre machine\n(réseau local, VPN ou Tailscale ; évite de l'exposer sur Internet). Le moteur le prend en compte dans les secondes qui suivent.`);
    } else if (sub === "join") {
      if (!args[0]) { console.error("Usage : drah link join <code>"); process.exit(1); }
      try { const r = peers.join(args[0]); console.log(`✓ Relié à « ${r.name} » (${r.url}) pour le projet ${r.projects.join(", ")}.\nRange tes agents dans ce projet (drah join ${r.projects[0]}) : ils verront ceux de l'autre machine.`); }
      catch (e) { console.error(`✗ ${e.message}`); process.exit(1); }
    } else if (sub === "remove") {
      if (!args[0]) { console.error("Usage : drah link remove <machine>"); process.exit(1); }
      console.log(peers.remove(args[0]) ? "✓ Lien retiré." : "Aucun lien de ce nom.");
    } else {
      const c = peers.config();
      if (!c.peers.length) { console.log("Aucun lien. « drah link offer <projet> » sur une machine, puis « drah link join <code> » sur l'autre."); break; }
      let live = [];
      try { live = await (await import("../src/client.js")).call("/api/peers", undefined, 2000); } catch { /* moteur arrêté */ }
      if (c.listen) console.log(`Écoute sur ${c.listen.host}:${c.listen.port}`);
      for (const p of c.peers) {
        const l = live.find((x) => x.name === p.name && x.role === p.role);
        const st = !l?.at ? "jamais synchronisé" : l.ok ? `synchronisé il y a ${Math.round((Date.now() - l.at) / 1000)} s` : `erreur : ${l.error}`;
        console.log(`  ${p.role === "host" ? "⇠" : "⇢"} ${(p.name || "(en attente de l'invité)").padEnd(24)} ${p.projects.join(", ").padEnd(16)} ${st}`);
      }
    }
    break;
  }
  case "delete-project": {
    if (!rest[0] || !store.projects()[store.slug(rest[0])]) { console.error("Usage : drah delete-project <projet> (voir « drah agents »)"); process.exit(1); }
    const r = store.deleteProject(rest[0]);
    console.log(`✓ Projet « ${store.slug(rest[0])} » supprimé, avec ses tâches et ses contrats.${r.kept.length ? ` Agents conservés, sans projet : ${r.kept.join(", ")}.` : ""}\n  (Si le moteur tourne et qu'un chef d'équipe était actif : drah stop puis bridge.)`);
    break;
  }
  case "forget":
    if (!rest[0] || !store.agent(rest[0])) { console.error("Usage : drah forget <agent> (voir « drah agents »)"); process.exit(1); }
    store.forgetAgent(rest[0]); console.log(`✓ ${rest[0]} oublié.`);
    break;
  case "help": case "--help": case "-h": console.log(HELP); break;
  default: console.error(`Commande inconnue : ${cmd}\n`); console.log(HELP); process.exit(1);
}
