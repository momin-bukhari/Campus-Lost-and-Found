import { createHash } from "node:crypto";
import { AppError } from "../middleware/errors.js";

function stableStringify(value) {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function commandHash(input) {
  return createHash("sha256").update(stableStringify(input)).digest("hex");
}

export async function replayCommand(tx, actorId, route, key, input) {
  const row = await tx.commandResult.findUnique({ where: { actorId_route_key: { actorId, route, key } } });
  if (!row) return null;
  if (row.requestHash !== commandHash(input)) {
    throw new AppError(409, "IDEMPOTENCY_CONFLICT", "This idempotency key was already used with different input.");
  }
  return row.response;
}

export function saveCommand(tx, actorId, route, key, input, response, statusCode = 200) {
  return tx.commandResult.create({
    data: { actorId, route, key, requestHash: commandHash(input), statusCode, response },
  });
}

export async function runSerializableCommand(db, command) {
  for (let retry = 0; ; retry++) {
    try {
      return await db.$transaction(command, { isolationLevel: "Serializable" });
    } catch (error) {
      const target = error.meta?.target;
      const duplicateKey = error.code === "P2002" && Array.isArray(target)
        && ["actorId", "route", "key"].every((field) => target.includes(field));
      const postgresConflict = error.code === "P2010" && ["40001", "40P01"].includes(error.meta?.code);
      if (error.code !== "P2034" && !postgresConflict && !duplicateKey) throw error;
      if (retry >= 2) throw new AppError(409, "RETRY_COMMAND", "Retry this operation with the same idempotency key.");
    }
  }
}
