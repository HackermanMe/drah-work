// Ports partagés entre deux machines reliées : le serveur local de l'un répond chez l'autre sur localhost, à travers la liaison et chiffré comme elle.
// Seuls les ports choisis passent. C'est la machine qui partage qui vérifie, à chaque connexion. L'invité appelle toujours l'hôte, jamais l'inverse :
// pour joindre un port de l'invité, l'hôte le lui demande sur une ligne que l'invité garde ouverte.
import http from "node:http";
import net from "node:net";
import crypto from "node:crypto";

export const PATH = "/peer/tunnel";
const CHUNK = 32 * 1024, WAIT_MS = 10_000, PING_MS = 15_000;

// ---------- Trames chiffrées ----------

// Une clé par connexion et par sens, tirée du secret et de deux nombres au hasard : une connexion enregistrée puis rejouée ne donne rien.
const keysOf = (secret, a, b) => { const k = Buffer.from(crypto.hkdfSync("sha256", secret, `${a}.${b}`, "drah-tunnel", 64)); return [k.subarray(0, 32), k.subarray(32)]; };

// Trame : longueur, contenu chiffré, sceau. Le numéro de la trame sert de nonce : une trame perdue, doublée ou déplacée est refusée.
function seal(wire, out, inn) {
  let sent = 0n, got = 0n, rest = Buffer.alloc(0), heard = () => {};
  const iv = (n) => { const b = Buffer.alloc(12); b.writeBigUInt64BE(n, 4); return b; };
  const read = (d) => {
    rest = rest.length ? Buffer.concat([rest, d]) : d;
    while (rest.length >= 4) {
      const n = rest.readUInt32BE(0);
      if (n < 16 || n > CHUNK + 16) return wire.destroy();
      if (rest.length < 4 + n) return;
      const body = rest.subarray(4, 4 + n); rest = rest.subarray(4 + n);
      try { const c = crypto.createDecipheriv("aes-256-gcm", inn, iv(got++)); c.setAuthTag(body.subarray(-16)); heard(Buffer.concat([c.update(body.subarray(0, -16)), c.final()])); } catch { return wire.destroy(); }
    }
  };
  wire.on("end", () => wire.destroy()); // l'autre a raccroché : fini, ou coupé
  return {
    write(b) { const c = crypto.createCipheriv("aes-256-gcm", out, iv(sent++)), body = Buffer.concat([c.update(b), c.final(), c.getAuthTag()]), h = Buffer.alloc(4); h.writeUInt32BE(body.length); return wire.write(Buffer.concat([h, body])); },
    listen(fn, head) { heard = fn; wire.on("data", read); if (head?.length) read(head); },
  };
}

// Relie une connexion locale à une ligne chiffrée. Une trame vide annonce la fin d'un sens ; une ligne coupée sans elle coupe la connexion, jamais en silence.
function weld(plain, wire, line, head) {
  let over = 0;
  const end = () => { if (++over === 2) wire.end(); };
  plain.on("data", (d) => { let ok = true; for (let i = 0; i < d.length; i += CHUNK) ok = line.write(d.subarray(i, i + CHUNK)); if (!ok) { plain.pause(); wire.once("drain", () => plain.resume()); } });
  plain.on("end", () => { if (!wire.destroyed) line.write(Buffer.alloc(0)); end(); });
  plain.on("error", () => wire.destroy()); plain.on("close", () => { if (over < 2) wire.destroy(); });
  wire.on("error", () => plain.destroy()); wire.on("close", () => { if (over < 2) plain.destroy(); });
  line.listen((b) => { if (!b.length) { plain.end(); return end(); } if (!plain.write(b)) { wire.pause(); plain.once("drain", () => wire.resume()); } }, head);
  plain.resume();
}

// ---------- Les deux bouts ----------

// Fourni par peers.js : lecture de la configuration, signature et chiffrement de la liaison.
let link = null;
const waits = new Map(); // secret → ligne ouverte par l'invité, chez l'hôte
const asked = new Map(); // demande en attente de l'invité → connexion locale
const lines = new Set(); // { secret, port, mine, wire } : pour tout couper quand un port n'est plus partagé
const doors = new Map(); // « secret:port » → { at, servers, error } : les ports de l'autre, ouverts ici
const calling = new Map(); // secret → ligne de l'invité, chez l'invité

const allowed = (rec, port) => !rec.ended && (rec.ports || []).some((p) => p.port === port);
const track = (secret, port, mine, wire) => { const l = { secret, port, mine, wire }; lines.add(l); wire.on("close", () => lines.delete(l)); };
// Un serveur de développement n'écoute parfois que sur 127.0.0.1 ou que sur ::1. Les deux sont essayés par leur adresse : « localhost » n'en désigne parfois qu'une.
const reach = (host, port) => new Promise((ok, no) => { const s = net.connect({ host, port, allowHalfOpen: true }); s.setNoDelay(true); s.once("connect", () => { s.off("error", no); s.pause(); ok(s); }); s.once("error", no); });
const local = (port) => reach("127.0.0.1", port).catch((e) => reach("::1", port).catch(() => { throw e; }));

// Côté hôte : une connexion de l'invité arrive sur le port de la liaison.
export async function upgrade(req, wire, head) {
  wire.on("error", () => {});
  const no = (code) => wire.end(`HTTP/1.1 ${code} No\r\nconnection: close\r\n\r\n`);
  if (req.url !== PATH) return no(404);
  const { "x-bridge-ts": ts, "x-bridge-sig": sig, "x-bridge-body": body = "" } = req.headers, rec = link.find(ts, body, sig);
  if (!rec) return no(401);
  let ask; try { ask = JSON.parse(link.unseal(rec, body)); } catch { return no(400); }
  if (rec.id && rec.id !== ask.machine) return no(403);
  let plain = null;
  if (ask.kind === "take") { plain = asked.get(ask.id); if (plain?.secret !== rec.secret) return no(404); asked.delete(ask.id); }
  else if (ask.kind === "open") { if (!allowed(rec, ask.port)) return no(403); try { plain = { socket: await local(ask.port), port: ask.port, mine: true }; } catch { return no(502); } }
  else if (ask.kind !== "wait") return no(400);
  if (wire.destroyed) return plain?.socket.destroy();
  const nonce = crypto.randomBytes(16).toString("hex"), [a, b] = keysOf(rec.secret, ask.nonce, nonce), line = seal(wire, b, a);
  wire.setNoDelay(true); wire.setTimeout(0);
  wire.write(`HTTP/1.1 101 Switching Protocols\r\nconnection: Upgrade\r\nupgrade: drah\r\nx-bridge-nonce: ${nonce}\r\n\r\n`);
  if (plain) { track(rec.secret, plain.port, !!plain.mine, wire); return weld(plain.socket, wire, line, head); }
  waits.get(rec.secret)?.wire.destroy();
  waits.set(rec.secret, { wire, line, at: Date.now() });
  wire.on("close", () => { if (waits.get(rec.secret)?.wire === wire) waits.delete(rec.secret); });
  line.listen(() => { const w = waits.get(rec.secret); if (w) w.at = Date.now(); line.write(Buffer.from("{}")); }, head); // il donne signe de vie, on répond
}

// Côté invité : ouvre une ligne vers l'hôte.
const dial = (rec, ask) => new Promise((ok, no) => {
  const nonce = crypto.randomBytes(16).toString("hex"), body = link.seal(rec, JSON.stringify({ ...ask, nonce, machine: link.machine() })), ts = String(Date.now());
  const r = http.request(`${rec.url}${PATH}`, { headers: { connection: "Upgrade", upgrade: "drah", "x-bridge-ts": ts, "x-bridge-sig": link.sign(rec.secret, ts, body), "x-bridge-body": body }, agent: false, timeout: WAIT_MS });
  r.on("timeout", () => r.destroy(new Error("timeout"))); r.on("error", no);
  r.on("response", (res) => { res.resume(); no(new Error(String(res.statusCode))); });
  r.on("upgrade", (res, wire, head) => { wire.on("error", () => {}); wire.setTimeout(0); wire.setNoDelay(true); const [a, b] = keysOf(rec.secret, nonce, res.headers["x-bridge-nonce"]); ok({ wire, line: seal(wire, a, b), head }); });
  r.end();
});

// L'invité qui partage un port garde une ligne ouverte : l'hôte y demande chaque connexion.
async function call(rec) {
  calling.set(rec.secret, {});
  let beat, seen = Date.now();
  const over = () => { clearInterval(beat); calling.delete(rec.secret); };
  try {
    const { wire, line, head } = await dial(rec, { kind: "wait" });
    calling.set(rec.secret, { wire }); wire.on("close", over);
    beat = setInterval(() => { if (Date.now() - seen > 3 * PING_MS) wire.destroy(); else line.write(Buffer.from("{}")); }, PING_MS); beat.unref();
    line.listen(async (b) => {
      seen = Date.now();
      const { id, port } = JSON.parse(b), now = id && link.peers().find((p) => p.secret === rec.secret);
      if (!now || !allowed(now, port)) return;
      let s; try { s = await local(port); } catch { s = null; } // rien ne répond : l'hôte le sait tout de suite, la ligne se ferme
      try { const l = await dial(now, { kind: "take", id }); if (!s) return l.wire.destroy(); track(rec.secret, port, true, l.wire); weld(s, l.wire, l.line, l.head); } catch { s?.destroy(); }
    }, head);
  } catch { over(); }
}

// Une connexion locale vers un port de l'autre.
async function enter(secret, port, s) {
  s.on("error", () => {}); s.pause(); s.setNoDelay(true);
  const rec = link.peers().find((p) => p.secret === secret && !p.ended);
  if (!rec) return s.destroy();
  if (rec.role === "guest") { try { const l = await dial(rec, { kind: "open", port }); if (s.destroyed) return l.wire.destroy(); track(secret, port, false, l.wire); weld(s, l.wire, l.line, l.head); } catch { s.destroy(); } return; }
  const w = waits.get(secret);
  if (!w) return s.destroy();
  const id = crypto.randomBytes(12).toString("hex");
  asked.set(id, { socket: s, secret, port });
  setTimeout(() => { if (asked.delete(id)) s.destroy(); }, WAIT_MS).unref();
  s.once("close", () => asked.delete(id));
  w.line.write(Buffer.from(JSON.stringify({ id, port })));
}

const listen = (host, port, on) => new Promise((ok, no) => { const s = net.createServer({ allowHalfOpen: true, pauseOnConnect: true }, on); s.once("error", no); s.listen(port, host, () => { s.off("error", no); s.on("error", () => {}); ok(s); }); });
// Ouvre un port de l'autre ici, sur cette machine seulement : ni le réseau ni un voisin ne l'atteignent.
async function open(secret, port, at) {
  const key = `${secret}:${port}`, door = { at, servers: [], error: "" };
  doors.set(key, door);
  const on = (s) => enter(secret, port, s);
  try { door.servers.push(await listen("127.0.0.1", at, on)); } catch (e) { door.error = e.code || e.message; return door; }
  if (doors.get(key) !== door) { shut(door); return door; } // refermé entre-temps
  try { door.servers.push(await listen("::1", at, on)); } catch { /* pas d'IPv6, ou déjà pris là : 127.0.0.1 suffit */ }
  return door;
}
const shut = (door) => { for (const s of door.servers) s.close(); };

// Le premier port libre, en commençant par le même : « localhost:8080 » reste vrai des deux côtés quand c'est possible.
export async function freePort(port) {
  for (let p = port; p < port + 50 && p < 65536; p++) if (![...doors.values()].some((d) => d.at === p)) {
    try { for (const h of ["127.0.0.1", "::1"]) await listen(h, p, () => {}).then((s) => new Promise((r) => s.close(r)), (e) => { if (e.code === "EADDRINUSE" || h === "127.0.0.1") throw e; }); return p; } catch { /* pris */ }
  }
  return null;
}

// Met tout en accord avec la configuration : ports à ouvrir ou à refermer, connexions à couper.
export function tick(deps) {
  link = deps;
  const peers = link.peers().filter((p) => p.sealed), want = new Map(peers.filter((p) => !p.ended).flatMap((p) => (p.open || []).map((o) => [`${p.secret}:${o.port}`, { ...o, secret: p.secret }])));
  for (const [k, d] of doors) if (want.get(k)?.at !== d.at) { shut(d); doors.delete(k); }
  for (const [k, o] of want) { const d = doors.get(k); if (!d || (d.error && !d.servers.length)) open(o.secret, o.port, o.at).catch(() => {}); }
  const recs = new Map(peers.map((p) => [p.secret, p]));
  for (const l of lines) { const r = recs.get(l.secret); if (!r || (l.mine ? !allowed(r, l.port) : !want.has(`${l.secret}:${l.port}`))) l.wire.destroy(); }
  for (const [secret, w] of waits) if (!recs.has(secret) || recs.get(secret).ended || Date.now() - w.at > 4 * PING_MS) w.wire.destroy();
  for (const p of peers.filter((x) => x.role === "guest")) { const on = !p.ended && p.ports?.length, c = calling.get(p.secret); if (on && !c) call(p); else if (!on && c) c.wire?.destroy(); }
}
export const doorOf = (secret, port) => doors.get(`${secret}:${port}`);
// Répond-il, ce serveur local ? Pour le dire à celui qui le partage.
export const answers = (port) => local(port).then((s) => { s.destroy(); return true; }, () => false);
