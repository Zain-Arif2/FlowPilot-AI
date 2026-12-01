import { createServer } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { findAvailablePort, localOriginForPort } from "./dev-ports.mjs";

let server: ReturnType<typeof createServer> | undefined;

afterEach(async () => {
  if (!server?.listening) return;
  await new Promise<void>((resolve, reject) => {
    server?.close((error) => (error ? reject(error) : resolve()));
  });
  server = undefined;
});

describe("development port selection", () => {
  it("selects a free port without using a reserved or occupied port", async () => {
    server = createServer();
    await new Promise<void>((resolve) => {
      server?.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("The occupied test port could not be determined.");
    }

    const selected = await findAvailablePort(address.port, new Set([address.port]));

    expect(selected).not.toBe(address.port);
    expect(selected).toBeGreaterThan(address.port);
  });

  it("moves only loopback origins to the selected web port", () => {
    expect(localOriginForPort("http://localhost:3000", 3002)).toBe(
      "http://localhost:3002",
    );
    expect(localOriginForPort("https://example.invalid", 3002)).toBe(
      "https://example.invalid",
    );
  });
});
