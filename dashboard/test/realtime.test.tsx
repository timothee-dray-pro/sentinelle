import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RealtimeProvider, toFeedItem, useRealtime } from "../src/realtime/realtime";
import { alert, fakeSocketFactory, incident } from "./utils";

function Probe() {
  const { state, feed, lastSeq } = useRealtime();
  return (
    <div>
      <span data-testid="state">{state}</span>
      <span data-testid="seq">{lastSeq}</span>
      <ul>
        {feed.map((item) => (
          <li key={item.seq}>{item.type}</li>
        ))}
      </ul>
    </div>
  );
}

function setup() {
  const { factory, sockets } = fakeSocketFactory();
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <RealtimeProvider factory={factory}>
        <Probe />
      </RealtimeProvider>
    </QueryClientProvider>,
  );
  const first = sockets[0];
  if (!first) throw new Error("no socket");
  return { ...first, sockets };
}

describe("realtime", () => {
  it("maps hub messages to feed items", () => {
    expect(toFeedItem({ seq: 1, type: "alert:new", room: "feed", at: "", payload: alert() })?.type).toBe("alert:new");
    expect(toFeedItem({ seq: 2, type: "incident:update", room: "feed", at: "", payload: incident() })?.type).toBe("incident:update");
    expect(toFeedItem({ seq: 3, type: "rule:updated", room: "config", at: "", payload: {} })).toBeNull();
  });

  it("goes live, records messages once and resumes from the last sequence", () => {
    const { socket, auth } = setup();
    expect(screen.getByTestId("state")).toHaveTextContent("connecting");
    expect(auth()).toEqual({});

    act(() => {
      socket.serverEmit("connect");
      socket.serverEmit("hello", { seq: 40, resync: false });
    });
    expect(screen.getByTestId("state")).toHaveTextContent("live");
    expect(screen.getByTestId("seq")).toHaveTextContent("40");

    act(() => {
      socket.serverEmit("message", { seq: 41, type: "incident:new", room: "feed", at: "", payload: incident() });
      socket.serverEmit("message", { seq: 42, type: "alert:new", room: "feed", at: "", payload: alert() });
      socket.serverEmit("message", { seq: 42, type: "alert:new", room: "feed", at: "", payload: alert() }); // replayed twice
      socket.serverEmit("message", { seq: 30, type: "alert:new", room: "feed", at: "", payload: alert() }); // older than the cursor
    });
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["alert:new", "incident:new"]);

    act(() => {
      socket.serverEmit("disconnect");
    });
    expect(screen.getByTestId("state")).toHaveTextContent("offline");
    // On reconnection the client asks for what it missed.
    expect(auth()).toEqual({ lastSeq: 42 });
  });

  it("ignores hello on reconnection unless the server asks for a resync", () => {
    const { socket } = setup();
    act(() => {
      socket.serverEmit("hello", { seq: 5, resync: false });
      socket.serverEmit("message", { seq: 6, type: "alert:new", room: "feed", at: "", payload: alert() });
      socket.serverEmit("hello", { seq: 9, resync: false });
    });
    expect(screen.getByTestId("seq")).toHaveTextContent("6");
    act(() => {
      socket.serverEmit("hello", { seq: 2000, resync: true });
    });
    expect(screen.getByTestId("seq")).toHaveTextContent("2000");
  });
});
