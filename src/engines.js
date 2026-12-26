// Outils non-Claude (Codex, Antigravity, Gemini CLI) : un processus par tour, dont les événements sont
// ramenés au format de Claude Code pour que le runtime les traite comme ceux d'un agent Claude.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { tr } from "./i18n.js";

const WIN = process.platform === "win32";

// Chaque agent utilise l'abonnement déjà connecté dans son outil : Drah Work ne voit ni clé ni mot de passe.
// name : l'abonnement, comme on l'appelle ; label : l'outil qui s'en sert ; plan : le compte qu'il faut ; install et login : à taper dans un terminal.
export const ENGINES = [
  { id: "claude", name: "Claude", bin: "claude", label: "Claude Code", get plan() { return tr("a Claude Pro or Max plan"); }, login: "claude",
    install: WIN ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash" },
  { id: "codex", name: "ChatGPT", bin: "codex", label: "Codex", get plan() { return tr("a ChatGPT plan"); }, install: "npm install -g @openai/codex", login: "codex login",
    ...(WIN ? { get note() { return tr("Slow on Windows: it rebuilds folder permissions before every command."); } } : {}) },
  { id: "antigravity", name: "Gemini", bin: "agy", label: "Antigravity", get plan() { return tr("a Google account, even a free one"); }, login: "agy login",
    install: WIN ? "irm https://antigravity.google/cli/install.ps1 | iex" : "curl -fsSL https://antigravity.google/cli/install.sh | bash" },
  { id: "gemini", get name() { return tr("Gemini for business"); }, bin: "gemini", label: "Gemini CLI", get plan() { return tr("a Google business account or a Gemini key"); }, install: "npm install -g @google/gemini-cli", login: "gemini",
    get note() { return tr("Google stopped accepting personal accounts here in June 2026: for those, take Gemini with Antigravity."); } },
];
export const engineOf = (id) => ENGINES.find((e) => e.id === id) || ENGINES[0];

const DEFAULT = { id: "", label: "Default model" };
export const ENGINE_MODELS = {
  codex: [DEFAULT],
  antigravity: [DEFAULT, { id: "gemini-4-neon-high", label: "Gemini Neon", hint: "The strongest, with AI Pro or Ultra." }, { id: "gemini-4-carbon-high", label: "Gemini Carbon", hint: "With AI Pro or Ultra." },
    { id: "gemini-helium-high", label: "Gemini Helium" }, { id: "gemini-4-hydrogen-medium", label: "Gemini Hydrogen" }, { id: "gemini-3.8-flash-medium", label: "Gemini 3.8 Flash", hint: "Fast and cheap." }],
  gemini: [DEFAULT, { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" }, { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" }],
};

const SCRIPTS = { gemini: "node_modules/@google/gemini-cli/bundle/gemini.js", codex: "node_modules/@openai/codex/bin/codex.js" };
const inPath = (test) => (process.env.PATH || "").split(path.delimiter).find((d) => d && test(d));

// Sous Windows, les CLI npm sont des .cmd : on lance leur script avec node, ce qui évite le shell et ses guillemets.
export function resolveBin(engine) {
  const { bin } = engineOf(engine), override = process.env[`DRAH_${engine.toUpperCase()}_BIN`];
  if (override) return { cmd: process.execPath, pre: [override], found: true };
  if (SCRIPTS[engine] && WIN) {
    const dir = inPath((d) => fs.existsSync(path.join(d, `${bin}.cmd`)) && fs.existsSync(path.join(d, SCRIPTS[engine])));
    if (dir) return { cmd: process.execPath, pre: [path.join(dir, SCRIPTS[engine])], found: true };
    return { cmd: `${bin}.cmd`, pre: [], shell: true, found: !!inPath((d) => fs.existsSync(path.join(d, `${bin}.cmd`))) };
  }
  // Dossiers d'installation habituels : l'outil peut avoir été installé après le démarrage du moteur, donc absent de son PATH.
  const exe = WIN ? `${bin}.exe` : bin, home = path.join(os.homedir(), ".local", "bin"), usual = engine === "antigravity" && WIN ? path.join(process.env.LOCALAPPDATA || "", "agy", "bin") : home;
  const dir = inPath((d) => fs.existsSync(path.join(d, exe))) || [usual].find((d) => fs.existsSync(path.join(d, exe)));
  return { cmd: dir ? path.join(dir, exe) : bin, pre: [], found: !!dir || (engine === "claude" && WIN && !!inPath((d) => fs.existsSync(path.join(d, `${bin}.cmd`)))) };
}
export const installed = (engine) => resolveBin(engine).found;

// Avant la 1.6, un agy qui démarre pouvait reprendre les conversations en cours des autres et vider le quota : on refuse de le lancer.
const AGY_MIN = [1, 6];
let agy = null;
export function checkAgy({ cmd, pre }) {
  const file = pre[0] || cmd;
  let at = 0; try { at = fs.statSync(file).mtimeMs; } catch { /* lancement impossible : l'erreur viendra de spawn */ }
  if (agy?.key !== `${file}:${at}`) {
    let v = null; try { v = /(\d+)\.(\d+)(?:\.\d+)?/.exec(execFileSync(cmd, [...pre, "--version"], { encoding: "utf8", timeout: 15_000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] })); } catch { /* idem */ }
    agy = { key: `${file}:${at}`, v };
  }
  const v = agy.v;
  if (v && (Number(v[1]) - AGY_MIN[0] || Number(v[2]) - AGY_MIN[1]) < 0) throw new Error(tr("Antigravity {0} is too old: it can restart your other conversations and drain your quota. Update it with “agy update”.", v[0]));
}

const toml = (o) => `{${Object.entries(o).map(([k, v]) => `${k}=${JSON.stringify(String(v))}`).join(",")}}`;

// Fichiers de consignes lus par les outils : Codex lit AGENTS.md puis, à défaut, CLAUDE.md ; Gemini lit les trois.
const CONTEXT_FILES = ["GEMINI.md", "AGENTS.md", "CLAUDE.md"];

// Réglages du projet que ces outils lisent dans le dossier : on n'y touche que notre entrée. Leurs fichiers acceptent les commentaires, JSON.parse non.
function patchConfig(cwd, rel, change) {
  const file = path.join(cwd, rel);
  let raw = "", cfg = {}, plain = true;
  try { raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""); } catch { /* absent */ }
  if (raw.trim()) {
    try { cfg = JSON.parse(raw); } catch {
      const outside = (re) => (s) => s.replace(new RegExp(`("(?:\\\\.|[^"\\\\])*")|${re}`, "g"), (_, str) => str || ""); // jamais dans une chaîne
      try { cfg = JSON.parse(outside(",(?=\\s*[}\\]])")(outside("//[^\\n]*|/\\*[\\s\\S]*?\\*/")(raw))); plain = false; } catch { throw new Error(tr("{0} can't be read: fix it so this agent can work.", rel)); }
    }
  }
  const next = change(cfg);
  if (JSON.stringify(next) === JSON.stringify(cfg)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!plain) fs.copyFileSync(file, `${file}.bak`); // la réécriture perd les commentaires
  fs.writeFileSync(file, JSON.stringify(next, null, 2));
  if (!raw) hide(cwd, rel);
}

// Les serveurs MCP de l'utilisateur, sans le nôtre (« bridge » avant la version 5).
const others = ({ mcpServers: { drah, bridge, ...rest } = {} }) => rest;

// Désinstallation : retire notre serveur des réglages de projet de Gemini et d'Antigravity.
export function unlink(cwd) {
  for (const rel of [path.join(".gemini", "settings.json"), path.join(".agents", "mcp_config.json")]) {
    try { if (fs.existsSync(path.join(cwd, rel))) patchConfig(cwd, rel, (c) => (c.mcpServers?.drah || c.mcpServers?.bridge ? { ...c, mcpServers: others(c) } : c)); } catch { /* illisible : laissé tel quel */ }
  }
}

// Un fichier créé ici ne vaut que sur cette machine : il ne doit ni être proposé au commit, ni apparaître dans une relecture.
function hide(cwd, rel) {
  const r = spawnSync("git", ["rev-parse", "--git-path", "info/exclude", "--show-prefix"], { cwd, encoding: "utf8", timeout: 10_000, windowsHide: true });
  if (r.status !== 0) return; // hors dépôt
  const [out, prefix = ""] = r.stdout.split(/\r?\n/), file = path.resolve(cwd, out), line = `/${prefix}${rel.replace(/\\/g, "/")}`;
  try {
    const cur = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
    if (cur.split(/\r?\n/).includes(line)) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${cur && !cur.endsWith("\n") ? "\n" : ""}${line}\n`);
  } catch { /* dépôt en lecture seule : sans conséquence */ }
}

// Les outils sans canal d'autorisation ne peuvent pas demander : le mode choisi fixe ce qu'ils ont le droit de faire.
const GEMINI_APPROVAL = { bypassPermissions: "yolo", auto: "yolo", plan: "plan", acceptEdits: "auto_edit", default: "default" };
const CODEX_SANDBOX = { bypassPermissions: "danger-full-access", plan: "read-only", default: "read-only", acceptEdits: "workspace-write", auto: "workspace-write" };
const AGY_MODE = { plan: "plan", acceptEdits: "accept-edits", auto: "auto", default: "" };

// Outils d'équipe donnés d'emblée à Antigravity ; il découvre les autres à la demande, ce qui allège chaque appel.
const EAGER = ["drah_send", "drah_ask", "drah_task", "drah_note"];
const agyInput = (prompt) => `${JSON.stringify({ event: "user", message: { content: prompt } })}\n`;

const IMAGE = /\.(png|jpe?g|gif|webp)$/i;

// Commande d'un tour. Le prompt passe par stdin (input) : pas de limite de longueur ni de guillemets à échapper.
export function turnCommand(engine, { cwd, server, env, model, mode, resume, files = [], prompt = "", dir, attachments }) {
  const bin = resolveBin(engine), { cmd, pre, shell } = bin, command = process.execPath, args = [...pre];
  let input = prompt;
  if (engine === "gemini") {
    // « trust » évite les demandes d'autorisation pour les outils d'équipe.
    patchConfig(cwd, path.join(".gemini", "settings.json"), (c) => ({ ...c, mcpServers: { ...others(c), drah: { command, args: [server], env, trust: true } }, context: { ...c.context, fileName: CONTEXT_FILES } }));
    args.push("-o", "stream-json", "--skip-trust", "--approval-mode", GEMINI_APPROVAL[mode] || "auto_edit",
      ...(model ? ["-m", model] : []), ...(resume ? ["--resume", "latest"] : []));
  } else if (engine === "antigravity") {
    checkAgy(bin);
    patchConfig(cwd, path.join(".agents", "mcp_config.json"), (c) => ({ ...c, mcpServers: { ...others(c), drah: { command, args: [server], cwd, env, tools: Object.fromEntries(EAGER.map((t) => [t, { eager: true }])) } } }));
    // Réglages valables pour ce seul lancement : ceux de l'utilisateur ne changent pas. Les règles « deny » priment sur tout le reste.
    const file = path.join(dir, `${env.DRAH_AGENT}.agy.json`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ trustedWorkspaces: [cwd], artifactReviewPolicy: "always-proceed", notifications: false, agentMode: AGY_MODE[mode] ?? "",
      permissions: { allow: ["mcp(drah/*)", `read_file(${attachments})`], ...(mode === "plan" ? { deny: ["write_file(*)", "command(*)"] } : {}) } }, null, 2));
    args.push("--input-format", "stream-json", "--output-format", "stream-json", "--settings", file,
      ...(mode === "bypassPermissions" ? ["--dangerously-skip-permissions"] : AGY_MODE[mode] ? ["--mode", AGY_MODE[mode]] : []),
      ...(model ? ["--model", model] : []), ...(resume ? ["--conversation", resume] : []));
    input = agyInput(prompt);
  } else {
    const c = (k, v) => ["-c", `${k}=${v}`];
    args.push("exec", ...(resume ? ["resume", resume] : []), "--json", "--skip-git-repo-check",
      ...c("mcp_servers.drah.command", JSON.stringify(command)),
      ...c("mcp_servers.drah.args", JSON.stringify([server])),
      ...c("mcp_servers.drah.env", toml(env)),
      ...c("mcp_servers.drah.default_tools_approval_mode", '"approve"'),
      ...c("project_doc_fallback_filenames", JSON.stringify(["CLAUDE.md"])),
      ...c("sandbox_mode", JSON.stringify(CODEX_SANDBOX[mode] || "workspace-write")), ...c("approval_policy", '"never"'),
      ...(model ? ["-m", model] : []),
      // Images jointes : vues par le modèle. Forme « --image=… » : « -i » prend plusieurs valeurs et avalerait le « - » final.
      ...files.filter((f) => IMAGE.test(f) && fs.existsSync(f)).map((f) => `--image=${f}`), "-");
  }
  return { cmd, args, shell, input };
}

// Commande du relecteur : lecture seule, sans les outils d'équipe ni les hooks. `model` est un modèle Claude ou l'identifiant d'un autre outil.
export function reviewCommand(model, { dirs = [], schema }) {
  const fake = process.env.DRAH_REVIEW_BIN; // tests : faux relecteur
  if (model === "antigravity") {
    const bin = resolveBin("antigravity");
    checkAgy(bin);
    const settings = { artifactReviewPolicy: "always-proceed", notifications: false, permissions: { deny: ["write_file(*)", "command(*)", "mcp(*)"] } };
    return { engine: "antigravity", cmd: bin.cmd, encode: agyInput, args: [...bin.pre, "--input-format", "stream-json", "--output-format", "stream-json", "--mode", "plan", "--settings", JSON.stringify(settings), ...dirs.flatMap((d) => ["--add-dir", d])] };
  }
  if (model === "gemini") { const { cmd, pre, shell } = resolveBin("gemini"); return { engine: "gemini", cmd, shell, args: [...pre, "-o", "stream-json", "--skip-trust", "--approval-mode", "plan", ...(dirs.length ? ["--include-directories", dirs.join(",")] : [])] }; }
  if (model === "codex") { const { cmd, pre, shell } = resolveBin("codex"); return { engine: "codex", cmd, shell, args: [...pre, "exec", "--json", "--ephemeral", "--skip-git-repo-check", "-c", 'sandbox_mode="read-only"', "-c", 'approval_policy="never"', "-"] }; }
  const args = ["-p", "--output-format", "json", "--strict-mcp-config", "--setting-sources", "project,local", "--settings", '{"disableAllHooks":true}', "--no-session-persistence",
    "--tools", "Read,Grep,Glob", "--json-schema", JSON.stringify(schema), "--max-budget-usd", "2", ...(model ? ["--model", model] : []), ...(dirs.length ? ["--add-dir", ...dirs] : [])];
  return { engine: "claude", cmd: fake ? process.execPath : "claude", args: fake ? [fake, ...args] : args };
}

const GOOGLE_TOOLS = { read_file: "Read", read_many_files: "Read", view_file: "Read", write_file: "Write", write_to_file: "Write", replace: "Edit", edit_file: "Edit", replace_file_content: "Edit",
  run_shell_command: "Bash", run_command: "Bash", search_file_content: "Grep", grep_search: "Grep", codebase_search: "Grep", glob: "Glob", find_by_name: "Glob", list_directory: "Glob", list_dir: "Glob",
  web_fetch: "WebFetch", read_url_content: "WebFetch", google_web_search: "WebSearch", search_web: "WebSearch", write_todos: "TodoWrite" };

// Nom de nos outils MCP, quelle que soit la façon dont chacun les préfixe.
const toolName = (n) => GOOGLE_TOOLS[n] || String(n).replace(/^mcp_{1,2}drah_{1,2}(?=drah_)/, "mcp__drah__");
const text = (t, usage) => ({ type: "assistant", message: { content: [{ type: "text", text: t }], ...(usage ? { usage } : {}) } });
const partial = (t) => ({ type: "partial", text: t }); // morceau de réponse, pour la montrer pendant qu'elle s'écrit
const use = (id, name, input) => ({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
const done = (id, content, bad) => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error: !!bad }] } });

// Un parseur par tour : chaque ligne JSON de l'outil devient zéro, un ou plusieurs événements au format Claude Code.
export function createParser(engine) {
  const st = { buf: "", seen: new Set(), last: "" };
  const flush = (out) => { if (st.buf.trim()) { out.push(text(st.buf)); st.last = st.buf; } st.buf = ""; };

  if (engine === "gemini") {
    return (e) => {
      const out = [];
      if (e.type === "init") out.push({ type: "system", subtype: "init", session_id: e.session_id, model: e.model });
      else if (e.type === "message" && e.role === "assistant") { st.buf += e.content || ""; out.push(partial(st.buf)); }
      else if (e.type === "tool_use") { flush(out); st.last = ""; out.push(use(e.tool_id, toolName(e.tool_name), { ...e.parameters, file_path: e.parameters?.file_path || e.parameters?.absolute_path })); }
      else if (e.type === "tool_result") out.push(done(e.tool_id, e.output ?? e.error?.message ?? "", e.status === "error"));
      else if (e.type === "result") {
        flush(out);
        out.push({ type: "result", is_error: e.status === "error", result: e.status === "error" ? e.error?.message || tr("The turn failed") : st.last, duration_ms: e.stats?.duration_ms, total_cost_usd: 0 });
      }
      return out;
    };
  }

  if (engine === "antigravity") {
    return (e) => {
      const out = [], s = e.step_update, r = e.result;
      if (e.event === "init") out.push({ type: "system", subtype: "init", session_id: e.conversation_id, model: e.init?.model });
      else if (s?.step_type === "agent_response") {
        if (s.text_delta) { st.buf += s.text_delta; out.push(partial(st.buf)); }
        if (s.state === "DONE" && st.buf.trim()) {
          const u = s.usage && { input_tokens: s.usage.input_tokens, cache_read_input_tokens: s.usage.cache_read_tokens, output_tokens: s.usage.output_tokens };
          out.push(text(st.buf, u)); st.last = st.buf; st.buf = "";
        }
      } else if (s?.step_type === "tool") {
        const id = `agy-${s.step_index}`, info = s.tool_info || {}, p = info.parameters || {}, name = s.tool_name || info.name || "outil";
        const mcp = name === "call_mcp_tool"; // outil MCP découvert à la demande : le vrai nom est dans ses arguments
        let input = mcp ? p.Arguments : p;
        if (typeof input === "string") try { input = JSON.parse(input); } catch { input = {}; }
        if (!st.seen.has(id)) {
          st.seen.add(id); flush(out); st.last = "";
          out.push(use(id, mcp ? `mcp__${p.ServerName}__${p.ToolName}` : toolName(name), { ...input, file_path: p.Path || p.TargetFile || p.AbsolutePath || input?.file_path, command: p.CommandLine || input?.command, url: p.Url || input?.url }));
        }
        if (s.state === "DONE") out.push(done(id, info.error?.message || (typeof info.output === "string" ? info.output : JSON.stringify(info.output ?? "")), !!info.error));
      } else if (s?.subagent_info && !st.seen.has(`agy-${s.step_index}`)) {
        st.seen.add(`agy-${s.step_index}`);
        for (const [i, a] of (s.subagent_info.subagents || []).entries()) out.push(use(`agy-${s.step_index}-${i}`, "Task", { description: a.role || a.type_name || "sous-agent" }));
      } else if (e.event === "result" && r) {
        flush(out);
        const bad = r.status !== "SUCCESS";
        out.push({ type: "result", is_error: bad, result: bad ? r.error || tr("The turn failed") : st.last || r.response || "", duration_ms: Math.round((r.duration_seconds || 0) * 1000), total_cost_usd: 0 });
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
    else if (e.type === "turn.failed") out.push({ type: "result", is_error: true, result: e.error?.message || tr("The turn failed") });
    return out;
  };
}
