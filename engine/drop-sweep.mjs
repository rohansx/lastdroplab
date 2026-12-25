// Drops a ball into every bowl, many times each, with the same engine the website runs. Prints one JSON line per run.
// node --experimental-strip-types engine/drop-sweep.mjs > runs.jsonl
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { drop } from "../apps/web/features/lab3d/water.ts";

if (isMainThread) {
  const jobs = [];
  for (const cell of [4, 5, 6]) for (const size of [16, 20]) for (const aim of [0, 4, 8, 12, 16])
    for (const deep of [30, 50, 70, 90, 110, 130]) for (const floor of [40, 70, 100, 130, 160]) jobs.push({ cell, size, aim, deep, floor });
  for (let i = 0; i < availableParallelism(); i++) {
    const w = new Worker(new URL(import.meta.url));
    const next = () => { const job = jobs.pop(); if (job) w.postMessage(job); else w.terminate(); };
    w.on("message", (done) => { console.log(JSON.stringify(done)); next(); });
    next();
  }
} else {
  parentPort.on("message", (j) => {
    const { value } = drop(j.deep / 1000, j.floor / 1000, j.aim / 1000, j.cell / 1000, j.size / 1000);
    parentPort.postMessage({ ...j, mm: Math.round(value * 10) / 10 });
  });
}
