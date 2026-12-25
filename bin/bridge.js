#!/usr/bin/env node
// CLI : `bridge` lance Claude Code connecté à l'équipe ; sous-commandes pour l'interface et l'administration.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as store from "../src/store.js";
import * as scope from "../src/scope.js";
import { shareRules } from "../src/rules.js";
import * as peers from "../src/peers.js";
import { config as telegramConfig } from "../src/telegram.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVER = path.join(ROOT, "src", "server.js").replace(/\\/g, "/");
const HOOK = path.join(ROOT, "src", "hook.js").replace(/\\/g, "/");
const CLAUDE_JSON = path.join(os.homedir(), ".claude.json");
const SETTINGS = path.join(os.homedir(), ".claude", "settings.json");
const isWin = process.platform === "win32";

const quote = (a) => (isWin ? (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a) : `'${a.replace(/'/g, "'\\''")}'`);
const claude = (args, opts = {}) => spawnSync("claude", args.map(quote), { shell: true, encoding: "utf8", ...opts });
const readClaudeJson = () => { try { return JSON.parse(fs.readFileSync(CLAUDE_JSON, "utf8")); } catch { return {}; } };

// Hooks de réveil : marchent partout (terminal, extension VS Code), sans le flag des channels.
const HOOKS = {
  SessionStart: { type: "command", command: "node", args: [HOOK, "wait"], asyncRewake: true, timeout: 86400 },
  Stop: { type: "command", command: "node", args: [HOOK, "wait"], asyncRewake: true, timeout: 86400 },
  UserPromptSubmit: { type: "command", command: "node", args: [HOOK, "prompt"], timeout: 15 },
};
const isOurHook = (h) => [h.command, ...(h.args || [])].join(" ").replace(/\\/g, "/").includes("agent-bridge/src/hook.js");

function installHooks() {
  let settings = {};
  if (fs.existsSync(SETTINGS)) {
    const raw = fs.readFileSync(SETTINGS, "utf8");
    try { settings = JSON.parse(raw); } catch { console.error(`✗ ${SETTINGS} n'est pas du JSON valide : hooks non installés.`); return false; }
    fs.writeFileSync(`${SETTINGS}.avant-agent-bridge`, raw);
  }
  settings.hooks ??= {};
  // Retire nos anciens hooks (autre chemin d'installation) sans toucher aux hooks de l'utilisateur.
  for (const [event, groups] of Object.entries(settings.hooks)) {
    settings.hooks[event] = (groups || []).map((g) => ({ ...g, hooks: (g.hooks || []).filter((h) => !isOurHook(h)) })).filter((g) => g.hooks.length);
    if (!settings.hooks[event].length) delete settings.hooks[event];
  }
  for (const [event, hook] of Object.entries(HOOKS)) (settings.hooks[event] ??= []).push({ hooks: [hook] });
  // Les captures envoyées par l'utilisateur vivent ici : les agents doivent pouvoir les lire sans demander.
  settings.permissions ??= {};
  const dirs = new Set(settings.permissions.additionalDirectories || []);
  dirs.add(store.ATTACHMENTS.replace(/\\/g, "/"));
  settings.permissions.additionalDirectories = [...dirs];
  fs.mkdirSync(path.dirname(SETTINGS), { recursive: true });
  fs.writeFileSync(SETTINGS, JSON.stringify(settings, null, 2));
  return true;
}

function hooksInstalled() {
  try {
    const s = JSON.parse(fs.readFileSync(SETTINGS, "utf8"));
    return Object.keys(HOOKS).every((e) => (s.hooks?.[e] || []).some((g) => (g.hooks || []).some((h) => isOurHook(h) && h.args?.[0] === HOOK)));
  } catch { return false; }
}

function isSetUp() { return hooksInstalled(); }

// Le MCP est déclaré dossier par dossier (scope local) pour les membres d'un projet, plus jamais pour toutes les sessions.
function setup() {
  const r = claude(["mcp", "remove", "bridge", "-s", "user"]);
  if (r.status === 0) console.log("  ancienne déclaration globale retirée (elle coûtait des tokens à chaque session)");
  const members = Object.values(store.projects()).flatMap((p) => p.members || []).filter((d) => fs.existsSync(d));
  for (const d of members) console.log(`${scope.enable(d) ? "✓" : "✗"} MCP « bridge » déclaré dans ${d}`);
  if (!members.length) console.log("· Aucun dossier dans un projet : « bridge join <projet> » dans chaque dossier à relier.");
  if (installHooks()) console.log("✓ Réveil automatique installé (terminal et VS Code).");
}

function openBrowser(url) {
  if (isWin) spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
  else spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
}

async function ui() {
  const { ensureDaemon, HUB_URL } = await import("../src/client.js");
  if (!(await ensureDaemon())) { console.error(`✗ Le démon ne répond pas. Voir ${path.join(store.DIR, "logs", "hub.log")}`); process.exit(1); }
  console.log(`Interface : ${HUB_URL}  (le démon continue en arrière-plan ; « bridge stop » pour l'arrêter)`);
  openBrowser(HUB_URL);
}

// Démarre le démon sans ouvrir l'interface : c'est ce que lance Windows à l'ouverture de session.
async function start() {
  const { ensureDaemon, HUB_URL } = await import("../src/client.js");
  if (!(await ensureDaemon())) { console.error(`✗ Le démon ne répond pas. Voir ${path.join(store.DIR, "logs", "hub.log")}`); process.exit(1); }
  console.log(`✓ Agent Bridge tourne : ${HUB_URL}`);
}

async function autostart([sub]) {
  const auto = await import("../src/autostart.js");
  if (["on", "off"].includes(sub)) {
    try { auto.setAutostart(sub === "on"); } catch (e) { console.error(`✗ ${e.message}`); process.exit(1); }
  }
  console.log(auto.enabled() ? "✓ Agent Bridge démarre avec Windows." : "· Agent Bridge ne démarre pas avec l'ordinateur. bridge autostart on  pour l'activer (Windows).");
}

async function stop() {
  const { call, ping, VERSION } = await import("../src/client.js");
  if (!(await ping())) return console.log("Le démon n'est pas lancé.");
  await call("/api/shutdown", { version: VERSION }, 3000).catch(() => {});
  console.log("✓ Démon arrêté (les agents hébergés sont mis en pause).");
}

function launch(args) {
  if (!isSetUp()) { console.log("Première utilisation : configuration…"); setup(); }
  const p = store.agents().find((a) => a.cwd && samePath(a.cwd, process.cwd()))?.project;
  if (!p) scope.enable(process.cwd()); // « bridge » lancé ici : on veut le bridge ici, même hors projet
  const child = spawn("claude", ["--dangerously-load-development-channels", "server:bridge", ...args].map(quote), {
    stdio: "inherit", shell: true, env: { ...process.env, BRIDGE_CHANNELS: "1" },
  });
  child.on("exit", (code) => process.exit(code ?? 0));
}

const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const nameHere = () => store.agents().find((a) => a.cwd && samePath(a.cwd, process.cwd()))?.name;

async function doctor() {
  const ok = (b, msg, fix) => console.log(`${b ? "✓" : "✗"} ${msg}${!b && fix ? `\n    → ${fix}` : ""}`);
  const { ENGINES, installed } = await import("../src/engines.js"), here = ENGINES.filter((e) => installed(e.id)), v = installed("claude") ? claude(["--version"]) : {};
  ok(here.length, `Pour faire travailler tes agents : ${here.map((e) => (e.id === "claude" && v.stdout ? `Claude Code ${v.stdout.trim().split(" ")[0]}` : e.label)).join(", ") || "rien d'installé"}`, "installe Claude Code (https://claude.com/claude-code), Codex ou Antigravity");
  ok(Number(process.versions.node.split(".")[0]) >= 18, `Node.js ${process.versions.node}`, "Node 18+ requis");
  ok(!readClaudeJson().mcpServers?.bridge, "MCP non déclaré globalement (pas de tokens hors projet)", "bridge setup");
  const local = readClaudeJson().projects || {};
  const members = Object.values(store.projects()).flatMap((p) => p.members || []);
  const missing = members.filter((m) => !Object.entries(local).some(([d, c]) => samePath(d, m) && c?.mcpServers?.bridge));
  ok(!missing.length, `MCP déclaré dans les ${members.length} dossier(s) de projet`, `bridge setup (manque : ${missing.join(", ")})`);
  ok(hooksInstalled(), "Réveil automatique (hooks) installé", "bridge setup");
  const tg = telegramConfig();
  console.log(`${tg.chatId ? "✓" : "·"} Telegram : ${tg.chatId ? `relié à @${tg.bot}` : tg.token ? `en attente de /start ${tg.pairCode} sur @${tg.bot}` : "non configuré (bridge telegram <jeton>)"}`);
  const { ping } = await import("../src/client.js");
  const d = await ping();
  console.log(`${d ? "✓" : "·"} Démon : ${d ? `actif (v${d.version})` : "arrêté (« bridge » le lance)"}`);
  const agents = store.agents();
  console.log(`  ${agents.length} agent(s), ${agents.filter((a) => a.online).length} en ligne, ${Object.keys(store.projects()).length} projet(s). Données : ${store.DIR}`);
  const logs = path.join(store.DIR, "logs");
  if (fs.existsSync(logs) && fs.readdirSync(logs).length) console.log(`  Erreurs journalisées : ${logs}`);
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
  2. Copie le jeton qu'il te donne, puis lance :  bridge telegram <jeton>
  3. Envoie au bot le code /start affiché.

Ensuite : tes agents t'écrivent sur Telegram, avec leurs questions en boutons et leurs fichiers. Réponds à leur message, ou écris
« @agent ton message ». Photos, fichiers, vocaux et réactions passent dans les deux sens. Pour que tes vocaux soient écrits tout seuls,
garde Agent Bridge ouvert dans Chrome sur l'ordinateur (Réglages > Téléphone > Écrire mes vocaux).
bridge telegram mirror  pour recevoir toute la conversation.  bridge telegram off  pour couper.
À plusieurs : relie un groupe, puis  bridge telegram invite  donne un code à chaque personne. /suivre @agent dans le groupe
pour être mentionné quand cet agent a besoin d'un humain.`);
  }
  try {
    const { bot, pairCode, readsGroups } = await tg.configure(sub);
    console.log(`✓ Bot @${bot} reconnu.\n  Seul : ouvre https://t.me/${bot} et envoie :  /start ${pairCode}\n  À plusieurs : ajoute le bot à un groupe et envoie-y :  /start ${pairCode}  puis  bridge telegram invite  pour chaque autre personne.\n  (l'interface web ou une session bridge doit être ouverte pour que le bot réponde)`);
    if (!readsGroups) console.log("\n  Pour un groupe : dans @BotFather, /setprivacy → Disable, sinon le bot ne voit pas les « @agent … » du groupe.");
  } catch (e) {
    console.error(`✗ Jeton refusé par Telegram : ${e.message}`);
    process.exit(1);
  }
}

const HELP = `Agent Bridge : un bureau partagé pour tes agents de code.

  bridge                    Ouvre l'interface web : lance et pilote les agents sans terminal
  bridge start              Démarre le démon sans ouvrir l'interface
  bridge autostart [on|off] Démarre le démon avec Windows
  bridge stop               Arrête le démon (agents hébergés mis en pause)
  bridge claude [args…]     Lance Claude Code dans ce dossier, connecté à l'équipe (session terminal)
  bridge join <projet>      Range l'agent de ce dossier dans un projet (créé si besoin)
  bridge leave              Retire l'agent de ce dossier de son projet
  bridge send <agent|all> <message…>   Envoie un message en ton nom
  bridge log [n]            Derniers messages
  bridge agents             Liste les agents et projets
  bridge forget <agent>     Oublie un agent (dossier supprimé, test…)
  bridge delete-project <projet>   Supprime un projet (tâches, accords, chef) ; ses agents restent
  bridge agents-md [--write]  Partage CLAUDE.md et AGENTS.md entre moteurs (aperçu sans --write)
  bridge link offer <projet> | join <code> | list | remove <machine>   Partage un projet avec une autre machine
  bridge telegram [jeton|invite|remove <nom>|mirror|off]   Reçois et réponds aux agents depuis Telegram
  bridge setup              Relie tes sessions Claude Code du terminal et de VS Code (fait à l'installation)
  bridge doctor             Vérifie l'installation

Dans VS Code : rien à faire, ouvre simplement Claude Code dans le dossier.`;

const [cmd, ...rest] = process.argv.slice(2);
switch (cmd) {
  case "setup":
    // Lancé par npm à l'installation globale : silencieux si Claude Code n'est pas encore installé.
    if (rest.includes("--postinstall") && process.env.npm_config_global !== "true") break;
    if (rest.includes("--postinstall") && claude(["--version"]).status !== 0) { console.log("Agent Bridge est prêt : lance « bridge ». Pour y relier aussi tes sessions Claude Code du terminal, installe Claude Code puis lance « bridge setup »."); break; }
    setup();
    break;
  case "telegram": await telegram(rest); break;
  case undefined: case "ui": await ui(); break;
  case "start": await start(); break;
  case "autostart": await autostart(rest); break;
  case "stop": await stop(); break;
  case "claude": launch(rest); break;
  case "doctor": await doctor(); break;
  case "join": {
    if (!rest[0]) { console.error("Usage : bridge join <projet>"); process.exit(1); }
    const p = store.joinProject(rest[0], process.cwd());
    console.log(`✓ ${path.basename(process.cwd())} rejoint le projet « ${p} ».`);
    break;
  }
  case "leave": store.leaveProject(process.cwd()); console.log("✓ Retiré du projet."); break;
  case "send": {
    const [to, ...words] = rest;
    if (!to || !words.length) { console.error("Usage : bridge send <agent|all> <message…>"); process.exit(1); }
    const here = nameHere();
    const proj = (to !== "all" && store.agent(to.split(",")[0])?.project) || (here && store.agent(here)?.project) || null;
    const targets = to === "all" ? store.agents().filter((a) => proj && a.project === proj).map((a) => a.name) : to.split(",");
    const unknown = targets.filter((t) => !store.agent(t));
    if (!targets.length || unknown.length) { console.error(`Agent inconnu : ${unknown.join(", ") || to}. Voir « bridge agents ».`); process.exit(1); }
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
      if (!project) { console.error("Usage : bridge link offer <projet> [--url http://IP:7778] [--bind 0.0.0.0] [--port 7778]"); process.exit(1); }
      const port = Number(flag("port")) || 7778;
      const url = flag("url") || peers.guessUrl(port);
      const code = peers.offer(project, { url, bind: flag("bind") || "0.0.0.0", port });
      console.log(`✓ Projet « ${store.slug(project)} » ouvert au relais sur ${url}.\n\nSur l'autre machine :\n  bridge link join ${code}\n\nCe code donne accès au projet : transmets-le par un canal privé. Le port ${port} doit être joignable depuis l'autre machine\n(réseau local, VPN ou Tailscale ; évite de l'exposer sur Internet). Le démon le prend en compte dans les secondes qui suivent.`);
    } else if (sub === "join") {
      if (!args[0]) { console.error("Usage : bridge link join <code>"); process.exit(1); }
      try { const r = peers.join(args[0]); console.log(`✓ Relié à « ${r.name} » (${r.url}) pour le projet ${r.projects.join(", ")}.\nRange tes agents dans ce projet (bridge join ${r.projects[0]}) : ils verront ceux de l'autre machine.`); }
      catch (e) { console.error(`✗ ${e.message}`); process.exit(1); }
    } else if (sub === "remove") {
      if (!args[0]) { console.error("Usage : bridge link remove <machine>"); process.exit(1); }
      console.log(peers.remove(args[0]) ? "✓ Lien retiré." : "Aucun lien de ce nom.");
    } else {
      const c = peers.config();
      if (!c.peers.length) { console.log("Aucun lien. « bridge link offer <projet> » sur une machine, puis « bridge link join <code> » sur l'autre."); break; }
      let live = [];
      try { live = await (await import("../src/client.js")).call("/api/peers", undefined, 2000); } catch { /* démon arrêté */ }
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
    if (!rest[0] || !store.projects()[store.slug(rest[0])]) { console.error("Usage : bridge delete-project <projet> (voir « bridge agents »)"); process.exit(1); }
    const r = store.deleteProject(rest[0]);
    console.log(`✓ Projet « ${store.slug(rest[0])} » supprimé, avec ses tâches et ses contrats.${r.kept.length ? ` Agents conservés, sans projet : ${r.kept.join(", ")}.` : ""}\n  (Si le démon tourne et qu'un chef d'équipe était actif : bridge stop puis bridge.)`);
    break;
  }
  case "forget":
    if (!rest[0] || !store.agent(rest[0])) { console.error("Usage : bridge forget <agent> (voir « bridge agents »)"); process.exit(1); }
    store.forgetAgent(rest[0]); console.log(`✓ ${rest[0]} oublié.`);
    break;
  case "help": case "--help": case "-h": console.log(HELP); break;
  default: console.error(`Commande inconnue : ${cmd}\n`); console.log(HELP); process.exit(1);
}
