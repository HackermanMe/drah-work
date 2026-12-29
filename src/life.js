// Vie de l'étage : « comment s'est passée ta journée ? », une pique entre collègues, un secret qui fuite, quelqu'un qui répond, les autres qui rient.
// Un seul appel court à un petit modèle écrit toute la scène, à partir de ce que chacun a vraiment fait. Les agents ne sont ni réveillés ni dérangés,
// et rien de tout ça n'entre dans leurs conversations de travail : elles seraient relues, donc payées, à chaque étape.
import fs from "node:fs";
import path from "node:path";
import * as store from "./store.js";
import * as runtime from "./runtime.js";
import * as presence from "./presence.js";
import * as approvals from "./approvals.js";
import * as usage from "./usage.js";
import { installed } from "./engines.js";
import { light, off } from "./models.js";
import { attempt } from "./review.js";
import { language } from "./i18n.js";

const FILE = path.join(store.DIR, "life.json"), ROOM = path.join(store.DIR, "life"); // dossier vide : celui qui écrit la scène n'a rien à lire
const PACE = Number(process.env.DRAH_LIFE_PACE ?? 1); // 0 dans les tests : pas d'attente entre deux répliques
const DAY = 18 * 36e5, FOLLOW = 15 * 60_000, MAX_A_DAY = 5;
const pause = (ms) => new Promise((r) => setTimeout(r, ms * PACE));
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const clip = (s, n) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };

// ---------- Est-ce du bavardage ? ----------

// Premier tri, gratuit : le modèle qui écrit la scène a le dernier mot, et rend à l'agent tout message qui demande du travail.
const CHAT = new RegExp(["\\bca va\\b", "\\bcomment (tu |vous |on )?(vas|va|allez|allons)\\b", "\\b(ta|votre|la|vos) (journee|semaine|matinee|soiree|nuit|vie|week-?end)", "\\bquoi de (neuf|beau)\\b", "\\b(blague|potin|ragot|secret|anecdote|vanne)s?\\b", "\\braconte", "\\bfatigue", "\\b(cafe|pause|ambiance)\\b",
  "^(salut|coucou|bonjour|bonsoir|hello|hey|hi|yo|merci|bravo|bien joue|super (boulot|travail)|haha|mdr|lol|thanks|thank you|well done|nice work|good (morning|evening|night|job))\\b.{0,24}$", "\\b(bonne|joyeux|joyeuse) (nuit|journee|soiree|annee|noel|fetes)", "\\bhow (are|r) (you|u|y'?all|things)\\b", "\\bhow('s| is| was| did| has)( your| the| it| everyone)", "\\bwhat'?s (up|new)\\b", "\\b(joke|gossip|rumou?r|tell me (a|something|about your))\\b", "\\b(tired|coffee|happy new year|merry christmas)\\b"].join("|"));
const WORK = /[`{}<>=;\\]|https?:|\w\.\w|#\d|\w\/\w|\b(corrige|ajoute|modifie|supprime|cree|lance|teste|commite?|push|deploie|installe|refais|implemente|fix|add|remove|create|implement|run|deploy|build|refactor|install|update)\b/;
export function smallTalk(m, all = store.allMessages()) {
  if (m.from !== "user" || m.type !== "request" || m.auto || m.about || m.back || m.files || m.skills || !m.project || m.text.length > 220) return false;
  const crew = m.to.map((n) => store.agent(n)), first = m.reply_to && all.find((x) => x.id === m.reply_to);
  if (!crew.length || !crew.every((a) => a?.hosted && !a.remote && a.project === m.project) || (first && !first.fun)) return false;
  if (all.some((x) => x.type === "help" && m.to.includes(x.from) && store.isOpenQuestion(x, all.filter((y) => y.id !== m.id)))) return false; // il attend une décision : ce message y répond peut-être
  const text = m.text.normalize("NFD").replace(/\p{M}/gu, "").replace(/’/g, "'").toLowerCase().trim();
  if (WORK.test(text)) return false;
  const before = all.findLast((x) => x.id < m.id && x.project === m.project && store.isTalk(x));
  return CHAT.test(text) || !!first?.fun || (!!before?.fun && m.id / 1000 - Date.parse(before.ts) < FOLLOW);
}

// ---------- Ce que chacun a vraiment fait ----------

// Un caractère par agent, toujours le même : il se reconnaît d'une scène à l'autre.
const TEMPERS = ["deadpan, never laughs at own jokes", "theatrical, makes a big deal of small things", "hopeless optimist", "grumbles, then helps anyway", "competitive about tiny things", "dreamy, a bit elsewhere", "loves terrible puns", "tidy to the point of obsession", "curious, always knows the gossip", "superstitious about deployments", "claims to be calm, is not", "proud of the smallest thing"];
const temper = (name) => TEMPERS[[...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % TEMPERS.length];
const labelOf = (a) => a.label || a.name;
const mins = (ms) => (ms < 90_000 ? "a minute" : ms < 5_400_000 ? `${Math.round(ms / 60_000)} min` : `${Math.round(ms / 36e5)} h`);

function day(a, whole) {
  const since = Date.now() - DAY, recent = (d) => Date.parse(d || "") > since, all = store.tasks(a.project).filter((t) => t.assignee === a.name || t.with?.includes(a.name));
  const done = all.filter((t) => t.status === "done" && recent(t.updated)), open = all.filter((t) => ["doing", "review", "blocked"].includes(t.status));
  const acts = store.activity(a.name, 600).filter((x) => recent(x.ts)), turns = acts.filter((x) => x.kind === "turn"), tools = acts.filter((x) => x.kind === "tool");
  const edited = new Set(tools.filter((x) => /Edit|Write/.test(x.tool)).map((x) => path.basename(String(x.input?.file_path || ""))).filter(Boolean)), runs = tools.filter((x) => /Bash|PowerShell/.test(x.tool)).length;
  const said = whole ? store.allMessages().filter((m) => m.from === a.name && m.to.includes("user") && m.project === a.project && !m.fun && store.isTalk(m) && recent(m.ts)).slice(-3) : [];
  return [
    ...done.slice(whole ? -6 : -2).map((t) => `finished “${clip(t.title, 90)}”${whole && t.comment ? ` (${clip(t.comment, 200)})` : ""}${t.round > 1 ? `, sent back ${t.round - 1} time(s) first` : ""}`),
    ...open.slice(0, whole ? 3 : 1).map((t) => `${{ doing: "working on", review: "waiting for a review of", blocked: "stuck on" }[t.status]} “${clip(t.title, 90)}”`),
    ...said.map((m) => `told the user: “${clip(m.text, 200)}”`),
    turns.length && `${turns.length} turn(s) of work, ${mins(turns.reduce((n, x) => n + (x.ms || 0), 0))} in all${runs ? `, ${runs} command(s) run` : ""}${edited.size ? `, files touched: ${[...edited].slice(0, 5).join(", ")}` : ""}`,
  ].filter(Boolean);
}
const busyToday = (a) => day(a, false).length > 0;

// ---------- La scène ----------

// Tirées au sort, sans reprendre les dernières : deux scènes de suite ne se ressemblent pas.
const SPARKS = ["someone lets slip a harmless secret about a teammate, who denies it badly", "a very petty complaint about the office coffee machine turns into a trial", "a friendly bet between two teammates about something from today's work", "someone reads a teammate's file name out loud like poetry", "a teammate brags about a tiny thing, another one deflates it kindly", "someone admits a silly superstition before closing a card", "an argument about who talks to the rubber duck the most",
  "someone found a note left on their desk and suspects a teammate", "a terrible pun about one of today's cards, and the room judges it", "someone announces a brand new office rule that suits only them", "a teammate got caught talking to the robot vacuum", "someone compares each teammate to a kitchen appliance", "an absurd rumour about why a teammate was so quiet today", "someone pretends to retire, for four minutes", "two teammates discover they have the same guilty pleasure", "someone asks for a serious opinion on a completely useless subject", "someone thanks a teammate for real, and it gets awkward", "somebody's lunch has disappeared from the office fridge"];
const TWISTS = ["nobody laughs except the one who made the joke", "the quietest one has the last word", "one of them laughs far too long", "someone misunderstands everything", "it ends abruptly: back to work", "", "", "", ""];

const system = () => `You write the small talk of a software team: a user and their AI coding agents, colleagues in a small pixel-art office, in their group chat. You give each agent their voice.

Answer with one JSON object and nothing else:
{"work": false, "lines": [{"from": "handle", "to": "user" or "handle", "text": "…"}, {"from": "handle", "on": 1, "react": "😂"}]}
"on" is the position of the line reacted to, starting at 1. A reaction is one emoji and has no text.

- If the user's message asks for work, a decision, or a precise fact about the code or the project, or answers a question about work: {"work": true, "lines": []}. When in doubt, that. Asking how they are, how the day went or what is new is small talk, not work.
- Work is serious: what an agent says about its day comes only from the facts given. Never invent a finished task, a bug, a number, a result or a promise of work. Nothing done today? It says so simply.
- A joke never says or hints that some work is wrong, broken, late, missing, untested or not deployed: the user could believe it. Only the serious answer talks about the state of the work.
- The jokes are obviously jokes: habits, tastes, coffee, pride, the office. A "secret" is harmless and playful. Never about someone's looks, origin, gender, religion, politics, health or love life; never humiliating, never about the user.
- Real chat: short, spoken, one idea per line, 1 to 20 words except for the serious answer. Mention a teammate as @handle. At most one emoji per line, most lines have none. No quotation marks around lines, no stage directions, no narrator. Each one sounds different. A temper colours a voice from underneath: never name it, never use its words, and let it show in one line out of two at most.
- Funny because it is precise and unexpected, not because it is loud. No explanation of the joke.
- Write in ${language()}, as native speakers would.`;

const who = (a, whole) => `- @${a.name}${labelOf(a) !== a.name ? ` (called ${labelOf(a)})` : ""}${a.role || a.job ? `, ${clip(a.role || a.job, 80)}` : ""}. Temper: ${temper(a.name)}. ${day(a, whole).map((x) => `\n  · ${x}`).join("") || "Nothing on record today."}`;

// question : le message de l'utilisateur, ou rien quand la scène part toute seule.
function script(project, question, spark) {
  const crew = store.agents().filter((a) => a.hosted && !a.remote && a.project === project), asked = question ? crew.filter((a) => question.to.includes(a.name)) : [];
  const others = crew.filter((a) => !asked.includes(a)).sort((a, b) => busyToday(b) - busyToday(a) || Math.random() - 0.5).slice(0, question ? 4 : 5), cast = [...asked.slice(0, 5), ...others];
  const talk = store.allMessages().filter((m) => m.project === project && m.fun && m.text && (!question || m.id < question.id)).slice(-8), me = store.settings().me?.label;
  const joke = pick(["none", "tease", "tease", "secret", "secret"]), alone = cast.length < 2;
  const scene = question ? `${me ? `${clip(me, 40)} (the user)` : "The user"} writes to ${asked.map((a) => `@${a.name}`).join(", ")}:
“${question.text}”

First, ${asked.length > 1 ? "each agent asked answers" : `@${asked[0].name} answers`} the user, truthfully and with warmth: one to three sentences, in its own voice. A thank-you or a greeting deserves one short line, or just a reaction ("on": 0).
${alone ? "Nobody else is in the office: a bit of self-mockery is welcome, no teammate is mentioned." : joke === "none" ? "Then nothing, or a single light remark from a teammate, unless the user asked for a joke, a story or a secret." : `Then, in the same line or right after, it ${joke === "tease" ? "teases a teammate kindly" : "lets slip a harmless little secret about a teammate"}, mentioned by @handle. That teammate answers back, and the others laugh, each in their own way: a reaction, or three words. 3 to 6 lines in all. If the user only said thanks or hello, keep it to 1 or 2.`}`
    : `Nobody asked anything: a small moment of office life starts by itself, between teammates. Idea: ${SPARKS[spark]}.${pick(TWISTS.map((t) => t && ` Twist: ${t}.`))}
3 to 6 lines, reactions included. Nobody writes to the user: "to" is a teammate. The day's work is only background: play the idea, do not go through the tasks.`;
  return { cast, prompt: `It is ${new Date().toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}.

The team, and what is on record for today:
${cast.map((a) => who(a, asked.includes(a))).join("\n")}
${talk.length ? `
Latest small talk, never to be repeated (continue it only if the user's message does):
${talk.map((m) => `- ${m.from}: ${clip(m.text, 160)}`).join("\n")}
` : ""}
${scene}` };
}

// Qui l'écrit : un petit modèle d'un abonnement libre. Claude d'abord, parce qu'il démarre vite ; sinon celui auquel il reste le plus.
const writer = () => {
  const engine = installed("claude") && !off("claude") && !usage.refused("claude") && !usage.limitOf({ engine: "claude", model: "haiku" }) ? "claude" : runtime.freest("claude");
  return engine && { engine, ...light(engine) };
};

async function write(id, project, question, spark) {
  const w = writer();
  if (!w) return null;
  const { cast, prompt } = script(project, question, spark);
  fs.mkdirSync(ROOM, { recursive: true });
  const { data, cost } = await attempt(id, { cwd: ROOM, prompt, system: system(), timeout: 45_000 }, w);
  const payer = store.agent(cast[0]?.name);
  if (cost && payer) store.upsertAgent(payer.name, { cost: (payer.cost || 0) + cost });
  if (data.work !== false || !Array.isArray(data.lines)) return null;
  const known = (n) => { const s = String(n || "").replace(/^@/, "").toLowerCase(); return s === "user" ? "user" : cast.find((a) => a.name === s || labelOf(a).toLowerCase() === s)?.name; };
  return data.lines.slice(0, 8).map((l) => ({ from: known(l.from), to: known(l.to), text: clip(l.text, 600), on: Number(l.on), react: store.isEmoji(l.react) ? l.react : "" })).filter((l) => l.from && l.from !== "user" && (l.react || l.text));
}

// Les répliques tombent une à une, au rythme de quelqu'un qui écrit. quiet : personne n'est réveillé, et aucune ne sera remise à un agent plus tard.
async function play(project, lines, question) {
  const said = [];
  for (const [i, l] of lines.entries()) {
    if (!store.exists(l.from)) { said.push(null); continue; }
    if (l.react) {
      const on = l.on === 0 && question ? question : said[l.on - 1] || said.findLast(Boolean);
      said.push(null);
      if (!on || on.from === l.from) continue;
      await pause(600 + Math.random() * 1200);
      store.send({ from: l.from, to: [on.from], type: "react", text: l.react, on: on.id, project, wake: [], quiet: [on.from].filter((n) => n !== "user"), fun: true });
      continue;
    }
    const h = runtime.get(l.from), last = said.findLast(Boolean), user = question && (l.to === "user" || (!last && question.to.includes(l.from))), to = user ? "user" : l.to && l.to !== l.from && l.to !== "user" ? l.to : last && last.from !== l.from ? last.from : lines.find((x) => x.from !== l.from)?.from;
    if (!to) { said.push(null); continue; }
    if (i) { h.setTyping(to); await pause(900 + Math.min(4000, l.text.length * 45) + Math.random() * 900); h.setTyping(null); }
    // Question venue du téléphone : toute la scène y arrive, pas seulement la réponse.
    said.push(store.send({ from: l.from, to: question?.via === "telegram" && !user ? ["user", to] : [to], type: user ? "answer" : "info", text: l.text, project, wake: [], quiet: user ? [] : [to], fun: true,
      reply_to: user && !said.some((m) => m?.from === l.from) ? question.id : null }));
  }
}

// ---------- Quand l'utilisateur bavarde ----------

const held = new Map(); // message → true : la scène s'écrit ; false : c'était du travail, l'agent le reçoit comme d'habitude
export function holds(m) {
  if (m.from !== "user") return false;
  if (held.has(m.id)) return held.get(m.id);
  const yes = smallTalk(m) && !!writer();
  held.set(m.id, yes);
  if (yes) void answer(m);
  return yes;
}
async function answer(m) {
  const first = runtime.get(m.to[0]);
  let lines = null;
  first.setTyping("user");
  try { lines = await write(`life-${m.id}`, m.project, m); } catch (e) { console.log(new Date().toISOString(), "[life]", e.message); }
  first.setTyping(null);
  if (!lines?.length) { held.set(m.id, false); return runtime.flushQueue(); }
  for (const n of m.to) store.markRead(n, [m.id]);
  await play(m.project, lines, m);
}

// ---------- Quand la scène part toute seule ----------

const today = () => new Date().toDateString();
const next = () => Date.now() + (35 + Math.random() ** 2 * 200) * 60_000; // de 35 minutes à 4 heures, plus souvent tôt que tard
let playing = false;
// L'utilisateur est là, rien ne l'attend, et l'équipe a travaillé depuis la dernière fois : personne ne paie pour un étage vide.
export async function tick(now = Date.now()) {
  const s = store.readJson(FILE, {});
  if (!s.next) return store.writeJson(FILE, { ...s, next: next() });
  if (playing || now < s.next || presence.away(now) || (s.day === today() && s.count >= MAX_A_DAY)) return;
  const all = store.allMessages(), crew = store.agents().filter((a) => a.hosted && !a.remote && a.project);
  const floors = [...new Set(crew.map((a) => a.project))].filter((p) => {
    const here = crew.filter((a) => a.project === p), names = here.map((a) => a.name), last = all.findLast((m) => m.project === p && m.from === "user");
    return here.length > 1 && !(last && now - Date.parse(last.ts) < 90_000) && !approvals.list().some((a) => names.includes(a.agent))
      && !all.slice(-2000).some((m) => m.type === "help" && m.project === p && store.isOpenQuestion(m, all)) && here.some((a) => store.activity(a.name, 1).some((x) => Date.parse(x.ts) > Math.max(s.at || 0, now - 2 * 36e5)));
  });
  if (!floors.length || !writer()) return;
  const project = pick(floors), used = s.used || [], spark = pick(SPARKS.map((_, i) => i).filter((i) => !used.includes(i)));
  playing = true;
  store.writeJson(FILE, { next: next(), at: now, day: today(), count: (s.day === today() ? s.count : 0) + 1, used: [...used, spark].slice(-10) });
  try { const lines = await write("life", project, null, spark); if (lines?.length > 1) await play(project, lines); } catch (e) { console.log(new Date().toISOString(), "[life]", e.message); } finally { playing = false; }
}

export function start() {
  runtime.chat.holds = holds;
  setInterval(() => void tick().catch((e) => console.log(new Date().toISOString(), "[life]", e.message)), 60_000).unref();
}
