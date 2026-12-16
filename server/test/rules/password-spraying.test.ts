import { describe, expect, it } from "vitest";
import { ev, loadRule, run } from "../helpers.js";

const rule = await loadRule("password-spraying");
const spray = (users: number, step: number) =>
  Array.from({ length: users }, (_, i) => ev({ t: i * step, source: "app", user: `user${i}` }));

describe("rule password-spraying (T1110.003)", () => {
  it("triggers when one IP fails on 20 distinct accounts (once per group of 10, merged later by the cooldown)", () => {
    const detections = run(rule, spray(20, 6));
    expect(detections).toHaveLength(2);
    expect(new Set(detections[0]?.events.map((e) => e.user)).size).toBe(10);
  });

  it("does not trigger on many failures against the same account (that is brute force)", () => {
    const events = Array.from({ length: 30 }, (_, i) => ev({ t: i, user: "admin" }));
    expect(run(rule, events)).toHaveLength(0);
  });

  it("does not trigger for four colleagues behind a shared NAT", () => {
    expect(run(rule, spray(4, 30))).toHaveLength(0);
  });

  it("edge case: exactly 10 distinct accounts within 5 minutes triggers, 9 does not", () => {
    expect(run(rule, spray(10, 33))).toHaveLength(1); // last one at 297 s
    expect(run(rule, spray(9, 33))).toHaveLength(0);
  });

  it("ignores failures without a user name", () => {
    const events = Array.from({ length: 12 }, (_, i) => ev({ t: i, user: null }));
    expect(run(rule, events)).toHaveLength(0);
  });
});
