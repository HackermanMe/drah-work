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
import { NoClaude, Steps } from "./Welcome";

const mate = (id: string, hue: number, look: string, status: Actor["status"] = "libre"): Actor => ({ id, name: id, hue, look: parseLook(look), status });
const CAST = [mate("api", 245, "4-afro-0-rien-pull"), mate("web", 25, "1-carre-2-lunettes-mariniere"), mate("mobile", 150, "2-chignon-1-rien-salopette")];

interface Kit { office: Office | null; say: (who: string, text: string) => void; put: (who: string[] | string, p: Partial<Actor>) => void; more: (p: Partial<Scene>) => void; join: (a: Actor) => void }
type Beat = [number, (k: Kit) => void];
interface Chapter { title: string; text: ReactNode; play: Beat[]; act?: { label: string; keys?: string; run: () => void } }

const FEW = [{ column: 3, hue: 245 }, { column: 3, hue: 25 }, { column: 0, hue: 150 }];
const TOUR: Chapter[] = [
  { title: "Parle-leur", text: "Écris ou dicte, comme à des collègues. Avec @, tu choisis à qui.", act: { label: "Écrire un message", keys: "C", run: () => ui.write({}) },
    play: [[300, (k) => { k.say("user", "On ajoute le remboursement d'un billet"); k.office?.send("user", "api"); }], [1700, (k) => { k.put("api", { status: "travail", tool: "code" }); k.say("api", "C'est parti, je commence par la route"); }]] },
  { title: "Ils s'arrangent entre eux", text: "web a besoin d'une réponse d'api ? Il va le voir. Tu lis l'échange, tu n'as plus rien à recopier.",
    play: [[0, (k) => k.put(["api", "web"], { status: "travail" })], [500, (k) => k.office?.visit("web", "api")], [2600, (k) => k.say("web", "Que renvoie la route quand ça marche ?")], [4600, (k) => k.say("api", "201, avec le remboursement")]] },
  { title: "Confie une tâche", text: "Elle a un responsable, un état et ses modifications à relire. Fais-la glisser sur quelqu'un pour la lui donner.", act: { label: "Nouvelle tâche", keys: "T", run: () => ui.openTask(null) },
    play: [[400, (k) => { k.more({ cards: [...FEW, { column: 0, hue: 25 }] }); k.say("user", "web, vérifie le remboursement"); k.office?.send("user", "web"); }], [2000, (k) => { k.put("web", { status: "travail", tool: "commande" }); k.more({ cards: [...FEW, { column: 1, hue: 25 }] }); }], [4800, (k) => { k.more({ cards: [...FEW, { column: 3, hue: 25 }] }); k.put("web", { status: "libre" }); k.say("web", "Fini, 12 tests passent"); k.office?.cheer("web"); }]] },
  { title: "Ils se mettent d'accord", text: "api écrit le format des données dans un accord. S'il change, ceux qui s'en servent sont prévenus et s'adaptent.", act: { label: "Voir les accords", keys: "Alt 3", run: () => ui.go("notes") },
    play: [[0, (k) => k.put("api", { status: "travail" })], [700, (k) => { k.more({ contract: 2 }); k.say("api", "Accord v2 : un champ change de nom"); k.office?.send("api", "web"); k.office?.send("api", "mobile"); }], [2900, (k) => { k.put(["web", "mobile"], { status: "travail" }); k.say("web", "Bien reçu, j'adapte l'écran"); }]] },
  { title: "Ils votent", text: "Deux bonnes solutions techniques ? Ils se réunissent, votent et appliquent. Tu changes le résultat d'un clic.", act: { label: "Choisir qui décide", run: () => ui.open("project-edit") },
    play: [[300, (k) => k.put(["api", "web", "mobile"], { voting: true })], [3400, (k) => k.say("web", "Je vote pour le code 409")], [5200, (k) => k.say("mobile", "Pareil, l'erreur est plus claire")], [7600, (k) => { k.put(["api", "web", "mobile"], { voting: false }); k.put("api", { status: "travail" }); k.office?.cheer("api"); }]] },
  { title: "Toi, tu décides", text: "Le produit, l'argent, la sécurité et les suppressions te reviennent. Ils viennent à ton bureau et attendent. L'ambre veut toujours dire : c'est à toi.", act: { label: "Voir ce qui m'attend", keys: "A", run: () => ui.tray(true) },
    play: [[300, (k) => { k.put("web", { waiting: true }); k.more({ pending: 1 }); }], [3600, (k) => k.say("web", "Quel texte sur le bouton ?")]] },
  { title: "Le relecteur passe derrière", text: "Un autre modèle relit chaque tâche finie et cherche ce qui casse, avant toi.", act: { label: "Choisir son modèle", run: () => ui.open("settings", "agents") },
    play: [[400, (k) => k.join({ id: "relecteur", name: "relecteur", hue: 190, role: "reviewer", status: "travail", reviewing: "api" })], [3800, (k) => k.say("relecteur", "Et si le billet est déjà remboursé ?")], [6000, (k) => { k.put("api", { status: "travail" }); k.say("api", "Bien vu, je corrige"); }]] },
  { title: "Mélange tes abonnements", text: "Claude pour api, Gemini pour web, ChatGPT pour mobile : chacun travaille avec celui que tu lui donnes. L'un atteint sa limite ? Tu passes sur un autre d'un clic.", act: { label: "Voir mes abonnements", run: () => ui.open("settings", "plans") },
    play: [[0, (k) => k.put(["api", "web", "mobile"], { status: "travail" })], [900, (k) => { k.put("api", { status: "libre" }); k.say("api", "Claude est à sa limite jusqu'à 15 h"); }], [3600, (k) => k.say("user", "Continue sur ChatGPT")], [5400, (k) => { k.put("api", { status: "travail", tool: "code" }); k.say("api", "Je reprends où j'en étais"); }]] },
  { title: "Au repos, ils ne coûtent rien", text: "Un agent endormi garde sa mémoire. Le prochain message le réveille.", act: { label: "Régler la mise en veille", run: () => ui.open("settings", "agents") },
    play: [[500, (k) => k.put(["api", "web", "mobile"], { status: "pause" })]] },
];

const SAVE: [string, string][] = [
  ["Écris directement à la bonne personne", "Le chef lit tout et répartit : utile à partir de trois agents, trop cher pour une petite demande."],
  ["Vide la mémoire entre deux sujets", "Un agent relit toute sa conversation à chaque étape. Repartir à neuf divise la note."],
  ["Une retouche dans un seul dossier ?", "Ta session Claude Code habituelle suffit."],
];

export function Guide() {
  const project = useStore((s) => s.project), look = useStore((s) => s.hub?.settings.me.look), [at, setAt] = useState({ i: 0, n: 0 }), done = useStore((s) => s.talk.list.some((m) => m.from === "user")), chapter = TOUR[at.i];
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
        <nav ref={steps} aria-label="Étapes de la visite" className="flex gap-1 [scrollbar-width:none] max-md:-mx-5 max-md:fade-x max-md:overflow-x-auto max-md:px-5 md:flex-col">
          {TOUR.map((c, i) => <button key={c.title} onClick={() => go(i)} aria-current={i === at.i ? "step" : undefined} className={cn("shrink-0 rounded-lg px-3 py-1.5 text-left text-[14px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground", i === at.i && "bg-mine font-medium text-foreground hover:bg-mine")}>{c.title}</button>)}
        </nav>
        <section key={at.i} aria-live="polite" className="arrive min-h-52">
          <h2 className="text-[28px] leading-tight font-semibold tracking-[-0.02em] text-balance">{chapter.title}</h2>
          <p className="mt-3 max-w-[46ch] text-[17px] leading-relaxed text-pretty">{chapter.text}</p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button onClick={() => (end ? ui.go("chat") : go(at.i + 1))}>{end ? "À toi de jouer" : "Suivant"}<ArrowRight /></Button>
            {chapter.act && <Button variant="outline" onClick={chapter.act.run}>{chapter.act.label}{chapter.act.keys && <Keys keys={chapter.act.keys} />}</Button>}
            <IconAction label="Rejouer la scène" onClick={() => go(at.i)}><RotateCcw /></IconAction>
          </div>
        </section>
      </div>
      <div className="mx-auto grid max-w-[980px] gap-10 px-5 pb-14 md:px-8">
        {!done && <section><NoClaude /><h2 className="mb-3 text-[18px] font-semibold">Pour démarrer</h2><Steps /></section>}
        <section><h2 className="mb-4 text-[18px] font-semibold">Dépenser moins</h2>
          <dl className="grid gap-x-10 gap-y-5 md:grid-cols-3">{SAVE.map(([t, d]) => <div key={t}><dt className="text-[15px] font-medium text-pretty">{t}</dt><dd className="mt-1 text-pretty text-muted-foreground">{d}</dd></div>)}</dl></section>
        <section className="grid items-start gap-x-10 gap-y-6 md:grid-cols-2">
          <div><h2 className="mb-1.5 text-[18px] font-semibold">Aller vite</h2><p className="text-pretty text-muted-foreground">Clic droit sur n'importe quoi pour agir dessus. <button className="font-medium text-primary hover:underline" onClick={() => ui.open("keys")}>Tous les raccourcis</button> s'affichent avec <Keys keys="?" />.</p></div>
          <div><h2 className="mb-1.5 text-[18px] font-semibold">Rester dans ton terminal</h2><p className="mb-2 text-pretty text-muted-foreground">Dans le dossier : la première l'ajoute à l'étage, la seconde y ouvre Claude Code, relié à l'équipe.</p>
            <div className="grid gap-1.5">{[`bridge join ${project ?? "mon-projet"}`, "bridge claude"].map((c) => <Code key={c} text={c} className="bg-accent" />)}</div></div>
        </section>
      </div>
    </div>
  );
}
