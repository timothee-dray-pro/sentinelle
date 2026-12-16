/**
 * End-to-end alert latency on the running Docker Compose stack, as the dashboard sees it:
 * simulator writes log lines -> agent tails and ships them -> server detects -> Socket.IO `alert:new`.
 * Usage: npm run latency -- [--runs 10] [--url http://127.0.0.1:8080]
 */
import { parseArgs } from "node:util";
import { performance } from "node:perf_hooks";
import { io } from "socket.io-client";

const { values } = parseArgs({
  options: {
    url: { type: "string", default: "http://127.0.0.1:8080" },
    runs: { type: "string", default: "10" },
    email: { type: "string", default: process.env.ANALYST_EMAIL ?? "analyste@example.com" },
    password: { type: "string", default: process.env.ANALYST_PASSWORD ?? "Demo-Analyst-Password-2026" },
  },
});
const base = values.url;
const headers = { "Content-Type": "application/json", "X-Requested-With": "sentinelle" };

const login = await fetch(`${base}/api/auth/login`, { method: "POST", headers, body: JSON.stringify({ email: values.email, password: values.password }) });
if (!login.ok) throw new Error(`login failed: ${login.status}`);
const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0] ?? "";

const socket = io(base, { transports: ["websocket"], extraHeaders: { Cookie: cookie } });
await new Promise((resolve) => socket.once("hello", resolve));

const scenarios = ["path-traversal", "sql-injection", "exfiltration"];
const samples: number[] = [];
for (let i = 0; i < Number(values.runs); i += 1) {
  const scenario = scenarios[i % scenarios.length] ?? "sql-injection";
  const start = performance.now();
  const response = await fetch(`${base}/api/simulator/scenarios/${scenario}/run`, { method: "POST", headers: { ...headers, Cookie: cookie }, body: "{}" });
  const run = (await response.json()) as { attacker_ip: string };
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => { reject(new Error(`no alert for ${scenario}`)); }, 15_000);
    const onMessage = (message: { type: string; payload: { ip?: string } }) => {
      if (message.type === "alert:new" && message.payload.ip === run.attacker_ip) {
        clearTimeout(timeout);
        socket.off("message", onMessage);
        resolve();
      }
    };
    socket.on("message", onMessage);
  });
  samples.push(performance.now() - start);
  await new Promise((resolve) => setTimeout(resolve, 300));
}
socket.close();
const sorted = [...samples].sort((a, b) => a - b);
const pick = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0;
console.log(`runs=${samples.length} p50=${pick(0.5).toFixed(0)} ms p95=${pick(0.95).toFixed(0)} ms max=${(sorted.at(-1) ?? 0).toFixed(0)} ms`);
