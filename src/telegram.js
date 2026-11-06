// Pont Telegram : les messages adressés à l'utilisateur arrivent sur son téléphone ; il répond depuis Telegram.
// Tourne dans le processus qui héberge le hub (une seule instance sur la machine).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import * as store from "./store.js";
import * as approvals from "./approvals.js";

const CFG = path.join(store.DIR, "telegram.json");
const API = (token, method) => `https://api.telegram.org/bot${token}/${method}`;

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

// Appelé par `bridge telegram <token>` : vérifie le jeton et prépare l'appairage.
export async function configure(token) {
  const me = await call(token, "getMe", {}, 15_000);
  const pairCode = crypto.randomBytes(3).toString("hex");
  save({ token, bot: me.username, pairCode, chatId: null, mirror: config().mirror ?? false });
  return { bot: me.username, pairCode };
}

export const disable = () => { try { fs.rmSync(CFG); } catch { /* déjà désactivé */ } };
export const setMirror = (on) => save({ mirror: on });

const ICON = { bug: "🐞", done: "✅", help: "🙋", question: "❓", answer: "💬", request: "📨", info: "ℹ️" };
const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);

function helpText() {
  const list = store.agents().filter((a) => a.status !== "offline" || a.project)
    .map((a) => `• @${a.name} — ${store.statusText(a)}${a.project ? ` (${a.project})` : ""}`);
  return `Écris « @agent ton message », ou réponds directement au message d'un agent.\nToute l'équipe : « @all nom-du-projet … »\n/agents : qui est en ligne\n\n${list.join("\n") || "Aucun agent."}`;
}

let running = false;
export function startTelegram() {
  if (running) return;
  running = true;
  let token = null;
  let offset = store.readFrom(0).offset;
  let updateId = 0;
  const msgMap = new Map(); // id du message Telegram → message bridge (pour les réponses)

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
      for (const m of r.msgs) {
        if (m.from === "user" || !(m.to.includes("user") || (c.mirror && m.project))) continue;
        const head = `${ICON[m.type] || "📨"} ${m.from} → ${m.to.map((t) => (t === "user" ? "toi" : t)).join(", ")}${m.project ? ` (${m.project})` : ""}`;
        try {
          const sent = await call(c.token, "sendMessage", { chat_id: c.chatId, text: `${head}\n\n${clip(m.text, 3800)}` });
          msgMap.set(sent.message_id, m);
          if (msgMap.size > 500) msgMap.delete(msgMap.keys().next().value);
        } catch { /* réseau : le message reste visible dans l'interface web */ }
      }
    } catch { /* journal momentanément illisible */ } finally { sending = false; }
  }, 1500).unref();

  // Photo ou document envoyé depuis Telegram : téléchargé dans les pièces jointes du bridge.
  async function download(c, fileId, name) {
    const f = await call(c.token, "getFile", { file_id: fileId }, 15_000);
    const r = await fetch(`https://api.telegram.org/file/bot${c.token}/${f.file_path}`, { signal: AbortSignal.timeout(60_000) });
    return store.saveAttachment(name || path.basename(f.file_path), Buffer.from(await r.arrayBuffer()));
  }

  async function handle(msg, c) {
    if (!msg) return;
    const files = [];
    if (c.chatId && msg.chat.id === c.chatId) {
      try {
        if (msg.photo?.length) files.push(await download(c, msg.photo[msg.photo.length - 1].file_id, "capture-telegram.jpg"));
        else if (msg.document) files.push(await download(c, msg.document.file_id, msg.document.file_name));
      } catch (e) { await reply(c, `✗ Pièce jointe refusée : ${e.message}`); return; }
    }
    const text = (msg.text || msg.caption || (files.length ? "Capture jointe." : "")).trim();
    if (!text) return;
    if (!c.chatId) {
      if (c.pairCode && text === `/start ${c.pairCode}`) {
        save({ chatId: msg.chat.id, pairCode: null });
        await reply({ ...c, chatId: msg.chat.id }, `✓ Connecté à Agent Bridge.\n\n${helpText()}`);
      }
      return; // tout autre chat est ignoré tant que l'appairage n'est pas fait
    }
    if (msg.chat.id !== c.chatId) return;
    if (["/agents", "/start", "/aide", "/help"].includes(text)) return reply(c, helpText());

    const replied = msg.reply_to_message && msgMap.get(msg.reply_to_message.message_id);
    const projectWord = text.match(/@(?:all|tous)\s+([a-z0-9-]+)/i)?.[1]?.toLowerCase();
    const project = replied?.project || (projectWord && store.projects()[projectWord] ? projectWord : null);
    let to = store.mentionsIn(text, project).filter((t) => t !== "user");
    if (!to.length && replied && replied.from !== "user") to = [replied.from];
    if (!to.length) return reply(c, `À qui ?\n\n${helpText()}`);
    const proj = project || store.agent(to[0])?.project || null;
    const type = replied && ["question", "help"].includes(replied.type) ? "answer" : "request";
    const m = store.send({ from: "user", to, text, project: proj, reply_to: replied?.id || null, type, files });
    const states = m.to.map((t) => store.agent(t)).filter(Boolean).map((a) => `${a.name} (${store.statusText(a)})`);
    await reply(c, `✓ Envoyé à ${states.join(", ")}`);
  }

  // Autorisations : une demande d'agent arrive avec deux boutons ; la réponse débloque l'agent.
  const approvalMsgs = new Map();
  approvals.events.on("change", async ({ added, decided }) => {
    const c = config();
    if (!c.token || !c.chatId) return;
    try {
      if (added) {
        const sent = await call(c.token, "sendMessage", {
          chat_id: c.chatId,
          text: `🔐 ${added.agent} demande l'autorisation\n\n${added.summary}\n\n${clip(added.detail, 900)}`,
          reply_markup: { inline_keyboard: [[{ text: "✅ Autoriser", callback_data: `ok:${added.id}` }, { text: "⛔ Refuser", callback_data: `no:${added.id}` }]] },
        });
        approvalMsgs.set(added.id, sent.message_id);
      }
      if (decided && approvalMsgs.has(decided.id)) {
        await call(c.token, "editMessageText", { chat_id: c.chatId, message_id: approvalMsgs.get(decided.id),
          text: `${decided.allow ? "✅ Autorisé" : "⛔ Refusé"} : ${decided.agent} — ${decided.summary}` });
        approvalMsgs.delete(decided.id);
      }
    } catch { /* réseau : la demande reste visible dans l'interface */ }
  });

  async function onCallback(cb, c) {
    if (!cb || cb.message?.chat?.id !== c.chatId) return;
    const [verb, id] = String(cb.data || "").split(":");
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
