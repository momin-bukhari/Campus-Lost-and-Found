export const photoKeyPattern = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/;
const prefix = "reports/";
const filenames = ["full.jpg", "thumb.jpg"];

function objectPaths(path) {
  if (!path.startsWith(prefix) || !photoKeyPattern.test(path.slice(prefix.length))) {
    throw new Error("Invalid private photo key.");
  }
  return filenames.map((filename) => `${path}/${filename}`);
}

function storageError(action, error) {
  return new Error(`Supabase photo ${action} failed (${error.statusCode ?? error.status ?? "unknown status"}).`);
}

export function createSupabasePhotoStore(bucket) {
  return {
    async put(key, { full, thumb }) {
      const path = `${prefix}${key}`;
      const [fullPath, thumbPath] = objectPaths(path);
      const options = { contentType: "image/jpeg", cacheControl: "0", upsert: false };
      const first = await bucket.upload(fullPath, full, options);
      if (first.error) throw storageError("upload", first.error);
      const second = await bucket.upload(thumbPath, thumb, options);
      if (second.error) throw storageError("upload", second.error);
      return path;
    },
    async read(path, size) {
      const [full, thumb] = objectPaths(path);
      const { data, error } = await bucket.download(size === "thumb" ? thumb : full);
      if (Number(error?.statusCode ?? error?.status) === 404) {
        throw Object.assign(new Error("Private photo missing."), { code: "ENOENT" });
      }
      if (error) throw storageError("download", error);
      return Buffer.from(await data.arrayBuffer());
    },
    async remove(path) {
      const { error } = await bucket.remove(objectPaths(path));
      if (error) throw storageError("delete", error);
    },
    async *olderThan(date) {
      let cursor;
      let previous;
      do {
        const { data, error } = await bucket.listV2({ prefix, limit: 200, cursor });
        if (error) throw storageError("list", error);
        for (const object of data.objects) {
          const name = object.name;
          if (!name.startsWith(prefix)) continue;
          const [key, filename] = name.slice(prefix.length).split("/");
          const path = `${prefix}${key}`;
          if (name !== `${path}/${filename}` || !photoKeyPattern.test(key) || !filenames.includes(filename)) continue;
          if (path === previous || !(Date.parse(object.updated_at) < date.getTime())) continue;
          previous = path;
          yield path;
        }
        cursor = data.hasNext ? data.nextCursor : undefined;
        if (data.hasNext && !cursor) throw new Error("Supabase photo listing returned no cursor.");
      } while (cursor);
    },
  };
}
