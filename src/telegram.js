// Pont Telegram : l'équipe dans une conversation, sur le téléphone. Messages, fichiers, vocaux, réactions et décisions passent dans les deux sens.
// Le chat relié peut être un groupe à plusieurs humains : chacun est invité par un code et peut suivre des agents.
// Tourne dans le processus qui héberge le hub (une seule instance sur la machine).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import * as store from "./store.js";
import * as runtime from "./runtime.js";
import * as approvals from "./approvals.js";
import * as presence from "./presence.js";
import * as votes from "./votes.js";
import * as usage from "./usage.js";
import { transcribe } from "./transcribe.js";
import { changes, watch } from "./watch.js";
import { clip, esc, fromEntities, fromRich, fromRichText, mdEsc, needsRich, split, toHtml, toRich } from "./telegram-text.js";
import { inFrench, tr, trn, when } from "./i18n.js";

const CFG = path.join(store.DIR, "telegram.json");
const LINKS = path.join(store.DIR, "telegram-links.json");
const BASE = process.env.DRAH_TELEGRAM_API || "https://api.telegram.org";
const RETRY_MS = Number(process.env.DRAH_RETRY_MS) || 5000; // réseau coupé : délai avant de réessayer
const MAX_IN = 20 * 1024 * 1024; // limite de Telegram pour ce qu'un bot peut recevoir

export const config = () => { try { return JSON.parse(fs.readFileSync(CFG, "utf8")); } catch { return {}; } };
const save = (patch) => { const c = { ...config(), ...patch }; fs.writeFileSync(CFG, JSON.stringify(c, null, 2)); return c; };
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// refused : Telegram a répondu non, réessayer ne changerait rien. Sinon c'est le réseau.
async function call(token, method, body = {}, { timeout = 35_000, patient = true } = {}) {
  const form = body instanceof FormData;
  const r = await fetch(`${BASE}/bot${token}/${method}`, { method: "POST", headers: form ? {} : { "content-type": "application/json" }, body: form ? body : JSON.stringify(body), signal: AbortSignal.timeout(timeout) });
  if (r.status >= 500) throw new Error(tr("Telegram isn't answering ({0})", r.status));
  const j = await r.json(), wait = j.parameters?.retry_after;
  if (j.ok) return j.result;
  if (patient && wait <= 60) { await pause(wait * 1000); return call(token, method, body, { timeout, patient: false }); }
  throw Object.assign(new Error(j.description || tr("Telegram {0} failed", method)), { refused: true });
}

// ---------- Réglage et personnes ----------

// Appelé par `drah telegram <token>` : vérifie le jeton et prépare l'appairage.
export async function configure(token) {
  const me = await call(token, "getMe", {}, { timeout: 15_000 });
  const pairCode = crypto.randomBytes(3).toString("hex");
  save({ token, bot: me.username, pairCode, chatId: null, humans: [], invites: [], menu: 0, mirror: config().mirror ?? false });
  return { bot: me.username, pairCode, readsGroups: !!me.can_read_all_group_messages };
}

// Code d'invitation à usage unique : la personne l'envoie dans le chat relié (« /start <code> ») pour parler aux agents.
export function invite() {
  const c = config();
  if (!c.chatId) throw new Error("Relie d'abord Telegram (drah telegram <jeton>).");
  if (c.chatId > 0) throw new Error(tr("Telegram is linked to your private chat: link a group instead to invite someone."));
  const code = crypto.randomBytes(3).toString("hex");
  save({ invites: [...(c.invites || []), code].slice(-10) });
  return { bot: c.bot, code };
}

// Retire une personne invitée : effet immédiat, et les codes non utilisés sont annulés.
// Jamais la dernière : sans liste, humanOf accepterait tout le monde.
export function removeHuman(id) {
  const c = config(), humans = c.humans || [];
  const h = humans.find((x) => x.id === Number(id));
  if (!h) throw new Error(tr("This person isn't on the list."));
  if (humans.length < 2) throw new Error(tr("This is the last linked person: disconnect Telegram instead."));
  save({ humans: humans.filter((x) => x !== h), invites: [] });
  return h;
}

const who = (u) => ({ id: u.id, name: [u.first_name, u.last_name].filter(Boolean).join(" ") || u.username || String(u.id), username: u.username || null });
// Ancienne configuration (chat privé sans liste) : le propriétaire du chat est le seul humain.
export const humanOf = (c, u) => (!(c.humans || []).length ? (u ? who(u) : null) : c.humans.find((h) => h.id === u?.id) || null);
const tag = (h) => (h.username ? `@${h.username}` : h.name);
const followers = (c, agent) => (c.humans || []).filter((h) => (h.follows || []).includes(agent));

export const disable = () => { for (const f of [CFG, LINKS]) try { fs.rmSync(f); } catch { /* déjà désactivé */ } };
export const setMirror = (on) => save({ mirror: on });

// ---------- Liens entre messages Telegram et messages de l'équipe ----------

// Une réponse ou une réaction retrouve son message, même après un redémarrage. cards : boutons encore affichés (question ou vote → message Telegram).
let links = new Map(), cards = new Map(), latest = 0; // latest : dernier message de la conversation
const loadLinks = () => { let l = {}; try { l = store.readJson(LINKS, {}); } catch { /* illisible : on repart sans */ } links = new Map(l.links || []); cards = new Map(l.cards || []); };
const saveLinks = () => { while (links.size > 600) links.delete(links.keys().next().value); try { fs.writeFileSync(LINKS, JSON.stringify({ links: [...links], cards: [...cards].slice(-60) })); } catch { /* le prochain message réessaiera */ } };
const link = (tg, id) => { links.set(tg, id); latest = Math.max(latest, tg); saveLinks(); };
const byId = (id) => (id ? store.allMessages().find((m) => m.id === Number(id)) : null) || null;
const toTg = (id) => (id ? [...links].find(([, x]) => x === id)?.[0] : null) || null;

// ---------- Ce qu'on envoie ----------

const nameOf = (n) => (n === "user" ? tr("you") : n === store.REVIEWER ? tr("Reviewer") : n === store.SYSTEM ? "Drah Work" : n.startsWith("user@") ? n.slice(5) : store.card(n)?.label || n);
// Dans un texte, le nom que l'utilisateur lui a donné. Sans @ : Telegram en ferait un lien vers un inconnu qui porte ce nom.
const withNames = (s) => String(s).split(/(```[\s\S]*?```|`[^`\n]*`)/).map((x, i) => (i % 2 ? x : x.replace(/(?<![\w@])@([a-z0-9][a-z0-9-]*)/gi, (as, n) => { const l = store.card(n.toLowerCase())?.label; return l ? mdEsc(l) : as; }))).join("");
const projectName = (p) => store.projectInfo(p).label || p;
const VERB = { help: ["🙋", "asks you"], question: ["❓", "asks you"], done: ["✅", "is done"], bug: ["🐞", "reports a problem"] };

// Première ligne d'un message : qui parle, et pourquoi si ce n'est pas une simple réponse.
const headline = (icon, name, tail = "") => ({ html: `${icon ? `${icon} ` : ""}<b>${esc(name)}</b>${esc(tail)}`, md: `${icon ? `${icon} ` : ""}**${mdEsc(name)}**${mdEsc(tail)}`, plain: `${icon ? `${icon} ` : ""}${name}${tail}` });
function headOf(m, ping = []) {
  const mine = m.to.includes("user"), [icon, verb] = (mine && VERB[m.type]) || ["", ""];
  return headline(icon, nameOf(m.from), `${verb && ` ${tr(verb)}`}${mine ? "" : ` → ${m.to.map(nameOf).join(", ") || tr("the team")}`}${m.project && Object.keys(store.projects()).length > 1 ? ` · ${projectName(m.project)}` : ""}${ping.length ? ` · ${ping.join(" ")}` : ""}`);
}

const rowsOf = (buttons, n) => buttons.reduce((rows, b, i) => { if (i % n) rows.at(-1).push(b); else rows.push([b]); return rows; }, []);
const button = (text, data, style) => ({ text, callback_data: data, ...(style ? { style } : {}) });

// Un bouton par réponse, la conseillée en bleu. Les réponses longues ou expliquées sont d'abord écrites en entier.
function choicesOf(m) {
  const long = m.options.some((o) => o.detail || o.label.length > 30), short = m.options.every((o) => o.label.length <= 12);
  return {
    text: long ? `\n\n${m.options.map((o, i) => `${i + 1}. **${mdEsc(o.label)}**${o.recommended ? tr(" (recommended)") : ""}${o.detail ? `\n${o.detail}` : ""}`).join("\n")}` : "",
    keyboard: rowsOf(m.options.map((o, i) => button(long ? `${i + 1}. ${clip(o.label, 38)}` : `${o.label}${o.recommended && !short ? tr(" (recommended)") : ""}`, `re:${m.id}:${i}`, o.recommended && "primary")), short && m.options.length === 2 ? 2 : 1),
  };
}

const KIND = [[/\.gif$/i, "animation"], [/\.(png|jpe?g|webp)$/i, "photo"], [/\.mp4$/i, "video"], [/\.(ogg|oga|opus)$/i, "voice"], [/\.(mp3|m4a)$/i, "audio"]];
const kindOf = (f) => { const k = KIND.find(([re]) => re.test(f))?.[1] || "document"; return k === "photo" && fs.statSync(f).size > 9e6 ? "document" : k; };

function toForm(fields, files) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  for (const [k, f] of Object.entries(files)) form.set(k, new Blob([fs.readFileSync(f)]), store.shownName(f));
  return form;
}
async function sendFile(token, fields, file) {
  const kind = kindOf(file), go = (k) => call(token, `send${k[0].toUpperCase()}${k.slice(1)}`, toForm(fields, { [k]: file }), { timeout: 120_000 });
  try { return await go(kind); } catch (e) { if (kind === "document" || !e.refused) throw e; return go("document"); } // image trop haute, son d'un autre format…
}
const sendAlbum = (token, fields, files, caption = {}) => call(token, "sendMediaGroup",
  toForm({ ...fields, media: files.map((f, i) => ({ type: kindOf(f), media: `attach://f${i}`, ...(i ? {} : caption) })) }, Object.fromEntries(files.map((f, i) => [`f${i}`, f]))), { timeout: 180_000 });

async function sendText(token, fields, head, text, markup) {
  if (needsRich(text)) try {
    return [await call(token, "sendRichMessage", { ...fields, rich_message: { markdown: clip([head?.md, toRich(text)].filter(Boolean).join("\n\n"), 32_000) }, ...markup })];
  } catch (e) { if (!e.refused) throw e; }
  const parts = split(text), shown = parts.length ? parts.slice(0, 4) : [""], out = [];
  for (const [i, part] of shown.entries()) {
    const last = i === shown.length - 1, base = { ...fields, ...(last ? markup : {}), link_preview_options: { is_disabled: true } };
    const lines = (head, body) => [i ? "" : head, body, last && parts.length > shown.length ? tr("… The rest is in Drah Work.") : ""].filter(Boolean).join("\n");
    out.push(await call(token, "sendMessage", { ...base, parse_mode: "HTML", text: lines(head?.html, toHtml(part)) })
      .catch((e) => { if (!e.refused) throw e; return call(token, "sendMessage", { ...base, text: lines(head?.plain, part) }); })); // mise en forme refusée : le texte tel quel
  }
  return out;
}

// Un message et ses fichiers : une seule bulle quand le texte tient en légende, sinon le texte puis les fichiers. Renvoie les messages créés.
async function post(c, { head = null, text = "", files = [], keyboard = null, reply = null, silent = false }) {
  const fields = { chat_id: c.chatId, ...(silent ? { disable_notification: true } : {}), ...(reply ? { reply_parameters: { message_id: reply, allow_sending_without_reply: true } } : {}) };
  const markup = keyboard?.length ? { reply_markup: { inline_keyboard: keyboard } } : {}, out = [];
  const html = [head?.html, toHtml(text)].filter(Boolean).join("\n"), caption = { caption: html, parse_mode: "HTML" };
  const seen = files.filter((f) => ["photo", "video"].includes(kindOf(f))).slice(0, 10);
  let rest = files;
  if (seen.length && html.length <= 1000 && !needsRich(text) && (seen.length === 1 || !keyboard)) try {
    out.push(...[].concat(seen.length > 1 ? await sendAlbum(c.token, fields, seen, caption) : await sendFile(c.token, { ...fields, ...caption, ...markup }, seen[0])));
    rest = files.filter((f) => !seen.includes(f));
  } catch (e) { if (!e.refused) throw e; }
  if (!out.length) out.push(...await sendText(c.token, fields, head, text, markup));
  try { // le texte est arrivé : un fichier qui échoue ne le fait pas repartir
    const album = rest.filter((f) => seen.includes(f));
    if (album.length > 1) try { out.push(...await sendAlbum(c.token, fields, album)); rest = rest.filter((f) => !album.includes(f)); } catch (e) { if (!e.refused) throw e; }
    for (const f of rest) out.push(await sendFile(c.token, fields, f));
  } catch { /* le fichier reste dans l'interface */ }
  return out;
}

// Émojis que Telegram accepte en réaction : les plus courants des agents qui n'y sont pas sont remplacés par un proche.
const NEAR = { "✅": "👌", "☑": "👌", "✔": "👌", "🚀": "🔥", "😂": "🤣", "🙌": "👏", "💪": "👍", "😊": "😁", "🎯": "💯", "❌": "👎", "👋": "🤗", "☕": "👌" };
const forTelegram = (e) => { const bare = e.replace(/[\uFE0F\u{1F3FB}-\u{1F3FF}]/gu, ""); return NEAR[bare] || bare; };
const fromTelegram = (e) => (/^\p{Extended_Pictographic}$/u.test(e) && !/\p{Emoji_Presentation}/u.test(e) ? `${e}\uFE0F` : e); // « ❤ » en couleur

// ---------- Ce qu'on reçoit ----------

// Photos, vidéos et fichiers d'un message, y compris ceux glissés entre les paragraphes d'un message riche.
function mediaOf(x) {
  const [f, name] = x.photo?.length ? [x.photo.at(-1), "photo.jpg"] : x.animation ? [x.animation, "animation.mp4"] : x.video ? [x.video, "video.mp4"] : x.video_note ? [x.video_note, "video.mp4"] : x.audio ? [x.audio, "audio.mp3"] : x.document ? [x.document, "document.txt"] : [];
  const inside = [...(x.rich_message?.blocks || x.blocks || []), ...(x.items || []).flatMap((i) => i.blocks || [])].flatMap(mediaOf);
  return f ? [{ id: f.file_id, size: f.file_size || 0, name: !f.file_name ? name : path.extname(f.file_name) ? f.file_name : `${f.file_name}.txt` }, ...inside] : inside;
}
async function download(c, f) {
  if (f.size > MAX_IN) throw new Error(tr("Telegram limits what a bot receives to 20 MB. Drop it in Drah Work."));
  const { file_path } = await call(c.token, "getFile", { file_id: f.id }, { timeout: 15_000 });
  const r = await fetch(`${BASE}/file/bot${c.token}/${file_path}`, { signal: AbortSignal.timeout(90_000) });
  if (!r.ok) throw new Error(tr("download failed ({0})", r.status));
  return store.saveAttachment(f.name, Buffer.from(await r.arrayBuffer()), MAX_IN);
}

// Avec qui il parlait il y a moins d'une heure : sa dernière demande et le dernier message reçu désignent la même personne, sinon on demande.
function lastContacts() {
  const all = store.allMessages().slice(-400).filter((m) => store.isTalk(m) && !m.auto && Date.now() - Date.parse(m.ts) < 3_600_000 && (m.from === "user" || m.to.includes("user")));
  const people = (m) => (m ? (m.from === "user" ? m.to : [m.from]).filter((n) => store.card(n)) : []), a = people(all.at(-1)), b = people(all.findLast((m) => m.from === "user"));
  return { sure: a.length && (!b.length || (b.length === a.length && a.every((n) => b.includes(n)))) ? a : [], maybe: [...new Set([...a, ...b])] };
}

const STATE = { idle: ["🟢", "available"], paused: ["🟢", "available"], starting: ["🟡", "starting"], busy: ["🟠", "working"], disconnected: ["⚪️", "disconnected"], offline: ["⚪️", "offline"] };
const canStart = (a) => !a.remote && a.status === "offline";
const handle40 = (a) => a.name.length <= 40; // un bouton porte 64 octets au plus

const limitText = (a) => { const l = a.hosted && !a.remote && a.status !== "busy" && usage.limitOf(a); return l ? tr("plan limit, back {0}", when(l.until)) : ""; };
// Part utilisée, par abonnement : ce qu'il reste ne se devine pas du téléphone.
const shares = (engines) => { const plans = usage.state().plans; return [...new Set(engines)].flatMap((id) => { const l = (plans[id] || []).filter((q) => !q.group); return l.length ? [tr("{0} at {1}%", runtime.engineOf(id).name, Math.round(Math.max(...l.map((q) => q.used)) * 100))] : []; }); };
const named = (names) => names.map((n) => `**${mdEsc(nameOf(n))}**`).join(names.length === 2 ? tr(" and ") : ", ");
function teamView() {
  const by = new Map(), used = shares(store.agents().filter((a) => a.hosted && !a.remote).map((a) => a.engine || "claude"));
  for (const a of store.agents()) if (a.project || a.status !== "offline") by.set(a.project, [...(by.get(a.project) || []), a]);
  const list = [...by.values()].flat().filter(handle40);
  return {
    text: ([...by].map(([p, l]) => `**${p ? mdEsc(projectName(p)) : tr("No project")}**\n${l.map((a) => `${STATE[a.status][0]} ${mdEsc(nameOf(a.name))}${nameOf(a.name) === a.name ? "" : ` (\`@${a.name}\`)`} : ${limitText(a) || mdEsc(a.status === "busy" && a.now ? a.now : tr(STATE[a.status][1]))}`).join("\n")}`).join("\n\n") || tr("Nobody yet: install a first agent in Drah Work.")) + (used.length ? `\n\n_${used.length > 1 ? tr("Plans used") : tr("Plan used")} : ${used.join(", ")}_` : ""),
    keyboard: rowsOf([...list.filter((a) => a.hosted && a.status === "busy").map((a) => button(tr("⏹ Stop {0}", nameOf(a.name)), `stop:${a.name}`)), ...list.filter(canStart).map((a) => button(tr("▶ Start {0}", nameOf(a.name)), `go:${a.name}`))].slice(0, 8), 2),
  };
}

const STEPS = [["review", "To approve"], ["doing", "In progress"], ["blocked", "Blocked"], ["todo", "To do"]];
const boardView = () => Object.keys(store.projects()).map((p) => {
  const all = store.tasks(p), parts = STEPS.map(([s, title]) => { const l = all.filter((t) => t.status === s); return l.length ? `_${tr(title)}_\n${l.slice(0, 8).map((t) => `- ${mdEsc(t.title)}${t.assignee ? ` · ${mdEsc(nameOf(t.assignee))}` : ""}`).join("\n")}${l.length > 8 ? tr("\n- and {0} more", l.length - 8) : ""}` : ""; }).filter(Boolean);
  return parts.length ? `**${mdEsc(projectName(p))}**\n${parts.join("\n")}` : "";
}).filter(Boolean).join("\n\n") || tr("No tasks waiting.");

const MENU = () => `2${inFrench() ? "fr" : "en"}`; // à augmenter quand la liste change
// Chaque commande marche sous ses deux noms ; le menu montre celui de la langue du moment.
const COMMANDS = [["agents", "agents", "Who is doing what"], ["tasks", "taches", "Where the work stands"], ["stop", "stop", "Stop someone"], ["follow", "suivre", "Be mentioned when an agent needs help"], ["people", "humains", "Who can talk to the agents"], ["help", "aide", "How it works"]];
const commandMenu = () => COMMANDS.map(([en, fr, description]) => ({ command: inFrench() ? fr : en, description: tr(description) }));
const helpText = (group) => tr("**Write as you would in any chat.**\n{0}\n\n- **Reply** to a message to answer whoever wrote it\n- **React** to say you've seen it, without waking anyone{1}\n- Photos, files and **voice notes** go both ways\n\n/agents · /tasks · /stop", group ? tr("Start with `@name`, or reply to an agent's message: I don't read the rest.") : tr("Your message goes to the last person you were talking to. `@name` picks someone, `@all` the whole team."), group ? tr(" (make me an administrator so I can see reactions)") : "");

let running = false;
export function startTelegram() {
  if (running) return;
  running = true;
  loadLinks();
  let token = null, updateId = 0, offset = store.readFrom(0).offset;
  let held = []; // questions retenues pendant que l'utilisateur est devant l'interface
  const asks = new Map(), dictations = new Map(), albums = new Map(); // « À qui ? » en attente, vocaux à écrire, photos d'un même envoi
  const by = (c, human) => ((c.humans || []).length > 1 ? human.name : null);
  const quietly = (p) => p.catch(() => null);
  const note = (c, text, more = {}) => quietly(post(c, { text, ...more }));
  const mark = (c, tg, emoji) => quietly(call(c.token, "setMessageReaction", { chat_id: c.chatId, message_id: tg, reaction: emoji ? [{ type: "emoji", emoji: forTelegram(emoji) }] : [] }));

  // ---------- Vers Telegram ----------

  const fromPhone = (id) => { const m = byId(id); return m?.from === "user" && m.via === "telegram"; };

  // « Seulement quand je suis loin » : devant l'interface, seules les réponses à un message écrit depuis le téléphone partent.
  // Les questions restées ouvertes suivent dès qu'il s'éloigne.
  function choose(msgs) {
    if (!store.settings().awayOnly) return msgs;
    if (presence.away()) { const late = held.filter((m) => store.isOpenQuestion(m)); held = []; return [...late, ...msgs]; }
    const now = msgs.filter((m) => m.from === "user" || m.type === "react" || fromPhone(m.reply_to));
    held.push(...msgs.filter((m) => m.type === "help" && m.to.includes("user") && !now.includes(m)));
    return now;
  }

  // Question réglée ou décision changée, ici ou dans l'interface : les boutons laissent place au choix retenu.
  async function settle(c, m) {
    for (const [id, tg] of [...cards]) {
      const q = byId(id), label = m.type === "verdict" ? m.on === id && q?.options[m.choice]?.label : q?.type === "help" && !store.isOpenQuestion(q) && (store.allMessages().find((x) => x.from === "user" && x.reply_to === id && store.isTalk(x))?.text || tr("Answered"));
      if (!label) continue;
      cards.delete(id);
      saveLinks();
      const edit = (keyboard) => call(c.token, "editMessageReplyMarkup", { chat_id: c.chatId, message_id: tg, reply_markup: { inline_keyboard: keyboard } });
      await quietly(edit([[{ text: `✓ ${clip(label.replace(/\s+/g, " "), 40)}`, disabled: {} }]]).catch(() => edit([])));
    }
  }

  async function forward(c, m) {
    if (m.type === "react") { const tg = m.from !== "user" && byId(m.on)?.from === "user" && toTg(m.on); if (tg) await mark(c, tg, m.off ? null : m.text); return; }
    if (m.from === "user") return settle(c, m);
    if (m.type === "ballot") return;
    if (m.type === "verdict") { // l'équipe a tranché seule : le résultat, et de quoi en changer
      const v = !m.advice && byId(m.on);
      if (!v?.options?.[m.choice]) return;
      const lines = [...votes.ballotsOf(v)].map(([n, b]) => `- ${mdEsc(nameOf(n))} : ${mdEsc(v.options[b.choice].label)}${b.why ? ` (${b.why})` : ""}`);
      const [sent] = await post(c, { head: headline("🗳️", tr("Vote closed"), m.project && Object.keys(store.projects()).length > 1 ? ` · ${projectName(m.project)}` : ""), text: `${v.text}\n**${mdEsc(v.options[m.choice].label)}**\n\n${lines.join("\n")}`, silent: true,
        keyboard: v.options.flatMap((o, i) => (i === m.choice ? [] : [[button(clip(tr("{0} instead", o.label), 44), `vote:${v.id}:${i}`)]])) });
      cards.set(v.id, sent.message_id);
      return link(sent.message_id, v.id);
    }
    const mine = m.to.includes("user");
    if (!mine && !(c.mirror && m.project)) return;
    // Qui mentionner : l'humain à qui l'agent répond, sinon ceux qui suivent cet agent quand il a besoin d'aide.
    const asked = mine && byId(m.reply_to), person = asked?.by && (c.humans || []).filter((h) => h.name === asked.by);
    const ping = mine ? (person || (["help", "question", "bug"].includes(m.type) ? followers(c, m.from) : [])).map(tag) : [];
    const choice = mine && m.options?.length && store.isOpenQuestion(m) ? choicesOf(m) : null, head = headOf(m, ping);
    const files = (m.files || []).filter((f) => store.isAttachment(f) && fs.existsSync(f)).slice(0, 20);
    const reply = toTg(m.reply_to), quote = reply && (c.chatId < 0 || reply !== latest) ? reply : null; // en privé, inutile de citer le message juste au-dessus
    if (!mine) { // échange entre agents : court, silencieux, replié s'il est long
      const text = withNames(store.named(m.about ? m.text.split("\n")[0] : m.text, m.project)), body = toHtml(text), folded = body.length > 500 ? `<blockquote expandable>${clip(body.replace(/<[^>]+>/g, ""), 3500).replace(/&[a-z]*…$/, "…")}</blockquote>` : body;
      const sent = await call(c.token, "sendMessage", { chat_id: c.chatId, disable_notification: true, parse_mode: "HTML", link_preview_options: { is_disabled: true }, text: `${head.html}\n${folded}`, ...(reply ? { reply_parameters: { message_id: reply, allow_sending_without_reply: true } } : {}) });
      return link(sent.message_id, m.id);
    }
    const sent = await post(c, { head, text: `${withNames(store.named(m.text, m.project))}${choice?.text || ""}`, files, keyboard: choice?.keyboard, reply: quote, silent: m.type === "info" });
    if (choice) cards.set(m.id, sent.find((x) => x.reply_markup)?.message_id || sent.at(-1).message_id);
    for (const s of sent) link(s.message_id, m.id);
  }

  // Réseau coupé : les messages attendent et repartent dans l'ordre.
  const outbox = [];
  let sending = false, notBefore = 0;
  async function pump() {
    if (sending || Date.now() < notBefore) return;
    sending = true;
    try {
      const c = config(), r = store.readFrom(offset);
      offset = r.offset;
      if (!c.token || !c.chatId) { outbox.length = 0; return; }
      outbox.push(...choose(r.msgs));
      outbox.splice(0, outbox.length - 100);
      while (outbox.length) {
        try { await forward(c, outbox[0]); } catch (e) { if (!e.refused) { notBefore = Date.now() + RETRY_MS; setTimeout(pump, RETRY_MS + 20).unref(); break; } }
        outbox.shift();
      }
    } catch { /* journal momentanément illisible */ } finally { sending = false; }
    if (store.logSize() > offset && Date.now() >= notBefore) setImmediate(pump); // arrivés pendant l'envoi
  }
  changes.on("change", pump);
  watch();

  // Limite d'abonnement : qui attend, jusqu'à quand, et un bouton pour passer sur un autre outil. Les agents bloqués ensemble sont annoncés ensemble.
  const told = () => { const c = config(); return c.token && c.chatId && !(store.settings().awayOnly && !presence.away()) ? c : null; };
  usage.events.on("hit", (l) => setTimeout(() => {
    const c = told(), now = runtime.subscriptions().limits.find((x) => x.engine === l.engine && x.scope === l.scope), names = now?.waiting || [], used = shares(now?.others || []);
    if (!c || !now || (store.settings().relay && !now.agents.length)) return; // un autre abonnement a déjà pris la suite
    void note(c, tr("⏳ **Your {0} plan has reached its limit.**\n{1} {2}. Nothing is lost.{3}", runtime.engineOf(l.engine).name, names.length ? trn(names.length, "{1} will pick up again on its own", "{1} will pick up again on their own", named(names)) : tr("Work will pick up again on its own"), when(l.until), used.length ? tr("\nAlready used: {0}.", used.join(", ")) : ""),
      { keyboard: now.others.map((id) => [button(tr("Switch to {0}", runtime.engineOf(id).name), `lim:${l.engine}:${l.scope}:${id}`)]) });
  }, 1500).unref());
  usage.events.on("lifted", (l) => {
    const c = told(), label = runtime.engineOf(l.engine).name, names = store.agents().filter((a) => a.hosted && !a.remote && (a.engine || "claude") === l.engine && store.shouldWake(store.unread(a.name), a.name)).map((a) => a.name);
    const back = runtime.subscriptions().back.find((x) => x.engine === l.engine)?.agents || [];
    if (!c || !(names.length || back.length)) return;
    void note(c, tr("✅ **Your {0} plan is available again.**{1}{2}", label, names.length ? `\n${trn(names.length, "{1} picks up again.", "{1} pick up again.", named(names))}` : "", back.length ? `\n${tr("Put {0} back on it?", named(back))}` : ""),
      { silent: !back.length, keyboard: back.length ? [[button(tr("Put back on {0}", label), `back:${l.engine}`, "primary")], [button(tr("Leave it as it is"), `stay:${l.engine}`)]] : null });
  });

  // Réponse en train de s'écrire à un message envoyé du téléphone : elle apparaît au fil des mots, avec un bouton pour l'arrêter.
  let live = null, noDraftUntil = 0;
  runtime.events.on("agent", (e) => {
    if (e.type !== "draft") return;
    if (e.text === null) { if (live?.agent === e.agent) { clearTimeout(live.timer); live = null; } return; }
    if (live && live.agent !== e.agent) return; // une seule à la fois
    live ??= { agent: e.agent, id: (Date.now() % 2e9) + 1, at: 0, timer: null, phone: store.allMessages().findLast((m) => m.from === "user" && m.to.includes(e.agent) && store.isTalk(m))?.via === "telegram" };
    if (!live.phone) return;
    live.text = e.text;
    live.timer ??= setTimeout(show, Math.max(0, live.at + 1000 - Date.now()), live);
  });
  async function show(l) {
    const c = config(), head = headline("", nameOf(l.agent));
    Object.assign(l, { timer: null, at: Date.now() });
    if (l !== live || !c.token || !c.chatId) return;
    if (c.chatId < 0 || Date.now() < noDraftUntil) { l.at += 3500; return void quietly(call(c.token, "sendChatAction", { chat_id: c.chatId, action: "typing" }, { patient: false })); }
    const base = { chat_id: c.chatId, draft_id: l.id, can_stop: true };
    try {
      if (needsRich(l.text)) await call(c.token, "sendRichMessageDraft", { ...base, rich_message: { markdown: clip(`${head.md}\n\n${toRich(l.text)}`, 32_000) } }, { patient: false });
      else await call(c.token, "sendMessageDraft", { ...base, parse_mode: "HTML", text: `${head.html}\n${toHtml(l.text)}` }, { patient: false });
    } catch (e) { if (e.refused) noDraftUntil = Date.now() + 600_000; }
  }

  // ---------- Depuis Telegram ----------

  // Transmet aux agents. Un 👀 sous le message suffit comme accusé de réception ; on n'écrit que s'il doit attendre.
  async function deliver(c, { to, project, text, files = [], voice = null, replied = null, human, tg }) {
    const asked = replied?.to.includes("user") && ["question", "help"].includes(replied.type);
    const m = store.send({ from: "user", to, text, project, reply_to: replied?.id || null, type: asked ? "answer" : "request", files, voice, via: "telegram", by: by(c, human) });
    link(tg, m.id);
    await mark(c, tg, "👀");
    const late = m.to.map((n) => store.agent(n)).filter((a) => a && (["offline", "disconnected"].includes(a.status) || runtime.overBudget(a)));
    if (late.length) await note(c, late.map((a) => tr("**{0}** {1}: your message is waiting.", mdEsc(nameOf(a.name)), runtime.overBudget(a) ? tr("has reached its budget") : a.remote ? tr("is on a machine that is off") : a.status === "offline" ? tr("isn't running") : tr("is disconnected (`/mcp` in its session)"))).join("\n"),
      { reply: tg, keyboard: rowsOf(late.filter((a) => canStart(a) && handle40(a)).map((a) => button(tr("▶ Start {0}", nameOf(a.name)), `go:${a.name}`)), 2) });
    return m;
  }

  // Destinataire sûr, ou seul agent : on envoie. Sinon un bouton par personne, les plus probables d'abord.
  async function hand(c, p) {
    if (p.to.length) return deliver(c, p);
    const list = [...new Set([...lastContacts().maybe, ...store.agents().filter((a) => a.project || a.status !== "offline").map((a) => a.name)])].slice(0, 8);
    if (!list.length) return note(c, tr("Nobody yet: install a first agent in Drah Work."), { reply: p.tg });
    if (list.length === 1) return deliver(c, { ...p, to: list, project: p.project || store.agent(list[0])?.project || null });
    const sent = await note(c, tr("Who is it for?"), { reply: p.tg, silent: true, keyboard: rowsOf(list.map((n, i) => button(nameOf(n), `to:${i}`)), 2) });
    if (sent) asks.set(sent[0].message_id, { ...p, list });
    return null;
  }

  // À qui : les @mentions, sinon l'auteur du message auquel on répond, sinon la personne avec qui on parlait.
  function route(text, replied, group) {
    const projs = Object.keys(store.projects()), word = text.match(/@(?:all|tous)\s+([a-z0-9-]+)/i)?.[1]?.toLowerCase();
    const project = replied?.project || (projs.includes(word) ? word : projs.length === 1 ? projs[0] : null);
    let to = store.mentionsIn(text, project).filter((t) => t !== "user");
    if (!to.length && replied) to = (replied.from === "user" ? replied.to : [replied.from]).filter((n) => store.card(n));
    if (!to.length && !group) to = lastContacts().sure;
    return { to, project: replied?.project || store.agent(to[0])?.project || project };
  }

  // Vocal : écrit par une fenêtre ouverte de l'interface, sinon on demande le texte. L'enregistrement reste à écouter dans la discussion.
  async function hear(c, msg, p) {
    const voice = { file: await download(c, { id: msg.voice.file_id, size: msg.voice.file_size || 0, name: "voice.ogg" }), seconds: Math.round(msg.voice.duration || 0), peaks: [] };
    if (p.text) return hand(c, { ...p, voice });
    await mark(c, p.tg, "✍");
    const heard = await transcribe(voice);
    if (!heard) {
      await mark(c, p.tg, null);
      const [sent] = await call(c.token, "sendMessage", { chat_id: c.chatId, reply_parameters: { message_id: p.tg, allow_sending_without_reply: true }, reply_markup: { force_reply: true, input_field_placeholder: tr("What you say") },
        text: tr("Voice note received, but no Drah Work window is open to write it out. Reply here with what you said: your keyboard's microphone writes it for you.") }).then((m) => [m], () => []);
      for (const id of [sent?.message_id, p.tg]) if (id) dictations.set(id, { ...p, voice });
      return;
    }
    const m = await hand(c, { ...p, text: heard.text, voice: { ...voice, peaks: heard.peaks || [] } });
    // Ce qui a été compris, sous le vocal : répondre à ce message corrige.
    const [echo] = (await quietly(call(c.token, "sendMessage", { chat_id: c.chatId, disable_notification: true, parse_mode: "HTML", text: `<blockquote expandable>${esc(clip(heard.text, 3800))}</blockquote>`, reply_parameters: { message_id: p.tg, allow_sending_without_reply: true } }).then((x) => [x]))) || [];
    if (echo && m) link(echo.message_id, m.id);
  }

  async function take(c, msgs, human, group) {
    const first = msgs[0], said = msgs.find((m) => m.caption || m.text || m.rich_message) || first, tg = first.message_id, above = first.reply_to_message?.message_id;
    const bot = c.bot && new RegExp(`(^|\\s)@${c.bot}\\b`, "i"), full = said.rich_message ? fromRich(said.rich_message.blocks) : fromEntities(said.text || said.caption || "", said.entities || said.caption_entities);
    const called = !!bot && bot.test(full), text = (called ? full.replace(bot, "$1") : full).trim(), owed = dictations.get(above);
    if (owed && text) { for (const [k, v] of dictations) if (v.voice === owed.voice) dictations.delete(k); return hand(c, { ...owed, text, tg }); }
    const replied = byId(links.get(above)), r = route(text, replied, group && !called);
    if (group && !called && !r.to.length) return; // discussion entre humains
    if (first.sticker) { if (replied && first.sticker.emoji) try { store.react({ from: "user", on: replied.id, emoji: fromTelegram(first.sticker.emoji), by: by(c, human) }); } catch { /* émoji inconnu */ } return; }
    const quote = first.quote && (first.quote.text || fromRichText(first.quote.rich_texts)), p = { ...r, replied, human, tg };
    const words = quote && text ? `${quote.trim().replace(/^/gm, "> ")}\n\n${text}` : text;
    if (first.voice) return void hear(c, first, { ...p, text: words }).catch((e) => note(c, tr("I couldn't take your voice note: {0}", e.message), { reply: tg })); // sans bloquer les messages suivants
    const files = [], lost = [];
    for (const f of msgs.flatMap(mediaOf)) try { files.push(await download(c, f)); } catch (e) { lost.push(`\`${f.name}\` : ${e.message}`); }
    if (lost.length) await note(c, tr("Not passed on:\n{0}", lost.map((l) => `- ${l}`).join("\n")), { reply: tg });
    if (!words && !files.length) return ["location", "contact", "poll", "venue", "story", "checklist"].some((k) => first[k]) ? note(c, tr("I pass on text, photos, files and voice notes."), { reply: tg }) : null;
    await hand(c, { ...p, text: words || (files.length > 1 ? tr("Attached files.") : tr("Attached file.")), files });
  }

  const stopped = (names) => trn(names.length, "⏹ {1} is stopping.", "⏹ {1} are stopping.", names.map((n) => `**${mdEsc(nameOf(n))}**`).join(", "));
  async function command(c, text, human) {
    const [cmd] = text.split(/\s/), group = c.chatId < 0;
    if (["/start", "/aide", "/help"].includes(cmd)) await note(c, helpText(group));
    else if (cmd === "/agents") await note(c, teamView().text, { keyboard: teamView().keyboard });
    else if (["/tasks", "/taches"].includes(cmd)) await note(c, boardView());
    else if (["/people", "/humains"].includes(cmd)) await note(c, (c.humans || []).map((h) => `- ${mdEsc(h.name)}${h.follows?.length ? tr(" follows {0}", h.follows.map(nameOf).join(", ")) : ""}`).join("\n") || tr("Nobody."));
    else if (["/follow", "/suivre"].includes(cmd)) {
      const names = store.mentionsIn(text, null).filter((t) => t !== "user");
      save({ humans: (c.humans?.length ? c.humans : [{ ...human, follows: [] }]).map((h) => (h.id === human.id ? { ...h, follows: names } : h)) });
      await note(c, names.length ? tr("You will be mentioned when {0} needs a human.", names.map((n) => `**${mdEsc(nameOf(n))}**`).join(", ")) : tr("You no longer follow anyone. To follow someone: `/follow @name`"));
    } else if (cmd === "/stop") {
      const busy = store.agents().filter((a) => a.hosted && !a.remote && a.status === "busy"), named = store.mentionsIn(text, null), who = named.length ? busy.filter((a) => named.includes(a.name)) : busy.length === 1 ? busy : [];
      for (const a of who) runtime.get(a.name).interrupt();
      if (who.length) await note(c, stopped(who.map((a) => a.name)));
      else await note(c, busy.length ? tr("Who should stop?") : tr("Nobody is working right now."), { keyboard: rowsOf(busy.filter(handle40).slice(0, 8).map((a) => button(nameOf(a.name), `stop:${a.name}`)), 2) });
    } else return false;
    return true;
  }

  async function handle(msg, c) {
    if (!msg?.chat) return;
    const group = /group$/.test(msg.chat.type), text = (msg.text || "").trim().replace(/^(\/\w+)@\w+/, "$1"); // dans un groupe : « /start@nom_du_bot »
    if (!c.chatId) { // tout autre chat est ignoré tant que l'appairage n'est pas fait
      if (!c.pairCode || text !== `/start ${c.pairCode}`) return;
      links.clear();
      cards.clear();
      const paired = save({ chatId: msg.chat.id, pairCode: null, humans: [who(msg.from)], invites: [] });
      return note(paired, tr("✓ Linked to Drah Work.\n\n{0}", helpText(group)));
    }
    if (msg.chat.id !== c.chatId) return;
    if (msg.migrate_to_chat_id) { links.clear(); cards.clear(); save({ chatId: msg.migrate_to_chat_id }); return; } // le groupe est devenu un « supergroupe »
    latest = Math.max(latest, msg.message_id);
    const invited = text.match(/^\/start ([0-9a-f]{6})$/)?.[1];
    if (invited && (c.invites || []).includes(invited)) {
      const h = who(msg.from);
      save({ humans: [...(c.humans || []).filter((x) => x.id !== h.id), { ...h, follows: [] }], invites: c.invites.filter((x) => x !== invited) });
      return note(c, tr("✓ **{0}** can talk to the agents.\n\n{1}", mdEsc(h.name), helpText(group)));
    }
    const human = humanOf(c, msg.from);
    if (!human) return; // membre du groupe non invité : ignoré
    if (!(c.humans || []).length && !group) save({ humans: [{ ...human, follows: [] }] }); // ancienne configuration en chat privé : son propriétaire
    if (text.startsWith("/") && await command(config(), text, human)) return;
    if (!msg.media_group_id) return take(c, [msg], human, group);
    // Plusieurs photos envoyées d'un coup arrivent une par une : elles forment un seul message.
    const a = albums.get(msg.media_group_id) || { msgs: [] };
    albums.set(msg.media_group_id, a);
    a.msgs.push(msg);
    clearTimeout(a.timer);
    a.timer = setTimeout(() => { albums.delete(msg.media_group_id); quietly(take(config(), a.msgs, human, group)); }, 900);
  }

  function reacted(r, c) {
    const human = r.chat.id === c.chatId && r.user && humanOf(c, r.user), on = links.get(r.message_id);
    if (!human || !on) return;
    const list = (l) => (l || []).filter((x) => x.type === "emoji").map((x) => fromTelegram(x.emoji)), was = list(r.old_reaction), now = list(r.new_reaction);
    for (const [emojis, off] of [[was.filter((e) => !now.includes(e)), true], [now.filter((e) => !was.includes(e)), false]]) for (const emoji of emojis) try { store.react({ from: "user", on, emoji, off, by: by(c, human) }); } catch { /* message sans réaction possible */ }
  }

  // Autorisations : une demande d'agent arrive avec deux boutons ; la réponse débloque l'agent.
  const approvalMsgs = new Map(), decidedBy = new Map();
  approvals.events.on("change", async ({ added, decided }) => {
    const c = config();
    if (!c.token || !c.chatId) return;
    try {
      if (added) {
        const ping = followers(c, added.agent).map(tag), detail = !added.detail || added.detail === added.summary ? "" : `\n<pre>${esc(clip(added.detail, 900))}</pre>`;
        const sent = await call(c.token, "sendMessage", { chat_id: c.chatId, parse_mode: "HTML", text: added.from ? tr("🔐 From the computer <b>{0}</b>, {1} writes to <b>{2}</b>{3}\n<pre>{4}</pre>", esc(added.machine), esc(nameOf(added.from)), esc(nameOf(added.agent)), ping.length ? ` · ${esc(ping.join(" "))}` : "", esc(clip(added.detail, 2500)))
            : tr("🔐 <b>{0}</b> asks for your approval{1}\n{2}{3}", esc(nameOf(added.agent)), ping.length ? ` · ${esc(ping.join(" "))}` : "", esc(added.summary), detail),
          reply_markup: { inline_keyboard: [[button(tr("Allow"), `ok:${added.id}`, "success"), button(tr("Deny"), `no:${added.id}`, "danger")], ...(added.machine ? [[button(tr("Allow everything from {0} for 1 h", added.machine), `hr:${added.id}`)]] : [])] } });
        approvalMsgs.set(added.id, sent.message_id);
      }
      if (decided && approvalMsgs.has(decided.id)) {
        const person = decidedBy.get(decided.id);
        await call(c.token, "editMessageText", { chat_id: c.chatId, message_id: approvalMsgs.get(decided.id), text: `${decided.allow ? tr("✅ Allowed") : tr("⛔ Denied")}${person ? tr(" by {0}", person) : ""} : ${nameOf(decided.agent)}, ${decided.summary}` });
        decidedBy.delete(decided.id);
        approvalMsgs.delete(decided.id);
      }
    } catch { /* réseau : la demande reste visible dans l'interface */ }
  });

  async function onCallback(cb, c) {
    if (cb.message?.chat?.id !== c.chatId) return;
    const human = humanOf(c, cb.from), tg = cb.message.message_id, [verb, id, n, x] = String(cb.data || "").split(":");
    const toast = (text) => quietly(call(c.token, "answerCallbackQuery", { callback_query_id: cb.id, text }));
    if (!human) return toast(tr("Only invited people can decide."));
    if (verb === "re") {
      const q = byId(id), choice = q?.options?.[Number(n)], open = choice && store.isOpenQuestion(q);
      if (open) store.send({ from: "user", to: [q.from], text: choice.label, type: "answer", project: q.project, reply_to: q.id, via: "telegram", by: by(c, human) });
      return toast(open ? tr("Sent to {0}.", nameOf(q.from)) : tr("Already answered."));
    }
    if (verb === "vote") try { return toast(tr("Noted: {0}", byId(votes.decide({ id, choice: n, by: by(c, human) }).on).options[n].label)); } catch { return toast(tr("This vote is no longer there.")); }
    if (["lim", "back", "stay"].includes(verb)) {
      const done = verb === "lim" ? tr("Switched to {0}", runtime.engineOf(x).name) : verb === "back" ? tr("Back on {0}", runtime.engineOf(id).name) : tr("Left as it is");
      try { runtime.limitAction({ engine: id, scope: n, action: verb === "lim" ? "switch" : verb, to: x }); } catch (e) { return toast(e.message); }
      const edit = (keyboard) => call(c.token, "editMessageReplyMarkup", { chat_id: c.chatId, message_id: tg, reply_markup: { inline_keyboard: keyboard } });
      await quietly(edit([[{ text: `✓ ${done}`, disabled: {} }]]).catch(() => edit([])));
      return toast(`${done}.`);
    }
    if (verb === "to") {
      const p = asks.get(tg), name = p?.list[Number(id)];
      if (!name) return toast(tr("Too old: send your message again."));
      asks.delete(tg);
      await Promise.all([toast(tr("Sent to {0}.", nameOf(name))), quietly(call(c.token, "deleteMessage", { chat_id: c.chatId, message_id: tg }))]);
      return void await deliver(c, { ...p, to: [name], project: store.agent(name)?.project || null });
    }
    if (verb === "stop" || verb === "go") {
      const a = store.agent(id);
      if (!a || a.remote) return toast(tr("I can't do that from here."));
      if (verb === "stop") { runtime.get(id).interrupt(); return toast(tr("{0} is stopping.", nameOf(id))); }
      store.upsertAgent(id, { hosted: true });
      runtime.get(id).start();
      return toast(tr("{0} is starting.", nameOf(id)));
    }
    decidedBy.set(id, human.name);
    const ok = approvals.decide(id, verb !== "no", verb === "no" ? tr("Denied from Telegram.") : undefined, verb === "hr");
    if (!ok) decidedBy.delete(id);
    return toast(ok ? tr("Noted.") : tr("Already handled."));
  }

  // Entrant : long polling.
  const MIND = ["message", "callback_query", "message_reaction", "stopped_message_generation"];
  (async function poll() {
    for (;;) {
      const c = config();
      if (!c.token) { await pause(5000); continue; }
      if (c.token !== token) { token = c.token; updateId = 0; }
      if (c.chatId && c.menu !== MENU() && await quietly(call(token, "setMyCommands", { commands: commandMenu() }))) save({ menu: MENU() });
      let updates;
      try { updates = await call(token, "getUpdates", { offset: updateId, timeout: 25, allowed_updates: MIND }); } catch { await pause(5000); continue; }
      for (const u of updates) {
        updateId = u.update_id + 1;
        try {
          if (u.callback_query) await onCallback(u.callback_query, config());
          else if (u.message_reaction) reacted(u.message_reaction, config());
          else if (u.stopped_message_generation) { if (live?.id === u.stopped_message_generation.draft_id) { const { agent } = live; runtime.get(agent).interrupt(); await note(config(), stopped([agent])); } }
          else await handle(u.message, config());
        } catch { /* un message illisible n'arrête pas les suivants */ }
      }
    }
  })();
}
