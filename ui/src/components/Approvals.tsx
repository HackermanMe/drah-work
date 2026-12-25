// Autorisations en attente, visibles sur toutes les vues et pour tous les projets : un agent bloqué coûte du temps.
import { useState } from "react";
import { cn } from "cn";
import { Check, ShieldQuestion, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { actions, useStore } from "@/lib/api";
import { ago, displayName, projectLabel } from "@/lib/util";
import { run } from "./shared";

export function Approvals() {
  const hub = useStore((s) => s.hub);
  const project = useStore((s) => s.project);
  const [busy, setBusy] = useState<string | null>(null);
  const list = hub?.approvals || [];
  if (!list.length) return null;
  const decide = async (id: string, allow: boolean) => { setBusy(id); await run(actions.approve(id, allow), allow ? "Autorisé." : "Refusé."); setBusy(null); };
  return (
    <section className="max-h-[40vh] shrink-0 divide-y divide-signal/20 overflow-y-auto border-b border-signal/30 bg-signal/10" aria-label="Autorisations en attente">
      {list.map((x) => {
        const p = hub?.agents.find((a) => a.name === x.agent)?.project;
        return (
          <div key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:px-6">
            <ShieldQuestion size={18} className="shrink-0 text-signal" />
            <div className="min-w-0 flex-1 basis-60">
              <p className="text-[13.5px]"><strong className="font-semibold">{displayName(x.agent)}</strong> demande l'autorisation{p && p !== project && <> dans <strong className="font-semibold">{projectLabel(p)}</strong></>} <span className="text-muted-foreground">{ago(x.ts)}</span></p>
              <details className="text-[12.5px]">
                <summary className="truncate font-mono">{x.summary}</summary>
                <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap rounded-md bg-background p-2 font-mono [overflow-wrap:anywhere]">{x.detail}</pre>
              </details>
            </div>
            <div className={cn("flex gap-1.5", busy === x.id && "pointer-events-none opacity-60")}>
              <Button size="sm" onClick={() => decide(x.id, true)}><Check />Autoriser</Button>
              <Button size="sm" variant="outline" onClick={() => decide(x.id, false)}><X />Refuser</Button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
