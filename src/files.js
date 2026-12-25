// Fichiers de la discussion (captures, vocaux, documents), rangés dans ~/.agent-bridge/attachments.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const ATTACHMENTS = path.join(process.env.BRIDGE_DIR || path.join(os.homedir(), ".agent-bridge"), "attachments");
export const MAX_ATTACHMENT = 15 * 1024 * 1024; // envoyé par le navigateur
const MAX_SHARED = 50 * 1024 * 1024; // copié depuis le disque par un agent (limite d'un bot Telegram)

const SHOWN = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".svg": "image/svg+xml",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime", ".weba": "audio/webm", ".ogg": "audio/ogg", ".oga": "audio/ogg", ".opus": "audio/ogg", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".wav": "audio/wav",
  ".pdf": "application/pdf" };
const SAVED = new Set([".zip", ".gz", ".tar", ".docx", ".xlsx", ".pptx", ".odt", ".ods"]);
const TEXT = new Set(["txt", "log", "md", "mdx", "csv", "tsv", "json", "jsonl", "yaml", "yml", "toml", "ini", "conf", "xml", "sql", "graphql", "proto", "prisma", "diff", "patch",
  "html", "css", "scss", "js", "mjs", "cjs", "ts", "mts", "tsx", "jsx", "vue", "svelte", "astro", "py", "rb", "php", "java", "kt", "gradle", "properties", "go", "rs", "c", "h", "cpp", "hpp", "cs", "swift", "dart", "sh", "example"].map((e) => `.${e}`));
// Jamais copiés dans la discussion : elle peut partir sur Telegram ou vers une autre machine.
const SECRET = /^(\.env(?!\.(example|sample|template|dist)$).*|.*\.(pem|key|p12|pfx|ppk|kdbx|jks|keystore)|id_(rsa|dsa|ecdsa|ed25519).*|\.npmrc|\.netrc|\.pgpass|\.git-credentials|credentials(\.json)?)$/i;

const accepted = (ext) => ext in SHOWN || SAVED.has(ext) || TEXT.has(ext);
export const isImage = (f) => /\.(png|jpe?g|gif|webp)$/i.test(f);
export const isAttachment = (p) => !!p && path.resolve(p).toLowerCase().startsWith(path.resolve(ATTACHMENTS).toLowerCase() + path.sep);

function target(name, ext) {
  fs.mkdirSync(ATTACHMENTS, { recursive: true });
  const base = path.basename(name || "capture", path.extname(name || "")).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "fichier";
  return path.join(ATTACHMENTS, `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}-${base}-${Math.random().toString(36).slice(2, 6)}${ext}`);
}
// Nom d'origine, sans la date et le suffixe ajoutés au rangement.
export const shownName = (f) => path.basename(f).replace(/^\d{4}(-\d\d){5}-/, "").replace(/-[a-z0-9]{1,4}(\.\w+)$/, "$1");

export function saveAttachment(name, buffer, max = MAX_ATTACHMENT) {
  const ext = path.extname(name || "").toLowerCase() || ".png"; // capture collée sans nom
  if (!accepted(ext)) throw new Error(`Type de fichier non accepté : ${ext}`);
  if (buffer.length > max) throw new Error(`Fichier trop gros (${max / 1048576} Mo max).`);
  const file = target(name, ext);
  fs.writeFileSync(file, buffer);
  return file;
}

// Fichier montré par un agent : une copie, pour que la discussion reste lisible quand le fichier change ou disparaît.
export function shareFile(p, cwd = process.cwd()) {
  const file = path.resolve(cwd, p), name = path.basename(file);
  if (isAttachment(file)) return file;
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Error(`Fichier introuvable : ${file}`);
  if (SECRET.test(name)) throw new Error(`${name} ressemble à un secret : il n'est pas partagé.`);
  const ext = path.extname(name).toLowerCase() || ".txt"; // Dockerfile, LICENSE…
  if (!accepted(ext)) throw new Error(`Type de fichier non accepté : ${ext}`);
  if (fs.statSync(file).size > MAX_SHARED) throw new Error(`${name} est trop gros (50 Mo max).`);
  const to = target(name, ext);
  fs.copyFileSync(file, to);
  return to;
}

// En-têtes d'un fichier servi à l'interface. Une page HTML ou un SVG reçu ne s'exécute jamais : texte brut, ou image isolée.
export function fileHeaders(f) {
  const ext = path.extname(f).toLowerCase(), type = SHOWN[ext] || (SAVED.has(ext) ? "application/octet-stream" : "text/plain; charset=utf-8");
  return { "content-type": type, "content-length": fs.statSync(f).size, "accept-ranges": "bytes", "x-content-type-options": "nosniff", "cache-control": "private, max-age=86400",
    "content-disposition": `${SAVED.has(ext) ? "attachment" : "inline"}; filename="${shownName(f)}"`,
    ...(ext === ".pdf" ? {} : { "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src 'self'; sandbox" }) };
}
