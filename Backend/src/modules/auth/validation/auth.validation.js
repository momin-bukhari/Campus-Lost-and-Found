import { z } from "zod";

export const email = z.string().trim().email().max(254).transform((value) => value.toLowerCase());
export const password = z.string().min(12, "Password must be at least 12 characters.").max(128);
const loginPassword = z.string().min(1, "Password is required.").max(128);
const empty = z.preprocess((value) => (value === undefined ? {} : value), z.object({}).strict());

export const signupSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    email,
    password,
    confirmPassword: z.string().max(128).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.confirmPassword !== undefined && value.password !== value.confirmPassword) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["confirmPassword"],
        message: "Passwords do not match.",
      });
    }
  });

export const loginSchema = z
  .object({ email, password: loginPassword, rememberMe: z.boolean().optional().default(false) })
  .strict();

export const changePasswordSchema = z
  .object({ currentPassword: loginPassword, newPassword: password })
  .strict();
export const unlockSchema = z.object({ password: loginPassword }).strict();
export const emptyBodySchema = empty;
export const emptyQuerySchema = empty;

