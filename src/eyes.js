// Une page locale regardée par le navigateur déjà installé : mobile et ordinateur, clair et sombre. Ce qui se mesure est mesuré ici, sans modèle.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { browser } from "./show.js";

const VIEWS = [{ name: "mobile", width: 390, height: 844, mobile: true }, { name: "desktop", width: 1280, height: 800, mobile: false }];
const LIMIT = 45_000;

// Le navigateur est piloté par deux tuyaux : ni port ouvert, ni dépendance.
async function drive(work) {
  const bin = browser();
  if (!bin) return null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "drah-yeux-"));
  const p = spawn(bin, ["--headless=new", "--remote-debugging-pipe", "--disable-gpu", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", `--user-data-dir=${dir}`, "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], windowsHide: true });
  const calls = new Map(), heard = []; let n = 0, rest = "", gone;
  const dead = new Promise((_, no) => { gone = (why) => no(new Error(why)); }); dead.catch(() => {});
  const timer = setTimeout(() => { gone("the page took too long"); p.kill(); }, LIMIT);
  p.on("error", (e) => gone(e.message)); p.on("exit", () => gone("the browser closed"));
  for (const s of [p.stdio[3], p.stdio[4]]) s.on("error", () => {});
  p.stdio[4].setEncoding("utf8").on("data", (d) => {
    const parts = (rest + d).split("\0"); rest = parts.pop();
    for (const t of parts) { const m = JSON.parse(t), c = calls.get(m.id); if (!c) { for (const f of heard) f(m); continue; } calls.delete(m.id); if (m.error) c.no(new Error(m.error.message)); else c.ok(m.result); }
  });
  const send = (method, params = {}, sessionId) => Promise.race([dead, new Promise((ok, no) => { calls.set(++n, { ok, no }); p.stdio[3].write(`${JSON.stringify({ id: n, method, params, sessionId })}\0`); })]);
  try { return await work(send, (f) => heard.push(f)); } finally {
    clearTimeout(timer);
    await Promise.race([send("Browser.close").catch(() => {}), new Promise((r) => setTimeout(r, 2000))]); p.kill();
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* dossier temporaire du système */ }
  }
}

// Dans la page. Rend des phrases courtes, chacune avec l'élément en cause.
function measure(mobile, wide, added, free) { // added : ce que la fiche a écrit, seul en cause. free : style imposé par une image de l'utilisateur.
  // wide : l'écran ; sur un téléphone, innerWidth s'élargit au contenu qui déborde
  const out = [], say = (kind, text) => out.push({ kind, text }), all = [...document.querySelectorAll("body *")];
  const seen = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05 && !e.closest("[aria-hidden=true],[inert]"); };
  const words = (e) => (e.getAttribute("aria-label") || e.textContent || "").replace(/\s+/g, " ").trim().slice(0, 40);
  const name = (e) => { const t = words(e); return `<${e.tagName.toLowerCase()}${e.id ? ` id="${e.id}"` : typeof e.className === "string" && e.className ? ` class="${e.className.split(/\s+/).slice(0, 2).join(" ")}"` : ""}>${t ? ` “${t}”` : ""}`; };
  const doc = document.documentElement, flat = (t) => t.replace(/\s+/g, " ").trim(), code = flat(added || "");
  const wrote = (e) => {
    const c = typeof e.className === "string" ? flat(e.className) : "", t = flat([...e.childNodes].filter((x) => x.nodeType === 3).map((x) => x.data).join(" "));
    return (e.id && new RegExp(`["'#]${CSS.escape(e.id)}(?![\\w-])`).test(code)) || (c && (code.includes(`"${c}"`) || code.includes(`'${c}'`) || c.split(" ").some((k) => k.length > 1 && !/[^\w-]/.test(k) && new RegExp(`\\.${k}(?![\\w-])`).test(code)))) || (t.length > 2 && code.includes(t));
  };
  // Page née de cette fiche : tout y est à elle. Sinon, un élément est à elle si elle l'a écrit, lui ou ce qui l'entoure de près.
  const main = [document.title, document.querySelector("h1")?.textContent || ""].map(flat).filter((t) => t.length > 2), fresh = !added || (main.length > 0 && code.replace(/> | (?=<)/g, (x) => x.trim()).includes(`>${main.at(-1)}<`));
  const mine = (e) => { if (fresh) return true; for (let p = e, i = 0; p && p !== document.body && i < 4; p = p.parentElement, i++) if (wrote(p)) return true; return false; };
  if (doc.scrollWidth > wide + 1) {
    const inner = (e) => { for (let p = e.parentElement; p && p !== doc; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX) && p !== document.body) return true; return false; };
    const out = all.filter((e) => seen(e) && e.getBoundingClientRect().right > wide + 1 && !inner(e)), worst = out.filter((e) => !out.some((x) => x !== e && e.contains(x)))[0];
    if (worst ? mine(worst) : fresh) say("overflow", `The page scrolls sideways (${doc.scrollWidth}px for a ${wide}px screen)${worst ? `, because of ${name(worst)}` : ""}.`);
  }
  // Contraste du texte sur son vrai fond. Sur une image, un dégradé ou un flou, on ne juge pas.
  const box = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const rgba = (c) => { box.clearRect(0, 0, 1, 1); box.fillStyle = "#000"; box.fillStyle = c; box.fillRect(0, 0, 1, 1); const [r, g, b, a] = box.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const root = matchMedia("(prefers-color-scheme: dark)").matches && getComputedStyle(doc).colorScheme.includes("dark") ? [18, 18, 18, 1] : [255, 255, 255, 1];
  const ground = (e) => { const l = []; for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.backgroundImage !== "none" || s.backdropFilter !== "none" || Number(s.opacity) < 1 || s.mixBlendMode !== "normal") return null; const c = rgba(s.backgroundColor); if (c[3] > 0) l.push(c); if (c[3] === 1) break; } return l.reverse().reduce((b, c) => over(c, b), root); };
  const weak = new Map();
  for (const e of all) {
    if (![...e.childNodes].some((x) => x.nodeType === 3 && x.data.trim()) || !seen(e) || e.closest(":disabled,[aria-disabled=true]")) continue;
    const s = getComputedStyle(e), b = ground(e); if (!b) continue;
    const f = over(rgba(s.color), b), [x, y] = [lum(f), lum(b)].sort((p, q) => q - p), ratio = (x + 0.05) / (y + 0.05), px = parseFloat(s.fontSize), need = px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
    if (ratio < need - 0.05 && mine(e)) { const k = `${s.color}|${b.map(Math.round)}`; if (!weak.has(k)) weak.set(k, `${name(e)} is hard to read: contrast ${ratio.toFixed(1)}, ${need} needed`); }
  }
  for (const t of [...weak.values()].slice(0, 5)) say("contrast", `${t}.`);
  const controls = all.filter((e) => e.matches("a[href],button,input:not([type=hidden]),select,textarea,[role=button],[role=link],[role=tab],[role=switch],[role=checkbox]") && seen(e) && mine(e));
  const mute = controls.filter((e) => { if (e.matches("input[type=submit],input[type=button],input[type=reset]")) return !e.value && !e.getAttribute("aria-label"); if (e.matches("input,select,textarea")) return !(e.labels?.length || e.getAttribute("aria-label") || e.getAttribute("aria-labelledby") || e.title); return !(words(e) || e.title || e.getAttribute("aria-labelledby") || e.querySelector("img[alt]:not([alt='']),svg title,[aria-label]")); });
  if (mute.length) say("name", `${mute.slice(0, 3).map(name).join(", ")}${mute.length > 3 ? ` and ${mute.length - 3} more` : ""}: no label that a screen reader can say.`);
  if (mobile) {
    const small = controls.filter((e) => { if (getComputedStyle(e).display === "inline" && e.matches("a") || e.closest("label") || e.labels?.length && e.matches("[type=checkbox],[type=radio]")) return false; const r = e.getBoundingClientRect(); return r.width < 24 || r.height < 24; });
    if (small.length) say("touch", `${small.slice(0, 3).map((e) => { const r = e.getBoundingClientRect(); return `${name(e)} (${Math.round(r.width)}×${Math.round(r.height)})`; }).join(", ")}${small.length > 3 ? ` and ${small.length - 3} more` : ""}: too small for a finger, 24×24 at least, 44 is comfortable.`);
    if (fresh && !document.querySelector("meta[name=viewport]")) say("viewport", "No <meta name=\"viewport\">: phones show the page shrunk.");
  }
  for (const i of [...document.images].filter((i) => i.complete && !i.naturalWidth && i.currentSrc && mine(i)).slice(0, 3)) say("image", `Image missing: ${i.currentSrc.slice(0, 120)}.`);
  const blind = [...document.images].filter((i) => !i.hasAttribute("alt") && seen(i) && mine(i)); if (blind.length) say("name", `${blind.length} image${blind.length > 1 ? "s" : ""} without alt (alt="" if only decorative).`);
  const cut = all.filter((e) => { const s = getComputedStyle(e); return /hidden|clip/.test(s.overflowX) && s.textOverflow !== "ellipsis" && e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 20 && [...e.childNodes].some((x) => x.nodeType === 3 && x.data.trim()) && seen(e) && mine(e); });
  if (cut.length) say("cut", `Text cut off: ${cut.slice(0, 3).map(name).join(", ")}.`);
  const tiny = all.filter((e) => [...e.childNodes].some((x) => x.nodeType === 3 && x.data.trim()) && seen(e) && parseFloat(getComputedStyle(e).fontSize) < 11 && mine(e));
  if (tiny.length) say("tiny", `Text under 11px: ${tiny.slice(0, 3).map(name).join(", ")}.`);
  // Ce qui trahit une page assemblée au hasard : pas de système. Les seuils laissent passer un vrai système de design.
  const system = fresh && !free, texts = all.filter((e) => [...e.childNodes].some((x) => x.nodeType === 3 && x.data.trim()) && seen(e)), kinds = (l, f) => [...new Set(l.map(f))];
  const sizes = kinds(texts, (e) => Math.round(parseFloat(getComputedStyle(e).fontSize))).sort((a, b) => a - b); if (system && sizes.length > 8) say("style", `${sizes.length} text sizes on one page (${sizes.join(", ")}px): keep to a scale of 5 or 6.`);
  const fonts = kinds(texts, (e) => getComputedStyle(e).fontFamily.split(",")[0].replace(/["']/g, "").trim()); if (system && fonts.length > 3) say("style", `${fonts.length} fonts on one page (${fonts.join(", ")}).`);
  const rounds = kinds(all.filter((e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return seen(e) && parseFloat(s.borderTopLeftRadius) > 0 && !s.borderTopLeftRadius.includes("%") && parseFloat(s.borderTopLeftRadius) < Math.min(r.width, r.height) / 2 - 1; }), (e) => Math.round(parseFloat(getComputedStyle(e).borderTopLeftRadius))); if (system && rounds.length > 5) say("style", `${rounds.length} different corner radii (${rounds.sort((a, b) => a - b).join(", ")}px): 2 or 3 are enough.`);
  const toy = texts.filter((e) => e.closest("button,a,h1,h2,h3,h4,nav,label") && /\p{Extended_Pictographic}/u.test(e.textContent) && !/^[©®™\s\d]*$/.test(e.textContent)); if (!free && toy.some(mine)) say("style", `Emoji used as an icon: ${toy.slice(0, 3).map(name).join(", ")}. Use the product's icons, or none.`);
  const h1 = document.querySelectorAll("h1").length; if (fresh && !h1) say("title", "No <h1>: the page has no main title.");
  return { found: out, blank: !document.body.innerText.trim() && !document.querySelector("canvas,svg,img,video"), dark: getComputedStyle(document.body).backgroundColor + getComputedStyle(doc).backgroundColor, text: document.body.innerText };
}

// Rend { found: [{ kind, view, text }], shots: [{ view, png }] }, ou null sans navigateur.
// broken : fichiers de la fiche qui vont chercher des données. Une page qui en charge un est rouverte avec toutes ses données en panne ; elle doit le dire, pas se taire ni prétendre qu'il n'y a rien.
const WAITS = /^(?:loading|chargement|please wait|patiente)|(?:…|\.\.\.)$/i, EMPTY = /^(?:0\b|aucune?\b|rien\b|nothing\b|no (?!connection|network|response|answer|access))/i;
function silent(plain, text) {
  const l = (t) => t.split("\n").map((x) => x.trim()).filter(Boolean), had = new Set(l(plain)), fresh = l(text).filter((x) => !had.has(x) && !/^[\d\s.,:%€$£–—-]*$/.test(x)), says = fresh.filter((x) => !WAITS.test(x) && !EMPTY.test(x));
  if (says.length) return null;
  const x = fresh[0]?.slice(0, 60), so = !x ? "the page says nothing" : WAITS.test(x) ? `the page waits forever (“${x}”)` : `the page claims “${x}”`;
  return `When its data can't be loaded (every request answers 500), ${so}. Say what happened and offer to try again.`;
}
// Un navigateur qui démarre pour la première fois, ou sur un ordinateur chargé, traîne parfois : un deuxième essai, puis on le dit.
export const look = (url, how) => visit(url, how).catch((e) => { if (!/took too long|browser closed/.test(e.message)) throw e; return visit(url, how); });
async function visit(url, { shots = false, added = "", broken = [], free = false } = {}) {
  return drive(async (send, on) => {
    const found = new Map(), taken = [], add = (kind, text, view) => { const k = `${kind}|${text}`; if (found.has(k)) { if (!found.get(k).view.includes(view)) found.get(k).view += `, ${view}`; } else found.set(k, { kind, text, view }); };
    await Promise.all(VIEWS.map(async (v) => { // téléphone et ordinateur en même temps, chacun dans sa fenêtre : un onglet caché ne dessine rien, et sa capture attendrait sans fin
      const { targetId } = await send("Target.createTarget", { url: "about:blank", newWindow: true }), { sessionId: s } = await send("Target.attachToTarget", { targetId, flatten: true });
      const call = (m, p) => send(m, p, s), wait = (ms) => new Promise((r) => setTimeout(r, ms));
      let noise = [], busy = new Set(), loaded = false, asks = false, uses = false, plain = "";
      on((m) => {
        if (m.sessionId !== s) return;
        const q = m.params;
        if (m.method === "Runtime.exceptionThrown") noise.push(`Error in the page: ${(q.exceptionDetails.exception?.description || q.exceptionDetails.text).split("\n").slice(0, 2).join(" ").slice(0, 240)}`);
        if (m.method === "Runtime.consoleAPICalled" && q.type === "error") noise.push(`Console error: ${q.args.map((a) => a.value ?? a.description ?? "").join(" ").replace(/\s+/g, " ").slice(0, 240)}`);
        if (m.method === "Network.requestWillBeSent") { busy.add(q.requestId); if (broken.some((f) => q.request.url.split(/[?#]/)[0].endsWith(`/${encodeURI(f)}`))) uses = true; if (/^(XHR|Fetch)$/.test(q.type)) asks = true; }
        if (["Network.loadingFinished", "Network.loadingFailed"].includes(m.method)) busy.delete(q.requestId);
        if (m.method === "Network.responseReceived" && q.response.status >= 400 && !/favicon\.ico/.test(q.response.url)) noise.push(`${q.response.status} on ${q.response.url.slice(0, 160)}`);
        if (m.method === "Fetch.requestPaused") call("Fetch.fulfillRequest", { requestId: q.requestId, responseCode: 500, responseHeaders: [{ name: "access-control-allow-origin", value: "*" }] }).catch(() => {});
        if (m.method === "Page.loadEventFired") loaded = true;
      });
      for (const d of ["Page", "Runtime", "Network"]) await call(`${d}.enable`);
      await call("Emulation.setDeviceMetricsOverride", { width: v.width, height: v.height, deviceScaleFactor: 1, mobile: v.mobile });
      const open = async (theme) => {
        noise = []; busy = new Set(); loaded = false;
        await call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }, { name: "prefers-reduced-motion", value: "reduce" }] });
        const go = await call("Page.navigate", { url });
        if (go.errorText) throw new Error(`the page doesn't answer (${go.errorText})`);
        for (let i = 0, calm = 0; i < 60 && calm < 4; i++) { await wait(100); calm = loaded && !busy.size ? calm + 1 : 0; } // un flux gardé ouvert ne bloque pas : 6 s au plus
        return (await call("Runtime.evaluate", { expression: `(${measure})(${v.mobile}, ${v.width}, ${JSON.stringify(added)}, ${free})`, returnByValue: true })).result.value;
      };
      for (const theme of ["light", "dark"]) {
        const view = `${v.name} ${theme}`, r = await open(theme); plain ||= r?.text || "";
        if (r?.blank) add("blank", "The page is empty.", view);
        for (const t of new Set(noise)) add("error", t, view);
        for (const f of r?.found || []) add(f.kind, f.text, view);
        if (shots && (theme === "light" || shots === "all")) taken.push({ view, png: Buffer.from((await call("Page.captureScreenshot", { format: "png" })).data, "base64") });
      }
      if (!v.mobile || !uses || !asks || !plain) return;
      await call("Fetch.enable", { patterns: [{ resourceType: "XHR" }, { resourceType: "Fetch" }] });
      const why = silent(plain, (await open("light"))?.text || "");
      if (why) add("broken", why, "data down");
    }));
    const order = (x) => VIEWS.flatMap((v) => [`${v.name} light`, `${v.name} dark`]).indexOf(x);
    for (const f of found.values()) f.view = f.view.split(", ").sort((a, b) => order(a) - order(b)).join(", ");
    return { found: [...found.values()], shots: taken.sort((a, b) => order(a.view) - order(b.view)) };
  });
}
