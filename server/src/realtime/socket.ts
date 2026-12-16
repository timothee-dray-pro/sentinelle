import type { Server as HttpServer, IncomingMessage } from "node:http";
import type { RequestHandler } from "express";
import type { Logger } from "pino";
import { Server } from "socket.io";
import type { SessionUser } from "../http/session.js";
import { roomsForRole, type RealtimeHub } from "./hub.js";

type SessionRequest = IncomingMessage & { session?: { user?: SessionUser } };

/** Socket.IO bound to the HTTP session: only authenticated users connect, and only join their role's rooms. */
export function attachSocketServer(httpServer: HttpServer, hub: RealtimeHub, sessionMiddleware: RequestHandler, logger: Logger): Server {
  const io = new Server(httpServer, { path: "/socket.io", serveClient: false, cors: { origin: false } });
  io.engine.use(sessionMiddleware);

  io.use((socket, next) => {
    const user = (socket.request as SessionRequest).session?.user;
    if (!user) {
      next(new Error("non authentifié"));
      return;
    }
    (socket.data as { user?: SessionUser }).user = user;
    next();
  });

  io.on("connection", (socket) => {
    const user = (socket.data as { user: SessionUser }).user;
    const rooms = roomsForRole(user.role);
    for (const room of rooms) void socket.join(room);
    const auth = socket.handshake.auth as { lastSeq?: unknown };
    const lastSeq = typeof auth.lastSeq === "number" && auth.lastSeq >= 0 ? auth.lastSeq : null;
    if (lastSeq === null) {
      socket.emit("hello", { seq: hub.lastSeq, resync: false });
    } else {
      const { messages, complete } = hub.replay(lastSeq, rooms);
      socket.emit("hello", { seq: hub.lastSeq, resync: !complete, replayed: messages.length });
      for (const message of messages) socket.emit("message", message);
    }
    logger.debug({ user: user.email, rooms, lastSeq }, "socket connected");
  });

  hub.subscribe((message) => {
    io.to(message.room).emit("message", message);
  });
  return io;
}
