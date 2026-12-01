import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadDevEnvironment } from "./dev-env.mjs";

const privacyFlags = ["OPENROUTER_ALLOW_NON_ZDR", "OPENROUTER_ALLOW_DATA_COLLECTION"];

describe("loadDevEnvironment", () => {
  const previousValues = new Map<string, string | undefined>();

  afterEach(() => {
    for (const [name, value] of previousValues) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    previousValues.clear();
  });

  it("uses workspace privacy flags instead of inherited shell values", async () => {
    const directory = await mkdtemp(join(tmpdir(), "flowpilot-dev-env-"));
    const envFile = join(directory, ".env");
    for (const name of privacyFlags) {
      previousValues.set(name, process.env[name]);
      process.env[name] = "false";
    }

    try {
      await writeFile(
        envFile,
        "OPENROUTER_ALLOW_NON_ZDR=true\nOPENROUTER_ALLOW_DATA_COLLECTION=true\n",
      );
      loadDevEnvironment(envFile);

      expect(privacyFlags.map((name) => process.env[name])).toEqual(["true", "true"]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("preserves inherited privacy flags when the env file omits them", async () => {
    const directory = await mkdtemp(join(tmpdir(), "flowpilot-dev-env-"));
    const envFile = join(directory, ".env");
    for (const name of privacyFlags) {
      previousValues.set(name, process.env[name]);
      process.env[name] = "false";
    }

    try {
      await writeFile(envFile, "OTHER_SETTING=value\n");
      loadDevEnvironment(envFile);

      expect(privacyFlags.map((name) => process.env[name])).toEqual(["false", "false"]);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
