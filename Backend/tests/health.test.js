import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
process.env.EMAIL_ENCRYPTION_KEY = "ab".repeat(32);
const { default: app } = await import("../src/app.js");

describe("GET /health", () => {
  let server;
  let baseUrl;

  before(async () => {
    server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it("returns a healthy JSON response with a request ID", async () => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /application\/json/);
    assert.ok(response.headers.get("x-request-id"));
    assert.deepEqual(await response.json(), { data: { status: "ok" } });
  });
});
