// Installation, mise à jour depuis « agent-bridge » et désinstallation : dossier personnel, registre et commande `claude` d'essai.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-installation-")), WIN = process.platform === "win32";
const DRAH = path.join(root, "bin", "drah.js"), slashes = (p) => p.replace(/\\/g, "/"), HOOK = slashes(fs.realpathSync(path.join(root, "src", "hook.js"))), SERVER = HOOK.replace("hook.js", "server.js");
const put = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof v === "string" ? v : JSON.stringify(v)); return f; }, get = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const { version } = get(path.join(root, "package.json")), base = 20_000 + (process.pid % 20_000);

// Un ordinateur neuf : son dossier personnel, son port, et seulement node dans le PATH.
function computer(n, bin = []) {
  const home = path.join(tmp, `ordi-${n}`), port = base + n, env = { ...process.env, HOME: home, USERPROFILE: home, DRAH_PORT: String(port), DRAH_NO_TELEGRAM: "1", DRAH_AUTOSTART_NAME: `DrahEssai${process.pid}`, ...(bin.length ? {} : { DRAH_CLAUDE_BIN: path.join(home, "absent") }), // même installé dans /usr/local/bin
    PATH: [...bin, path.dirname(process.execPath), ...(WIN ? [path.join(process.env.SystemRoot, "System32")] : ["/usr/bin", "/bin"])].join(path.delimiter) };
  for (const k of ["DRAH_DIR", "DRAH_NO_SCOPE", "CLAUDE_CONFIG_DIR"]) delete env[k];
  if (WIN) { env.Path = env.PATH; delete env.PATH; }
  fs.mkdirSync(home, { recursive: true });
  const drah = (...args) => { const r = spawnSync(process.execPath, [DRAH, ...args], { env, encoding: "utf8", timeout: 60_000 }); assert.equal(r.status, 0, r.stdout + r.stderr); return r.stdout; };
  const answers = () => fetch(`http://127.0.0.1:${port}/api/ping`, { headers: { connection: "close" } }).then((r) => r.json()).then((p) => p.version, () => null);
  return { home, env, drah, answers, settings: path.join(home, ".claude", "settings.json"), config: path.join(home, ".claude.json") };
}

const reg = (...a) => spawnSync("reg", a, { encoding: "utf8" }), RUN = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run", KEY = `DrahEssai${process.pid}`;
try {
  // 1. Première installation, sans Claude Code : ça marche, et rien n'est écrit chez Claude Code.
  const a = computer(1);
  assert.match(a.drah("start"), /tourne : http/);
  assert.equal(await a.answers(), version);
  assert.ok(fs.existsSync(path.join(a.home, ".drah-work", "token")) && !fs.existsSync(path.join(a.home, ".claude")) && !fs.existsSync(path.join(a.home, ".agent-bridge")));
  a.drah("stop");

  // 2. Mise à jour : « agent-bridge » a laissé ses données, ses hooks, ses déclarations MCP et son démarrage automatique.
  const bin = path.join(tmp, "bin");
  put(path.join(bin, "claude.mjs"), `import fs from "node:fs"; import path from "node:path"; import os from "node:os";
    const [, , , action, ...rest] = process.argv, f = path.join(os.homedir(), ".claude.json"), c = JSON.parse(fs.readFileSync(f, "utf8")), key = process.cwd().replace(/\\\\/g, "/"), p = ((c.projects ??= {})[key] ??= {}), s = (p.mcpServers ??= {});
    fs.appendFileSync(path.join(os.homedir(), "appels.txt"), process.argv.slice(2).join(" ") + "\\n");
    if (action === "remove") { if (!s[rest[0]]) process.exit(1); delete s[rest[0]]; } else s[rest[2]] = { type: "stdio", command: rest[4], args: rest.slice(5) };
    fs.writeFileSync(f, JSON.stringify(c));`);
  if (WIN) put(path.join(bin, "claude.cmd"), `@node "%~dp0claude.mjs" %*\r\n`);
  else fs.chmodSync(put(path.join(bin, "claude"), `#!/bin/sh\nexec node "$(dirname "$0")/claude.mjs" "$@"\n`), 0o755);
  const b = computer(2, [bin]), old = path.join(b.home, "npm", "node_modules", "agent-bridge"), before = path.join(b.home, ".agent-bridge"), folders = ["Ma boutique/api", "Ma boutique/web"].map((d) => path.join(fs.realpathSync(b.home), d));
  const oldHook = slashes(put(path.join(old, "src", "hook.js"), "")), mine = { type: "command", command: "node mon-hook.js" }, wait = { type: "command", command: "node", args: [oldHook, "wait"], asyncRewake: true, timeout: 86400 };
  for (const d of folders) fs.mkdirSync(d, { recursive: true });
  put(path.join(before, "agents", "api.json"), { name: "api", cwd: folders[0], project: "boutique" });
  put(path.join(before, "projects.json"), { boutique: { members: folders } });
  put(path.join(before, "messages.jsonl"), `${JSON.stringify({ id: 1, from: "user", to: ["api"], text: "Un vieux message", project: "boutique", ts: new Date().toISOString() })}\n`);
  put(b.settings, { model: "opus", permissions: { allow: ["Read"], additionalDirectories: ["D:/perso"] }, hooks: { SessionStart: [{ hooks: [wait] }], Stop: [{ hooks: [mine] }, { hooks: [wait] }], UserPromptSubmit: [{ hooks: [{ ...wait, args: [oldHook, "prompt"] }] }] } });
  const server = { type: "stdio", command: "node", args: [slashes(path.join(old, "src", "server.js"))] };
  put(b.config, { projects: Object.fromEntries(folders.map((d) => [slashes(d), { mcpServers: { bridge: server, autre: { command: "x" } } }])) });
  if (WIN) reg("add", RUN, "/v", `${KEY}Avant`, "/t", "REG_SZ", "/d", "ancienne commande", "/f");

  const said = b.drah("start"), hooks = () => get(b.settings).hooks, servers = () => folders.map((d) => get(b.config).projects[slashes(d)].mcpServers);
  assert.equal(await b.answers(), version);
  assert.match(said, /npm uninstall -g agent-bridge/);
  assert.match(b.drah("log"), /Un vieux message/);
  assert.ok(!fs.existsSync(path.join(b.home, ".drah-work")), "les données restent où elles étaient");
  assert.deepEqual(hooks().Stop.flatMap((g) => g.hooks.map((h) => h.args?.[0] ?? h.command)), [mine.command, HOOK], "le hook de l'utilisateur est gardé, le nôtre remplacé");
  assert.deepEqual([hooks().SessionStart, hooks().UserPromptSubmit].map((g) => g.flatMap((x) => x.hooks).map((h) => h.args.join(" "))), [[`${HOOK} wait`], [`${HOOK} prompt`]]);
  assert.deepEqual([get(b.settings).model, get(b.settings).permissions.allow, get(b.settings).permissions.additionalDirectories], ["opus", ["Read"], ["D:/perso", slashes(path.join(before, "attachments"))]]);
  assert.match(fs.readFileSync(`${b.settings}.before-drah-work`, "utf8"), /agent-bridge/, "l'original est gardé");
  for (const s of servers()) assert.deepEqual([Object.keys(s).sort(), s.drah.args], [["autre", "drah"], [SERVER]]);
  if (WIN) { assert.notEqual(reg("query", RUN, "/v", `${KEY}Avant`).status, 0); assert.match(reg("query", RUN, "/v", KEY).stdout, /drah\.js" start/); }

  // 3. Relancer ne refait rien ; si l'ancienne version reprend la place, elle est de nouveau remplacée.
  const calls = () => fs.readFileSync(path.join(b.home, "appels.txt"), "utf8").trim().split("\n").length, n = calls(), at = fs.statSync(b.settings).mtimeMs;
  assert.doesNotMatch(b.drah("start"), /Installation|agent-bridge/);
  assert.deepEqual([calls(), fs.statSync(b.settings).mtimeMs], [n, at]);
  const s = get(b.settings); s.hooks.Stop.push({ hooks: [wait] }); put(b.settings, s);
  b.drah("start");
  assert.equal(hooks().Stop.flatMap((g) => g.hooks).length, 2);
  assert.match(b.drah("doctor"), /2 sur 2/);

  // 4. Désinstallation : plus rien de nous chez Claude Code ni dans Windows, tout le reste est intact, les conversations aussi.
  b.drah("uninstall");
  assert.equal(await b.answers(), null);
  assert.deepEqual([hooks(), get(b.settings).permissions], [{ Stop: [{ hooks: [mine] }] }, { allow: ["Read"], additionalDirectories: ["D:/perso"] }]);
  for (const x of servers()) assert.deepEqual(Object.keys(x), ["autre"]);
  if (WIN) assert.notEqual(reg("query", RUN, "/v", KEY).status, 0);
  assert.match(b.drah("log"), /Un vieux message/);
} finally {
  if (WIN) for (const k of [KEY, `${KEY}Avant`]) reg("delete", RUN, "/v", k, "/f");
  for (const n of [1, 2]) try { process.kill(Number(fs.readFileSync(path.join(tmp, `ordi-${n}`, n === 1 ? ".drah-work" : ".agent-bridge", "daemon.pid"), "utf8"))); } catch { /* déjà arrêté */ }
}
await new Promise((r) => setTimeout(r, 500));
try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* dossier encore verrouillé */ }
console.log("✓ installation OK");
