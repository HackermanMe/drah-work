// Faux relecteur : note ce qu'il a reçu et rend la prochaine réponse prévue par le test.
import fs from "node:fs";
let prompt = "";
process.stdin.on("data", (d) => (prompt += d));
process.stdin.on("end", () => {
  const out = process.env.BRIDGE_REVIEW_OUT, file = `${out}.reponses`;
  fs.appendFileSync(out, JSON.stringify({ args: process.argv.slice(2), prompt, cwd: process.cwd(), agent: process.env.BRIDGE_AGENT || null }) + "\n");
  const todo = JSON.parse(fs.readFileSync(file, "utf8")), next = todo.shift();
  fs.writeFileSync(file, JSON.stringify(todo));
  if (next === "lent") return setTimeout(() => {}, 60_000);
  if (next === "vide") { console.error("Limite d'utilisation atteinte"); return process.exit(1); }
  console.log(JSON.stringify({ type: "result", is_error: false, result: "ok", structured_output: next, total_cost_usd: 0.05 }));
});
