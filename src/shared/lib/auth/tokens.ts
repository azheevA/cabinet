import { createHash, createHmac, randomBytes } from "node:crypto";
import { AuthError } from "./errors";

export function createOpaqueToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashOpaqueToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function getAuthSecret(): Buffer {
  const raw = process.env.AUTH_SECRET;
  if (!raw || raw.startsWith("replace-with-") || Buffer.byteLength(raw, "utf8") < 32) {
    throw new AuthError("Серверная аутентификация не настроена", 500, "AUTH_CONFIGURATION_ERROR");
  }
  return Buffer.from(raw, "utf8");
}

export function createLoginRateLimitKey(scope: "email" | "ip", value: string): string {
  return createHmac("sha256", getAuthSecret())
    .update(`${scope}:${value}`.normalize("NFC"))
    .digest("hex");
}

export function normalizeEmail(email: unknown): string {
  if (typeof email !== "string") throw new AuthError("Укажите корректный email");
  const normalized = email.trim().normalize("NFC").toLowerCase();
  if (
    normalized.length < 3 ||
    normalized.length > 320 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
  ) {
    throw new AuthError("Укажите корректный email");
  }
  return normalized;
}

export function getClientIpKey(request: Request): string {
  // Vercel terminates the public connection and supplies the forwarding header.
  // Hash it before storage; never persist the raw IP in auth records.
  const real = request.headers.get("x-real-ip")?.trim();
  const forwarded = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
  const candidate = real || forwarded || "unknown";
  return candidate.slice(0, 64);
}
