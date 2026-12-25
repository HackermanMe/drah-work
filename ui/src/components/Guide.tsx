// Guide de démarrage : trois étapes cochées selon l'état réel, puis l'essentiel à savoir. Affiché à l'arrivée et depuis « Guide ».
import { cn } from "cn";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useStore } from "@/lib/api";
import { displayName } from "@/lib/util";
import { copy } from "./shared";

export interface Prefill { text: string; select: string; nonce: number }
interface Actions { onProject: () => void; onLaunch: () => void; onPrompt: (p: Prefill) => void }

const TIPS: [string, string][] = [
  ["Les agents se parlent sans toi", "Questions, contrats d'API et erreurs passent directement de l'un à l'autre. Tu lis tout dans la discussion."],
  ["Le chef d'équipe est facultatif", "Avec un ou deux agents, écris-leur directement. «\u00a0Soumettre un problème\u00a0» fait appel au chef : utile à partir de trois, mais plus cher."],
  ["Relis avant d'accepter", "Une tâche «\u00a0À relire\u00a0» montre ce qui a changé. Le relecteur y cherche les erreurs et compare le code au contrat ; tu acceptes, ou tu renvoies avec tes remarques."],
  ["Une conversation par fonctionnalité", "Garde l'agent en mémoire pendant les allers-retours, puis clique «\u00a0Vider\u00a0» dans son panneau avant un sujet sans rapport : chaque appel coûtera moins."],
  ["Un petit changement dans un seul dossier ?", "Ta session Claude Code habituelle suffit et coûte moins cher."],
];

export function Guide({ onProject, onLaunch, onPrompt }: Actions) {
  const hub = useStore((s) => s.hub);
  const project = useStore((s) => s.project);
  const started = useStore((s) => s.messages.some((m) => m.from === "user"));
  // Le côté serveur d'abord : c'est lui qui écrit le contrat dans l'exemple.
  const server = (n: string) => (/(^|[-_])(api|back|backend|server|serveur|service)([-_]|$)/.test(n) ? 0 : 1);
  const crew = (hub?.agents || []).filter((a) => project && a.project === project && !a.lead).sort((a, b) => server(a.name) - server(b.name));
  const example = () => {
    const [a, b] = crew.map((x) => x.name), select = b ? "décris la fonctionnalité" : "Explique en cinq lignes ce que fait ce dossier.";
    onPrompt({ nonce: Date.now(), select, text: b ? `On ajoute : ${select}.\n@${a} fais la partie serveur et écris le contrat dans une note.\n@${b} fais l'écran : demande le contrat à @${a} et renvoie-lui directement les erreurs.` : `@${a} ${select}` });
  };
  const steps = [
    { done: !!project, title: "Crée un projet", text: "Il réunit les dossiers qui travaillent ensemble, par exemple ton backend et ton frontend.", action: "Créer un projet", run: onProject, ready: true },
    { done: crew.length > 1, title: "Lance un agent par dossier", text: crew.length === 1 ? `${displayName(crew[0].name)} est là. Ajoute l'autre dossier pour qu'ils travaillent ensemble.` : "Chaque agent est un Claude Code qui travaille dans son dossier, avec son CLAUDE.md.", action: crew.length ? "Lancer le suivant" : "Lancer un agent", run: onLaunch, ready: !!project },
    { done: started, title: "Donne le premier travail", text: crew.length > 1 ? "L'exemple répartit une fonctionnalité entre tes deux agents. Il se place dans le champ de message, rien n'est envoyé." : "Mentionne un agent avec @ et écris comme dans ton terminal.", action: "Utiliser l'exemple", run: example, ready: crew.length > 0 },
  ];
  const next = steps.findIndex((s) => !s.done && s.ready);
  const missing = hub?.engines.find((e) => e.id === "claude")?.installed === false;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-7">
      {missing && <p role="alert" className="rounded-lg bg-signal/10 px-3.5 py-2.5 text-[13.5px]">Claude Code est introuvable sur cette machine. Installe-le, connecte-toi avec <code className="font-mono">claude</code>, puis relance <code className="font-mono">bridge</code>.</p>}
      <ol className="divide-y rounded-lg border bg-card">
        {steps.map((s, i) => (
          <li key={s.title} className="flex flex-wrap items-center gap-x-3 gap-y-2.5 px-4 py-3.5" aria-current={i === next ? "step" : undefined}>
            <span className={cn("flex size-6 shrink-0 items-center justify-center self-start rounded-full text-[12.5px] font-medium", s.done ? "bg-ok/12 text-ok" : i === next ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
              {s.done ? <><Check size={14} /><span className="sr-only">Fait</span></> : i + 1}
            </span>
            <div className="min-w-0 flex-1 basis-52"><h3 className={cn("font-medium", s.done && "text-muted-foreground")}>{s.title}</h3>{!s.done && <p className="text-[13px] text-muted-foreground">{s.text}</p>}</div>
            {!s.done && <Button size="sm" variant={i === next ? "default" : "outline"} disabled={!s.ready} onClick={s.run}>{s.action}</Button>}
          </li>
        ))}
      </ol>
      <section>
        <h3 className="mb-3 text-[15px] font-semibold">Bon à savoir</h3>
        <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">{TIPS.map(([t, d]) => <div key={t}><dt className="font-medium">{t}</dt><dd className="mt-0.5 text-pretty text-[13px] text-muted-foreground">{d}</dd></div>)}</dl>
      </section>
      <section className="text-[13px] text-muted-foreground">
        <p>Tu préfères ton terminal ? Dans le dossier, cette commande ouvre Claude Code relié à l'équipe :</p>
        <div className="mt-2 flex items-center gap-2 rounded-md bg-muted py-1 pl-3 pr-1"><code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-[12.5px] text-foreground">bridge join {project ?? "mon-projet"} && bridge claude</code>
          <Button size="icon-sm" variant="ghost" aria-label="Copier la commande" onClick={() => copy(`bridge join ${project ?? "mon-projet"} && bridge claude`, "Commande copiée.")}><Copy /></Button></div>
      </section>
    </div>
  );
}

export const Welcome = (p: Actions) => (
  <div className="min-h-0 flex-1 overflow-y-auto px-4 py-8 sm:px-6 sm:py-12">
    <div className="mx-auto max-w-[680px]">
      <h2 className="text-balance text-[22px] font-semibold tracking-tight">Fini le copier-coller entre tes sessions</h2>
      <p className="mb-6 mt-1.5 max-w-[58ch] text-pretty text-muted-foreground">Un agent par dossier, dans la même discussion. Le frontend interroge le backend et lui renvoie ses erreurs lui-même.</p>
      <Guide {...p} />
    </div>
  </div>
);

export const GuideDialog = ({ open, onClose, ...p }: Actions & { open: boolean; onClose: () => void }) => (
  <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>Guide</DialogTitle><DialogDescription>De zéro à deux agents qui se répondent, en trois étapes.</DialogDescription></DialogHeader>
      <Guide {...p} />
    </DialogContent>
  </Dialog>
);
