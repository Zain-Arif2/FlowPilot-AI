import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const migrationDirectory = fileURLToPath(
  new URL("../prisma/migrations/", import.meta.url),
);
const migrationSql = readdirSync(migrationDirectory, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .sort((left, right) => left.name.localeCompare(right.name))
  .map((entry) =>
    readFileSync(join(migrationDirectory, entry.name, "migration.sql"), "utf8"),
  )
  .join("\n");
const prismaSchema = readFileSync(
  new URL("../prisma/schema.prisma", import.meta.url),
  "utf8",
);

describe("ReplyDraft migration invariants", () => {
  it("preserves uniqueness for legacy rows without a complaint item ID", () => {
    expect(migrationSql).toContain('CREATE UNIQUE INDEX "ReplyDraft_legacy_file_key"');
    expect(migrationSql).toContain('WHERE "complaintItemId" IS NULL');
    expect(migrationSql).not.toMatch(
      /DROP\s+INDEX(?:\s+IF\s+EXISTS)?\s+"ReplyDraft_legacy_file_key"/i,
    );
    expect(prismaSchema).toContain("Prisma 6.19 cannot model partial indexes.");
  });
});
