import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearAuthSession,
  getStoredToken,
  getStoredUser,
  mediaUrl,
  sadaApi,
  saveAuthSession,
} from "@/lib/api";
import type { TokenResponse } from "@/types/sadaform";

const values = new Map<string, string>();
const storage = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => values.set(key, value),
  removeItem: (key: string) => values.delete(key),
};

const session: TokenResponse = {
  access_token: "test-token",
  token_type: "bearer",
  user: {
    id: "user-1",
    full_name: "Test User",
    email: "test@example.com",
    role: "APPLICANT",
  },
};

beforeEach(() => {
  values.clear();
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", storage);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("API client", () => {
  it("prepends https:// when NEXT_PUBLIC_API_URL omits the scheme", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_API_URL", "spectacular-serenity-production-f81284e1.up.railway.app/");
    const mod = await import("@/lib/api");
    expect(mod.API_BASE).toBe("https://spectacular-serenity-production-f81284e1.up.railway.app");

    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://spectacular-serenity-production-f81284e1.up.railway.app/");
    const modWithScheme = await import("@/lib/api");
    expect(modWithScheme.API_BASE).toBe(
      "https://spectacular-serenity-production-f81284e1.up.railway.app"
    );

    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("builds media URLs without changing absolute URLs", () => {
    expect(mediaUrl(null)).toBe("");
    expect(mediaUrl("/uploads/file.pdf")).toBe("http://127.0.0.1:8000/uploads/file.pdf");
    expect(mediaUrl("uploads/file.pdf")).toBe("http://127.0.0.1:8000/uploads/file.pdf");
    expect(mediaUrl("https://cdn.example.com/file.pdf")).toBe(
      "https://cdn.example.com/file.pdf"
    );
    expect(mediaUrl("//cdn.example.com/file.pdf")).toBe("//cdn.example.com/file.pdf");
  });

  it("returns null when stored user JSON is malformed", () => {
    values.set("sadaform_user", "{malformed");
    expect(getStoredUser()).toBeNull();
  });

  it("saves and clears the authenticated session", () => {
    saveAuthSession(session);

    expect(getStoredToken()).toBe("test-token");
    expect(getStoredUser()).toEqual(session.user);

    clearAuthSession();

    expect(getStoredToken()).toBeNull();
    expect(getStoredUser()).toBeNull();
  });

  it("sends login credentials as JSON and attaches a stored bearer token", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(session), {
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);
    saveAuthSession(session);

    await expect(sadaApi.login("test@example.com", "secret")).resolves.toEqual(session);

    const [url, init] = fetchMock.mock.calls[0];
    const headers = new Headers(init?.headers);
    expect(url).toBe("http://127.0.0.1:8000/api/auth/login");
    expect(headers.get("Authorization")).toBe("Bearer test-token");
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init?.body))).toEqual({
      email: "test@example.com",
      password: "secret",
    });
  });

  it("leaves multipart content type to the browser and reports API error details", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response("{}", { headers: { "Content-Type": "application/json" } })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Invalid credentials" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    await sadaApi.startSubmission("template-1");

    const [, init] = fetchMock.mock.calls[0];
    expect(init?.body).toBeInstanceOf(FormData);
    expect(new Headers(init?.headers).has("Content-Type")).toBe(false);
    await expect(sadaApi.login("test@example.com", "wrong")).rejects.toThrow(
      "Invalid credentials"
    );
  });

  it("recovers from 401 on non-auth endpoints by creating a fresh guest session and retrying", async () => {
    const freshGuest: TokenResponse = {
      access_token: "fresh-guest-token",
      token_type: "bearer",
      user: {
        id: "guest-2",
        full_name: "Guest Citizen (ABCD)",
        email: "guest_abcd@guest.sadaform.pk",
        role: "APPLICANT",
      },
    };
    saveAuthSession(session);

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: "Could not validate authentication token" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(freshGuest), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(sadaApi.listCustomDocuments()).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[1][0]).toBe("http://127.0.0.1:8000/api/auth/guest");
    expect(new Headers(fetchMock.mock.calls[2][1]?.headers).get("Authorization")).toBe(
      "Bearer fresh-guest-token"
    );
    expect(getStoredToken()).toBe("fresh-guest-token");
    expect(getStoredUser()).toEqual(freshGuest.user);
  });

  it("redirects to home when 401 guest recovery fails", async () => {
    const locationMock = { href: "/document-studio" };
    vi.stubGlobal("window", { location: locationMock });
    saveAuthSession(session);

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(sadaApi.listCustomDocuments()).rejects.toThrow(
      "Session expired. Please sign in or continue as guest."
    );
    expect(getStoredToken()).toBeNull();
    expect(locationMock.href).toBe("/");
  });
});
