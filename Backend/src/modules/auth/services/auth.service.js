import argon2 from "argon2";
import { lazyPrisma } from "../../../config/lazy-prisma.js";
import { createAccountWorkflows } from "./auth-accounts.js";
import { createSessionWorkflows } from "./auth-sessions.js";

export { toPublicUser } from "./auth-user.js";

const hashPassword = (value) => argon2.hash(value, { type: argon2.argon2id });
const verifyPassword = (encoded, value) => argon2.verify(encoded, value);

export function createAuthService({
  db = lazyPrisma,
  now = () => new Date(),
  secret = () => process.env.JWT_SECRET,
  passwordHasher = { hash: hashPassword, verify: verifyPassword },
} = {}) {
  return {
    ...createAccountWorkflows({ db, now, passwordHasher }),
    ...createSessionWorkflows({ db, now, secret, passwordHasher }),
  };
}

export const authService = createAuthService();
