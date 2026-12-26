// La page de présentation. Les étages sont ceux de l'application, avec le même moteur de dessin : seules les répliques sont écrites d'avance.
import "./site.css";
import { Office, type Actor, type Body, type Scene, type Spot } from "@/office/engine";
import { BACK, H, MOODS, WALL, box, gloom, hourOf, layout, objects, paintWall, type MoodId } from "@/office/rooms";
import { person } from "@/office/people";
import { dark, mix, rgb, seeded, type RGB } from "@/office/pixels";

type Line = [who: string, text: string, to?: string, act?: "ask" | "cheer"];
interface Lines {
  you: string; reviewer: string; hard: Line[]; drah: Line[]; deal: string[]; fixed: string; thanks: string; ok: string[]; sleep: string; awake: string; night: string; hello: string;
  asks: [string, string, string[], number][]; best: string; none: string; askAgain: string; waited: string; moved: string; plansAgain: string; voice: string; heard: string; heardBack: string;
}
const q = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector<T>(s)!;
const all = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => [...r.querySelectorAll<T>(s)];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const L: Lines = JSON.parse(q("#lines").textContent!);
const root = document.documentElement, still = matchMedia("(prefers-reduced-motion: reduce)");
const HUE: Record<string, number> = { api: 262, web: 25, mobile: 155, tests: 60, user: 250, relecteur: 200 }, TEAM = ["api", "web", "mobile", "tests"];
const WHITE: RGB = [255, 255, 255];
const act = (id: string, status: Actor["status"] = "travail", more: Partial<Actor> = {}): Actor => ({ id, name: id, hue: HUE[id], status, ...more });
const me = (status: Actor["status"] = "libre") => act("user", status, { role: "you" });
const FOCUS: Record<string, string> = { contracts: "web", review: "api", decide: "user", plans: "web", phone: "web" }; // qui regarder quand l'étage dépasse de l'écran
const cards = (...columns: number[]) => columns.map((column, i) => ({ column, hue: HUE[TEAM[i % 4]] })); // les fiches du tableau blanc

// ---------- L'échelle : un pixel du décor vaut un nombre entier de pixels de l'écran ----------
let cell = 3, wide = true, desks = 4, em = 1;
function scale() {
  const w = root.clientWidth, dpr = devicePixelRatio || 1, cols = w < 600 ? 168 : w < 1100 ? 320 : 480;
  cell = Math.max(1, Math.round((w * dpr) / cols)) / dpr;
  wide = w >= 1100; em = parseFloat(getComputedStyle(root).fontSize) / 16;
  const shown = Math.ceil(w / cell);
  desks = shown >= 438 ? 4 : shown >= 398 ? 3 : 2;
  root.style.setProperty("--px", `${cell}px`);
  const pillar = layout(shown, desks).slots.find((s) => s.kind === "contrat")!;
  root.style.setProperty("--pl", `${(pillar.x + 1) * cell}px`);
  root.style.setProperty("--pr", `${(pillar.x + 25) * cell}px`);
}
const sheet = (c: HTMLCanvasElement, cols: number, rows: number) => { c.width = cols; c.height = rows; c.style.width = `${cols * cell}px`; c.style.height = `${rows * cell}px`; return c.getContext("2d")!; };

// ---------- Un étage ----------
class Stage extends Office {
  resting = false; // « toi », au canapé plutôt qu'à ton bureau
  protected wish(b: Body): [string, Spot] {
    if (b.a.role !== "you" || !this.resting) return super.wish(b);
    return ["libre-sofa1", { x: this.slot("salon").x + 14, y: BACK + 1, pose: "sofa" }];
  }
  ring() { this.door = performance.now() + 1500; this.visible(true); }
}

class Floor {
  seen = false;
  readonly stage: Stage;
  private readonly box: HTMLElement;
  private readonly tags = new Map<string, HTMLElement>();
  private readonly spots = new Map<string, { x: number; y: number; on: boolean }>();
  private readonly size_ = new Map<string, number>();
  private readonly mood: (typeof MOODS)[MoodId];
  private readonly hour: number;
  private scene: Scene;
  constructor(readonly el: HTMLElement) {
    this.box = q(".office", el);
    this.mood = MOODS[el.dataset.mood as MoodId];
    this.hour = Number(el.dataset.hour);
    this.scene = { mood: this.mood.id, hour: this.hour, actors: [] };
    this.stage = new Stage(q<HTMLCanvasElement>("canvas", this.box), { place: (id, x, y, on) => { this.spots.set(id, { x, y, on }); }, pan: () => this.settle() });
    this.stage.calm = still.matches;
    new IntersectionObserver(([e]) => { this.seen = e.isIntersecting; this.stage.visible(this.seen); }, { rootMargin: "60px" }).observe(this.box);
    // L'ascenseur s'ouvre quand la cabine passe devant l'étage.
    new IntersectionObserver(([e]) => { if (e.isIntersecting && wide && !still.matches) this.stage.ring(); }, { rootMargin: "-49% 0px -49% 0px" }).observe(this.box);
    const canvas = q("canvas", this.box);
    let x: number | null = null;
    canvas.addEventListener("pointerdown", (e) => { x = e.clientX; const r = canvas.getBoundingClientRect(); this.stage.pet(e.clientX - r.x, e.clientY - r.y); });
    addEventListener("pointermove", (e) => { if (x !== null) { this.stage.pan((x - e.clientX) / cell); x = e.clientX; } });
    for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => { x = null; });
    const inside = q(".inside", el);
    if (inside) new ResizeObserver(() => this.wall()).observe(inside);
  }
  resize() { this.stage.resize(this.box.clientWidth, H * cell); this.wall(); if (!wide && FOCUS[this.el.id]) this.stage.look(FOCUS[this.el.id], true); }
  // Seuls ceux qui ont un bureau à cette largeur sont là.
  show(actors: Actor[], more: Partial<Scene> = {}) {
    const crew = TEAM.slice(0, desks);
    actors = actors.filter((a) => a.role || crew.includes(a.id));
    this.scene = { ...this.scene, ...more, actors };
    for (const a of actors) if (!this.tags.has(a.id)) {
      const e = document.createElement("div"), b = document.createElement("b");
      e.className = "who"; e.style.setProperty("--h", String(a.hue)); b.textContent = this.label(a.id); e.append(b);
      q(".tags", this.box).append(e); this.tags.set(a.id, e); this.size_.set(a.id, b.offsetWidth);
    }
    for (const [id, e] of this.tags) if (!actors.some((a) => a.id === id)) { e.remove(); this.tags.delete(id); this.spots.delete(id); }
    this.stage.update(this.scene);
  }
  has(id: string) { return this.tags.has(id); }
  private label(id: string) { return id === "user" ? L.you : id === "relecteur" ? L.reviewer : id; }
  private said = new Map<string, number>();
  say(id: string, text: string, ms = 3300) {
    const e = this.tags.get(id);
    if (!e) return;
    const b = q("b", e), put = (t: string, on: boolean) => { b.textContent = t; e.classList.toggle("says", on); this.size_.set(id, b.offsetWidth); this.settle(); };
    clearTimeout(this.said.get(id));
    put(text, true);
    if (!wide) this.stage.look(id);
    this.said.set(id, window.setTimeout(() => put(this.label(id), false), ms));
  }
  hush() { for (const [id, e] of this.tags) if (e.classList.contains("says")) { clearTimeout(this.said.get(id)); const b = q("b", e); b.textContent = this.label(id); e.classList.remove("says"); this.size_.set(id, b.offsetWidth); } }
  play([who, text, to, kind]: Line) {
    if (!this.has(who) || (to && !this.has(to))) return false;
    this.say(who, text);
    if (kind === "cheer") this.stage.cheer(who); else if (to) (kind === "ask" ? this.stage.visit(who, to) : this.stage.send(who, to));
    return true;
  }
  // Noms et bulles : dans le cadre, l'un au-dessus de l'autre quand deux personnes se touchent.
  private settle() {
    const view = this.box.clientWidth, taken: { x: number; y: number; w: number }[] = [];
    for (const [id, s] of [...this.spots].sort((a, b) => a[1].x - b[1].x)) {
      const e = this.tags.get(id), w = this.size_.get(id) || 40, x0 = (s.x - this.stage.camera) * cell;
      if (!e) continue;
      const on = s.on && x0 > -8 && x0 < view + 8;
      e.style.visibility = on ? "visible" : "hidden";
      if (!on) continue;
      const x = Math.max(w / 2 + 6, Math.min(x0, view - w / 2 - 6)), talks = e.classList.contains("says");
      let y = (s.y - 4 - (this.scene.actors.find((a) => a.id === id)?.waiting && !this.stage.walking(id) ? 18 : 0)) * cell;
      if (!talks) for (const t of taken) if (Math.abs(t.x - x) < (t.w + w) / 2 + 3 && Math.abs(t.y - y) < 19 * em) y = t.y - 20 * em;
      if (!talks) taken.push({ x, y, w });
      e.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
  }

  // Le mur au-dessus de la pièce : même matière, même lumière, avec la gaine de l'ascenseur et le pilier qui descendent d'étage en étage.
  private wall() {
    const canvas = q<HTMLCanvasElement>("canvas.wall", this.el), content = q(".content", this.el);
    if (!canvas) return;
    const { mood } = this, cols = Math.ceil(root.clientWidth / cell), rows = Math.ceil(q(".inside", content).offsetHeight / cell), up = rows - 4;
    content.style.height = `${rows * cell}px`;
    const c = sheet(canvas, cols, rows), night = Math.max(mood.night, hourOf(this.hour).dark), { slots } = layout(cols, desks);
    c.translate(0, up);
    paintWall(c, mood, cols, 4 - Math.ceil(rows / 28) * 28, seeded(mood.id));
    box(c, 0, -up, cols, rows, mood.wall, mood.id === "atelier" ? 0.62 : mood.id === "station" ? 0.86 : 0.5); // la matière s'efface derrière le texte
    if (wide) {
      const x = slots.find((s) => s.kind === "contrat")!.x, k = mix(mood.trim, mood.wall, 0.3);
      box(c, x + 1, -up, 24, rows, k); box(c, x + 1, -up, 1, rows, mix(k, WHITE, 0.25)); box(c, x + 24, -up, 1, rows, dark(k, 0.4)); box(c, x - 1, -up + 4, 28, 4, dark(k, 0.2)); box(c, x - 1, -up + 7, 28, 1, dark(k, 0.4));
    }
    c.globalCompositeOperation = "multiply"; box(c, 0, -up, cols, rows, gloom(mood, night)); c.globalCompositeOperation = "source-over";
    if (wide) {
      const m = mood.metal;
      box(c, 1, -up, 32, rows, dark(m, 0.4)); box(c, 3, -up, 28, rows, dark(m, 0.78));
      for (let y = 0; y > -up; y -= 22) box(c, 3, y, 28, 1, dark(m, 0.55));
      for (const X of [6, 27]) box(c, X, -up, 1, rows, dark(m, 0.3));
      box(c, 16, -up, 1, rows, mix(m, WHITE, 0.25)); box(c, 18, -up, 1, rows, dark(m, 0.1));
    }
    box(c, wide ? 33 : 0, 0, cols, 2, mood.slab); box(c, wide ? 33 : 0, 0, cols, 1, mix(mood.slab, WHITE, 0.2)); // le tuyau où pendent les lampes
    box(c, 0, -up, cols, 4, mood.slab); box(c, 0, -up + 3, cols, 1, dark(mood.slab, 0.4));
    this.el.style.setProperty("--wall", `rgb(${mood.wall.join()})`);
  }
}
const floors = Object.fromEntries(all(".floor").map((e) => [e.id, new Floor(e)]));

// ---------- Le ciel et les toits ----------
// Un nuage : des boules posées sur une base plate, plus sombres dessous.
function cloud(seed: string, w: number, h: number) {
  const s = document.createElement("canvas"), c = s.getContext("2d")!, r = seeded(seed);
  s.width = w; s.height = h;
  const n = Math.round(w / 6), puffs = Array.from({ length: n }, (_, i) => { const t = (i + 0.5) / n; return { x: t * w, y: h, r: h * (0.3 + 0.7 * Math.sin(t * Math.PI) * (0.55 + r() * 0.45)) }; });
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = Math.max(...puffs.map((p) => p.r - Math.hypot(x - p.x, y - p.y)));
    if (d > 0) box(c, x, y, 1, 1, y > h - 3 ? rgb("#cfe4f7") : y > h * 0.62 && d < h * 0.55 && (x + y) % 2 ? rgb("#e4f1fb") : WHITE);
  }
  return s;
}
const CLOUDS = [cloud("un", 52, 15), cloud("deux", 30, 9), cloud("trois", 74, 20), cloud("quatre", 22, 6)];
let sky: { back: HTMLCanvasElement; front: HTMLCanvasElement } | null = null;
function roofs() {
  const el = q(".sky"), cols = Math.ceil(root.clientWidth / cell), rows = Math.ceil(el.offsetHeight / cell), r = seeded("toits de la ville");
  const make = () => { const s = document.createElement("canvas"); s.width = cols; s.height = rows; return [s, s.getContext("2d")!] as const; };
  const [back, b] = make(), [front, f] = make(), bands = ["#62a8e8", "#6fb1ea", "#80bdee", "#93c9f2", "#a8d5f6", "#bde0f8", "#d3ebfa"].map(rgb), h = rows / bands.length;
  bands.forEach((k, i) => { box(b, 0, i * h, cols, h + 1, k); if (i) for (let j = 0; j < 3; j++) for (let x = (j % 2) * 2; x < cols; x += 4 << (2 - j ? 1 : 0)) box(b, x, i * h - 1 - j * 2, 2, 1, k); });
  // Deux plans d'immeubles, le plus loin dans la brume.
  for (const [low, high, k, lit] of [[20, 58, "#a4c6ea", "#bfd8f1"], [10, 38, "#86aedc", "#a6c6e8"]] as const)
    for (let x = -4; x < cols; ) {
      const w = 9 + Math.floor(r() * 16), hh = low + Math.floor(r() * r() * (high - low)), y = rows - hh, c = mix(rgb(k), WHITE, r() * 0.1);
      box(f, x, y, w, hh, c); box(f, x, y, w, 1, mix(c, WHITE, 0.3)); if (r() > 0.7) box(f, x + (w >> 1), y - 6, 1, 6, c);
      for (let j = y + 3; j < rows - 3; j += 5) for (let i = x + 2; i < x + w - 2; i += 4) if (r() > 0.35) box(f, i, j, 2, 2, rgb(lit));
      x += w + (r() > 0.75 ? 3 : 0);
    }
  // Le toit : un parapet, la cabane de l'ascenseur, une antenne et des plantes.
  const slab = MOODS.atelier.slab, brick = MOODS.atelier, O = objects(), end = cols - 20, roomy = cols > 200; // sur un téléphone, la place est à Tac
  if (wide) {
    f.save(); f.beginPath(); f.rect(2, rows - 27, 32, 27); f.clip(); f.translate(0, rows - WALL); paintWall(f, brick, 36, 4, seeded("cabane")); f.restore();
    box(f, 0, rows - 30, 36, 3, slab); box(f, 0, rows - 30, 36, 1, mix(slab, WHITE, 0.25)); box(f, 11, rows - 21, 14, 18, dark(brick.metal, 0.3)); box(f, 12, rows - 20, 12, 17, brick.metal); box(f, 21, rows - 12, 1, 2, brick.lamp);
    f.drawImage(O.haute, 40, rows - 21);
  }
  if (roomy) {
    box(f, end, rows - 46, 1, 43, dark(brick.metal, 0.2)); for (const [y, w] of [[42, 9], [37, 7], [32, 5]]) box(f, end - (w >> 1), rows - y, w, 1, dark(brick.metal, 0.2));
    box(f, end - 4, rows - 6, 9, 3, slab); f.drawImage(O.plante, end - 22, rows - 16);
  }
  box(f, 0, rows - 3, cols, 3, slab); box(f, 0, rows - 3, cols, 1, mix(slab, WHITE, 0.28));
  sky = { back, front };
}
function air(t: number) {
  if (!sky) return;
  const { back, front } = sky, cols = back.width, c = sheet(q<HTMLCanvasElement>(".air"), cols, back.height);
  c.drawImage(back, 0, 0);
  // Ils passent entre le texte et l'enseigne, jamais derrière les mots.
  const top = (q(".pitch").offsetTop + q(".pitch").offsetHeight) / cell - (q(".sky").offsetHeight / cell - back.height) - 6, low = back.height - 40;
  [[2, 0.1, 0.55, 0.62], [0, 0.62, 0.8, 0.12], [1, 0.36, 1.1, 0], [3, 0.86, 1.3, 0.45], [1, 0.02, 0.9, 0.8]].forEach(([n, x0, speed, y0]) => {
    const s = CLOUDS[n], x = Math.floor((x0 * cols + (t / 1000) * speed) % (cols + s.width + 20)) - s.width;
    c.drawImage(s, x, Math.round(top + (low - top - s.height) * y0));
  });
  c.drawImage(front, 0, 0);
  if (cols > 200 && Math.floor(t / 900) % 2) box(c, cols - 20, back.height - 48, 1, 2, rgb("#e5484d"));
}

// ---------- L'enseigne : « hard » devient « drah », et le bureau avec ----------
const PLACE: Record<string, [hard: number, drah: number, hop: number]> = { H: [0, 30, -5], A: [10, 20, -11], R: [20, 10, 2], D: [30, 0, -14] };
let hard = false, touched = false, cue = 0;
function office() {
  const o = floors.office, crew = TEAM.slice(0, desks);
  o.stage.resting = !hard;
  o.show([...crew.map((id) => act(id, "travail", hard ? { waiting: true } : { tool: id === "mobile" ? "lecture" : id === "tests" ? "commande" : "code" })), me(hard ? "travail" : "libre")], {
    pending: hard ? 7 : 0, contract: hard ? undefined : 3, cards: hard ? cards(0, 0, 0, 0, 0, 0, 1, 1) : cards(0, 1, 1, 2, 3, 3, 3, 3),
  });
}
function flip(to: boolean) {
  if (to === hard) return;
  hard = to; cue = 0;
  floors.office.hush();
  document.body.dataset.mode = hard ? "hard" : "drah";
  office();
  if (!wide) floors.office.stage.look(hard ? "user" : "api");
  if (still.matches) return;
  for (const l of all<SVGGElement>(".first .l")) {
    const [h, d, hop] = PLACE[l.classList[1].slice(2)], a = hard ? d : h, b = hard ? h : d;
    l.animate([{ transform: `translate(${a}px, 0)`, easing: "cubic-bezier(.2, .7, .5, 1)" }, { transform: `translate(${(a + b) / 2}px, ${hop}px)`, easing: "cubic-bezier(.5, 0, .75, .4)" }, { transform: `translate(${b}px, 0)` }], { duration: 640, delay: Math.min(h, d) * 5, fill: "backwards" });
  }
}
const press = () => { touched = true; flip(!hard); };
q(".sign").addEventListener("click", press); q(".tac").addEventListener("click", press); q(".flip").addEventListener("click", press);

// Les répliques avancent tant que l'étage est visible.
setInterval(() => {
  const o = floors.office, list = hard ? L.hard : L.drah;
  if (!o.seen || document.hidden || still.matches) return;
  for (let n = 0; n < list.length && !o.play(list[cue++ % list.length]); n++);
}, 3500);

// ---------- Le film : il tourne tant qu'on le regarde ----------
{
  const film = q<HTMLVideoElement>(".screen video"), b = q<HTMLButtonElement>(".play"), pause = b.textContent!;
  let stopped = still.matches;
  const label = () => { b.textContent = film.paused ? b.dataset.play! : pause; };
  const play = () => void film.play().catch(label); // refusé par le navigateur : le bouton propose « Lecture »
  const toggle = () => { stopped = !film.paused; if (stopped) film.pause(); else play(); };
  film.controls = false; b.hidden = false; label();
  for (const e of ["play", "pause"]) film.addEventListener(e, label);
  for (const e of [film, b]) e.addEventListener("click", toggle);
  new IntersectionObserver(([e]) => { if (!e.isIntersecting) film.pause(); else if (!stopped) play(); }, { threshold: 0.3 }).observe(film);
}

// ---------- Accords : renomme le champ, l'autre dépôt suit ----------
{
  const f = floors.contracts, box = q(".deal"), input = q<HTMLInputElement>(".rename", box), [sheetField, webField] = all(".field", box), state = q(".state", box), label = q("span", state), old = q("s", box);
  let name = input.value, v = 3, timer = 0;
  const fresh = (e: HTMLElement, text: string) => { e.textContent = text; e.classList.remove("fresh"); void e.offsetWidth; e.classList.add("fresh"); };
  const cast = (web: Partial<Actor> = {}) => f.show([act("api"), act("web", "travail", { tool: "lecture", ...web }), act("mobile", "travail", { tool: "commande" }), act("tests", "libre"), me()], { contract: v, cards: cards(0, 1, 1, 1, 2, 3, 3) });
  const change = async (next: string) => {
    const before = name;
    name = next; v++;
    q(".n", box).textContent = String(v); old.textContent = before; old.hidden = false; fresh(sheetField, next);
    box.classList.add("moving"); state.classList.add("wait"); label.textContent = state.dataset.told!;
    cast({ typing: true }); f.stage.send("api", "web"); f.say("web", L.deal[0].replace("{0}", next), 1900);
    await wait(1900);
    if (name !== next) return;
    fresh(webField, next); f.stage.send("web", "api"); f.say("web", L.deal[1]);
    cast(); box.classList.remove("moving"); state.classList.remove("wait"); label.textContent = state.dataset.ok!;
  };
  const fit = () => input.style.setProperty("--n", String(Math.max(5, input.value.length)));
  input.addEventListener("input", () => {
    const clean = input.value.replace(/\W/g, "").replace(/^\d+/, "");
    if (clean !== input.value) input.value = clean;
    fit(); clearTimeout(timer);
    if (clean && clean !== name) timer = window.setTimeout(() => change(clean), 700);
  });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && input.value && input.value !== name) { clearTimeout(timer); void change(input.value); } });
  input.addEventListener("blur", () => { if (!input.value) { input.value = name; fit(); } });
  document.addEventListener("setup", () => cast());
}

// ---------- Relecture ----------
{
  const f = floors.review, box = q(".diff"), patch = q(".patch", box), text = q(".remark span", box), send = q<HTMLButtonElement>("[data-send]", box), accept = q<HTMLButtonElement>("[data-accept]", box);
  const issue = text.textContent!, label = accept.textContent!, code = patch.textContent!;
  const cast = (reading = true) => f.show([act("api", "libre"), act("web"), act("mobile", "pause"), act("tests", "travail", { tool: "commande" }), me(), ...(reading ? [act("relecteur", "travail", { role: "reviewer", tool: "lecture", reviewing: "api" })] : [])], { contract: 3, cards: cards(0, 1, 2, 2, 3, 3) });
  const step = (n: number) => {
    box.dataset.step = String(n);
    patch.textContent = n ? "?.length ?? 0" : code;
    text.textContent = n ? text.dataset.fixed! : issue;
    send.hidden = n > 0; accept.classList.toggle("sun", n === 1); accept.textContent = n === 2 ? accept.dataset.again! : label;
    cast(n === 0);
  };
  send.addEventListener("click", () => { step(1); accept.focus({ preventScroll: true }); f.say("api", L.fixed); });
  accept.addEventListener("click", () => { const n = Number(box.dataset.step) === 2 ? 0 : 2; step(n); if (n) { text.textContent = `${accept.dataset.done}.`; f.say("api", L.thanks); f.stage.cheer("api"); } });
  document.addEventListener("setup", () => cast());
}

// ---------- Décisions : une touche suffit ----------
{
  const f = floors.decide, box = q(".ask"), line = q(".q", box), list = q("ol", box), tip = q(".tip", box), hint = q("span", tip);
  let n = 0, busy = false;
  const cast = (who?: string) => f.show([...TEAM.map((id) => act(id, "travail", id === who ? { waiting: true } : {})), me()], { contract: 3, pending: who ? L.asks.length - n : 0, cards: cards(0, 1, 2, 2, 3, 3, 3) });
  const who = () => (f.has(L.asks[n]?.[0]) || TEAM.indexOf(L.asks[n]?.[0]) < desks ? L.asks[n]?.[0] : "web");
  const draw = () => {
    const ask = L.asks[n];
    list.replaceChildren(); tip.replaceChildren(...(ask ? [hint] : []));
    if (!ask) { line.replaceChildren(Object.assign(document.createElement("p"), { textContent: L.none })); const again = Object.assign(document.createElement("button"), { className: "btn", type: "button", textContent: L.askAgain }); again.onclick = () => { n = 0; draw(); q("button", list).focus({ preventScroll: true }); }; tip.append(again); return cast(); }
    const [name, text, options, best] = ask, p = document.createElement("p"), img = new Image(36, 36);
    img.className = "face"; img.src = faceOf(name); img.alt = "";
    p.append(Object.assign(document.createElement("b"), { textContent: name }), " ", Object.assign(document.createElement("span"), { textContent: text }));
    line.replaceChildren(img, p);
    options.forEach((o, i) => {
      const li = document.createElement("li"), b = document.createElement("button");
      b.type = "button"; b.append(Object.assign(document.createElement("kbd"), { textContent: String(i + 1) }), Object.assign(document.createElement("span"), { textContent: o }));
      if (i === best) b.append(Object.assign(document.createElement("em"), { textContent: L.best }));
      b.onclick = () => void pick(i); li.append(b); list.append(li);
    });
    cast(who());
  };
  const pick = async (i: number) => {
    const b = all("button", list)[i], focused = list.contains(document.activeElement);
    if (busy || !b) return;
    busy = true; b.classList.add("picked");
    const id = who(); cast(); f.say(id, L.ok[n % L.ok.length], 2400);
    await wait(still.matches ? 500 : 900);
    n++; busy = false; draw();
    if (focused) q("button", box)?.focus({ preventScroll: true });
  };
  addEventListener("keydown", (e) => {
    const r = box.getBoundingClientRect(), typing = (e.target as Element).closest?.("input, textarea");
    if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey && /^[1-3]$/.test(e.key) && r.top < innerHeight * 0.85 && r.bottom > innerHeight * 0.2) void pick(Number(e.key) - 1);
  });
  document.addEventListener("setup", draw);
}

// ---------- Abonnements : l'un est à sa limite, un autre prend la suite ----------
{
  const f = floors.plans, box = q(".meters"), claude = q("[data-plan=Claude]", box), bar = q(".bar", claude), pct = q(".pct", claude), push = q<HTMLButtonElement>("[data-push]", box), limit = q(".limit", box), after = q(".after", box), faces = q(".faces", claude), label = push.textContent!;
  const cast = (asleep = false) => f.show([act("api", asleep ? "pause" : "travail"), act("web"), act("mobile", asleep ? "pause" : "travail"), act("tests", "travail", { tool: "commande" }), me()], { contract: 3, cards: cards(1, 1, 1, 2, 3, 3, 3) });
  const fill = (v: number) => { bar.style.setProperty("--v", String(v)); pct.textContent = `${v}%`; claude.classList.toggle("full", v === 100); };
  const settle = (text: string) => { after.textContent = text; push.textContent = L.plansAgain; push.hidden = false; limit.hidden = true; push.focus({ preventScroll: true }); cast(); f.say("api", L.awake); };
  push.addEventListener("click", async () => {
    if (after.textContent) { after.textContent = ""; push.textContent = label; q(".faces", claude).append(...all("[data-moved]", box)); all("[data-moved]", box).forEach((x) => x.removeAttribute("data-moved")); return fill(86); }
    push.disabled = true; fill(100); f.say("api", L.sleep, 2200);
    await wait(still.matches ? 100 : 1100);
    push.disabled = false; push.hidden = true; limit.hidden = false; limit.focus({ preventScroll: true }); cast(true);
  });
  for (const b of all("[data-to]", limit)) b.addEventListener("click", () => {
    const to = b.dataset.to!;
    if (!to) { fill(0); return settle(L.waited); }
    for (const x of all(".face", faces)) { x.dataset.moved = "1"; q(`[data-plan=${to}] .faces`, box).append(x); }
    settle(L.moved.replace("{0}", to));
  });
  document.addEventListener("setup", () => cast());
}

// ---------- Téléphone ----------
{
  const f = floors.phone, log = q(".log"), keys = q(".keys", log);
  const cast = (asking = true) => f.show([act("api", "pause"), act("web", "pause"), act("mobile", asking ? "travail" : "libre", asking ? { waiting: true } : {}), act("tests", "pause"), me("absent")], { contract: 3, pending: asking ? 1 : 0, cards: cards(0, 2, 3, 3, 3, 3, 3) });
  const bubble = (who: string, ...inside: (string | Node)[]) => { const d = document.createElement("div"), p = document.createElement("p"); d.className = `msg new${who === "user" ? " me" : ""}`; p.append(...(who === "user" ? [] : [Object.assign(document.createElement("b"), { textContent: who })]), ...inside); if (who !== "user") { const i = new Image(36, 36); i.className = "face"; i.src = faceOf(who); i.alt = ""; d.append(i); } d.append(p); log.append(d); log.scrollTo({ top: log.scrollHeight, behavior: still.matches ? "auto" : "smooth" }); };
  for (const b of all("button", keys)) b.addEventListener("click", async () => {
    keys.remove(); bubble("user", b.textContent!);
    cast(false); f.say("mobile", L.night);
    await wait(900); bubble("mobile", b.dataset.say!);
    await wait(1500);
    const voice = document.createElement("span"); voice.className = "wave"; voice.setAttribute("role", "img"); voice.setAttribute("aria-label", L.voice);
    [5, 9, 14, 8, 17, 11, 20, 13, 7, 15, 19, 10, 6, 12, 16, 9, 5, 8, 4].forEach((h) => { const i = document.createElement("i"); i.style.height = `${h}px`; voice.append(i); });
    bubble("user", voice, Object.assign(document.createElement("small"), { textContent: L.heard }));
    await wait(1700); bubble("web", L.heardBack);
  });
  log.scrollTop = log.scrollHeight;
  document.addEventListener("setup", () => cast());
}

// ---------- Emménagement : ils arrivent par l'ascenseur ----------
{
  const f = floors.install;
  let inside = 0;
  const cast = () => f.show([...TEAM.map((id, i) => act(id, i < inside ? "travail" : "absent")), me()], { contract: inside > 1 ? 1 : undefined, cards: cards(...[1, 0, 0, 0].slice(0, inside)) });
  document.addEventListener("setup", () => { if (still.matches) inside = 4; cast(); });
  new IntersectionObserver(async ([e], o) => { if (!e.isIntersecting) return; o.disconnect(); while (inside < 4) { inside++; cast(); f.say(TEAM[inside - 1], L.hello, 1800); await wait(1500); } }, { threshold: 0.6 }).observe(q(".office", f.el));
}

// ---------- Visages, copie, mise en place ----------
function faceOf(id: string) {
  const c = document.createElement("canvas"), x = c.getContext("2d")!;
  c.width = c.height = 72; x.imageSmoothingEnabled = false;
  x.drawImage(person(id, HUE[id], {}, id === "relecteur" ? "reviewer" : undefined).portrait(), 0, 0, 72, 72);
  return c.toDataURL();
}
for (const i of all<HTMLImageElement>("[data-face]")) i.src = faceOf(i.dataset.face!);
for (const b of all<HTMLButtonElement>("[data-copy]")) b.addEventListener("click", async () => {
  const label = b.textContent;
  try { await navigator.clipboard.writeText(b.dataset.copy!); b.textContent = b.dataset.done!; }
  catch { getSelection()?.selectAllChildren(b.previousElementSibling!); return; } // copie refusée : le texte est au moins sélectionné
  setTimeout(() => { b.textContent = label; }, 1800);
});

function fit() { scale(); for (const f of Object.values(floors)) f.resize(); roofs(); air(performance.now()); }
scale();
hard = document.body.dataset.mode === "hard"; // l'enseigne commence à l'endroit, puis se retourne
office(); document.dispatchEvent(new Event("setup"));
fit(); document.dispatchEvent(new Event("setup")); office();
void document.fonts?.ready.then(fit);
let width = root.clientWidth, later = 0;
addEventListener("resize", () => { if (root.clientWidth === width && innerHeight < 500) return; width = root.clientWidth; clearTimeout(later); later = window.setTimeout(() => { fit(); document.dispatchEvent(new Event("setup")); office(); }, 120); });
if (!still.matches) {
  setTimeout(() => { if (!touched) flip(false); }, 3200);
  let on = true;
  new IntersectionObserver(([e]) => { on = e.isIntersecting; }).observe(q(".air"));
  setInterval(() => { if (on && !document.hidden) air(performance.now()); }, 250);
}
