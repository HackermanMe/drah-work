// Demandes d'autorisation des agents hébergés : l'utilisateur répond dans l'interface ou sur Telegram.
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { describeTool } from "./runtime.js";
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

export function decide(id, allow, message) {
  const a = pending.get(id);
  if (!a) return false;
  clearTimeout(a.timer);
  pending.delete(id);
  a.resolve({ allow, message });
  events.emit("change", { decided: { id, allow, agent: a.agent, summary: a.summary } });
  return true;
}

export const list = () => [...pending.values()].map(({ resolve, timer, ...a }) => a);
// L'agent est arrêté ou interrompu : ce qu'il demandait n'attend plus de réponse.
export const drop = (agent) => { for (const a of list()) if (a.agent === agent) decide(a.id, false, tr("Interrupted by the user")); };
