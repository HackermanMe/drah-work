// Décisions attendues : réponses proposées par l'agent, envoyées en un clic depuis la discussion ou n'importe quelle vue.
import { useState } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { actions, type Message } from "@/lib/api";
import { agentOf, displayName, timeOf } from "@/lib/util";
import { Markdown } from "./Markdown";
import { AgentAvatar, run } from "./shared";

export function Choices({ m, onOther }: { m: Message; onOther: () => void }) {
  const [sent, setSent] = useState<string | null>(null);
  const pick = async (label: string) => {
    setSent(label);
    if (!(await run(actions.send({ to: [m.from], text: label, reply_to: m.id, type: "answer" }), `Réponse envoyée à ${displayName(m.from)}.`))) setSent(null);
  };
  return (
    <div className="mt-2.5 flex flex-wrap items-stretch gap-2" role="group" aria-label="Réponses proposées">
      {m.options?.map((o) => (
        <Button key={o.label} size="sm" variant={o.recommended ? "default" : "outline"} disabled={!!sent} onClick={() => pick(o.label)}
          className={cn("h-auto min-h-8 max-w-full shrink flex-col items-start justify-center gap-0 whitespace-normal py-1.5 text-left leading-snug", !o.recommended && "bg-card")}>
          <span>{o.label}{o.recommended && <span className="ml-1.5 text-[12px] font-normal">(recommandé)</span>}</span>
          {o.detail && <span className={cn("text-[12px] font-normal", !o.recommended && "text-muted-foreground")}>{o.detail}</span>}
        </Button>
      ))}
      <Button size="sm" variant={m.options?.length ? "ghost" : "outline"} className={cn("h-auto min-h-8", !m.options?.length && "bg-card")} disabled={!!sent} onClick={onOther}>{m.options?.length ? "Autre réponse" : "Répondre"}</Button>
    </div>
  );
}

const names = new Set<string>();
export function QuestionsMenu({ questions, open, onOpenChange, onOther }: { questions: Message[]; open: boolean; onOpenChange: (v: boolean) => void; onOther: (m: Message) => void }) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger className="shrink-0 rounded-full bg-signal/15 px-2.5 py-0.5 text-[12.5px] font-medium text-signal hover:bg-signal/25">
        {questions.length} question{questions.length > 1 ? "s" : ""} pour toi
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={12} aria-label="Questions en attente" className="max-h-[min(560px,75dvh)] w-[min(440px,calc(100vw-24px))] divide-y overflow-y-auto p-0">
        {questions.map((m) => (
          <div key={m.id} className="flex gap-3 p-4">
            <AgentAvatar name={m.from} agent={agentOf(m.from)} size={28} />
            <div className="min-w-0 flex-1">
              <p className="mb-0.5"><span className="font-semibold">{displayName(m.from)}</span> <span className="text-[12px] text-muted-foreground">{timeOf(m.ts)}</span></p>
              <Markdown text={m.text} names={names} />
              <Choices m={m} onOther={() => { onOpenChange(false); onOther(m); }} />
            </div>
          </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}
