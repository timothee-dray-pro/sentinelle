import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { EventEmitter } from "node:events";
import type { ReactElement } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import type { Socket } from "socket.io-client";
import { vi } from "vitest";
import type { Alert, Incident, SessionUser } from "../src/api/types";
import { AuthProvider } from "../src/auth/auth";
import type { SocketFactory } from "../src/realtime/realtime";
import { ThemeProvider } from "../src/theme/theme";

export type Handler = (url: URL, init: RequestInit) => { status?: number; body?: unknown } | undefined;

/** Replaces fetch with a router over the given handlers; unknown routes answer 404. */
export function mockFetch(handler: Handler) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const fetchMock = vi.fn((input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), "http://localhost");
    calls.push({ url, init });
    const result = handler(url, init) ?? { status: 404, body: { error: "introuvable" } };
    const status = result.status ?? 200;
    return Promise.resolve(new Response(status === 204 ? null : JSON.stringify(result.body ?? {}), { status, headers: { "Content-Type": "application/json" } }));
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

export const users: Record<"admin" | "analyst" | "reader", SessionUser> = {
  admin: { id: "u-admin", email: "admin@example.com", displayName: "Admin", role: "admin" },
  analyst: { id: "u-analyst", email: "analyste@example.com", displayName: "Analyste SOC", role: "analyst" },
  reader: { id: "u-reader", email: "lecteur@example.com", displayName: "Lecteur", role: "reader" },
};

export function renderWithProviders(ui: ReactElement, { route = "/", path = "*" }: { route?: string; path?: string } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[route]}>
            <Routes>
              <Route path={path} element={ui} />
              <Route path="/login" element={<p>page de connexion</p>} />
            </Routes>
          </MemoryRouter>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

/** Minimal Socket.IO client stand-in driven by the test. */
export class FakeSocket extends EventEmitter {
  disconnected = false;
  serverEmit(event: string, payload?: unknown) {
    super.emit(event, payload);
  }
  disconnect() {
    this.disconnected = true;
    return this;
  }
}

export function fakeSocketFactory() {
  const sockets: { socket: FakeSocket; auth: () => { lastSeq?: number } }[] = [];
  const factory: SocketFactory = ({ auth }) => {
    const socket = new FakeSocket();
    sockets.push({ socket, auth });
    return socket as unknown as Socket;
  };
  return { factory, sockets };
}

export const alert = (overrides: Partial<Alert> = {}): Alert => ({
  id: "a-1",
  ruleId: "brute-force",
  ruleTitle: "Brute force SSH / web",
  severity: "high",
  technique: "T1110",
  groupBy: "ip",
  groupKey: "203.0.113.7",
  ip: "203.0.113.7",
  user: null,
  host: "web-01",
  eventCount: 12,
  occurrences: 1,
  firstSeen: "2026-12-16T10:00:00.000Z",
  lastSeen: "2026-12-16T10:00:40.000Z",
  triggeredAt: "2026-12-16T10:00:40.000Z",
  score: 65,
  scoreBreakdown: { severity: 60, occurrences: 5, reputation: 0, total: 65 },
  incidentId: "i-1",
  ...overrides,
});

export const incident = (overrides: Partial<Incident> = {}): Incident => ({
  id: "i-1",
  key: "203.0.113.7",
  title: "Brute force SSH / web — 203.0.113.7",
  status: "open",
  severity: "high",
  score: 65,
  critical: false,
  alertIds: ["a-1"],
  ruleIds: ["brute-force"],
  techniques: ["T1110"],
  alertCount: 1,
  firstSeen: "2026-12-16T10:00:00.000Z",
  lastSeen: "2026-12-16T10:00:40.000Z",
  ...overrides,
});
