// Votes : les agents tranchent entre eux un choix technique réversible. L'utilisateur voit le résultat et peut le changer.
// Tout est dans le journal des messages : la question (vote), les bulletins (ballot) et le résultat (verdict).
import * as store from "./store.js";

const VOTE_MS = Number(process.env.BRIDGE_VOTE_MS) || 10 * 60_000;
export const MAX_VOTERS = 5;

const find = (id) => { const m = store.allMessages().find((x) => x.id === Number(id)); return m?.type === "vote" ? m : null; };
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
  if (mode === "off") throw new Error("L'utilisateur a désactivé les votes dans ce projet : pose-lui la question avec bridge_send(to=\"user\", type=\"help\", options=[…]).");
  const q = String(question || "").trim();
  if (!q) throw new Error("question requise.");
  const labels = [...new Set((options || []).map((o) => String(o).replace(/\s+/g, " ").trim().slice(0, 120)).filter(Boolean))].slice(0, 4);
  if (labels.length < 2) throw new Error("Donne 2 à 4 options, la tienne en premier.");
  const team = store.teammates(from).map((a) => a.name), who = [...new Set(voters || [])].filter((v) => v !== from);
  if (!who.length) throw new Error(`voters requis : seulement les agents concernés par ce choix (${team.join(", ") || "aucun coéquipier"}).`);
  const unknown = who.filter((v) => !team.includes(v));
  if (unknown.length) throw new Error(`Pas dans ton équipe : ${unknown.join(", ")}. Coéquipiers : ${team.join(", ") || "aucun"}.`);
  if (who.length > MAX_VOTERS) throw new Error(`${MAX_VOTERS} votants maximum : chaque votant coûte un tour. Garde ceux que ce choix concerne vraiment.`);
  const mine = pending().find((v) => v.from === from);
  if (mine) throw new Error(`Ton vote #${mine.id} est encore ouvert : attends son résultat.`);
  return store.send({ from, to: who, type: "vote", text: q, project, options: labels.map((label) => ({ label })), until: new Date(Date.now() + VOTE_MS).toISOString() });
}

export function cast({ from, id, choice, why }) {
  const v = find(id);
  if (!v) throw new Error(`Vote #${id} introuvable.`);
  if (!v.to.includes(from) && v.from !== from) throw new Error("Tu ne fais pas partie des votants.");
  if (verdictOf(v.id)) throw new Error("Ce vote est déjà clos.");
  const n = Number(choice) - 1;
  if (!v.options[n]) throw new Error(`choice : un numéro de 1 à ${v.options.length}.`);
  // Le bulletin se lit sous la question ; l'auteur recevra le résultat, pas chaque voix.
  store.send({ from, to: [v.from], quiet: [v.from], type: "ballot", text: String(why || "").replace(/\s+/g, " ").trim().slice(0, 300), on: v.id, choice: n, project: v.project });
  return v;
}

// Votes ouverts sur cette machine (un vote reçu d'une autre machine est clos là-bas).
export function pending(all = store.allMessages()) {
  const closed = new Set(all.filter((m) => m.type === "verdict").map((m) => m.on));
  return all.filter((m) => m.type === "vote" && !m.rid && !closed.has(m.id));
}

const count = (n, one, many) => `${n} ${n > 1 ? many : one}`;

function close(v, all) {
  const ballots = ballotsOf(v, all), tally = v.options.map((_, i) => [...ballots.values()].filter((b) => b.choice === i).length);
  const top = Math.max(...tally), choice = tally[0] === top ? 0 : tally.indexOf(top); // égalité : le choix de l'auteur l'emporte
  const label = v.options[choice].label, votes = `${count(tally[choice], "voix", "voix")} sur ${ballots.size}`;
  const reasons = [...ballots].filter(([n, b]) => b.why && n !== v.from).map(([n, b]) => `- ${n} : ${v.options[b.choice].label} — ${b.why}`).join("\n");
  const missing = v.to.filter((n) => !ballots.has(n));
  const head = `« ${v.text} » → **${label}** (${votes}${missing.length ? `, sans réponse de ${missing.join(", ")}` : ""})`;
  if (store.projectInfo(v.project).votes === "advice") {
    store.send({ from: store.SYSTEM, to: [], type: "verdict", advice: true, on: v.id, choice, project: v.project, text: head });
    store.send({ from: v.from, to: ["user"], type: "help", project: v.project, text: `${v.text}\n\nAvis de l'équipe : ${label} (${votes}).${reasons ? `\n${reasons}` : ""}`,
      options: store.cleanChoices(v.options.map((o, i) => ({ label: o.label, recommended: i === choice }))) });
    return;
  }
  // Seul l'auteur est réveillé : il attend la décision pour avancer. Les votants la liront à leur prochain tour.
  store.send({ from: store.SYSTEM, to: [v.from, ...v.to], wake: [v.from], type: "verdict", on: v.id, choice, project: v.project,
    text: `Vote terminé : ${head}. C'est décidé, applique-le.${reasons ? `\n${reasons}` : ""}` });
}

// Clôt les votes complets ou arrivés à échéance.
export function tick(now = Date.now()) {
  const all = store.allMessages();
  for (const v of pending(all)) if (v.to.every((n) => ballotsOf(v, all).has(n)) || Date.parse(v.until) <= now) close(v, all);
}

// L'utilisateur tranche, avant ou après la fin du vote.
export function decide({ id, choice, by = null }) {
  const v = find(id), n = Number(choice), before = v && verdictOf(v.id);
  if (!v?.options[n]) throw new Error("Vote ou choix introuvable.");
  if (before?.choice === n && !before.advice) return before;
  const label = v.options[n].label, changed = before && !before.advice;
  return store.send({ from: "user", by, to: [v.from, ...v.to], ...(changed ? {} : { wake: [v.from] }), type: "verdict", on: v.id, choice: n, project: v.project,
    text: changed ? `J'ai changé la décision « ${v.text} » : ${label}, au lieu de ${v.options[before.choice].label}. Adapte ce que tu as déjà fait.` : `J'ai tranché « ${v.text} » : ${label}. Applique-le.` });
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
