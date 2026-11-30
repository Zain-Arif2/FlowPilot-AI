import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";
import { createAuthRepository } from "@flowpilot/db/repositories";
import {
  createAuthService,
  InvalidCredentialsError,
} from "../src/modules/auth/service.js";
import {
  signJwt,
  verifyAccessJwt,
  verifyRefreshJwt,
} from "../src/modules/auth/token.js";
import type { PasswordHasher } from "../src/modules/auth/password.js";

const user = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "person@example.com",
  firstName: "Person",
  lastName: "Example",
};

const jwtConfig = {
  accessSecret: "test-access-secret-at-least-32-chars-long",
  refreshSecret: "test-refresh-secret-at-least-32-chars-long",
  issuer: "flowpilot-api",
  audience: "flowpilot-web",
  accessTtlSeconds: 900,
  refreshTtlSeconds: 604_800,
};

function createHarness(
  profile: { readonly firstName: string | null; readonly lastName: string | null } = {
    firstName: user.firstName,
    lastName: user.lastName,
  },
) {
  let currentTime = new Date("2026-11-24T00:00:00.000Z");
  const users: Array<{
    id: string;
    email: string;
    firstName: string | null;
    lastName: string | null;
    passwordHash: string;
  }> = [
    {
      id: user.id,
      email: user.email,
      firstName: profile.firstName,
      lastName: profile.lastName,
      passwordHash: "stored-password-hash",
    },
  ];
  const refreshTokens: Array<{
    id: string;
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
    revokedAt: Date | null;
    replacedBy: string | null;
  }> = [];
  const transactionOptions: Array<{ timeout?: number }> = [];

  const tx = {
    refreshToken: {
      async create(args: {
        data: {
          id: string;
          userId: string;
          familyId: string;
          tokenHash: string;
          expiresAt: Date;
        };
      }) {
        const record = {
          ...args.data,
          revokedAt: null,
          replacedBy: null,
        };
        refreshTokens.push(record);
        return record;
      },
      async findUnique(args: { where: { tokenHash: string } }) {
        const record = refreshTokens.find(
          (item) => item.tokenHash === args.where.tokenHash,
        );
        if (!record) return null;
        const owner = users.find((item) => item.id === record.userId);
        if (!owner) return null;
        return {
          ...record,
          user: {
            id: owner.id,
            email: owner.email,
            firstName: owner.firstName,
            lastName: owner.lastName,
          },
        };
      },
      async updateMany(args: {
        where: {
          id?: string;
          familyId?: string;
          revokedAt?: null;
          replacedBy?: null;
        };
        data: { revokedAt?: Date; replacedBy?: string };
      }) {
        let count = 0;
        for (const item of refreshTokens) {
          if (args.where.id && item.id !== args.where.id) continue;
          if (args.where.familyId && item.familyId !== args.where.familyId) {
            continue;
          }
          if (args.where.revokedAt === null && item.revokedAt !== null) continue;
          if (args.where.replacedBy === null && item.replacedBy !== null) continue;
          Object.assign(item, args.data);
          count += 1;
        }
        return { count };
      },
    },
  };

  const prisma = {
    async $transaction<T>(
      fn: (transaction: typeof tx) => Promise<T>,
      options?: { timeout?: number },
    ) {
      if (options) transactionOptions.push(options);
      return fn(tx);
    },
    user: {
      async create(args: {
        data: {
          id?: string;
          firstName: string;
          lastName: string;
          email: string;
          passwordHash: string;
        };
      }) {
        const created = {
          id: args.data.id ?? randomUUID(),
          email: args.data.email,
          firstName: args.data.firstName,
          lastName: args.data.lastName,
          passwordHash: args.data.passwordHash,
        };
        users.push(created);
        return {
          id: created.id,
          email: created.email,
          firstName: created.firstName,
          lastName: created.lastName,
        };
      },
      async findUnique(args: { where: { email: string } }) {
        return users.find((item) => item.email === args.where.email) ?? null;
      },
    },
    refreshToken: tx.refreshToken,
  } as unknown as PrismaClient;

  const passwordHasher: PasswordHasher = {
    hash: vi.fn(async (password) => `hashed:${password}`),
    verify: vi.fn(async (password, passwordHash) =>
      passwordHash === "stored-password-hash"
        ? password === "correct horse battery"
        : passwordHash === `hashed:${password}`,
    ),
  };

  const service = createAuthService(
    createAuthRepository(prisma),
    passwordHasher,
    jwtConfig,
    { now: () => currentTime },
  );

  return {
    service,
    passwordHasher,
    refreshTokens,
    transactionOptions,
    advanceSeconds(seconds: number) {
      currentTime = new Date(currentTime.getTime() + seconds * 1_000);
    },
  };
}

describe("JWT authentication service", () => {
  it("registers a named user without creating a session", async () => {
    const harness = createHarness();
    const result = await harness.service.register({
      firstName: " New ",
      lastName: " User ",
      email: "NewUser@Example.com",
      password: "correct horse battery",
    });

    expect(result).toEqual({
      id: expect.any(String),
      firstName: "New",
      lastName: "User",
      email: "newuser@example.com",
    });
    expect(harness.refreshTokens).toHaveLength(0);
  });

  it("keeps profile names out of access claims while returning them from login", async () => {
    const harness = createHarness();
    const issued = await harness.service.login({
      email: user.email,
      password: "correct horse battery",
    });
    const accessClaims = verifyAccessJwt(issued.accessToken, {
      secret: jwtConfig.accessSecret,
      issuer: jwtConfig.issuer,
      audience: jwtConfig.audience,
      now: new Date("2026-11-24T00:00:00.000Z"),
    });
    expect(accessClaims).toMatchObject({
      sub: issued.user.id,
      email: user.email,
      token_type: "access",
    });
    expect(accessClaims).not.toHaveProperty("firstName");
    expect(accessClaims).not.toHaveProperty("lastName");
    expect(issued.user).toMatchObject({
      firstName: user.firstName,
      lastName: user.lastName,
    });

    const refreshClaims = verifyRefreshJwt(issued.refreshToken, {
      secret: jwtConfig.refreshSecret,
      issuer: jwtConfig.issuer,
      audience: jwtConfig.audience,
      now: new Date("2026-11-24T00:00:00.000Z"),
    });
    expect(refreshClaims).toMatchObject({
      sub: issued.user.id,
      token_type: "refresh",
      familyId: harness.refreshTokens[0]?.familyId,
    });
  });

  it("allows legacy accounts without stored names to log in", async () => {
    const harness = createHarness({ firstName: null, lastName: null });
    const issued = await harness.service.login({
      email: user.email,
      password: "correct horse battery",
    });

    expect(issued.user.firstName).toBeNull();
    expect(issued.user.lastName).toBeNull();
    expect(harness.service.verifyAccessToken(issued.accessToken)).toMatchObject({
      id: user.id,
      email: user.email,
      firstName: null,
      lastName: null,
    });
  });

  it("verifies access JWTs and rejects expired, tampered, or refresh tokens", async () => {
    const harness = createHarness();
    const issued = await harness.service.login({
      email: user.email,
      password: "correct horse battery",
    });

    expect(harness.service.verifyAccessToken(issued.accessToken)).toEqual({
      ...user,
      firstName: null,
      lastName: null,
    });
    expect(harness.service.verifyAccessToken(issued.refreshToken)).toBeNull();
    expect(harness.service.verifyAccessToken(`${issued.accessToken}tamper`)).toBeNull();

    const wrongIssuer = signJwt(
      {
        iss: "other-issuer",
        aud: jwtConfig.audience,
        sub: user.id,
        email: user.email,
        jti: randomUUID(),
        iat: Math.floor(new Date("2026-11-24T00:00:00.000Z").getTime() / 1_000),
        exp: Math.floor(new Date("2026-11-24T00:00:00.000Z").getTime() / 1_000) + 900,
        token_type: "access",
      },
      jwtConfig.accessSecret,
    );
    expect(harness.service.verifyAccessToken(wrongIssuer)).toBeNull();

    harness.advanceSeconds(901);
    expect(harness.service.verifyAccessToken(issued.accessToken)).toBeNull();
  });

  it("rotates refresh tokens and revokes the entire family on reuse detection", async () => {
    const harness = createHarness();
    const initial = await harness.service.login({
      email: user.email,
      password: "correct horse battery",
    });

    harness.advanceSeconds(60);
    const rotated = await harness.service.refresh(initial.refreshToken);
    expect(rotated).not.toBeNull();
    expect(harness.transactionOptions).toEqual([{ timeout: 20_000 }]);
    expect(rotated?.refreshToken).not.toBe(initial.refreshToken);
    expect(harness.refreshTokens).toHaveLength(2);
    expect(harness.refreshTokens[0]?.revokedAt).not.toBeNull();
    expect(harness.refreshTokens[0]?.replacedBy).toBe(harness.refreshTokens[1]?.id);

    // Replaying the already-rotated initial refresh token triggers reuse detection.
    const replay = await harness.service.refresh(initial.refreshToken);
    expect(replay).toBeNull();
    // Entire family is now revoked, so even the latest rotated token is rejected.
    expect(await harness.service.refresh(rotated?.refreshToken ?? "")).toBeNull();
  });

  it("revokes the refresh token family on logout and rejects expired refresh tokens", async () => {
    const harness = createHarness();
    const issued = await harness.service.login({
      email: user.email,
      password: "correct horse battery",
    });

    await harness.service.logout(issued.refreshToken);
    expect(await harness.service.refresh(issued.refreshToken)).toBeNull();

    const secondLogin = await harness.service.login({
      email: user.email,
      password: "correct horse battery",
    });
    harness.advanceSeconds(604_801);
    expect(await harness.service.refresh(secondLogin.refreshToken)).toBeNull();
  });

  it("returns one credential error for missing users and incorrect passwords", async () => {
    const harness = createHarness();
    const attempts = [
      harness.service.login({
        email: "absent@example.com",
        password: "incorrect password",
      }),
      harness.service.login({
        email: user.email,
        password: "incorrect password",
      }),
    ];

    for (const attempt of attempts) {
      await expect(attempt).rejects.toBeInstanceOf(InvalidCredentialsError);
    }
  });
});
