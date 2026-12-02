// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import SignupPage from "../src/app/signup/page.js";
import LoginPage from "../src/app/login/page.js";
import LegacyAppRoute from "../src/app/app/page.js";
import { AppEntry } from "../src/features/app/app-entry.js";

const { replace, redirect } = vi.hoisted(() => ({
  replace: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  redirect,
}));

const createdUser = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "jamie@example.com",
  firstName: "Jamie",
  lastName: "Example",
};
const inviteToken = "a".repeat(48);

function response(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
  redirect.mockReset();
  window.history.replaceState({}, "", "/");
});

describe("registration UI", () => {
  it("submits names and redirects to login without authenticating", async () => {
    window.history.replaceState({}, "", `/signup#invite=${inviteToken}`);
    let submittedBody: unknown;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/v1/auth/me" || url === "/api/v1/auth/refresh") {
        return response(401, {
          error: {
            code: "UNAUTHENTICATED",
            message: "Sign-in is required.",
            requestId: "test-request",
          },
        });
      }
      if (url === "/api/v1/auth/register") {
        submittedBody = JSON.parse(String(init?.body));
        return response(201, createdUser);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<SignupPage />);
    fireEvent.change(await screen.findByLabelText("First name"), {
      target: { value: "Jamie" },
    });
    fireEvent.change(screen.getByLabelText("Last name"), {
      target: { value: "Example" },
    });
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "jamie@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "correct horse battery" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith(
        `/login?registered=1#invite=${inviteToken}`,
      );
    });
    expect(submittedBody).toEqual({
      firstName: "Jamie",
      lastName: "Example",
      email: "jamie@example.com",
      password: "correct horse battery",
    });
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("shows a sign-in success message after redirecting to login", async () => {
    window.history.replaceState({}, "", "/login?registered=1");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (
        String(input) === "/api/v1/auth/me" ||
        String(input) === "/api/v1/auth/refresh"
      ) {
        return response(401, {
          error: {
            code: "UNAUTHENTICATED",
            message: "Sign-in is required.",
            requestId: "test-request",
          },
        });
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<LoginPage />);

    expect(
      await screen.findByText(
        "Your account was created. Sign in with your new account.",
      ),
    ).toBeTruthy();
  });

  it("keeps an invite on the login route through successful login", async () => {
    window.history.replaceState({}, "", `/login#invite=${inviteToken}`);
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/v1/auth/me" || url === "/api/v1/auth/refresh") {
        return response(401, {
          error: {
            code: "UNAUTHENTICATED",
            message: "Sign-in is required.",
            requestId: "test-request",
          },
        });
      }
      if (url === "/api/v1/auth/login") {
        return response(200, createdUser);
      }
      throw new Error(`Unexpected request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<LoginPage />);
    fireEvent.change(await screen.findByLabelText("Email address"), {
      target: { value: "jamie@example.com" },
    });
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "correct horse battery" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith(`/dashboard#invite=${inviteToken}`);
    });
  });

  it("redirects legacy /app requests to /dashboard", () => {
    LegacyAppRoute();
    expect(redirect).toHaveBeenCalledWith("/dashboard");
  });

  it("protects the dashboard route for signed-out users", async () => {
    window.history.replaceState({}, "", "/dashboard#view=overview");
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      if (
        String(input) === "/api/v1/auth/me" ||
        String(input) === "/api/v1/auth/refresh"
      ) {
        return response(401, {
          error: {
            code: "UNAUTHENTICATED",
            message: "Sign-in is required.",
            requestId: "test-request",
          },
        });
      }
      throw new Error(`Unexpected request: ${String(input)}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<AppEntry />);

    await waitFor(() => {
      expect(replace).toHaveBeenCalledWith("/login#view=overview");
    });
  });
});
