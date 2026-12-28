// Le serveur MCP « drah » n'est déclaré que dans les dossiers membres d'un projet (scope local de Claude Code) :
// les autres sessions ne paient ni ses instructions ni ses schémas d'outils.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { CLAUDE_JSON, isCopy, samePath } from "./home.js";

export const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "server.js").replace(/\\/g, "/");
const isWin = process.platform === "win32";
export const quote = (a) => (isWin ? (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a) : `'${a.replace(/'/g, "'\\''")}'`);
export const claude = (args, opts = {}) => spawnSync("claude", args.map(quote), { shell: true, encoding: "utf8", timeout: 20_000, windowsHide: true, ...opts });
// Tests : ne jamais toucher à la vraie configuration de Claude Code.
export const off = () => process.env.DRAH_NO_SCOPE === "1";

// Lue avant chaque changement : une commande de Claude Code prend une seconde, autant ne la lancer que si elle sert.
export const claudeConfig = () => { try { return JSON.parse(fs.readFileSync(CLAUDE_JSON, "utf8")); } catch { return {}; } };
const declared = (cwd, config = claudeConfig()) => Object.entries(config.projects || {}).find(([d]) => samePath(d, cwd))?.[1].mcpServers || {};
const remove = (name, cwd) => claude(["mcp", "remove", name, "-s", "local"], { cwd });
// « bridge » : nom de ce serveur avant la version 5. Une déclaration du même nom vers autre chose n'est pas à nous.
const ours = (server) => /\/src\/server\.js$/.test(String(server?.args?.at(-1)).replace(/\\/g, "/"));

export const linked = (cwd, config) => { const d = declared(cwd, config); return !ours(d.bridge) && d.drah?.args?.at(-1) === SERVER; };

export function enable(cwd) {
  if (off() || isCopy(cwd) || linked(cwd)) return true; // une copie git n'a que son agent, qui reçoit notre serveur à son lancement
  const now = declared(cwd);
  if (ours(now.bridge)) remove("bridge", cwd);
  if (now.drah) remove("drah", cwd);
  return claude(["mcp", "add", "-s", "local", "drah", "--", "node", SERVER], { cwd }).status === 0;
}

export function disable(cwd) {
  if (off() || isCopy(cwd)) return;
  const now = declared(cwd);
  if (ours(now.bridge)) remove("bridge", cwd);
  if (now.drah) remove("drah", cwd);
}
