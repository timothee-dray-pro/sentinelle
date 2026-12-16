import { describe, expect, it } from "vitest";
import { loadConfig, PLACEHOLDER_SESSION_SECRET } from "../src/config.js";

describe("configuration", () => {
  it("generates a session secret when none is provided and ignores empty variables", () => {
    const config = loadConfig({ SESSION_SECRET: "", ADMIN_PASSWORD: "", PORT: "4001" });
    expect(config.sessionSecretGenerated).toBe(true);
    expect(config.SESSION_SECRET).toHaveLength(64);
    expect(config.ADMIN_PASSWORD).toBeUndefined();
    expect(config.PORT).toBe(4001);
    expect(config.COOKIE_SECURE).toBe(false);
  });

  it("refuses the example secret in production and validates formats", () => {
    expect(() => loadConfig({ NODE_ENV: "production", SESSION_SECRET: PLACEHOLDER_SESSION_SECRET })).toThrow(".env.example");
    expect(() => loadConfig({ AGENT_BOOTSTRAP_KEY: "not-a-key" })).toThrow();
    expect(() => loadConfig({ ADMIN_PASSWORD: "short" })).toThrow();
    expect(loadConfig({ COOKIE_SECURE: "true", SESSION_SECRET: "x".repeat(40) }).COOKIE_SECURE).toBe(true);
  });
});
