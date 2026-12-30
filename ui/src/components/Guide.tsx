// La visite guidée : chaque idée se joue sur un étage de démonstration, sans agent réel, puis s'essaie pour de vrai.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { ArrowRight, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useStore } from "@/lib/api";
import { hueOf, moodOf, parseLook } from "@/lib/util";
import { ui, useMedia } from "@/lib/ui";
import type { Actor, Office, Scene } from "@/office/engine";
import { Stage, type Say } from "./Stage";
import { Code, IconAction, Keys } from "./shared";
import { NoTool, Steps } from "./Welcome";
import { tr, trx } from "@/lib/i18n";

const mate = (id: string, hue: number, look: string, status: Actor["status"] = "libre"): Actor => ({ id, name: id, hue, look: parseLook(look), status });
const CAST = [mate("api", 245, "4-afro-0-rien-pull"), mate("web", 25, "1-carre-2-lunettes-mariniere"), mate("mobile", 150, "2-chignon-1-rien-salopette")];

interface Kit { office: Office | null; say: (who: string, text: string) => void; put: (who: string[] | string, p: Partial<Actor>) => void; more: (p: Partial<Scene>) => void; join: (a: Actor) => void }
type Beat = [number, (k: Kit) => void];
interface Chapter { title: string; text: ReactNode; play: Beat[]; act?: { label: string; keys?: string; run: () => void } }

const FEW = [{ column: 3, hue: 245 }, { column: 3, hue: 25 }, { column: 0, hue: 150 }];
const TOUR: Chapter[] = [
  { title: tr("Talk to them"), text: tr("Type or dictate, as you would to colleagues. With @, you choose who gets it."), act: { label: tr("Write a message"), keys: "C", run: () => ui.write({}) },
    play: [[300, (k) => { k.say("user", tr("We're adding ticket refunds")); k.office?.send("user", "api"); }], [1700, (k) => { k.put("api", { status: "travail", tool: "code" }); k.say("api", tr("On it, starting with the route")); }]] },
  { title: tr("They sort it out together"), text: tr("web needs an answer from api? It goes and asks. You read the exchange, and have nothing left to copy and paste."),
    play: [[0, (k) => k.put(["api", "web"], { status: "travail" })], [500, (k) => k.office?.visit("web", "api")], [2600, (k) => k.say("web", tr("What does the route return when it works?"))], [4600, (k) => k.say("api", tr("201, with the refund"))]] },
  { title: tr("Assign a task"), text: tr("It has an owner, a status and its changes to review. Drag it onto someone to give it to them."), act: { label: tr("New task"), keys: "T", run: () => ui.openTask(null) },
    play: [[400, (k) => { k.more({ cards: [...FEW, { column: 0, hue: 25 }] }); k.say("user", tr("web, check the refund")); k.office?.send("user", "web"); }], [2000, (k) => { k.put("web", { status: "travail", tool: "commande" }); k.more({ cards: [...FEW, { column: 1, hue: 25 }] }); }], [4800, (k) => { k.more({ cards: [...FEW, { column: 3, hue: 25 }] }); k.put("web", { status: "libre" }); k.say("web", tr("Done, 12 tests pass")); k.office?.cheer("web"); }]] },
  { title: tr("They agree on things"), text: tr("api writes the data format in a contract. If it changes, everyone using it is told and adapts."), act: { label: tr("See the contracts"), keys: "Alt 3", run: () => ui.go("notes") },
    play: [[0, (k) => k.put("api", { status: "travail" })], [700, (k) => { k.more({ contract: 2 }); k.say("api", tr("Contract v2: one field gets a new name")); k.office?.send("api", "web"); k.office?.send("api", "mobile"); }], [2900, (k) => { k.put(["web", "mobile"], { status: "travail" }); k.say("web", tr("Got it, updating the screen")); }]] },
  { title: tr("They vote"), text: tr("Two good technical solutions? They meet, vote and apply. You change the result in one click."), act: { label: tr("Choose who decides"), run: () => ui.open("project-edit") },
    play: [[300, (k) => k.put(["api", "web", "mobile"], { voting: true })], [3400, (k) => k.say("web", tr("I vote for code 409"))], [5200, (k) => k.say("mobile", tr("Same here, the error is clearer"))], [7600, (k) => { k.put(["api", "web", "mobile"], { voting: false }); k.put("api", { status: "travail" }); k.office?.cheer("api"); }]] },
  { title: tr("You decide"), text: tr("Product, money, security and deletions are up to you. They come to your desk and wait. Amber always means: this one is yours."), act: { label: tr("See what's waiting for me"), keys: "A", run: () => ui.tray(true) },
    play: [[300, (k) => { k.put("web", { waiting: true }); k.more({ pending: 1 }); }], [3600, (k) => k.say("web", tr("What should the button say?"))]] },
  { title: tr("The reviewer double-checks"), text: tr("Another model reviews each finished task and looks for what breaks, before you do."), act: { label: tr("Choose its model"), run: () => ui.open("settings", "models") },
    play: [[400, (k) => k.join({ id: "relecteur", name: "relecteur", hue: 190, role: "reviewer", status: "travail", reviewing: "api" })], [3800, (k) => k.say("relecteur", tr("What if the ticket was already refunded?"))], [6000, (k) => { k.put("api", { status: "travail" }); k.say("api", tr("Good catch, fixing it")); }]] },
  { title: tr("Mix your plans"), text: tr("Claude for api, Gemini for web, ChatGPT for mobile: each one works with the plan you give it. One reaches its limit? Switch it to another in one click."), act: { label: tr("See my plans"), run: () => ui.open("settings", "plans") },
    play: [[0, (k) => k.put(["api", "web", "mobile"], { status: "travail" })], [900, (k) => { k.put("api", { status: "libre" }); k.say("api", tr("Claude is at its limit until 3 PM")); }], [3600, (k) => k.say("user", tr("Carry on with ChatGPT"))], [5400, (k) => { k.put("api", { status: "travail", tool: "code" }); k.say("api", tr("Picking up where I left off")); }]] },
  { title: tr("At rest, they cost nothing"), text: tr("A sleeping agent keeps its memory. The next message wakes it up."), act: { label: tr("Choose when they go to sleep"), run: () => ui.open("settings", "models") },
    play: [[500, (k) => k.put(["api", "web", "mobile"], { status: "pause" })]] },
];

const SAVE: [string, string][] = [
  [tr("Write straight to the right person"), tr("The team lead reads everything and hands out the work: useful from three agents up, too expensive for a small request.")],
  [tr("One task per topic"), tr("An agent rereads its whole conversation at every step. Each new task starts a fresh one: a chat that jumps between topics costs more and more.")],
  [tr("Give it a command that proves its work"), tr("With your tests in its settings, it only says “done” when they pass. A mistake caught there never comes back to you.")],
];

export function Guide() {
  const claude = useStore((s) => !!s.hub?.engines.some((e) => e.id === "claude" && e.installed)), project = useStore((s) => s.project), look = useStore((s) => s.hub?.settings.me.look), [at, setAt] = useState({ i: 0, n: 0 }), done = useStore((s) => s.talk.list.some((m) => m.from === "user")), chapter = TOUR[at.i];
  const start = useCallback((): Scene => ({ mood: moodOf(project), actors: [...CAST, { id: "user", name: "user", hue: hueOf("user"), look: parseLook(look), role: "you", status: "libre" }], cards: FEW, contract: 1 }), [project, look]);
  const [scene, setScene] = useState<Scene>(start), [says, setSays] = useState<Record<string, Say>>({}), office = useRef<Office | null>(null);
  const steps = useRef<HTMLElement>(null);
  useEffect(() => { const l = steps.current!, b = l.children[at.i] as HTMLElement; l.scrollTo({ left: b.offsetLeft - (l.clientWidth - b.offsetWidth) / 2, behavior: "smooth" }); }, [at.i]);
  useEffect(() => {
    const timers: number[] = [], later = (f: () => void, ms: number) => { timers.push(window.setTimeout(f, ms)); };
    let n = at.n * 100;
    const kit: Kit = {
      get office() { return office.current; },
      say: (who, text) => { const id = ++n; office.current?.look(who); setSays((s) => ({ ...s, [who]: { text, n: id } })); later(() => setSays((s) => { if (s[who]?.n !== id) return s; const { [who]: _, ...rest } = s; return rest; }), 5200); },
      put: (who, p) => setScene((s) => ({ ...s, actors: s.actors.map((a) => ([who].flat().includes(a.id) ? { ...a, ...p } : a)) })),
      more: (p) => setScene((s) => ({ ...s, ...p })),
      join: (a) => setScene((s) => ({ ...s, actors: [...s.actors, a] })),
    };
    setScene(start());
    setSays({});
    for (const [ms, f] of TOUR[at.i].play) later(() => f(kit), ms);
    return () => timers.forEach(clearTimeout);
  }, [at, start]);
  const large = useMedia("(min-width: 1436px)"), go = (i: number) => setAt((x) => ({ i, n: x.n + 1 })), end = at.i === TOUR.length - 1;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <Stage scene={scene} says={says} height={large ? 240 : 160} onReady={(o) => { office.current = o; }} />
      <div className="mx-auto grid max-w-[980px] gap-x-12 gap-y-8 px-5 py-8 md:grid-cols-[250px_1fr] md:px-8">
        <nav ref={steps} aria-label={tr("Steps of the tour")} className="flex gap-1 [scrollbar-width:none] max-md:-mx-5 max-md:fade-x max-md:overflow-x-auto max-md:px-5 md:flex-col">
          {TOUR.map((c, i) => <button key={c.title} onClick={() => go(i)} aria-current={i === at.i ? "step" : undefined} className={cn("shrink-0 rounded-lg px-3 py-1.5 text-left text-[14px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground", i === at.i && "bg-mine font-medium text-foreground hover:bg-mine")}>{c.title}</button>)}
        </nav>
        <section key={at.i} aria-live="polite" className="arrive min-h-52">
          <h2 className="text-[28px] leading-tight font-semibold tracking-[-0.02em] text-balance">{chapter.title}</h2>
          <p className="mt-3 max-w-[46ch] text-[17px] leading-relaxed text-pretty">{chapter.text}</p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button onClick={() => (end ? ui.go("chat") : go(at.i + 1))}>{end ? tr("Your move") : tr("Continue")}<ArrowRight /></Button>
            {chapter.act && <Button variant="outline" onClick={chapter.act.run}>{chapter.act.label}{chapter.act.keys && <Keys keys={chapter.act.keys} />}</Button>}
            <IconAction label={tr("Replay the scene")} onClick={() => go(at.i)}><RotateCcw /></IconAction>
          </div>
        </section>
      </div>
      <div className="mx-auto grid max-w-[980px] gap-10 px-5 pb-14 md:px-8">
        {!done && <section><NoTool /><h2 className="mb-3 text-[18px] font-semibold">{tr("To get started")}</h2><Steps /></section>}
        <section><h2 className="mb-4 text-[18px] font-semibold">{tr("Spend less")}</h2>
          <dl className="grid gap-x-10 gap-y-5 md:grid-cols-3">{SAVE.map(([t, d]) => <div key={t}><dt className="text-[15px] font-medium text-pretty">{t}</dt><dd className="mt-1 text-pretty text-muted-foreground">{d}</dd></div>)}</dl></section>
        <section className="grid items-start gap-x-10 gap-y-6 md:grid-cols-2">
          <div><h2 className="mb-1.5 text-[18px] font-semibold">{tr("Go fast")}</h2><p className="text-pretty text-muted-foreground">{trx("Right-click anything to act on it. {0} show up with {1}.", <button className="font-medium text-primary hover:underline" onClick={() => ui.open("keys")}>{tr("All the shortcuts")}</button>, <Keys keys="?" />)}</p></div>
          {claude && <div><h2 className="mb-1.5 text-[18px] font-semibold">{tr("Stay in your terminal")}</h2><p className="mb-2 text-pretty text-muted-foreground">{tr("In the folder: the first one adds it to the floor, the second one opens Claude Code there, connected to the team.")}</p>
            <div className="grid gap-1.5">{[`drah join ${project ?? tr("my-project")}`, "drah claude"].map((c) => <Code key={c} text={c} className="bg-accent" />)}</div></div>}
        </section>
      </div>
    </div>
  );
}
