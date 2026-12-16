import { describe, expect, it } from "vitest";
import { ev, loadRule, run } from "../helpers.js";

const rule = await loadRule("brute-force");
const failures = (count: number, step: number, ip = "203.0.113.7") =>
  Array.from({ length: count }, (_, i) => ev({ t: i * step, ip, user: "root" }));

describe("rule brute-force (T1110)", () => {
  it("triggers on 15 SSH failures in 30 s from one IP", () => {
    const detections = run(rule, failures(15, 2));
    expect(detections).toHaveLength(1);
    expect(detections[0]?.groupKey).toBe("203.0.113.7");
    expect(detections[0]?.events).toHaveLength(10);
  });

  it("does not trigger on a user mistyping three times", () => {
    expect(run(rule, failures(3, 5))).toHaveLength(0);
  });

  it("does not mix failures from different IPs", () => {
    const events = [...failures(6, 1, "203.0.113.1"), ...failures(6, 1, "203.0.113.2")];
    expect(run(rule, events)).toHaveLength(0);
  });

  it("does not count successful logins", () => {
    const events = Array.from({ length: 12 }, (_, i) => ev({ t: i, status: "success" }));
    expect(run(rule, events)).toHaveLength(0);
  });

  it("edge case: exactly 10 failures within 60 s triggers, 9 does not", () => {
    expect(run(rule, failures(10, 6.5))).toHaveLength(1); // 0 s .. 58.5 s
    expect(run(rule, failures(9, 6.5))).toHaveLength(0);
  });

  it("edge case: 10 failures spread over more than 60 s do not trigger", () => {
    expect(run(rule, failures(10, 7))).toHaveLength(0); // 0 s .. 63 s
  });

  it("counts invalid-user probes as failures", () => {
    const events = Array.from({ length: 10 }, (_, i) => ev({ t: i, action: "invalid_user" }));
    expect(run(rule, events)).toHaveLength(1);
  });
});
