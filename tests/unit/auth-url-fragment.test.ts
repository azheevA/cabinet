import { describe, expect, it } from "vitest";
import { preserveOpaqueTokenFromHash, readOpaqueTokenFromHash } from "../../src/features/auth/model/url-fragment";

const token = "A".repeat(43);

describe("auth bearer URL fragments", () => {
  it("reads a valid 32-byte base64url invitation token", () => {
    expect(readOpaqueTokenFromHash(`#token=${token}`)).toBe(token);
  });

  it("returns null when the fragment has no token or a malformed token", () => {
    expect(readOpaqueTokenFromHash("")).toBeNull();
    expect(readOpaqueTokenFromHash("#section=invite")).toBeNull();
    expect(readOpaqueTokenFromHash("#token=too-short")).toBeNull();
  });

  it("preserves a token captured before React replays the effect after URL cleanup", () => {
    const captured = preserveOpaqueTokenFromHash(`#token=${token}`, "");
    expect(captured).toBe(token);
    expect(preserveOpaqueTokenFromHash("", captured)).toBe(token);
  });

  it("does not replace a captured token with a malformed fragment", () => {
    expect(preserveOpaqueTokenFromHash("#token=bad", token)).toBe(token);
  });
});
