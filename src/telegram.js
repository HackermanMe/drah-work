// Pont Telegram : les messages adressés à l'utilisateur arrivent sur Telegram ; on répond depuis Telegram.
// Le chat relié peut être un groupe à plusieurs humains : chacun est invité par un code et peut suivre des agents.
// Tourne dans le processus qui héberge le hub (une seule instance sur la machine).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import * as store from "./store.js";
import * as approvals from "./approvals.js";
import * as presence from "./presence.js";
import { isImage, shownName } from "./files.js";

const CFG = path.join(store.DIR, "telegram.json");
const BASE = process.env.BRIDGE_TELEGRAM_API || "https://api.telegram.org";
const API = (token, method) => `${BASE}/bot${token}/${method}`;

export const config = () => { try { return JSON.parse(fs.readFileSync(CFG, "utf8")); } catch { return {}; } };
const save = (patch) => { const c = { ...config(), ...patch }; fs.writeFileSync(CFG, JSON.stringify(c, null, 2)); return c; };

async function call(token, method, body, timeoutMs = 35_000) {
  const r = await fetch(API(token, method), {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(timeoutMs),
  });
  const j = await r.json();
  if (!j.ok) throw new Error(j.description || `Telegram ${method} a échoué`);
  return j.result;
}

// Fichier d'un agent : en photo si c'est une image raisonnable, en document sinon.
async function sendFile(token, chatId, file) {
  const photo = isImage(file) && fs.statSync(file).size < 9e6, form = new FormData();
  form.set("chat_id", String(chatId));
  form.set(photo ? "photo" : "document", new Blob([fs.readFileSync(file)]), shownName(file));
  const r = await fetch(API(token, photo ? "sendPhoto" : "sendDocument"), { method: "POST", body: form, signal: AbortSignal.timeout(120_000) });
  const j = await r.json();
  if (!j.ok) throw new Error(j.description || "Envoi du fichier refusé");
  return j.result;
}

// Appelé par `bridge telegram <token>` : vérifie le jeton et prépare l'appairage.
export async function configure(token) {
  const me = await call(token, "getMe", {}, 15_000);
  const pairCode = crypto.randomBytes(3).toString("hex");
  save({ token, bot: me.username, pairCode, chatId: null, humans: [], invites: [], mirror: config().mirror ?? false });
  return { bot: me.username, pairCode, readsGroups: !!me.can_read_all_group_messages };
}

// Code d'invitation à usage unique : la personne l'envoie dans le chat relié (« /start <code> ») pour parler aux agents.
export function invite() {
  const c = config();
  if (!c.chatId) throw new Error("Relie d'abord Telegram (bridge telegram <jeton>).");
  if (c.chatId > 0) throw new Error("Telegram est relié à ta conversation privée : relie plutôt un groupe pour inviter quelqu'un.");
  const code = crypto.randomBytes(3).toString("hex");
  save({ invites: [...(c.invites || []), code].slice(-10) });
  return { bot: c.bot, code };
}

// Retire une personne invitée : effet immédiat, et les codes non utilisés sont annulés.
// Jamais la dernière : sans liste, humanOf accepterait tout le monde.
export function removeHuman(id) {
  const c = config(), humans = c.humans || [];
  const h = humans.find((x) => x.id === Number(id));
  if (!h) throw new Error("Cette personne n'est pas dans la liste.");
  if (humans.length < 2) throw new Error("C'est la dernière personne reliée : déconnecte plutôt Telegram.");
  save({ humans: humans.filter((x) => x !== h), invites: [] });
  return h;
}

const who = (u) => ({ id: u.id, name: [u.first_name, u.last_name].filter(Boolean).join(" ") || u.username || String(u.id), username: u.username || null });
// Ancienne configuration (chat privé sans liste) : le propriétaire du chat est le seul humain.
export const humanOf = (c, u) => (!(c.humans || []).length ? (u ? who(u) : null) : c.humans.find((h) => h.id === u?.id) || null);
const tag = (h) => (h.username ? `@${h.username}` : h.name);
const followers = (c, agent) => (c.humans || []).filter((h) => (h.follows || []).includes(agent));

export const disable = () => { try { fs.rmSync(CFG); } catch { /* déjà désactivé */ } };
export const setMirror = (on) => save({ mirror: on });

const ICON = { bug: "🐞", done: "✅", help: "🙋", question: "❓", answer: "💬", request: "📨", info: "ℹ️", vote: "🗳️", verdict: "🗳️" };
const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Markdown des agents → HTML de Telegram (b, i, code, pre, a). Code et tableaux sont mis à l'abri avant tout le reste.
export function toHtml(md) {
  const kept = [];
  const keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  let s = md.replace(/```[\w-]*\n?([\s\S]*?)```/g, (_, code) => keep(`<pre>${esc(code.replace(/\n$/, ""))}</pre>`));
  s = s.replace(/(?:^\|.*\|[ \t]*(?:\n|$))+/gm, (t) => keep(`<pre>${esc(t.split("\n").filter((l) => l.trim() && !/^\|?[\s:|-]+\|?$/.test(l)).join("\n"))}</pre>\n`));
  s = s.replace(/`([^`\n]+)`/g, (_, c) => keep(`<code>${esc(c)}</code>`));
  s = esc(s)
    .replace(/^#{1,6}\s+(.+)$/gm, "<b>$1</b>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,!?:;]|$)/gm, "$1<i>$2</i>")
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2">$1</a>')
    .replace(/^(\s*)[-*+]\s+/gm, "$1• ");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[i]);
}

function helpText() {
  const list = store.agents().filter((a) => a.status !== "offline" || a.project)
    .map((a) => `• @${a.name} — ${store.statusText(a)}${a.project ? ` (${a.project})` : ""}`);
  return `Écris « @agent ton message », ou réponds directement au message d'un agent.\nToute l'équipe : « @all nom-du-projet … »\n/agents : qui est en ligne · /suivre @agent : être mentionné quand il a besoin de toi · /humains\n\n${list.join("\n") || "Aucun agent."}`;
}

let running = false;
export function startTelegram() {
  if (running) return;
  running = true;
  let token = null;
  let offset = store.readFrom(0).offset;
  let updateId = 0;
  const msgMap = new Map(); // id du message Telegram → message bridge (pour les réponses)
  const mine = new Map(); // message de l'utilisateur dans le bridge → id du message Telegram (pour les réactions)
  let held = []; // questions retenues pendant que l'utilisateur est devant l'interface

  async function reply(c, text) { try { await call(c.token, "sendMessage", { chat_id: c.chatId, text }); } catch { /* ignoré */ } }

  // Sortant : messages pour l'utilisateur (et tout le groupe si mirror) → Telegram.
  let sending = false;
  setInterval(async () => {
    if (sending) return;
    sending = true;
    try {
      const c = config();
      const r = store.readFrom(offset);
      offset = r.offset;
      if (!c.token || !c.chatId) return;
      let out = r.msgs;
      if (store.settings().awayOnly) {
        // Il a tout sous les yeux : seules ses questions restées sans réponse partent, quand il s'absente.
        if (!presence.away()) { held.push(...out.filter((m) => m.type === "help")); out = out.filter((m) => m.type === "react"); }
        else if (held.length) { out = [...held.filter((m) => store.isOpenQuestion(m)), ...out]; held = []; }
      }
      for (const m of out) {
        if (m.type === "react" && m.from !== "user" && mine.has(m.on)) {
          // Émoji refusé par Telegram (liste limitée) : la réaction reste visible dans l'interface.
          await call(c.token, "setMessageReaction", { chat_id: c.chatId, message_id: mine.get(m.on), reaction: m.off ? [] : [{ type: "emoji", emoji: m.text }] }).catch(() => {});
          continue;
        }
        if (m.from === "user" || m.type === "react" || m.type === "ballot" || !(m.to.includes("user") || (c.mirror && m.project))) continue;
        // Qui mentionner : l'humain à qui l'agent répond, sinon ceux qui suivent cet agent.
        const asked = m.reply_to && m.to.includes("user") ? store.allMessages().find((x) => x.id === m.reply_to && x.by) : null;
        const ping = m.to.includes("user") ? [...new Set([...(asked ? (c.humans || []).filter((h) => h.name === asked.by) : []), ...(asked ? [] : followers(c, m.from))].map(tag))] : [];
        const head = `${ICON[m.type] || "📨"} ${m.from} → ${m.to.map((t) => (t === "user" ? "toi" : t)).join(", ")}${m.project ? ` (${m.project})` : ""}${ping.length ? ` · ${ping.join(" ")}` : ""}`;
        try {
          const body = clip(m.text, 3500);
          // Une question avec propositions : un bouton par réponse, la recommandée en premier.
          const buttons = m.options?.length && m.to.includes("user") ? { reply_markup: { inline_keyboard: m.options.map((o, i) => [{ text: `${o.recommended ? "⭐ " : ""}${o.label}`, callback_data: `re:${m.id}:${i}` }]) } } : {};
          // Formatage refusé (balise coupée par la limite de longueur…) : on renvoie le texte brut.
          const sent = await call(c.token, "sendMessage", { chat_id: c.chatId, parse_mode: "HTML", text: `<b>${esc(head)}</b>\n\n${toHtml(body)}`, ...buttons })
            .catch(() => call(c.token, "sendMessage", { chat_id: c.chatId, text: `${head}\n\n${body}`, ...buttons }));
          msgMap.set(sent.message_id, m);
          for (const f of (m.files || []).filter((x) => store.isAttachment(x) && fs.existsSync(x)).slice(0, 10)) msgMap.set((await sendFile(c.token, c.chatId, f)).message_id, m);
          while (msgMap.size > 500) msgMap.delete(msgMap.keys().next().value);
        } catch { /* réseau : le message reste visible dans l'interface web */ }
      }
    } catch { /* journal momentanément illisible */ } finally { sending = false; }
  }, 1500).unref();

  // Photo ou document envoyé depuis Telegram : téléchargé dans les pièces jointes du bridge.
  async function download(c, fileId, name) {
    const f = await call(c.token, "getFile", { file_id: fileId }, 15_000);
    const r = await fetch(`${BASE}/file/bot${c.token}/${f.file_path}`, { signal: AbortSignal.timeout(60_000) });
    return store.saveAttachment(name || path.basename(f.file_path), Buffer.from(await r.arrayBuffer()));
  }

  async function handle(msg, c) {
    if (!msg) return;
    const files = [];
    const human = c.chatId && msg.chat.id === c.chatId ? humanOf(c, msg.from) : null;
    if (human && (msg.voice || msg.audio || msg.video_note)) return reply(c, "Je ne sais pas écouter un vocal Telegram : utilise la dictée de ton clavier (le micro à côté de la barre d'espace), ou enregistre-le dans l'application Agent Bridge, qui le transcrit.");
    if (human) {
      try {
        if (msg.photo?.length) files.push(await download(c, msg.photo[msg.photo.length - 1].file_id, "capture-telegram.jpg"));
        else if (msg.document) files.push(await download(c, msg.document.file_id, msg.document.file_name));
      } catch (e) { await reply(c, `✗ Pièce jointe refusée : ${e.message}`); return; }
    }
    // Dans un groupe, les commandes arrivent sous la forme « /start@nom_du_bot ».
    const text = (msg.text || msg.caption || (files.length ? "Fichier joint." : "")).trim().replace(/^(\/\w+)@\w+/, "$1");
    if (!text) return;
    const group = msg.chat.type === "group" || msg.chat.type === "supergroup";
    if (!c.chatId) {
      if (c.pairCode && text === `/start ${c.pairCode}`) {
        save({ chatId: msg.chat.id, pairCode: null, humans: [who(msg.from)], invites: [] });
        await reply({ ...c, chatId: msg.chat.id }, `✓ Connecté à Agent Bridge${group ? ` dans ce groupe. Pour ajouter quelqu'un : bridge telegram invite` : ""}.\n\n${helpText()}`);
      }
      return; // tout autre chat est ignoré tant que l'appairage n'est pas fait
    }
    if (msg.chat.id !== c.chatId) return;
    const invited = text.match(/^\/start ([0-9a-f]{6})$/)?.[1];
    if (invited && (c.invites || []).includes(invited)) {
      const h = who(msg.from);
      const humans = (c.humans || []).filter((x) => x.id !== h.id);
      save({ humans: [...humans, { ...h, follows: [] }], invites: c.invites.filter((x) => x !== invited) });
      return reply(c, `✓ ${h.name} peut parler aux agents.\n\n${helpText()}`);
    }
    if (!human) return; // membre du groupe non invité : ignoré
    // Ancienne configuration en chat privé : on enregistre son propriétaire.
    if (!(c.humans || []).length && !group) save({ humans: [{ ...human, follows: [] }] });
    if (["/agents", "/start", "/aide", "/help"].includes(text)) return reply(c, helpText());
    if (text === "/humains") return reply(c, (config().humans || []).map((h) => `• ${h.name}${h.follows?.length ? ` suit ${h.follows.join(", ")}` : ""}`).join("\n") || "Personne.");
    if (/^\/suivre\b/.test(text)) {
      const names = store.mentionsIn(text, null).filter((t) => t !== "user");
      const cur = config();
      const humans = (cur.humans?.length ? cur.humans : [{ ...human, follows: [] }]).map((h) => (h.id === human.id ? { ...h, follows: names } : h));
      save({ humans });
      return reply(c, names.length ? `✓ ${human.name} sera mentionné quand ${names.join(", ")} a besoin d'un humain.` : `✓ ${human.name} ne suit plus aucun agent.`);
    }

    const replied = msg.reply_to_message && msgMap.get(msg.reply_to_message.message_id);
    const projectWord = text.match(/@(?:all|tous)\s+([a-z0-9-]+)/i)?.[1]?.toLowerCase();
    const project = replied?.project || (projectWord && store.projects()[projectWord] ? projectWord : null);
    let to = store.mentionsIn(text, project).filter((t) => t !== "user");
    if (!to.length && replied && replied.from !== "user") to = [replied.from];
    if (!to.length) return reply(c, `À qui ?\n\n${helpText()}`);
    const proj = project || store.agent(to[0])?.project || null;
    const type = replied && ["question", "help"].includes(replied.type) ? "answer" : "request";
    const m = store.send({ from: "user", to, text, project: proj, reply_to: replied?.id || null, type, files, by: (c.humans || []).length > 1 ? human.name : null });
    mine.set(m.id, msg.message_id);
    if (mine.size > 300) mine.delete(mine.keys().next().value);
    const states = m.to.map((t) => store.agent(t)).filter(Boolean).map((a) => `${a.name} (${store.statusText(a)})`);
    await reply(c, `✓ Envoyé à ${states.join(", ")}`);
  }

  // Autorisations : une demande d'agent arrive avec deux boutons ; la réponse débloque l'agent.
  const approvalMsgs = new Map();
  const decidedBy = new Map();
  approvals.events.on("change", async ({ added, decided }) => {
    const c = config();
    if (!c.token || !c.chatId) return;
    try {
      if (added) {
        const ping = followers(c, added.agent).map(tag);
        const sent = await call(c.token, "sendMessage", {
          chat_id: c.chatId,
          text: `🔐 ${added.agent} demande l'autorisation${ping.length ? ` · ${ping.join(" ")}` : ""}\n\n${added.summary}\n\n${clip(added.detail, 900)}`,
          reply_markup: { inline_keyboard: [[{ text: "✅ Autoriser", callback_data: `ok:${added.id}` }, { text: "⛔ Refuser", callback_data: `no:${added.id}` }]] },
        });
        approvalMsgs.set(added.id, sent.message_id);
      }
      if (decided && approvalMsgs.has(decided.id)) {
        await call(c.token, "editMessageText", { chat_id: c.chatId, message_id: approvalMsgs.get(decided.id),
          text: `${decided.allow ? "✅ Autorisé" : "⛔ Refusé"}${decidedBy.get(decided.id) ? ` par ${decidedBy.get(decided.id)}` : ""} : ${decided.agent} — ${decided.summary}` });
        decidedBy.delete(decided.id);
        approvalMsgs.delete(decided.id);
      }
    } catch { /* réseau : la demande reste visible dans l'interface */ }
  });

  async function onCallback(cb, c) {
    if (!cb || cb.message?.chat?.id !== c.chatId) return;
    const human = humanOf(c, cb.from);
    if (!human) { try { await call(c.token, "answerCallbackQuery", { callback_query_id: cb.id, text: "Seuls les humains invités peuvent décider." }); } catch { /* ignoré */ } return; }
    const [verb, id, n] = String(cb.data || "").split(":");
    if (verb === "re") {
      const q = store.allMessages().find((m) => m.id === Number(id)), choice = q?.options?.[Number(n)], open = choice && store.isOpenQuestion(q);
      if (open) store.send({ from: "user", to: [q.from], text: choice.label, type: "answer", project: q.project, reply_to: q.id, by: (c.humans || []).length > 1 ? human.name : null });
      try {
        await call(c.token, "answerCallbackQuery", { callback_query_id: cb.id, text: open ? `Envoyé à ${q.from}.` : "Déjà répondu." });
        await call(c.token, "editMessageReplyMarkup", { chat_id: c.chatId, message_id: cb.message.message_id, reply_markup: { inline_keyboard: [] } });
        if (open) await reply(c, `✓ ${choice.label} → ${q.from}`);
      } catch { /* ignoré */ }
      return;
    }
    decidedBy.set(id, human.name);
    const ok = approvals.decide(id, verb === "ok", verb === "ok" ? undefined : "Refusé depuis Telegram.");
    try { await call(c.token, "answerCallbackQuery", { callback_query_id: cb.id, text: ok ? "C'est noté." : "Déjà traitée." }); } catch { /* ignoré */ }
  }

  // Entrant : long polling.
  (async function poll() {
    for (;;) {
      const c = config();
      if (!c.token) { await new Promise((r) => setTimeout(r, 5000)); continue; }
      if (c.token !== token) { token = c.token; updateId = 0; }
      try {
        const updates = await call(token, "getUpdates", { offset: updateId, timeout: 25, allowed_updates: ["message", "callback_query"] });
        for (const u of updates) {
          updateId = u.update_id + 1;
          if (u.callback_query) await onCallback(u.callback_query, config());
          else await handle(u.message, config());
        }
      } catch { await new Promise((r) => setTimeout(r, 5000)); }
    }
  })();
}
