// La discussion : les messages, avec les gestes rattachés à chacun (réactions, bulletins, résultat d'un vote, réponse reçue).
import type { Message } from "./api";

export interface Reaction { emoji: string; from: string[] }
export interface Ballot { from: string; choice: number; why: string }
export interface Extra { reactions: Reaction[]; ballots: Ballot[]; verdict?: Message; answer?: Message }
export interface Talk { raw: Message[]; list: Message[]; byId: Map<number, Message>; extra: Map<number, Extra> }

const EMPTY: Extra = { reactions: [], ballots: [] };
export const extraOf = (t: Talk, id: number) => t.extra.get(id) ?? EMPTY; // même objet tant que rien ne change : la ligne n'est pas redessinée
const isGesture = (m: Message) => m.type === "react" || m.type === "ballot" || m.type === "verdict";

function gesture(x: Extra, m: Message): Extra {
  if (m.type === "ballot") return { ...x, ballots: [...x.ballots.filter((b) => b.from !== m.from), { from: m.from, choice: m.choice ?? 0, why: m.text }] };
  if (m.type === "verdict") return { ...x, verdict: m };
  const had = x.reactions.find((r) => r.emoji === m.text), from = (had?.from ?? []).filter((n) => n !== m.from);
  if (!m.off) from.push(m.from);
  const next = { emoji: m.text, from };
  return { ...x, reactions: (had ? x.reactions.map((r) => (r === had ? next : r)) : [...x.reactions, next]).filter((r) => r.from.length) };
}

export function fold(t: Talk, m: Message): Talk {
  if (t.byId.has(m.id)) return t;
  const { byId, extra } = t;
  const put = (id: number, f: (x: Extra) => Extra) => extra.set(id, f(extra.get(id) ?? EMPTY));
  byId.set(m.id, m);
  if (isGesture(m)) put(m.on ?? 0, (x) => gesture(x, m));
  else if (m.from === "user" && m.reply_to && !extra.get(m.reply_to)?.answer) put(m.reply_to, (x) => ({ ...x, answer: m }));
  return { raw: [...t.raw, m], list: isGesture(m) ? t.list : [...t.list, m], byId, extra };
}

export function build(messages: Message[]): Talk {
  const t: Talk = { raw: [], list: [], byId: new Map(), extra: new Map() };
  for (const m of messages) { // sans recopier les tableaux à chaque message
    if (t.byId.has(m.id)) continue;
    const next = fold({ ...t, raw: [], list: [] }, m);
    t.raw.push(...next.raw);
    t.list.push(...next.list);
  }
  return t;
}

export const pinned = (t: Talk) => t.list.filter((m) => t.extra.get(m.id)?.reactions.some((r) => r.emoji === "📌"));
export const openVotes = (t: Talk) => t.list.filter((m) => m.type === "vote" && !t.extra.get(m.id)?.verdict);
