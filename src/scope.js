// Le serveur MCP « bridge » n'est déclaré que dans les dossiers membres d'un projet (scope local de Claude Code) :
// les autres sessions ne paient ni ses instructions ni ses schémas d'outils.
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "server.js").replace(/\\/g, "/");
const isWin = process.platform === "win32";
const quote = (a) => (isWin ? (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '""')}"` : a) : `'${a.replace(/'/g, "'\\''")}'`);
const claude = (args, cwd) => spawnSync("claude", args.map(quote), { shell: true, encoding: "utf8", cwd, timeout: 20_000 });
// Tests : ne jamais toucher au ~/.claude.json réel.
const off = () => process.env.BRIDGE_NO_SCOPE === "1";

export function enable(cwd) {
  if (off()) return true;
  claude(["mcp", "remove", "bridge", "-s", "local"], cwd);
  return claude(["mcp", "add", "-s", "local", "bridge", "--", "node", SERVER], cwd).status === 0;
}

export function disable(cwd) {
  if (off()) return;
  claude(["mcp", "remove", "bridge", "-s", "local"], cwd);
}
