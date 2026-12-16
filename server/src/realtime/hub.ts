import type { Role } from "../repositories/types.js";

export type Room = "feed" | "config" | "admin";

export interface HubMessage {
  seq: number;
  type: string;
  room: Room;
  at: string;
  payload: unknown;
}

export function roomsForRole(role: Role): Room[] {
  if (role === "admin") return ["feed", "config", "admin"];
  if (role === "analyst") return ["feed", "config"];
  return ["feed"];
}

type Listener = (message: HubMessage) => void;

/**
 * Ordered broadcast with a replay buffer: every message gets a monotonic `seq`; a client that reconnects
 * sends its last `seq` and receives what it missed (or `complete: false` if the buffer no longer covers it).
 */
export class RealtimeHub {
  private readonly buffer: HubMessage[] = [];
  private seq = 0;
  private readonly listeners = new Set<Listener>();

  constructor(private readonly capacity = 1_000) {}

  get lastSeq(): number {
    return this.seq;
  }

  publish(room: Room, type: string, payload: unknown): HubMessage {
    this.seq += 1;
    const message: HubMessage = { seq: this.seq, type, room, at: new Date().toISOString(), payload };
    this.buffer.push(message);
    if (this.buffer.length > this.capacity) this.buffer.shift();
    for (const listener of this.listeners) listener(message);
    return message;
  }

  replay(since: number, rooms: Room[]): { messages: HubMessage[]; complete: boolean } {
    const oldest = this.buffer[0]?.seq ?? this.seq + 1;
    const complete = since >= oldest - 1 || since >= this.seq;
    const allowed = new Set(rooms);
    return { messages: this.buffer.filter((m) => m.seq > since && allowed.has(m.room)), complete };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
