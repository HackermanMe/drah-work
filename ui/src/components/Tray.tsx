// « À toi » : tout ce qui attend une décision, à tous les étages. Toujours au même endroit, ambre quand il y a quelque chose.
import { Inbox } from "lucide-react";
import { cn } from "cn";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { plural } from "@/lib/util";
import { ui, useUi } from "@/lib/ui";
import { DueCard, useDues } from "./Cards";

export function Tray() {
  const open = useUi((u) => u.tray), dues = useDues(), n = dues.length;
  return (
    <Popover open={open} onOpenChange={ui.tray}>
      <PopoverTrigger asChild>
        <button aria-label={n ? `${plural(n, "décision")} à prendre` : "Rien ne t'attend"} title={n ? undefined : "Ce qui t'attend (A)"} className={cn("flex h-8 shrink-0 items-center gap-2 rounded-full text-[13.5px] font-semibold transition-colors", n ? "bg-signal pr-1.5 pl-3 text-signal-key hover:bg-signal/85" : "px-2 text-muted-foreground hover:bg-accent hover:text-foreground")}>
          {n ? <>À toi<span className="grid h-5 min-w-5 place-items-center rounded-full bg-signal-key px-1.5 text-[12px] text-signal">{n}</span></> : <Inbox size={17} />}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={12} className="flex max-h-[76dvh] w-[min(480px,calc(100vw-24px))] flex-col p-0">
        <h2 className="px-4 pt-3.5 pb-2.5 text-[15px] font-semibold">{n ? "Ils t'attendent" : "Rien ne t'attend"}</h2>
        {n ? <div className="grid min-h-0 gap-2 overflow-y-auto px-2.5 pb-2.5">{dues.map((d) => <DueCard key={d.key} d={d} onReply={() => ui.tray(false)} />)}</div>
          : <p className="px-4 pb-4 text-pretty text-muted-foreground">Quand un agent hésite sur le produit, l'argent ou une suppression, sa question arrive ici, avec les réponses en boutons.</p>}
      </PopoverContent>
    </Popover>
  );
}
