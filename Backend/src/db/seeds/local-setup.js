import { spawnSync } from "node:child_process";

const loopbackHosts = ["localhost", "127.0.0.1", "[::1]"];
const urls = [process.env.DATABASE_URL, process.env.DIRECT_URL].map((value) => URL.parse(value ?? ""));

if (process.env.NODE_ENV !== "development"
  || urls.some((url) => !url || !loopbackHosts.includes(url.hostname))) {
  console.error("Set NODE_ENV=development and both loopback database URLs in Backend/.env.local.");
  process.exit(1);
}

for (const script of ["db:generate", "db:migrate", "db:seed"]) {
  const result = spawnSync(process.execPath, [process.env.npm_execpath, "run", script], { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
