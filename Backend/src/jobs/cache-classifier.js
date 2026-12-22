import { configuredClassifier } from "./classification-runner.js";

const classifier = configuredClassifier();
try {
  await classifier.prepare();
  console.log("CLIP model cached and verified.");
} finally {
  await classifier.close();
}
