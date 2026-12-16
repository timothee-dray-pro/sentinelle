import { describe, expect, it } from "vitest";
import { loadRule, run, web } from "../helpers.js";

const rule = await loadRule("directory-scan");
const notFound = (count: number, step: number, prefix = "/admin") =>
  Array.from({ length: count }, (_, i) => web(`${prefix}${i}`, { t: i * step, status: "404" }));

describe("rule directory-scan (T1595.003)", () => {
  it("triggers on 40 distinct 404 paths in 10 seconds", () => {
    const detections = run(rule, notFound(40, 0.25));
    expect(detections.length).toBeGreaterThanOrEqual(1);
    expect(detections[0]?.rule.technique).toBe("T1595.003");
  });

  it("does not trigger on the same missing path requested repeatedly", () => {
    const events = Array.from({ length: 40 }, (_, i) => web("/favicon.ico", { t: i, status: "404" }));
    expect(run(rule, events)).toHaveLength(0);
  });

  it("does not trigger on a link checker finding 15 dead links", () => {
    expect(run(rule, notFound(15, 2))).toHaveLength(0);
  });

  it("edge case: exactly 20 distinct paths within 60 s triggers, 19 does not", () => {
    expect(run(rule, notFound(20, 3))).toHaveLength(1); // 0 s .. 57 s
    expect(run(rule, notFound(19, 3))).toHaveLength(0);
  });

  it("ignores successful responses", () => {
    const events = Array.from({ length: 30 }, (_, i) => web(`/page${i}`, { t: i }));
    expect(run(rule, events)).toHaveLength(0);
  });
});
