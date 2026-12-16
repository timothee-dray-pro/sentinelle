import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { io as connect, type Socket } from "socket.io-client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { attachSocketServer } from "../src/realtime/socket.js";
import { authFailures, buildTestApp, USERS, type TestApp } from "./app-helpers.js";

interface Message {
  seq: number;
  type: string;
  payload: Record<string, unknown>;
}

let t: TestApp;
let server: Server;
let url: string;
const sockets: Socket[] = [];

beforeEach(async () => {
  t = await buildTestApp();
  server = createServer(t.app);
  attachSocketServer(server, t.hub, t.sessionMiddleware, t.logger);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.close();
  await new Promise((resolve) => server.close(resolve));
});

async function cookieFor(role: keyof typeof USERS): Promise<string> {
  const response = await request(url).post("/api/auth/login").set("X-Requested-With", "sentinelle").send(USERS[role]);
  return String(response.headers["set-cookie"]).split(";")[0] ?? "";
}

function open(cookie: string | null, auth: Record<string, unknown> = {}): Promise<{ socket: Socket; messages: Message[]; hello: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const messages: Message[] = [];
    const socket = connect(url, { transports: ["websocket"], extraHeaders: cookie ? { Cookie: cookie } : {}, auth, reconnection: false, forceNew: true });
    sockets.push(socket);
    socket.on("message", (message: Message) => messages.push(message));
    socket.on("hello", (hello: Record<string, unknown>) => {
      resolve({ socket, messages, hello });
    });
    socket.on("connect_error", reject);
  });
}

const waitFor = async (predicate: () => boolean, timeout = 3000) => {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeout) throw new Error("timeout");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

const ingest = (events: unknown[]) => request(url).post("/api/events").set("Authorization", `Bearer ${t.agentKey}`).send({ events });

describe("real-time channel", () => {
  it("refuses unauthenticated sockets", async () => {
    await expect(open(null)).rejects.toThrow("non authentifié");
  });

  it("pushes new incidents and alerts to authenticated clients within the ingestion request", async () => {
    const { messages } = await open(await cookieFor("reader"));
    const started = Date.now();
    await ingest(authFailures(10));
    await waitFor(() => messages.some((m) => m.type === "alert:new"));
    expect(Date.now() - started).toBeLessThan(2000);
    expect(messages.map((m) => m.type)).toEqual(["incident:new", "alert:new"]);
    expect(messages[1]?.payload).toMatchObject({ ruleId: "brute-force", ip: "203.0.113.7" });
  });

  it("keeps configuration events out of the reader room", async () => {
    const reader = await open(await cookieFor("reader"));
    const analyst = await open(await cookieFor("analyst"));
    t.hub.publish("config", "rule:updated", { id: "brute-force" });
    t.hub.publish("admin", "agent-key:created", { id: "k" });
    t.hub.publish("feed", "incident:update", { id: "i" });
    await waitFor(() => reader.messages.length === 1 && analyst.messages.length === 2);
    expect(reader.messages.map((m) => m.type)).toEqual(["incident:update"]);
    expect(analyst.messages.map((m) => m.type)).toEqual(["rule:updated", "incident:update"]);
  });

  it("replays missed messages after a reconnection, filtered by role", async () => {
    const cookie = await cookieFor("reader");
    const first = await open(cookie);
    t.hub.publish("feed", "incident:new", { id: "a" });
    await waitFor(() => first.messages.length === 1);
    const lastSeq = first.messages[0]!.seq;
    first.socket.close();

    t.hub.publish("feed", "incident:new", { id: "b" });
    t.hub.publish("config", "rule:updated", { id: "r" });
    t.hub.publish("feed", "alert:new", { id: "c" });

    const again = await open(cookie, { lastSeq });
    await waitFor(() => again.messages.length === 2);
    expect(again.hello).toMatchObject({ resync: false, replayed: 2 });
    expect(again.messages.map((m) => m.payload.id)).toEqual(["b", "c"]);
  });

  it("asks for a full resync when the buffer no longer covers the gap", async () => {
    for (let i = 0; i < 1005; i += 1) t.hub.publish("feed", "x", { i });
    const { hello } = await open(await cookieFor("reader"), { lastSeq: 1 });
    expect(hello.resync).toBe(true);
  });
});
