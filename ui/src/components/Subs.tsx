// Les sous-agents qu'un agent a lancés : leur nom, ce qu'ils font, depuis quand.
import { useEffect, useState } from "react";
import type { Agent } from "@/lib/api";
import { hueOf, lasting, parseLook } from "@/lib/util";
import { person } from "@/office/people";
import { trn } from "@/lib/i18n";

const made = new Map<string, string>();
function miniUrl(a: Agent) {
  const hue = hueOf(a.name), key = `${a.name}|${hue}|${a.look}`;
  let url = made.get(key);
  if (!url) made.set(key, (url = person(a.name, hue, parseLook(a.look)).mini(false).toDataURL()));
  return url;
}

export function Subs({ a, max = 20, className }: { a: Agent; max?: number; className?: string }) {
  const list = a.subs ?? [], [now, setNow] = useState(Date.now());
  useEffect(() => { if (!list.length) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [!!list.length]); // eslint-disable-line react-hooks/exhaustive-deps -- une horloge, pas une par changement
  if (!list.length) return null;
  return (
    <section className={className}>
      <h3 className="mb-1 text-[13px] font-medium text-muted-foreground">{trn(list.length, "{0} sub-agent at work", "{0} sub-agents at work")}</h3>
      <ul className="grid gap-1">
        {list.slice(0, max).map((s) => (
          <li key={s.id} className="flex items-center gap-2.5 text-[13px]">
            <img src={miniUrl(a)} alt="" draggable={false} width={24} height={28} className="pixel shrink-0" />
            <span className="min-w-0 flex-1"><span className="block truncate font-medium first-letter:uppercase" title={s.name}>{s.name}</span>{s.now && <span className="block truncate text-[12px] text-muted-foreground" title={s.now}>{s.now}</span>}</span>
            <span className="shrink-0 text-[12px] text-muted-foreground tabular-nums">{lasting(Math.max(1000, now - s.since))}</span>
          </li>
        ))}
        {list.length > max && <li className="text-[12px] text-muted-foreground">{trn(list.length - max, "and {0} other", "and {0} others")}</li>}
      </ul>
    </section>
  );
}
