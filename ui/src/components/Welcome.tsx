// Discussion vide : ce qu'il reste à faire pour démarrer, puis des exemples prêts à envoyer. Les étapes se cochent d'après l'état réel.
import { cn } from "cn";
import { Check, TriangleAlert, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCrew, useStore, type Agent } from "@/lib/api";
import { displayName } from "@/lib/util";
import { ui } from "@/lib/ui";
import { Face } from "./Face";

export function NoClaude() {
  const missing = useStore((s) => !!s.hub && !s.hub.engines.some((e) => e.installed));
  if (!missing) return null;
  return <p role="alert" className="mb-5 flex gap-2.5 rounded-xl bg-signal-soft px-3.5 py-2.5 text-[13.5px] text-pretty text-signal-ink"><TriangleAlert size={17} className="mt-0.5 shrink-0" /><span>Il manque un outil pour faire travailler tes agents : Claude Code, Codex ou Antigravity. <button onClick={() => ui.open("settings", "plans")} className="font-medium underline underline-offset-2">Relier ton abonnement</button></span></p>;
}

export function Steps() {
  const project = useStore((s) => s.project), mates = useCrew().filter((a) => !a.lead).length, wrote = useStore((s) => s.talk.list.some((m) => m.from === "user"));
  const steps = [
    { done: !!project, title: "Ouvre un étage", text: "Un étage par projet. Ceux qui y travaillent partagent la même discussion.", action: "Ouvrir un étage", run: () => ui.open("project") },
    { done: mates > 0, title: "Installe un agent par dossier", text: "Le backend, le frontend, l'application : chacun le sien.", action: "Installer un agent", run: () => ui.open("launch") },
    { done: wrote, title: "Écris-leur", text: "Comme à des collègues. Ensuite, ils se parlent entre eux.", action: "Écrire", run: () => ui.write({}) },
  ], next = steps.findIndex((s) => !s.done);
  return (
    <ol className="grid gap-1">
      {steps.map((s, i) => (
        <li key={s.title} aria-current={i === next ? "step" : undefined} className={cn("flex flex-wrap items-center gap-x-3.5 gap-y-3 rounded-2xl px-4 py-3", i === next && "bg-card shadow-lift")}>
          <span className={cn("grid size-7 shrink-0 place-items-center self-start rounded-full text-[13px] font-semibold", s.done ? "bg-ok/14 text-ok" : i === next ? "bg-primary text-primary-foreground" : "bg-accent text-muted-foreground")}>{s.done ? <><Check size={15} /><span className="sr-only">Fait</span></> : i + 1}</span>
          <div className="min-w-0 flex-1 basis-52"><h3 className={cn("text-[15px] font-medium", s.done && "text-muted-foreground")}>{s.title}</h3>{!s.done && <p className="text-pretty text-muted-foreground">{s.text}</p>}</div>
          {i === next && <Button onClick={s.run}>{s.action}</Button>}
        </li>
      ))}
    </ol>
  );
}

// Le côté serveur d'abord : c'est lui qui écrit l'accord dans les exemples.
const server = (n: string) => (/(^|[-_])(api|back|backend|server|serveur|service)([-_]|$)/.test(n) ? 0 : 1);
function samples(crew: Agent[]) {
  const [a, b] = [...crew].sort((x, y) => server(x.name) - server(y.name)).map((x) => `@${x.name}`);
  return b ? [
    { title: "Une fonctionnalité à deux", text: `On ajoute : décris la fonctionnalité.\n${a} fais la partie serveur et écris le contrat dans un accord.\n${b} fais l'écran : demande le contrat à ${a} et renvoie-lui directement les erreurs.`, select: "décris la fonctionnalité" },
    { title: "Un bug entre deux dossiers", text: `Bug : décris ce qui se passe.\n${b} montre la requête que tu envoies, ${a} ce que tu reçois. Trouvez la cause ensemble et corrigez du bon côté.`, select: "décris ce qui se passe" },
    { title: "Un choix technique", text: `${a} ${b} on hésite entre : première solution ou deuxième solution. Votez, puis appliquez.`, select: "première solution ou deuxième solution" },
  ] : [
    { title: "Faire connaissance", text: `${a} explique en cinq lignes ce que fait ce dossier, et ce qui y est fragile.` },
    { title: "Corriger un bug", text: `${a} corrige ce bug : décris ce qui se passe. Écris d'abord un test qui le montre.`, select: "décris ce qui se passe" },
    { title: "Préparer une fonctionnalité", text: `${a} propose un plan pour : décris la fonctionnalité. Ne code rien avant mon accord.`, select: "décris la fonctionnalité" },
  ];
}

export function Welcome() {
  const ready = useStore((s) => !!s.hub), crew = useCrew().filter((a) => !a.lead);
  if (!ready) return null;
  if (!crew.length) return (
    <div className="m-auto w-full max-w-[640px] px-4 py-10">
      <NoClaude />
      <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.02em] text-balance">Fini le copier-coller entre tes sessions</h2>
      <p className="mt-2 mb-6 max-w-[54ch] text-[15px] text-pretty text-muted-foreground">Tes agents travaillent au même étage : ils se posent leurs questions, se mettent d'accord et te demandent ce qui compte.</p>
      <Steps />
      <p className="mt-5 px-4 text-muted-foreground">Envie de voir avant ? <button onClick={() => ui.go("guide")} className="font-medium text-primary hover:underline">La visite guidée</button> ne consomme rien.</p>
    </div>
  );
  return (
    <div className="m-auto w-full max-w-[640px] px-4 py-10">
      <NoClaude />
      <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.02em] text-balance">Par quoi on commence ?</h2>
      <p className="mt-2 mb-5 text-[15px] text-muted-foreground">Choisis un exemple, complète-le, envoie.</p>
      <ul className="grid gap-3">
        {samples(crew).map((s) => (
          <li key={s.title} className="flex justify-end gap-2.5">
            <button onClick={() => ui.write({ text: s.text, select: s.select })} className="max-w-[540px] rounded-[14px] rounded-br-[4px] bg-mine px-3.5 py-2.5 text-left shadow-lift transition-[translate,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_6px_16px_-6px_oklch(0.3_0.08_var(--h)/0.35)]">
              <span className="font-semibold">{s.title}</span>
              <span className="mt-0.5 block text-[13.5px] whitespace-pre-line text-foreground/80">{s.select ? s.text.split(s.select).map((x, i) => <span key={i}>{i > 0 && <mark className="rounded bg-card/80 px-1 text-foreground">{s.select}</mark>}{x}</span>) : s.text}</span>
            </button>
            <Face name="user" size={34} className="self-end" />
          </li>
        ))}
      </ul>
      {crew.length === 1 && <p className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-pretty text-muted-foreground"><span className="min-w-0 flex-1 basis-60">{displayName(crew[0].name)} est seul. Installe l'agent d'un deuxième dossier et ils avanceront ensemble.</span><Button size="sm" variant="outline" onClick={() => ui.open("launch")}><UserPlus />En installer un autre</Button></p>}
    </div>
  );
}
