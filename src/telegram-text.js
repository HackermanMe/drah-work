// Mise en forme entre les agents (Markdown) et Telegram, dans les deux sens.
// Un message simple part en HTML classique, lisible par toutes les applications. Un compte rendu (tableau, listes imbriquées, texte long)
// part en « message riche » (API 10.1), qui a de vrais tableaux et accepte 32 768 caractères.

export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const mdEsc = (s) => String(s).replace(/([\\`*_[\]<>|~=$#])/g, "\\$1");
export const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const FENCE = /```(?:([\w+#.-]*)[^\n`]*\n)?([\s\S]*?)(?:```|$)/g; // sans fin : bloc encore en train de s'écrire

export const needsRich = (md) => {
  const t = md.replace(FENCE, "");
  return md.length > 3500 || /^[ \t]*\|.*\|[ \t]*\n[ \t]*\|?[ \t:|-]*-[ \t:|-]*$/m.test(t) || /^(?:\t| {2,})(?:[-*+]|\d+[.)])[ \t]/m.test(t) || (t.match(/^#{1,6}[ \t]/gm) || []).length > 1 || /<details/i.test(t);
};

// ---------- Agents → Telegram ----------

// Tableau en texte aligné, pour les applications qui n'affichent pas les messages riches.
function aligned(table) {
  const rows = table.trim().split("\n").filter((l) => !/^\s*\|?[\s:|-]+\|?\s*$/.test(l)).map((l) => l.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|").replace(/\*\*|`/g, "")));
  const width = [];
  for (const r of rows) r.forEach((c, i) => { width[i] = Math.max(width[i] || 0, c.length); });
  return rows.map((r) => r.map((c, i) => (i < r.length - 1 ? c.padEnd(width[i]) : c)).join("  ")).join("\n");
}

// Markdown → HTML classique. Code, tableaux et caractères échappés sont mis à l'abri avant tout le reste.
export function toHtml(md) {
  const kept = [], keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  const s = esc(md.replace(/\r/g, "")
    .replace(FENCE, (_, lang, code) => keep(`<pre>${lang ? `<code class="language-${lang}">` : ""}${esc(code.replace(/\n\s*$/, ""))}${lang ? "</code>" : ""}</pre>`))
    .replace(/(?:^[ \t]*\|.*\|[ \t]*(?:\n|$))+/gm, (t) => `${keep(`<pre>${esc(aligned(t))}</pre>`)}\n`)
    .replace(/`([^`\n]+)`/g, (_, c) => keep(`<code>${esc(c)}</code>`))
    .replace(/\\([\\`*_{}[\]()#+.!|>~$=<-])/g, (_, c) => keep(esc(c)))
    .replace(/<(https?:\/\/[^\s<>]+)>/g, "$1").replace(/<br\s*\/?>/gi, "\n").replace(/<\/?(?:details|summary)[^>]*>/gi, ""))
    .replace(/^#{1,6}[ \t]+(.+?)[ \t#]*$/gm, (_, t) => `<b>${t.replace(/\*\*/g, "")}</b>`)
    .replace(/^[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$/gm, "———")
    .replace(/(\*\*|__)(?=\S)([^\n]+?)(?<=\S)\1/g, "<b>$2</b>")
    .replace(/~~(?=\S)([^\n]+?)~~/g, "<s>$1</s>")
    .replace(/(^|[\s(«"'])([*_])(?=\S)([^*_\n<]+?)(?<=\S)\2(?=[\s).,!?:;»"']|$)/gm, "$1<i>$3</i>")
    .replace(/!?\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)[^)\n]*\)/g, '<a href="$2">$1</a>')
    .replace(/!?\[([^\]\n]+)\]\([^)\n]*\)/g, "$1") // chemin de fichier : illisible depuis un téléphone
    .replace(/^([ \t]*)[-*+][ \t]+\[ \][ \t]+/gm, "$1☐ ").replace(/^([ \t]*)[-*+][ \t]+\[[xX]\][ \t]+/gm, "$1☑ ")
    .replace(/^([ \t]*)[-*+][ \t]+/gm, "$1• ")
    .replace(/(?:^&gt; ?.*(?:\n|$))+/gm, (q) => `<blockquote>${q.replace(/^&gt; ?/gm, "").trimEnd()}</blockquote>\n`);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[i]).replace(/\n{3,}/g, "\n\n").trim();
}

const KINDS = [["blank", /^\s*$/], ["heading", /^ {0,3}#{1,6}\s/], ["table", /^\s*\|/], ["quote", /^\s*>/], ["rule", /^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/], ["list", /^\s*(?:[-*+]|\d+[.)])\s/]];
const kindOf = (l) => KINDS.find(([, re]) => re.test(l))?.[0] || "text";

// Markdown riche : celui de GitHub. Un retour à la ligne doit se voir comme dans une messagerie, et les signes propres à Telegram
// (==surligné==, ||caché||, $formule$, balises) restent du texte.
export function toRich(md) {
  const out = [];
  let fence = "", before = "blank";
  const plain = (t, table) => t.replace(/<(https?:\/\/[^\s<>]+)>/g, "$1").replace(/==/g, "\\=\\=").replace(/\$/g, "\\$").replace(/\|\|/g, table ? "||" : "\\|\\|").replace(/<(?!\/?(?:details|summary|br|sub|sup|u)\b)(?=[a-z/!])/gi, "&lt;")
    .replace(/!\[([^\]\n]*)\]\(/g, (_, alt) => `[${alt || "image"}](`).replace(/\[([^\]\n]+)\]\((?!https?:|mailto:|tel:)[^)\n]*\)/g, "$1");
  for (const line of md.replace(/\r/g, "").split("\n")) {
    const mark = /^\s*(```+|~~~+)/.exec(line)?.[1];
    if (fence) { out.push(line); if (mark?.startsWith(fence) && line.trim() === mark) { fence = ""; before = "fence"; } continue; }
    const kind = mark ? "fence" : kindOf(line);
    if (kind === before ? kind === "text" || kind === "quote" : before === "list" && kind === "text") out[out.length - 1] += "  ";
    else if (![before, "blank", "fence"].includes(kind) && !["blank", "heading"].includes(before)) out.push(""); // sinon le tableau ou le titre se perd dans le paragraphe
    if (mark && !line.trim().slice(mark.length).includes("`")) fence = mark;
    out.push(fence ? line : line.split(/(`+[^`]*`+)/).map((t, i) => (i % 2 ? t : plain(t, kind === "table"))).join(""));
    before = kind;
  }
  if (fence) out.push(fence);
  return out.join("\n");
}

// Secours quand le message riche est refusé : plusieurs messages, coupés entre deux lignes, sans casser un bloc de code.
export function split(md, max = 3500) {
  const out = [];
  let cur = "", fence = "";
  for (const line of md.split("\n").flatMap((l) => l.match(new RegExp(`.{1,${max}}`, "g")) || [""])) {
    if (cur && cur.length + line.length > max) { out.push(fence ? `${cur}\n\`\`\`` : cur); cur = fence; }
    cur = cur ? `${cur}\n${line}` : line;
    if (/^\s*```/.test(line)) fence = fence ? "" : line;
  }
  return cur.trim() ? [...out, cur] : out;
}

// ---------- Telegram → agents ----------

const MARKS = { bold: "**", italic: "_", strikethrough: "~~", code: "`" };

// Texte tapé dans Telegram : gras, code, liens et citations redeviennent du Markdown.
export function fromEntities(text = "", entities = []) {
  const at = new Map(), slot = (i) => { if (!at.has(i)) at.set(i, { shut: [], open: [], quote: "" }); return at.get(i); };
  for (const e of [...(entities || [])].sort((x, y) => x.offset - y.offset || y.length - x.length)) {
    let a = e.offset, b = e.offset + e.length;
    while (a < b && /\s/.test(text[a])) a++; // « **mot ** » ne serait pas du gras
    while (b > a && /\s/.test(text[b - 1])) b--;
    if (a >= b) continue;
    const put = (open, shut) => { slot(a).open.push(open); slot(b).shut.unshift(shut); };
    if (MARKS[e.type]) put(MARKS[e.type], MARKS[e.type]);
    else if (e.type === "pre") put(`${a && text[a - 1] !== "\n" ? "\n" : ""}\`\`\`${e.language || ""}\n`, `\n\`\`\`${b < text.length && text[b] !== "\n" ? "\n" : ""}`);
    else if (e.type === "text_link") put("[", `](${e.url})`);
    else if (/blockquote$/.test(e.type)) for (let i = a; i < b; i++) if (i === a || text[i - 1] === "\n") slot(i).quote = "> ";
  }
  if (!at.size) return text;
  let out = "";
  for (let i = 0; i <= text.length; i++) { const x = at.get(i); if (x) out += x.shut.join("") + x.quote + x.open.join(""); out += text[i] ?? ""; }
  return out;
}

const plainText = (t) => (typeof t === "string" ? t : Array.isArray(t) ? t.map(plainText).join("") : t ? t.alternative_text || t.expression || plainText(t.text) : "");
export function fromRichText(t) {
  if (typeof t === "string") return t;
  if (Array.isArray(t)) return t.map(fromRichText).join("");
  if (!t) return "";
  if (t.type === "code") return `\`${plainText(t)}\``;
  const inner = t.text === undefined ? plainText(t) : fromRichText(t.text);
  return t.type === "url" ? `[${inner}](${t.url})` : MARKS[t.type] && inner.trim() ? `${MARKS[t.type]}${inner}${MARKS[t.type]}` : inner;
}

// Message écrit avec l'éditeur riche de Telegram.
export function fromRich(blocks = []) {
  return (blocks || []).map((b) => {
    if (b.type === "heading") return `${"#".repeat(b.size || 2)} ${fromRichText(b.text)}`;
    if (b.type === "pre") return `\`\`\`${b.language || ""}\n${plainText(b.text)}\n\`\`\``;
    if (b.type === "divider") return "---";
    if (b.type === "list") return b.items.map((x) => `${/^\d/.test(x.label) || x.value ? `${x.value ?? parseInt(x.label, 10)}.` : "-"} ${x.has_checkbox ? `[${x.is_checked ? "x" : " "}] ` : ""}${fromRich(x.blocks).replace(/\n+/g, "\n   ")}`).join("\n");
    if (b.type === "table") { const rows = b.cells.map((r) => `| ${r.map((c) => fromRichText(c.text).replace(/\|/g, "\\|").replace(/\n/g, " ")).join(" | ")} |`); return [rows[0], `|${" --- |".repeat(b.cells[0].length)}`, ...rows.slice(1)].join("\n"); }
    if (b.type === "details") return `**${fromRichText(b.summary)}**\n\n${fromRich(b.blocks)}`;
    const inside = b.blocks ? fromRich(b.blocks) : fromRichText(b.text ?? b.caption?.text);
    return /quot/.test(b.type) ? inside.replace(/^/gm, "> ") : inside;
  }).filter((s) => s.trim()).join("\n\n");
}
