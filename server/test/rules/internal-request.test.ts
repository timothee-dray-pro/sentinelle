import { describe, expect, it } from "vitest";
import { ev, loadRule, run } from "../helpers.js";

const rule = await loadRule("internal-request");
const outbound = (destIp: string | null) =>
  ev({ source: "app", action: "outbound_request", status: "success", meta: destIp === null ? {} : { dest_ip: destIp } });

describe("rule internal-request (T1090)", () => {
  it.each(["169.254.169.254", "10.0.0.12", "172.16.0.8", "192.168.10.5", "127.0.0.1", "::1", "fd12:3456::1"])(
    "triggers on a request to %s",
    (ip) => {
      expect(run(rule, [outbound(ip)])).toHaveLength(1);
    },
  );

  it.each(["192.0.2.200", "198.51.100.200", "2001:db8::1"])("does not trigger on a public destination %s", (ip) => {
    expect(run(rule, [outbound(ip)])).toHaveLength(0);
  });

  it("edge case: 172.15.255.255 and 172.32.0.0 are just outside 172.16.0.0/12", () => {
    expect(run(rule, [outbound("172.15.255.255")])).toHaveLength(0);
    expect(run(rule, [outbound("172.32.0.0")])).toHaveLength(0);
    expect(run(rule, [outbound("172.31.255.255")])).toHaveLength(1);
  });

  it("does not trigger without a destination or with a malformed one", () => {
    expect(run(rule, [outbound(null)])).toHaveLength(0);
    expect(run(rule, [outbound("not-an-ip")])).toHaveLength(0);
  });

  it("does not trigger on inbound web requests", () => {
    expect(run(rule, [ev({ source: "web", action: "http_request", meta: { dest_ip: "10.0.0.1" } })])).toHaveLength(0);
  });
});
