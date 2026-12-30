// Faux Claude Code interactif : un tour par ligne reçue, coût cumulé par session, sortie coupée au milieu d'un accent.
import fs from "node:fs";
const cost = `${process.env.FAKE_OUT}.cost`; // conservé d'une reprise à l'autre, comme le vrai
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => {
  buf += d;
  for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) {
    const said = JSON.parse(buf.slice(0, i));
    if (said.type !== "user") continue; // demande de service (liste des modèles, consommation) : pas un tour
    const text = said.message?.content?.[0]?.text || "";
    fs.appendFileSync(process.env.FAKE_OUT, JSON.stringify({ text }) + "\n");
    if (text.includes("PLANTE") && !fs.existsSync(`${process.env.FAKE_OUT}.crashed`)) { fs.writeFileSync(`${process.env.FAKE_OUT}.crashed`, ""); process.exit(3); }
    const total = Number(fs.existsSync(cost) ? fs.readFileSync(cost, "utf8") : 0) + 1;
    fs.writeFileSync(cost, String(total));
    const out = Buffer.from(JSON.stringify({ type: "result", result: "Terminé à l'été", total_cost_usd: total }) + "\n");
    const cut = out.indexOf(0xc3) + 1;
    process.stdout.write(out.subarray(0, cut));
    setTimeout(() => process.stdout.write(out.subarray(cut)), 60);
  }
});
process.stdin.on("end", () => setTimeout(() => process.exit(0), 1800)); // arrêt lent
