// Faux Codex CLI : rejoue un flux `exec --json` et note ce qu'il a reçu.
import fs from "node:fs";
let prompt = "";
process.stdin.on("data", (d) => (prompt += d));
process.stdin.on("end", () => {
  fs.appendFileSync(process.env.FAKE_OUT, JSON.stringify({ args: process.argv.slice(2), prompt }) + "\n");
  const out = (o) => console.log(JSON.stringify(o));
  out({ type: "thread.started", thread_id: "codex-thread-1" });
  out({ type: "turn.started" });
  out({ type: "item.started", item: { id: "i1", type: "command_execution", command: "npm test", aggregated_output: "", status: "in_progress" } });
  out({ type: "item.completed", item: { id: "i1", type: "command_execution", command: "npm test", aggregated_output: "ok", exit_code: 0, status: "completed" } });
  out({ type: "item.started", item: { id: "i2", type: "mcp_tool_call", server: "drah", tool: "drah_send", arguments: { to: "all" }, status: "in_progress" } });
  out({ type: "item.completed", item: { id: "i2", type: "mcp_tool_call", server: "drah", tool: "drah_send", arguments: { to: "all" }, result: { content: [{ type: "text", text: "envoyé" }] }, status: "completed" } });
  out({ type: "item.completed", item: { id: "i3", type: "agent_message", text: "Terminé côté Codex." } });
  const n = process.argv.includes("resume") ? 2 : 1; // le vrai donne le cumul du fil, reprises comprises
  out({ type: "turn.completed", usage: { input_tokens: 1000 * n, cached_input_tokens: 700 * n, output_tokens: 40 * n } });
});
