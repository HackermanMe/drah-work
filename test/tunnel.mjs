// Ports partagés entre deux machines : dans les deux sens, à travers un espion qui écoute la ligne et peut la falsifier. Vrais moteurs, vrais serveurs, stockage isolé.
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), url = (f) => JSON.stringify(pathToFileURL(path.join(ROOT, "src", f)).href);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "drah-tunnel-")), PEER_PORT = 17861, SPY = 17862;
const env = (m, port) => ({ ...process.env, DRAH_DIR: path.join(tmp, m), DRAH_PORT: String(port), DRAH_MACHINE: m, DRAH_NO_TELEGRAM: "1", DRAH_NO_SCOPE: "1", DRAH_NO_UPDATE: "1", DRAH_PEER_TICK: "150", DRAH_AGENT: "" });
const A = env("bureau", 17851), B = env("portable", 17852), alive = new Set(), logs = [];
const run = (e, body) => { const r = spawnSync(process.execPath, ["--input-type=module", "-e", `import * as store from ${url("store.js")};\nconst out = await (async () => { ${body} })();\nconsole.log(JSON.stringify(out ?? null));`], { env: e, encoding: "utf8" }); if (r.status !== 0) throw new Error(r.stderr); return JSON.parse(r.stdout.trim().split("\n").at(-1)); };
const cli = (e, ...args) => { const r = spawnSync(process.execPath, [path.join(ROOT, "bin", "drah.js"), ...args], { env: e, encoding: "utf8" }); return r.status ? `ÉCHEC ${r.stderr}` : r.stdout; };
const engine = (e) => { const p = spawn(process.execPath, [path.join(ROOT, "src", "daemon.js")], { env: e }); alive.add(p); for (const s of [p.stdout, p.stderr]) s.on("data", (d) => logs.push(String(d))); return p; };
const until = async (what, fn, ms = 20_000) => { for (const end = Date.now() + ms; Date.now() < end;) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } console.error(logs.join("")); throw new Error(`délai dépassé : ${what}`); };
const api = async (e, route, body) => { const r = await fetch(`http://127.0.0.1:${e.DRAH_PORT}${route}`, { method: body ? "POST" : "GET", headers: { connection: "close", "content-type": "application/json", "x-bridge-token": fs.readFileSync(path.join(e.DRAH_DIR, "token"), "utf8").trim() }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, data: await r.json().catch(() => null) }; };
const peer = async (e) => (await api(e, "/api/peers")).data[0], act = async (e, action, port, on, more = {}) => api(e, "/api/peers", { action, id: (await peer(e)).id, port, on, ...more });
const dir = (m, n) => { const d = path.join(tmp, `${m}-src`, n); fs.mkdirSync(d, { recursive: true }); return JSON.stringify(d.replace(/\\/g, "/")); };
const get = (port, p = "/", o = {}) => fetch(`http://127.0.0.1:${port}${p}`, { signal: AbortSignal.timeout(15_000), ...o, headers: { connection: "close", ...o.headers } });
const dead = (port) => get(port).then(() => false, () => true);

// Un serveur de développement : il répond, renvoie ce qu'on lui envoie, et garde des flux ouverts.
const server = (name, host) => new Promise((ok) => {
  const s = http.createServer(async (q, r) => {
    if (q.url === "/flux") { r.writeHead(200, { "content-type": "text/event-stream" }); r.write("data: un\n\n"); const t = setInterval(() => r.write("data: encore\n\n"), 100); q.on("close", () => clearInterval(t)); return; }
    if (q.url === "/echo") { r.writeHead(200); return void q.pipe(r); }
    r.end(`${name} dit bonjour, MOT-SECRET-${name}`);
  });
  s.on("upgrade", (q, w) => { w.write("HTTP/1.1 101 X\r\nconnection: Upgrade\r\nupgrade: websocket\r\n\r\n"); w.on("data", (d) => w.write(`écho ${d}`)); w.on("error", () => {}); });
  s.listen(0, host, () => ok({ port: s.address().port, close: () => { s.closeAllConnections(); s.close(); } }));
});

// L'espion : tout ce que les deux machines s'envoient passe par lui.
let heard = [], spoil = false;
const spy = net.createServer((s) => { const t = net.connect(PEER_PORT, "127.0.0.1"); let up = 0; for (const [x, y] of [[s, t], [t, s]]) { x.on("data", (d) => { heard.push(Buffer.from(d)); up += d.length; if (spoil && up > 4000) { d = Buffer.from(d); d[d.length >> 1] ^= 1; } y.write(d); }); x.on("end", () => y.end()); x.on("error", () => y.destroy()); x.on("close", () => y.destroy()); } });
await new Promise((r) => spy.listen(SPY, "127.0.0.1", r));

try {
  run(A, `store.registerFolder(${dir("bureau", "back")}); store.joinProject("shop", ${dir("bureau", "back")});`);
  const code = /drah link join (\S+)/.exec(cli(A, "link", "offer", "shop", "--url", `http://127.0.0.1:${SPY}`, "--bind", "127.0.0.1", "--port", String(PEER_PORT)))[1];
  cli(B, "link", "join", code);
  run(B, `store.registerFolder(${dir("portable", "front")}); store.joinProject("shop", ${dir("portable", "front")});`);
  engine(A); let b = engine(B);
  await until("reliés", async () => (await peer(A).catch(() => null))?.ok && (await peer(B).catch(() => null))?.ok);
  const back = await server("back", "127.0.0.1"), front = await server("front", "::1"), secret = await server("prive", "127.0.0.1");

  // ---- L'hôte partage son API. Rien ne s'ouvre chez l'autre avant qu'il le demande.
  assert.deepEqual((await act(A, "share", back.port, true, { label: "API" })).data, { answers: true });
  await until("annoncé", async () => (await peer(B)).theirs.some((p) => p.port === back.port && p.label === "API" && !p.at));
  assert.equal((await act(B, "open", secret.port, true)).status, 404, "un port non partagé ne s'ouvre pas");
  const { at } = (await act(B, "open", back.port, true)).data;
  assert.ok(at > back.port, "ce numéro est pris ici (même ordinateur) : le suivant est choisi");
  await until("ouvert", async () => !(await dead(at)));
  assert.match(await (await get(at)).text(), /back dit bonjour/);
  const said = run(B, `return store.allMessages().filter((m) => /localhost:${at}/.test(m.text)).map((m) => [m.to, m.text]);`);
  assert.equal(said.length, 1); assert.ok(said[0][0].includes("front"), "l'agent d'ici connaît l'adresse"); assert.doesNotMatch(said[0][1], /API/, "le nom écrit par l'autre ne lui est pas transmis sans accord");
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(run(A, `return store.allMessages().filter((m) => /localhost:${at}/.test(m.text)).length;`), 0, "et cette adresse ne repart pas chez l'autre");

  // ---- Un agent demande : rien ne s'ouvre sans l'utilisateur. Refusé, il l'apprend ; accordé, ça marche ; fermer est libre.
  const bot = async (e, name, folder) => { const c = new Client({ name, version: "0" }); await c.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(ROOT, "src", "server.js")], cwd: JSON.parse(folder), env: { ...e, DRAH_HOSTED: "1", DRAH_AGENT: name } })); return { c, port: async (args) => { const r = await c.callTool({ name: "drah_port", arguments: args }); return (r.isError ? "REFUS " : "") + r.content[0].text; } }; };
  const wish = await server("essai", "127.0.0.1"), ba = await bot(A, "back", dir("bureau", "back")), due = async () => (await api(A, "/api/state")).data.approvals, shared = async (n) => (await peer(A)).ports.some((p) => p.port === n);
  const answer = async (allow) => { const [x] = await until("demande affichée", async () => { const l = await due(); return l.length ? l : null; }); assert.match(x.summary, new RegExp(`portable.*${wish.port}|${wish.port}.*portable`)); assert.equal(await shared(wish.port), false, "rien d'ouvert avant la réponse"); await api(A, "/api/approvals", { id: x.id, allow }); };
  let ask = ba.port({ action: "share", port: wish.port, label: "Essai" }); await answer(false); assert.match(await ask, /^REFUS /); assert.equal(await shared(wish.port), false);
  ask = ba.port({ action: "share", port: wish.port, label: "Essai" }); await answer(true); assert.match(await ask, /^Shared: portable can now open port/); assert.equal(await shared(wish.port), true);
  assert.match(await ba.port({ action: "list" }), new RegExp(`portable: you share .*${wish.port}`)); assert.match(await ba.port({ action: "open", port: secret.port }), /^REFUS portable doesn't share/);
  assert.equal(await ba.port({ action: "close", port: wish.port }), "Closed."); assert.equal(await shared(wish.port), false); assert.equal((await due()).length, 0);
  for (const sub of ["share", "offer", "remove"]) assert.match(cli({ ...A, DRAH_AGENT: "back" }, "link", sub, "portable", String(wish.port)), /ÉCHEC .*An agent can't change links/, "pas par le terminal non plus");
  await ba.c.close(); wish.close();

  // ---- L'invité partage à son tour, alors que l'hôte ne peut pas l'appeler. Son serveur n'écoute que sur ::1.
  assert.deepEqual((await act(B, "share", front.port, true)).data, { answers: true });
  await until("annoncé dans l'autre sens", async () => (await peer(A)).theirs.some((p) => p.port === front.port));
  const at2 = (await act(A, "open", front.port, true)).data.at;
  const page = () => get(at2).then((r) => r.text(), () => "");
  assert.match(await until("ouvert dans l'autre sens", page), /front dit bonjour/);

  // ---- Gros envois, beaucoup à la fois, flux et WebSocket, dans les deux sens
  const big = crypto.randomBytes(6 * 1024 * 1024);
  for (const p of [at, at2]) {
    const r = Buffer.from(await (await get(p, "/echo", { method: "POST", body: big })).arrayBuffer());
    assert.ok(r.equals(big), "6 Mo aller et retour, intacts");
    const many = await Promise.all(Array.from({ length: 60 }, (_, i) => get(p, "/echo", { method: "POST", body: `n° ${i}` }).then((x) => x.text())));
    assert.deepEqual(many, many.map((_, i) => `n° ${i}`), "60 à la fois, chacune sa réponse");
    const ws = net.connect(p, "127.0.0.1"); ws.write("GET / HTTP/1.1\r\nhost: x\r\nconnection: Upgrade\r\nupgrade: websocket\r\n\r\n");
    let got = ""; ws.on("data", (d) => { got += d; }); await until("websocket", () => /101/.test(got)); ws.write("coucou"); await until("écho", () => /écho coucou/.test(got)); ws.destroy();
  }

  // ---- L'espion n'a rien lu, et n'a rien pu changer
  const all = Buffer.concat(heard).toString("latin1");
  assert.ok(all.length > 12e6 && !/MOT-SECRET|coucou|bonjour/.test(all), "tout est chiffré");
  spoil = true;
  assert.notEqual(await get(at, "/echo", { method: "POST", body: big.subarray(0, 200_000) }).then(async (r) => Buffer.from(await r.arrayBuffer()).equals(big.subarray(0, 200_000)) ? "intact" : "faux", () => "coupé"), "faux", "falsifié : coupé, jamais livré faux");
  spoil = false;

  // ---- Une machine modifiée qui réclame un port non partagé : c'est celle qui partage qui refuse
  await until("de nouveau en ligne", async () => (await peer(B)).ok && !(await dead(at)));
  const hack = async (e, port, door) => { const f = path.join(e.DRAH_DIR, "peers.json"), c = JSON.parse(fs.readFileSync(f, "utf8")); c.peers[0].open.push({ port, at: door }); fs.writeFileSync(f, JSON.stringify(c)); await new Promise((r) => setTimeout(r, 700)); return get(door).then((r) => r.text(), () => "refusé"); };
  assert.equal(await hack(B, secret.port, 17871), "refusé"); assert.equal(await hack(A, secret.port, 17872), "refusé");
  // Une demande rejouée ou inventée ne donne rien non plus.
  const raw = (h) => new Promise((ok) => { const r = http.request({ port: PEER_PORT, host: "127.0.0.1", path: "/peer/tunnel", headers: { connection: "Upgrade", upgrade: "drah", ...h } }); r.on("response", (x) => ok(x.statusCode)); r.on("upgrade", (x, s) => { s.destroy(); ok(101); }); r.on("error", () => ok("erreur")); r.end(); });
  assert.equal(await raw({}), 401); assert.equal(await raw({ "x-bridge-ts": String(Date.now()), "x-bridge-sig": "x", "x-bridge-body": "e30" }), 401);
  for (const p of [A.DRAH_PORT, PEER_PORT]) assert.equal((await act(A, "share", Number(p), true)).status, 400, "jamais le port de Drah Work");
  for (const p of [0, 70000, "abc", null, 1.5]) assert.equal((await act(A, "share", p, true)).status, 400);

  // ---- Serveur arrêté : échec immédiat, pas d'attente. L'autre moteur redémarre : tout revient seul.
  const t0 = Date.now(); front.close(); assert.ok(await dead(at2)); const slow = Date.now() - t0; assert.ok(slow < 5000, `échec en ${slow} ms`);
  b.kill(); await new Promise((r) => b.once("exit", r)); assert.ok(await dead(at));
  b = engine(B); await until("revenu seul", async () => !(await dead(at)));

  // ---- Plus partagé : le flux en cours est coupé tout de suite. Liaison retirée : plus aucun port ouvert.
  const cut = async () => { const r = await fetch(`http://127.0.0.1:${at}/flux`), rd = r.body.getReader(); await rd.read(); return { end: (async () => { try { while (!(await rd.read()).done); } catch { /* coupé */ } return Date.now(); })() }; };
  const live = await cut(), t1 = Date.now();
  await act(A, "share", back.port, false);
  assert.ok((await live.end) - t1 < 3000, "le flux en cours s'arrête"); assert.ok(await dead(at));
  await act(A, "share", back.port, true); await until("repartagé", async () => !(await dead(at)));
  const live2 = await cut();
  cli(B, "link", "remove", "bureau"); await live2.end;
  await until("refermé partout", async () => (await dead(at)) && (await new Promise((r) => { const s = net.connect(at2, "127.0.0.1"); s.once("connect", () => { s.destroy(); r(false); }); s.once("error", () => r(true)); })));
  back.close(); secret.close();
  console.log("✓ tunnel OK");
} finally { for (const p of alive) p.kill(); }
process.exit(0);
