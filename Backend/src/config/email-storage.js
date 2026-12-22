import { aessiv } from "@noble/ciphers/aes.js";

const fields = new Set(["email", "contactEmail", "recipientEmail"]);
const prefix = "siv1:";

export function emailStorage(secret) {
  if (!/^[a-f0-9]{64}$/i.test(secret ?? "")) {
    throw new Error("Set EMAIL_ENCRYPTION_KEY to 32 random bytes encoded as 64 hex characters.");
  }
  const key = Buffer.from(secret, "hex");

  // Deterministic authenticated encryption preserves unique indexes and exact lookups.
  function cipher(field) {
    return aessiv(key, Buffer.from("foundry:v1:" + field));
  }

  function encrypt(field, address) {
    const bytes = cipher(field).encrypt(Buffer.from(address.trim().toLowerCase()));
    return prefix + Buffer.from(bytes).toString("hex");
  }

  function decrypt(field, stored) {
    if (!/^siv1:(?:[0-9a-f]{2})+$/.test(stored)) throw new Error("Run the email migration before using Foundry.");
    const bytes = Buffer.from(stored.slice(prefix.length), "hex");
    return Buffer.from(cipher(field).decrypt(bytes)).toString();
  }

  // Includes nested relation reads, compound keys and saved command responses.
  function transform(value, convert) {
    if (Array.isArray(value)) return value.map((entry) => transform(entry, convert));
    if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value;
    return Object.fromEntries(Object.entries(value).map(([field, entry]) => [
      field, fields.has(field) && typeof entry === "string" ? convert(field, entry) : transform(entry, convert),
    ]));
  }

  return {
    migrate: (value) => transform(value, (field, address) => {
      if (!address.startsWith(prefix)) return encrypt(field, address);
      decrypt(field, address);
      return address;
    }),
    extension: {
      query: {
        $allModels: {
          async $allOperations({ args, query }) {
            const result = await query(transform(args, encrypt));
            return transform(result, decrypt);
          },
        },
      },
    },
  };
}
