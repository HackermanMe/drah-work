// Faux npm : « root -g » rend le dossier global du test ; « install -g drah-work@x » y pose cette version, abîmée si le test le demande.
import fs from "node:fs";
import path from "node:path";
const [cmd, , spec = ""] = process.argv.slice(2), root = process.env.FAKE_NPM_ROOT, pkg = path.join(root, "drah-work");
fs.appendFileSync(path.join(root, "npm.log"), `${process.argv.slice(2).join(" ")}\n`);
if (cmd === "root") console.log(root);
else {
  const version = spec.split("@").at(-1), broken = version === process.env.FAKE_NPM_BROKEN, f = path.join(pkg, "package.json");
  if (version === process.env.FAKE_NPM_ABSENT) { console.error("npm error 404"); process.exit(1); }
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, "utf8")), version }));
  fs.writeFileSync(path.join(pkg, "src", "daemon.js"), broken ? "process.exit(1);\n" : fs.readFileSync(path.join(pkg, "daemon.origine"), "utf8"));
}
