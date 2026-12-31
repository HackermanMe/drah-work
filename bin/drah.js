#!/usr/bin/env node
// Commande `drah` : ouvre l'interface, lance Claude Code relié à l'équipe, et administre le tout.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { CLAUDE_DIR, samePath } from "../src/home.js";
import * as store from "../src/store.js";
import * as scope from "../src/scope.js";
import * as startup from "../src/autostart.js";
import { allEngines, installed, unlink } from "../src/engines.js";
import { shareRules } from "../src/rules.js";
import * as peers from "../src/peers.js";
import { config as telegramConfig } from "../src/telegram.js";
import { tr } from "../src/i18n.js";

const { claude, quote } = scope;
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
    try { settings = JSON.parse(fs.readFileSync(SETTINGS, "utf8")); } catch { console.error(tr("✗ {0} isn't valid JSON: automatic wake-up not installed.", SETTINGS)); return false; }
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
  for (const d of folders) console.log(tr("{0} {1} is linked to the team.", scope.enable(d) ? "✓" : "✗", path.basename(d)));
  if (writeHooks(true)) console.log(tr("✓ Your Claude Code sessions (terminal and VS Code) wake up when a message arrives."));
  try { startup.renew(); } catch (e) { console.error(`✗ ${e.message}`); }
  fs.writeFileSync(MARK, HOOK);
  const from = old && /^(?:\S+ )?"?(.*)\/src\/hook\.js/.exec(line(old))?.[1], name = from && path.basename(from);
  if (from && name !== "drah-work" && fs.existsSync(path.join(from, "src", "hook.js"))) console.log(tr("\n! The old version is still installed. Remove it so it doesn't take over again:  npm uninstall -g {0}", name));
}

// Rien à faire pour qui n'utilise pas Claude Code, ni pendant un simple essai avec npx.
function prepare() {
  if (NPX || scope.off() || isSetUp() || !(installed("claude") || fs.existsSync(CLAUDE_DIR))) return;
  console.log(tr("Setting up…"));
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
  console.log(tr("✓ Drah Work is no longer linked to Claude Code or to your folders. To finish:  npm uninstall -g drah-work\n  Your conversations stay in {0}: delete that folder if you no longer want them.", store.DIR));
}

function openBrowser(url) {
  const [cmd, args] = isWin ? ["cmd", ["/c", "start", "", url]] : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  spawn(cmd, args, { detached: true, stdio: "ignore" }).on("error", () => { /* pas de navigateur ici : l'adresse est affichée */ }).unref();
}

async function running() {
  const { ensureDaemon, codeMark, HUB_URL } = await import("../src/client.js");
  prepare();
  if (await ensureDaemon({ code: codeMark() })) return HUB_URL;
  console.error(tr("✗ The engine isn't answering. See {0}", path.join(store.DIR, "logs", "hub.log")));
  process.exit(1);
}

async function ui() {
  const url = await running();
  console.log(tr("Drah Work: {0}  (your agents keep going in the background; “drah stop” stops everything)", url));
  if (NPX) console.log(tr("\nTo keep it:  npm install -g drah-work  then  drah"));
  openBrowser(url);
}

// Démarre le moteur sans ouvrir l'interface : c'est ce que lance Windows à l'ouverture de session.
async function start() { console.log(tr("✓ Drah Work is running: {0}", await running())); }

function autostart([sub]) {
  if (["on", "off"].includes(sub)) {
    try { startup.setAutostart(sub === "on"); } catch (e) { console.error(`✗ ${e.message}`); process.exit(1); }
  }
  console.log(startup.enabled() ? tr("✓ Drah Work starts with Windows.") : tr("· Drah Work doesn't start with the computer. drah autostart on  turns it on (Windows)."));
}

async function stop() {
  const { call, ping, VERSION } = await import("../src/client.js");
  if (!(await ping())) return console.log(tr("The engine isn't running."));
  await call("/api/shutdown", { version: VERSION }, 3000).catch(() => {});
  for (let i = 0; i < 25 && (await ping()); i++) await new Promise((r) => setTimeout(r, 200));
  console.log(tr("✓ Engine stopped (its agents are paused)."));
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
  const { VERSION, ping, codeMark } = await import("../src/client.js");
  const ok = (b, msg, fix) => console.log(`${b ? "✓" : "✗"} ${msg}${!b && fix ? `\n    → ${fix}` : ""}`);
  const here = allEngines().filter((e) => installed(e.id)), v = installed("claude") ? claude(["--version"]) : {};
  ok(here.length, tr("To put your agents to work: {0}", here.map((e) => (e.id === "claude" && v.stdout ? `Claude Code ${v.stdout.trim().split(" ")[0]}` : e.label)).join(", ") || tr("nothing installed")), tr("install one: Claude Code (https://claude.com/claude-code), Codex, Antigravity, GitHub Copilot, OpenCode… The interface gives the command for each"));
  ok(Number(process.versions.node.split(".")[0]) >= 20, `Node.js ${process.versions.node}`, tr("Node 20 or later is needed"));
  const config = scope.claudeConfig(), folders = members(), missing = folders.filter((d) => !scope.linked(d, config)), hooks = ourHooks();
  if (installed("claude")) {
    ok(!missing.length, tr("Folders linked to the team: {0} of {1}", folders.length - missing.length, folders.length), tr("drah setup (missing: {0})", missing.join(", ")));
    ok(hooks.length >= 3 && hooks.every(isHere), tr("Your Claude Code sessions wake up when a message arrives"), "drah setup");
  }
  const tg = telegramConfig();
  console.log(`${tg.chatId ? "✓" : "·"} Telegram: ${tg.chatId ? tr("linked to @{0}", tg.bot) : tg.token ? tr("waiting for /start {0} on @{1}", tg.pairCode, tg.bot) : tr("not set up (drah telegram <token>)")}`);
  const d = await ping();
  console.log(`${d ? "✓" : "·"} ${tr("Engine: {0}", d ? tr("running (v{0})", d.version) + (d.version !== VERSION ? tr(", instead of v{0}: run drah to restart it", VERSION) : d.code !== codeMark() ? tr(", with the code from before the update: run drah to restart it") : "") : tr("stopped (“drah” starts it)"))}`);
  const agents = store.agents();
  console.log(tr("  {0} agent(s), {1} online, {2} project(s). Data: {3}", agents.length, agents.filter((a) => a.online).length, Object.keys(store.projects()).length, store.DIR));
  const logs = path.join(store.DIR, "logs");
  if (fs.existsSync(logs)) console.log(tr("  Log: {0}", logs));
}

async function telegram(args) {
  const tg = await import("../src/telegram.js");
  const [sub] = args;
  if (sub === "off") { tg.disable(); return console.log(tr("✓ Telegram disconnected.")); }
  if (sub === "invite") {
    try { const { code } = tg.invite(); return console.log(tr("✓ Invitation code (single use): in the linked chat, the person sends:\n  /start {0}", code)); }
    catch (e) { console.error(`✗ ${e.message}`); process.exit(1); }
  }
  if (sub === "remove") {
    const name = args.slice(1).join(" ").toLowerCase(), found = (tg.config().humans || []).filter((h) => h.name.toLowerCase() === name || h.username?.toLowerCase() === name.replace(/^@/, ""));
    if (found.length !== 1) { console.error(tr("✗ {0} Linked: {1}", found.length ? tr("Several people have that name: use their @username.") : tr("Nobody by that name."), (tg.config().humans || []).map((h) => h.name + (h.username ? ` (@${h.username})` : "")).join(", ") || tr("nobody"))); process.exit(1); }
    try { return console.log(tr("✓ {0} can no longer talk to the agents. Remove them from the Telegram group too: they can still read messages there.", tg.removeHuman(found[0].id).name)); }
    catch (e) { console.error(`✗ ${e.message}`); process.exit(1); }
  }
  if (sub === "mirror") {
    const on = args[1] !== "off";
    tg.setMirror(on);
    return console.log(on ? tr("✓ You will get the whole conversation of your projects on Telegram.") : tr("✓ You will only get the messages addressed to you."));
  }
  if (!sub) {
    return console.log(tr("Link Telegram (2 minutes):\n  1. On Telegram, open @BotFather, send /newbot and follow the steps.\n  2. Copy the token it gives you, then run:  drah telegram <token>\n  3. Send the bot the /start code shown here.\n\nFrom then on, your agents write to you on Telegram, with their questions as buttons and their files. Reply to their message, or write\n“@agent your message”. Photos, files, voice notes and reactions go both ways. To have your voice notes written out on their own,\nkeep Drah Work open in Chrome on the computer (Settings > Phone > Write out my voice notes).\ndrah telegram mirror  to get the whole conversation.  drah telegram off  to turn it off.\nWith other people: link a group, then  drah telegram invite  gives each person a code. /follow @agent in the group\nmentions you when that agent needs a human."));
  }
  try {
    const { bot, pairCode, readsGroups } = await tg.configure(sub);
    console.log(tr("✓ Bot @{0} recognized.\n  On your own: open https://t.me/{1} and send:  /start {2}\n  With other people: add the bot to a group and send there:  /start {3}  then  drah telegram invite  for each other person.\n  (Drah Work must be running for the bot to answer.)", bot, bot, pairCode, pairCode));
    if (!readsGroups) console.log(tr("\n  For a group: in @BotFather, /setprivacy → Disable, otherwise the bot can't see the group's “@agent …” messages."));
  } catch (e) {
    console.error(tr("✗ Telegram refused the token: {0}", e.message));
    process.exit(1);
  }
}

const HELP = tr("Drah Work: a shared office for your coding agents.\n\n  drah                      Open the web interface: launch and steer your agents without a terminal\n  drah start                Start the engine without opening the interface\n  drah stop                 Stop the engine (its agents are paused)\n  drah autostart [on|off]   Start the engine with Windows\n  drah claude [args…]       Run Claude Code in this folder, connected to the team (terminal session)\n  drah join <project>       Put this folder's agent in a project (created if needed)\n  drah leave                Take this folder's agent out of its project\n  drah send <agent|all> <message…>   Send a message in your name\n  drah log [n]              Latest messages\n  drah agents               List agents and projects\n  drah forget <agent>       Forget an agent (deleted folder, test…)\n  drah delete-project <project>      Delete a project (tasks, contracts, team lead); its agents stay\n  drah agents-md [--write]  Share CLAUDE.md and AGENTS.md between tools (preview without --write)\n  drah link offer <project> | join <code> | list | remove <machine>   Share a project with another machine\n  drah link share|unshare|open|close <machine> <port>   Try each other's app: share a port through the encrypted link\n  drah telegram [token|invite|remove <name>|mirror|off]   Hear from your agents and answer them on Telegram\n  drah doctor               Check the installation\n  drah setup                Redo the installation (done on its own the first time)\n  drah uninstall            Unlink Drah Work from Claude Code and your folders, before npm uninstall\n\nIn VS Code with Claude Code there is nothing to do: just open it in the folder.");

const [cmd, ...rest] = process.argv.slice(2);
switch (cmd) {
  case "setup":
    if (NPX) { console.error(tr("Install Drah Work first:  npm install -g drah-work")); process.exit(1); }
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
    if (!rest[0]) { console.error(tr("Usage: drah join <project>")); process.exit(1); }
    const p = store.joinProject(rest[0], process.cwd());
    console.log(tr("✓ {0} joins the project “{1}”.", path.basename(process.cwd()), p));
    break;
  }
  case "leave": store.leaveProject(process.cwd()); console.log(tr("✓ Removed from the project.")); break;
  case "send": {
    const [to, ...words] = rest;
    if (!to || !words.length) { console.error(tr("Usage: drah send <agent|all> <message…>")); process.exit(1); }
    const here = nameHere();
    const proj = (to !== "all" && store.agent(to.split(",")[0])?.project) || (here && store.agent(here)?.project) || null;
    const targets = to === "all" ? store.agents().filter((a) => proj && a.project === proj).map((a) => a.name) : to.split(",");
    const unknown = targets.filter((t) => !store.agent(t));
    if (!targets.length || unknown.length) { console.error(tr("Unknown agent: {0}. See “drah agents”.", unknown.join(", ") || to)); process.exit(1); }
    const m = store.send({ from: "user", to: targets, text: words.join(" "), project: proj });
    console.log(tr("✓ Sent #{0} → {1}", store.refOf(m.id), targets.join(", ")));
    break;
  }
  case "log":
    console.log(store.allMessages().filter(store.isTalk).slice(-(Number(rest[0]) || 20)).map((m) => `${m.project ? `[${m.project}] ` : ""}${store.fmt(m)}`).join("\n\n") || tr("No messages."));
    break;
  case "agents": {
    const all = store.agents();
    for (const p of [...Object.keys(store.projects()), null]) {
      const m = all.filter((a) => a.project === p);
      if (!m.length && p === null) continue;
      console.log(p ? `\n▸ ${p}` : tr("\n▸ no project"));
      for (const a of m) console.log(`  ${{ idle: "●", busy: "◐", starting: "◐", paused: "◌", disconnected: "✗" }[a.status] || "○"} ${a.name.padEnd(24)} ${store.statusText(a).slice(0, 30).padEnd(30)} ${a.cwd}`);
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
    if (!write) console.log(tr("\nPreview only. Run again with --write to apply."));
    break;
  }
  case "link": {
    const [sub, ...args] = rest;
    // Un agent passe par drah_port, qui demande l'accord de l'utilisateur.
    if (process.env.DRAH_AGENT && ["offer", "join", "share", "open", "remove"].includes(sub)) { console.error("✗ An agent can't change links from the terminal. For a port: the drah_port tool, the user approves it. For the rest: ask the user."); process.exit(1); }
    const flag = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
    if (sub === "offer") {
      const project = args.find((a) => !a.startsWith("--") && !["--url", "--bind", "--port"].includes(args[args.indexOf(a) - 1]));
      if (!project) { console.error(tr("Usage: drah link offer <project> [--url http://IP:7778] [--bind 0.0.0.0] [--port 7778]")); process.exit(1); }
      const port = Number(flag("port")) || 7778;
      const url = flag("url") || peers.guessUrl(port);
      const code = peers.offer(project, { url, bind: flag("bind") || "0.0.0.0", port });
      console.log(tr("✓ Project “{0}” is open to the relay on {1}.\n\nOn the other machine:\n  drah link join {2}\n\nThis code gives access to the project: send it over a private channel. Port {3} must be reachable from the other machine\n(local network, VPN or Tailscale; avoid exposing it to the Internet). The engine picks it up within seconds.", store.slug(project), url, code, port));
    } else if (sub === "join") {
      if (!args[0]) { console.error(tr("Usage: drah link join <code>")); process.exit(1); }
      try { const r = peers.join(args[0]); console.log(tr("✓ Linked to “{0}” ({1}) for the project {2}.\nPut your agents in that project (drah join {3}): they will see the other machine's agents.", r.name, r.url, r.projects.join(", "), r.projects[0])); }
      catch (e) { console.error(`✗ ${e.message}`); process.exit(1); }
    } else if (["share", "unshare", "open", "close"].includes(sub)) {
      const [id, port, ...label] = args;
      if (!port) { console.error(tr("Usage: drah link share <machine> <port> [name] · unshare · open · close")); process.exit(1); }
      try {
        const r = await (await import("../src/client.js")).call("/api/peers", { action: /share/.test(sub) ? "share" : "open", id, port: Number(port), on: ["share", "open"].includes(sub), label: label.join(" ") });
        console.log(sub === "open" ? tr("✓ It answers here: http://localhost:{0}", r.at) : sub === "share" ? tr("✓ Shared. On the other computer: drah link open {0} {1}", peers.machine().name, port) : tr("✓ Closed."));
        if (sub === "share" && !r.answers) console.log(tr("Nothing answers on port {0} for now: start your server.", port));
      } catch (e) { console.error(`✗ ${e.message}`); process.exit(1); }
    } else if (sub === "remove") {
      if (!args[0]) { console.error(tr("Usage: drah link remove <machine>")); process.exit(1); }
      console.log(peers.remove(args[0]) ? tr("✓ Link removed.") : tr("No link by that name."));
    } else {
      const c = peers.config();
      if (!c.peers.length) { console.log(tr("No links. “drah link offer <project>” on one machine, then “drah link join <code>” on the other.")); break; }
      let live = [];
      try { live = await (await import("../src/client.js")).call("/api/peers", undefined, 2000); } catch { /* moteur arrêté */ }
      if (c.listen) console.log(tr("Listening on {0}:{1}", c.listen.host, c.listen.port));
      for (const p of c.peers) {
        const l = live.find((x) => x.name === p.name && x.role === p.role);
        const st = l?.error ? tr("error: {0}", l.error) : l?.at ? tr("synced {0} s ago, encrypted", Math.round((Date.now() - l.at) / 1000)) : tr("never synced");
        console.log(`  ${p.role === "host" ? "⇠" : "⇢"} ${(p.name || tr("(waiting for the guest)")).padEnd(24)} ${p.projects.join(", ").padEnd(16)} ${st}`);
      }
    }
    break;
  }
  case "delete-project": {
    if (!rest[0] || !store.projects()[store.slug(rest[0])]) { console.error(tr("Usage: drah delete-project <project> (see “drah agents”)")); process.exit(1); }
    const r = store.deleteProject(rest[0]);
    console.log(tr("✓ Project “{0}” deleted, with its tasks and contracts.{1}\n  (If the engine is running and a team lead was active: drah stop then drah.)", store.slug(rest[0]), r.kept.length ? tr(" Agents kept, without a project: {0}.", r.kept.join(", ")) : ""));
    break;
  }
  case "forget":
    if (!rest[0] || !store.agent(rest[0])) { console.error(tr("Usage: drah forget <agent> (see “drah agents”)")); process.exit(1); }
    store.forgetAgent(rest[0]); console.log(tr("✓ {0} forgotten.", rest[0]));
    break;
  case "help": case "--help": case "-h": console.log(HELP); break;
  default: console.error(tr("Unknown command: {0}\n", cmd)); console.log(HELP); process.exit(1);
}
