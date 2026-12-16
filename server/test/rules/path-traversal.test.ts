import { describe, expect, it } from "vitest";
import { loadRule, run, web } from "../helpers.js";

const rule = await loadRule("path-traversal");
const fires = (path: string) => run(rule, [web(path)]).length === 1;

describe("rule path-traversal (T1083)", () => {
  it.each([
    "/download?file=../../../../etc/passwd",
    "/static/..%2f..%2f..%2fetc%2fshadow",
    "/%2e%2e/%2e%2e/etc/hosts",
    "/%2E%2E/%2E%2E/etc/hosts",
    "/export?path=..\\..\\windows\\win.ini",
    "/files/%252e%252e/%252e%252e/etc/passwd",
    "/assets/..%5c..%5cboot.ini",
  ])("triggers on %s", (path) => {
    expect(fires(path)).toBe(true);
  });

  it.each(["/catalogue", "/blog/2026/12/retour-sur-l-annee--partie-1", "/docs/v1..v2/changelog", "/file...txt"])(
    "does not trigger on %s",
    (path) => {
      expect(fires(path)).toBe(false);
    },
  );

  it("edge case: a single ../ segment is enough", () => {
    expect(fires("/img/../logo.png")).toBe(true);
  });
});
