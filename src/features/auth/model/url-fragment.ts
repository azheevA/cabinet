const OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Read a 32-byte base64url opaque token from a URL fragment such as #token=... . */
export function readOpaqueTokenFromHash(hash: string): string | null {
  const fragment = hash.startsWith("#") ? hash.slice(1) : hash;
  const token = new URLSearchParams(fragment).get("token");
  return token && OPAQUE_TOKEN_PATTERN.test(token) ? token : null;
}

/** Preserve a token already captured in state when React replays an effect after the hash was cleared. */
export function preserveOpaqueTokenFromHash(hash: string, currentToken: string): string {
  return readOpaqueTokenFromHash(hash) ?? currentToken;
}
