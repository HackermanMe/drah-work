// Faux Claude Code : note ses arguments et l'activation des agent teams, puis attend la fin de stdin.
import fs from "node:fs";
fs.appendFileSync(process.env.FAKE_OUT, JSON.stringify({ args: process.argv.slice(2), prompt: "", teams: process.env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS || null }) + "\n");
process.stdin.resume();
process.stdin.on("end", () => process.exit(0));
