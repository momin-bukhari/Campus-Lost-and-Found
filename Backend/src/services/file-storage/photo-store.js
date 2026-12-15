import { lstat, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const keyPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/;
const defaultRoot = fileURLToPath(new URL("../../../.private-uploads", import.meta.url));

export function createPhotoStore(directory = process.env.UPLOAD_ROOT || defaultRoot) {
  const root = resolve(directory);

  function objectDirectory(key) {
    if (!keyPattern.test(key)) throw new Error("Invalid private photo key.");
    return join(root, key);
  }

  return {
    async put(key, { full, thumb }) {
      const path = objectDirectory(key);
      await mkdir(root, { mode: 0o700, recursive: true });
      await mkdir(path, { mode: 0o700 });
      await writeFile(join(path, "full.jpg"), full, { flag: "wx", mode: 0o600, flush: true });
      await writeFile(join(path, "thumb.jpg"), thumb, { flag: "wx", mode: 0o600, flush: true });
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
        if (!entry.isDirectory() || !keyPattern.test(entry.name)) continue;
        const info = await lstat(objectDirectory(entry.name)).catch((error) => {
          if (error.code === "ENOENT") return null;
          throw error;
        });
        if (info?.isDirectory() && info.mtime < date) yield entry.name;
      }
    },
  };
}
