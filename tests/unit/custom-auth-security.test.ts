import { afterEach, describe, expect, it } from "vitest";
import { assertSameOrigin, readJsonObject } from "../../src/shared/lib/auth/csrf";
import { capabilitiesForRole, hasCapability, assertCanAssignRole } from "../../src/shared/lib/auth/policy";
import { hashPassword, validatePassword, verifyPassword } from "../../src/shared/lib/auth/password";
import { createOpaqueToken, createLoginRateLimitKey, getClientIpKey, hashOpaqueToken, normalizeEmail } from "../../src/shared/lib/auth/tokens";
import { AuthError } from "../../src/shared/lib/auth/errors";

const previousAuthSecret = process.env.AUTH_SECRET;

afterEach(() => {
  if (previousAuthSecret === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = previousAuthSecret;
});

describe("custom authentication security primitives", () => {
  it("hashes passwords with unique salted scrypt records and verifies them safely", async () => {
    const password = "Sufficiently-Long-Password-42";
    const first = await hashPassword(password);
    const second = await hashPassword(password);

    expect(first).toMatch(/^scrypt\$32768\$8\$3\$/);
    expect(first).not.toBe(second);
    await expect(verifyPassword(password, first)).resolves.toBe(true);
    await expect(verifyPassword("not-the-password", first)).resolves.toBe(false);
    await expect(verifyPassword(password, "sha256$not-a-password-hash")).resolves.toBe(false);
  }, 15_000);

  it("enforces a 15-character minimum and bounded passphrases without arbitrary composition rules", () => {
    expect(() => validatePassword("short")).toThrow();
    expect(() => validatePassword("12345678901234")).toThrow();
    expect(() => validatePassword("x".repeat(129))).toThrow();
    expect(() => validatePassword("Long passphrase with spaces 2026!")).not.toThrow();
  });

  it("creates high-entropy opaque tokens and stores only deterministic hashes", () => {
    const token = createOpaqueToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(hashOpaqueToken(token)).toHaveLength(64);
    expect(hashOpaqueToken(token)).toBe(hashOpaqueToken(token));
    expect(hashOpaqueToken(token)).not.toBe(hashOpaqueToken(createOpaqueToken()));
  });

  it("normalizes email before using it as an account identifier", () => {
    expect(normalizeEmail("  BUYER@Example.COM  ")).toBe("buyer@example.com");
    expect(() => normalizeEmail("not-an-email")).toThrow(AuthError);
  });

  it("requires a strong server secret to derive login throttle keys", () => {
    process.env.AUTH_SECRET = "short";
    expect(() => createLoginRateLimitKey("email", "buyer@example.com")).toThrow(AuthError);
    process.env.AUTH_SECRET = "a".repeat(32);
    const first = createLoginRateLimitKey("email", "buyer@example.com");
    const second = createLoginRateLimitKey("email", "buyer@example.com");
    expect(first).toBe(second);
    expect(first).not.toContain("buyer");
  });

  it("prefers the reverse proxy IP header for the shared login throttle key", () => {
    const request = new Request("https://cabinet.example/api/auth/login", {
      headers: { "x-real-ip": "203.0.113.8", "x-forwarded-for": "198.51.100.4, 10.0.0.1" },
    });
    expect(getClientIpKey(request)).toBe("203.0.113.8");
  });

  it("rejects malformed or oversized JSON bodies without reading unbounded payloads", async () => {
    const malformed = new Request("https://cabinet.example/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{not-json}",
    });
    await expect(readJsonObject(malformed)).rejects.toMatchObject({ code: "INVALID_JSON" });

    const oversized = new Request("https://cabinet.example/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ value: "x".repeat(17_000) }),
    });
    await expect(readJsonObject(oversized)).rejects.toMatchObject({ code: "REQUEST_TOO_LARGE" });
  });

  it("enforces same-origin checks for cookie-authenticated mutations", () => {
    const good = new Request("https://cabinet.example/api/auth/logout", {
      method: "POST",
      headers: { origin: "https://cabinet.example" },
    });
    expect(() => assertSameOrigin(good)).not.toThrow();

    // Next dev binds to 0.0.0.0, so request.url can expose the internal
    // address even though the browser correctly targets localhost.
    const localNextDev = new Request("http://0.0.0.0:3000/api/auth/login", {
      method: "POST",
      headers: {
        origin: "http://localhost:3000",
        host: "localhost:3000",
      },
    });
    expect(() => assertSameOrigin(localNextDev)).not.toThrow();

    // A trusted HTTPS reverse proxy may expose its original scheme here.
    const proxiedHttps = new Request("http://internal-proxy/api/auth/logout", {
      method: "POST",
      headers: {
        origin: "https://cabinet.example",
        host: "cabinet.example",
        "x-forwarded-proto": "https",
      },
    });
    expect(() => assertSameOrigin(proxiedHttps)).not.toThrow();

    const bad = new Request("https://cabinet.example/api/auth/logout", {
      method: "POST",
      headers: { origin: "https://attacker.example" },
    });
    expect(() => assertSameOrigin(bad)).toThrow(AuthError);

    const missing = new Request("https://cabinet.example/api/auth/logout", { method: "POST" });
    expect(() => assertSameOrigin(missing)).toThrow(AuthError);
  });

  it("maps capabilities conservatively by organization role", () => {
    expect(hasCapability("OWNER", "manage_organization")).toBe(true);
    expect(hasCapability("ADMIN", "manage_members")).toBe(true);
    expect(hasCapability("ADMIN", "manage_organization")).toBe(false);
    expect(hasCapability("PROCUREMENT_MANAGER", "manage_receipts")).toBe(true);
    expect(hasCapability("BUYER", "manage_purchase_orders")).toBe(false);
    expect(capabilitiesForRole("VIEWER")).toEqual(["view_orders", "view_procurement"]);
  });

  it("prevents admins from assigning owner or administrator roles", () => {
    expect(() => assertCanAssignRole("ADMIN", "BUYER")).not.toThrow();
    expect(() => assertCanAssignRole("ADMIN", "OWNER")).toThrow(AuthError);
    expect(() => assertCanAssignRole("ADMIN", "ADMIN")).toThrow(AuthError);
    expect(() => assertCanAssignRole("OWNER", "ADMIN")).not.toThrow();
  });
});
