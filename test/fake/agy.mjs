// Faux Antigravity CLI : rejoue un flux stream-json réaliste et note ce qu'il a reçu.
import fs from "node:fs";
import { spawn } from "node:child_process";
const args = process.argv.slice(2), arg = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
if (args[0] === "--version") { console.log(`agy ${process.env.FAKE_AGY_VERSION || "1.6.4"}`); process.exit(0); }
if (args[0] === "models") { console.log("Fetching available models...\ngemini-4-neon-high\tGemini Neon (High)\ngemini-4-neon-low\tGemini Neon (Low)\ngemini-pro-orchestrator\tOrchestrator (Carbon)\n"); process.exit(0); }
if (args[0] === "usage") { // comme la vraie : ouvre les serveurs MCP configurés, répond, puis tarde à sortir
  const mcp = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: "ignore", windowsHide: true });
  fs.appendFileSync(process.env.FAKE_OUT, JSON.stringify({ bin: "agy", args, cwd: process.cwd(), pids: [process.pid, mcp.pid] }) + "\n");
  if (process.env.FAKE_AGY_USAGE === "clé d'API") { console.error("Error: usage is not available with an API key."); mcp.kill(); process.exit(1); }
  const at = new Date(Date.now() + 36e5).toISOString(), bucket = (id, window, o) => ({ id, name: id, window, reset_time: at, ...o });
  const json = JSON.stringify({ status: "SUCCESS", command: { name: "usage", data: { groups: [
    { name: "Gemini 4 Argon", buckets: [bucket("gemini-argon-wtu-weekly", "weekly", { remaining_fraction: 0.2, disabled: true })] },
    { name: "Gemini Models", buckets: [bucket("gemini-weekly", "weekly", { remaining_fraction: 0.92 }), bucket("gemini-5h", "5h", { remaining_fraction: 0.95 })] },
    { name: "Claude and GPT models", buckets: [bucket("3p-weekly", "weekly", { remaining_fraction: 0.6 }), bucket("3p-5h", "5h", {})] }] } } }, null, 2);
  process.stdout.write(json.slice(0, 200)); // en deux fois : la lecture attend que tout soit là
  setTimeout(() => process.stdout.write(json.slice(200)), 100);
  setTimeout(() => process.exit(0), 20_000);
} else {
let raw = "";
process.stdin.on("data", (d) => (raw += d));
process.stdin.on("end", () => {
  const msg = JSON.parse(raw.trim()), prompt = msg.message.content;
  fs.appendFileSync(process.env.FAKE_OUT, JSON.stringify({ bin: "agy", args, event: msg.event, prompt, settings: JSON.parse(fs.readFileSync(arg("--settings"), "utf8")) }) + "\n");
  const id = arg("--conversation") || "agy-conv-1", out = (o) => console.log(JSON.stringify(o));
  const step = (step_index, state, step_type, more = {}) => out({ event: "step_update", step_update: { conversation_id: id, step_index, state, step_type, ...more } });
  const result = (o) => out({ event: "result", result: { conversation_id: id, status: "SUCCESS", response: "", duration_seconds: 1.5, num_turns: 1, usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 }, ...o } });
  if (arg("--conversation") === "perdue") { console.error('Error: conversation "perdue" not found'); process.exit(1); }
  if (prompt.includes("[déconnecté]")) { console.error("Error: authentication required. Run `agy login`."); process.exit(1); }
  out({ event: "init", conversation_id: id, init: { cwd: process.cwd(), tools: ["run_command"], permission_mode: "auto", ...(arg("--model") ? { model: arg("--model") } : {}) } });
  if (prompt.includes("[quota]")) { result({ status: "ERROR", error: "You have exhausted your quota on this model. Your quota will reset after 2h30m0s." }); process.exitCode = 3; return; }
  step(0, "DONE", "user_input");
  step(1, "DONE", "agent_response", { text_delta: "Je regarde." });
  step(2, "ACTIVE", "tool", { tool_name: "read_file", tool_info: { name: "read_file", parameters: { Path: "/p/src/panier.ts" } } });
  step(2, "DONE", "tool", { tool_name: "read_file", tool_info: { name: "read_file", parameters: { Path: "/p/src/panier.ts" }, output: "export {}" } });
  step(3, "DONE", "tool", { tool_name: "run_command", tool_info: { name: "run_command", parameters: { CommandLine: "npm test" }, error: { type: "PERMISSION", message: "denied" } } });
  step(4, "DONE", "tool", { tool_name: "call_mcp_tool", tool_info: { name: "call_mcp_tool", parameters: { ServerName: "drah", ToolName: "drah_task", Arguments: '{"action":"list"}' }, output: "rien" } });
  step(5, "DONE", "tool", { tool_name: "mcp_drah_drah_note", tool_info: { name: "mcp_drah_drah_note", parameters: { action: "get", key: "contrat" }, output: "…" } });
  step(6, "ACTIVE", "agent_response", { text_delta: "Le panier " });
  setTimeout(() => { // assez long pour qu'on lise la réponse pendant qu'elle s'écrit
    step(6, "DONE", "agent_response", { text_delta: "est corrigé.\n", usage: { input_tokens: 278, output_tokens: 4, cache_read_tokens: 30214 } });
    step(7, "DONE", "checkpoint");
    result({ response: "Je regarde.Le panier est corrigé.\n" });
  }, prompt.includes("[lentement]") ? 1500 : 300);
});
}
