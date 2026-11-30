import { describe, expect, it } from "vitest";
import { getUserDisplayName } from "../src/lib/utils.js";

describe("getUserDisplayName", () => {
  it("uses the first and last name when available", () => {
    expect(
      getUserDisplayName({
        firstName: "Jamie",
        lastName: "Example",
        email: "jamie@example.com",
      }),
    ).toBe("Jamie Example");
  });

  it("falls back to the full email for legacy accounts", () => {
    expect(
      getUserDisplayName({
        firstName: null,
        lastName: null,
        email: "legacy@example.com",
      }),
    ).toBe("legacy@example.com");
  });
});
