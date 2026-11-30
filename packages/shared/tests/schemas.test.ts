import { describe, expect, it } from "vitest";
import {
  ApiErrorSchema,
  CreateWorkspaceRequestSchema,
  DocumentUploadRequestSchema,
  LoginRequestSchema,
  RegisterRequestSchema,
} from "../src/index.js";

describe("shared request schemas", () => {
  it("normalizes email and rejects unknown registration fields", () => {
    expect(
      RegisterRequestSchema.parse({
        firstName: " Jamie ",
        lastName: " User ",
        email: "  User@Example.com ",
        password: "correct horse battery",
      }),
    ).toMatchObject({
      firstName: "Jamie",
      lastName: "User",
      email: "user@example.com",
    });
    expect(
      RegisterRequestSchema.safeParse({
        firstName: "Jamie",
        lastName: "User",
        email: "user@example.com",
        password: "correct horse battery",
        isAdmin: true,
      }).success,
    ).toBe(false);
    expect(
      RegisterRequestSchema.safeParse({
        firstName: " ",
        lastName: "User",
        email: "user@example.com",
        password: "correct horse battery",
      }).success,
    ).toBe(false);
    expect(
      RegisterRequestSchema.safeParse({
        firstName: "x".repeat(51),
        lastName: "User",
        email: "user@example.com",
        password: "correct horse battery",
      }).success,
    ).toBe(false);
    expect(
      RegisterRequestSchema.parse({
        firstName: " 王 ",
        lastName: "Élodie",
        email: "user@example.com",
        password: "correct horse battery",
      }),
    ).toMatchObject({ firstName: "王", lastName: "Élodie" });
    expect(
      RegisterRequestSchema.safeParse({
        firstName: "x".repeat(50),
        lastName: "User",
        email: "user@example.com",
        password: "correct horse battery",
      }).success,
    ).toBe(true);
  });

  it("requires a non-empty login password without imposing registration policy", () => {
    expect(
      LoginRequestSchema.safeParse({ email: "a@b.com", password: "x" }).success,
    ).toBe(true);
    expect(
      LoginRequestSchema.safeParse({ email: "a@b.com", password: "" }).success,
    ).toBe(false);
  });

  it("enforces workspace and upload bounds", () => {
    expect(CreateWorkspaceRequestSchema.safeParse({ name: " " }).success).toBe(false);
    expect(
      CreateWorkspaceRequestSchema.safeParse({ name: "x".repeat(121) }).success,
    ).toBe(false);
    expect(
      DocumentUploadRequestSchema.safeParse({
        filename: "file.pdf",
        mediaType: "application/pdf",
        byteSize: 4_000_000,
      }).success,
    ).toBe(true);
    expect(
      DocumentUploadRequestSchema.safeParse({
        filename: "file.pdf",
        mediaType: "application/pdf",
        byteSize: 4_000_001,
      }).success,
    ).toBe(false);
  });

  it("rejects malformed or secret-bearing API error shapes", () => {
    expect(
      ApiErrorSchema.safeParse({
        error: { code: "INTERNAL_ERROR", message: "Failed", requestId: "req-1" },
      }).success,
    ).toBe(true);
    expect(
      ApiErrorSchema.safeParse({
        error: {
          code: "INTERNAL_ERROR",
          message: "Failed",
          requestId: "req-1",
          stack: "private",
        },
      }).success,
    ).toBe(false);
  });
});
