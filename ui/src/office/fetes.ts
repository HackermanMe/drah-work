// Les fêtes : un ciel, un décor, une tenue et des rôles que les agents libres jouent. Le reste de l'étage ne change pas.
import { bake, dark, mix, oklch, rgb, seeded, type Palette, type RGB, type Sprite } from "./pixels";
import { BACK, FRONT, WALL, box } from "./rooms";
import type { Body, Office, Spot } from "./engine";
import type { Hat, Pose } from "./people";
import { PAYS, type Pays } from "./pays";
import { tr } from "@/lib/i18n";

type Ctx = CanvasRenderingContext2D;
type Items = [number, () => void][];
export interface Fete {
  name: string; title: () => string; tint: RGB; // dans les réglages, puis annoncée à l'étage
  days: [number, number]; // du… au, mois puis jour : 1231 = 31 décembre
  hour: number; // moment montré quand on la choisit dans les réglages
  duo: string[]; // deux rôles qui se répondent
  party?: (o: Office, t: number) => boolean; // tout le monde est de la fête
  joy?: (o: Office, t: number) => boolean; // tout le monde lève les bras, même assis
  hat: (id: string) => Hat;
  paint: (o: Office) => void;
  view: (o: Office, c: Ctx, t: number) => void;
  items: (o: Office, items: Items, t: number, step: number) => void;
  over: (o: Office, t: number, step: number) => void;
  spots: (o: Office) => [string, Spot][];
  actor: (o: Office, b: Body, t: number, step: number) => void;
}

// ---------- Outils ----------
const WHITE: RGB = [255, 255, 255], INK = rgb("#2a2536"), GOLD = rgb("#ffcf4a");
const Q: Palette = {
  G: rgb("#3f8f55"), g: rgb("#2b6b41"), l: rgb("#6bbf74"), W: rgb("#fbf8f1"), w: rgb("#cfd3e4"), K: INK, k: rgb("#4a4a66"), Y: GOLD, y: rgb("#d99a2b"), R: rgb("#d8383f"), r: rgb("#a5262f"),
  O: rgb("#f08a2c"), o: rgb("#c9661c"), N: rgb("#6b4632"), n: rgb("#9a6a48"), M: rgb("#b9c3d8"), m: rgb("#8490ab"), p: rgb("#ff8fb3"), q: rgb("#e0507f"), F: rgb("#f0c39c"), B: rgb("#4a7fd0"),
};
const made = new Map<string, Sprite>();
const pic = (key: string, rows: () => string[], pal: Palette = Q) => { let s = made.get(key); if (!s) { const r = rows(); made.set(key, (s = bake([{ rows: r, x: 1, y: 1 }], Math.max(...r.map((x) => x.length)) + 2, r.length + 2, pal))); } return s; };
const F: Record<string, string> = { A: ".#.#.#####.##.#", B: "##.#.###.#.###.", C: ".###..#..#...##", D: "##.#.##.##.###.", E: "####..##.#..###", F: "####..##.#..#..", G: ".###..#.##.#.##", H: "#.##.#####.##.#", I: "###.#..#..#.###", J: "..#..#..##.#.#.", K: "#.##.###.#.##.#", L: "#..#..#..#..###", M: "#.########.##.#", N: "##.#.##.##.##.#", O: "####.##.##.####", P: "####.#####..#..", Q: "####.##.####..#", R: "##.#.###.#.##.#", S: ".###...#...###.", T: "###.#..#..#..#.", U: "#.##.##.##.####", V: "#.##.##.##.#.#.", W: "#.##.########.#", X: "#.##.#.#.#.##.#", Y: "#.##.#.#..#..#.", Z: "###..#.#.#..###", "!": ".#..#..#.....#.", "-": "......###......", "'": ".#..#..........", ":": "....#.....#....", "0": "####.##.##.####", "1": ".#.##..#..#..#.", "2": "##...#.#.#..###", "3": "##...#.#...###.", "4": "#.##.####..#..#", "5": "####..##...###.", "6": ".###..####.####", "7": "###..#.#..#..#.", "8": "####.#####.####", "9": "####.####..###.", " ": "..............." };
const spell = (text: string) => [...text.toUpperCase().normalize("NFD")]; // un accent suit sa lettre
const wide = (text: string, s = 1) => spell(text).filter((ch) => ch in F).length * 4 * s - s;
const write = (o: Office, text: string, x: number, y: number, s: number, c: RGB, a = 1) => {
  let X = x - wide(text, s) / 2;
  for (const ch of spell(text)) {
    const g = F[ch];
    if (!g) { if (ch === "\u0308") for (const i of [0, 2]) o.rect(X - 4 * s + i * s, y - 2 * s, s, s, c, a); else if (ch < "\u0370") o.rect(X - 3 * s, y - 2 * s, 2 * s, s, c, a); continue; }
    for (let i = 0; i < 15; i++) if (g[i] === "#") o.rect(X + (i % 3) * s, y + Math.floor(i / 3) * s, s, s, c, a);
    X += 4 * s;
  }
};
const say = (o: Office, text: string, x: number, y: number, c: RGB = INK) => { const w = wide(text) + 4; o.rect(x - w / 2, y, w, 9, WHITE); o.rect(x - w / 2 + 1, y - 1, w - 2, 11, WHITE); o.rect(x - 1, y + 10, 2, 2, WHITE); write(o, text, x, y + 2, 1, c); };
const HEART = [".#.#.", "#####", "#####", ".###.", "..#.."], SMALL = ["#.#", "###", ".#."], NOTE = ["..##", "..#.", "..#.", "###.", "##.."];
const rise = (o: Office, rows: string[], x: number, y: number, t: number, colors: RGB[], n = 3, speed = 1700, h = 13) => { for (let i = 0; i < n; i++) { const p = (t / speed + i / n) % 1; o.rows(rows, x + Math.sin(p * 5 + i * 2) * 3 + (i - (n - 1) / 2) * 4, y - p * h, colors[i % colors.length], p < 0.15 ? p / 0.15 : 1 - p * p); } };
const sag = (x: number, span: number, y: number, d: number) => y + Math.round(d * Math.sin((Math.PI * (x % span)) / span));
const wire = (o: Office, k: RGB, span = 34, y = 4, d = 4) => { const c = o.room.bg.getContext("2d")!; for (let x = 0; x < o.room.w; x++) box(c, x, sag(x, span, y, d), 1, 1, k); };
const bulbs = (o: Office, step: number, cols: RGB[], span = 34, y = 4, d = 4, gap = 7) => { for (let i = 0, x = 2; x < o.room.w; i++, x += gap) { const on = (i + Math.floor(step / 2)) % 3 !== 0, c = cols[i % cols.length], Y = sag(x, span, y, d) + 1; if (on) o.rect(x - 1, Y - 1, 4, 5, c, 0.28); o.rect(x, Y, 2, 3, on ? c : dark(c, 0.45)); } };
const flags = (o: Office, cols: RGB[], span = 40, y = 4, d = 5) => { const c = o.room.bg.getContext("2d")!; wire(o, dark(cols[0], 0.6), span, y, d); for (let i = 0, x = 2; x < o.room.w; i++, x += 8) { const k = cols[i % cols.length], Y = sag(x + 2, span, y, d) + 1; [6, 6, 4, 4, 2].forEach((w, j) => box(c, x + (6 - w) / 2, Y + j, w, 1, j ? k : mix(k, WHITE, 0.25))); } };
// Feu d'artifice : une étincelle monte, puis s'ouvre.
const burst = (c: Ctx, x: number, y: number, p: number, cols: RGB[], r = 11) => {
  if (p < 0.25) return box(c, x, 27 - (27 - y) * (p / 0.25), 1, 2, WHITE, 0.9);
  const q = (p - 0.25) / 0.75, e = 1 - (1 - q) ** 3;
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, R = r * e * (i % 2 ? 0.62 : 1); for (let j = 0; j < 3; j++) box(c, x + Math.cos(a) * (R - j * 1.4 * (1 - q)), y + Math.sin(a) * (R - j * 1.4 * (1 - q)) * 0.85 + q * q * 4, 1, 1, cols[i % cols.length], (1 - q * q) * (1 - j * 0.28)); }
  if (q < 0.25) box(c, x - 1, y - 1, 3, 3, WHITE, 1 - q * 4);
};
const fireworks = (o: Office, c: Ctx, t: number, cols: RGB[][], every = 900, r = 11) => o.room.windows.forEach((w, i) => { for (let n = 0; n < 2; n++) { const T = t / (every * 2.1) + i * 0.37 + n * 0.5, k = Math.floor(T), R = seeded(`${i}${n}${k}`); burst(c, w.x + 3 + R() * (w.w - 6), 6 + R() * 11, T - k, cols[Math.floor(R() * cols.length)], r); } });
const confetti = (o: Office, t: number, cols: RGB[], a = 1) => { for (let i = 0; i < o.room.w / 4; i++) o.rect((i * 17 + Math.sin(t / 300 + i) * 3) % o.room.w, ((i * 29 + t / (24 + (i % 4) * 7)) % 90) - 8, 2, i % 2 ? 1 : 2, cols[i % cols.length], a); };
const ARRIVAL = 7000;
const arriving = (o: Office) => (o.since < ARRIVAL && !o.calm ? Math.min(1, (ARRIVAL - o.since) / 900) : 0);
// À l'arrivée sur l'étage, la fête s'annonce en grand pendant quelques secondes.
export function welcome(o: Office, f: Fete) {
  if (!arriving(o)) return;
  const text = f.title(), w = wide(text, 2) + 14, x = Math.round(o.camera + o.shown / 2), y = Math.round(4 - 30 * Math.max(0, 1 - o.since / 450, 1 - (ARRIVAL - o.since) / 450));
  o.rect(x - w / 2 - 1, y - 1, w + 2, 22, INK); o.rect(x - w / 2, y, w, 20, f.tint); o.rect(x - w / 2, y, w, 1, mix(f.tint, WHITE, 0.45)); o.rect(x - w / 2, y + 18, w, 2, dark(f.tint, 0.3));
  write(o, text, x, y + 6, 2, dark(f.tint, 0.6)); write(o, text, x, y + 5, 2, WHITE);
}
const f = (o: Office) => o.slot("fete"), mid = (o: Office) => Math.round(f(o).x + f(o).w / 2);
const done = (o: Office) => (o.scene.cards || []).filter((c) => c.column === 3);
const put = (o: Office, b: Body, pose: Pose, dx = 0, dy = 0, flip = false) => { b.dx = dx; b.dy = dy; o.image(b.p.get(pose), b.x - 10 + dx, b.y - 32 + dy, flip); };
const spot = (x: number, y: number): Spot => ({ x, y, pose: "fete" });
const working = (o: Office) => [...o.bodies.values()].find((b) => b.key === "bureau");
const flipHat = (h: Hat["front"]): Hat["front"] => h.map((l) => ({ ...l, x: 20 - l.x - Math.max(...l.rows.map((r) => r.length)), rows: l.rows.map((r) => [...r.padEnd(Math.max(...l.rows.map((q) => q.length)), ".")].reverse().join("")) }));
const same = (front: Hat["front"], noFace: Hat["front"] = front): Hat => ({ front, side: flipHat(noFace), back: flipHat(noFace) });
const among = (id: string, l: Hat[]) => l[Math.floor(seeded(id)() * l.length)];

// ---------- Noël ----------
const cap = (A: string, B: string, tip: string) => same([{ x: 3, y: 2, rows: [".....AAAA.......", "...AAAAAAAA.....", "..AAAAAAAAAA....", ".AAAAAAAAAAAA...", ".AAAAAAAAAAABB..", ".AAAAAAAAAAB.TTT", "33333333333333TTT", "33333333333333.T."].map((r) => r.replace(/A/g, A).replace(/B/g, B).replace(/T/g, tip)) }]);
const SANTA = cap("1", "2", "3"), ELF = cap("G", "D", "7");
const horns = [{ x: 3, y: 1, rows: ["0..0......0..0", "0.00......00.0", "000........000", ".00........00.", "..00......00..", "...0......0..."] }];
const DEER: Hat = { ...same(horns), front: [...horns, { x: 9, y: 16, rows: ["11"] }] };
const tree = () => pic("sapin", () => { const R: string[] = []; for (const [a, b, h] of [[3, 13, 9], [7, 19, 10], [11, 27, 12]]) for (let j = 0; j < h; j++) { let w = Math.round(a + ((b - a) * j) / (h - 1)); if (w % 2 === 0) w++; const row = [...Array(w)].map((_, i) => (j > h - 3 && (i + j) % 3 === 0 ? "g" : i < w * 0.3 && (i * 3 + j) % 4 === 0 ? "l" : i > w * 0.68 ? "g" : (i * 7 + j * 5) % 11 === 0 ? "l" : "G")).join(""); R.push(row.padStart(w + (27 - w) / 2, ".").padEnd(27, ".")); } for (let j = 0; j < 3; j++) R.push("............NNN............"); for (const w of [11, 11, 9, 9]) R.push("R".repeat(w - 2).padStart(w - 2 + (29 - w) / 2, ".").concat("rr").padEnd(27, ".").slice(0, 27)); return R; });
const BALLS: [number, number][] = [[-2, 8], [3, 11], [-5, 16], [2, 17], [7, 20], [-8, 29], [-2, 25], [5, 27], [10, 31], [-5, 33], [2, 33]];
const gift = (hue: number) => pic(`cadeau${hue}`, () => ["..Y..Y..", "...YY...", "CCCYYCCC", "CCCYYccc", "YYYYYYYY", "CCCYYccc", "CCCYYccc"], { ...Q, C: oklch(0.65, 0.17, hue), c: oklch(0.52, 0.15, hue) });
const LIGHTS = ["#ff5b5b", "#ffd45e", "#5fd08a", "#6fb6ff", "#ff9ad5"].map(rgb);
const noel: Fete = {
  name: tr("Christmas"), title: () => tr("Merry Christmas"), tint: rgb("#c2323b"), days: [1218, 1226], hour: 19, duo: ["fete-donne", "fete-recoit"],
  hat: (id) => among(id, [SANTA, SANTA, ELF, DEER]),
  paint(o) {
    const c = o.room.bg.getContext("2d")!;
    wire(o, rgb("#2b6b41"));
    for (const w of o.room.windows) for (let x = -2; x < w.w + 2; x++) { const h = 2 + Math.round(1.4 * Math.abs(Math.sin(x * 0.42 + w.x))); box(c, w.x + x, w.y + w.h + 2 - h, 1, h, x % 5 ? WHITE : rgb("#d9e6f5")); }
  },
  view(o, c, t) {
    const w = o.room.w;
    for (let i = 0; i < w / 2.6; i++) { const s = i % 3 === 0 ? 2 : 1, x = (i * 37 + Math.sin(t / 1100 + i) * 5 + w) % w, y = (i * 23 + t / (30 + (i % 5) * 9)) % 30; box(c, x, y, s, s, WHITE, s === 2 ? 1 : 0.8); }
    const X = ((t / 26) % (w + 260)) - 60, y = 7 + Math.sin(t / 420) * 1.5;
    c.drawImage(pic("traineau", () => ["....RR....", "...WRRR...", "N..FRRRN..", "NNRRRRNN.N", ".NNNNNNNN.", "Y.Y...Y..Y", ".YYYYYYYY."]), Math.round(X), Math.round(y));
    for (let i = 0; i < 2; i++) { c.drawImage(pic("renne", () => ["....n.n", ".....nR", "nnnnnn.", ".nnnn..", "n....n."]), Math.round(X + 16 + i * 10), Math.round(y - 1 - i + Math.sin(t / 160 + i) * 0.8)); box(c, X + 11 + i * 10, y + 4 - i, 5, 1, GOLD, 0.8); }
  },
  items(o, items, t, step) {
    const x = mid(o) + 4, s = tree(), top = BACK - s.height + 2, on = [...o.bodies.values()].some((b) => b.key === "fete-sapin" && !b.path.length), n = on ? Math.floor(t / 4200) % (BALLS.length + 3) : BALLS.length;
    items.push([BACK - 2, () => {
      o.image(s, x - 14, top);
      BALLS.forEach(([dx, dy], i) => { if (i < n) { const c = LIGHTS[i % 5]; o.rect(x + dx, top + dy, 3, 3, c); o.rect(x + dx, top + dy, 1, 1, WHITE, 0.8); } });
      for (let i = 0; i < 14; i++) { const y = 5 + i * 2.3, w = 2 + i * 0.75; if ((i + step) % 3) o.rect(x + Math.sin(i * 2.1) * w, top + y, 1, 1, GOLD); }
      const g = 0.16 + 0.1 * Math.sin(t / 300);
      o.rect(x - 3, top - 7, 7, 12, GOLD, g); o.rect(x - 6, top - 4, 13, 6, GOLD, g); o.rows(["...#...", "...#...", "#######", ".#####.", "..###..", ".##.##."], x - 3, top - 4, GOLD);
    }]);
    done(o).slice(0, 9).forEach((c, i) => items.push([BACK + 0.6 + (i > 4 ? 1 : 0), () => o.image(gift(c.hue), x - 19 + (i % 5) * 7.5 + (i > 4 ? 4 : 0), BACK - 5 + (i > 4 ? 5 : 0))]));
    // Une chaussette par agent, à sa couleur, sous la fenêtre du salon.
    const sofa = o.slot("salon"), all = o.desks.slice(0, 6);
    all.forEach((id, i) => { const X = sofa.x + 23 - all.length * 3.5 + i * 7, k = oklch(0.62, 0.16, o.bodies.get(id)!.a.hue); items.push([40, () => { o.rect(X, 34, 5, 2, WHITE); o.rect(X + 1, 36, 3, 4, k); o.rect(X + 1, 39, 5, 3, k); o.rect(X + 1, 41, 5, 1, dark(k, 0.3)); }]); });
  },
  over(o, _t, step) { bulbs(o, step, LIGHTS); },
  spots(o) { const x = mid(o), s = o.slot("salon"); return [["fete-sapin", spot(x - 14, BACK + 1)], ["fete-donne", spot(o.slot("contrat").x, FRONT - 2)], ["fete-recoit", spot(o.slot("contrat").x + 26, FRONT - 2)], ["fete-chocolat", spot(s.x + 17, BACK + 1)], ["fete-chante", spot(o.slot("reunion").x + 6, FRONT - 2)]]; },
  actor(o, b, t) {
    if (b.key === "fete-sapin") { const p = (t % 4200) / 4200, c = LIGHTS[Math.floor(t / 4200) % (BALLS.length + 3) % 5]; put(o, b, p < 0.3 ? "sideHold" : p < 0.85 ? "write" : "back"); if (p < 0.3) o.rect(b.x + 5, b.y - 11, 3, 3, c); else if (p < 0.8) o.rect(b.x + 6, b.y - 22, 3, 3, c); return; }
    if (b.key === "fete-chocolat") { const T = (t + b.seed) % 5200; put(o, b, T < 1300 ? "sip" : T % 3600 < 150 ? "blink" : "mug", 0, -2); return rise(o, ["##"], b.x + (T < 1300 ? 0 : 4), b.y - 18, t, [WHITE], 2, 1900, 8); }
    if (b.key === "fete-chante") { const T = t % 1400; put(o, b, T < 800 ? "talk" : "stand", 0, T < 700 ? 0 : -1); return rise(o, NOTE, b.x + 8, b.y - 24, t, [GOLD, LIGHTS[2], LIGHTS[0]], 3, 2100); }
    // Un cadeau change de mains, on l'ouvre, puis c'est au tour de l'autre.
    const k = Math.floor(t / 7600) % 2, p = (t % 7600) / 1000, gives = (b.key === "fete-donne") === (k === 0), left = b.key === "fete-donne", dir = left ? 1 : -1, other = [...o.bodies.values()].find((x) => x !== b && (x.key === "fete-donne" || x.key === "fete-recoit") && !x.path.length), s = gift(k ? 25 : 262);
    if (!other) { put(o, b, "hold"); return o.image(s, b.x - 5, b.y - 15); }
    if (gives) { put(o, b, p < 3 ? "sideHold" : p > 4 && p < 6.6 ? "talk" : "side", 0, 0, !left); if (p < 3) { const q = Math.max(0, Math.min(1, (p - 2) / 1)), X = b.x + dir * (8 + q * 8); o.image(s, X - 5, b.y - 15 - Math.sin(q * Math.PI) * 3); } return; }
    if (p < 3) return put(o, b, p > 1.2 ? "sideHold" : "side", 0, 0, !left);
    const open = p > 4.1, jump = open && p < 5.6 ? -Math.abs(Math.sin((p - 4.1) * 6.3)) * 4 : 0;
    put(o, b, open && p < 6.6 ? "cheer" : "hold", 0, jump);
    if (!open) return o.image(s, b.x - 5, b.y - 15);
    if (p < 6.6) { o.image(s, b.x - 5, b.y - 6); rise(o, SMALL, b.x - 1, b.y - 30, t, [LIGHTS[0], LIGHTS[4]], 3, 1300); }
  },
};

// ---------- Nouvel An ----------
const cone = (a: string, b: string) => same([{ x: 6, y: 0, rows: ["...77...", "...AA...", "...AA...", "..BBBB..", "..AAAA..", ".AAAAAA.", ".BBBBBB.", "AAAAAAAA"].map((r) => r.replace(/A/g, a).replace(/B/g, b)) }]);
const HOUR = 3_600_000, year = (d = new Date()) => d.getFullYear() + (d.getMonth() > 5 ? 1 : 0);
// Ce qui reste avant minuit, puis une heure de fête. Choisie dans les réglages, la soirée défile en boucle : dix secondes de compte à rebours, neuf de fête.
const eve = (o: Office, t: number) => {
  const d = new Date(), left = o.scene.fete === "an" ? 10_000 - (t % 19_000) : +new Date(year(d), 0, 1) - +d, party = left <= 0 && left > -HOUR && !o.calm;
  return { left, party, joy: party && -left % 20_000 < 4200 };
};
const COLS = [["#ff5b7a", "#ffd45e"], ["#6fb6ff", "#ffffff"], ["#8df0a8", "#ffd45e"], ["#d78bff", "#ff9ad5"]].map((l) => l.map(rgb));
const an: Fete = {
  name: tr("New Year"),
  title: () => { const d = new Date(); return d.getMonth() === 11 && d.getDate() === 31 ? tr("New Year's Eve") : tr("Happy New Year {0}", year(d)); },
  tint: rgb("#3b3580"), days: [1231, 105], hour: 23.9, duo: ["fete-tchin1", "fete-tchin2"],
  party: (o, t) => { const e = eve(o, t); return e.party || (e.left > 0 && e.left < 60_000); }, // la dernière minute, chacun arrive
  joy: (o, t) => eve(o, t).joy,
  hat: (id) => among(id, [cone("C", "7"), cone("L", "C"), cone("7", "C")]),
  paint(o) { wire(o, rgb("#6b7196"), 46, 4, 5); },
  view(o, c, t) { const { party } = eve(o, t); if (party || o.dusk) fireworks(o, c, t, COLS, party ? 520 : 1700, party ? 13 : 8); },
  items(o, items, t, step) {
    const x = mid(o), { left, party } = eve(o, t), two = (n: number) => String(Math.floor(n)).padStart(2, "0");
    items.push([41, () => {
      o.rect(x - 24, 9, 48, 23, rgb("#17142b")); o.rect(x - 23, 10, 46, 21, party && step % 2 ? rgb("#3a2350") : rgb("#241d44"));
      for (let i = 0; i < 24; i++) if ((i + step) % 2) o.rect(x - 24 + (i % 12) * 4.2, i < 12 ? 8 : 32, 2, 1, GOLD);
      if (left > 0 && left <= 10_000) return write(o, String(Math.ceil(left / 1000)), x, 13, 3, left % 1000 > 820 ? WHITE : GOLD);
      if (left > 0 && o.calm) return write(o, String(year()), x, 16, 2, GOLD); // calme : l'image est fixe, donc pas de compte à rebours
      const wait = left > 0;
      write(o, wait ? tr("MIDNIGHT IN") : tr("NEW YEAR"), x, 13, 1, WHITE);
      write(o, wait ? (left > HOUR ? `${Math.floor(left / HOUR)}:${two((left % HOUR) / 60_000)}` : `${two(left / 60_000)}:${two((left % 60_000) / 1000)}`) : String(year()), x, 20, 2, party && step % 2 ? WHITE : GOLD);
    }], [BACK - 1, () => {
      // Le buffet : des verres, une bouteille, une étoile qui tourne.
      o.rect(x - 19, 50, 38, 12, INK); o.rect(x - 18, 50, 36, 3, WHITE); o.rect(x - 18, 53, 36, 8, rgb("#e6e9f5")); for (let i = 0; i < 6; i++) o.rect(x - 16 + i * 6, 54, 2, 6, rgb("#c4c9de"));
      for (let i = 0; i < 4; i++) { o.rect(x - 15 + i * 6, 45, 3, 3, GOLD, 0.95); o.rect(x - 14 + i * 6, 48, 1, 2, rgb("#c9d3ea")); }
      o.rect(x + 11, 42, 4, 8, rgb("#2b6b41")); o.rect(x + 12, 39, 2, 3, rgb("#2b6b41")); o.rect(x + 11, 45, 4, 2, GOLD);
    }]);
  },
  over(o, t, step) {
    const s = o.slot("salon"), x = s.x + 22, { party } = eve(o, t), bright = party || o.dusk;
    // La boule à facettes et ses éclats sur les murs.
    o.rect(x, 4, 1, 4, INK); o.rows([".#####.", "#######", "#######", "#######", ".#####."], x - 3, 8, rgb("#c9d3ea")); for (let i = 0; i < 9; i++) o.rect(x - 3 + ((i * 5 + step) % 7), 8 + (i % 5), 1, 1, [WHITE, rgb("#ff9ad5"), rgb("#8fd0ff")][i % 3]);
    if (bright) for (let i = 0; i < o.room.w / 13; i++) { const X = (i * 41 + t / (party ? 16 : 34)) % o.room.w, Y = 10 + ((i * 19) % 60); o.rect(X, Y, 3, 2, COLS[i % 4][0], party ? 0.42 : 0.22); }
    bulbs(o, step * (party ? 2 : 1), COLS.map((c) => c[0]), 46, 4, 5, 8);
    const a = party ? 1 : new Date().getMonth() === 11 && o.scene.fete === "auto" ? 0 : arriving(o); // la veille, on garde les confettis pour minuit
    if (a) confetti(o, t, COLS.flat(), a);
  },
  spots(o) { const x = mid(o), s = o.slot("salon"); return [["fete-compte", spot(x + 33, FRONT - 3)], ["fete-tchin1", spot(x - 52, FRONT - 2)], ["fete-tchin2", spot(x - 29, FRONT - 2)], ["fete-danse", spot(s.x + 38, FRONT - 1)], ["fete-danse2", spot(o.slot("reunion").x + 4, FRONT - 1)]]; },
  actor(o, b, t) {
    const { left, joy } = eve(o, t);
    if (joy) return put(o, b, "cheer", 0, -Math.abs(Math.sin(t / 150 + b.seed)) * 6);
    if (left > 0 && left < 10_000 && b.key !== "fete-compte") { const beat = left % 1000 > 780; return put(o, b, beat ? "cheer" : "hold", 0, beat ? -2 : 0); }
    if (b.key.startsWith("fete-danse")) { const n = Math.floor((t + b.seed) / 260) % 8; return put(o, b, (["wing1", "wave", "wing1", "hold", "wing2", "cheer", "wing2", "hold"] as Pose[])[n], [0, 1, 2, 1, 0, -1, -2, -1][n], n % 2 ? -1 : 0, n > 3); }
    if (b.key === "fete-compte") return left > 0 && left < 60_000 ? put(o, b, left % 1000 > 500 ? "write" : "back", 0, left % 1000 > 840 ? -1 : 0) : put(o, b, (t + b.seed) % 3000 < 1700 ? "toast" : "mug");
    const p = (t % 2600) / 2600, first = b.key === "fete-tchin1", q = p > 0.35 && p < 0.6 ? 1 : 0;
    put(o, b, q ? "sideHold" : "side", (first ? 1 : -1) * q, 0, !first);
    const X = b.x + (first ? 1 : -1) * (7 + q * 2); o.rect(X - 1, b.y - 13 - q, 3, 3, GOLD); o.rect(X, b.y - 10 - q, 1, 2, rgb("#c9d3ea"));
    if (q && first) for (const [dx, dy] of [[0, -4], [-3, -2], [3, -2]]) o.rect(b.x + 11 + dx, b.y - 14 + dy, 1, 1, WHITE);
  },
};

// ---------- Saint-Valentin ----------
const LOVE = same([{ x: 3, y: 1, rows: ["q.q........q.q", "qqq........qqq", ".q..........q.", ".1..........1.", "..1........1..", "...1......1..."] }]);
const PINK = rgb("#ff6f9c"), ROSE = rgb("#ffb3c9"), RED = rgb("#d8383f");
const coeur: Fete = {
  name: tr("Valentine's Day"), title: () => tr("Happy Valentine's Day"), tint: rgb("#d94a78"), days: [214, 214], hour: 18.5, duo: ["fete-rose1", "fete-rose2"],
  hat: () => LOVE,
  paint(o) { const c = o.room.bg.getContext("2d")!; wire(o, rgb("#8a4a5c"), 40, 4, 5); for (let i = 0, x = 4; x < o.room.w; i++, x += 10) { const Y = sag(x + 2, 40, 4, 5) + 1; HEART.forEach((r, j) => [...r].forEach((ch, k) => ch === "#" && box(c, x + k, Y + j, 1, 1, [PINK, RED, WHITE][i % 3]))); } const R = seeded("petales"); for (let i = 0; i < o.room.w / 7; i++) box(c, R() * o.room.w, WALL + 3 + R() * 15, 2, 1, i % 2 ? PINK : ROSE, 0.9); },
  view(o, c, t) {
    ["#ff9fb0", "#ffb9a8", "#ffd9b5"].forEach((k, i) => box(c, 0, (28 * i) / 3, o.room.w, 10, rgb(k), 0.55));
    o.room.windows.forEach((w, i) => { const p = (t / 9000 + i * 0.31) % 1, x = w.x + 6 + ((i * 11) % (w.w - 14)) + Math.sin(t / 900 + i) * 2, y = 28 - p * 38, k = i % 2 ? PINK : RED; const big = [".##.##.", "#######", "#######", "#######", ".#####.", "..###..", "...#..."]; big.forEach((r, j) => [...r].forEach((ch, n) => ch === "#" && box(c, x + n, y + j, 1, 1, n < 2 && j < 3 ? mix(k, WHITE, 0.5) : k))); box(c, x + 3, y + 7, 1, 4, INK, 0.6); box(c, x + 2, y + 11, 3, 2, rgb("#9a6a48")); });
  },
  items(o, items, t) {
    const x = mid(o), n = Math.min(6, done(o).length);
    items.push([BACK - 1, () => {
      // La boîte aux mots doux, un ballon par mot reçu.
      for (let i = 0; i < n; i++) { const X = x - 17 + i * 7, Y = 17 + ((i * 5) % 9) + Math.sin(t / 700 + i) * 1.2; o.rect(X + 2.5, Y + 6, 1, 38 - Y, WHITE, 0.7); o.rows(HEART, X, Y, dark([PINK, RED, ROSE][i % 3], 0.35)); o.rows(HEART.map((r) => r.replace(/^#/, ".")), X, Y, [PINK, RED, ROSE][i % 3]); o.rect(X + 1, Y + 1, 1, 1, WHITE); }
      o.rect(x - 12, 43, 24, 19, INK); o.rect(x - 11, 44, 22, 17, PINK); o.rect(x - 11, 44, 22, 2, mix(PINK, WHITE, 0.45)); o.rect(x - 11, 58, 22, 3, dark(PINK, 0.25)); o.rect(x - 6, 47, 12, 2, INK); o.rows(HEART, x - 2.5, 51, WHITE);
    }]);
    for (const id of o.desks) items.push([66.2, () => { const X = o.seat(id) - 17; o.rect(X + 1, 51, 3, 4, rgb("#8fd0ff")); o.rect(X + 2, 47, 1, 4, Q.g); o.rect(X + 1, 45, 3, 3, RED); o.rect(X + 2, 45, 1, 1, PINK); }]);
  },
  over() { /* le décor suffit */ },
  spots(o) { const x = mid(o), s = o.slot("salon"); return [["fete-mot", spot(x - 19, BACK + 2)], ["fete-rose1", spot(o.slot("contrat").x + 2, FRONT - 2)], ["fete-rose2", spot(o.slot("contrat").x + 25, FRONT - 2)], ["fete-guitare", spot(s.x + 20, FRONT - 2)], ["fete-cupidon", spot(o.slot("contrat").x + 58, BACK + 1)]]; },
  actor(o, b, t) {
    const p = (t % 6400) / 1000;
    if (b.key === "fete-mot") { const q = (t % 3400) / 3400; put(o, b, q < 0.75 ? "sideHold" : "side"); if (q < 0.7) { const X = b.x + 6 + Math.max(0, q - 0.45) * 22, Y = b.y - 13 - Math.sin(Math.max(0, q - 0.45) * 12) * 3; o.rect(X, Y, 7, 5, WHITE); o.rect(X, Y, 7, 1, rgb("#e6c9d3")); o.rect(X + 3, Y + 2, 1, 1, RED); } else rise(o, SMALL, b.x + 17, b.y - 22, t, [RED, PINK], 2, 1100, 9); return; }
    if (b.key === "fete-guitare") { put(o, b, t % 2400 < 1300 ? "talk" : "hold", 0, Math.floor(t / 300) % 2 ? 0 : -1); o.image(pic("guitare", () => ["........KK", ".......nn.", "......nn..", ".OOO.nn...", "OOOOOn....", "OOKKOO....", "OOKKOO....", ".OOOOO....", "..OOO....."]), b.x - 8, b.y - 15 + (Math.floor(t / 300) % 2 ? 0 : -1)); o.rect(b.x - 2 + (Math.floor(t / 150) % 2), b.y - 8, 2, 2, b.p.look.skin > 2 ? rgb("#8a5533") : rgb("#f3bf97")); return rise(o, NOTE, b.x + 8, b.y - 24, t, [PINK, RED, WHITE], 3, 2000); }
    if (b.key === "fete-cupidon") {
      const y = -9 + Math.sin(t / 350) * 2, w = Math.floor(t / 130) % 2; b.dy = y;
      for (const s of [-1, 1]) for (let i = 0; i < 4; i++) o.rect(b.x + s * (6 + i * 2) - 1, b.y - 13 + y - i * (w ? 1.4 : 0.2), 2, 5 - i, WHITE);
      put(o, b, "side", 0, y, true); o.rows([".#.", "#..", "#..", "#..", ".#."].map((r) => r), b.x - 10, b.y - 14 + y, rgb("#9a6a48"));
      const q = (p - 2.2) / 0.9; if (q > 0 && q < 1) { const X = b.x - 10 - q * 24, Y = b.y - 12 + y + q * 6; o.rect(X, Y, 7, 1, WHITE); o.rows(SMALL, X - 2, Y - 1, RED); } return;
    }
    const left = b.key === "fete-rose1";
    if (left) { put(o, b, p < 3.2 ? "sideHold" : "side", 0, 0); if (p < 3.2) { o.rect(b.x + 7, b.y - 14, 1, 6, Q.g); o.rect(b.x + 6, b.y - 17, 3, 3, RED); o.rect(b.x + 7, b.y - 17, 1, 1, PINK); } return; }
    if (p < 3.1) return put(o, b, p > 1.8 ? "sideHold" : "side", 0, 0, true);
    put(o, b, p < 5.6 ? "wave" : "hold", 0, p < 4.4 ? -Math.abs(Math.sin(p * 7)) * 3 : 0); const X = p < 5.6 ? b.x + 7 : b.x - 1, Y = p < 5.6 ? b.y - 27 : b.y - 17; o.rect(X, Y, 1, 5, Q.g); o.rect(X - 1, Y - 3, 3, 3, RED); rise(o, HEART, b.x - 9, b.y - 28, t, [PINK, RED], 2, 1500, 12);
  },
};

// ---------- Halloween ----------
const WITCH = same([{ x: 1, y: 0, rows: ["..........44......", ".........444......", ".......44444......", "......444445......", "......4444455.....", ".....44444455.....", ".....66666666.....", "....4447774455....", "444444444444444445", ".5555555555555555."] }]);
const DEVIL = same([{ x: 4, y: 3, rows: ["1..........1", "11........11", "121......121", ".12......21."] }]), CAT = same([{ x: 4, y: 3, rows: ["K..........K", "KK........KK", "KqK......KqK", "KqqK....KqqK", "KKKK....KKKK"] }]);
const FIRE = [rgb("#ffd45e"), rgb("#ff9f3f"), rgb("#fff2b0")];
const pumpkin = (R: number, h: number) => pic(`citrouille${R}`, () => { const rows: string[] = [`${".".repeat(R)}gG`, `${".".repeat(R - 1)}gG`]; for (let y = 0; y < h; y++) { const w = Math.round(R * Math.sqrt(1 - ((y - (h - 1) / 2) / (h / 2 + 0.4)) ** 2)); rows.push([...Array(w * 2 + 1)].map((_, i) => (Math.abs(i - w) % Math.round(R / 2.4) === 0 && i !== w ? "o" : i > w * 1.6 ? "o" : "O")).join("").padStart(R + w + 1, ".")); } return rows; });
const halloween: Fete = {
  name: tr("Halloween"), title: () => tr("Happy Halloween"), tint: rgb("#6a3fa0"), days: [1028, 1031], hour: 21, duo: ["fete-fantome", "fete-peur"],
  hat: (id) => among(id, [WITCH, WITCH, DEVIL, CAT]),
  paint(o) {
    const c = o.room.bg.getContext("2d")!; flags(o, ["#f08a2c", "#2a2536", "#7a4fb0"].map(rgb), 44, 4, 5);
    const web = (x: number, y: number, s: number) => { for (let i = 0; i < 12; i++) { box(c, x + s * i, y, 1, 1, WHITE, 0.55); box(c, x, y + i, 1, 1, WHITE, 0.55); if (i < 9) box(c, x + s * i, y + i, 1, 1, WHITE, 0.55); } for (const r of [4, 8]) for (let i = 0; i <= r; i++) box(c, x + s * i, y + r - i, 1, 1, WHITE, 0.45); };
    for (const w of o.room.windows) { web(w.x, w.y, 1); web(w.x + w.w - 1, w.y, -1); }
  },
  view(o, c, t) {
    ["#2b1746", "#5a2a55", "#b3502f"].forEach((k, i) => box(c, 0, (28 * i) / 3, o.room.w, 10, rgb(k), 0.42));
    const w = o.room.windows[Math.min(1, o.room.windows.length - 1)], x = w.x + w.w / 2 - 1; for (let y = -8; y <= 8; y++) { const r = Math.floor(Math.sqrt(68 - y * y)); box(c, x - r, 13 + y, r * 2, 1, rgb("#ffe3a0")); } box(c, x - 4, 9, 3, 2, rgb("#ecc77d")); box(c, x + 1, 15, 4, 2, rgb("#ecc77d")); box(c, x + 3, 8, 2, 1, rgb("#ecc77d"));
    for (let i = 0; i < o.room.w / 38; i++) { const X = (i * 67 + t / (22 + (i % 3) * 7)) % (o.room.w + 20) - 10, Y = 5 + ((i * 7) % 15) + Math.sin(t / 260 + i) * 2, up = Math.floor(t / 130 + i) % 2; for (const [dx, dy] of up ? [[-3, -2], [-2, -1], [-1, 0], [0, 0], [1, 0], [2, -1], [3, -2], [0, 1]] : [[-3, 1], [-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [3, 1], [0, 1]]) box(c, X + dx, Y + dy, 1, 1, rgb("#140d22")); }
  },
  items(o, items, t, step) {
    const x = mid(o) + 3, on = [...o.bodies.values()].some((b) => b.key === "fete-creuse" && !b.path.length), p = on ? (t % 9000) / 9000 : 1, s = pumpkin(12, 15), y = BACK + 5 - s.height, lit = p > 0.78, g = lit ? FIRE[step % 3] : rgb("#6b2f0e");
    items.push([BACK + 3, () => {
      if (lit) o.rect(x - 17, y - 2, 35, 22, FIRE[1], 0.16 + 0.05 * (step % 2)); o.image(s, x - 13, y);
      if (p > 0.2) { o.rows(["..#", ".##", "###"], x - 7, y + 6, g); } if (p > 0.38) o.rows(["#..", "##.", "###"], x + 4, y + 6, g); if (p > 0.6) o.rows(["#.........#", "###.###.###", ".#########.", "..##.#.##.."], x - 5, y + 12, g);
    }]);
    // Une petite citrouille allumée par tâche finie.
    const free = o.room.slots.filter((k) => k.kind === "contrat" || k.kind === "deco" || k.kind === "ascenseur" || k.kind === "chef" || k.kind === "salon");
    done(o).slice(0, 8).forEach((_, i) => { const k = free[i % free.length], X = k.x + (i < free.length ? 3 : k.w - 12), q = pumpkin(4, 6); items.push([58 + (i % 2), () => { o.rect(X - 3, 54, 16, 9, FIRE[1], 0.14); o.image(q, X, 62 - q.height + 1); const e = FIRE[(step + i) % 3]; o.rect(X + 3, 58, 1, 2, e); o.rect(X + 7, 58, 1, 2, e); o.rect(X + 4, 61, 3, 1, e); }]); });
  },
  over(o, t) { for (let i = 0; i < o.room.w / 16; i++) { const X = ((i * 31 + t / 90) % (o.room.w + 60)) - 40; o.rect(X, 66 + ((i * 5) % 9), 34, 3, rgb("#cdb8f0"), 0.1); o.rect(X + 6, 65 + ((i * 5) % 9), 20, 5, rgb("#cdb8f0"), 0.09); } },
  spots(o) { const x = mid(o), s = o.slot("salon"), w = working(o); return [["fete-creuse", spot(x + 3, BACK - 1)], ["fete-fantome", spot(s.x + 8, FRONT - 1)], ["fete-peur", spot(s.x + 35, FRONT - 1)], ["fete-bonbon", spot(w ? w.spot.x - 21 : o.slot("reunion").x, FRONT - 1)], ["fete-peur2", spot(o.slot("reunion").x + 4, FRONT - 1)]]; },
  actor(o, b, t, step) {
    const T = t % 6500, p = T / 6500;
    if (b.key === "fete-creuse") { const q = (t % 9000) / 9000; put(o, b, q > 0.78 ? "cheer" : Math.floor(t / 210) % 2 ? "type1" : "type2", 0, q > 0.78 ? -Math.abs(Math.sin(t / 160)) * 2 : 0); if (q < 0.78 && step % 2) { o.rect(b.x - 4 + (step % 5) * 2, b.y - 12, 1, 1, FIRE[0]); } return; }
    if (b.key === "fete-fantome") {
      const s = pic("drap", () => { const R: string[] = []; for (let y = 0; y < 25; y++) { const w = y < 8 ? Math.round(8 * Math.sqrt(1 - ((8 - y) / 8.6) ** 2)) : 8 + (y > 18 ? 1 : 0); let r = [...Array(w * 2)].map((_, i) => (i > w * 1.55 || (y > 15 && i % 5 === 3) ? "w" : "W")).join(""); if (y >= 9 && y <= 12) r = r.split("").map((ch, i) => (Math.abs(i - (w - 4)) < 1.5 || Math.abs(i - (w + 3)) < 1.5 ? "K" : ch)).join(""); if (y > 22) r = r.split("").map((ch, i) => (Math.floor(i / 3) % 2 ? "." : ch)).join(""); R.push(r.padStart(w + 9, ".")); } return R; });
      if (p > 0.8) { put(o, b, "cheer", 0, -(Math.floor(t / 160) % 2)); o.rect(b.x - 9, b.y - 3, 18, 3, WHITE); o.rect(b.x - 7, b.y - 5, 12, 2, rgb("#cfd3e4")); return; }
      const dx = p < 0.5 ? -9 + (p / 0.5) * 9 : 3, dy = p > 0.5 && p < 0.62 ? -Math.sin(((p - 0.5) / 0.12) * Math.PI) * 7 : Math.floor(t / 280) % 2 ? -1 : 0; b.dx = dx; b.dy = dy;
      o.image(s, b.x - 10 + dx, b.y - 27 + dy); if (p > 0.5 && p < 0.72) say(o, tr("BOO!"), b.x + dx + 2, b.y - 47 + dy, rgb("#5a2a88")); return;
    }
    if (b.key.startsWith("fete-peur")) { const far = b.key === "fete-peur2", q = far ? p - 0.05 : p, hit = q > 0.52 && q < 0.8; put(o, b, hit ? "scared" : p > 0.8 ? "talk" : "mug", hit ? (Math.floor(t / 60) % 2 ? 1 : 0) : 0, q > 0.52 && q < 0.64 ? -Math.sin(((q - 0.52) / 0.12) * Math.PI) * (far ? 4 : 9) : 0); if (hit) { write(o, "!", b.x + 14, b.y - 32, 2, rgb("#ffd45e")); for (const [dx, d] of [[-9, 0], [11, 3], [-12, 5]]) o.rect(b.x + dx, b.y - 22 + d + (q - 0.52) * 60, 1, 2, rgb("#8fd0ff")); } return; }
    // De bureau en bureau, un seau à la main : celui qui travaille lui lance un bonbon sans s'arrêter.
    put(o, b, "sideHold", 0, Math.floor(t / 400) % 2 ? 0 : -1); o.rect(b.x + 4, b.y - 9, 8, 6, INK); o.rect(b.x + 5, b.y - 8, 6, 5, Q.O); o.rect(b.x + 6, b.y - 7, 1, 1, INK); o.rect(b.x + 9, b.y - 7, 1, 1, INK);
    const q = (t % 2400) / 1100; if (q < 1) { const X = b.x + 21 - q * 13, Y = b.y - 24 - Math.sin(q * Math.PI) * 9 + q * 13; o.rect(X, Y, 3, 2, [RED, rgb("#6fd08a"), PINK][Math.floor(t / 2400) % 3]); o.rect(X - 1, Y, 1, 1, WHITE); o.rect(X + 3, Y, 1, 1, WHITE); }
  },
};

// ---------- Fête nationale : tout vient de la fiche du pays ----------
const pays = (d: Pays): Fete => {
  const cols = d.guirlande.map((k) => rgb(d.couleurs[k])), pal: Palette = Object.fromEntries(Object.entries(d.couleurs).map(([k, v]) => [k, rgb(v)])), W = d.drapeau[0].length, H = d.drapeau.length;
  const banner = (o: Office, x: number, y: number, t: number, s = 1, part = 1) => { for (let i = 0; i < W; i += part) { const dy = Math.round(Math.sin(t / 260 - i * 0.42) * 1.3 * Math.min(1, i / 6)), sh = Math.cos(t / 260 - i * 0.42); for (let j = 0; j < H; j += part) { const k = pal[d.drapeau[j][i]]; o.rect(x + (i / part) * s, y + (j / part) * s + dy, s, s, sh > 0.55 ? mix(k, WHITE, 0.14) : sh < -0.55 ? dark(k, 0.14) : k); } } };
  const flame = (o: Office, x: number, y: number, t: number, s: number) => { for (let i = 0; i < 7; i++) { const w = (7 - i) * 0.9 * s, X = x + Math.sin(t / 110 + i * 0.9) * i * 0.28; o.rect(X - w / 2, y - i * 1.6 * s, w, 2 * s, FIRE[i < 2 ? 2 : i < 4 ? 0 : 1]); } const g = 0.1 + 0.04 * Math.sin(t / 90); o.rect(x - 4 * s, y - 13 * s, 8 * s, 18 * s, FIRE[1], g); o.rect(x - 7 * s, y - 10 * s, 14 * s, 12 * s, FIRE[1], g); };
  const [a, b2, c3] = d.guirlande;
  const band: Hat = { front: [{ x: 4, y: 8, rows: [a.repeat(12), b2.repeat(12), c3.repeat(12)] }], side: [{ x: 4, y: 8, rows: [a.repeat(12), b2.repeat(12), c3.repeat(12)] }, { x: 1, y: 10, rows: [`.${a}${a}`, `${b2}${b2}.`, `${c3}..`] }], back: [{ x: 4, y: 8, rows: [a.repeat(12), b2.repeat(12), c3.repeat(12)] }, { x: 9, y: 11, rows: [`${a}${c3}`, `${a}.${c3}`, `${a}.${c3}`] }], pal };
  return {
    name: d.titre, title: () => d.titre, tint: cols[0], days: [d.jour, d.jour], hour: 19.5, duo: ["fete-danse1", "fete-danse2"],
    hat: () => band,
    paint(o) { flags(o, cols, 40, 4, 5); },
    view(o, c, t) { if (o.dusk) fireworks(o, c, t, [cols.slice(0, 2), cols.slice(1), [cols[0], cols[2], WHITE]], 950, 12); },
    items(o, items, t) {
      const x = f(o).x, lit = [...o.bodies.values()].some((b) => b.key === "fete-flamme" && !b.path.length) ? Math.min(1, Math.max(0.35, ((t % 9000) - 2600) / 1500)) : 1, s = t % 9000 < 2600 ? 0.75 : lit;
      items.push([40, () => { // la banderole, au mur, sous le tableau des tâches
        const X = o.slot("reunion").x + 33, w = wide(d.mot) + 10;
        o.rect(X - w / 2 - 1, 33, w + 2, 12, INK); o.rect(X - w / 2, 34, w, 10, WHITE); o.rect(X - w / 2, 34, w, 1, cols[0]); o.rect(X - w / 2, 43, w, 1, cols[2]); write(o, d.mot, X, 37, 1, dark(cols[0], 0.2));
      }]);
      items.push([BACK - 3, () => { o.rect(x + 3, 12, 2, 49, rgb("#8490ab")); o.rect(x + 3, 12, 1, 49, WHITE, 0.6); o.rect(x + 2, 10, 4, 2, GOLD); o.rect(x, 59, 8, 3, rgb("#4a4a66")); banner(o, x + 5, 13, t); }]);
      items.push([BACK, () => { const X = x + 38; o.rect(X - 5, 60, 10, 3, rgb("#4a4a66")); o.rect(X - 2, 50, 4, 10, rgb("#8490ab")); o.rect(X - 2, 50, 1, 10, WHITE, 0.5); o.rect(X - 5, 47, 10, 3, rgb("#6b7196")); o.rect(X - 4, 46, 8, 1, GOLD); flame(o, X, 44, t, s * 1.25); }]);
    },
    over(o, t) { const a = arriving(o); if (a) confetti(o, t, cols, a); },
    spots(o) { const s = o.slot("salon"), r = o.slot("reunion"); return [["fete-flamme", spot(f(o).x + 22, BACK + 3)], ["fete-tambour", spot(s.x + 4, FRONT - 1)], ["fete-danse1", spot(s.x + 27, FRONT - 1)], ["fete-danse2", spot(s.x + 54, FRONT - 1)], ["fete-defile", spot(r.x - 18, FRONT)]]; },
    actor(o, b, t) {
      const beat = Math.floor(t / 230);
      if (b.key === "fete-flamme") { const T = t % 9000, near = T > 1400 && T < 3400; put(o, b, T > 4200 && T < 7000 ? "cheer" : "sideHold", T < 1400 ? -6 + T / 230 : 0, T > 4200 && T < 7000 ? -Math.abs(Math.sin(t / 170)) * 2 : 0); if (T <= 4200 || T >= 7000) { const X = b.x + 7 + (b.dx || 0), Y = b.y - 15 - (near ? 6 : 0); o.rect(X, Y, 2, 9, Q.n); flame(o, X + 1, Y - 2, t, 0.6); } return; }
      if (b.key === "fete-tambour") { put(o, b, beat % 2 ? "type1" : "type2", 0, beat % 4 === 0 ? -1 : 0); o.image(pic(`tambour${d.jour}`, () => [".WWWWWWWW.", "WWWWWWWWWW", "wwwwwwwwww", "NnnnnnnnnN", `${a}N${b2}N${c3}N${a}N${b2}N`, `N${b2}N${c3}N${a}N${b2}N${c3}`, "NnnnnnnnnN", ".NnnnnnnN.", ".NnnnnnnN.", "..NnnnnN..", "..NNNNNN.."], { ...Q, ...pal }), b.x - 6, b.y - 11); if (beat % 2) for (const s of [-1, 1]) o.rect(b.x + s * 9, b.y - 14, 2, 1, WHITE); return rise(o, NOTE, b.x - 10, b.y - 24, t, cols, 2, 1900); }
      if (b.key.startsWith("fete-danse")) { const n = (beat + (b.key.endsWith("2") ? 4 : 0)) % 8; return put(o, b, n % 2 ? "wing1" : "wing2", [0, 2, 3, 2, 0, -2, -3, -2][n], n % 2 ? -2 : 1, n > 3); }
      const L = 62, q = (t / 26) % (L * 2), back = q > L, dx = (back ? L * 2 - q : q) - 6; put(o, b, `walk${Math.floor(t / 125) % 4}` as Pose, dx, 0, back); const X = b.x + dx + (back ? -8 : 7); o.rect(X, b.y - 30, 1, 22, rgb("#c9d3ea")); banner(o, back ? X - 0 : X + 1, b.y - 30, t, 1, 2);
    },
  };
};

export const FETES: Record<string, Fete> = { noel, an, coeur, halloween, ...Object.fromEntries(PAYS.map((d) => [d.id, pays(d)])) };
// mode : « auto » selon la date, vide jamais, sinon la fête choisie dans les réglages. Deux le même jour : une heure chacune.
export function feteNow(mode: string | undefined, d = new Date()): string | undefined {
  if (mode !== "auto") return mode || undefined;
  const day = (d.getMonth() + 1) * 100 + d.getDate();
  const on = Object.keys(FETES).filter((id) => { const [a, b] = FETES[id].days; return a <= b ? day >= a && day <= b : day >= a || day <= b; }); // le Nouvel An passe d'une année à l'autre
  return on[d.getHours() % on.length];
}
