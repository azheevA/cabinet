import { AuthError } from "./errors";

export function assertSameOrigin(request: Request): void {
  const originHeader = request.headers.get("origin");
  if (!originHeader) {
    throw new AuthError("Недопустимый источник запроса", 403, "CSRF_REJECTED");
  }

  let origin: string;
  try {
    origin = new URL(originHeader).origin;
  } catch {
    throw new AuthError("Недопустимый источник запроса", 403, "CSRF_REJECTED");
  }

  // Next.js may construct request.url from its internal bind address (for
  // example http://0.0.0.0:3000 when started with --hostname 0.0.0.0).
  // The browser's Origin must be compared with the HTTP authority exposed to
  // the client, not that internal URL. Prefer Host; use the forwarded protocol
  // only when a trusted reverse proxy supplies it (for example Vercel HTTPS).
  let expectedOrigin: string;
  try {
    const requestUrl = new URL(request.url);
    const host = request.headers.get("host")?.trim() || requestUrl.host;
    const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",", 1)[0]?.trim().toLowerCase();
    const protocol = forwardedProto ? `${forwardedProto}:` : requestUrl.protocol;
    if (!host || /[,\s]/.test(host) || !["http:", "https:"].includes(protocol)) {
      throw new Error("Invalid request authority");
    }
    expectedOrigin = new URL(`${protocol}//${host}`).origin;
  } catch {
    throw new AuthError("Недопустимый источник запроса", 403, "CSRF_REJECTED");
  }

  if (origin !== expectedOrigin) {
    throw new AuthError("Недопустимый источник запроса", 403, "CSRF_REJECTED");
  }
}

export async function readJsonObject(request: Request, maxBytes = 16_384): Promise<Record<string, unknown>> {
  const contentType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new AuthError("Ожидается JSON-запрос", 400, "INVALID_CONTENT_TYPE");
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new AuthError("Слишком большой запрос", 400, "REQUEST_TOO_LARGE");
  }

  const reader = request.body?.getReader();
  if (!reader) throw new AuthError("Некорректное тело запроса", 400, "INVALID_BODY");

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new AuthError("Слишком большой запрос", 400, "REQUEST_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new AuthError("Некорректный JSON", 400, "INVALID_JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new AuthError("Некорректное тело запроса", 400, "INVALID_BODY");
  }
  return body as Record<string, unknown>;
}
