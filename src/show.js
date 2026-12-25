// Capture d'une page locale par le navigateur déjà installé, sans fenêtre : un agent montre son écran au lieu de le décrire.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { saveAttachment } from "./files.js";

const env = process.env;
const PLACES = {
  win32: ["Google\\Chrome\\Application\\chrome.exe", "Microsoft\\Edge\\Application\\msedge.exe"].flatMap((p) => [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA].filter(Boolean).map((d) => path.join(d, p))),
  darwin: ["Google Chrome", "Microsoft Edge", "Chromium"].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`),
}[process.platform];
const LINUX = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"];
export const browser = () => env.BRIDGE_BROWSER || (PLACES ? PLACES.find((p) => fs.existsSync(p)) : LINUX.find((c) => spawnSync("which", [c], { stdio: "ignore" }).status === 0)) || null;

// Seulement ce que l'agent développe : un serveur local, ou un fichier de son dossier.
export function localUrl(input, cwd) {
  const s = String(input || "").trim();
  if (/^https?:\/\//i.test(s) || /^(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(s)) {
    const u = new URL(/^https?:/i.test(s) ? s : `http://${s}`);
    if (!/^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost|.+\.test)$/i.test(u.hostname)) throw new Error("Seulement une page locale (localhost, 127.0.0.1, *.localhost, *.test) ou un fichier de ton dossier.");
    return u.href;
  }
  const file = path.resolve(cwd, s), rel = path.relative(cwd, file);
  if (rel.startsWith("..") || path.isAbsolute(rel) || !fs.existsSync(file)) throw new Error("Fichier introuvable dans ton dossier.");
  if (!/\.(html?|svg|png|jpe?g|webp|gif|pdf)$/i.test(file)) throw new Error("Donne une page locale, une image ou un fichier HTML.");
  return pathToFileURL(file).href;
}

export async function capture(url, { width = 1280, height = 800, name = "ecran" } = {}) {
  const bin = browser();
  if (!bin) throw new Error("Aucun navigateur trouvé (Chrome, Edge ou Chromium).");
  const w = Math.min(2000, Math.max(320, Math.round(width))), h = Math.min(3000, Math.max(320, Math.round(height)));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-ecran-")), png = path.join(dir, "ecran.png");
  try {
    await new Promise((resolve, reject) => {
      const p = spawn(bin, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
        `--user-data-dir=${path.join(dir, "profil")}`, `--window-size=${w},${h}`, "--virtual-time-budget=5000", `--screenshot=${png}`, url], { stdio: "ignore", windowsHide: true });
      const timer = setTimeout(() => { p.kill(); reject(new Error("La page n'a pas répondu en 30 s.")); }, 30_000);
      p.on("error", reject);
      p.on("exit", () => { clearTimeout(timer); resolve(); });
    });
    if (!fs.existsSync(png)) throw new Error("La page ne s'est pas affichée : vérifie que ton serveur répond à cette adresse.");
    return saveAttachment(`${name}.png`, fs.readFileSync(png));
  } finally {
    // Le navigateur libère son profil un instant après sa fin.
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* dossier temporaire du système */ }
  }
}
