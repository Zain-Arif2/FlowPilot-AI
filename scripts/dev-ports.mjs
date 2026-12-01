import { createServer } from "node:net";
import { URL } from "node:url";

export async function isPortAvailable(port) {
  return new Promise((resolve) => {
    const server = createServer();
    server.once("error", () => resolve(false));
    server.listen({ host: "127.0.0.1", port, exclusive: true }, () => {
      server.close(() => resolve(true));
    });
  });
}

export async function findAvailablePort(preferredPort, reservedPorts = new Set()) {
  if (!Number.isInteger(preferredPort) || preferredPort < 1 || preferredPort > 65_535) {
    throw new RangeError("Development ports must be integers from 1 to 65535.");
  }

  for (let port = preferredPort; port <= 65_535; port += 1) {
    if (!reservedPorts.has(port) && (await isPortAvailable(port))) return port;
  }
  throw new Error(`No available development port at or above ${preferredPort}.`);
}

export function localOriginForPort(value, port) {
  const origin = new URL(value);
  if (["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)) {
    origin.port = String(port);
  }
  return origin.origin;
}
