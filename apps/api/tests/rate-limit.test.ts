import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createApp } from "../src/app.js";
import { seedIfEmpty } from "../src/db/seed.js";
import { createRepositories } from "../src/repositories/factory.js";

const TEST_SECRET = "test-secret-minimum-32-characters-long";

async function setupLimitedApp(rateLimits?: {
  login?: { windowMs: number; max: number; now?: () => number };
  api?: { windowMs: number; max: number; now?: () => number };
}) {
  const repos = await createRepositories({ dialect: "memory" });
  await repos.init();
  await seedIfEmpty(repos);
  return createApp(repos, TEST_SECRET, { rateLimits });
}

describe("API Rate Limiting Middleware", () => {
  it("throttles repeated login attempts with 429 RATE_LIMITED and sets Retry-After headers", async () => {
    const app = await setupLimitedApp({
      login: { windowMs: 60_000, max: 3 },
      api: { windowMs: 60_000, max: 100 },
    });

    for (let i = 1; i <= 3; i++) {
      const res = await app.request("/api/v1/auth/login", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "203.0.113.10",
        },
        body: JSON.stringify({ phone: "9820000001", pin: "9999" }),
      });
      assert.equal(res.status, 401);
      assert.equal(res.headers.get("X-RateLimit-Limit"), "3");
      assert.equal(res.headers.get("X-RateLimit-Remaining"), String(3 - i));
    }

    const blocked = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "203.0.113.10",
      },
      body: JSON.stringify({ phone: "9820000001", pin: "1111" }),
    });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get("X-RateLimit-Remaining"), "0");
    assert.ok(Number(blocked.headers.get("Retry-After")) >= 1);
    const body = (await blocked.json()) as { error: string };
    assert.equal(body.error, "RATE_LIMITED");
  });

  it("isolates rate-limit buckets per client IP", async () => {
    const app = await setupLimitedApp({
      login: { windowMs: 60_000, max: 1 },
      api: { windowMs: 60_000, max: 50 },
    });

    const firstIp1 = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.1" },
      body: JSON.stringify({ phone: "9820000001", pin: "1111" }),
    });
    assert.equal(firstIp1.status, 200);

    const secondIp1 = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.1" },
      body: JSON.stringify({ phone: "9820000001", pin: "1111" }),
    });
    assert.equal(secondIp1.status, 429);

    // Different IP still succeeds
    const firstIp2 = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "198.51.100.2" },
      body: JSON.stringify({ phone: "9820000001", pin: "1111" }),
    });
    assert.equal(firstIp2.status, 200);
  });

  it("enforces general /api/v1/* rate limits without throttling /health", async () => {
    const app = await setupLimitedApp({
      login: { windowMs: 60_000, max: 10 },
      api: { windowMs: 60_000, max: 2 },
    });

    const loginRes = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.5" },
      body: JSON.stringify({ phone: "9820000001", pin: "1111" }),
    });
    assert.equal(loginRes.status, 200);
    const { token } = (await loginRes.json()) as { token: string };

    const dash1 = await app.request("/api/v1/owner/dashboard", {
      headers: { authorization: `Bearer ${token}`, "x-forwarded-for": "192.0.2.5" },
    });
    assert.equal(dash1.status, 200);

    // 3rd /api/v1/* request from same IP exceeds max=2
    const dash2 = await app.request("/api/v1/owner/dashboard", {
      headers: { authorization: `Bearer ${token}`, "x-forwarded-for": "192.0.2.5" },
    });
    assert.equal(dash2.status, 429);

    // /health remains accessible
    const health = await app.request("/health", {
      headers: { "x-forwarded-for": "192.0.2.5" },
    });
    assert.equal(health.status, 200);
  });

  it("resets the rate-limit window once windowMs elapses", async () => {
    let clock = 1_000_000;
    const app = await setupLimitedApp({
      login: { windowMs: 10_000, max: 1, now: () => clock },
      api: { windowMs: 60_000, max: 50, now: () => clock },
    });

    const r1 = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone: "9820000001", pin: "1111" }),
    });
    assert.equal(r1.status, 200);

    const r2 = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone: "9820000001", pin: "1111" }),
    });
    assert.equal(r2.status, 429);

    // Advance past 10s window
    clock += 10_001;
    const r3 = await app.request("/api/v1/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone: "9820000001", pin: "1111" }),
    });
    assert.equal(r3.status, 200);
  });
});
