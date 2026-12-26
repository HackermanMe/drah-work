# Tac, le chat qui dort la tête en bas dans une fenêtre allumée : toutes les icônes. python tac.py dossier
import sys, os
from PIL import Image
OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
PAL = {"K": "#1d1830", "P": "#f58fa0", "E": "#ffe9b8", "Y": "#ffc93f", "q": "#ffd765", "N": "#1b2748", "R": "#2f6fe6", "L": "#dfeaff"}
# Dessinée à l'endroit, posée à l'envers : à l'endroit il fait la tête, à l'envers il sourit.
HEAD = [
    "K................K",
    "KKK............KKK",
    "KKKKK........KKKKK",
    "KPPKKK......KKKPPK",
    "KPPPKKKKKKKKKKPPPK",
    "KKPPKKKKKKKKKKPPKK",
    "KKKKKKKKKKKKKKKKKK",
    "KKKKKKKKKKKKKKKKKK",
    "KKEKKKEKKKKEKKKEKK",
    "KKKEEEKKKKKKEEEKKK",
    "KKKKKKKKKKKKKKKKKK",
    "KKKKKKKKPPKKKKKKKK",
    "KKKKKKKKPPKKKKKKKK",
    ".KKKKKKEKKEKKKKKK.",
    "..KKKKKKKKKKKKKK..",
    "....KKKKKKKKKK....",
]
def rect(g, x, y, w, h, c):
    for j in range(h):
        for i in range(w): g[y + j][x + i] = c
def cat(g, x, top, neck):
    """La tête, large de 18, pend depuis la ligne `top` ; `neck` lignes de corps, collier compris."""
    rect(g, x + 4, top, 10, neck, "K"); rect(g, x + 4, top + neck - 2, 10, 2, "R"); rect(g, x + 8, top + neck - 2, 2, 2, "L")
    for j, r in enumerate(HEAD[::-1]):
        for i, c in enumerate(r):
            if c != ".": g[top + neck + j][x + i] = c
    for y in (5, 7): rect(g, x - 3, top + neck + y, 3, 1, "K"); rect(g, x + 18, top + neck + y, 3, 1, "K")
def glare(g, x0, y0, x1, y1, off):
    for y in range(y0, y1):
        for w in range(4):
            x = off - y + w
            if x0 <= x < x1 and g[y][x] == "Y": g[y][x] = "q"
def window():
    g = [["N"] * 32 for _ in range(32)]
    rect(g, 3, 3, 26, 26, "Y"); glare(g, 3, 3, 29, 29, 42); cat(g, 7, 3, 5)
    for a in range(2):
        for b in range(2 - a):
            for x, y in ((a, b), (31 - a, b), (a, 31 - b), (31 - a, 31 - b)): g[y][x] = "."
    return g
def full():  # plein cadre : le système découpe lui-même la forme
    g = [["Y"] * 32 for _ in range(32)]; glare(g, 0, 0, 32, 32, 46); cat(g, 7, 0, 8); return g
def image(g, k, back=None):
    im = Image.new("RGBA", (len(g[0]), len(g)), back or (0, 0, 0, 0))
    for y, r in enumerate(g):
        for x, c in enumerate(r):
            if c != ".": im.putpixel((x, y), tuple(int(PAL[c][i:i + 2], 16) for i in (1, 3, 5)) + (255,))
    return im.resize((round(im.width * k), round(im.height * k)), Image.NEAREST)
def svg(g):
    paths = {}
    for y, r in enumerate(g):
        x = 0
        while x < len(r):
            c, n = r[x], 1
            while x + n < len(r) and r[x + n] == c: n += 1
            if c != ".": paths.setdefault(c, []).append(f"M{x} {y}h{n}v1h-{n}z")
            x += n
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {len(g[0])} {len(g)}" shape-rendering="crispEdges">' + "".join(f'<path fill="{PAL[c]}" d="{"".join(p)}"/>' for c, p in paths.items()) + "</svg>\n"
if __name__ == "__main__":
    w, f = window(), full()
    open(f"{OUT}/favicon.svg", "w", encoding="utf8", newline="\n").write(svg(w))
    image(w, 6).save(f"{OUT}/icon-192.png", optimize=True); image(w, 16).save(f"{OUT}/icon-512.png", optimize=True)
    image(f, 16).save(f"{OUT}/icon-maskable.png", optimize=True)
    image(f, 6).save(f"{OUT}/apple-touch-icon.png", optimize=True)
    image(w, 8).save(f"{OUT}/logo.png", optimize=True)
    for n in os.listdir(OUT): print(n, os.path.getsize(f"{OUT}/{n}"))
