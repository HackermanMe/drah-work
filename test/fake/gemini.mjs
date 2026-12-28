// Faux Gemini CLI : rejoue un flux stream-json réaliste et note ce qu'il a reçu.
import fs from "node:fs";
if (process.argv.includes("--list-models")) { console.log("Available Gemini Models:\n\nauto (Auto)\n  Description:   Let Gemini CLI decide\n\ngemini-3.5-flash (gemini-3.5-flash)\n  Context limit: 1 048 576 input tokens\n"); process.exit(); }
let prompt = "";
process.stdin.on("data", (d) => (prompt += d));
process.stdin.on("end", () => {
  fs.appendFileSync(process.env.FAKE_OUT, JSON.stringify({ args: process.argv.slice(2), prompt }) + "\n");
  if (process.env.FAKE_FAIL) { console.error("This client is no longer supported"); process.exit(1); }
  const out = (o) => console.log(JSON.stringify({ timestamp: "2026-01-01T00:00:00Z", ...o }));
  out({ type: "init", session_id: "gem-session-1", model: "gemini-2.5-pro" });
  out({ type: "message", role: "user", content: prompt });
  out({ type: "message", role: "assistant", content: "Je regarde le fichier.", delta: true });
  out({ type: "tool_use", tool_name: "read_file", tool_id: "t1", parameters: { absolute_path: "/p/src/api.ts" } });
  out({ type: "tool_result", tool_id: "t1", status: "success", output: "export const x = 1" });
  out({ type: "tool_use", tool_name: "mcp_drah_drah_task", tool_id: "t2", parameters: { action: "list" } });
  out({ type: "tool_result", tool_id: "t2", status: "error", error: { type: "X", message: "boum" } });
  out({ type: "message", role: "assistant", content: "Tout ", delta: true });
  out({ type: "message", role: "assistant", content: "est prêt.", delta: true });
  out({ type: "result", status: "success", stats: { total_tokens: 1100, input_tokens: 1000, output_tokens: 100, cached: 600, input: 400, duration_ms: 1200 } });
});
