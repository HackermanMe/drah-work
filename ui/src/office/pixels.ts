// Outils de pixel art : couleurs, dessins écrits en texte, contour automatique.
export type RGB = readonly [number, number, number];

export const rgb = (hex: string): RGB => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
export const css = ([r, g, b]: RGB, a = 1) => `rgba(${r},${g},${b},${a})`;
export const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * t)) as unknown as RGB;
const INK: RGB = [28, 22, 40];
export const dark = (c: RGB, t = 0.55) => mix(c, INK, t);

// Les couleurs des agents sont des teintes (0-359) : même calcul que le reste de l'interface.
export function oklch(l: number, c: number, h: number): RGB {
  const a = c * Math.cos((h * Math.PI) / 180), b = c * Math.sin((h * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S,
    -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S,
    -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S,
  ].map((v) => {
    const x = Math.min(1, Math.max(0, v));
    return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
  }) as unknown as RGB;
}

export type Palette = Record<string, RGB>;
export type Layer = { rows: readonly string[]; x: number; y: number; flip?: boolean };
export type Sprite = HTMLCanvasElement;

export function sheet(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

// Empile des couches de texte (une lettre = une couleur) dans une image, puis trace un contour plus sombre d'un pixel.
export function bake(layers: Layer[], w: number, h: number, pal: Palette, outline = true): Sprite {
  const [c, ctx] = sheet(w, h);
  const cell: (RGB | null)[] = Array(w * h).fill(null);
  for (const { rows, x, y, flip } of layers)
    rows.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) {
        const ch = row[flip ? row.length - 1 - i : i];
        const X = x + i, Y = y + j;
        if (ch === "." || ch === " " || X < 0 || Y < 0 || X >= w || Y >= h) continue;
        cell[Y * w + X] = ch === "_" ? null : pal[ch] || [255, 0, 255];
      }
    });
  const img = ctx.createImageData(w, h);
  const put = (i: number, k: RGB) => img.data.set([k[0], k[1], k[2], 255], i * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (cell[i]) put(i, cell[i]!);
      else if (outline) {
        const near = (x > 0 && cell[i - 1]) || (x < w - 1 && cell[i + 1]) || (y > 0 && cell[i - w]) || (y < h - 1 && cell[i + w]);
        if (near) put(i, dark(near, 0.72));
      }
    }
  ctx.putImageData(img, 0, 0);
  return c;
}

// Hasard reproductible : le même nom donne toujours le même visage et le même bureau.
export function seeded(text: string) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}
