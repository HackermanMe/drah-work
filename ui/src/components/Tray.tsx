// « À toi » : tout ce qui attend une décision, à tous les étages. Toujours au même endroit, ambre quand il y a quelque chose.
import { Inbox } from "lucide-react";
import { cn } from "cn";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ui, useUi } from "@/lib/ui";
import { DueCard, useDues } from "./Cards";
import { tr, trn } from "@/lib/i18n";

export function Tray() {
  const open = useUi((u) => u.tray), dues = useDues(), n = dues.length;
  return (
    <Popover open={open} onOpenChange={ui.tray}>
      <PopoverTrigger asChild>
        <button aria-label={n ? trn(n, "{0} decision to make", "{0} decisions to make") : tr("Nothing is waiting for you")} title={n ? undefined : tr("What's waiting for you (A)")} className={cn("flex h-8 shrink-0 items-center gap-2 rounded-full text-[13.5px] font-semibold transition-colors", n ? "bg-signal pr-1.5 pl-3 text-signal-key hover:bg-signal/85" : "px-2 text-muted-foreground hover:bg-accent hover:text-foreground")}>
          {n ? <>{tr("Your turn")}<span className="grid h-5 min-w-5 place-items-center rounded-full bg-signal-key px-1.5 text-[12px] text-signal">{n}</span></> : <Inbox size={17} />}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" collisionPadding={12} className="flex max-h-[76dvh] w-[min(480px,calc(100vw-24px))] flex-col p-0">
        <h2 className="px-4 pt-3.5 pb-2.5 text-[15px] font-semibold">{n ? tr("They're waiting for you") : tr("Nothing is waiting for you")}</h2>
        {n ? <div className="grid min-h-0 gap-2 overflow-y-auto px-2.5 pb-2.5">{dues.map((d) => <DueCard key={d.key} d={d} onReply={() => ui.tray(false)} />)}</div>
          : <p className="px-4 pb-4 text-pretty text-muted-foreground">{tr("When an agent hesitates about the product, money or deleting something, its question lands here, with the answers as buttons.")}</p>}
      </PopoverContent>
    </Popover>
  );
}
