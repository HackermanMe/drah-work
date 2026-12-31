// Les personnages : un corps, une coiffure et une tenue à la couleur de l'agent. Dessins faits à la main, une lettre = une couleur.
import { bake, dark, mix, oklch, rgb, seeded, type Layer, type Palette, type RGB, type Sprite } from "./pixels";

export const HAIR = ["court", "carre", "chignon", "afro", "long", "meche", "barbe", "bonnet", "foulard"] as const;
export const EXTRA = ["rien", "lunettes", "casque", "moustache"] as const;
export const OUTFIT = ["pull", "mariniere", "salopette", "veste"] as const;
export type Look = { skin: number; hair: (typeof HAIR)[number]; tone: number; extra: (typeof EXTRA)[number]; outfit: (typeof OUTFIT)[number] };
export type Role = "lead" | "reviewer" | "you" | undefined;

export const SKIN: RGB[] = ["#ffd9bd", "#f3bf97", "#d99b6c", "#b57748", "#8a5533", "#5f3a26"].map(rgb);
export const TONE: RGB[] = ["#2b2230", "#4d3227", "#8a5230", "#c98a3c", "#e6c274", "#a63d2f", "#8d93a5", "#5b4a8f"].map(rgb);

// Apparence d'un agent : tirée de son nom, puis de ses choix.
export function look(name: string, set: Partial<Look> = {}): Look {
  const r = seeded(name);
  const pick = <T,>(l: readonly T[]) => l[Math.floor(r() * l.length)];
  return { skin: Math.floor(r() * SKIN.length), hair: pick(HAIR), tone: Math.floor(r() * TONE.length), extra: pick(["rien", "rien", "lunettes", "casque", "moustache"] as const), outfit: pick(OUTFIT), ...set };
}

/* Repère : image de 20 × 32, tête posée en (4, 8), corps en (4, 19), pieds en bas. */
export const W = 20, H = 32;

const HEAD = {
  front: [
    "...SSSSSS...",
    "..SSSSSSSS..",
    ".SSSSSSSSSS.",
    ".SSSSSSSSSS.",
    ".SSSSSSSSSS.",
    ".SSSSSSSSSS.",
    "sSwESSSSEwSs",
    "sSwESSSSEwSs",
    ".SrSSSSSSrS.",
    "..SSSmmSSS..",
    "...ssssss...",
  ],
  side: [
    "...SSSSSS...",
    "..SSSSSSSS..",
    ".SSSSSSSSSS.",
    ".SSSSSSSSSS.",
    ".SSSSSSSSSS.",
    ".SSSSSSSSSS.",
    ".SSsSSSwESS.",
    ".SSsSSSwESSS",
    ".SSSSSSSrSS.",
    "..SSSSSSmS..",
    "...sssss....",
  ],
  back: [
    "...SSSSSS...",
    "..SSSSSSSS..",
    ".SSSSSSSSSS.",
    ".SSSSSSSSSS.",
    ".SSSSSSSSSS.",
    ".SSSSSSSSSS.",
    "sSSSSSSSSSSs",
    "sSSSSSSSSSSs",
    ".SSSSSSSSSS.",
    "..SSSSSSSS..",
    "...ssssss...",
  ],
};
type View = keyof typeof HEAD;
// Tenue d'un jour de fête, posée par-dessus la coiffure.
export interface Hat { front: Layer[]; side: Layer[]; back: Layer[]; pal?: Palette }

/* Coiffures : cadre de 16 × 17 posé en (2, 3), la tête commence à la colonne 2 et à la ligne 5. */
const NONE: string[] = [];
const STYLE: Record<Look["hair"], Record<View, string[]>> = {
  court: {
    front: ["", "", "", "", ".....HHHHHH.....", "....HhhHHHHH....", "...HhhHHHHHHH...", "...HhHHHHHHHH...", "...HHHHHHHHHH...", "...HHH.HH.HHH...", "...g........g..."],
    side: ["", "", "", "", ".....HHHHHH.....", "...HHHhhHHHHH...", "..HHHhhHHHHHHH..", "..HHhHHHHHHHHH..", "..HHHHHHHHHHHH..", "..HHHHHH....H...", "..HHHHg.........", "...HHg..........", "...HH...........", "....g..........."],
    back: ["", "", "", "", ".....HHHHHH.....", "....HhhHHHHH....", "...HhhHHHHHHH...", "...HhHHHHHHHH...", "...HHHHHHHHHH...", "...HHHHHHHHHH...", "...HHHHHHHHHH...", "...HHHHHHHHHH...", "...gHHHHHHHHg...", "....gggggggg...."],
  },
  carre: {
    front: ["", "", "", "", "....HHHHHHHH....", "...HHhhHHHHHH...", "..HHhhHHHHHHHH..", "..HhHHHHHHHHHH..", "..HHHHHHHHHHHH..", "..HHHHHHHHHHHH..", "..HHg......gHH..", "..HHg......gHH..", "..HHg......gHH..", "..HHH......HHH..", "...gg......gg..."],
    side: ["", "", "", "", "....HHHHHHHH....", "..HHHhhHHHHHH...", "..HHhhHHHHHHHH..", "..HhHHHHHHHHHH..", "..HHHHHHHHHHHH..", "..HHHHHHHHHHH...", "..HHHHHHg.......", "..HHHHHHg.......", "..HHHHHHg.......", "..HHHHHHg.......", "...ggggg........"],
    back: ["", "", "", "", "....HHHHHHHH....", "...HHhhHHHHHH...", "..HHhhHHHHHHHH..", "..HhHHHHHHHHHH..", "..HHHHHHHHHHHH..", "..HHHHHHHHHHHH..", "..HHHHHHHHHHHH..", "..HHHHHHHHHHHH..", "..HHHHHHHHHHHH..", "..HHHHHHHHHHHH..", "...gggggggggg..."],
  },
  chignon: {
    front: ["......HHHH......", ".....HhhHHH.....", ".....HhHHHH.....", "......gggg......", ".....HHHHHH.....", "....HHhhHHHH....", "...HHhhHHHHHH...", "...HhHHHHHHHH...", "...HHHHggHHHH...", "...HHg....gHH...", "...g........g..."],
    side: ["..HHHH..........", ".HhhHHH.........", ".HhHHHH.........", "..gggg..........", "...HHHHHHHH.....", "...HHhhHHHHHH...", "..HHhhHHHHHHHH..", "..HhHHHHHHHHHH..", "..HHHHHHHHggg...", "..HHHHHHg.......", "..HHHHg.........", "...HHg..........", "....g..........."],
    back: ["......HHHH......", ".....HhhHHH.....", ".....HhHHHH.....", "......gggg......", ".....HHHHHH.....", "....HHhhHHHH....", "...HHhhHHHHHH...", "...HhHHHHHHHH...", "...HHHHHHHHHH...", "...HHHHHHHHHH...", "...HHHHHHHHHH...", "...gHHHHHHHHg...", "....gggggggg...."],
  },
  afro: {
    front: ["", ".....HHHHHH.....", "...HHHhhHHHHH...", "..HHhhHHHHgHHH..", ".HHhHHHHHHHHHHH.", ".HHHHHgHHHHHHHH.", "HHHHHHHHHHHHgHHH", "HHHgHHHHHHHHHHHH", "HHHHHHHHHgHHHHHH", "HHHHHgHHHHHHHgHH", "HHHH........HHHH", ".HHg........gHH.", ".gHg........gHg.", "..g..........g.."],
    side: ["", ".....HHHHHH.....", "...HHHhhHHHHH...", "..HHhhHHHHgHHH..", ".HHhHHHHHHHHHHH.", ".HHHHHgHHHHHHHH.", "HHHHHHHHHHHHgHHH", "HHHgHHHHHHHHHHHH", "HHHHHHHHHgHHHHH.", "HHHHHgHHHHH.....", "HHHHHHHHg.......", ".HHgHHHg........", ".gHHHHg.........", "..gggg.........."],
    back: ["", ".....HHHHHH.....", "...HHHhhHHHHH...", "..HHhhHHHHgHHH..", ".HHhHHHHHHHHHHH.", ".HHHHHgHHHHHHHH.", "HHHHHHHHHHHHgHHH", "HHHgHHHHHHHHHHHH", "HHHHHHHHHgHHHHHH", "HHHHHgHHHHHHHgHH", "HHHHHHHHHHHHHHHH", ".HHgHHHHHHgHHHH.", ".gHHHHHHHHHHHHg.", "..ggHHHHHHHHgg..", "....gggggggg...."],
  },
  long: {
    front: ["", "", "", "", "....HHHHHHHH....", "...HHhhHHHHHH...", "..HHhhHHHHHHHH..", "..HhHHHgHHHHHH..", "..HHHHg.gHHHHH..", "..HHHg...gHHHH..", "..HHg......gHH..", "..HHg......gHH..", "..HHg......gHH..", "..HHH......HHH..", "..HHH......HHH..", "..HHH......HHH..", "..gHH......HHg.."],
    side: ["", "", "", "", "....HHHHHHHH....", "..HHHhhHHHHHH...", "..HHhhHHHHHHHH..", "..HhHHHHHHHHHH..", "..HHHHHHHHHHgg..", "..HHHHHHHHg.....", "..HHHHHHHg......", "..HHHHHHg.......", ".HHHHHHHg.......", ".HHHHHHg........", ".HHHHHHg........", ".HHHHHg.........", ".gHHHg.........."],
    back: ["", "", "", "", "....HHHHHHHH....", "...HHhhHHHHHH...", "..HHhhHHHHHHHH..", "..HhHHHHHHHHHH..", "..HHHHHHHHHHHH..", "..HHHHHHHHHHHH..", "..HHHHHHHHHHHH..", "..HHHHHHHHHHHH..", "..HHHHHHHHHHHH..", "..HHHHHHHHHHHH..", "..HHHHHHHHHHHH..", "..HHHHHHHHHHHH..", "..gggHHHHHHggg.."],
  },
  meche: {
    front: ["", "", "", ".......HHHH.....", "....HHHHHHHHH...", "...HHhhHHHHHHH..", "...HhhHHHHHHHH..", "..HHhHHHHHHHHH..", "..HHHHHHHHHHHH..", "...HHHHHHHg.HH..", "...HHHHg....g...", "...Hg..........."],
    side: ["", "", "", ".......HHHHH....", "....HHHHHHHHHH..", "...HHhhHHHHHHHH.", "..HHhhHHHHHHHHH.", "..HHhHHHHHHHHHH.", "..HHHHHHHHHHHHg.", "..HHHHHHHggHg...", "..HHHHg.........", "...HHg..........", "....g..........."],
    back: ["", "", "", ".....HHHH.......", "...HHHHHHHHH....", "..HHHhhHHHHHH...", "..HHhhHHHHHHH...", "..HHhHHHHHHHHH..", "..HHHHHHHHHHHH..", "...HHHHHHHHHH...", "...HHHHHHHHHH...", "...gHHHHHHHHg...", "....gHHHHHHg....", ".....gggggg....."],
  },
  barbe: {
    front: ["", "", "", "", "", ".....HHHHHH.....", "....HhhHHHHH....", "...HhHHHHHHHH...", "...HHg....gHH...", "...Hg......gH...", "...H........H...", "...H........H...", "...HH.HHHH.HH...", "....HHHmmHHH....", "....gHHHHHHg....", ".....gggggg....."],
    side: ["", "", "", "", "", ".....HHHHHH.....", "...HHhhHHHHH....", "..HHhHHHHHHHH...", "..HHHHHHHg......", "..HHHHHg........", "..HHHHg.........", "...HHg..........", "...HHHHg.HHHH...", "....HHHHHHmHH...", ".....HHHHHHHg...", "......ggggg....."],
    back: ["", "", "", "", "", ".....HHHHHH.....", "....HhhHHHHH....", "...HhHHHHHHHH...", "...HHHHHHHHHH...", "...HHHHHHHHHH...", "...HHHHHHHHHH...", "...gHHHHHHHHg...", "....gggggggg...."],
  },
  bonnet: {
    front: ["", ".......LL.......", "......LLLL......", ".......LL.......", ".....CCCCCC.....", "....CLLCCCCC....", "...CLLCCCCCCC...", "...CLCCCCCCCC...", "...LCLCLCLCLC...", "...cccccccccc...", "...HH......HH...", "...H........H..."],
    side: ["", ".....LL.........", "....LLLL........", ".....LL.........", "....CCCCCCC.....", "...CLLCCCCCCC...", "..CLLCCCCCCCCC..", "..CLCCCCCCCCCC..", "..LCLCLCLCLCLC..", "..cccccccccccc..", "..HHHHg.........", "...HHg..........", "....g..........."],
    back: ["", ".......LL.......", "......LLLL......", ".......LL.......", ".....CCCCCC.....", "....CLLCCCCC....", "...CLLCCCCCCC...", "...CLCCCCCCCC...", "...LCLCLCLCLC...", "...cccccccccc...", "...HHHHHHHHHH...", "...gHHHHHHHHg...", "....gggggggg...."],
  },
  foulard: {
    front: ["", "", "", "", ".....CCCCCC.....", "....CLLCCCCC....", "...CLLCCCCCCC...", "...CLCCCCCCCC...", "...CCCc..cCCC...", "...CCc....cCC...", "...Cc......cC...", "...Cc......cC...", "...Cc......cC...", "...CCc....cCC...", "...CCCccccCCC...", "..CCCCCCCCCCCC..", "...cCCCCCCCCc..."],
    side: ["", "", "", "", ".....CCCCCC.....", "...CCLLCCCCC....", "..CCLLCCCCCCC...", "..CLCCCCCCCCCC..", "..CCCCCCCCCcc...", "..CCCCCCCCc.....", "..CCCCCCCc......", "..CCCCCCCc......", "..CCCCCCCCc.....", "..CCCCCCCCCcc...", "..cCCCCCCCCC....", "..CCCCCCCCCC....", "...ccCCCCCc....."],
    back: ["", "", "", "", ".....CCCCCC.....", "....CLLCCCCC....", "...CLLCCCCCCC...", "...CLCCCCCCCC...", "...CCCCCCCCCC...", "...CCCCCCCCCC...", "...CCCCCCCCCC...", "...CCCCCCCCCC...", "...CCCCCCCCCC...", "...CCCCCCCCCC...", "..CCCCCCCCCCCC..", "..CCCCCCCCCCCC..", "...cCCCCCCCCc..."],
  },
};

const EXTRAS: Record<Look["extra"], Record<View, Layer[]>> = {
  rien: { front: [], side: [], back: [] },
  lunettes: {
    front: [{ x: 5, y: 13, rows: [".KK....KK.", "KwEKKKKEwK", "KwEK..KEwK", ".KK....KK."] }],
    side: [{ x: 7, y: 13, rows: ["....KKK", "KKKKwEK", "...KwEK", "....KKK"] }],
    back: [],
  },
  casque: {
    front: [{ x: 3, y: 6, rows: ["...KKKKKKKK...", "..KK......KK..", ".KK........KK."] }, { x: 2, y: 13, rows: ["AA", "AA", "AA", "KA"] }, { x: 16, y: 13, rows: ["AA", "AA", "AA", "AK"] }],
    side: [{ x: 8, y: 5, rows: [".KKK", "KKKK", "KK..", "KK..", "KK..", "KK..", "KK.."] }, { x: 6, y: 12, rows: ["AAAA", "AAAA", "AKKA", "AAAA", ".AA."] }],
    back: [{ x: 3, y: 6, rows: ["...KKKKKKKK...", "..KK......KK..", ".KK........KK."] }, { x: 2, y: 13, rows: ["AA", "AA", "AA"] }, { x: 16, y: 13, rows: ["AA", "AA", "AA"] }],
  },
  moustache: { front: [{ x: 7, y: 16, rows: [".HHHH.", "HH..HH"] }], side: [{ x: 11, y: 16, rows: ["HHHH", ".HH."] }], back: [] },
};

/* Corps de face : 12 de large, posé en (4, 19). « A » = accent de tenue. */
const TORSO = {
  pull: ["...CCssCC...", ".CCCCccCCCC.", ".CLCCCCCCcC.", ".CLCCCCCCcC.", ".CLCCCCCCcC.", ".CCCCCCCCcC.", "..cccccccc.."],
  mariniere: ["...WWssWW...", ".WWWWWWWWWW.", ".CCCCCCCCCC.", ".WWWWWWWWWW.", ".CCCCCCCCCC.", ".WWWWWWWWWW.", "..CCCCCCCC.."],
  salopette: ["...WWssWW...", ".WCWWWWWWCW.", ".WCCCCCCCCW.", ".WCCLLLLCCW.", ".WCCLccLCCW.", ".WCCCCCCCCW.", "..CCCCCCCC.."],
  veste: ["...CWssWC...", ".CCCWWWWCCC.", ".CLCcWWcCCC.", ".CLCcWWcCcC.", ".CLCcWWcCcC.", ".CCCcWWcCcC.", "..cccWWccc.."],
};
const LEGS = {
  stand: ["..PPPPPPPP..", "..PPPppPPP..", "..PPP..PPP..", "..PPP..PPP..", "..BBB..BBB..", ".BBBB..BBBB."],
};
const ARMS = {
  down: [{ x: 3, y: 20, rows: ["Cc", "Cc", "Cc", "Cc", "SS", "Ss"] }, { x: 15, y: 20, rows: ["cC", "cC", "cC", "cC", "SS", "sS"] }],
  up: [{ x: 3, y: 20, rows: ["Cc", "Cc", "Cc", "Cc", "SS", "Ss"] }, { x: 15, y: 12, rows: [".SS", ".SS", ".Cc", ".Cc", ".Cc", "cCc", "cCc", "cC.", "cC."] }],
  type1: [{ x: 3, y: 20, rows: ["Cc", "Cc", "CCc", ".CCS", "...S"] }, { x: 14, y: 20, rows: [".cC", ".cC", "cCC", "SCc"] }],
  type2: [{ x: 3, y: 20, rows: ["Cc", "Cc", "CCc", ".cCS"] }, { x: 14, y: 20, rows: [".cC", ".cC", "cCC", "SCC", "S.."] }],
  mug: [{ x: 3, y: 20, rows: ["Cc", "Cc", "Cc", "Cc", "SS", "Ss"] }, { x: 12, y: 19, rows: ["WWW..", "WWWcC", "SSScC", ".cCCC", "...cc"] }],
  sip: [{ x: 3, y: 20, rows: ["Cc", "Cc", "Cc", "Cc", "SS", "Ss"] }, { x: 9, y: 17, rows: ["WWWW...", "WWWWSc.", ".SSSSCC", "..cCCCC", "....cCc"] }],
  clip: [{ x: 3, y: 20, rows: ["Cc", "Cc", "Cc", "CcSS"] }, { x: 7, y: 19, rows: ["..KK..", "WWWWWW", "WggggW", "WWWWWW", "WgggWW", "WWWWWW"] }, { x: 14, y: 20, rows: [".cC", ".cC", "cCC", "SSc"] }],
};

const BOTH_UP: Layer[] = [{ x: 2, y: 12, rows: ["SS.", "SS.", "cC.", "cC.", "cC.", "cCc", "cCc", ".Cc", ".Cc"] }, ...ARMS.up.slice(1)];

/* Corps de profil, vers la droite. */
const SIDE = {
  pull: ["..CCsCC.", ".CCCCCCC", ".CLCCCCC", ".CLCCCCC", ".CCCCCCC", ".CCCCCCC", "..cccccc"],
  mariniere: ["..WWsWW.", ".WWWWWWW", ".CCCCCCC", ".WWWWWWW", ".CCCCCCC", ".WWWWWWW", "..CCCCCC"],
  salopette: ["..WWsWW.", ".WWCWWWW", ".WWCCCCC", ".WCCCLLC", ".CCCCCCC", ".CCCCCCC", "..CCCCCC"],
  veste: ["..CCsWW.", ".CCCCCWW", ".CLCCCcW", ".CLCCCcW", ".CCCCCcW", ".CCCCCcW", "..cccccW"],
};
const WALK: { legs: string[]; arm: Layer; dy: number }[] = [
  { dy: 0, legs: ["...PPPPPP...", "...PPPPPP...", "..PPPp.PPP..", ".PPp....PPP.", "BBp......PBB", "BB........BB"], arm: { x: 7, y: 20, rows: ["..cC", ".cCC", "cCC.", "CC..", "SS.."] } },
  { dy: -1, legs: ["...PPPPPP...", "...PPPPPP...", "...PPpPP....", "....pPPP....", "...BBpPP....", "....BBBBB..."], arm: { x: 9, y: 20, rows: ["cC", "cC", "cC", "cC", "SS"] } },
  { dy: 0, legs: ["...PPPPPP...", "...PPPPPP...", "..ppPP.PPP..", ".pppp...PPP.", "BB.......PBB", "BB........BB"], arm: { x: 9, y: 20, rows: ["cC..", "cCC.", ".cCC", "..CC", "..SS"] } },
  { dy: -1, legs: ["...PPPPPP...", "...PPPPPP...", "...ppPPP....", "....PPPP....", "...BBPPP....", "....BBBBB..."], arm: { x: 9, y: 20, rows: ["cC", "cC", "cC", "cC", "SS"] } },
];

export type Pose = "stand" | "blink" | "talk" | "type1" | "type2" | "wave" | "mug" | "sip" | "clip" | "sleep" | "back" | "write" | "side" | "sideTalk" | "cheer" | "hold" | "toast" | "scared" | "sideHold" | "wing1" | "wing2" | "walk0" | "walk1" | "walk2" | "walk3";

function paint(look: Look, hue: number, role: Role): Palette {
  const skin = SKIN[look.skin], hair = TONE[look.tone];
  const cloth = role === "reviewer" ? rgb("#f1f3f7") : oklch(0.62, 0.155, hue);
  return {
    S: skin, s: mix(skin, dark(skin, 0.4), 0.6), r: mix(skin, rgb("#e8607a"), 0.38), m: mix(skin, rgb("#7d2433"), 0.7), E: rgb("#231c2e"),
    H: hair, h: mix(hair, [255, 255, 255], 0.28), g: dark(hair, 0.4),
    C: cloth, c: dark(cloth, 0.32), L: mix(cloth, [255, 255, 255], 0.35), A: role === "reviewer" ? oklch(0.62, 0.16, hue) : mix(cloth, [255, 255, 255], 0.2),
    W: rgb("#f7f4ee"), K: rgb("#2a2536"), w: mix(skin, [255, 255, 255], 0.72), P: role === "reviewer" ? rgb("#4a5068") : rgb("#3c4566"), p: rgb("#2c3350"), B: rgb("#2a2230"),
    n: rgb("#ffffff"),
    // Chapeaux et costumes des fêtes
    "0": rgb("#8a5c40"), "1": rgb("#d8383f"), "2": rgb("#a5262f"), "3": rgb("#fffdf6"), "4": rgb("#5a478f"), "5": rgb("#3b2d68"), "6": rgb("#f08a2c"), "7": rgb("#ffd45e"), "8": rgb("#c9d3ea"), G: rgb("#3d9b5c"), D: rgb("#2c7444"), q: rgb("#ff6f9c"),
  };
}

// Dessine un personnage dans une pose. Les images sont gardées : une pose n'est calculée qu'une fois.
export function person(name: string, hue: number, set: Partial<Look> = {}, role?: Role, hat?: Hat) {
  const l = look(name, set), pal: Palette = { ...paint(l, hue, role), ...hat?.pal }, cache = new Map<Pose, Sprite>(), minis = new Map<string, Sprite>();
  const outfit = role === "reviewer" ? "veste" : l.outfit;
  const head = (view: View, dy = 0, dx = 0): Layer[] => [
    { rows: HEAD[view], x: 4 + dx, y: 8 + dy },
    ...(EXTRAS[l.extra][view].filter(() => l.extra === "moustache")).map((e) => ({ ...e, x: e.x + dx, y: e.y + dy })),
    { rows: STYLE[l.hair][view] || NONE, x: 2 + dx, y: 3 + dy },
    ...(EXTRAS[l.extra][view].filter(() => l.extra !== "moustache")).map((e) => ({ ...e, x: e.x + dx, y: e.y + dy })),
    ...(hat?.[view] ?? []).map((e) => ({ ...e, x: e.x + dx, y: e.y + dy })),
  ];
  const lead: Layer[] = role === "lead" ? [{ x: 7, y: 19, rows: ["AAAAAA", ".AAAA.", "..AA..", "..A..."].map((r) => r.replace(/A/g, "Y")) }] : [];
  pal.Y = rgb("#ffcf4a");
  const front = (arms: Layer[], dy = 0): Layer[] => [{ rows: LEGS.stand, x: 4, y: 26 }, { rows: TORSO[outfit], x: 4, y: 19 }, ...lead, ...arms, ...head("front", dy)];
  const closed: Layer = { x: 6, y: 14, rows: ["SS....SS", "EE....EE"] };
  const make = (pose: Pose): Layer[] => {
    if (pose.startsWith("walk")) {
      const f = WALK[+pose[4]];
      return [{ rows: f.legs, x: 4, y: 26 }, { rows: SIDE[outfit], x: 6, y: 19 + f.dy }, { ...f.arm, y: f.arm.y + f.dy }, ...head("side", f.dy)];
    }
    switch (pose) {
      case "blink": return [...front(ARMS.down), closed];
      case "talk": return [...front(ARMS.down), { x: 9, y: 17, rows: ["mm", "mm"] }];
      case "type1": return front(ARMS.type1);
      case "type2": return front(ARMS.type2, 0);
      case "wave": return front(ARMS.up);
      case "cheer": return front(BOTH_UP);
      case "scared": return [...front(BOTH_UP), { x: 6, y: 13, rows: ["WW....WW", "WE....EW", "WW....WW"] }, { x: 8, y: 17, rows: ["mmmm", "mmmm"] }];
      case "hold": return front([{ x: 3, y: 20, rows: ["Cc", "Cc", "Cc", "CcSS"] }, { x: 14, y: 20, rows: [".cC", ".cC", "cCC", "SSc"] }]);
      case "toast": return [...front(ARMS.up), { x: 16, y: 7, rows: ["777", "777", ".8.", "888"] }];
      case "wing1": return front([{ x: 0, y: 18, rows: [".CCc", "CCc.", "Cc..", ".SS."] }, { x: 16, y: 18, rows: ["cCC.", ".cCC", "..cC", ".SS."] }]);
      case "wing2": return front([{ x: 1, y: 20, rows: [".Cc", "CCc", "Cc.", ".SS"] }, { x: 16, y: 20, rows: ["cC.", "cCC", ".cC", "SS."] }]);
      case "sideHold": return [{ rows: ["...PPPPPP...", "...PPPPPP...", "....PPPP....", "....PPPP....", "....BBBB....", "....BBBBB..."], x: 4, y: 26 }, { rows: SIDE[outfit], x: 6, y: 19 }, { x: 9, y: 20, rows: ["cC....", "cCCc..", ".cCCSS"] }, ...head("side")];
      case "mug": return front(ARMS.mug);
      case "sip": return [...front([]), closed, ...ARMS.sip];
      case "clip": return front(ARMS.clip);
      case "sleep": return [{ rows: TORSO[outfit], x: 4, y: 21 }, ...head("front", 5), { x: 6, y: 19, rows: ["SS....SS", "EE....EE"] }, { x: 3, y: 23, rows: ["CCCCCCCCCCCCCC", "cCCCCSSSSCCCCc"] }];
      case "back": return [{ rows: LEGS.stand, x: 4, y: 26 }, { rows: TORSO.pull, x: 4, y: 19 }, ...ARMS.down, ...head("back")];
      case "write": return [{ rows: LEGS.stand, x: 4, y: 26 }, { rows: TORSO.pull, x: 4, y: 19 }, ...ARMS.up, ...head("back")];
      case "side": return [{ rows: ["...PPPPPP...", "...PPPPPP...", "....PPPP....", "....PPPP....", "....BBBB....", "....BBBBB..."], x: 4, y: 26 }, { rows: SIDE[outfit], x: 6, y: 19 }, { x: 9, y: 20, rows: ["cC", "cC", "cC", "cC", "SS"] }, ...head("side")];
      case "sideTalk": return [{ rows: ["...PPPPPP...", "...PPPPPP...", "....PPPP....", "....PPPP....", "....BBBB....", "....BBBBB..."], x: 4, y: 26 }, { rows: SIDE[outfit], x: 6, y: 19 }, { x: 9, y: 20, rows: ["cC...", "cCC..", ".cCCS", "...SS"] }, ...head("side"), { x: 12, y: 17, rows: ["mm"] }];
      default: return front(ARMS.down);
    }
  };
  return {
    look: l,
    get(pose: Pose): Sprite {
      let s = cache.get(pose);
      if (!s) cache.set(pose, (s = bake(make(pose), W, H, pal)));
      return s;
    },
    // Un sous-agent : lui, en tout petit. Deux gestes, les mains en bas puis en haut.
    mini(up: boolean): Sprite {
      const h = l.hair === "bonnet" || l.hair === "foulard" ? "C" : "H", key = up ? "mini2" : "mini1";
      let s = minis.get(key);
      if (!s) minis.set(key, (s = bake([{ x: 1, y: 1, rows: ["...HHHH...", "..HhHHHH..", ".HhHHHHHH.", ".HHSSSSHH.", ".HSESSESH.", ".sSrSSrSs.", "..SSmmSS..", ...(up ? ["SCCCCCCCCS", "..CLCCcC..", "..CCCCcc.."] : ["..CCCCCC..", ".CCLCCcCC.", ".S.CCcc.S."]), "...P..P...", "...B..B..."].map((r) => r.replace(/H/g, h)) }], 12, 14, pal)));
      return s;
    },
    // Portrait carré de 18 × 18 : la tête et les épaules.
    portrait(): Sprite {
      const src = this.get("stand"), c = document.createElement("canvas");
      c.width = c.height = 18;
      c.getContext("2d")!.drawImage(src, 1, 5, 18, 18, 0, 0, 18, 18);
      return c;
    },
  };
}
export type Person = ReturnType<typeof person>;
