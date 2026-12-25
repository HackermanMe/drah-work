// Application installée : page d'attente quand le démon est arrêté, et clics sur les notifications.
// L'interface n'est jamais mise en cache : elle contient le jeton local et doit suivre la version du démon.
const CACHE = "bridge-attente-1", WAIT = "/offline.html";
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.add(new Request(WAIT, { cache: "reload" })))); });
self.addEventListener("activate", (e) => e.waitUntil(Promise.all([
  self.clients.claim(), caches.keys().then((all) => Promise.all(all.filter((k) => k !== CACHE).map((k) => caches.delete(k)))),
])));
self.addEventListener("fetch", (e) => { if (e.request.mode === "navigate") e.respondWith(fetch(e.request).catch(() => caches.match(WAIT))); });

// Une réponse choisie dans la notification part sans ouvrir la fenêtre ; un clic ailleurs l'affiche.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const [w] = await self.clients.matchAll({ type: "window" });
    if (!w) return self.clients.openWindow("/#chat");
    if (!e.action) await w.focus().catch(() => {});
    w.postMessage({ bridge: "notification", action: e.action, ...e.notification.data });
  })());
});
