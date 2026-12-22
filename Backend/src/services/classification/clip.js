import { fork } from "node:child_process";

const modelStartupMs = 180_000;
const inferenceMs = 35_000;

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
        worker.send(request);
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
    if (current && current.exitCode === null && current.signalCode === null) {
      await new Promise((resolve) => {
        current.once("exit", resolve);
        current.kill();
      });
    }
  }

  async function prepare() {
    if (!startup) {
      // Native ONNX bindings cannot reliably reload in a replacement worker thread.
      // A short-lived child returns all native allocations to the OS on idle.
      const current = fork(new URL("./clip-process.js", import.meta.url), [], {
        execArgv: [], serialization: "advanced",
        env: {
          CLASSIFICATION_MODEL_CACHE: cacheDirectory ?? "",
          CLASSIFICATION_OFFLINE: String(offline),
          MALLOC_ARENA_MAX: "2", MALLOC_TRIM_THRESHOLD_: "65536", MALLOC_MMAP_THRESHOLD_: "32768",
          ...Object.fromEntries(["PATH", "HOME", "SystemRoot", "NODE_EXTRA_CA_CERTS", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY"]
            .filter((key) => process.env[key]).map((key) => [key, process.env[key]])),
        },
      });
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
