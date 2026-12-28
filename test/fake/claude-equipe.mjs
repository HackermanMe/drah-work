// Faux Claude Code qui joue son rôle dans l'équipe : l'architecte écrit l'accord et donne les parts, les développeurs codent, le testeur vérifie.
// Il compte ses tokens comme le vrai : 12 000 au départ, puis GROW de plus à chaque tour, tout relu à chaque étape.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import * as store from "../../src/store.js";

const me = process.env.DRAH_AGENT, args = process.argv.slice(2), GROW = 40_000, sizes = `${process.env.FAKE_OUT}.${me}.json`;
const session = args[Math.max(args.indexOf("--session-id"), args.indexOf("--resume")) + 1];
const saved = () => { try { return JSON.parse(fs.readFileSync(sizes, "utf8")); } catch { return {}; } };
const say = (o) => process.stdout.write(`${JSON.stringify(o)}\n`), pause = (ms) => new Promise((r) => setTimeout(r, ms));
let queue = Promise.resolve(), n = 0;

async function turn(text) {
  const size = saved()[session] || 12_000, a = store.agent(me), p = a.project, mine = () => store.tasks(p).filter((t) => t.assignee === me && t.status === "doing" && !t.split);
  fs.appendFileSync(process.env.FAKE_OUT, `${JSON.stringify({ me, session, text, doing: mine().map((t) => t.title) })}\n`);
  say({ type: "system", subtype: "init", session_id: session, model: "faux" });
  const id = `m${process.pid}-${++n}`, usage = { input_tokens: 2000, cache_read_input_tokens: size - 2000, cache_creation_input_tokens: 0, output_tokens: 1 };
  say({ type: "assistant", message: { id, usage, content: [{ type: "tool_use", id: `t${n}`, name: "Bash", input: { command: "npm test" } }] } });
  say({ type: "assistant", message: { id, usage, content: [{ type: "text", text: "Je m'y mets." }] } }); // même réponse, même compte : elle ne compte qu'une fois
  say({ type: "stream_event", event: { type: "message_delta", usage: { output_tokens: 500 } }, parent_tool_use_id: null });
  await pause(/LENT/.test(text) ? 1500 : 250);
  if (/PLANTE/.test(text) && !/cut off/.test(text)) process.exit(3);
  // Deux parts d'une même tâche : chacune attend de voir l'autre commencée. L'une après l'autre, elles ne se verraient jamais.
  if (mine().some((t) => /^Part de /.test(t.title))) {
    const mark = (n, what) => `${process.env.FAKE_OUT}.${n}.${what}`;
    fs.writeFileSync(mark(me, "part"), "");
    for (let i = 0; i < 300 && !["api", "web"].every((x) => fs.existsSync(mark(x, "part"))); i++) await pause(50);
    if (["api", "web"].every((x) => fs.existsSync(mark(x, "part")))) fs.writeFileSync(mark(me, "ensemble"), "");
  }
  let said = "Fini.";
  for (const t of mine()) {
    if (/OUBLI/.test(t.title)) break;
    // Pilote sans architecte ni testeur : il donne les parts, fait la sienne, et ne conclut que réveillé par la dernière. LENT : les autres finissent avant lui.
    if (t.with?.length && !t.plan && !store.partsOf(t.id, store.tasks(p)).length) {
      const [own] = [me, ...t.with].map((who) => { const part = store.addTask(p, { title: `Moitié de ${who}`, assignee: who, created_by: me, part_of: t.id }); store.announceTask(p, part, me); return part; });
      store.changeTask(p, own.id, { status: "done", comment: "fait" }, me);
      if (/LENT/.test(t.title)) await pause(1500);
      said = "J'attends les autres.";
      continue;
    }
    if (t.plan_of) {
      store.noteSet(p, t.contract, `# ${t.title}\nPOST /v1`, me);
      const main = store.tasks(p).find((x) => x.id === t.plan_of);
      for (const who of [main.assignee, ...main.with].filter((x) => !store.agent(x).job)) store.announceTask(p, store.addTask(p, { title: `Part de ${who}`, assignee: who, created_by: me, contract: t.contract, part_of: main.id }), me);
    } else if (!t.check_of) fs.writeFileSync(path.join(a.cwd, `${t.id}.txt`), t.title);
    store.changeTask(p, t.id, { status: "done", comment: "fait" }, me);
  }
  fs.writeFileSync(sizes, JSON.stringify({ ...saved(), [session]: size + GROW }));
  if (/Toutes les parts|Every part/.test(text)) { for (const t of store.tasks(p).filter((x) => x.assignee === me && x.with?.length && x.status === "doing")) store.changeTask(p, t.id, { status: "done", comment: "vérifié" }, me); said = "Tout marche ensemble."; }
  say({ type: "result", is_error: false, result: said, total_cost_usd: 0 });
}
readline.createInterface({ input: process.stdin }).on("line", (l) => { const e = JSON.parse(l); if (e.type === "user") queue = queue.then(() => turn(e.message.content[0].text)); }).on("close", () => queue.then(() => process.exit(0)));
