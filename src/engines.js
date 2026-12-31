// Outils autres que Claude Code : un processus par tour, dont les événements sont ramenés au format de Claude Code
// pour que le runtime les traite comme ceux d'un agent Claude. Codex, Antigravity et Gemini CLI ici, tous les autres par acp.js.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { CLAUDE_DIR } from "./home.js";
import * as store from "./store.js";
import { tr } from "./i18n.js";

const WIN = process.platform === "win32";

// Chaque agent utilise l'abonnement déjà connecté dans son outil : Drah Work ne voit ni clé ni mot de passe.
// name : l'abonnement, comme on l'appelle ; label : l'outil qui s'en sert ; plan : le compte qu'il faut ; install et login : à taper dans un terminal.
export const ENGINES = [
  { id: "claude", name: "Claude", bin: "claude", label: "Claude Code", get plan() { return tr("a Claude Pro or Max plan"); }, login: "claude",
    install: WIN ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash" },
  { id: "codex", name: "ChatGPT", bin: "codex", label: "Codex", get plan() { return tr("a ChatGPT account, even a free one"); }, install: "npm install -g @openai/codex", login: "codex login",
    ...(WIN ? { get note() { return tr("Slow on Windows: it rebuilds folder permissions before every command."); } } : {}) },
  { id: "antigravity", name: "Gemini", bin: "agy", label: "Antigravity", get plan() { return tr("a Google account, even a free one"); }, login: "agy login",
    install: WIN ? "irm https://antigravity.google/cli/install.ps1 | iex" : "curl -fsSL https://antigravity.google/cli/install.sh | bash" },
  { id: "gemini", get name() { return tr("Gemini for business"); }, bin: "gemini", label: "Gemini CLI", get plan() { return tr("a Google business account or a Gemini key"); }, install: "npm install -g @google/gemini-cli", login: "gemini",
    get note() { return tr("Google stopped accepting personal accounts here in June 2026: for those, take Gemini with Antigravity."); } },
  // Les autres agents du marché parlent la même langue, l'Agent Client Protocol (agentclientprotocol.com) : un seul pilote suffit, acp.js.
  // Commande, arguments, paquet npm et site : registre officiel du protocole. Sans paquet, son site dit comment l'installer.
  ...[
    ["copilot", "GitHub Copilot", "copilot", ["--acp"], "@github/copilot", "https://github.com/features/copilot/cli/"],
    ["cursor", "Cursor", "cursor-agent", ["acp"], "", "https://cursor.com/docs/cli/acp"],
    ["opencode", "OpenCode", "opencode", ["acp"], "@opencode/cli", "https://opencode.ai", "opencode auth login"],
    ["qwen", "Qwen Code", "qwen", ["--acp"], "@qwen-code/qwen-code", "https://qwenlm.github.io/qwen-code-docs/en/users/overview"],
    ["kimi", "Kimi Code", "kimi", ["acp"], "@moonshot-ai/kimi-code", "https://moonshotai.github.io/kimi-code/"],
    ["grok", "Grok Build", "grok", ["agent", "stdio"], "@xai-official/grok", "https://x.ai/cli"],
    ["vibe", "Mistral Vibe", "vibe-acp", [], "", "https://mistral.ai/products/vibe", "vibe"],
    ["cline", "Cline", "cline", ["--acp"], "cline", "https://cline.bot/cli"],
    ["goose", "goose", "goose", ["acp"], "", "https://block.github.io/goose/"],
    ["kiro", "Kiro CLI", "kiro-cli", ["acp"], "", "https://kiro.dev/docs/cli/acp/"],
    ["junie", "Junie", "junie", ["--acp=true"], "", "https://junie.jetbrains.com"],
    ["droid", "Factory Droid", "droid", ["exec", "--output-format", "acp-daemon"], "droid", "https://factory.ai/product/cli"],
    ["auggie", "Auggie CLI", "auggie", ["--acp"], "@augmentcode/auggie", "https://www.augmentcode.com/"],
    ["kilo", "Kilo", "kilo", ["acp"], "@kilocode/cli", "https://kilo.ai/"],
    ["qoder", "Qoder CLI", "qodercli", ["--acp"], "@qoder-ai/qodercli", "https://qoder.com"],
    ["devin", "Devin", "devin", ["acp"], "", "https://docs.devin.ai/cli"],
    ["codebuddy", "CodeBuddy", "codebuddy", ["--acp"], "@tencent-ai/codebuddy-code", "https://www.codebuddy.cn/cli/"],
    ["bob", "IBM Bob", "bob", ["acp"], "@ibm/bob", "https://bob.ibm.com"],
    ["muse", "Muse Code", "muse", ["acp"], "", "https://dev.meta.ai/docs/muse-code"],
  ].map(([id, name, bin, acp, npm, site, login = bin]) => ({ id, name, label: name, bin, acp, plan: "", install: npm && `npm install -g ${npm}`, login, site })),
];
// Un agent que l'utilisateur a branché lui-même : son nom et la commande qui le met à l'écoute (« mon-agent --acp »).
const words = (s) => (String(s).match(/"[^"]*"|\S+/g) || []).map((w) => w.replace(/^"|"$/g, ""));
const own = () => store.settings().tools.map((t) => { const [bin = "", ...acp] = words(t.command); return { id: t.id, name: t.name, label: t.name, bin, acp, plan: "", install: "", login: bin, site: "", own: true }; });
export const allEngines = () => [...ENGINES, ...own()];
export const isEngine = (id) => ENGINES.some((e) => e.id === id) || own().some((e) => e.id === id);
export const engineOf = (id) => ENGINES.find((e) => e.id === id) || own().find((e) => e.id === id) || ENGINES[0];

// Les programmes du PATH, relus toutes les 20 s : chercher vingt outils dossier par dossier prendrait bien plus de temps. Les dossiers d'installation
// habituels s'y ajoutent : un outil installé après le démarrage du moteur est absent de son PATH. Ceux de Windows lui-même ne contiennent aucun agent.
const SYSTEM = (process.env.SystemRoot || "C:\\Windows").toLowerCase();
function programDirs() {
  const { PATH = "", LOCALAPPDATA = "", APPDATA = "" } = process.env, home = os.homedir();
  return [...PATH.split(path.delimiter), path.join(home, ".local", "bin"), path.join(home, ".opencode", "bin"),
    ...(WIN ? [path.join(LOCALAPPDATA, "agy", "bin"), path.join(APPDATA, "npm")] : ["/usr/local/bin", "/opt/homebrew/bin"])]
    .filter((d) => path.isAbsolute(d) && !(WIN && d.toLowerCase().startsWith(SYSTEM)));
}
let index = { at: 0, key: null, files: new Map() };
function onPath(name) {
  const key = process.env.PATH;
  if (index.key !== key || Date.now() - index.at > 20_000) {
    const files = new Map();
    for (const d of programDirs()) {
      let l; try { l = fs.readdirSync(d); } catch { continue; /* dossier absent */ }
      for (const f of l) { const k = WIN ? f.toLowerCase() : f; if (!files.has(k)) files.set(k, path.join(d, f)); }
    }
    index = { at: Date.now(), key, files };
  }
  return index.files.get(WIN ? name.toLowerCase() : name);
}

// Sous Windows, un outil installé avec npm est un raccourci .cmd vers un script ou un programme : on lance celui-ci directement,
// ce qui évite le shell et ses guillemets. Un raccourci écrit autrement passe par le shell.
export function shim(file) {
  let s = ""; try { s = fs.readFileSync(file, "utf8"); } catch { /* illisible : par le shell */ }
  const [, head = "", rel] = /^(.*)"%(?:~dp0|dp0%)\\?([^"%]+)"\s+%\*/m.exec(s) || [], target = rel && path.join(path.dirname(file), rel);
  const node = /(?:\bnode(?:\.exe)?"?|%_prog%")((?:\s+--?\S+)*)\s+$/i.exec(head);
  if (target && fs.existsSync(target)) {
    if (node && (!/%_prog%/.test(head) || /_prog=node"/i.test(s))) return { cmd: process.execPath, pre: [...words(node[1]), target] };
    if (!head.trim().replace(/^@/, "") && /\.exe$/i.test(target)) return { cmd: target, pre: [] };
  }
  return { cmd: `"${file}"`, pre: [], shell: true };
}

export function resolveBin(engine) {
  const { bin } = engineOf(engine), override = process.env[`DRAH_${engine.toUpperCase()}_BIN`];
  if (override) return { cmd: process.execPath, pre: [override], found: fs.existsSync(override) };
  const file = path.isAbsolute(bin) ? [bin, `${bin}.exe`, `${bin}.cmd`].find((f) => fs.existsSync(f)) : WIN ? onPath(`${bin}.exe`) || onPath(`${bin}.cmd`) : onPath(bin);
  return { cmd: file || bin, pre: [], ...(file && /\.cmd$/i.test(file) ? shim(file) : {}), found: !!file };
}
export const installed = (engine) => resolveBin(engine).found;
// Sous Windows, Claude Code se sert du Bash livré avec Git.
export function gitBash() {
  const git = WIN && onPath("git.exe");
  return !!git && ["..", "../.."].some((up) => fs.existsSync(path.join(path.dirname(git), up, "bin", "bash.exe")));
}

// Choix d'un modèle avec son outil : « antigravity », « codex:gpt-6-luna », ou un modèle Claude seul.
export function pickOf(v) {
  const [engine, ...model] = String(v || "").split(":");
  return isEngine(engine) ? { engine, model: model.join(":") } : { engine: "claude", model: v || "" };
}

// Une session sans les réglages de l'utilisateur garde quand même son fournisseur : sans lui, une clé ou un modèle d'ailleurs (GLM, Bedrock,
// passerelle) ne marcherait que dans la moitié des sessions. Les variables passent par l'environnement : la ligne de commande se lit par tous.
const PROVIDER = ["model", "apiKeyHelper", "awsAuthRefresh", "awsCredentialExport", "gcpAuthRefresh", "modelOverrides", "availableModels", "enforceAvailableModels", "forceLoginMethod", "forceLoginOrgUUID"];
export function claudeSetup() {
  let s = {};
  try { s = JSON.parse(fs.readFileSync(path.join(CLAUDE_DIR, "settings.json"), "utf8")); } catch { /* aucun réglage */ }
  const env = Object.fromEntries(Object.entries(s.env || {}).map(([k, v]) => [k, String(v)]));
  return { env, settings: Object.fromEntries(PROVIDER.filter((k) => s[k] !== undefined).map((k) => [k, s[k]])) };
}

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

// Le chef d'équipe découpe le travail, il ne touche à rien : la même barrière que chez Claude, avec les moyens de chaque outil.
const LOOK_ONLY = ["write_file(*)", "command(*)"], GEMINI_HANDS = ["write_file", "replace", "run_shell_command"];

// Outils d'équipe donnés d'emblée à Antigravity ; il découvre les autres à la demande, ce qui allège chaque appel.
const EAGER = ["drah_send", "drah_ask", "drah_task", "drah_note"];
const agyInput = (prompt) => `${JSON.stringify({ event: "user", message: { content: prompt } })}\n`;

const IMAGE = /\.(png|jpe?g|gif|webp)$/i;

// Commande d'un tour. Le prompt passe par stdin (input) : pas de limite de longueur ni de guillemets à échapper. Un agent ACP se pilote en direct (acp.js).
// lead : chef d'équipe, en lecture seule ; dirs : les dossiers de son équipe, qu'il peut lire.
export function turnCommand(engine, { cwd, server, env, model, effort, compact, mode, resume, lead = false, dirs = [], files = [], prompt = "", dir, attachments }) {
  if (!isEngine(engine)) throw new Error(tr("Unknown tool."));
  const bin = resolveBin(engine), { cmd, pre, shell } = bin, command = process.execPath, args = [...pre], { acp } = engineOf(engine);
  if (acp) return { cmd, args: [...args, ...acp], shell, acp: true };
  let input = prompt;
  if (engine === "gemini") {
    // « trust » évite les demandes d'autorisation pour les outils d'équipe.
    patchConfig(cwd, path.join(".gemini", "settings.json"), (c) => ({ ...c, mcpServers: { ...others(c), drah: { command, args: [server], env, trust: true } }, context: { ...c.context, fileName: CONTEXT_FILES }, ...(lead ? { tools: { ...c.tools, exclude: GEMINI_HANDS } } : {}) }));
    args.push("-o", "stream-json", "--skip-trust", "--approval-mode", GEMINI_APPROVAL[mode] || "auto_edit", ...(lead && dirs.length ? ["--include-directories", dirs.join(",")] : []),
      ...(model ? ["-m", model] : []), ...(resume ? ["--resume", "latest"] : []));
  } else if (engine === "antigravity") {
    checkAgy(bin);
    patchConfig(cwd, path.join(".agents", "mcp_config.json"), (c) => ({ ...c, mcpServers: { ...others(c), drah: { command, args: [server], cwd, env, tools: Object.fromEntries(EAGER.map((t) => [t, { eager: true }])) } } }));
    // Réglages valables pour ce seul lancement : ceux de l'utilisateur ne changent pas. Les règles « deny » priment sur tout le reste.
    const file = path.join(dir, `${env.DRAH_AGENT}.agy.json`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ trustedWorkspaces: [cwd], artifactReviewPolicy: "always-proceed", notifications: false, agentMode: AGY_MODE[mode] ?? "",
      permissions: { allow: ["mcp(drah/*)", `read_file(${attachments})`], ...(mode === "plan" || lead ? { deny: LOOK_ONLY } : {}) } }, null, 2));
    args.push("--input-format", "stream-json", "--output-format", "stream-json", "--settings", file, ...(lead ? dirs.flatMap((d) => ["--add-dir", d]) : []),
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
      ...c("mcp_servers.drah.tool_timeout_sec", 900), // fermer une fiche peut lancer les tests du dossier
      ...c("project_doc_fallback_filenames", JSON.stringify(["CLAUDE.md"])),
      ...c("sandbox_mode", JSON.stringify(lead ? "read-only" : CODEX_SANDBOX[mode] || "workspace-write")), ...c("approval_policy", '"never"'),
      ...(compact ? c("model_auto_compact_token_limit", compact) : []), ...(effort ? c("model_reasoning_effort", JSON.stringify(effort)) : []),
      ...(model ? ["-m", model] : []),
      // Images jointes : vues par le modèle. Forme « --image=… » : « -i » prend plusieurs valeurs et avalerait le « - » final.
      ...files.filter((f) => IMAGE.test(f) && fs.existsSync(f)).map((f) => `--image=${f}`), "-");
  }
  return { cmd, args, shell, input };
}

// Commande du relecteur : lecture seule, sans les outils d'équipe ni les hooks.
// system : quelques phrases à écrire, sans rien lire ; ces consignes remplacent alors celles de Claude Code, bien plus longues.
export function reviewCommand({ engine, model, effort = "" }, { dirs = [], schema, system, limits = { settings: {}, env: {} } }) {
  const fake = process.env.DRAH_REVIEW_BIN, { acp } = engineOf(engine); // fake, pour les tests : faux relecteur
  if (acp) { const { cmd, pre, shell } = resolveBin(engine); return { engine, cmd, shell, args: [...pre, ...acp], acp: true }; }
  if (engine === "antigravity") {
    const bin = resolveBin("antigravity");
    checkAgy(bin);
    const settings = { artifactReviewPolicy: "always-proceed", notifications: false, permissions: { deny: [...LOOK_ONLY, "mcp(*)"] } };
    return { engine: "antigravity", cmd: bin.cmd, encode: agyInput, args: [...bin.pre, "--input-format", "stream-json", "--output-format", "stream-json", "--mode", "plan", "--settings", JSON.stringify(settings), ...(model ? ["--model", model] : []), ...dirs.flatMap((d) => ["--add-dir", d])] };
  }
  if (engine === "gemini") { const { cmd, pre, shell } = resolveBin("gemini"); return { engine: "gemini", cmd, shell, args: [...pre, "-o", "stream-json", "--skip-trust", "--approval-mode", "plan", ...(model ? ["-m", model] : []), ...(dirs.length ? ["--include-directories", dirs.join(",")] : [])] }; }
  if (engine === "codex") { const { cmd, pre, shell } = resolveBin("codex"); return { engine: "codex", cmd, shell, args: [...pre, "exec", "--json", "--ephemeral", "--skip-git-repo-check", "-c", 'sandbox_mode="read-only"', "-c", 'approval_policy="never"', ...(effort ? ["-c", `model_reasoning_effort=${JSON.stringify(effort)}`] : []), ...(model ? ["-m", model] : []), "-"] }; }
  const setup = claudeSetup();
  const args = ["-p", "--output-format", "json", "--strict-mcp-config", "--setting-sources", "project,local", "--settings", JSON.stringify({ ...setup.settings, ...limits.settings, disableAllHooks: true }), "--no-session-persistence",
    ...(system ? ["--tools", "", "--system-prompt", system, "--max-budget-usd", "0.2"] : ["--tools", "Read,Grep,Glob", "--json-schema", JSON.stringify(schema), "--max-budget-usd", "2"]), ...(model ? ["--model", model] : []), ...(effort ? ["--effort", effort] : []), ...(dirs.length ? ["--add-dir", ...dirs] : [])];
  const { cmd, pre, shell } = fake ? { cmd: process.execPath, pre: [fake] } : resolveBin("claude");
  return { engine: "claude", env: setup.env, cmd, shell, args: [...pre, ...args] };
}

const GOOGLE_TOOLS = { read_file: "Read", read_many_files: "Read", view_file: "Read", write_file: "Write", write_to_file: "Write", replace: "Edit", edit_file: "Edit", replace_file_content: "Edit",
  run_shell_command: "Bash", run_command: "Bash", search_file_content: "Grep", grep_search: "Grep", codebase_search: "Grep", glob: "Glob", find_by_name: "Glob", list_directory: "Glob", list_dir: "Glob",
  web_fetch: "WebFetch", read_url_content: "WebFetch", google_web_search: "WebSearch", search_web: "WebSearch", write_todos: "TodoWrite" };

// Sous-agents de Gemini CLI : un outil commun, ou un outil par sous-agent dans les versions d'avant.
const GEMINI_SUBS = ["codebase_investigator", "cli_help", "generalist", "browser_agent"];
const geminiSub = (name, p = {}) => (name === "invoke_agent" || name === "delegate_to_agent" ? p.agent_name || p.agentName || "sous-agent" : GEMINI_SUBS.includes(name) ? name : null)?.replace(/_/g, " ");

// Nom de nos outils MCP, quelle que soit la façon dont chacun les préfixe.
const toolName = (n) => GOOGLE_TOOLS[n] || String(n).replace(/^mcp_{1,2}drah_{1,2}(?=drah_)/, "mcp__drah__");
export const text = (t, usage) => ({ type: "assistant", message: { content: [{ type: "text", text: t }], ...(usage ? { usage } : {}) } });
export const partial = (t) => ({ type: "partial", text: t }); // morceau de réponse, pour la montrer pendant qu'elle s'écrit
// Tokens d'un tour, au format de Claude Code : ces outils comptent ce qui est relu depuis le cache dans ce qui est lu.
export const tokens = (all = 0, cached = 0, out = 0) => (all || out ? { usage: { input_tokens: Math.max(0, all - cached), cache_read_input_tokens: cached, output_tokens: out } } : {});
export const use = (id, name, input) => ({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
export const done = (id, content, bad) => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error: !!bad }] } });

// Un parseur par tour : chaque ligne JSON de l'outil devient zéro, un ou plusieurs événements au format Claude Code.
export function createParser(engine) {
  const st = { buf: "", seen: new Set(), last: "" };
  const flush = (out) => { if (st.buf.trim()) { out.push(text(st.buf)); st.last = st.buf; } st.buf = ""; };

  if (engine === "gemini") {
    return (e) => {
      const out = [];
      if (e.type === "init") out.push({ type: "system", subtype: "init", session_id: e.session_id, model: e.model });
      else if (e.type === "message" && e.role === "assistant") { st.buf += e.content || ""; out.push(partial(st.buf)); }
      else if (e.type === "tool_use") { flush(out); st.last = ""; const sub = geminiSub(e.tool_name, e.parameters); out.push(sub ? use(e.tool_id, "Task", { description: sub }) : use(e.tool_id, toolName(e.tool_name), { ...e.parameters, file_path: e.parameters?.file_path || e.parameters?.absolute_path })); }
      else if (e.type === "tool_result") out.push(done(e.tool_id, e.output ?? e.error?.message ?? "", e.status === "error"));
      else if (e.type === "result") {
        flush(out);
        out.push({ type: "result", is_error: e.status === "error", result: e.status === "error" ? e.error?.message || tr("The turn failed") : st.last, duration_ms: e.stats?.duration_ms, total_cost_usd: 0, ...tokens(e.stats?.input_tokens, e.stats?.cached, e.stats?.output_tokens) });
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
        if (s.state === "DONE") {
          const u = s.usage && { input_tokens: s.usage.input_tokens, cache_read_input_tokens: s.usage.cache_read_tokens, output_tokens: s.usage.output_tokens };
          if (st.buf.trim()) { out.push(text(st.buf, u)); st.last = st.buf; } else if (u) out.push({ type: "assistant", message: { content: [], usage: u } }); // étape sans texte : elle a coûté quand même
          st.buf = "";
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
      } else if (s?.subagent_info && s.state === "DONE") for (const [i] of (s.subagent_info.subagents || []).entries()) out.push(done(`agy-${s.step_index}-${i}`, ""));
      else if (e.event === "result" && r) {
        flush(out);
        const bad = r.status !== "SUCCESS";
        out.push({ type: "result", is_error: bad, result: bad ? r.error || tr("The turn failed") : st.last || r.response || "", total_cost_usd: 0 });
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
    } else if (it?.type === "collab_tool_call") { // ses sous-agents : nommés par leur consigne, suivis par l'état que donne chaque échange
      for (const id of it.tool === "spawn_agent" && it.status !== "failed" ? it.receiver_thread_ids || [] : []) if (!st.seen.has(id)) { st.seen.add(id); out.push(use(`codex-${id}`, "Task", { description: String(it.prompt || "").split("\n").find((l) => l.trim())?.trim() || "sous-agent" })); }
      for (const [id, s] of Object.entries(it.agents_states || {})) if (st.seen.has(id) && !st.seen.has(`${id} fini`) && !["pending_init", "running"].includes(s?.status)) { st.seen.add(`${id} fini`); out.push(done(`codex-${id}`, s?.message || "", s?.status === "errored")); }
    } else if (e.type === "turn.completed") out.push({ type: "result", is_error: false, result: st.last, total_cost_usd: 0, ...tokens(e.usage?.input_tokens, e.usage?.cached_input_tokens, e.usage?.output_tokens), running: true }); // cumul du fil, reprises comprises
    else if (e.type === "turn.failed") out.push({ type: "result", is_error: true, result: e.error?.message || tr("The turn failed") });
    return out;
  };
}
