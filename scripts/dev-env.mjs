const privacyFlags = ["OPENROUTER_ALLOW_NON_ZDR", "OPENROUTER_ALLOW_DATA_COLLECTION"];

export function loadDevEnvironment(envFile) {
  const inheritedPrivacyFlags = new Map(
    privacyFlags.map((name) => [name, process.env[name]]),
  );
  for (const name of privacyFlags) delete process.env[name];

  try {
    if (envFile === undefined) process.loadEnvFile();
    else process.loadEnvFile(envFile);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  for (const [name, inheritedValue] of inheritedPrivacyFlags) {
    if (process.env[name] === undefined && inheritedValue !== undefined) {
      process.env[name] = inheritedValue;
    }
  }
}
