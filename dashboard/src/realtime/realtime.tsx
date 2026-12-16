import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { io, type Socket } from "socket.io-client";
import type { Alert, HubMessage, Incident } from "../api/types";

export type ConnectionState = "connecting" | "live" | "offline";

export type FeedItem =
  | { seq: number; at: string; type: "alert:new" | "alert:update"; alert: Alert }
  | { seq: number; at: string; type: "incident:new" | "incident:update"; incident: Incident };

interface RealtimeContextValue {
  state: ConnectionState;
  feed: FeedItem[];
  lastSeq: number;
}

export type SocketFactory = (options: { auth: () => { lastSeq?: number } }) => Socket;

const RealtimeContext = createContext<RealtimeContextValue>({ state: "offline", feed: [], lastSeq: 0 });
const FEED_SIZE = 50;

const defaultFactory: SocketFactory = ({ auth }) =>
  io({
    path: "/socket.io",
    transports: ["websocket", "polling"],
    withCredentials: true,
    // Called on every (re)connection: the server replays what we missed since lastSeq.
    auth: (callback) => {
      callback(auth());
    },
  });

export function toFeedItem(message: HubMessage): FeedItem | null {
  if (message.type === "alert:new" || message.type === "alert:update") {
    return { seq: message.seq, at: message.at, type: message.type, alert: message.payload as Alert };
  }
  if (message.type === "incident:new" || message.type === "incident:update") {
    return { seq: message.seq, at: message.at, type: message.type, incident: message.payload as Incident };
  }
  return null;
}

/** Live connection to the server hub. Mounted only for authenticated users. */
export function RealtimeProvider({ children, factory = defaultFactory }: { children: ReactNode; factory?: SocketFactory }) {
  const client = useQueryClient();
  const [state, setState] = useState<ConnectionState>("connecting");
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [lastSeq, setLastSeq] = useState(0);
  const seqRef = useRef<number | null>(null);

  useEffect(() => {
    let invalidateTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleInvalidate = (all = false) => {
      if (invalidateTimer) return;
      invalidateTimer = setTimeout(() => {
        invalidateTimer = null;
        if (all) {
          void client.invalidateQueries();
          return;
        }
        for (const key of ["stats", "alerts", "incidents", "incident", "alert"]) void client.invalidateQueries({ queryKey: [key] });
      }, 300);
    };

    const socket = factory({ auth: () => (seqRef.current === null ? {} : { lastSeq: seqRef.current }) });
    socket.on("connect", () => {
      setState("live");
    });
    socket.on("disconnect", () => {
      setState("offline");
    });
    socket.on("connect_error", () => {
      setState("offline");
    });
    socket.on("hello", (hello: { seq: number; resync: boolean }) => {
      // First connection, or the replay buffer no longer covers the gap: reload everything.
      if (seqRef.current === null || hello.resync) {
        seqRef.current = hello.seq;
        setLastSeq(hello.seq);
        if (hello.resync) scheduleInvalidate(true);
      }
    });
    socket.on("message", (message: HubMessage) => {
      if (seqRef.current !== null && message.seq <= seqRef.current) return;
      seqRef.current = message.seq;
      setLastSeq(message.seq);
      if (message.type === "rule:updated") {
        void client.invalidateQueries({ queryKey: ["rules"] });
        void client.invalidateQueries({ queryKey: ["rule"] });
        return;
      }
      const item = toFeedItem(message);
      if (item) setFeed((current) => [item, ...current].slice(0, FEED_SIZE));
      scheduleInvalidate();
    });

    return () => {
      if (invalidateTimer) clearTimeout(invalidateTimer);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [client, factory]);

  const value = useMemo(() => ({ state, feed, lastSeq }), [state, feed, lastSeq]);
  return <RealtimeContext value={value}>{children}</RealtimeContext>;
}

export const useRealtime = () => useContext(RealtimeContext);
