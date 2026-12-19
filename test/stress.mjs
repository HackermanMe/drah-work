// Stress Windows : plusieurs processus écrivent/lisent les mêmes fichiers en même temps (cause du crash EPERM).
import { fork } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
process.env.BRIDGE_NO_SCOPE = "1"; // ne pas toucher au ~/.claude.json réel
import path from "node:path";
import { fileURLToPath } from "node:url";

if (process.argv[2] === "child") {
  const store = await import("../src/store.js");
  const me = process.argv[3];
  const errs = [];
  const end = Date.now() + 4000;
  while (Date.now() < end) {
    try {
      store.upsertAgent(me, { cwd: path.join(os.tmpdir(), me), lastSeen: Date.now() });
      store.joinProject("p", path.join(os.tmpdir(), me));
      store.agents(); store.projects(); store.teammates(me);
      store.markRead(me, [Date.now()]);
    } catch (e) { errs.push(e.message); }
  }
  process.send(errs);
} else {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bridge-stress-"));
  const self = fileURLToPath(import.meta.url);
  const names = ["a", "b", "c", "d"];
  const results = await Promise.all(names.map((n) => new Promise((res) => {
    const c = fork(self, ["child", n], { env: { ...process.env, BRIDGE_DIR: dir } });
    c.on("message", res);
  })));
  const errors = results.flat();
  const members = JSON.parse(fs.readFileSync(path.join(dir, "projects.json"), "utf8")).p.members.length;
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`erreurs: ${errors.length}${errors.length ? " — " + [...new Set(errors)].slice(0, 3).join(" | ") : ""}`);
  if (errors.length) process.exit(1);
  console.log(`✓ stress OK (${members} membres conservés sur 4)`);
}
