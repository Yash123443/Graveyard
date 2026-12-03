import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { openDatabase } from "../db.js";

if (isMainThread) {
  it("allows concurrent first starts on the same new database", async () => {
    const directory = mkdtempSync(join(tmpdir(), "graveyard-db-startup-"));
    const workers: Worker[] = [];
    try {
      for (let i = 0; i < 4; i++) {
        workers.push(new Worker(new URL(import.meta.url), { workerData: join(directory, "jobs.sqlite") }));
      }
      await Promise.all(workers.map(worker => once(worker, "message")));
      const exits = Promise.all(workers.map(worker => once(worker, "exit")));
      for (const worker of workers) worker.postMessage("start");
      for (const [code] of await exits) assert.equal(code, 0);
    } finally {
      await Promise.all(workers.map(worker => worker.terminate()));
      rmSync(directory, { recursive: true, force: true });
    }
  });
} else {
  parentPort!.once("message", () => openDatabase(workerData as string).close());
  parentPort!.postMessage("ready");
}
