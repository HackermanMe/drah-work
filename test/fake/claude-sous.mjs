// Faux Claude Code qui lance des sous-agents, avec les événements du vrai (relevés sur la version 2 le 31/12/2026).
// [deux] : deux en arrière-plan, puis il reprend et conclut. [muet] : il ne reprend pas. [long] : ne finit que si on l'arrête. [avant] : au premier plan.
import fs from "node:fs";
import readline from "node:readline";
const say = (o) => process.stdout.write(`${JSON.stringify(o)}\n`), pause = (ms) => new Promise((r) => setTimeout(r, ms));
const says = (content, parent = null) => say({ type: "assistant", parent_tool_use_id: parent, message: { content: [content] } });
const result = (text) => say({ type: "result", subtype: "success", is_error: false, result: text, total_cost_usd: 0 });
const on = new Set(), list = () => say({ type: "system", subtype: "background_tasks_changed", tasks: [...on].map((task_id) => ({ task_id, task_type: "local_agent" })) });
const spawn = (id, description, back = true) => {
  says({ type: "tool_use", id, name: "Agent", input: { description, prompt: "…" } });
  if (!back) return;
  on.add(`k-${id}`); list();
  say({ type: "system", subtype: "task_started", task_id: `k-${id}`, tool_use_id: id, description, is_backgrounded: true });
  say({ type: "user", parent_tool_use_id: null, message: { content: [{ type: "tool_result", tool_use_id: id, content: "Async agent launched successfully." }] } });
};
const works = (id, file) => says({ type: "tool_use", id: `${id}-r`, name: "Read", input: { file_path: file } }, id);
const ends = (id, status = "completed") => { if (!on.delete(`k-${id}`)) return; say({ type: "system", subtype: "task_notification", task_id: `k-${id}`, tool_use_id: id, status }); list(); };
async function turn(text) {
  const s = `s${Date.now()}`;
  if (text.includes("[avant]")) {
    spawn(s, "Relire", false); works(s, "/x/a.txt"); await pause(300);
    say({ type: "user", parent_tool_use_id: null, message: { content: [{ type: "tool_result", tool_use_id: s, content: "lu" }] } });
    await pause(200);
    return result("Relu.");
  }
  if (!/\[(deux|muet|long)\]/.test(text)) return result("Reçu.");
  spawn(`${s}a`, "Explorer le dépôt"); spawn(`${s}b`, "Écrire les tests");
  works(`${s}a`, "/x/panier.ts");
  result("Je les ai lancés.");
  result("Je les ai lancés."); // le vrai le répète
  if (text.includes("[long]")) return;
  await pause(1500); ends(`${s}a`); await pause(1500); works(`${s}b`, "/x/tests.ts"); await pause(500); // chaque étape assez longue pour être vue sur un ordinateur chargé
  ends(`${s}b`);
  if (text.includes("[muet]")) return;
  await pause(150);
  says({ type: "text", text: "Tout est là." });
  result("Les deux ont fini : 12 tests ajoutés.");
}
readline.createInterface({ input: process.stdin }).on("line", (l) => {
  const e = JSON.parse(l);
  fs.appendFileSync(process.env.FAKE_OUT, `${l}\n`);
  if (e.request?.subtype === "stop_task") ends(e.request.task_id.slice(2), "stopped");
  if (e.type === "user") void turn(e.message.content[0].text);
}).on("close", () => process.exit(0));
