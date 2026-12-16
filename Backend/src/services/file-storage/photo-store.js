import { lstat, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { createSupabasePhotoStore, photoKeyPattern } from "./supabase-photo-store.js";

const defaultRoot = fileURLToPath(new URL("../../../.private-uploads", import.meta.url));

export function createPhotoStore(directory = process.env.UPLOAD_ROOT || defaultRoot) {
  const root = resolve(directory);

  function objectDirectory(key) {
    if (!photoKeyPattern.test(key)) throw new Error("Invalid private photo key.");
    return join(root, key);
  }

  return {
    async put(key, { full, thumb }) {
      const path = objectDirectory(key);
      await mkdir(root, { mode: 0o700, recursive: true });
      await mkdir(path, { mode: 0o700 });
      await writeFile(join(path, "full.jpg"), full, { flag: "wx", mode: 0o600, flush: true });
      await writeFile(join(path, "thumb.jpg"), thumb, { flag: "wx", mode: 0o600, flush: true });
      return key;
    },
    read(key, size) {
      const filename = size === "thumb" ? "thumb.jpg" : "full.jpg";
      return readFile(join(objectDirectory(key), filename));
    },
    remove(key) {
      return rm(objectDirectory(key), { recursive: true, force: true });
    },
    async *olderThan(date) {
      const objects = await readdir(root, { withFileTypes: true }).catch((error) => {
        if (error.code === "ENOENT") return [];
        throw error;
      });
      for (const entry of objects) {
        if (!entry.isDirectory() || !photoKeyPattern.test(entry.name)) continue;
        const info = await lstat(objectDirectory(entry.name)).catch((error) => {
          if (error.code === "ENOENT") return null;
          throw error;
        });
        if (info?.isDirectory() && info.mtime < date) yield entry.name;
      }
    },
  };
}

export function createConfiguredPhotoStore(env) {
  const local = createPhotoStore();
  if (!env.SUPABASE_URL) return local;

  const client = createClient(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: {
      fetch(url, init) {
        const timeout = AbortSignal.timeout(15_000);
        const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
        return fetch(url, { ...init, signal });
      },
    },
  });
  const remote = createSupabasePhotoStore(client.storage.from(env.SUPABASE_STORAGE_BUCKET));

  return {
    put: remote.put,
    read(path, size) {
      return (photoKeyPattern.test(path) ? local : remote).read(path, size);
    },
    remove(path) {
      return (photoKeyPattern.test(path) ? local : remote).remove(path);
    },
    async *olderThan(date) {
      yield* local.olderThan(date);
      yield* remote.olderThan(date);
    },
  };
}
