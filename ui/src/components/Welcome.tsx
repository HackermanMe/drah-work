// Discussion vide : ce qu'il reste à faire pour démarrer, puis des exemples prêts à envoyer. Les étapes se cochent d'après l'état réel.
import { cn } from "cn";
import { Check, TriangleAlert, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCrew, useStore, type Agent } from "@/lib/api";
import { displayName, tagOf } from "@/lib/util";
import { ui } from "@/lib/ui";
import { Face } from "./Face";
import { tr, trx } from "@/lib/i18n";

export function NoTool() {
  const missing = useStore((s) => !!s.hub && !s.hub.engines.some((e) => e.installed));
  if (!missing) return null;
  return <p role="alert" className="mb-5 flex gap-2.5 rounded-xl bg-signal-soft px-3.5 py-2.5 text-[13.5px] text-pretty text-signal-ink"><TriangleAlert size={17} className="mt-0.5 shrink-0" /><span>{tr("No coding agent was found on this computer. Claude Code, Codex, Antigravity, Copilot, Cursor, OpenCode… one is enough.")} <button onClick={() => ui.open("settings", "plans")} className="font-medium underline underline-offset-2">{tr("Add yours")}</button></span></p>;
}

export function Steps() {
  const project = useStore((s) => s.project), mates = useCrew().filter((a) => !a.lead).length, wrote = useStore((s) => s.talk.list.some((m) => m.from === "user"));
  const steps = [
    { done: !!project, title: tr("Open a floor"), text: tr("One floor per project. Everyone who works there shares the same chat."), action: tr("Open one"), run: () => ui.open("project") },
    { done: mates > 0, title: tr("Set up one agent per folder"), text: tr("The backend, the frontend, the app: one each."), action: tr("Set up an agent"), run: () => ui.open("launch") },
    { done: wrote, title: tr("Write to them"), text: tr("Like you would to colleagues. After that, they talk to each other."), action: tr("Write"), run: () => ui.write({}) },
  ], next = steps.findIndex((s) => !s.done);
  return (
    <ol className="grid gap-1">
      {steps.map((s, i) => (
        <li key={s.title} aria-current={i === next ? "step" : undefined} className={cn("flex flex-wrap items-center gap-x-3.5 gap-y-3 rounded-2xl px-4 py-3", i === next && "bg-card shadow-lift")}>
          <span className={cn("grid size-7 shrink-0 place-items-center self-start rounded-full text-[13px] font-semibold", s.done ? "bg-ok/14 text-ok" : i === next ? "bg-primary text-primary-foreground" : "bg-accent text-muted-foreground")}>{s.done ? <><Check size={15} /><span className="sr-only">{tr("Completed")}</span></> : i + 1}</span>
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
  const [a, b] = [...crew].sort((x, y) => server(x.name) - server(y.name)).map((x) => `@${tagOf(x.name)}`);
  return b ? [
    { title: tr("One feature, two agents"), text: tr("We're adding: describe the feature.\n{0} build the server side and write the contract.\n{1} build the screen: ask {2} for the contract and send errors straight back to it.", a, b, a), select: tr("describe the feature") },
    { title: tr("A bug between two folders"), text: tr("Bug: describe what happens.\n{0} show the request you send, {1} what you receive. Find the cause together and fix it on the right side.", b, a), select: tr("describe what happens") },
    { title: tr("A technical choice"), text: tr("{0} {1} we're torn between: first solution or second solution. Vote, then apply it.", a, b), select: tr("first solution or second solution") },
  ] : [
    { title: tr("Get acquainted"), text: tr("{0} explain in five lines what this folder does, and what is fragile in it.", a) },
    { title: tr("Fix a bug"), text: tr("{0} fix this bug: describe what happens. First write a test that shows it.", a), select: tr("describe what happens") },
    { title: tr("Prepare a feature"), text: tr("{0} suggest a plan for: describe the feature. Don't code anything before I agree.", a), select: tr("describe the feature") },
  ];
}

export function Welcome() {
  const ready = useStore((s) => !!s.hub), crew = useCrew().filter((a) => !a.lead);
  if (!ready) return null;
  if (!crew.length) return (
    <div className="m-auto w-full max-w-[640px] px-4 py-10">
      <NoTool />
      <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.02em] text-balance">{tr("No more copy-pasting between your sessions")}</h2>
      <p className="mt-2 mb-6 max-w-[54ch] text-[15px] text-pretty text-muted-foreground">{tr("Your agents work on the same floor: they ask each other their questions, agree on things, and ask you what matters.")}</p>
      <Steps />
      <p className="mt-5 px-4 text-muted-foreground">{trx("Want to look around first? {0} costs nothing.", <button onClick={() => ui.go("guide")} className="font-medium text-primary hover:underline">{tr("The guided tour")}</button>)}</p>
    </div>
  );
  return (
    <div className="m-auto w-full max-w-[640px] px-4 py-10">
      <NoTool />
      <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.02em] text-balance">{tr("Where do we start?")}</h2>
      <p className="mt-2 mb-5 text-[15px] text-muted-foreground">{tr("Pick an example, fill it in, send.")}</p>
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
      {crew.length === 1 && <p className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-pretty text-muted-foreground"><span className="min-w-0 flex-1 basis-60">{tr("{0} is alone. Set up the agent of a second folder and they'll move forward together.", displayName(crew[0].name))}</span><Button size="sm" variant="outline" onClick={() => ui.open("launch")}><UserPlus />{tr("Set up another one")}</Button></p>}
    </div>
  );
}
