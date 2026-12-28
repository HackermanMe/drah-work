// Votes : les agents tranchent entre eux un choix technique réversible. L'utilisateur voit le résultat et peut le changer.
// Tout est dans le journal des messages : la question (vote), les bulletins (ballot) et le résultat (verdict).
import * as store from "./store.js";
import { quoted, tr, trn } from "./i18n.js";

const VOTE_MS = Number(process.env.DRAH_VOTE_MS) || 10 * 60_000;
export const MAX_VOTERS = 5;

const find = (id) => { const m = store.messageAt(id); return m?.type === "vote" ? m : null; };
const last = (id, type) => store.allMessages().findLast((m) => m.type === type && m.on === id) || null;
export const verdictOf = (id) => last(id, "verdict");

// Un bulletin par agent (le dernier compte). L'auteur a voté pour sa première option en ouvrant le vote.
export function ballotsOf(vote, all = store.allMessages()) {
  const out = new Map([[vote.from, { choice: 0, why: "" }]]);
  for (const m of all) if (m.type === "ballot" && m.on === vote.id && (vote.to.includes(m.from) || m.from === vote.from)) out.set(m.from, { choice: m.choice, why: m.text });
  return out;
}

export function open({ from, project, question, options, voters }) {
  const mode = store.projectInfo(project).votes;
  if (mode === "off") throw new Error("The user turned votes off in this project: ask them with drah_send(to=\"user\", type=\"help\", options=[…]).");
  const q = String(question || "").trim();
  if (!q) throw new Error("question required.");
  const labels = [...new Set((options || []).map((o) => String(o).replace(/\s+/g, " ").trim().slice(0, 120)).filter(Boolean))].slice(0, 4);
  if (labels.length < 2) throw new Error("Give 2 to 4 options, yours first.");
  const team = store.teammates(from).map((a) => a.name), who = [...new Set(voters || [])].filter((v) => v !== from);
  if (!who.length) throw new Error(`voters required: only the agents this choice affects (${team.join(", ") || "no teammates"}).`);
  const unknown = who.filter((v) => !team.includes(v));
  if (unknown.length) throw new Error(`Not in your team: ${unknown.join(", ")}. Teammates: ${team.join(", ") || "none"}.`);
  if (who.length > MAX_VOTERS) throw new Error(`${MAX_VOTERS} voters at most: each voter costs a turn. Keep those this choice really affects.`);
  const mine = pending().find((v) => v.from === from);
  if (mine) throw new Error(`Your vote #${store.refOf(mine.id)} is still open: wait for its result.`);
  return store.send({ from, to: who, type: "vote", text: q, project, options: labels.map((label) => ({ label })), until: new Date(Date.now() + VOTE_MS).toISOString() });
}

export function cast({ from, id, choice, why }) {
  // Sans numéro, ou avec un numéro abîmé : quand un seul vote l'attend, c'est forcément celui-là.
  const mine = store.allMessages().filter((m) => m.type === "vote" && m.to.includes(from) && !verdictOf(m.id) && !ballotsOf(m).has(from));
  const v = find(id) || (mine.length === 1 ? mine[0] : null);
  if (!v) throw new Error(mine.length ? `Which vote? Waiting for you: ${mine.map((m) => `#${store.refOf(m.id)} “${m.text.slice(0, 80)}”`).join(", ")}.` : "No vote is waiting for you.");
  if (!v.to.includes(from) && v.from !== from) throw new Error("You are not one of the voters.");
  if (verdictOf(v.id)) throw new Error("This vote is already closed.");
  const n = v.options.findIndex((o, i) => String(i + 1) === String(choice).trim() || o.label.toLowerCase() === String(choice).trim().toLowerCase());
  if (n < 0) throw new Error(`choice: a number from 1 to ${v.options.length}.`);
  // Le bulletin se lit sous la question ; l'auteur recevra le résultat, pas chaque voix.
  store.send({ from, to: [v.from], quiet: [v.from], type: "ballot", text: String(why || "").replace(/\s+/g, " ").trim().slice(0, 300), on: v.id, choice: n, project: v.project });
  return v;
}

// Votes ouverts sur cette machine (un vote reçu d'une autre machine est clos là-bas).
export function pending(all = store.allMessages()) {
  const closed = new Set(all.filter((m) => m.type === "verdict").map((m) => m.on));
  return all.filter((m) => m.type === "vote" && !m.rid && !closed.has(m.id));
}

function close(v, all) {
  const ballots = ballotsOf(v, all), tally = v.options.map((_, i) => [...ballots.values()].filter((b) => b.choice === i).length);
  const top = Math.max(...tally), choice = tally[0] === top ? 0 : tally.indexOf(top); // égalité : le choix de l'auteur l'emporte
  const label = v.options[choice].label, votes = trn(ballots.size, "{1} of {0} vote", "{1} of {0} votes", tally[choice]);
  const reasons = [...ballots].filter(([n, b]) => b.why && n !== v.from).map(([n, b]) => tr("- {0}: {1} — {2}", n, v.options[b.choice].label, b.why)).join("\n");
  const missing = v.to.filter((n) => !ballots.has(n));
  const head = `${quoted(v.text)} → **${label}** (${votes}${missing.length ? tr(", no answer from {0}", missing.join(", ")) : ""})`;
  if (store.projectInfo(v.project).votes === "advice") {
    store.send({ from: store.SYSTEM, to: [], type: "verdict", advice: true, on: v.id, choice, project: v.project, text: head });
    store.send({ from: v.from, to: ["user"], type: "help", project: v.project, text: tr("{0}\n\nThe team's opinion: {1} ({2}).{3}", v.text, label, votes, reasons ? `\n${reasons}` : ""),
      options: store.cleanChoices(v.options.map((o, i) => ({ label: o.label, recommended: i === choice }))) });
    return;
  }
  // Seul l'auteur est réveillé : il attend la décision pour avancer. Les votants la liront à leur prochain tour.
  store.send({ from: store.SYSTEM, to: [v.from, ...v.to], wake: [v.from], type: "verdict", on: v.id, choice, project: v.project,
    text: tr("Vote closed: {0}. It's decided, apply it.{1}", head, reasons ? `\n${reasons}` : "") });
}

// Clôt les votes complets ou arrivés à échéance.
export function tick(now = Date.now()) {
  const all = store.allMessages();
  for (const v of pending(all)) if (v.to.every((n) => ballotsOf(v, all).has(n)) || Date.parse(v.until) <= now) close(v, all);
}

// L'utilisateur tranche, avant ou après la fin du vote.
export function decide({ id, choice, by = null }) {
  const v = find(id), n = Number(choice), before = v && verdictOf(v.id);
  if (!v?.options[n]) throw new Error(tr("Vote or choice not found."));
  if (before?.choice === n && !before.advice) return before;
  const label = v.options[n].label, changed = before && !before.advice;
  return store.send({ from: "user", by, to: [v.from, ...v.to], ...(changed ? {} : { wake: [v.from] }), type: "verdict", on: v.id, choice: n, project: v.project,
    text: changed ? tr("I changed the decision “{0}”: {1}, instead of {2}. Adapt what you have already done.", v.text, label, v.options[before.choice].label) : tr("I decided “{0}”: {1}. Apply it.", v.text, label) });
}

// Décisions du projet, déduites de la discussion : votes clos et questions auxquelles l'utilisateur a répondu.
export function decisions(project) {
  const all = store.allMessages().filter((m) => (m.project || null) === (project || null)), out = [];
  for (const m of all) {
    if (m.type === "vote") {
      const r = all.findLast((x) => x.type === "verdict" && x.on === m.id);
      if (r && !r.advice) out.push({ id: m.id, ts: r.ts, by: r.from === store.SYSTEM ? "vote" : r.from, from: m.from, question: m.text, answer: m.options[r.choice].label });
    } else if (m.type === "help" && m.to.includes("user")) {
      const r = all.find((x) => x.from === "user" && x.reply_to === m.id && store.isTalk(x));
      if (r) out.push({ id: m.id, ts: r.ts, by: "user", from: m.from, question: m.text, answer: r.text });
    }
  }
  return out.sort((a, b) => b.ts.localeCompare(a.ts));
}
