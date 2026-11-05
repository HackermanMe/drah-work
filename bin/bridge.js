#!/usr/bin/env node
// CLI : `bridge` lance Claude Code connecté à l'équipe ; sous-commandes pour l'interface et l'administration.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as store from "../src/store.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SERVER = path.join(ROOT, "src", "server.js").replace(/\\/g, "/");
const CLAUDE_JSON = path.join(os.homedir(), ".claude.json");
const isWin = process.platform === "win32";

const quote = (a) => (isWin ? (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a) : `'${a.replace(/'/g, "'\\''")}'`);
const claude = (args, opts = {}) => spawnSync("claude", args.map(quote), { shell: true, encoding: "utf8", ...opts });
const readClaudeJson = () => { try { return JSON.parse(fs.readFileSync(CLAUDE_JSON, "utf8")); } catch { return {}; } };

function isSetUp() {
  const s = readClaudeJson().mcpServers?.bridge;
  return !!s && [s.command, ...(s.args || [])].join(" ").replace(/\\/g, "/").includes(SERVER);
}

function setup() {
  const cfg = readClaudeJson();
  // Anciennes déclarations locales "bridge" (par projet) : elles masqueraient la déclaration globale.
  for (const [dir, p] of Object.entries(cfg.projects || {})) {
    if (!p?.mcpServers?.bridge || !fs.existsSync(dir)) continue;
    claude(["mcp", "remove", "bridge", "-s", "local"], { cwd: dir });
    console.log(`  ancienne config locale retirée : ${dir}`);
  }
  claude(["mcp", "remove", "bridge", "-s", "user"]);
  const r = claude(["mcp", "add", "-s", "user", "bridge", "--", "node", SERVER]);
  if (r.status !== 0) {
    console.error("Échec de l'enregistrement du serveur MCP :\n" + (r.stderr || r.stdout));
    process.exit(1);
  }
  console.log("✓ Serveur MCP « bridge » enregistré pour tous les projets.");
}

function openBrowser(url) {
  if (isWin) spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
  else spawn(process.platform === "darwin" ? "open" : "xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
}

async function ui() {
  const { ensureHub, HUB_URL } = await import("../src/hub.js");
  ensureHub({
    onReady: (mine, err) => {
      if (!mine && err?.code !== "EADDRINUSE") { console.error(err); process.exit(1); }
      console.log(mine ? `Interface : ${HUB_URL}  (Ctrl+C pour arrêter)` : `Interface déjà active : ${HUB_URL}`);
      openBrowser(HUB_URL);
      if (!mine) process.exit(0);
    },
  });
}

function launch(args) {
  if (!isSetUp()) { console.log("Première utilisation : configuration…"); setup(); }
  const child = spawn("claude", ["--dangerously-load-development-channels", "server:bridge", ...args].map(quote), {
    stdio: "inherit", shell: true, env: { ...process.env, BRIDGE_CHANNELS: "1" },
  });
  child.on("exit", (code) => process.exit(code ?? 0));
}

const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const nameHere = () => store.agents().find((a) => a.cwd && samePath(a.cwd, process.cwd()))?.name;

function doctor() {
  const ok = (b, msg, fix) => console.log(`${b ? "✓" : "✗"} ${msg}${!b && fix ? `\n    → ${fix}` : ""}`);
  const v = claude(["--version"]);
  ok(v.status === 0, `Claude Code : ${(v.stdout || "").trim() || "introuvable"}`, "installe Claude Code : https://claude.com/claude-code");
  ok(Number(process.versions.node.split(".")[0]) >= 18, `Node.js ${process.versions.node}`, "Node 18+ requis");
  ok(isSetUp(), "Serveur MCP enregistré (scope user)", "bridge setup");
  const shadow = Object.entries(readClaudeJson().projects || {}).filter(([, p]) => p?.mcpServers?.bridge).map(([d]) => d);
  ok(!shadow.length, "Aucune config locale ne masque la config globale", `bridge setup (concerne : ${shadow.join(", ")})`);
  const agents = store.agents();
  console.log(`  ${agents.length} agent(s), ${agents.filter((a) => a.online).length} en ligne, ${Object.keys(store.projects()).length} projet(s) · données : ${store.DIR}`);
}

const HELP = `Agent Bridge — fais travailler plusieurs sessions Claude Code ensemble.

  bridge [args claude…]     Lance Claude Code dans ce dossier, connecté à l'équipe (remplace « claude »)
  bridge ui                 Ouvre l'interface web (projets, chat de groupe, notes)
  bridge join <projet>      Range l'agent de ce dossier dans un projet (créé si besoin)
  bridge leave              Retire l'agent de ce dossier de son projet
  bridge send <agent|all> <message…>   Envoie un message en ton nom
  bridge log [n]            Derniers messages
  bridge agents             Liste les agents et projets
  bridge forget <agent>     Oublie un agent (dossier supprimé, test…)
  bridge setup              (Ré)enregistre le serveur MCP — fait automatiquement au premier lancement
  bridge doctor             Vérifie l'installation`;

const [cmd, ...rest] = process.argv.slice(2);
switch (cmd) {
  case "setup": setup(); break;
  case "ui": await ui(); break;
  case "doctor": doctor(); break;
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
    console.log(store.allMessages().slice(-(Number(rest[0]) || 20)).map((m) => `${m.project ? `[${m.project}] ` : ""}${store.fmt(m)}`).join("\n\n") || "Aucun message.");
    break;
  case "agents": {
    const all = store.agents();
    for (const p of [...Object.keys(store.projects()), null]) {
      const m = all.filter((a) => a.project === p);
      if (!m.length && p === null) continue;
      console.log(p ? `\n▸ ${p}` : "\n▸ sans projet");
      for (const a of m) console.log(`  ${a.online ? "●" : "○"} ${a.name.padEnd(22)} ${(a.stack || "").padEnd(24)} ${a.cwd}`);
    }
    break;
  }
  case "forget":
    if (!rest[0] || !store.agent(rest[0])) { console.error("Usage : bridge forget <agent> (voir « bridge agents »)"); process.exit(1); }
    store.forgetAgent(rest[0]); console.log(`✓ ${rest[0]} oublié.`);
    break;
  case "help": case "--help": case "-h": console.log(HELP); break;
  default: launch(cmd ? [cmd, ...rest] : []);
}
