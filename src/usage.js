// Abonnements : part déjà utilisée, limite atteinte, reprise à l'heure dite.
// Une limite vaut pour tous les agents du même abonnement : leurs messages attendent, rien n'est perdu.
import path from "node:path";
import { EventEmitter } from "node:events";
import * as store from "./store.js";

const FILE = path.join(store.DIR, "usage.json");
const RETRY_MS = 30 * 60_000; // heure de reprise inconnue : nouvel essai toutes les demi-heures
const GRACE_MS = Number(process.env.DRAH_GRACE_MS ?? 45_000); // l'heure annoncée est arrondie à la minute
export const events = new EventEmitter();

const read = () => ({ plans: {}, limits: [], ...store.readJson(FILE, {}) });
let S = read();
const save = () => { store.mutate(FILE, {}, (cur) => { for (const k of Object.keys(cur)) delete cur[k]; Object.assign(cur, S); }); events.emit("change"); };

const engineOf = (a) => a?.engine || "claude";
const FAMILY = /opus|sonnet|haiku|fable/;
const familyOf = (a) => FAMILY.exec(a?.model || a?.modelUsed || "")?.[0] || "";
const ms = (t) => (typeof t === "number" && t > 0 ? (t < 1e12 ? t * 1000 : t) : null); // secondes ou millisecondes selon la version

// Fenêtres d'un abonnement : { id, used (0 à 1), until, group? }. `group` : modèles comptés à part dans le même abonnement.
export function set(engine, windows, until = null) {
  const before = S.plans[engine], next = { windows, until };
  if (before ? JSON.stringify({ ...before, at: 0 }) === JSON.stringify({ ...next, at: 0 }) && Date.now() - before.at < 60_000 : !windows.length && !until) return;
  S.plans[engine] = { ...next, at: Date.now() };
  save();
}

// Claude Code donne aussi l'état de l'abonnement à chaque début de session : pourcentage utilisé et heure de remise à zéro. Le reste du temps : quota.js.
export function note(engine, info = {}) {
  const w = info.unifiedWindows || (info.rateLimitType && info.utilization != null ? { [info.rateLimitType]: info } : {});
  const windows = ["five_hour", "seven_day"].filter((id) => w[id]?.utilization != null).map((id) => ({ id, used: Math.min(1, Number(w[id].utilization) || 0), until: ms(w[id].resetsAt) }));
  const until = info.status === "rejected" ? ms(info.resetsAt) : null;
  if (windows.length || until) set(engine, windows.length ? windows : S.plans[engine]?.windows || [], until);
}

// Messages des quatre outils : « You've hit your weekly limit », « usage limit », « exhausted your quota », « Quota limit reached »…
const LIMIT = /\b(hit|reached|exceeded|exhausted)\b[^.\n]{0,50}\b(limit|quota|capacity)\b|\b(limit|quota)\b[^.\n]{0,20}\b(reached|exceeded|exhausted)\b|RESOURCE_EXHAUSTED|out of (AI )?credits|insufficient credits|credits? balance is too low|requires usage credits/i;
export const isLimit = (text, failed = true) => (failed ? LIMIT : /^You(['’]ve| have) hit your [\w ]{0,20}limit/i).test(String(text || ""));

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
// Heure de reprise écrite dans le message : « resets 3:45pm », « resets Mon 12:00am », « try again in 2 hours 15 minutes », « try again at Dec 28th, 2026 9:00 AM ».
export function parseUntil(text, now = Date.now()) {
  const s = String(text || ""), span = /\b(?:in|after)\s+((?:\d+\s*(?:days?|d|hours?|h|minutes?|min|m|seconds?|s)(?=\d|\b)[\s,]*(?:and\s+)?)+)/i.exec(s);
  if (span) {
    let sum = 0;
    for (const [, n, u] of span[1].matchAll(/(\d+)\s*(d|h|m|s)/gi)) sum += Number(n) * { d: 864e5, h: 36e5, m: 6e4, s: 1e3 }[u.toLowerCase()];
    return sum ? now + sum : null;
  }
  const date = /\bat ([A-Z][a-z]{2} \d{1,2})(?:st|nd|rd|th)(, \d{4} \d{1,2}:\d{2} [AP]M)/.exec(s);
  if (date) return Date.parse(date[1] + date[2]) || null;
  const t = /\b(?:resets?|try again)\s+(?:at\s+)?(?:(sun|mon|tue|wed|thu|fri|sat)\w*\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(s);
  if (!t) return null;
  const d = new Date(now);
  d.setHours((Number(t[2]) % 12) + (/pm/i.test(t[4]) ? 12 : 0), Number(t[3] || 0), 0, 0);
  if (t[1]) d.setDate(d.getDate() + ((DAYS.indexOf(t[1].toLowerCase()) - d.getDay() + 7) % 7));
  if (d.getTime() <= now) d.setDate(d.getDate() + (t[1] ? 7 : 1));
  return d.getTime();
}

// Un outil installé peut être refusé par son service (compte non connecté, offre arrêtée) : on ne le propose plus tant qu'il n'a pas répondu.
export const refused = (engine) => S.refused?.[engine] || null;
export function answered(engine, why = null) {
  if ((S.refused?.[engine] || null) === why) return;
  S.refused = { ...S.refused, [engine]: why };
  save();
}

const active = (l, now) => l.until + GRACE_MS > now;
export const limitOf = (a, now = Date.now()) => S.limits.find((l) => l.engine === engineOf(a) && active(l, now) && (!l.scope || familyOf(a) === l.scope)) || null;

// Un tour vient d'échouer sur la limite. Les limites Opus, Sonnet ou Fable ne bloquent que ce modèle ; les autres, tout l'abonnement.
export function hit(a, text, now = Date.now()) {
  const engine = engineOf(a), plan = S.plans[engine], scope = engine === "claude" ? /\b(opus|sonnet|fable)\b[^.\n]{0,12}\blimit/i.exec(text)?.[1].toLowerCase() || "" : "";
  const own = (plan?.windows || []).filter((w) => !w.group), win = (own.find((w) => w.id === (/week/i.test(text) ? "seven_day" : "five_hour")) || own[0])?.until;
  const known = [parseUntil(text, now), plan?.until, scope ? null : win].find((t) => t && t > now);
  const old = S.limits.find((l) => l.engine === engine && l.scope === scope && active(l, now)), until = known || now + RETRY_MS;
  if (old) Object.assign(old, { until, sure: !!known });
  else S.limits = [...S.limits.filter((l) => !(l.engine === engine && l.scope === scope)), { engine, scope, until, sure: !!known, at: now, seen: false }];
  const l = S.limits.find((x) => x.engine === engine && x.scope === scope);
  save();
  if (!old) events.emit("hit", l);
  return l;
}

export function seen(engine, scope = "") { for (const l of S.limits) if (l.engine === engine && l.scope === scope) l.seen = true; save(); }

// Reprise : à l'heure dite, ou tout de suite si l'utilisateur le demande (crédits achetés, autre compte).
export function lift(engine, scope = "") {
  const l = S.limits.find((x) => x.engine === engine && x.scope === scope);
  if (!l) return;
  S.limits = S.limits.filter((x) => x !== l);
  if (S.plans[engine]) S.plans[engine] = { ...S.plans[engine], until: null };
  save();
  events.emit("lifted", l);
}
export function tick(now = Date.now()) { for (const l of [...S.limits]) if (!active(l, now)) lift(l.engine, l.scope); }

// Pour l'interface : une fenêtre dont la remise à zéro est passée repart de zéro.
export function state(now = Date.now()) {
  const plans = Object.fromEntries(Object.entries(S.plans).map(([k, p]) => [k, p.windows.map((w) => (w.until && w.until < now ? { ...w, used: 0, until: null } : w))]));
  const at = Object.fromEntries(Object.entries(S.plans).map(([k, p]) => [k, p.at])); // quand chacun a été relevé
  return { plans, at, limits: S.limits.filter((l) => active(l, now)), refused: Object.fromEntries(Object.entries(S.refused || {}).filter(([, v]) => v)) };
}
