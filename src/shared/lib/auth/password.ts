import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// OWASP-listed scrypt profile: N=2^15, r=8, p=3 (about 32 MiB working memory).
// Keep maxmem above the algorithm's 128*N*r requirement with headroom.
const SCRYPT_COST = 32_768;
const SCRYPT_BLOCK_SIZE = 8;
const SCRYPT_PARALLELIZATION = 3;
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_MAX_MEMORY = 128 * 1024 * 1024;
const SALT_LENGTH = 16;
const MIN_PASSWORD_LENGTH = 15;
const MAX_PASSWORD_LENGTH = 128;
const MAX_PASSWORD_BYTES = 1024;

export function validatePassword(password: unknown): asserts password is string {
  if (typeof password !== "string") {
    throw new TypeError("Пароль должен быть строкой");
  }

  const normalized = password.normalize("NFC");
  if (
    normalized.length < MIN_PASSWORD_LENGTH ||
    normalized.length > MAX_PASSWORD_LENGTH ||
    Buffer.byteLength(normalized, "utf8") > MAX_PASSWORD_BYTES
  ) {
    throw new TypeError(`Пароль должен содержать от ${MIN_PASSWORD_LENGTH} до ${MAX_PASSWORD_LENGTH} символов`);
  }
}

export async function hashPassword(password: string): Promise<string> {
  validatePassword(password);
  const normalized = password.normalize("NFC");
  const salt = randomBytes(SALT_LENGTH);
  const derived = await new Promise<Buffer>((resolve, reject) => {
    scrypt(
      normalized,
      salt,
      SCRYPT_KEY_LENGTH,
      {
        N: SCRYPT_COST,
        r: SCRYPT_BLOCK_SIZE,
        p: SCRYPT_PARALLELIZATION,
        maxmem: SCRYPT_MAX_MEMORY,
      },
      (error, key) => {
        if (error) reject(error);
        else resolve(key as Buffer);
      },
    );
  });

  return [
    "scrypt",
    SCRYPT_COST.toString(10),
    SCRYPT_BLOCK_SIZE.toString(10),
    SCRYPT_PARALLELIZATION.toString(10),
    salt.toString("base64url"),
    derived.toString("base64url"),
  ].join("$");
}

export async function verifyPassword(password: string, encodedHash: string): Promise<boolean> {
  if (typeof password !== "string" || typeof encodedHash !== "string") return false;

  const parts = encodedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;

  const cost = Number(parts[1]);
  const blockSize = Number(parts[2]);
  const parallelization = Number(parts[3]);
  if (
    cost !== SCRYPT_COST ||
    blockSize !== SCRYPT_BLOCK_SIZE ||
    parallelization !== SCRYPT_PARALLELIZATION
  ) {
    return false;
  }

  try {
    const salt = Buffer.from(parts[4], "base64url");
    const expected = Buffer.from(parts[5], "base64url");
    if (salt.length !== SALT_LENGTH || expected.length !== SCRYPT_KEY_LENGTH) return false;

    const actual = await new Promise<Buffer>((resolve, reject) => {
      scrypt(
        password.normalize("NFC"),
        salt,
        expected.length,
        {
          N: cost,
          r: blockSize,
          p: parallelization,
          maxmem: SCRYPT_MAX_MEMORY,
        },
        (error, key) => {
          if (error) reject(error);
          else resolve(key as Buffer);
        },
      );
    });

    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
