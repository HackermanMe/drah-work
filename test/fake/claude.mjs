// Faux Claude Code : note ses arguments, l'activation des agent teams et ce qu'il reçoit, puis répond à chaque message.
// FAKE_LIMIT désigne un fichier : tant qu'il existe, l'abonnement est épuisé jusqu'à l'heure (en secondes) qu'il contient.
import fs from "node:fs";
import readline from "node:readline";
const note = (o) => fs.appendFileSync(process.env.FAKE_OUT, JSON.stringify(o) + "\n"), out = (o) => console.log(JSON.stringify(o)), args = process.argv.slice(2);
if (!args.includes("--no-session-persistence")) note({ args, prompt: "", teams: process.env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS || null, key: process.env.ANTHROPIC_BASE_URL || null, bundled: process.env.CLAUDE_CODE_DISABLE_BUNDLED_SKILLS || null, shell: process.env.CLAUDE_CODE_USE_POWERSHELL_TOOL || null });
const id = args[Math.max(args.indexOf("--session-id"), args.indexOf("--resume")) + 1], limit = process.env.FAKE_LIMIT;
const windows = (used, until) => ({ five_hour: { utilization: used, resetsAt: until, status: used < 1 ? "allowed" : "rejected" }, seven_day: { utilization: 0.22, resetsAt: until + 90_000, status: "allowed" } });
readline.createInterface({ input: process.stdin }).on("line", (l) => {
  const e = JSON.parse(l);
  // La vraie liste a plus de champs ; « opus » est ici remplacé par le modèle d'un autre fournisseur.
  if (e.request?.subtype === "initialize") return out({ type: "control_response", response: { subtype: "success", request_id: e.request_id, response: { models: [{ value: "default", resolvedModel: "glm-5", displayName: "Default (recommended)" },
    { value: "opus", resolvedModel: process.env.ANTHROPIC_DEFAULT_OPUS_MODEL || "claude-opus-5-6", displayName: process.env.ANTHROPIC_DEFAULT_OPUS_MODEL || "Opus 5.6", description: "For complex work" }, { value: "claude-opus-5-5", resolvedModel: "claude-opus-5-5", displayName: "Opus 5.5", overflow: true, supportsEffort: true, supportedEffortLevels: ["low", "high", "max"] }] } } });
  if (e.request?.subtype === "get_usage") {
    const said = process.env.FAKE_CLAUDE_USAGE;
    if (said) note({ bin: "claude", usage: true });
    return out({ type: "control_response", response: said ? { subtype: "success", request_id: e.request_id, response: JSON.parse(said) } : { subtype: "error", request_id: e.request_id, error: "unknown" } });
  }
  if (e.type !== "user") return;
  note({ bin: "claude", session: id, prompt: e.message.content[0].text });
  if (!limit) return;
  out({ type: "system", subtype: "init", session_id: id, model: "claude-sonnet-5-6" });
  const until = fs.existsSync(limit) ? Number(fs.readFileSync(limit, "utf8")) : 0;
  out({ type: "rate_limit_event", rate_limit_info: { status: until ? "rejected" : "allowed", resetsAt: until || 1_900_000_000, rateLimitType: "five_hour", unifiedWindows: windows(until ? 1 : 0.38, until || 1_900_000_000) } });
  if (until) out({ type: "result", subtype: "success", is_error: true, result: "You've hit your session limit · resets 3:45pm", total_cost_usd: 0 });
  else out({ type: "result", subtype: "success", is_error: false, result: "Fait par Claude.", total_cost_usd: 0.01 });
}).on("close", () => process.exit(0));
