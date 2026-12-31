// Un étage vivant : les personnages suivent l'état réel des agents. L'outil dort dès que rien ne bouge.
import { person, type Look, type Person, type Pose, type Role } from "./people";
import { BACK, FRONT, H, MOODS, WALL, furniture, gloom, hourOf, objects, paintRoom, paintView, type Hour, type MoodId, type Room, type Slot } from "./rooms";
import { FETES, feteNow, welcome } from "./fetes";
import { css, dark, mix, oklch, rgb, seeded, sheet, type RGB, type Sprite } from "./pixels";

export type Tool = "code" | "commande" | "lecture" | "message";
export interface Actor {
  id: string; name: string; hue: number; status: "travail" | "libre" | "pause" | "absent"; look?: Partial<Look>; role?: Role;
  guest?: string; // machine d'origine quand l'agent vient d'un autre ordinateur
  waiting?: boolean; voting?: boolean; typing?: boolean; reviewing?: string; tool?: Tool; unread?: number;
  subs?: { id: string; label: string }[]; // ses sous-agents : trois petites silhouettes devant son bureau, puis un nombre
}
export interface Scene { mood: MoodId; actors: Actor[]; cards?: { column: number; hue: number }[]; contract?: number; pending?: number; hour?: number; fete?: string }
export interface Zone { id: "ascenseur" | "tableau" | "contrat" | "chef"; x: number; y: number; w: number; h: number }
// Ce que l'interface pose par-dessus le décor : étiquettes, bulles, zones cliquables.
export interface Overlay { place?: (id: string, x: number, y: number, shown: boolean) => void; pan?: (camera: number) => void; layout?: (zones: Zone[]) => void }

type Stance = "assis" | "debout" | "dos" | "tasse" | "sofa" | "dort" | "attend" | "vote" | "relit" | "visite" | "parti" | "fete";
export interface Spot { x: number; y: number; pose: Stance }
export interface Body { a: Actor; p: Person; sig: string; x: number; y: number; left: boolean; path: { x: number; y: number }[]; spot: Spot; key: string; until: number; shown: boolean; seed: number; visit?: { to: string; until: number }; laugh?: number; dx?: number; dy?: number }

const TOOL: Record<Tool, RGB> = { code: rgb("#7cc4ff"), commande: rgb("#ffb36b"), lecture: rgb("#8df0d0"), message: rgb("#ffe58a") };
const GLYPH: Record<string, string[]> = { "0": ["###", "#.#", "#.#", "#.#", "###"], "1": [".#.", "##.", ".#.", ".#.", "###"], "2": ["##.", "..#", ".#.", "#..", "###"], "3": ["##.", "..#", ".#.", "..#", "##."], "4": ["#.#", "#.#", "###", "..#", "..#"], "5": ["###", "#..", "##.", "..#", "##."], "6": [".##", "#..", "###", "#.#", "###"], "7": ["###", "..#", ".#.", ".#.", ".#."], "8": ["###", "#.#", "###", "#.#", "###"], "9": ["###", "#.#", "###", "..#", "##."], "+": ["...", ".#.", "###", ".#.", "..."], v: ["...", "#.#", "#.#", "#.#", ".#."], z: ["...", "###", ".#.", "#..", "###"], "?": ["##.", "..#", ".#.", "...", ".#."] };
const HEART = [".#.#.", "#####", "#####", ".###.", "..#.."];
const AMBER = rgb("#ffbf47"), WHITE: RGB = [255, 255, 255];
const greeted = new Set<string>(); // fêtes déjà annoncées depuis l'ouverture de la page
const WALK = 44, STAY = 3800; // pixels par seconde ; durée d'une visite à un collègue

export class Office {
  private ctx: CanvasRenderingContext2D;
  room!: Room;
  private kit!: ReturnType<typeof furniture>;
  scene: Scene = { mood: "atelier", actors: [] };
  bodies = new Map<string, Body>();
  desks: string[] = [];
  private guests: string[] = []; // personnes d'autres machines
  private kids = new Map<string, { of: string; place: number; born: number }>(); // sous-agents dessinés
  private planes: { x0: number; y0: number; x1: number; y1: number; t: number; hue: number }[] = [];
  private bits: { x: number; y: number; vx: number; vy: number; hue: number; t: number }[] = [];
  private view = document.createElement("canvas"); // paysage derrière les vitres
  private viewAt = -1e9;
  private back: { key: string; img: Sprite } | null = null; // murs et sol, lumière comprise
  private sky: { at: number; hour: Hour } | null = null;
  private desk = new Map<string, Sprite>();
  private raf = 0;
  private timer = 0;
  private last = 0;
  private now = 0;
  protected door = 0;
  private boardAt = -1e9;
  private cat = { x: 120, to: 120, until: 0, left: false, love: 0 };
  private goal: number | null = null;
  private held = -1e9; // dernier déplacement de la vue à la main
  private dead = false;
  private seen = true;
  private fid?: string; // fête en cours
  private feteAt: number | null = null;
  private party = false; // l'heure où même les endormis sont debout
  since = 1e9; // durée écoulée depuis l'arrivée sur l'étage un jour de fête
  dusk = false; // il fait assez sombre pour un feu d'artifice
  k = 2; // pixels d'écran par pixel du décor
  camera = 0;
  calm = false;
  shown = 600; // largeur visible, en pixels du décor

  constructor(private canvas: HTMLCanvasElement, private over: Overlay = {}) {
    this.ctx = canvas.getContext("2d", { alpha: false })!;
    document.addEventListener("visibilitychange", this.wake);
  }
  destroy() { this.dead = true; cancelAnimationFrame(this.raf); clearTimeout(this.timer); document.removeEventListener("visibilitychange", this.wake); }
  // Hors de l'écran, l'étage ne calcule rien.
  visible(on: boolean) { this.seen = on; if (on) this.wake(); }
  private wake = () => { if (!document.hidden && this.seen) this.plan(true); };

  get fete() { return this.fid ? FETES[this.fid] : undefined; }
  get width() { return this.room?.w ?? 0; }
  get scale() { return this.k / (this.dpr || 1); }
  private dpr = 1;

  resize(cssWidth: number, cssHeight: number, dpr = devicePixelRatio || 1) {
    this.dpr = dpr;
    this.k = Math.max(1, Math.round((cssHeight * dpr) / H));
    this.canvas.height = H * this.k;
    this.canvas.width = Math.round(cssWidth * dpr);
    this.canvas.style.height = `${(H * this.k) / dpr}px`;
    this.canvas.style.width = `${cssWidth}px`;
    this.shown = Math.ceil(this.canvas.width / this.k);
    this.ctx.imageSmoothingEnabled = false;
    this.build();
  }

  private build() {
    const mood = MOODS[this.scene.mood];
    this.room = paintRoom(mood, this.shown, Math.max(1, this.desks.length), !!this.fete, this.guests.length);
    this.fete?.paint(this);
    this.kit = furniture(mood);
    this.desk.clear();
    this.back = null;
    this.view.width = this.room.w;
    this.view.height = 40;
    this.viewAt = -1e9;
    for (const b of this.bodies.values()) { b.key = ""; b.path = []; b.visit = undefined; }
    this.over.layout?.([
      { id: "ascenseur", x: this.slot("ascenseur").x + 2, y: 10, w: 30, h: 47 }, { id: "tableau", x: this.slot("reunion").x + 10, y: 7, w: 46, h: 26 },
      { id: "contrat", x: this.slot("contrat").x, y: 6, w: 26, h: 52 }, { id: "chef", x: this.slot("chef").x + 6, y: 40, w: 50, h: 32 },
    ]);
    this.assign(true);
    this.plan(true);
  }

  update(scene: Scene) {
    const before = this.scene;
    this.scene = scene;
    const seats = scene.actors.filter((a) => a.role !== "you" && a.role !== "reviewer").map((a) => a.id);
    const guests = scene.actors.filter((a) => a.role === "you" && a.id !== "user").map((a) => a.id);
    const fid = feteNow(scene.fete), rebuilt = before.mood !== scene.mood || fid !== this.fid || seats.join() !== this.desks.join() || guests.join() !== this.guests.join();
    this.desks = seats;
    this.guests = guests;
    if (fid !== this.fid) { this.fid = fid; this.feteAt = null; }
    for (const a of scene.actors) {
      const b = this.bodies.get(a.id), sig = JSON.stringify([a.name, a.hue, a.look, a.role, fid]), hat = this.fete?.hat(a.id);
      if (!b) this.bodies.set(a.id, { a, sig, p: person(a.id, a.hue, a.look, a.role, hat), x: 17, y: 58, left: false, path: [], spot: { x: 17, y: 58, pose: "parti" }, key: this.last ? "porte" : "", until: 0, shown: false, seed: seeded(a.id)() * 1e4 });
      else { if (sig !== b.sig) { b.sig = sig; b.p = person(a.id, a.hue, a.look, a.role, hat); } b.a = a; }
    }
    for (const id of this.bodies.keys()) if (!scene.actors.some((a) => a.id === id)) { this.bodies.delete(id); this.over.place?.(id, 0, 0, false); }
    this.crowd();
    if (this.last && JSON.stringify(before.cards) !== JSON.stringify(scene.cards)) this.boardAt = this.now;
    if (!this.canvas.width) return;
    if (!this.room || rebuilt) this.build();
    else { this.assign(!this.last); this.plan(true); }
  }

  // Un sous-agent lancé saute devant le bureau ; quand il a fini, il disparaît dans un petit éclat et le suivant prend sa place.
  private crowd() {
    const on = new Map(this.scene.actors.flatMap((a) => (a.subs ?? []).map((s) => [s.id, a.id] as const)));
    for (const [id, k] of this.kids) if (on.get(id) !== k.of) {
      this.kids.delete(id);
      const hue = this.bodies.get(k.of)?.a.hue;
      if (hue !== undefined && this.room && !this.calm) for (let i = 0; i < 8; i++) this.bits.push({ x: this.spotOf(k), y: 68, vx: (Math.random() - 0.5) * 34, vy: -12 - Math.random() * 18, hue, t: 0 });
    }
    for (const [id, of] of on) if (!this.kids.has(id)) {
      const taken = new Set([...this.kids.values()].filter((k) => k.of === of).map((k) => k.place)), place = [0, 1, 2].find((p) => !taken.has(p));
      if (place !== undefined) this.kids.set(id, { of, place, born: this.last ? this.now : -1e9 });
    }
  }
  private spotOf(k: { of: string; place: number }) { return this.seat(k.of) + [0, -13, 13][k.place]; }
  // Celui qui est sous le pointeur : son agent, et ce qu'il fait.
  kidAt(cssX: number, cssY: number) {
    const x = cssX / this.scale + this.camera, y = cssY / this.scale;
    if (this.room && y > 61 && y < 77) for (const [id, k] of this.kids) if (Math.abs(x - this.spotOf(k)) < 6.5) return { of: k.of, label: this.bodies.get(k.of)?.a.subs?.find((s) => s.id === id)?.label };
  }

  // ---------- Ce qui se passe dans la discussion, joué à l'étage ----------

  // Un message part : un avion en papier vole d'un bureau à l'autre.
  send(from: string, to: string) {
    const a = this.bodies.get(from), b = this.bodies.get(to);
    if (!a || !b || a === b || this.calm || !this.room) return;
    this.planes.push({ x0: a.x, y0: a.y - 22, x1: b.x, y1: b.y - 20, t: 0, hue: a.a.hue });
    this.plan(true);
  }
  // Une question : il se lève et va voir son collègue.
  visit(from: string, to: string) {
    const a = this.bodies.get(from);
    if (!a?.shown || !this.bodies.get(to)?.shown || a.path.length || a.visit || this.calm) return this.send(from, to);
    a.visit = { to, until: 0 };
    this.assign();
    this.plan(true);
  }
  // Une tâche vient d'être terminée.
  cheer(id: string) {
    const b = this.bodies.get(id);
    if (!b || this.calm) return;
    for (let i = 0; i < 26; i++) this.bits.push({ x: b.x, y: b.y - 26, vx: (Math.random() - 0.5) * 56, vy: -24 - Math.random() * 34, hue: Math.random() * 360, t: 0 });
    this.plan(true);
  }
  // Une blague lui a plu : il sautille un instant.
  laugh(id: string) { const b = this.bodies.get(id); if (!b || this.calm) return; b.laugh = this.now + 2600; this.plan(true); }
  // Le chat aime bien les caresses. Vrai s'il était sous le pointeur.
  pet(cssX: number, cssY: number) {
    const x = cssX / this.scale + this.camera, y = cssY / this.scale, c = this.cat;
    if (this.scene.mood === "station" || x < c.x - 3 || x > c.x + 17 || y < 62) return false;
    c.love = this.now + 1700;
    this.plan(true);
    return true;
  }

  // ---------- Caméra : l'étage peut être plus large que l'écran ----------

  pan(dx: number) { this.goal = null; this.held = performance.now(); this.camera = this.clamp(this.camera + dx); this.plan(true); }
  // Suit l'action, sauf si tu viens de déplacer la vue toi-même.
  follow(id: string) { if (performance.now() - this.held > 9000) this.look(id); }
  look(id: string, jump = this.calm) {
    const b = this.bodies.get(id);
    if (!b || !this.room || this.room.w <= this.shown || (b.spot.x > this.camera + 24 && b.spot.x < this.camera + this.shown - 24)) return;
    this.goal = this.clamp(b.spot.x - this.shown / 2);
    if (jump) this.camera = this.goal;
    this.plan(true);
  }
  private clamp(x: number) { return Math.max(0, Math.min(x, this.width - this.shown)); }

  // ---------- Où va chacun ----------

  slot(kind: Slot["kind"]) { return this.room.slots.find((s) => s.kind === kind)!; }
  seat(id: string) { const s = this.room.slots.filter((x) => x.kind === "bureau")[this.desks.indexOf(id)]; return s ? Math.round(s.x + s.w / 2) : 40; }

  private post(id: string) { return (id !== "user" && this.room.slots.filter((s) => s.kind === "invite")[this.guests.indexOf(id)]) || this.slot("chef"); } // bureau d'une personne

  protected wish(b: Body): [string, Spot] {
    const { a } = b, list = this.scene.actors, desk = this.seat(a.id), chef = this.slot("chef");
    if (a.role === "you" && (!a.guest || a.status !== "absent")) return [a.id, { x: this.post(a.id).x + 31, y: BACK - 1, pose: a.status === "absent" ? "parti" : "assis" }];
    if (a.status === "absent") return ["parti", { x: 17, y: 58, pose: "parti" }];
    if (a.reviewing) return [`relit${a.reviewing}`, { x: this.seat(a.reviewing) - 19, y: FRONT - 2, pose: "relit" }];
    const host = b.visit && this.bodies.get(b.visit.to);
    if (host) return [`visite${host.a.id}`, { x: host.a.role === "you" ? this.post(host.a.id).x - 2 : host.spot.x - 19, y: FRONT - 2, pose: "visite" }];
    if (a.voting) { const n = list.filter((x) => x.voting).findIndex((x) => x.id === a.id); return [`vote${n}`, { x: this.slot("reunion").x + 33 + [-21, 21, -7, 7, -35, 35][n % 6], y: n > 3 ? FRONT - 3 : BACK - 1, pose: "vote" }]; }
    if (a.waiting) { const n = list.filter((x) => x.waiting).findIndex((x) => x.id === a.id); return [`attend${n}`, { x: chef.x - 2 - n * 15, y: FRONT - 2, pose: "attend" }]; }
    if (a.status === "pause" && !this.party) return ["dort", { x: desk, y: BACK - 1, pose: "dort" }];
    if (a.status === "travail") return ["bureau", { x: desk, y: BACK - 1, pose: "assis" }];
    // Libre : on vit. Une seule place par personne, et on y reste un moment.
    if (/^(libre|fete)/.test(b.key) && this.now < b.until) return [b.key, b.spot];
    const kitchen = this.slot("cuisine"), sofa = this.slot("salon"), taken = new Set([...this.bodies.values()].filter((o) => o !== b).map((o) => o.key));
    const free = ([
      ["libre-the1", { x: kitchen.x + 14, y: BACK, pose: "tasse" }], ["libre-the2", { x: kitchen.x + 33, y: BACK, pose: "tasse" }],
      ["libre-sofa1", { x: sofa.x + 14, y: BACK + 1, pose: "sofa" }], ["libre-sofa2", { x: sofa.x + 30, y: BACK + 1, pose: "sofa" }],
      [`libre-bureau${a.id}`, { x: desk, y: BACK - 1, pose: "tasse" }], ["libre-tableau", { x: this.slot("reunion").x + 33, y: BACK - 3, pose: "dos" }],
    ] as [string, Spot][]).filter(([k]) => !taken.has(k));
    const luck = Math.abs(Math.sin(b.seed + Math.floor(this.now / 1000) * 7.3)), { fete } = this, roles = fete && !this.calm ? fete.spots(this).filter(([k]) => !taken.has(k)) : [];
    // Jour de fête : deux fois sur trois il y joue un rôle, de préférence celui qu'un autre attend. À minuit, tout le monde.
    const role = roles.length && (this.party || luck < 0.67) ? roles.find(([k]) => fete!.duo.includes(k) && fete!.duo.some((d) => taken.has(d))) ?? roles[Math.floor(luck * 97) % roles.length] : undefined;
    const pick = role ?? (this.calm ? free.find(([k]) => k.startsWith("libre-bureau"))! : free[Math.floor(luck * free.length) % free.length]);
    b.until = this.now + 16000 + ((b.seed * 7) % 26000);
    return pick;
  }

  // Donne à chacun sa place ; s'il change, il s'y rend à pied.
  private assign(jump = false) {
    if (!this.room) return;
    for (const b of this.bodies.values()) {
      const [key, spot] = this.wish(b);
      if (key === b.key) { b.spot = spot; continue; }
      const first = !b.key, was = b.spot;
      b.key = key;
      b.spot = spot;
      if (jump || first || this.calm) { b.x = spot.x; b.y = spot.y; b.path = []; b.shown = spot.pose !== "parti"; continue; }
      const around = (s: Spot, dir: number) => (s.y < FRONT - 4 && ["assis", "dort", "vote", "tasse"].includes(s.pose) && this.behind(s.x) ? [{ x: s.x + dir * 20, y: FRONT }, { x: s.x + dir * 20, y: s.y }] : [{ x: s.x, y: FRONT }]);
      const dir = spot.x > b.x ? 1 : -1, out = b.shown && b.y < FRONT - 4 && was.pose !== "parti" ? around({ ...was, x: b.x, y: b.y }, dir).reverse() : [];
      b.path = [...out, ...around(spot, -dir), { x: spot.x, y: spot.y }];
      if (!b.shown && spot.pose !== "parti") { b.x = 17; b.y = 58; b.shown = true; this.door = this.now + 1300; }
    }
  }
  walking(id: string) { return !!this.bodies.get(id)?.path.length; }
  private behind(x: number) { return this.room.slots.some((s) => ["bureau", "reunion", "chef", "invite"].includes(s.kind) && x >= s.x && x <= s.x + s.w); }

  // ---------- Horloge : 60 images par seconde quand ça bouge, 7 au repos, 14 un jour de fête, zéro quand personne ne regarde ----------

  private plan(fast = false) {
    if (this.dead || this.raf || document.hidden || !this.seen) return;
    clearTimeout(this.timer);
    if (fast) this.raf = requestAnimationFrame(this.tick);
    else if (!this.calm) this.timer = window.setTimeout(() => { this.raf = requestAnimationFrame(this.tick); }, this.fid ? 70 : 150);
  }
  private tick = (t: number) => {
    this.raf = 0;
    if (this.dead || !this.room) return;
    const dt = Math.min(48, t - (this.last || t));
    this.last = this.now = t;
    if (feteNow(this.scene.fete) !== this.fid) this.update(this.scene); // minuit vient de passer
    const party = !this.calm && !!this.fete?.party?.(this, t);
    if (party !== this.party) { this.party = party; for (const b of this.bodies.values()) b.until = 0; this.assign(); }
    let moving = false;
    for (const b of this.bodies.values()) {
      if (b.visit && !b.path.length) { b.visit.until ||= t + STAY; if (t > b.visit.until) { b.visit = undefined; this.assign(); } }
      else if ((b.a.status === "libre" || (party && b.a.status === "pause")) && t > b.until && !b.path.length) this.assign();
      let left = (dt / 1000) * WALK;
      while (b.path.length && left > 0) {
        const g = b.path[0], dx = g.x - b.x, dy = g.y - b.y, d = Math.hypot(dx, dy * 1.4);
        if (Math.abs(dx) > 0.5) b.left = dx < 0;
        if (d <= left) { b.x = g.x; b.y = g.y; left -= d; b.path.shift(); if (!b.path.length && b.spot.pose === "parti") b.shown = false; }
        else { b.x += (dx / d) * left; b.y += (dy / d) * left; left = 0; }
      }
      if (b.path.length) { moving = true; if (b.spot.pose === "parti" && b.x < 34) this.door = t + 700; }
    }
    this.planes = this.planes.filter((p) => (p.t += dt / 900) < 1);
    this.bits = this.bits.filter((p) => { p.vy += dt * 0.09; p.x += (p.vx * dt) / 1000; p.y += (p.vy * dt) / 1000; return (p.t += dt / 1300) < 1; });
    if (this.goal !== null) { const d = this.goal - this.camera; if (Math.abs(d) < 0.5) { this.camera = this.goal; this.goal = null; } else { this.camera += d * Math.min(1, dt / 160); moving = true; } }
    const c = this.cat;
    if (!this.calm) {
      if (t > c.until && c.x === c.to) { c.to = 60 + ((Math.sin(t) + 1) / 2) * (this.room.w - 130); c.until = t + 26000; }
      if (c.x !== c.to && t > c.love) { const s = (dt / 1000) * 16; c.left = c.to < c.x; c.x = Math.abs(c.to - c.x) <= s ? c.to : c.x + Math.sign(c.to - c.x) * s; }
    }
    this.draw(t);
    this.plan(moving || this.planes.length > 0 || this.bits.length > 0 || t < c.love || [...this.bodies.values()].some((b) => (b.laugh ?? 0) > t) || [...this.kids.values()].some((k) => t - k.born < 450));
  };

  // ---------- Dessin ----------

  image(s: Sprite, x: number, y: number, flip = false) {
    const k = this.k, X = Math.round((x - this.camera) * k), Y = Math.round(y * k), w = s.width * k, h = s.height * k;
    if (X > this.canvas.width || X + w < 0) return;
    if (!flip) this.ctx.drawImage(s, X, Y, w, h);
    else { this.ctx.save(); this.ctx.translate(X + w, Y); this.ctx.scale(-1, 1); this.ctx.drawImage(s, 0, 0, w, h); this.ctx.restore(); }
  }
  rect(x: number, y: number, w: number, h: number, c: RGB, a = 1) { const k = this.k; this.ctx.fillStyle = css(c, a); this.ctx.fillRect(Math.round((x - this.camera) * k), Math.round(y * k), Math.round(w * k), Math.round(h * k)); }
  rows(rows: string[], x: number, y: number, c: RGB, a = 1) { rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === "#") this.rect(x + i, y + j, 1, 1, c, a); }); }
  private glyph(text: string, x: number, y: number, c: RGB, a = 1) { for (const ch of text) { this.rows(GLYPH[ch] ?? [], x, y, c, a); x += 4; } }

  private hour(): Hour {
    const at = Math.floor(Date.now() / 60_000);
    const set = this.scene.hour ?? (this.scene.fete !== "auto" ? this.fete?.hour : undefined);
    if (set !== undefined) return hourOf(set);
    if (this.sky?.at !== at) { const d = new Date(); this.sky = { at, hour: hourOf(d.getHours() + d.getMinutes() / 60) }; }
    return this.sky.hour;
  }

  // Murs et sol sous la lumière du moment : calculés une fois, puis recopiés tels quels à chaque image.
  private backdrop(night: number): Sprite {
    const mood = MOODS[this.scene.mood], { room } = this, key = String(Math.round(night * 16));
    if (this.back?.key === key) return this.back.img;
    const [img, c] = sheet(room.w, H), box = (x: number, y: number, w: number, h: number, k: RGB, a: number) => { c.fillStyle = css(k, a); c.fillRect(x, y, w, h); };
    c.drawImage(room.bg, 0, 0);
    if (night > 0.05) {
      const kitchen = this.slot("cuisine");
      c.globalCompositeOperation = "multiply";
      box(0, 4, room.w, H - 8, gloom(mood, night), 1);
      c.globalCompositeOperation = "lighter";
      const cone = (x: number, y: number, h: number, from: number, to: number, a: number) => { for (const s of [1, 0.68]) for (let j = 0; j < h; j += 2) { const w = (from + ((to - from) * j) / h) * s; box(x - w / 2, y + j, w, 2, mood.lamp, a * night * (1 - (j / h) * 0.55)); } };
      cone(kitchen.x + 22.5, 15, 42, 8, 44, 0.13);
      for (const s of room.slots) if (s.kind === "chef" || s.kind === "invite") cone(s.x + 14, 49, 14, 10, 26, 0.16);
      c.globalCompositeOperation = "destination-in"; // les vitres restent transparentes
      c.drawImage(room.bg, 0, 0);
    } else for (const w of room.windows) for (let i = 0; i < 5; i++) box(w.x + 5 + i * 1.5, WALL + 2 + i * 3, w.w - 4, 3, [255, 246, 214], 0.13);
    this.back = { key, img };
    return img;
  }

  private draw(t: number) {
    const { room, kit } = this, mood = MOODS[this.scene.mood], hour = this.hour(), O = objects(), night = Math.max(mood.night, hour.dark), step = Math.floor(t / 260);
    this.camera = this.clamp(this.camera);
    const { fete } = this;
    this.dusk = night > 0.3;
    if (fete && this.feteAt === null) { this.feteAt = greeted.has(this.fid!) ? -1e9 : t; greeted.add(this.fid!); }
    this.since = fete ? t - this.feteAt! : 1e9;
    if (this.calm) t = 0; // image fixe
    if (Math.abs(t - this.viewAt) > (fete ? 90 : 240)) { this.viewAt = t; paintView(this.view.getContext("2d")!, mood, room.w, 0, 28, t, hour); fete?.view(this, this.view.getContext("2d")!, t); }
    this.image(this.view, 0, 5);
    this.image(this.backdrop(night), 0, 0);

    // Tableau des tâches : les vraies fiches, à la couleur de chacun.
    const meet = this.slot("reunion"), columns = [0, 0, 0, 0];
    for (const card of this.scene.cards || []) { const n = columns[card.column]++; if (n < 8) this.rect(meet.x + 14 + card.column * 10.5 + (n % 2) * 4, 12 + Math.floor(n / 2) * 4, 3, 3, oklch(0.72, 0.15, card.hue)); }
    if (t - this.boardAt < 900) this.rect(meet.x + 12, 9, 42, 22, WHITE, 0.6 - (t - this.boardAt) / 1500);

    // Le dernier contrat, affiché sur le mur mitoyen.
    const wall = this.slot("contrat");
    if (this.scene.contract) { const text = `v${this.scene.contract}`; this.image(O.feuille, wall.x + 6, 15); this.glyph(text, wall.x + 13.5 - text.length * 2, 35, WHITE, 0.95); }

    // Ascenseur
    const open = t < this.door ? 9 : 0, lift = this.slot("ascenseur");
    if (open) this.rect(lift.x + 5, 20, 24, WALL - 20, rgb("#ffe9b8"));
    this.image(kit.door, lift.x + 4 - open * 0.45, 20);
    this.image(kit.door, lift.x + 17 + open * 0.45, 20);
    if (open) for (const x of [3, 30]) this.rect(lift.x + x, 20, 1, 36, dark(mood.metal, 0.35));
    this.rect(lift.x + 16, 13, 2, 3, open ? rgb("#8dffb0") : mood.lamp);

    // Tout ce qui a une profondeur est dessiné du fond vers l'avant.
    const items: [number, () => void][] = [], sofa = this.slot("salon"), chef = this.slot("chef");
    items.push([60, () => this.image(kit.sofa, sofa.x + 3, 45)], [BACK - 5, () => { for (const x of [-21, -7, 7, 21]) this.image(kit.stool, meet.x + 33 + x - 6, 46); }], [66, () => this.image(kit.table, meet.x + 2, 55)]);
    for (const s of room.slots) if (s.kind === "chef" || s.kind === "invite") items.push([BACK - 5, () => this.image(kit.chair, s.x + 23, 42)], [67, () => { this.image(kit.boss, s.x + 7, 53); this.image(O.lampe, s.x + 9, 45); }]);
    items.push([67, () => {
      const n = Math.min(7, this.scene.pending || 0);
      for (let i = 0; i < n; i++) { this.rect(chef.x + 42 + (i % 2), 51 - i * 2, 9, 2, AMBER); this.rect(chef.x + 42 + (i % 2), 52 - i * 2, 9, 1, rgb("#d9912a")); }
    }]);
    for (const id of this.desks) this.workplace(items, id, step);
    for (const b of this.bodies.values()) {
      if (!b.shown) { this.over.place?.(b.a.id, b.a.guest && b.a.role === "you" ? this.post(b.a.id).x + 31 : this.seat(b.a.id), 34, !b.a.role || b.a.role === "lead" || !!b.a.guest); continue; }
      const { pose, dy, flip } = this.pose(b, t), z = b.spot.pose === "sofa" && !b.path.length ? 60.5 : b.y;
      items.push([z, () => this.actor(b, pose, dy, flip, t, step)]);
      const plays = b.spot.pose === "fete" && !b.path.length; // il bouge sur place
      this.over.place?.(b.a.id, b.x + (plays ? b.dx || 0 : 0), b.y - (b.spot.pose === "dort" && !b.path.length ? 20 : 28) - (fete ? 5 : 0) + (plays ? b.dy || 0 : dy), true);
    }
    for (const k of this.kids.values()) items.push([75 + k.place / 10, () => {
      const b = this.bodies.get(k.of), x = this.spotOf(k), age = t - k.born, up = !this.calm && age < 450 ? Math.sin((Math.max(0, age) / 450) * Math.PI) * 9 : 0, beat = Math.floor((t + k.place * 90) / 210) % 2 === 1;
      if (!b) return;
      this.image(b.p.mini(up > 0 || beat), x - 6, 63 - up);
      if (!up) { this.rect(x - 4, 72, 8, 4, rgb("#1f1c2c")); this.rect(x - 3, 73, 6, 2, beat ? rgb("#aab6d8") : rgb("#5b6484")); }
    }]);
    for (const a of this.scene.actors) { // au-delà de trois, un nombre
      const more = (a.subs?.length ?? 0) - 3;
      if (more > 0) items.push([76, () => { const text = `+${Math.min(99, more)}`, x = this.seat(a.id) + 17; this.rect(x - 1, 55, text.length * 4 + 1, 7, rgb("#17121f")); this.glyph(text, x, 56, WHITE); }]);
    }
    fete?.items(this, items, t, step);
    const c = this.cat, asleep = c.x === c.to;
    items.push([FRONT + 1, () => {
      if (mood.id === "station") return this.image(O.robot, c.x, 69);
      this.image(asleep ? O.chat2 : O.chat, c.x, 67 + (!asleep && step % 2 ? 0.4 : 0), !c.left);
      if (t < c.love) for (let i = 0; i < 3; i++) { const p = ((c.love - t) / 900 + i / 3) % 1; this.rows(HEART, c.x + 3 + i * 4, 58 - (1 - p) * 9, rgb("#ff6b8a"), p); }
    }]);
    items.sort((a, b) => a[0] - b[0]).forEach(([, f]) => f());

    // Vapeur de la bouilloire
    const kitchen = this.slot("cuisine");
    if (!this.calm) for (let i = 0; i < 3; i++) { const p = (t / 1900 + i / 3) % 1; this.rect(kitchen.x + 13 + Math.sin(p * 6 + i) * 1.5, 31 - p * 9, 1.5, 1.5, WHITE, 0.55 * (1 - p)); }
    for (const p of this.planes) {
      const e = p.t < 0.5 ? 2 * p.t * p.t : 1 - (-2 * p.t + 2) ** 2 / 2, x = p.x0 + (p.x1 - p.x0) * e, y = p.y0 + (p.y1 - p.y0) * e - Math.sin(e * Math.PI) * 14, s = Math.sign(p.x1 - p.x0) || 1;
      this.rect(x - 3 * s, y, 7, 1, WHITE);
      this.rect(x - 2 * s, y + 1, 4, 1, rgb("#cfd6ea"));
      this.rect(x - 1, y - 1, 3, 1, WHITE);
      for (let i = 1; i < 5; i++) this.rect(x - s * (4 + i * 4), y + Math.sin(e * Math.PI) * i * 0.6, 2, 1, oklch(0.8, 0.12, p.hue), 0.7 - i * 0.14);
    }
    for (const p of this.bits) this.rect(p.x, p.y, 2, 1.5, oklch(0.78, 0.16, p.hue), 1 - p.t * p.t);
    if (fete) { fete.over(this, t, step); welcome(this, fete); }
    this.over.pan?.(this.camera);
  }

  private workplace(items: [number, () => void][], id: string, step: number) {
    const { kit } = this, O = objects(), b = this.bodies.get(id)!, x = this.seat(id), on = b.key === "bureau" && !b.path.length, tint = oklch(0.62, 0.13, b.a.hue);
    const kept = (key: string, make: () => Sprite) => { let s = this.desk.get(key); if (!s) this.desk.set(key, (s = make())); return s; };
    items.push([BACK - 5, () => this.image(kit.chair, x - 8, 42)], [66, () => {
      this.image(kept(`${b.a.hue}${b.a.guest ? "i" : ""}`, () => kit.desk(b.a.guest ? mix(tint, MOODS[this.scene.mood].metal, 0.35) : tint)), x - 18, 55);
      if (b.a.status !== "absent" && b.key !== "dort") this.image(kept(`${b.a.hue}${on ? "on" : "off"}`, () => kit.laptop(tint, on)), x - 8, 48);
      else { this.rect(x - 8, 53, 16, 2, rgb("#2a2738")); this.rect(x - 7, 53, 14, 1, rgb("#565d78")); }
      const r = Math.floor(b.seed) % 3;
      this.image(r === 0 ? O.cactus : r === 1 ? O.tasse : O.livres, x + 9, r === 0 ? 46 : r === 1 ? 50 : 49);
      for (let i = 0; i < Math.min(5, b.a.unread || 0); i++) { this.rect(x - 17 + (i % 2), 53 - i * 2, 7, 2, WHITE); this.rect(x - 17 + (i % 2), 54 - i * 2, 7, 1, rgb("#c3c7d6")); }
    }]);
    if (on) items.push([66.5, () => { const g = TOOL[b.a.tool || "code"], f = 0.2 + (step % 3) * 0.03; this.rect(x - 5, 43, 10, 2, g, f * 0.6); this.rect(x - 6, 45, 12, 3, g, f); }]);
  }

  private actor(b: Body, pose: Pose, dy: number, flip: boolean, t: number, step: number) {
    if (b.spot.pose === "fete" && !b.path.length) return this.fete?.actor(this, b, t, step);
    this.image(b.p.get(pose), b.x - 10, b.y - 32 + dy, flip);
    if (b.a.guest) { this.rect(b.x - 1, b.y - 11 + dy, 3, 4, WHITE); this.rect(b.x - 1, b.y - 11 + dy, 3, 1, rgb("#ff6b5e")); }
    if (b.path.length) return;
    if (b.spot.pose === "attend") { const y = b.y - 36 + (step % 4 === 0 ? -1 : 0); this.rect(b.x - 5, y - 8, 11, 9, AMBER); this.rect(b.x - 4, y - 9, 9, 11, AMBER); this.rect(b.x - 1, y + 2, 2, 1, AMBER); this.glyph("?", b.x - 1, y - 6, rgb("#3a2606")); }
    else if (b.spot.pose === "dort") for (let i = 0; i < 3; i++) { const p = (t / 2600 + i / 3) % 1; this.glyph("z", b.x + 6 + p * 7, b.y - 26 - p * 13, WHITE, 0.95 * (1 - p)); }
    // Il écrit : trois points, à côté de la tête pour ne pas couvrir son nom.
    else if (b.a.typing || b.spot.pose === "visite") { const x = b.x + 8, y = b.y - 31 + dy; this.rect(x, y, 13, 7, WHITE); this.rect(x + 1, y - 1, 11, 9, WHITE); this.rect(x, y + 7, 2, 2, WHITE); for (let i = 0; i < 3; i++) this.rect(x + 2 + i * 3.5, y + 3 - (step % 4 === i ? 1 : 0), 2, 2, rgb("#5b6484")); }
  }

  private pose(b: Body, t: number): { pose: Pose; dy: number; flip: boolean } {
    const T = t + b.seed, blink = T % 3600 < 150, idle: Pose = blink ? "blink" : "stand";
    if (b.path.length) return { pose: `walk${Math.floor(T / 115) % 4}` as Pose, dy: 0, flip: b.left };
    const still = (pose: Pose, dy = 0) => ({ pose, dy, flip: false });
    if (["assis", "tasse", "sofa", "dos"].includes(b.spot.pose) && ((b.laugh ?? 0) > t || this.fete?.joy?.(this, t))) return still("cheer", -Math.abs(Math.sin(T / 150)) * 3);
    switch (b.spot.pose) {
      case "assis": return b.a.status === "travail" ? still(Math.floor(T / 170) % 2 ? "type1" : "type2", Math.floor(T / 2300) % 5 === 0 ? 1 : 0) : still(idle, 1);
      case "dort": return still("sleep", Math.floor(t / 1100) % 2 ? 3 : 3.5);
      case "tasse": return still(T % 5200 < 1300 ? "sip" : blink ? "blink" : "mug", b.key.startsWith("libre-bureau") ? 1 : 0);
      case "sofa": return still(T % 9000 < 1500 ? "talk" : idle, -2);
      case "dos": return still("back");
      case "vote": return still(T % 4200 < 1500 ? "wave" : T % 1900 < 700 ? "talk" : idle, 2);
      case "relit": return still("clip");
      case "visite": return still(Math.floor(T / 380) % 3 ? "sideTalk" : "side");
      case "attend": return still(Math.floor(T / 500) % 6 === 0 ? "sideTalk" : "side");
      default: return still(idle);
    }
  }
}
