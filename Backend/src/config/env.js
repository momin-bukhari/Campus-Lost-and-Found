import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  CLASSIFICATION_EMBEDDED: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
  HOST: z.string().min(1).optional(),
  PORT: z.coerce.number().int().positive().max(65535).default(3000),
  DATABASE_URL: z.string().url("DATABASE_URL must be a valid URL"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must contain at least 32 characters"),
  APP_ORIGIN: z.string().url().pipe(z.string().refine((value) => {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol)
      && (value === url.origin || value === `${url.origin}/`);
  }, "APP_ORIGIN must be an HTTP(S) origin")).transform((value) => new URL(value).origin).optional(),
  DIRECT_URL: z.string().url().optional(),
  SUPABASE_URL: z.literal("").or(z.string().url().startsWith("https://")).optional(),
  SUPABASE_SECRET_KEY: z.string().optional(),
  SUPABASE_STORAGE_BUCKET: z.string().optional(),
}).superRefine((values, context) => {
  const storageSettings = ["SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_STORAGE_BUCKET"];
  if (storageSettings.some((key) => values[key])) {
    for (const key of storageSettings) {
      if (!values[key]) context.addIssue({ code: "custom", path: [key], message: "Required when Supabase Storage is configured" });
    }
  }
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const details = parsed.error.issues
    .map(({ path, message }) => `${path.join(".")}: ${message}`)
    .join("; ");
  throw new Error(`Invalid environment configuration: ${details}`);
}

export const env = Object.freeze(parsed.data);
