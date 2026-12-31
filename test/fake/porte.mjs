// Un projet exigeant et son agent, prêts à rendre des fiches : vrai serveur MCP, vrai git, vrais tests, aucun modèle.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

export const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src"), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-portes-"));
Object.assign(process.env, { DRAH_DIR: path.join(tmp, "data"), DRAH_NO_SCOPE: "1", DRAH_NO_TELEGRAM: "1", DRAH_NO_DAEMON: "1", DRAH_PORT: String(20000 + (process.pid % 20000)), DRAH_AGENT: "" });
export const store = await import("../../src/store.js"), { browser } = await import("../../src/show.js");

export const cwd = path.join(tmp, "api"), put = (f, s) => { fs.mkdirSync(path.dirname(path.join(cwd, f)), { recursive: true }); fs.writeFileSync(path.join(cwd, f), s); };
export const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd, stdio: "ignore" });
export const SUM = `export const total = (l) => l.reduce((n, x) => n + x, 0);\n`;
export const HEAD = `import test from "node:test";\nimport assert from "node:assert/strict";\nimport * as m from "../src/panier.js";\n`;
export const T1 = `${HEAD}test("additionne", () => assert.equal(m.total([1, 2]), 3));\ntest("panier vide", () => assert.equal(m.total([]), 0));\n`;
fs.mkdirSync(cwd); git("init", "-q");
put("package.json", `${JSON.stringify({ name: "api", type: "module", scripts: { test: "node --test test/*.test.js" } }, null, 2)}\n`);
put("src/panier.js", SUM); put("test/panier.test.js", T1); put(".gitignore", "node_modules\n"); put("node_modules/lib/index.js", "export default 1;\n");
git("add", "-A"); git("commit", "-qm", "départ");

store.createProject("Boutique"); store.registerFolder(cwd); store.joinProject("boutique", cwd);
assert.equal(store.projectInfo("boutique").strict, true, "un nouveau projet est exigeant");
export const client = new Client({ name: "api", version: "0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(SRC, "server.js")], cwd, env: { ...process.env }, stderr: "inherit" }));
export let images = 0; // celles que l'agent vient de recevoir
export const tool = async (args) => { const r = await client.callTool({ name: "drah_task", arguments: args }, undefined, { timeout: 150_000 }); images = r.content.filter((c) => c.type === "image").length; return (r.isError ? "REFUS " : "") + r.content[0].text; };
export const begin = async (title) => { const id = Number(/#(\d+)/.exec(await tool({ action: "add", title }))[1]); await tool({ action: "update", id, status: "doing" }); return id; };
export const close = (id, more = {}) => tool({ action: "update", id, status: "done", ...more }), card = (id) => store.tasks("boutique").find((t) => t.id === id);
export const save = () => { git("add", "-A"); git("commit", "-qm", "suite"); };
export const end = async (name) => { await client.close(); fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); console.log(`✓ ${name} OK`); process.exit(0); };
