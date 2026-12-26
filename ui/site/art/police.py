# La police « Drah » : lettres pixel dessinées à la main, écrites directement en WOFF2. python police.py sortie.woff2
import struct, sys, time
import brotli

CELL = 100          # unités par pixel de lettre
UPM = 12 * CELL     # 12 pixels de lettre par corps : 24, 36, 48, 60, 72… donnent des pixels entiers
ASC, DESC = 12, 3

def g(text): return text.strip().split()

# Capitales : 9 rangs, fûts de 2.
CAPS = {
 "A": ".XXXXX. XXXXXXX XX...XX XX...XX XXXXXXX XXXXXXX XX...XX XX...XX XX...XX",
 "B": "XXXXXX. XXXXXXX XX...XX XXXXXX. XXXXXXX XX...XX XX...XX XXXXXXX XXXXXX.",
 "C": ".XXXXX. XXXXXXX XX...XX XX..... XX..... XX..... XX...XX XXXXXXX .XXXXX.",
 "D": "XXXXXX. XXXXXXX XX...XX XX...XX XX...XX XX...XX XX...XX XXXXXXX XXXXXX.",
 "E": "XXXXXX XXXXXX XX.... XXXXX. XXXXX. XX.... XX.... XXXXXX XXXXXX",
 "F": "XXXXXX XXXXXX XX.... XXXXX. XXXXX. XX.... XX.... XX.... XX....",
 "G": ".XXXXX. XXXXXXX XX..... XX..... XX.XXXX XX.XXXX XX...XX XXXXXXX .XXXXX.",
 "H": "XX...XX XX...XX XX...XX XXXXXXX XXXXXXX XX...XX XX...XX XX...XX XX...XX",
 "I": "XX XX XX XX XX XX XX XX XX",
 "J": "....XX ....XX ....XX ....XX ....XX ....XX XX..XX XXXXXX .XXXX.",
 "K": "XX...XX XX..XXX XX.XXX. XXXXX.. XXXX... XXXXX.. XX.XXX. XX..XXX XX...XX",
 "L": "XX.... XX.... XX.... XX.... XX.... XX.... XX.... XXXXXX XXXXXX",
 "M": "XX.....XX XXX...XXX XXXX.XXXX XXXXXXXXX XX.XXX.XX XX..X..XX XX.....XX XX.....XX XX.....XX",
 "N": "XX...XX XXX..XX XXXX.XX XXXXXXX XX.XXXX XX..XXX XX...XX XX...XX XX...XX",
 "O": ".XXXXX. XXXXXXX XX...XX XX...XX XX...XX XX...XX XX...XX XXXXXXX .XXXXX.",
 "P": "XXXXXX. XXXXXXX XX...XX XX...XX XXXXXXX XXXXXX. XX..... XX..... XX.....",
 "Q": ".XXXXX. XXXXXXX XX...XX XX...XX XX...XX XX.X.XX XX.XXXX XXXXXX. .XXXXXX",
 "R": "XXXXXX. XXXXXXX XX...XX XX...XX XXXXXXX XXXXXX. XX.XXX. XX..XXX XX...XX",
 "S": ".XXXXXX XXXXXXX XX..... XXXXXX. .XXXXXX .....XX .....XX XXXXXXX XXXXXX.",
 "T": "XXXXXXXX XXXXXXXX ...XX... ...XX... ...XX... ...XX... ...XX... ...XX... ...XX...",
 "U": "XX...XX XX...XX XX...XX XX...XX XX...XX XX...XX XX...XX XXXXXXX .XXXXX.",
 "V": "XX...XX XX...XX XX...XX XX...XX XX...XX XXX.XXX .XXXXX. ..XXX.. ...X...",
 "W": "XX......XX XX......XX XX..XX..XX XX..XX..XX XX..XX..XX XX..XX..XX XX..XX..XX XXXXXXXXXX .XXX..XXX.",
 "X": "XX...XX XX...XX XXX.XXX .XXXXX. ..XXX.. .XXXXX. XXX.XXX XX...XX XX...XX",
 "Y": "XX....XX XX....XX XX....XX XXX..XXX .XXXXXX. ..XXXX.. ...XX... ...XX... ...XX...",
 "Z": "XXXXXXX XXXXXXX ....XXX ...XXX. ..XXX.. .XXX... XXX.... XXXXXXX XXXXXXX",
 "Æ": ".XXXXXXXXX XXXXXXXXXX XX...XX... XX...XXXX. XXXXXXXXX. XXXXXXX... XX...XX... XX...XXXXX XX...XXXXX",
 "Œ": ".XXXXXXXXX XXXXXXXXXX XX...XX... XX...XXXX. XX...XXXX. XX...XX... XX...XX... XXXXXXXXXX .XXXXXXXXX",
 "0": ".XXXX. XXXXXX XX..XX XX..XX XX..XX XX..XX XX..XX XXXXXX .XXXX.",
 "1": ".XX XXX XXX .XX .XX .XX .XX .XX .XX",
 "2": ".XXXX. XXXXXX XX..XX ....XX ...XXX ..XXX. .XXX.. XXXXXX XXXXXX",
 "3": "XXXXX. XXXXXX ....XX ..XXXX ..XXX. ....XX ....XX XXXXXX XXXXX.",
 "4": "...XXX. ..XXXX. .XX.XX. XX..XX. XX..XX. XXXXXXX XXXXXXX ....XX. ....XX.",
 "5": "XXXXXX XXXXXX XX.... XXXXX. XXXXXX ....XX ....XX XXXXXX XXXXX.",
 "6": ".XXXX. XXXXXX XX.... XXXXX. XXXXXX XX..XX XX..XX XXXXXX .XXXX.",
 "7": "XXXXXX XXXXXX ....XX ...XXX ...XX. ..XXX. ..XX.. ..XX.. ..XX..",
 "8": ".XXXX. XXXXXX XX..XX .XXXX. XXXXXX XX..XX XX..XX XXXXXX .XXXX.",
 "9": ".XXXX. XXXXXX XX..XX XX..XX XXXXXX .XXXXX ....XX XXXXXX .XXXX.",
 "!": "XX XX XX XX XX XX .. XX XX",
 "?": ".XXXX. XXXXXX XX..XX ....XX ..XXX. ..XX.. ...... ..XX.. ..XX..",
 "%": "XX....X XX...XX ....XX. ...XX.. ..XX... .XX.... XX...XX X....XX .......",
 "&": ".XXXX... XX..XX.. XX..XX.. .XXXX... XXXXX.XX XX..XXX. XX..XXX. XXXXXXXX .XXXX.XX",
 "/": "....XX ....XX ...XX. ...XX. ..XX.. .XX... .XX... XX.... XX....",
 "#": ".XX.XX. .XX.XX. XXXXXXX XXXXXXX .XX.XX. XXXXXXX XXXXXXX .XX.XX. .XX.XX.",
 "$": "...XX... .XXXXXXX XXXXXXXX XX.XX... .XXXXXX. ...XX.XX XXXXXXXX XXXXXXX. ...XX...",
 "€": "..XXXXX .XXXXXX .XX.... XXXXXX. .XX.... XXXXXX. .XX.... .XXXXXX ..XXXXX",
}
# Minuscules : œil de 7 rangs ; les rangs au-dessus sont les ascendantes.
LOW = {
 "a": ".XXXX. XXXXXX ....XX .XXXXX XX..XX XXXXXX .XXXXX",
 "b": "XX.... XX.... XX.... XXXXX. XXXXXX XX..XX XX..XX XX..XX XXXXXX XXXXX.",
 "c": ".XXXX. XXXXXX XX..XX XX.... XX..XX XXXXXX .XXXX.",
 "d": "....XX ....XX ....XX .XXXXX XXXXXX XX..XX XX..XX XX..XX XXXXXX .XXXXX",
 "e": ".XXXX. XXXXXX XX..XX XXXXXX XX.... XXXXXX .XXXX.",
 "f": "..XXX .XXXX .XX.. XXXXX XXXXX .XX.. .XX.. .XX.. .XX.. .XX..",
 "h": "XX.... XX.... XX.... XXXXX. XXXXXX XX..XX XX..XX XX..XX XX..XX XX..XX",
 "i": "XX XX .. XX XX XX XX XX XX XX",
 "ı": "XX XX XX XX XX XX XX",
 "k": "XX.... XX.... XX.... XX..XX XX.XXX XXXXX. XXXX.. XXXXX. XX.XXX XX..XX",
 "l": "XX. XX. XX. XX. XX. XX. XX. XX. XXX .XX",
 "m": "XXXXXXXXX. XXXXXXXXXX XX..XX..XX XX..XX..XX XX..XX..XX XX..XX..XX XX..XX..XX",
 "n": "XXXXX. XXXXXX XX..XX XX..XX XX..XX XX..XX XX..XX",
 "o": ".XXXX. XXXXXX XX..XX XX..XX XX..XX XXXXXX .XXXX.",
 "r": "XX.XX XXXXX XXX.. XX... XX... XX... XX...",
 "s": ".XXXXX XXXXXX XX.... .XXXX. ....XX XXXXXX XXXXX.",
 "t": ".XX.. .XX.. XXXXX XXXXX .XX.. .XX.. .XX.. .XXXX ..XXX",
 "u": "XX..XX XX..XX XX..XX XX..XX XX..XX XXXXXX .XXXXX",
 "v": "XX..XX XX..XX XX..XX XX..XX XXXXXX .XXXX. ..XX..",
 "w": "XX..XX..XX XX..XX..XX XX..XX..XX XX..XX..XX XX..XX..XX XXXXXXXXXX .XXXXXXXX.",
 "x": "XX..XX XX..XX .XXXX. ..XX.. .XXXX. XX..XX XX..XX",
 "z": "XXXXXX XXXXXX ...XXX ..XXX. .XXX.. XXXXXX XXXXXX",
 "æ": ".XXXXXXXX. XXXXXXXXXX ....XX..XX .XXXXXXXXX XX..XX.... XXXXXXXXXX .XXXXXXXX.",
 "œ": ".XXXXXXXX. XXXXXXXXXX XX..XX..XX XX..XXXXXX XX..XX.... XXXXXXXXXX .XXXXXXXX.",
}
# Lettres qui descendent sous la ligne : (rangs, nombre de rangs sous la ligne).
DEEP = {
 "g": (".XXXXX XXXXXX XX..XX XX..XX XX..XX XXXXXX .XXXXX ....XX XXXXXX XXXXX.", 3),
 "j": ("..XX ..XX .... ..XX ..XX ..XX ..XX ..XX ..XX ..XX ..XX XXXX XXX.", 3),
 "p": ("XXXXX. XXXXXX XX..XX XX..XX XX..XX XXXXXX XXXXX. XX.... XX.... XX....", 3),
 "q": (".XXXXX XXXXXX XX..XX XX..XX XX..XX XXXXXX .XXXXX ....XX ....XX ....XX", 3),
 "y": ("XX..XX XX..XX XX..XX XX..XX XX..XX XXXXXX .XXXXX ....XX XXXXXX XXXXX.", 3),
 ",": ("XX XX XX X.", 2), ";": ("XX XX .. .. XX XX XX X.", 2),
 "(": (".XX XXX XX. XX. XX. XX. XX. XX. XX. XXX .XX", 1), ")": ("XX. XXX .XX .XX .XX .XX .XX .XX .XX XXX XX.", 1),
 "[": ("XXX XXX XX. XX. XX. XX. XX. XX. XX. XXX XXX", 1), "]": ("XXX XXX .XX .XX .XX .XX .XX .XX .XX XXX XXX", 1),
 "_": ("XXXXXX XXXXXX", 2),
 "@": (".XXXXXXX. XX.....XX XX.XXX.XX XX.X.X.XX XX.X.X.XX XX.XXXXXX XX....... XXXXXXXX. .XXXXXXX.", 1),
}
# Signes posés à une hauteur donnée : (rangs, rang du bas au-dessus de la ligne).
HIGH = {
 ".": ("XX XX", 0), "…": ("XX..XX..XX XX..XX..XX", 0), ":": ("XX XX .. .. XX XX", 0), "·": ("XX XX", 3), "•": (".XX. XXXX XXXX .XX.", 2),
 "-": ("XXXX XXXX", 3), "–": ("XXXXXX XXXXXX", 3), "—": ("XXXXXXXXXX XXXXXXXXXX", 3), "=": ("XXXXXX XXXXXX ...... XXXXXX XXXXXX", 1),
 "+": ("..XX.. ..XX.. XXXXXX XXXXXX ..XX.. ..XX..", 1), "*": ("X.XX.X .XXXX. .XXXX. X.XX.X", 5),
 "'": ("XX XX XX", 6), '"': ("XX.XX XX.XX XX.XX", 6), "’": ("XX XX .X", 6), "‘": ("X. XX XX", 6), "”": ("XX.XX XX.XX .X..X", 6), "“": ("X..X. XX.XX XX.XX", 6),
 "«": (".XX.XX XX.XX. XX.XX. .XX.XX", 2), "»": ("XX.XX. .XX.XX .XX.XX XX.XX.", 2), "‹": (".XX XX. XX. .XX", 2), "›": ("XX. .XX .XX XX.", 2),
 "→": (".....XX.. ......XX. XXXXXXXXX XXXXXXXXX ......XX. .....XX..", 1), "←": ("..XX..... .XX...... XXXXXXXXX XXXXXXXXX .XX...... ..XX.....", 1),
 "×": ("XX..XX .XXXX. ..XX.. .XXXX. XX..XX", 1),
}
ACC = {"acute": ["...XX.", "..XX.."], "grave": [".XX...", "..XX.."], "circ": ["..XX..", "XX..XX"], "trema": ["XX..XX", "XX..XX"], "tilde": [".XX.XX", "XX.XX."], "ring": ["..XX..", "..XX.."]}
MADE = {"é": "e acute", "è": "e grave", "ê": "e circ", "ë": "e trema", "à": "a grave", "á": "a acute", "â": "a circ", "ä": "a trema", "ã": "a tilde", "î": "ı circ", "ï": "ı trema", "í": "ı acute", "ì": "ı grave", "ô": "o circ", "ö": "o trema", "ó": "o acute", "ò": "o grave", "õ": "o tilde", "ù": "u grave", "û": "u circ", "ü": "u trema", "ú": "u acute", "ñ": "n tilde",
 "É": "E acute", "È": "E grave", "Ê": "E circ", "Ë": "E trema", "À": "A grave", "Â": "A circ", "Ä": "A trema", "Î": "I circ", "Ï": "I trema", "Ô": "O circ", "Ö": "O trema", "Ù": "U grave", "Û": "U circ", "Ü": "U trema", "Ñ": "N tilde"}

# Chaque glyphe : (rangs, rangs sous la ligne).
G = {k: (g(v), 0) for k, v in {**CAPS, **LOW}.items()}
G.update({k: (g(v), d) for k, (v, d) in DEEP.items()})
G.update({k: (g(v), -up) for k, (v, up) in HIGH.items()})
def crown(base, mark):
    rows, w = G[base][0], len(G[base][0][0])
    W = max(w, 6); pad = lambda r, n: "." * ((W - n) // 2) + r + "." * (W - n - (W - n) // 2)
    return [pad(r, 6) for r in ACC[mark]] + ["." * W] + [pad(r, w) for r in rows]
for k, v in MADE.items(): G[k] = (crown(*v.split()), 0)
for k, b in (("ç", "c"), ("Ç", "C")):
    w = len(G[b][0][0]); G[k] = (G[b][0] + ["...XX..."[:w].ljust(w, "."), "..XX...."[:w].ljust(w, ".")], 2)
for k, (rows, _) in G.items(): assert len({len(r) for r in rows}) == 1, (k, [len(r) for r in rows])
SPACE = {" ": 4, "\u00a0": 4, "\u202f": 2}
SIDE = 1            # blanc de chaque côté : deux pixels entre deux lettres
TIGHT = {("T", c): -1 for c in "aceogsuvwyzéèêàôœr,."} | {(c, "T"): -1 for c in "aeoy"} | {("L", "T"): -1, ("L", "Y"): -1, ("Y", "o"): -1, ("Y", "e"): -1, ("V", "o"): -1, ("r", "."): -1, ("r", ","): -1, ("y", "."): -1, ("y", ","): -1, ("l", "l"): 0, ("L", "’"): -2, ("l", "’"): -1, ("d", "’"): 0}

def width(ch): return SPACE[ch] if ch in SPACE else len(G[ch][0][0]) + 2 * SIDE

def outline(rows, below):
    """Contour de la réunion des pixels, dans le sens des aiguilles d'une montre."""
    on = {(x, len(rows) - 1 - j - below) for j, r in enumerate(rows) for x, c in enumerate(r) if c == "X"}
    edges = {}
    for x, y in on:
        for a, b, n in (((x, y), (x, y + 1), (x - 1, y)), ((x, y + 1), (x + 1, y + 1), (x, y + 1)), ((x + 1, y + 1), (x + 1, y), (x + 1, y)), ((x + 1, y), (x, y), (x, y - 1))):
            if n not in on: edges.setdefault(a, []).append(b)
    loops = []
    while edges:
        start = next(iter(edges)); loop = [start]; prev = None; cur = start
        while True:
            outs = edges[cur]
            if len(outs) > 1 and prev:   # deux pixels qui se touchent par un coin : on tourne à droite
                dx, dy = cur[0] - prev[0], cur[1] - prev[1]
                nxt = next((o for o in outs if (o[0] - cur[0], o[1] - cur[1]) == (dy, -dx)), outs[0])
            else: nxt = outs[0]
            outs.remove(nxt)
            if not outs: del edges[cur]
            prev, cur = cur, nxt
            if cur == start: break
            loop.append(cur)
        pts = [p for i, p in enumerate(loop) if (loop[i - 1][0] - p[0]) * (loop[(i + 1) % len(loop)][1] - p[1]) != (loop[i - 1][1] - p[1]) * (loop[(i + 1) % len(loop)][0] - p[0])]
        loops.append(pts)
    return loops

def glyf(loops):
    if not loops: return b"", (0, 0, 0, 0)
    pts = [((x + SIDE) * CELL, y * CELL) for l in loops for x, y in l]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]; box = (min(xs), min(ys), max(xs), max(ys))
    ends, n = [], -1
    for l in loops: n += len(l); ends.append(n)
    data = struct.pack(">hhhhh", len(loops), *box) + b"".join(struct.pack(">H", e) for e in ends) + struct.pack(">H", 0) + b"\x01" * len(pts)
    for axis in (0, 1):
        last = 0
        for p in pts: data += struct.pack(">h", p[axis] - last); last = p[axis]
    return data + b"\0" * (-len(data) % 4), box

def build():
    chars = sorted(set(G) | set(SPACE), key=ord)
    box = [".XXXXXX."] and ["XXXXXX"] + ["XX..XX"] * 7 + ["XXXXXX"]
    shapes = [glyf(outline(box, 0))] + [glyf(outline(*G[c])) if c in G else (b"", (0, 0, 0, 0)) for c in chars]
    adv = [8 * CELL] + [width(c) * CELL for c in chars]
    loca, off = [0], 0
    for d, _ in shapes: off += len(d); loca.append(off)
    glyfs = b"".join(d for d, _ in shapes)
    npts = [0]; ncon = [0]
    for c in chars:
        if c in G: l = outline(*G[c]); npts.append(sum(map(len, l))); ncon.append(len(l))
    boxes = [b for d, b in shapes if d]
    X0, Y0, X1, Y1 = min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)
    n = len(shapes)
    stamp = 3786912000  # date fixe : la même police donne toujours le même fichier
    head = lambda adj: struct.pack(">IIIIHHQQhhhhHHhhh", 0x00010000, 0x00010000, adj, 0x5F0F3CF5, 0b1011, UPM, stamp, stamp, X0, Y0, X1, Y1, 0, 8, 2, 1, 0)
    hhea = struct.pack(">IhhhHhhhhhhhhhhhH", 0x00010000, ASC * CELL, -DESC * CELL, 0, max(adv), 0, 0, X1, 1, 0, 0, 0, 0, 0, 0, 0, n)
    hmtx = b"".join(struct.pack(">Hh", a, b[0]) for a, (_, b) in zip(adv, shapes))
    maxp = struct.pack(">IHHHHHHHHHHHHHH", 0x00010000, n, max(npts), max(ncon), 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0)
    # cmap : une plage par suite de caractères consécutifs.
    segs = []
    for i, c in enumerate(chars):
        o = ord(c)
        if segs and segs[-1][1] == o - 1: segs[-1][1] = o
        else: segs.append([o, o, i + 1])
    segs.append([0xFFFF, 0xFFFF, 0])
    k = len(segs); p = 1
    while p * 2 <= k: p *= 2
    sub = struct.pack(">HHHH", k * 2, p * 2, p.bit_length() - 1, k * 2 - p * 2) + b"".join(struct.pack(">H", s[1]) for s in segs) + b"\0\0" + b"".join(struct.pack(">H", s[0]) for s in segs) + b"".join(struct.pack(">H", (s[2] - s[0]) & 0xFFFF if s[2] else 1) for s in segs) + b"\0\0" * k
    cmap = struct.pack(">HHHHI", 0, 1, 3, 1, 12) + struct.pack(">HHH", 4, len(sub) + 6, 0) + sub
    names = {0: "© 2026 Giles Junior, MIT", 1: "Drah", 2: "Regular", 3: "Drah 1.0", 4: "Drah", 5: "Version 1.0", 6: "Drah-Regular"}
    text, recs = b"", b""
    for i, v in names.items(): e = v.encode("utf-16-be"); recs += struct.pack(">HHHHHH", 3, 1, 0x409, i, len(e), len(text)); text += e
    name = struct.pack(">HHH", 0, len(names), 6 + len(recs)) + recs + text
    post = struct.pack(">IIhhIIIII", 0x00030000, 0, -2 * CELL, CELL, 0, 0, 0, 0, 0)
    os2 = struct.pack(">HhHHHhhhhhhhhhhh", 4, sum(adv) // n, 700, 5, 0, 600, 600, 0, 100, 600, 600, 0, 400, CELL, 4 * CELL, 0) + b"\0" * 10 + struct.pack(">IIII", 3, 0, 0, 0) + b"DRAH" + struct.pack(">HHHhhhHH", 0x40 | 0x20, 32, 0xFFFF, ASC * CELL, -DESC * CELL, 0, ASC * CELL, DESC * CELL) + struct.pack(">IIhhHHH", 1, 0, 7 * CELL, 9 * CELL, 0, 32, 1)
    at = {c: i + 1 for i, c in enumerate(chars)}
    pairs = sorted((at[a], at[b], v * CELL) for (a, b), v in TIGHT.items() if a in at and b in at and v)
    p = 1
    while p * 2 <= len(pairs): p *= 2
    body = struct.pack(">HHHH", len(pairs), p * 6, p.bit_length() - 1, (len(pairs) - p) * 6) + b"".join(struct.pack(">HHh", *q) for q in pairs)
    kern = struct.pack(">HH", 0, 1) + struct.pack(">HHH", 0, len(body) + 6, 1) + body
    tables = {"OS/2": os2, "cmap": cmap, "glyf": glyfs, "head": head(0), "hhea": hhea, "hmtx": hmtx, "kern": kern, "loca": b"".join(struct.pack(">I", o) for o in loca), "maxp": maxp, "name": name, "post": post}
    # Empreinte globale, demandée par le format.
    pad = lambda d: d + b"\0" * (-len(d) % 4)
    csum = lambda d: sum(struct.unpack(f">{len(pad(d)) // 4}I", pad(d))) & 0xFFFFFFFF
    m = len(tables); q = 1
    while q * 2 <= m: q *= 2
    top = struct.pack(">IHHHH", 0x00010000, m, q * 16, q.bit_length() - 1, m * 16 - q * 16); off = 12 + 16 * m; direc = b""
    for t, d in tables.items(): direc += t.encode().ljust(4) + struct.pack(">III", csum(d), off, len(d)); off += len(pad(d))
    whole = (csum(top + direc) + sum(csum(d) for d in tables.values())) & 0xFFFFFFFF
    tables["head"] = head((0xB1B0AFBA - whole) & 0xFFFFFFFF)
    return tables, chars, off

KNOWN = ["cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep", "CFF ", "VORG", "EBDT", "EBLC", "gasp", "hdmx", "kern"]
def b128(n):
    out = [n & 0x7F]; n >>= 7
    while n: out.append((n & 0x7F) | 0x80); n >>= 7
    return bytes(reversed(out))
def woff2(tables, sfnt):
    order = [t for t in tables if t not in ("glyf", "loca")] + ["glyf", "loca"]
    direc = b"".join(bytes([KNOWN.index(t) | (0xC0 if t in ("glyf", "loca") else 0)]) + b128(len(tables[t])) for t in order)
    data = brotli.compress(b"".join(tables[t] for t in order), mode=brotli.MODE_FONT, quality=11, lgwin=22)
    size = 48 + len(direc) + len(data); total = size + (-size % 4)
    return struct.pack(">4sIIHHIIHHIIIII", b"wOF2", 0x00010000, total, len(order), 0, sfnt, len(data), 1, 0, 0, 0, 0, 0, 0) + direc + data + b"\0" * (total - size)

def text_rows(text):
    """Le texte en pixels : une liste de 15 rangs (12 au-dessus de la ligne, 3 dessous)."""
    rows = [""] * (ASC + DESC); last = None
    for ch in text:
        if ch in SPACE: rows = [r + "." * SPACE[ch] for r in rows]; last = ch; continue
        bits, below = G[ch]; w = len(bits[0]); cut = -TIGHT.get((last, ch), 0)
        if cut: rows = [r[:-cut] for r in rows]
        top = ASC - (len(bits) - below)
        rows = [r + "." * SIDE + (bits[i - top] if 0 <= i - top < len(bits) else "." * w) + "." * SIDE for i, r in enumerate(rows)]; last = ch
    return rows

if __name__ == "__main__":
    tables, chars, sfnt = build()
    out = woff2(tables, sfnt)
    open(sys.argv[1], "wb").write(out)
    print(len(chars), "signes,", len(out), "octets")
