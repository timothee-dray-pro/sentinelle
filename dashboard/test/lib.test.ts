import { describe, expect, it } from "vitest";
import { api, ApiError, withQuery } from "../src/api/client";
import { formatDuration, formatRelative } from "../src/lib/format";
import { hasRole, mitreUrl } from "../src/lib/labels";
import { mockFetch } from "./utils";

describe("labels", () => {
  it("builds MITRE ATT&CK links for techniques and sub-techniques", () => {
    expect(mitreUrl("T1110")).toBe("https://attack.mitre.org/techniques/T1110/");
    expect(mitreUrl("T1110.003")).toBe("https://attack.mitre.org/techniques/T1110/003/");
  });

  it("orders roles reader < analyst < admin", () => {
    expect(hasRole("admin", "analyst")).toBe(true);
    expect(hasRole("analyst", "admin")).toBe(false);
    expect(hasRole("reader", "reader")).toBe(true);
    expect(hasRole(undefined, "reader")).toBe(false);
  });
});

describe("format", () => {
  const now = Date.parse("2026-12-16T12:00:00Z");
  it("formats relative times in French", () => {
    expect(formatRelative("2026-12-16T11:59:30Z", now)).toBe("il y a 30 secondes");
    expect(formatRelative("2026-12-16T11:55:00Z", now)).toBe("il y a 5 minutes");
    expect(formatRelative("2026-12-16T09:00:00Z", now)).toBe("il y a 3 heures");
    expect(formatRelative("2026-12-14T12:00:00Z", now)).toBe("avant-hier");
  });

  it("formats durations", () => {
    expect(formatDuration("2026-12-16T12:00:00Z", "2026-12-16T12:00:42Z")).toBe("42 s");
    expect(formatDuration("2026-12-16T12:00:00Z", "2026-12-16T12:03:00Z")).toBe("3 min");
    expect(formatDuration("2026-12-16T12:00:00Z", "2026-12-16T13:30:00Z")).toBe("1 h 30 min");
    expect(formatDuration("2026-12-16T12:00:10Z", "2026-12-16T12:00:00Z")).toBe("0 s");
  });
});

describe("api client", () => {
  it("drops empty query parameters", () => {
    expect(withQuery("/api/alerts", { severity: "high", ip: "", page: 2, rule: undefined })).toBe("/api/alerts?severity=high&page=2");
    expect(withQuery("/api/alerts")).toBe("/api/alerts");
  });

  it("sends the anti-CSRF header and JSON bodies", async () => {
    const calls = mockFetch(() => ({ body: { ok: true } }));
    await api.post("/api/rules/validate", { yaml: "id: x" });
    const headers = calls[0]?.init.headers as Record<string, string>;
    expect(headers["X-Requested-With"]).toBe("sentinelle");
    expect(headers["Content-Type"]).toBe("application/json");
    expect(calls[0]?.init.body).toBe('{"yaml":"id: x"}');
    expect(calls[0]?.init.credentials).toBe("same-origin");
  });

  it("turns error responses into ApiError with details, and 204 into undefined", async () => {
    mockFetch((url) =>
      url.pathname === "/api/x" ? { status: 400, body: { error: "requête invalide", details: [{ path: "status", message: "valeur inconnue" }] } } : { status: 204 },
    );
    const error = await api.patch("/api/x", {}).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(400);
    expect((error as ApiError).details[0]?.path).toBe("status");
    await expect(api.delete("/api/y")).resolves.toBeUndefined();
  });
});
