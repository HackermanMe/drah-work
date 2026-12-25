// Faux Claude Code qui écrit sous nos yeux : un commentaire, un message à un collègue, puis sa réponse, morceau par morceau.
import fs from "node:fs";
let buf = "", pace = 130;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const part = (event) => say({ type: "stream_event", event, parent_tool_use_id: null });
async function block(content_block, deltas) {
  part({ type: "content_block_start", index: 0, content_block });
  for (const d of deltas) { part({ type: "content_block_delta", index: 0, delta: d }); await pause(pace); }
  part({ type: "content_block_stop", index: 0 });
}
const text = (...t) => block({ type: "text", text: "" }, t.map((x) => ({ type: "text_delta", text: x })));
let queue = Promise.resolve();
async function turn(input) {
  if (process.env.FAKE_OUT) fs.appendFileSync(process.env.FAKE_OUT, JSON.stringify({ text: input }) + "\n");
  pace = /Montre-moi/.test(input) ? 400 : 130; // assez lent pour qu'une machine chargée voie chaque morceau
  if (/MERCI/.test(input)) return say({ type: "result", result: " 👍 ", total_cost_usd: 0 });
  await text("Je regarde", " le code");
  await block({ type: "tool_use", id: "t1", name: "mcp__bridge__bridge_send", input: {} }, ['{"to":"we', 'b","text":"Salut"}'].map((partial_json) => ({ type: "input_json_delta", partial_json })));
  say({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "Envoyé" }] }, parent_tool_use_id: null });
  await pause(pace);
  await text("Voilà ", "la réponse", " complète.");
  say({ type: "result", result: "Voilà la réponse complète.", total_cost_usd: 0 });
}
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) { const t = JSON.parse(buf.slice(0, i)).message?.content?.[0]?.text || ""; queue = queue.then(() => turn(t)); }
});
process.stdin.on("end", () => process.exit(0));
