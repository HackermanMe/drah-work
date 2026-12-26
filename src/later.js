// Messages programmés : un agent se fait réveiller plus tard au lieu d'attendre en consommant ; l'utilisateur envoie à l'heure dite.
import path from "node:path";
import * as store from "./store.js";
import { tr } from "./i18n.js";

const FILE = path.join(store.DIR, "later.json");
const MAX_BY_AGENT = 5;
export const REPEATS = ["", "day", "weekday", "week"];

export const list = (project) => store.readJson(FILE, []).filter((x) => project === undefined || (x.project || null) === (project || null));

export function add({ to, text, at, every = "", by, project = null }) {
  const when = new Date(at);
  if (Number.isNaN(when.getTime())) throw new Error(tr("Invalid date."));
  if (!String(text || "").trim()) throw new Error(tr("Empty message."));
  if (!REPEATS.includes(every)) throw new Error(tr("Unknown repeat."));
  const entry = { id: Date.now() * 100 + Math.floor(Math.random() * 100), at: when.toISOString(), every, to: [].concat(to), text: String(text).trim(), by, project, created: new Date().toISOString() };
  return store.mutate(FILE, [], (all) => {
    if (by !== "user" && all.filter((x) => x.by === by).length >= MAX_BY_AGENT) throw new Error(`You already have ${MAX_BY_AGENT} reminders waiting.`);
    all.push(entry);
    return entry;
  });
}

export const remove = (id) => store.mutate(FILE, [], (all) => { const i = all.findIndex((x) => x.id === Number(id)); return i < 0 ? null : all.splice(i, 1)[0]; });

// Prochaine occurrence, à la même heure locale. Celles manquées pendant un arrêt ne sont envoyées qu'une fois.
export function nextTime(at, every, now = Date.now()) {
  const d = new Date(at);
  do {
    d.setDate(d.getDate() + (every === "week" ? 7 : 1));
  } while (d.getTime() <= now || (every === "weekday" && [0, 6].includes(d.getDay())));
  return d.toISOString();
}

export function tick(now = Date.now()) {
  if (!list().some((x) => Date.parse(x.at) <= now)) return;
  const due = store.mutate(FILE, [], (all) => {
    const out = all.filter((x) => Date.parse(x.at) <= now).map((x) => ({ ...x }));
    for (const x of out) { const i = all.findIndex((y) => y.id === x.id); if (x.every) all[i].at = nextTime(x.at, x.every, now); else all.splice(i, 1); }
    return out;
  });
  for (const x of due) {
    if (x.by === "user") store.send({ from: "user", to: x.to, text: x.text, project: x.project });
    else if (store.exists(x.by)) store.send({ from: store.SYSTEM, to: x.to, type: "request", auto: true, project: x.project, text: tr("Reminder you set: {0}", x.text) });
  }
}
