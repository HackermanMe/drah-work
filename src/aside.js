// Travail long (git) fait dans un fil à part : pendant ce temps, le moteur continue de répondre et de pousser les messages.
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

export const aside = (file, name, ...args) => new Promise((ok, ko) => {
  new Worker(new URL(import.meta.url), { workerData: { file, name, args } }).once("message", ok).once("error", ko);
});
if (!isMainThread && workerData?.name) parentPort.postMessage((await import(workerData.file))[workerData.name](...workerData.args));
