import { randomBytes, randomUUID } from "node:crypto";
import type { AuthRepository } from "@flowpilot/db/repositories";
import {
  LoginRequestSchema,
  RegisterRequestSchema,
  type LoginRequest,
  type RegisterRequest,
  type User,
} from "@flowpilot/shared";
import {
  hashRefreshToken,
  signJwt,
  verifyAccessJwt,
  verifyRefreshJwt,
} from "./token.js";
import type { PasswordHasher } from "./password.js";
import type { AuthService, IssuedAuthTokens } from "../../services/contracts.js";

export interface JwtAuthConfig {
  readonly accessSecret: string;
  readonly refreshSecret: string;
  readonly issuer: string;
  readonly audience: string;
  readonly accessTtlSeconds: number;
  readonly refreshTtlSeconds: number;
}

export class InvalidCredentialsError extends Error {
  constructor() {
    super("Email or password is incorrect.");
    this.name = "InvalidCredentialsError";
  }
}

export function createAuthService(
  repository: AuthRepository,
  passwordHasher: PasswordHasher,
  jwtConfig: JwtAuthConfig,
  options: {
    readonly now?: () => Date;
    readonly createId?: () => string;
  } = {},
): AuthService {
  const now = options.now ?? (() => new Date());
  const createId = options.createId ?? randomUUID;
  const dummyPasswordHash = passwordHasher.hash(randomBytes(32).toString("base64url"));

  const buildTokens = (
    user: User,
    familyId: string,
    refreshJti: string,
    issuedAtDate: Date,
  ): {
    readonly accessToken: string;
    readonly refreshToken: string;
    readonly refreshExpiresAt: Date;
  } => {
    const iat = Math.floor(issuedAtDate.getTime() / 1_000);
    const accessToken = signJwt(
      {
        iss: jwtConfig.issuer,
        aud: jwtConfig.audience,
        sub: user.id,
        email: user.email,
        jti: createId(),
        iat,
        exp: iat + jwtConfig.accessTtlSeconds,
        token_type: "access",
      },
      jwtConfig.accessSecret,
    );
    const refreshToken = signJwt(
      {
        iss: jwtConfig.issuer,
        aud: jwtConfig.audience,
        sub: user.id,
        jti: refreshJti,
        familyId,
        iat,
        exp: iat + jwtConfig.refreshTtlSeconds,
        token_type: "refresh",
      },
      jwtConfig.refreshSecret,
    );
    const refreshExpiresAt = new Date((iat + jwtConfig.refreshTtlSeconds) * 1_000);
    return { accessToken, refreshToken, refreshExpiresAt };
  };

  return {
    async register(input: RegisterRequest): Promise<User> {
      const request = RegisterRequestSchema.parse(input);
      const passwordHash = await passwordHasher.hash(request.password);
      return repository.createUser({
        firstName: request.firstName,
        lastName: request.lastName,
        email: request.email,
        passwordHash,
      });
    },

    async login(input: LoginRequest): Promise<IssuedAuthTokens> {
      const request = LoginRequestSchema.parse(input);
      const existing = await repository.findUserByEmail(request.email);
      if (!existing) {
        await passwordHasher.verify(request.password, await dummyPasswordHash);
        throw new InvalidCredentialsError();
      }
      if (!(await passwordHasher.verify(request.password, existing.passwordHash))) {
        throw new InvalidCredentialsError();
      }
      const user: User = {
        id: existing.id,
        email: existing.email,
        firstName: existing.firstName,
        lastName: existing.lastName,
      };
      const issuedAt = now();
      const familyId = createId();
      const refreshJti = createId();
      const tokens = buildTokens(user, familyId, refreshJti, issuedAt);
      await repository.createRefreshToken(user.id, {
        id: refreshJti,
        familyId,
        tokenHash: hashRefreshToken(tokens.refreshToken),
        expiresAt: tokens.refreshExpiresAt,
      });
      return {
        user,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
      };
    },

    async refresh(rawRefreshToken: string): Promise<IssuedAuthTokens | null> {
      const currentTime = now();
      const verified = verifyRefreshJwt(rawRefreshToken, {
        secret: jwtConfig.refreshSecret,
        issuer: jwtConfig.issuer,
        audience: jwtConfig.audience,
        now: currentTime,
      });
      if (!verified) return null;

      const newRefreshJti = createId();
      const iat = Math.floor(currentTime.getTime() / 1_000);
      const newRefreshToken = signJwt(
        {
          iss: jwtConfig.issuer,
          aud: jwtConfig.audience,
          sub: verified.sub,
          jti: newRefreshJti,
          familyId: verified.familyId,
          iat,
          exp: iat + jwtConfig.refreshTtlSeconds,
          token_type: "refresh",
        },
        jwtConfig.refreshSecret,
      );
      const newExpiresAt = new Date((iat + jwtConfig.refreshTtlSeconds) * 1_000);

      const rotation = await repository.rotateRefreshToken({
        tokenHash: hashRefreshToken(rawRefreshToken),
        newToken: {
          id: newRefreshJti,
          tokenHash: hashRefreshToken(newRefreshToken),
          expiresAt: newExpiresAt,
        },
        now: currentTime,
      });
      if (rotation.kind !== "rotated") {
        return null;
      }

      const accessToken = signJwt(
        {
          iss: jwtConfig.issuer,
          aud: jwtConfig.audience,
          sub: rotation.user.id,
          email: rotation.user.email,
          jti: createId(),
          iat,
          exp: iat + jwtConfig.accessTtlSeconds,
          token_type: "access",
        },
        jwtConfig.accessSecret,
      );

      return {
        user: rotation.user,
        accessToken,
        refreshToken: newRefreshToken,
      };
    },

    verifyAccessToken(rawAccessToken: string): User | null {
      const claims = verifyAccessJwt(rawAccessToken, {
        secret: jwtConfig.accessSecret,
        issuer: jwtConfig.issuer,
        audience: jwtConfig.audience,
        now: now(),
      });
      if (!claims) return null;
      return {
        id: claims.sub,
        email: claims.email,
        firstName: null,
        lastName: null,
      };
    },

    async logout(rawRefreshToken: string | undefined): Promise<void> {
      if (!rawRefreshToken) return;
      await repository.revokeRefreshToken(hashRefreshToken(rawRefreshToken), now());
    },
  };
}
