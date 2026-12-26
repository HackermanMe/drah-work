// Les dessins de la page : l'enseigne du toit, Tac et les petits pictogrammes, tous écrits en pixels.
const LETTER = {
  D: "XXXXXX.. XXXXXXX. XX...XXX XX....XX XX....XX XX....XX XX...XXX XXXXXXX. XXXXXX..",
  R: "XXXXXXX. XXXXXXXX XX....XX XX....XX XXXXXXXX XXXXXXX. XX..XXX. XX...XXX XX....XX",
  A: "..XXXX.. .XXXXXX. XXX..XXX XX....XX XX....XX XXXXXXXX XXXXXXXX XX....XX XX....XX",
  H: "XX....XX XX....XX XX....XX XXXXXXXX XXXXXXXX XX....XX XX....XX XX....XX XX....XX",
  W: "XX......XX XX......XX XX..XX..XX XX..XX..XX XX..XX..XX XX..XX..XX XXXXXXXXXX .XXXXXXXX. ..XX..XX..",
  O: ".XXXXXX. XXXXXXXX XXX..XXX XX....XX XX....XX XX....XX XXX..XXX XXXXXXXX .XXXXXX.",
  K: "XX...XXX XX..XXX. XX.XXX.. XXXXX... XXXX.... XXXXX... XX.XXX.. XX..XXX. XX...XXX",
};
const PAL = { K: "#1d1830", P: "#f58fa0", E: "#ffe9b8", R: "#2f6fe6", L: "#dfeaff" };
// Des rangs de texte (une lettre = une couleur) vers des chemins, un par couleur.
const paths = (rows, colors) => {
  const by = {};
  rows.forEach((r, y) => { for (let x = 0; x < r.length; ) { let n = 1; while (r[x + n] === r[x]) n++; if (r[x] !== ".") (by[r[x]] ??= []).push(`M${x} ${y}h${n}v1h-${n}z`); x += n; } });
  return Object.entries(by).map(([k, d]) => `<path${colors ? ` fill="${colors[k]}"` : ""} d="${d.join("")}"/>`).join("");
};

/* Deux panneaux sur leur charpente. « HARD » écrit dans l'ordre : le style et l'animation posent les lettres à leur place. */
const LEGS = 5;
function word(name, letters) {
  let x = 0;
  const at = letters.map((l) => { const w = LETTER[l].split(" ")[0].length, p = x; x += w + 2; return p; }), w = x - 2, posts = [];
  for (let i = 0; i <= 3; i++) posts.push(1 + Math.round((i * (w - 3)) / 3));
  const frame = `<path class="frame" d="M-1 9.5h${w + 2}v1h-${w + 2}z${posts.map((p) => `M${p} -1h1v${9 + LEGS + 1}h-1z`).join("")}M-1 -1h${w + 2}v.5h-${w + 2}z"/>`;
  return `<svg class="word ${name}" viewBox="0 0 ${w} ${9 + LEGS}" style="--w:${w}" aria-hidden="true" shape-rendering="crispEdges">${frame}${letters.map((l, i) => `<g class="l l-${l}" style="--x:${at[i]}px" data-x="${at[i]}">${`<g class="back" transform="translate(.5 .5)">${paths(LETTER[l].split(" "))}</g><g class="front">${paths(LETTER[l].split(" "))}</g>`}</g>`).join("")}</svg>`;
}
const bulbs = (id, face, bulb) => `<pattern id="${id}" width="1" height="1" patternUnits="userSpaceOnUse"><path fill="${face}" d="M0 0h1v1H0z"/><path fill="${bulb}" d="M.25 .25h.5v.5h-.5z"/></pattern>`;
export const SIGN = `<svg class="defs" width="0" height="0" aria-hidden="true"><defs>${bulbs("on", "#ffc93f", "#fff6d6")}${bulbs("off", "#8f97b8", "#6f7799")}</defs></svg>${word("first", ["H", "A", "R", "D"])}${word("second", ["W", "O", "R", "K"])}`;

/* Tac, à l'endroit : il fait la tête. Retourné, il sourit. */
const HEAD = `K................K KKK............KKK KKKKK........KKKKK KPPKKK......KKKPPK KPPPKKKKKKKKKKPPPK KKPPKKKKKKKKKKPPKK KKKKKKKKKKKKKKKKKK KKKKKKKKKKKKKKKKKK
KKEKKKEKKKKEKKKEKK KKKEEEKKKKKKEEEKKK KKKKKKKKKKKKKKKKKK KKKKKKKKPPKKKKKKKK KKKKKKKKPPKKKKKKKK .KKKKKKEKKEKKKKKK. ..KKKKKKKKKKKKKK.. ....KKKKKKKKKK....`.split(/\s+/);
export const tac = () => {
  const rows = [...HEAD.map((r, j) => { const s = j === 8 || j === 10 ? "KKK" : "..."; return s + r + s; }), ...["RRRRLLRRRR", "RRRRLLRRRR", "KKKKKKKKKK", "KKKKKKKKKK", "KKKKKKKKKK"].map((r) => `.......${r}.......`)];
  return `<svg viewBox="0 0 24 ${rows.length}" aria-hidden="true" shape-rendering="crispEdges">${paths(rows, PAL)}</svg>`;
};

/* La capture que l'agent envoie sur le téléphone : un mois de calendrier, avec ses événements. */
export const CALENDAR = (alt) => {
  const events = { 2: "#3d7be6", 5: "#e5686a", 6: "#e5686a", 9: "#2fa36b", 12: "#3d7be6", 13: "#ffc93f", 17: "#2fa36b", 18: "#2fa36b", 19: "#2fa36b", 23: "#e5686a", 25: "#ffc93f" }, r = (x, y, w, h, k) => `<path fill="${k}" d="M${x} ${y}h${w}v${h}h-${w}z"/>`;
  const days = Array.from({ length: 28 }, (_, i) => { const x = 3 + (i % 7) * 7, y = 11 + Math.floor(i / 7) * 6; return r(x, y, 6, 5, "#fff") + r(x + 1, y + 1, 1, 1, "#a9b4d0") + (events[i] ? r(x, y + 3, 6, 2, events[i]) : ""); });
  return `<svg class="photo" viewBox="0 0 54 37" role="img" aria-label="${alt}" shape-rendering="crispEdges">${r(0, 0, 54, 37, "#dbe4f6")}${r(0, 0, 54, 8, "#1b2748")}${r(3, 3, 14, 2, "#fff")}${r(45, 3, 2, 2, "#8fa3d6")}${r(49, 3, 2, 2, "#8fa3d6")}${days.join("")}</svg>`;
};

const ICON = {
  check: "......XX .....XXX XX..XXX. XXXXXX.. .XXXX... ..XX....",
  up: "....X.... ...XXX... ..XXXXX.. .XXXXXXX. ...XXX... ...XXX... ...XXX...",
};
export const svgOf = (name) => { const rows = ICON[name].split(" "); return `<svg class="icon" viewBox="0 0 ${rows[0].length} ${rows.length}" width="${rows[0].length * 2}" height="${rows.length * 2}" aria-hidden="true" shape-rendering="crispEdges" fill="currentColor">${paths(rows)}</svg>`; };
