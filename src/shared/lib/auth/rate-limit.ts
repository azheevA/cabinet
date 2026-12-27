import "server-only";
import { prisma } from "../db/prisma";
import {
  LOGIN_RATE_BLOCK_SECONDS,
  LOGIN_RATE_MAX_FAILURES,
  LOGIN_RATE_WINDOW_SECONDS,
} from "./constants";
import { createLoginRateLimitKey } from "./tokens";

export interface LoginRateLimitKeys {
  email: string;
  ip: string;
}

export function createLoginRateLimitKeys(email: string, ip: string): LoginRateLimitKeys {
  return {
    email: createLoginRateLimitKey("email", email),
    ip: createLoginRateLimitKey("ip", ip),
  };
}

export async function getLoginRateLimitDelay(keys: LoginRateLimitKeys): Promise<number> {
  const now = new Date();
  const records = await prisma.authLoginThrottle.findMany({
    where: {
      keyHash: { in: [keys.email, keys.ip] },
      blockedUntil: { gt: now },
    },
    select: { blockedUntil: true },
  });
  return records.reduce((delay, record) => {
    if (!record.blockedUntil) return delay;
    return Math.max(delay, Math.ceil((record.blockedUntil.getTime() - now.getTime()) / 1000));
  }, 0);
}

export async function recordLoginFailure(keys: LoginRateLimitKeys): Promise<void> {
  const now = new Date();
  for (const keyHash of [keys.email, keys.ip]) {
    // The PostgreSQL recorder returns `void`. Hide that value inside a CTE
    // and return a supported scalar so Prisma's raw-query decoder never sees `void`.
    await prisma.$queryRaw`
      WITH recorded_failure AS MATERIALIZED (
        SELECT record_auth_login_failure(
          ${keyHash},
          ${now}::timestamp(3),
          ${LOGIN_RATE_WINDOW_SECONDS},
          ${LOGIN_RATE_MAX_FAILURES},
          ${LOGIN_RATE_BLOCK_SECONDS}
        )
      )
      SELECT 1::integer AS recorded FROM recorded_failure
    `;
  }
}

export async function clearLoginRateLimit(keys: LoginRateLimitKeys): Promise<void> {
  // A successful login for one account must not clear the shared IP limiter
  // protecting other accounts from password spraying.
  await prisma.authLoginThrottle.deleteMany({ where: { keyHash: keys.email } });
}
