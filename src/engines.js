// Moteurs non-Claude (Gemini CLI, Codex CLI) : un processus par tour, dont les événements sont
// ramenés au format de Claude Code pour que le runtime les traite comme ceux d'un agent Claude.
import fs from "node:fs";
import path from "node:path";

export const ENGINES = [
  { id: "claude", label: "Claude Code" },
  { id: "gemini", label: "Gemini CLI" },
  { id: "codex", label: "Codex CLI" },
];

export const ENGINE_MODELS = {
  gemini: [{ id: "", label: "Modèle par défaut" }, { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" }, { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" }],
  codex: [{ id: "", label: "Modèle par défaut" }],
};

const SCRIPTS = { gemini: ["gemini", "node_modules/@google/gemini-cli/bundle/gemini.js"], codex: ["codex", "node_modules/@openai/codex/bin/codex.js"] };

// Sous Windows, les CLI npm sont des .cmd : on lance leur script avec node, ce qui évite le shell et ses guillemets.
export function resolveBin(engine) {
  const [bin, rel] = SCRIPTS[engine];
  const override = process.env[`BRIDGE_${engine.toUpperCase()}_BIN`];
  if (override) return { cmd: process.execPath, pre: [override] };
  if (process.platform !== "win32") return { cmd: bin, pre: [] };
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    const script = path.join(dir, rel);
    if (dir && fs.existsSync(path.join(dir, `${bin}.cmd`)) && fs.existsSync(script)) return { cmd: process.execPath, pre: [script] };
  }
  return { cmd: `${bin}.cmd`, pre: [], shell: true };
}

const toml = (o) => `{${Object.entries(o).map(([k, v]) => `${k}=${JSON.stringify(String(v))}`).join(",")}}`;

// Fichiers de consignes lus par les moteurs : Codex lit AGENTS.md puis, à défaut, CLAUDE.md ; Gemini lit les trois.
const CONTEXT_FILES = ["GEMINI.md", "AGENTS.md", "CLAUDE.md"];

// Gemini lit le serveur MCP et les fichiers de consignes dans .gemini/settings.json du dossier de l'agent ; « trust » évite les demandes d'autorisation.
function writeGeminiConfig(cwd, server, env) {
  const file = path.join(cwd, ".gemini", "settings.json");
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* absent ou illisible */ }
  const next = { ...cfg, mcpServers: { ...cfg.mcpServers, bridge: { command: process.execPath, args: [server], env, trust: true } }, context: { ...cfg.context, fileName: CONTEXT_FILES } };
  if (JSON.stringify(next) === JSON.stringify(cfg)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(next, null, 2));
}

// Les moteurs sans canal d'autorisation ne peuvent pas demander : le mode choisi fixe ce qu'ils ont le droit de faire.
const GEMINI_APPROVAL = { bypassPermissions: "yolo", auto: "yolo", plan: "plan", acceptEdits: "auto_edit", default: "default" };
const CODEX_SANDBOX = { bypassPermissions: "danger-full-access", plan: "read-only", default: "read-only", acceptEdits: "workspace-write", auto: "workspace-write" };

// Commande d'un tour. Le prompt passe par stdin : pas de limite de longueur ni de guillemets à échapper.
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;

export function turnCommand(engine, { cwd, server, env, model, mode, resume, files = [] }) {
  const { cmd, pre, shell } = resolveBin(engine);
  let args;
  if (engine === "gemini") {
    writeGeminiConfig(cwd, server, env);
    args = [...pre, "-o", "stream-json", "--skip-trust", "--approval-mode", GEMINI_APPROVAL[mode] || "auto_edit",
      ...(model ? ["-m", model] : []), ...(resume ? ["--resume", "latest"] : [])];
  } else {
    const c = (k, v) => ["-c", `${k}=${v}`];
    args = [...pre, "exec", ...(resume ? ["resume", resume] : []), "--json", "--skip-git-repo-check",
      ...c("mcp_servers.bridge.command", JSON.stringify(process.execPath)),
      ...c("mcp_servers.bridge.args", JSON.stringify([server])),
      ...c("mcp_servers.bridge.env", toml(env)),
      ...c("mcp_servers.bridge.default_tools_approval_mode", '"approve"'),
      ...c("project_doc_fallback_filenames", JSON.stringify(["CLAUDE.md"])),
      ...c("sandbox_mode", JSON.stringify(CODEX_SANDBOX[mode] || "workspace-write")), ...c("approval_policy", '"never"'),
      ...(model ? ["-m", model] : []),
      // Images jointes : vues par le modèle. Forme « --image=… » : « -i » prend plusieurs valeurs et avalerait le « - » final.
      ...files.filter((f) => IMAGE.test(f) && fs.existsSync(f)).map((f) => `--image=${f}`), "-"];
  }
  return { cmd, args, shell };
}

// Commande du relecteur : lecture seule, sans les outils d'équipe ni les hooks. `model` est un modèle Claude, « codex » ou « gemini ».
export function reviewCommand(model, { dirs = [], schema }) {
  const fake = process.env.BRIDGE_REVIEW_BIN; // tests : faux relecteur
  if (model === "gemini") { const { cmd, pre, shell } = resolveBin("gemini"); return { engine: "gemini", cmd, shell, args: [...pre, "-o", "stream-json", "--skip-trust", "--approval-mode", "plan", ...(dirs.length ? ["--include-directories", dirs.join(",")] : [])] }; }
  if (model === "codex") { const { cmd, pre, shell } = resolveBin("codex"); return { engine: "codex", cmd, shell, args: [...pre, "exec", "--json", "--ephemeral", "--skip-git-repo-check", "-c", 'sandbox_mode="read-only"', "-c", 'approval_policy="never"', "-"] }; }
  const args = ["-p", "--output-format", "json", "--strict-mcp-config", "--setting-sources", "project,local", "--settings", '{"disableAllHooks":true}', "--no-session-persistence",
    "--tools", "Read,Grep,Glob", "--json-schema", JSON.stringify(schema), "--max-budget-usd", "2", ...(model ? ["--model", model] : []), ...(dirs.length ? ["--add-dir", ...dirs] : [])];
  return { engine: "claude", cmd: fake ? process.execPath : "claude", args: fake ? [fake, ...args] : args };
}

const GEMINI_TOOLS = { read_file: "Read", read_many_files: "Read", write_file: "Write", replace: "Edit", run_shell_command: "Bash",
  search_file_content: "Grep", grep_search: "Grep", glob: "Glob", list_directory: "Glob", web_fetch: "WebFetch",
  google_web_search: "WebSearch", write_todos: "TodoWrite" };

// Nom d'outil MCP du bridge, quelle que soit la façon dont le moteur le préfixe.
const toolName = (n) => GEMINI_TOOLS[n] || String(n).replace(/^mcp_{1,2}bridge_{1,2}/, "mcp__bridge__");
const text = (t) => ({ type: "assistant", message: { content: [{ type: "text", text: t }] } });
const use = (id, name, input) => ({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
const done = (id, content, bad) => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error: !!bad }] } });

// Un parseur par tour : chaque ligne JSON du moteur devient zéro, un ou plusieurs événements au format Claude Code.
export function createParser(engine) {
  const st = { buf: "", seen: new Set(), last: "" };
  const flush = (out) => { if (st.buf.trim()) { out.push(text(st.buf)); st.last = st.buf; } st.buf = ""; };

  if (engine === "gemini") {
    return (e) => {
      const out = [];
      if (e.type === "init") out.push({ type: "system", subtype: "init", session_id: e.session_id, model: e.model });
      else if (e.type === "message" && e.role === "assistant") st.buf += e.content || "";
      else if (e.type === "tool_use") { flush(out); st.last = ""; out.push(use(e.tool_id, toolName(e.tool_name), { ...e.parameters, file_path: e.parameters?.file_path || e.parameters?.absolute_path })); }
      else if (e.type === "tool_result") out.push(done(e.tool_id, e.output ?? e.error?.message ?? "", e.status === "error"));
      else if (e.type === "result") {
        flush(out);
        out.push({ type: "result", is_error: e.status === "error", result: e.status === "error" ? e.error?.message || "Échec du tour" : st.last, duration_ms: e.stats?.duration_ms, total_cost_usd: 0 });
      }
      return out;
    };
  }

  return (e) => {
    const out = [];
    const it = e.item;
    if (e.type === "thread.started") out.push({ type: "system", subtype: "init", session_id: e.thread_id });
    else if (e.type === "item.completed" && it?.type === "agent_message") { st.last = it.text || ""; out.push(text(st.last)); }
    else if (e.type === "item.completed" && it?.type === "reasoning") out.push({ type: "assistant", message: { content: [{ type: "thinking" }] } });
    else if ((e.type === "item.started" || e.type === "item.completed") && ["command_execution", "mcp_tool_call", "file_change", "web_search"].includes(it?.type)) {
      const name = it.type === "command_execution" ? "Bash" : it.type === "web_search" ? "WebSearch" : it.type === "file_change" ? "Edit" : `mcp__${it.server}__${it.tool}`;
      const input = it.type === "command_execution" ? { command: it.command } : it.type === "web_search" ? { query: it.query } : it.type === "file_change" ? { file_path: it.changes?.[0]?.path } : it.arguments || {};
      if (!st.seen.has(it.id)) { st.seen.add(it.id); out.push(use(it.id, name, input)); }
      if (e.type === "item.completed") {
        const body = it.type === "command_execution" ? it.aggregated_output : it.type === "mcp_tool_call" ? [].concat(it.result?.content || it.error?.message || "").map((c) => c.text ?? c).join("\n") : "";
        out.push(done(it.id, body || "", it.status === "failed" || (it.exit_code != null && it.exit_code !== 0)));
      }
    } else if (e.type === "turn.completed") out.push({ type: "result", is_error: false, result: st.last, total_cost_usd: 0 });
    else if (e.type === "turn.failed") out.push({ type: "result", is_error: true, result: e.error?.message || "Échec du tour" });
    return out;
  };
}
