// Les ambiances : un étage en coupe, son décor et la vue par la fenêtre.
import { bake, css, dark, mix, rgb, seeded, sheet, type Palette, type RGB, type Sprite } from "./pixels";
import { tr } from "@/lib/i18n";

export type MoodId = "atelier" | "serre" | "nuit" | "littoral" | "chalet" | "station";
type View = "ville" | "foret" | "pluie" | "mer" | "neige" | "espace";
export interface Mood {
  id: MoodId; label: string; hue: number; view: View;
  wall: RGB; wall2: RGB; low: RGB; trim: RGB; floor: RGB; floor2: RGB; slab: RGB; wood: RGB; metal: RGB; lamp: RGB; sofa: RGB; frame: RGB; night: number;
}
const m = (id: MoodId, label: string, hue: number, view: View, night: number, c: string): Mood => {
  const [wall, wall2, low, trim, floor, floor2, slab, wood, metal, lamp, sofa, frame] = c.split(" ").map(rgb);
  return { id, label, hue, view, night, wall, wall2, low, trim, floor, floor2, slab, wood, metal, lamp, sofa, frame };
};
export const MOODS: Record<MoodId, Mood> = {
  atelier: m("atelier", tr("Workshop"), 262, "ville", 0, "#c98672 #bd7764 #b56f5d #7c4a48 #d9a86f #c79358 #3c3550 #e3b67c #4d5575 #ffd98a #3f6bb0 #343a58"),
  serre: m("serre", tr("Greenhouse"), 155, "foret", 0, "#a9cdb8 #9ac2ab #6f9a80 #3f6b55 #cf9468 #be8156 #2f4a40 #dcb581 #3f6b5b #fff0b0 #d98a5c #2f5a4a"),
  nuit: m("nuit", tr("Night"), 300, "pluie", 1, "#3f3766 #393160 #332b58 #251f44 #54477c #4a3e70 #1a1633 #7d6a9e #5b5686 #ff9ad5 #7a4fb0 #241d44"),
  littoral: m("littoral", tr("Seaside"), 215, "mer", 0, "#e6eff0 #d9e6e8 #8fc0cb #4f8da0 #e2c79d #d5b688 #34566a #ecd2a4 #5c8ea0 #fff1c4 #e07f6a #ffffff"),
  chalet: m("chalet", tr("Chalet"), 45, "neige", 0.45, "#a06a45 #94603d #80502f #5c3822 #8a5a3a #7c4f31 #38241c #c08a56 #6a5a55 #ffc46b #b8403c #5c3822"),
  station: m("station", tr("Station"), 235, "espace", 0.35, "#b9c2d0 #aeb8c8 #8d99ae #5e6a82 #7f8aa0 #747f96 #2b3247 #cfd6e2 #5e6a82 #a8f0ff #ef8a4b #4a556e"),
};

export const H = 80, WALL = 56, BACK = 62, FRONT = 73;
export type Slot = { kind: "ascenseur" | "cuisine" | "salon" | "bureau" | "contrat" | "reunion" | "chef" | "invite" | "deco" | "fete"; x: number; w: number; n?: number };

// Répartit les zones sur la largeur ; la place en trop sert à écarter les bureaux et à poser de la décoration.
export function layout(width: number, desks: number, fete = false, guests = 0): { w: number; slots: Slot[] } {
  const base = 34 + 48 + 46 + 66 + 58 + 26 + guests * 52 + (fete ? 46 : 0), min = base + desks * 40;
  const w = Math.max(width, min), pitch = Math.min(60, 40 + (w - min) / Math.max(1, desks + 1.5));
  let x = 0, rest = w - base - desks * pitch;
  const slots: Slot[] = [];
  const add = (kind: Slot["kind"], w: number, n?: number) => (slots.push({ kind, x: Math.round(x), w: Math.round(w), n }), (x += w));
  const gap = (part: number) => { const g = Math.min(rest, part); if (g > 20) add("deco", g, slots.length); else x += g; rest -= g; };
  add("ascenseur", 34);
  add("cuisine", 48);
  if (fete) add("fete", 46); // le sapin, le buffet, le drapeau…
  gap(rest * 0.3);
  add("salon", 46);
  const wallAt = Math.max(1, Math.ceil(desks / 2));
  for (let i = 0; i < desks; i++) {
    if (i === wallAt) add("contrat", 26);
    add("bureau", pitch, i);
  }
  if (desks <= wallAt) add("contrat", 26);
  gap(rest * 0.5);
  add("reunion", 66);
  x += Math.max(0, w - x - 58 - guests * 52);
  for (let i = 0; i < guests; i++) add("invite", 52, i); // les personnes d'autres machines, à côté de l'utilisateur
  add("chef", 58);
  return { w: Math.round(w), slots };
}

type Ctx = CanvasRenderingContext2D;
export const box = (c: Ctx, x: number, y: number, w: number, h: number, k: RGB, a = 1) => { c.fillStyle = css(k, a); c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
const WHITE: RGB = [255, 255, 255];

// ---------- Vue par la fenêtre ----------
export type Hour = { sky: RGB[]; dark: number; stars: boolean };
const SKY: [number, string, number][] = [[0, "#141a3a #1c2550 #27336a", 1], [5.5, "#2d3566 #6a5586 #d98f8f", 0.6], [7.5, "#8fb4e0 #b9cfe8 #f4d9b8", 0.15], [10, "#6fb1ea #8fc6f2 #bfe0f7", 0], [16, "#6aa9e6 #94c3ee #cfe3f2", 0], [18.2, "#5a66a8 #c67f94 #f6b27a", 0.35], [20, "#262d5e #4a427c #8a5a86", 0.75], [22, "#141a3a #1c2550 #27336a", 1], [24, "#141a3a #1c2550 #27336a", 1]];
export function hourOf(h: number): Hour {
  const i = SKY.findIndex(([t]) => t > h), a = SKY[Math.max(0, i - 1)], b = SKY[i < 0 ? SKY.length - 1 : i];
  const t = b[0] === a[0] ? 0 : (h - a[0]) / (b[0] - a[0]), ca = a[1].split(" ").map(rgb), cb = b[1].split(" ").map(rgb);
  const d = a[2] + (b[2] - a[2]) * t;
  return { sky: ca.map((c, j) => mix(c, cb[j], t)), dark: d, stars: d > 0.6 };
}

const SKYLINE = (() => { const r = seeded("toits"); return Array.from({ length: 90 }, () => ({ w: 5 + Math.floor(r() * 9), h: 5 + Math.floor(r() * 15), k: r(), lit: Array.from({ length: 8 }, () => r()) })); })();

// Le paysage est continu d'une fenêtre à l'autre : on dessine toute la bande, les murs la recouvrent ensuite.
export function paintView(c: Ctx, mood: Mood, w: number, top: number, h: number, t: number, hour: Hour) {
  const night = mood.view === "pluie" || mood.view === "espace" ? 1 : hour.dark;
  const sky = mood.view === "espace" ? ["#0b0e22", "#10152e", "#161d3d"].map(rgb) : mood.view === "pluie" ? ["#1a1440", "#2b1d5c", "#4a2a78"].map(rgb) : mood.view === "neige" ? hour.sky.map((k) => mix(k, rgb("#c9d6e6"), 0.35 * (1 - night))) : hour.sky;
  sky.forEach((k, i) => box(c, 0, top + (h * i) / 3, w, h / 3 + 1, k));
  for (let i = 1; i < 3; i++) for (let x = (i % 2) * 2; x < w; x += 4) box(c, x, top + (h * i) / 3 - 1, 2, 1, sky[i]);
  if (night > 0.6) {
    const r = seeded("stars");
    for (let i = 0; i < w / 9; i++) { const x = r() * w, y = top + r() * h * 0.7, on = Math.sin(t / 700 + i * 1.7) > -0.6; box(c, x, y, 1, 1, WHITE, on ? 0.9 : 0.35); }
  }
  const base = top + h;
  const cloud = (k: RGB, a: number) => { for (let i = 0; i < w / 110 + 1; i++) { const x = ((i * 113 + t / 260) % (w + 60)) - 40, y = top + 4 + ((i * 7) % 11); box(c, x, y, 16, 3, k, a); box(c, x + 4, y - 2, 8, 2, k, a); box(c, x - 3, y + 1, 22, 2, k, a); } };
  if (mood.view === "ville" || mood.view === "pluie") {
    if (mood.view === "ville" && night < 0.7) cloud(WHITE, 0.75 - night * 0.6);
    let x = -4;
    for (const b of SKYLINE) {
      if (x > w) break;
      const k = mood.view === "pluie" ? mix(rgb("#2a1f56"), rgb("#3a2a6c"), b.k) : mix(mix(rgb("#7f95bd"), rgb("#93a6c9"), b.k), rgb("#1d2348"), night * 0.92);
      box(c, x, base - b.h, b.w, b.h, k);
      b.lit.forEach((v, i) => { const X = x + 1 + (i % 3) * 3, Y = base - b.h + 2 + Math.floor(i / 3) * 4; if (X < x + b.w - 1 && Y < base) box(c, X, Y, 1, 2, night > 0.3 && v > 0.45 ? (mood.view === "pluie" ? rgb(v > 0.8 ? "#ff7ac8" : v > 0.62 ? "#6de3ff" : "#ffd98a") : rgb("#ffd98a")) : dark(k, 0.18), night > 0.3 ? 1 : 0.6); });
      x += b.w + (b.k > 0.7 ? 2 : 0);
    }
    if (mood.view === "pluie") for (let i = 0; i < w / 5; i++) { const x = (i * 37 + 11) % w, y = top + ((i * 23 + t / 9) % h); box(c, x, y, 1, 3, rgb("#b9c6ff"), 0.4); }
  } else if (mood.view === "foret") {
    if (night < 0.7) cloud(WHITE, 0.7 - night * 0.5);
    for (const [amp, y0, k, f] of [[5, 15, "#7fb48f", 0.07], [4, 9, "#569a6d", 0.11], [3, 4, "#3a7f55", 0.19]] as const)
      for (let x = 0; x < w; x += 2) { const y = base - y0 - amp * (Math.sin(x * f) + Math.sin(x * f * 2.3 + 1)) * 0.6; box(c, x, y, 2, base - y, mix(rgb(k), rgb("#12263a"), night * 0.75)); }
  } else if (mood.view === "mer") {
    if (night < 0.7) cloud(WHITE, 0.85 - night * 0.6);
    const sea = mix(rgb("#3f9fb8"), rgb("#16304f"), night * 0.8), y = base - 14;
    box(c, 0, y, w, 14, sea); box(c, 0, y, w, 1, mix(sea, WHITE, 0.45));
    for (let i = 0; i < w / 7; i++) { const Y = y + 2 + ((i * 5) % 11), X = (i * 29 + Math.sin(t / 900 + i) * 3) % w; box(c, X, Y, 4 + (i % 3), 1, mix(sea, WHITE, 0.4), 0.8); }
    const bx = (t / 420) % (w + 30) - 15; box(c, bx, y - 2, 9, 2, rgb("#b8483c")); box(c, bx + 4, y - 9, 1, 7, rgb("#5a4032")); box(c, bx + 5, y - 8, 3, 5, WHITE); box(c, bx + 1, y - 7, 3, 4, rgb("#f3e3c8"));
  } else if (mood.view === "neige") {
    for (let x = 0; x < w; x += 2) { const y = base - 12 - Math.abs(((x * 0.55) % 26) - 13) * 0.9; box(c, x, y, 2, base - y, mix(rgb("#9fb4cf"), rgb("#1f2b4d"), night * 0.8)); box(c, x, y, 2, 3, mix(WHITE, rgb("#5a6a92"), night * 0.6)); }
    for (let i = 0; i < w / 10; i++) { const x = i * 11 + (i % 3) * 3, hh = 6 + ((i * 5) % 6), k = mix(rgb("#3d6a5a"), rgb("#16283c"), night * 0.7); for (let j = 0; j < hh; j++) box(c, x - (j >> 1), base - hh + j, 1 + (j >> 1) * 2, 1, j % 3 === 0 ? mix(WHITE, rgb("#5a6a92"), night * 0.6) : k); }
    for (let i = 0; i < w / 5; i++) { const x = (i * 37 + Math.sin(t / 1300 + i) * 4 + w) % w, y = top + ((i * 23 + t / (38 + (i % 4) * 9)) % h); box(c, x, y, 1, 1, WHITE, 0.95); }
  } else {
    const px = w * 0.62, py = top + 13;
    for (let y = -9; y <= 9; y++) { const r = Math.floor(Math.sqrt(90 - y * y)); box(c, px - r, py + y, r * 2, 1, mix(rgb("#e98a5b"), rgb("#7a3f66"), (y + 9) / 22)); if (y === -2 || y === 4) box(c, px - r + 2, py + y, r * 2 - 5, 1, rgb("#f7b98a")); }
    box(c, px - 15, py, 30, 1, rgb("#ffe0b8"), 0.9);
    const s = (t / 16) % (w * 5); if (s < w) { box(c, s, top + 5 + s * 0.04, 5, 1, WHITE, 0.8); }
  }
}

// ---------- Petits objets ----------
const P: Palette = {
  G: rgb("#4f9d5d"), g: rgb("#357a48"), l: rgb("#86c67c"), T: rgb("#c9714a"), t: rgb("#a4553a"), W: rgb("#f7f4ee"), w: rgb("#d5d3dc"), K: rgb("#2a2536"), k: rgb("#444a63"),
  Y: rgb("#ffcf4a"), y: rgb("#e0a62f"), R: rgb("#d9534f"), r: rgb("#a83a40"), B: rgb("#4a7fd0"), b: rgb("#335fa6"), M: rgb("#9aa5bd"), m: rgb("#6e7992"), O: rgb("#e98a4b"), V: rgb("#9a6fd0"), S: rgb("#f0c39c"), N: rgb("#6b4632"), n: rgb("#8a5c40"),
};
const obj = (rows: string[]) => bake([{ rows, x: 1, y: 1 }], Math.max(...rows.map((r) => r.length)) + 2, rows.length + 2, P);
let cache: Record<string, Sprite> | null = null;
export const objects = () => (cache ||= {
  plante: obj(["....G.....", ".G..Gl..G.", ".Gl.GG.lG.", "..GG.G.GG.", ".l.GGGGG..", ".GG.GgG.l.", "..GgGgGGG.", "...GgGg...", "..TTTTTT..", "..TtttTT..", "...TTTT...", "...tttt..."]),
  haute: obj(["....G......", "..G.Gl..G..", "..GlG..GG..", ".l.GG.GG.l.", ".GG.GGG.GG.", "..GGGgGGG..", ".l..GgG..l.", ".GGGGgGGGG.", "...GgGgG...", "....gNg....", ".....N.....", ".....N.....", "..WWWWWWW..", "..WwwwwWW..", "...WWWWW...", "...WwwWW...", "...wwwww..."]),
  cactus: obj(["..GG..", "..Gl..", "G.Gl.G", "G.GlGG", "GGGl..", "..Gl..", ".TTTT.", ".tTTt."]),
  bouilloire: obj(["..KK..", ".MMMM.", "MMwMMM", "MMwMMK", "MMMMM.", ".mmmm."]),
  tasse: obj(["WWW.", "WwWW", "WwW.", ".ww."]),
  lampe: obj(["..YYYY..", ".YYYYYY.", "YYyyyyYY", "...KK...", "...KK...", "...KK...", "..KKKK.."]),
  livres: obj(["R.B.G.", "RYBWGV", "RYBWGV", "RYBWGV", "rybwgV"]),
  chat: obj([".K...K......", ".KKKKK......", ".KYKYK....K.", ".KKKKK.....K", "..KKKKKKKK.K", "..KKKKKKKKKK", "..KKKKKKKKK.", "..K.K..K.K.."]),
  chat2: obj(["............", "............", "............", ".K..K.......", ".KKKKKKKK...", "KKKKKKKKKKK.", "KKKKKKKKKKKK", ".KKKKKKKKKK."]),
  robot: obj(["...MMMM...", "..MwwwwM..", ".MMMMMMMM.", "mBmmmmmmYm", ".KK....KK."]),
  feuille: obj(["WWWWWWWWWWW", "WWWWWWWWWWW", "WbbbbbbWWWW", "WWWWWWWWWWW", "WkkkkkWkkWW", "WWWWWWWWWWW", "WkkkWkkkkWW", "WWWWWWWWWWW", "WkkkkkkWWWW", "WWWWWWWRRWW", "WkkkWWRRRRW", "WWWWWWRRRRW", "WWWWWWWRRWW", "WWWWWWWrWrW"]),
});

// ---------- Décor fixe ----------

// Le mur seul, du rang `top` jusqu'au sol : la page de présentation le prolonge au-dessus des étages.
export function paintWall(c: Ctx, mood: Mood, w: number, top: number, r: () => number) {
  box(c, 0, top, w, WALL - top, mood.wall);
  if (mood.id === "atelier")
    for (let y = top; y < WALL - 3; y += 4) for (let x = (y / 4) % 2 ? -4 : 0; x < w; x += 8) { const v = r(); box(c, x, y, 7, 3, v > 0.86 ? mix(mood.wall, WHITE, 0.14) : v < 0.2 ? mood.low : mood.wall); box(c, x, y + 3, 8, 1, mood.wall2); box(c, x + 7, y, 1, 3, mood.wall2); }
  if (mood.id === "littoral" || mood.id === "nuit") for (let x = 0; x < w; x += 7) box(c, x, top, 1, WALL - top, mood.wall2);
  if (mood.id === "chalet") for (let y = top; y < WALL; y += 7) { box(c, 0, y, w, 1, mix(mood.wall, WHITE, 0.18)); box(c, 0, y + 5, w, 2, mood.low); for (let i = 0; i < w / 40; i++) box(c, r() * w, y + 2, 5, 1, mood.wall2); }
  if (mood.id === "station") for (let x = 0; x < w; x += 30) { box(c, x, top, 1, WALL - top, mood.low); box(c, x + 1, top, 1, WALL - top, mix(mood.wall, WHITE, 0.4)); for (let y = 7 + Math.ceil((top - 7) / 33) * 33; y < WALL - 14; y += 33) { box(c, x + 4, y, 1, 1, mood.trim); box(c, x + 26, y, 1, 1, mood.trim); } }
  if (mood.id !== "atelier" && mood.id !== "chalet") { box(c, 0, WALL - 14, w, 14, mood.low); box(c, 0, WALL - 14, w, 1, mix(mood.low, WHITE, 0.35)); if (mood.id === "littoral") for (let x = 0; x < w; x += 7) box(c, x, WALL - 13, 1, 11, dark(mood.low, 0.12)); }
  box(c, 0, WALL - 2, w, 2, mood.trim);
}
// Ce que la nuit fait aux couleurs d'une pièce.
export const gloom = (mood: Mood, night: number) => mix(WHITE, rgb(mood.id === "nuit" ? "#a99ae0" : "#6f78b4"), night * (mood.id === "nuit" ? 0.45 : 0.62));

export type Room = { bg: Sprite; w: number; slots: Slot[]; windows: { x: number; y: number; w: number; h: number }[] };

// Dessine l'étage une seule fois ; les vitres restent transparentes pour laisser passer la vue animée.
export function paintRoom(mood: Mood, width: number, desks: number, fete = false, guests = 0): Room {
  const { w, slots } = layout(width, desks, fete, guests), [bg, c] = sheet(w, H), r = seeded(mood.id + w), O = objects();
  const windows: Room["windows"] = [];

  /* Mur */
  paintWall(c, mood, w, 4, r);

  /* Plafond et dalles : on voit l'étage en coupe. */
  box(c, 0, 0, w, 4, mood.slab); box(c, 0, 3, w, 1, dark(mood.slab, 0.4));
  /* Sol */
  box(c, 0, WALL, w, H - WALL, mood.floor);
  if (mood.id === "serre") for (let y = WALL, k = 0; y < H - 4; y += 5, k++) for (let x = (k % 2) * 8; x < w; x += 16) box(c, x, y, 8, 5, mood.floor2);
  else for (const y of [WALL, WALL + 4, WALL + 9, WALL + 15]) { box(c, 0, y, w, 1, mood.floor2); for (let x = r() * 30; x < w; x += 26 + r() * 30) box(c, x, y, 1, 5, mood.floor2); }
  box(c, 0, WALL, w, 1, dark(mood.floor, 0.3));
  box(c, 0, H - 4, w, 4, mood.slab); box(c, 0, H - 4, w, 1, mix(mood.slab, WHITE, 0.18));

  const pane = (x: number, y: number, pw: number, ph: number, cols: number, round = false) => {
    box(c, x - 2, y - 2, pw + 4, ph + 4, mood.frame); box(c, x - 2, y - 2, pw + 4, 1, mix(mood.frame, WHITE, 0.25));
    c.clearRect(x, y, pw, ph);
    for (let i = 1; i < cols; i++) box(c, x + (pw * i) / cols, y, 1, ph, mood.frame);
    if (mood.id !== "station") box(c, x, y + ph * 0.38, pw, 1, mood.frame);
    if (round) for (const [a, b] of [[0, 0], [1, 0], [0, 1], [pw - 1, 0], [pw - 2, 0], [pw - 1, 1], [0, ph - 1], [1, ph - 1], [0, ph - 2], [pw - 1, ph - 1], [pw - 2, ph - 1], [pw - 1, ph - 2]]) box(c, x + a, y + b, 1, 1, mood.frame);
    box(c, x - 3, y + ph + 2, pw + 6, 2, mix(mood.wood, WHITE, 0.1)); box(c, x - 3, y + ph + 3, pw + 6, 1, dark(mood.wood, 0.3));
    windows.push({ x, y, w: pw, h: ph });
  };
  const plank = (x: number, y: number, pw: number) => { box(c, x, y, pw, 2, mood.wood); box(c, x, y + 1, pw, 1, dark(mood.wood, 0.3)); };
  const lampAt = (x: number, y = 4) => { box(c, x, y, 1, 7, mood.slab); box(c, x - 3, y + 7, 7, 1, mood.metal); box(c, x - 4, y + 8, 9, 2, mood.metal); box(c, x - 3, y + 10, 7, 1, mood.lamp); };

  for (const s of slots) {
    const { x, w: sw } = s, mid = x + sw / 2;
    if (s.kind === "ascenseur") {
      box(c, x + 3, 18, 28, WALL - 18, dark(mood.metal, 0.35)); box(c, x + 3, 18, 28, 1, mix(mood.metal, WHITE, 0.3));
      box(c, x + 11, 12, 12, 5, mood.slab);
    } else if (s.kind === "cuisine") {
      plank(x + 5, 23, 36); for (let i = 0; i < 4; i++) c.drawImage(O.tasse, x + 7 + i * 7, 17);
      box(c, x + 3, 41, 42, 17, mix(mood.wood, WHITE, 0.12)); box(c, x + 2, 39, 44, 3, mix(mood.wood, WHITE, 0.4)); box(c, x + 2, 41, 44, 1, dark(mood.wood, 0.25));
      for (let i = 0; i < 3; i++) { box(c, x + 5 + i * 13, 44, 12, 11, mix(mood.wood, WHITE, 0.02)); box(c, x + 10 + i * 13, 46, 3, 1, mood.metal); }
      box(c, x + 3, 57, 42, 1, dark(mood.wood, 0.5)); c.drawImage(O.bouilloire, x + 6, 32); c.drawImage(O.tasse, x + 18, 34);
      box(c, x + 34, 29, 10, 10, P.w); box(c, x + 35, 30, 8, 5, P.K); box(c, x + 36, 36, 2, 1, P.R); lampAt(mid - 2);
    } else if (s.kind === "salon") {
      pane(x + 8, 11, 28, 20, 2, mood.id === "station");
    } else if (s.kind === "bureau") {
      const pw = Math.min(sw - 12, 40); pane(Math.round(mid - pw / 2), 9, pw, 21, pw > 30 ? 3 : 2, mood.id === "station");
    } else if (s.kind === "contrat") {
      const k = mix(mood.trim, mood.wall, 0.3);
      box(c, x + 1, 4, 24, WALL, k); box(c, x + 1, 4, 1, WALL, mix(k, WHITE, 0.25)); box(c, x + 24, 4, 1, WALL, dark(k, 0.4)); box(c, x - 1, WALL + 1, 28, 4, dark(k, 0.2)); box(c, x - 1, WALL + 1, 28, 1, mix(k, WHITE, 0.2));
      box(c, x + 9, 8, 8, 2, mood.metal); box(c, x + 10, 10, 6, 1, mood.lamp); for (let i = 0; i < 4; i++) box(c, x + 9 - i, 11 + i * 4, 8 + i * 2, 4, mood.lamp, 0.13 - i * 0.025);
    } else if (s.kind === "reunion") {
      box(c, x + 11, 8, 44, 24, mood.metal); box(c, x + 12, 9, 42, 22, P.W); box(c, x + 12, 31, 42, 1, dark(mood.metal, 0.3));
      for (let i = 1; i < 4; i++) box(c, x + 12 + i * 10.5, 11, 1, 18, P.w);
    } else if (s.kind === "chef" || s.kind === "invite") {
      pane(x + 12, 9, 34, 21, 2, mood.id === "station");
    } else if (s.kind === "deco") {
      if (sw > 44) { plank(x + 6, 24, 24); c.drawImage(O.livres, x + 8, 18); c.drawImage(O.cactus, x + 20, 15); c.drawImage(O.haute, x + sw - 20, 42); }
      else c.drawImage(O.haute, x + sw / 2 - 6, 42);
      if (sw > 60) { box(c, x + 34, 12, 18, 13, mood.frame); box(c, x + 35, 13, 16, 11, mix(mood.lamp, mood.sofa, 0.4)); box(c, x + 35, 19, 16, 5, mood.sofa); box(c, x + 41, 15, 4, 4, mood.lamp); }
    }
  }
  return { bg, w, slots, windows };
}

// ---------- Meubles posés devant ou derrière les personnages ----------
export function furniture(mood: Mood) {
  const make = (w: number, h: number, draw: (c: Ctx) => void) => { const [s, c] = sheet(w, h); draw(c); return s; };
  const W1 = mix(mood.wood, WHITE, 0.28), W2 = mood.wood, W3 = dark(mood.wood, 0.28), ink = dark(mood.wood, 0.75);
  return {
    desk: (tint: RGB) => make(36, 14, (c) => {
      box(c, 0, 0, 36, 4, ink); box(c, 1, 0, 34, 1, W1); box(c, 1, 1, 34, 2, W2); box(c, 1, 3, 34, 1, W3);
      box(c, 3, 4, 30, 6, ink); box(c, 4, 4, 28, 5, tint); box(c, 4, 4, 28, 1, dark(tint, 0.3)); box(c, 4, 8, 28, 1, dark(tint, 0.15));
      for (const x of [2, 31]) { box(c, x, 4, 3, 10, dark(mood.metal, 0.5)); box(c, x + 1, 4, 1, 9, mood.metal); }
    }),
    chair: make(16, 14, (c) => { box(c, 1, 0, 14, 14, dark(mood.metal, 0.6)); box(c, 0, 1, 16, 13, dark(mood.metal, 0.6)); box(c, 1, 1, 14, 12, dark(mood.metal, 0.25)); box(c, 2, 1, 12, 1, mood.metal); }),
    stool: make(12, 12, (c) => { box(c, 1, 0, 10, 12, dark(mood.metal, 0.6)); box(c, 0, 1, 12, 11, dark(mood.metal, 0.6)); box(c, 1, 1, 10, 10, dark(mood.metal, 0.3)); box(c, 2, 1, 8, 1, mood.metal); }),
    laptop: (tint: RGB, on: boolean) => make(16, 8, (c) => { box(c, 0, 0, 16, 8, rgb("#1f1c2c")); box(c, 1, 1, 14, 6, on ? rgb("#5b6484") : rgb("#434a62")); box(c, 1, 1, 14, 1, on ? rgb("#aab6d8") : rgb("#5b627c")); box(c, 7, 3, 2, 2, on ? mix(tint, WHITE, 0.6) : rgb("#343a50")); }),
    table: make(62, 14, (c) => { box(c, 0, 0, 62, 5, ink); box(c, 1, 0, 60, 1, W1); box(c, 1, 1, 60, 2, W2); box(c, 1, 3, 60, 1, W3); for (const x of [6, 52]) { box(c, x, 4, 4, 10, ink); box(c, x + 1, 4, 2, 9, W3); } }),
    boss: make(48, 16, (c) => {
      box(c, 0, 0, 48, 16, ink); box(c, 1, 0, 46, 1, W1); box(c, 1, 1, 46, 2, W2); box(c, 1, 4, 46, 11, W3); box(c, 1, 4, 46, 1, dark(mood.wood, 0.5));
      for (const x of [3, 33]) { box(c, x, 6, 12, 8, W2); box(c, x, 9, 12, 1, ink); box(c, x + 5, 7, 2, 1, mood.lamp); box(c, x + 5, 11, 2, 1, mood.lamp); }
    }),
    sofa: make(40, 20, (c) => {
      const k = mood.sofa, d = dark(k, 0.3), l = mix(k, WHITE, 0.2), o = dark(k, 0.75);
      box(c, 1, 0, 38, 18, o); box(c, 0, 5, 40, 13, o); box(c, 3, 1, 34, 9, k); box(c, 3, 1, 34, 1, l); box(c, 19, 2, 1, 8, d);
      box(c, 1, 6, 4, 11, k); box(c, 1, 6, 4, 1, l); box(c, 35, 6, 4, 11, k); box(c, 35, 6, 4, 1, l); box(c, 5, 10, 30, 4, l); box(c, 5, 13, 30, 4, d); box(c, 19, 10, 1, 4, d); box(c, 3, 18, 2, 2, o); box(c, 35, 18, 2, 2, o);
    }),
    door: make(13, WALL - 20, (c) => { box(c, 0, 0, 13, WALL - 20, mood.metal); box(c, 0, 0, 1, WALL - 20, mix(mood.metal, WHITE, 0.35)); box(c, 12, 0, 1, WALL - 20, dark(mood.metal, 0.4)); box(c, 4, 6, 5, 10, mix(mood.metal, WHITE, 0.14)); }),
  };
}

// Aperçu fixe d'une ambiance, pour la choisir d'un coup d'œil.
const seen = new Map<MoodId, string>();
export function thumbnail(id: MoodId) {
  let url = seen.get(id);
  if (!url) {
    const mood = MOODS[id], room = paintRoom(mood, 0, 1), at = Math.max(0, room.slots.find((s) => s.kind === "salon")!.x - 6), [c, x] = sheet(124, 66);
    x.translate(-at, -2);
    x.save(); x.translate(0, 5); paintView(x, mood, room.w, 0, 28, 4000, hourOf(mood.night > 0.5 ? 22 : 11)); x.restore();
    x.drawImage(room.bg, 0, 0);
    seen.set(id, (url = c.toDataURL()));
  }
  return url;
}
