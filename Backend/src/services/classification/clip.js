import { Worker } from "node:worker_threads";

const modelStartupMs = 180_000;
const inferenceMs = 10_000;

function responseFrom(worker, timeoutMs, request) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(new Error("Image classification timed out.")), timeoutMs);
    function finish(error, response) {
      clearTimeout(timer);
      worker.off("message", message);
      worker.off("error", finish);
      worker.off("exit", exited);
      if (error) reject(error);
      else resolve(response);
    }
    const message = (response) => finish(null, response);
    const exited = () => finish(new Error("The classifier stopped."));
    worker.once("message", message);
    worker.once("error", finish);
    worker.once("exit", exited);
    if (request) {
      try {
        worker.postMessage(request);
      } catch (error) {
        finish(error);
      }
    }
  });
}

export function createClipClassifier({ cacheDirectory, offline = false } = {}) {
  let worker;
  let startup;

  async function close() {
    const current = worker;
    worker = undefined;
    startup = undefined;
    if (current) await current.terminate();
  }

  async function prepare() {
    if (!startup) {
      const current = new Worker(new URL("./clip-thread.js", import.meta.url), { workerData: { cacheDirectory, offline } });
      worker = current;
      current.on("error", () => { /* Pending requests handle this event. */ });
      current.once("exit", () => {
        if (worker === current) {
          worker = undefined;
          startup = undefined;
        }
      });
      startup = responseFrom(current, modelStartupMs).catch(async (error) => {
        if (worker === current) await close();
        throw error;
      });
    }
    await startup;
  }

  async function classify(photos, labels) {
    await prepare();
    const current = worker;
    try {
      const { prediction } = await responseFrom(current, inferenceMs, { photos, labels });
      if (prediction) return prediction;
      throw new Error("Image classification failed.");
    } catch (error) {
      if (worker === current) await close();
      throw error;
    }
  }

  return { prepare, classify, close };
}
