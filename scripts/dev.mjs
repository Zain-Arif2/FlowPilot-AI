import { spawn } from "node:child_process";
import { findAvailablePort, localOriginForPort } from "./dev-ports.mjs";

try {
  process.loadEnvFile();
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

function configuredPort(name, fallback) {
  const port = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`${name} must be an integer from 1 to 65535.`);
  }
  return port;
}

const apiPort = await findAvailablePort(configuredPort("API_PORT", 3001));
const webPreference = configuredPort("WEB_PORT", process.env.PORT ?? 3000);
const webPort = await findAvailablePort(webPreference, new Set([apiPort]));
const apiInternalUrl = `http://localhost:${apiPort}`;
const apiEnvironment = {
  ...process.env,
  API_PORT: String(apiPort),
  API_HOST: "127.0.0.1",
  API_INTERNAL_URL: apiInternalUrl,
  APP_ORIGIN: localOriginForPort(process.env.APP_ORIGIN, webPort),
};
delete apiEnvironment.PORT;
const workerEnvironment = { ...process.env };
delete workerEnvironment.PORT;
const webEnvironment = {
  ...process.env,
  PORT: String(webPort),
  API_INTERNAL_URL: apiInternalUrl,
};
const pnpmCommand = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const children = [
  spawn(pnpmCommand, ["--filter", "@flowpilot/api", "run", "dev"], {
    env: apiEnvironment,
    shell: process.platform === "win32",
    stdio: "inherit",
  }),
  spawn(pnpmCommand, ["--filter", "@flowpilot/worker", "run", "dev"], {
    env: workerEnvironment,
    shell: process.platform === "win32",
    stdio: "inherit",
  }),
  spawn(
    pnpmCommand,
    ["--filter", "@flowpilot/web", "run", "dev", "--hostname", "127.0.0.1"],
    {
      env: webEnvironment,
      shell: process.platform === "win32",
      stdio: "inherit",
    },
  ),
];

console.log(`FlowPilot web: http://localhost:${webPort}`);
console.log(`FlowPilot API: ${apiInternalUrl}`);

let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) {
    if (child.exitCode === null) child.kill();
  }
}

for (const child of children) {
  child.on("error", (error) => {
    console.error("Failed to start a workspace development server.", error);
    stop(1);
  });
  child.on("exit", (code) => {
    if (!stopping && code !== 0) stop(code ?? 1);
  });
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
