// Application de bureau (PWA) : installation, pastille sur l'icône, notifications avec réponses en boutons.
import { useSyncExternalStore } from "react";
import { actions, hooks, type Approval, type HubState, type Limit, type Message } from "./api";
import { displayName, engineName, listOf, named, withNames, when } from "./util";
import { ui } from "./ui";
import { LANG, tr, trn } from "@/lib/i18n";

interface InstallEvent extends Event { prompt: () => Promise<{ outcome: string }> }
const KEY = "bridge.notify";
const standalone = () => matchMedia("(display-mode: standalone)").matches;
let offer: InstallEvent | null = null;
let S = { canInstall: false, installed: standalone(), notify: false, blocked: false };
const listeners = new Set<() => void>();
const refresh = () => {
  const permission = "Notification" in window ? Notification.permission : "denied";
  let wanted = false;
  try { wanted = localStorage.getItem(KEY) === "1"; } catch { /* stockage indisponible */ }
  S = { canInstall: !!offer, installed: standalone(), notify: wanted && permission === "granted", blocked: permission === "denied" };
  listeners.forEach((l) => l());
};
export const useDesktop = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => S);

export async function install() { const e = offer; offer = null; await e?.prompt(); refresh(); }
export async function setNotify(on: boolean) {
  if (on && Notification.permission === "default") await Notification.requestPermission();
  try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* stockage indisponible */ }
  refresh();
}
export const badge = (n: number) => { (n ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.())?.catch(() => {}); };

// Seulement si la fenêtre n'est pas sous tes yeux. Même tag dans deux onglets : une seule notification.
async function show(tag: string, title: string, text: string, buttons: string[], data: object) {
  if (!S.notify || document.hasFocus()) return;
  const reg = await navigator.serviceWorker?.getRegistration();
  const body = withNames(named(text)).replace(/[*`#]/g, "").replace(/\s+/g, " ").trim().slice(0, 220);
  await reg?.showNotification(title, { tag, body, icon: "/icon-192.png", requireInteraction: true, data, actions: buttons.slice(0, 2).map((t, i) => ({ action: String(i), title: t })) } as NotificationOptions);
}
async function dismiss(tag: string) { for (const n of (await (await navigator.serviceWorker?.getRegistration())?.getNotifications({ tag })) ?? []) n.close(); }

let known: Approval[] | null = null, stops: Limit[] = [];
const waits = (hub: HubState) => hub.usage.limits.filter((l) => !l.seen && l.waiting.length);
function onState(hub: HubState) {
  if (known) {
    for (const l of waits(hub)) if (!stops.some((k) => k.engine === l.engine && k.scope === l.scope)) show(`l-${l.engine}${l.scope}`, tr("Your {0} plan has reached its limit", engineName(l.engine)), trn(l.waiting.length, "{1} picks up again {2}.", "{1} pick up again {2}.", listOf(l.waiting.map(displayName)), when(l.until)), l.others.slice(0, 2).map((e) => tr("Switch to {0}", engineName(e))), { kind: "limit", engine: l.engine, scope: l.scope, others: l.others });
    for (const k of stops) if (!waits(hub).some((l) => l.engine === k.engine && l.scope === k.scope)) dismiss(`l-${k.engine}${k.scope}`);
    for (const a of hub.approvals) if (!known.some((k) => k.id === a.id)) show(`a-${a.id}`, a.from ? tr("A request from {0} needs your go-ahead", a.machine ?? "") : tr("{0} asks for your go-ahead", displayName(a.agent)), a.summary, [tr("Allow"), tr("Deny")], { kind: "approval", id: a.id });
    for (const k of known) if (!hub.approvals.some((a) => a.id === k.id)) dismiss(`a-${k.id}`);
  }
  known = hub.approvals;
  stops = waits(hub);
}
function onMessage(m: Message) {
  if (m.from === "user" && m.reply_to) dismiss(`q-${m.reply_to}`);
  if (m.type !== "help" || !m.to.includes("user")) return;
  const replies = (m.options ?? []).map((o) => o.label);
  show(`q-${m.id}`, tr("{0} is waiting for your decision", displayName(m.from)), m.text, replies, { kind: "question", id: m.id, from: m.from, project: m.project, replies });
}
async function onClick(e: MessageEvent) {
  const d = e.data;
  if (d?.bridge !== "notification") return;
  const n = d.action === "" ? -1 : Number(d.action);
  if (d.kind === "limit") { if (n >= 0) await actions.limits({ engine: d.engine, scope: d.scope, action: "switch", to: d.others[n] }).catch(() => {}); else ui.tray(true); return; }
  if (d.kind === "approval") { if (n >= 0) await actions.approve(d.id, n === 0).catch(() => {}); else ui.tray(true); return; }
  if (n >= 0) { await actions.send({ to: [d.from], text: d.replies[n], reply_to: d.id, type: "answer", project: d.project }).catch(() => {}); return; }
  ui.project(d.project, "chat"); // la question est posée au-dessus du champ
  dispatchEvent(new CustomEvent("drah:due", { detail: d.id }));
}

export function startDesktop() {
  refresh();
  try { localStorage.setItem("bridge.lang", LANG); } catch { /* stockage indisponible */ } // pour la page d'attente, affichée quand le moteur est arrêté
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); offer = e as InstallEvent; refresh(); });
  addEventListener("appinstalled", () => { offer = null; refresh(); });
  hooks.state.add(onState);
  hooks.message.add(onMessage);
  if (!import.meta.env.PROD || !navigator.serviceWorker) return;
  navigator.serviceWorker.register("/sw.js").catch(() => {});
  navigator.serviceWorker.addEventListener("message", onClick);
}
