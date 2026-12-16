import { describe, expect, it } from "vitest";
import { ev, loadRule, run } from "../helpers.js";

const rule = await loadRule("success-after-failures");
const attempt = (failures: number, step: number, successAt: number, ip = "203.0.113.9") => [
  ...Array.from({ length: failures }, (_, i) => ev({ t: i * step, ip, user: "deploy" })),
  ev({ t: successAt, ip, user: "deploy", status: "success" }),
];

describe("rule success-after-failures (T1078)", () => {
  it("triggers on 7 failures followed by a success", () => {
    const detections = run(rule, attempt(7, 4, 40));
    expect(detections).toHaveLength(1);
    expect(detections[0]?.events).toHaveLength(8);
    expect(detections[0]?.trigger.status).toBe("success");
  });

  it("does not trigger on failures without a success", () => {
    expect(run(rule, attempt(7, 4, 40).slice(0, 7))).toHaveLength(0);
  });

  it("does not trigger on a typo followed by a success", () => {
    expect(run(rule, attempt(2, 5, 15))).toHaveLength(0);
  });

  it("does not trigger when the success comes from another IP", () => {
    const events = [...attempt(6, 2, 20).slice(0, 6), ev({ t: 20, ip: "192.0.2.4", status: "success" })];
    expect(run(rule, events)).toHaveLength(0);
  });

  it("edge case: exactly 5 failures then a success triggers, 4 does not", () => {
    expect(run(rule, attempt(5, 10, 60))).toHaveLength(1);
    expect(run(rule, attempt(4, 10, 60))).toHaveLength(0);
  });

  it("edge case: failures older than the 5 minute window are forgotten", () => {
    expect(run(rule, attempt(5, 10, 400))).toHaveLength(0);
  });
});
