// Moteur Drah Work : un seul processus par machine qui sert l'interface, héberge les agents et relie Telegram.
import fs from "node:fs";
import path from "node:path";
import * as store from "./store.js";
import * as runtime from "./runtime.js";
import { startHub, HUB_URL } from "./hub.js";
import { startTelegram } from "./telegram.js";
import * as peers from "./peers.js";
import * as approvals from "./approvals.js";
import * as review from "./review.js";
import * as votes from "./votes.js";
import * as later from "./later.js";
import * as life from "./life.js";
import * as update from "./update.js";
import { changes } from "./watch.js";

const log = (...a) => console.log(new Date().toISOString(), ...a);
process.on("uncaughtException", (e) => log("[uncaught]", e?.stack || e));
process.on("unhandledRejection", (e) => log("[rejection]", e?.stack || e));

try {
  await startHub();
} catch (e) {
  log(e.code === "EADDRINUSE" ? "An engine is already running." : `Could not start: ${e.message}`);
  process.exit(e.code === "EADDRINUSE" ? 0 : 1);
}

// Les agents hébergés étaient forcément arrêtés avec l'ancien moteur : on remet leur état au propre.
for (const a of store.agents().filter((x) => x.hosted)) store.upsertAgent(a.name, { runState: "stopped", now: "" });
fs.writeFileSync(path.join(store.DIR, "daemon.pid"), String(process.pid));
runtime.startDelivery();
review.start();
life.start();
update.start();
approvals.start();
peers.start();
changes.on("change", () => { try { votes.tick(); later.tick(); } catch (e) { log("[votes]", e.message); } });
if (!process.env.DRAH_NO_TELEGRAM) startTelegram();
log(`Drah Work ready on ${HUB_URL}`);

const shutdown = () => { runtime.stopAll(); review.stopAll(); setTimeout(() => process.exit(0), 1500); };
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
