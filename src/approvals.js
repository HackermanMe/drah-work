// Ce qui attend l'accord de l'utilisateur, dans l'interface ou sur Telegram : les actions des agents hébergés, et les demandes venues d'une autre machine.
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import * as store from "./store.js";
import * as peers from "./peers.js";
import { changes } from "./watch.js";
import { describeTool, flushQueue } from "./runtime.js";
import { tr } from "./i18n.js";

export const events = new EventEmitter();
const pending = new Map();
const TIMEOUT_MS = 30 * 60_000;

const preview = (input) => {
  const s = String(input?.command || input?.file_path || input?.url || (Object.keys(input || {}).length ? JSON.stringify(input) : ""));
  return s.length > 400 ? `${s.slice(0, 400)}…` : s;
};

export function request(agent, tool, input) {
  return new Promise((resolve) => {
    const a = { id: crypto.randomBytes(4).toString("hex"), agent, tool, input, summary: describeTool(tool, input || {}), detail: preview(input), ts: new Date().toISOString() };
    const timer = setTimeout(() => decide(a.id, false, tr("No answer within 30 minutes: denied to be safe.")), TIMEOUT_MS);
    pending.set(a.id, { ...a, resolve, timer });
    events.emit("change", { added: a });
  });
}

// ---------- Demandes d'une autre machine : écrites dans la discussion, elles survivent à un redémarrage ----------

let held = { log: null, list: [] }; // relu seulement quand la discussion change
function asked() {
  const all = store.allMessages();
  if (held.log !== all) held = { log: all, list: all.filter((m) => m.held) };
  return held.list.filter((m) => store.ruling(m) === undefined);
}
const mineIn = (m) => m.to.filter((n) => { const a = store.card(n); return a && !a.remote; });
const show = (m) => ({ id: `m${m.id}`, agent: mineIn(m)[0] || m.to[0], tool: "", from: m.from, machine: m.origin || "", summary: m.text.replace(/\s+/g, " ").slice(0, 200), detail: m.text, files: m.files || [], ts: m.ts });

// hour : tout ce qui vient de cette machine passe pendant une heure, ce qui attend déjà compris.
function judge(id, allow, message, hour) {
  const waiting = asked(), m = waiting.find((x) => `m${x.id}` === id);
  if (!m) return false;
  if (allow && hour && m.origin) peers.trust(m.origin, Date.now() + 36e5);
  for (const x of allow && hour ? waiting.filter((y) => y.origin === m.origin) : [m]) {
    store.rule(x.id, allow);
    const t = x.about?.task && store.tasks(x.project).find((y) => y.id === x.about.task), who = mineIn(x)[0];
    // La fiche a été réécrite depuis : l'accord vaut pour ce texte-ci, le nouveau attend le sien.
    if (t?.held && allow && !asked().some((y) => y.about?.task === t.id)) store.updateTask(x.project, t.id, { held: null });
    if (t?.held && !allow) store.updateTask(x.project, t.id, { status: "blocked", comment: message });
    if (!allow && who && x.rid) store.send({ from: who, to: [x.from], type: "answer", reply_to: x.id, auto: true, project: x.project, text: message });
    events.emit("change", { decided: { id: `m${x.id}`, allow, agent: who || x.to[0], summary: show(x).summary } });
  }
  if (allow) flushQueue();
  return true;
}

// Prévient de chaque nouvelle demande. Celles d'avant le démarrage sont déjà affichées.
export function start() {
  let known = new Set(asked().map((m) => m.id));
  changes.on("change", () => {
    try { const now = asked(); for (const m of now) if (!known.has(m.id)) events.emit("change", { added: show(m) }); known = new Set(now.map((m) => m.id)); } catch { /* journal momentanément illisible */ }
  });
}

export function decide(id, allow, message, hour = false) {
  if (String(id).startsWith("m")) return judge(id, allow, message, hour);
  const a = pending.get(id);
  if (!a) return false;
  clearTimeout(a.timer);
  pending.delete(id);
  a.resolve({ allow, message });
  events.emit("change", { decided: { id, allow, agent: a.agent, summary: a.summary } });
  return true;
}

const live = () => [...pending.values()].map(({ resolve, timer, ...a }) => a);
export const list = () => [...live(), ...asked().map(show)];
// L'agent est arrêté ou interrompu : ce qu'il demandait n'attend plus de réponse.
export const drop = (agent) => { for (const a of live()) if (a.agent === agent) decide(a.id, false, tr("Interrupted by the user")); };
