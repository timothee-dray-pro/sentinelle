import type { SecurityEvent } from "../domain/event.js";
import type { Rule } from "../domain/rule.js";
import { compileFilter, readField, type EventPredicate } from "./filter.js";

/** A rule that just fired: the events that satisfied it, and the event that completed the condition. */
export interface Detection {
  rule: Rule;
  groupKey: string;
  events: SecurityEvent[];
  trigger: SecurityEvent;
}

interface Entry {
  time: number;
  event: SecurityEvent;
  value?: string;
}

const MAX_ENTRIES_PER_KEY = 5_000;
const SWEEP_EVERY = 2_000;

class CompiledRule {
  readonly where: EventPredicate;
  readonly then: EventPredicate | null;
  readonly windowMs: number;
  private readonly windows = new Map<string, Entry[]>();

  constructor(readonly rule: Rule) {
    this.where = compileFilter(rule.condition.where);
    this.then = rule.condition.type === "sequence" ? compileFilter(rule.condition.then) : null;
    this.windowMs = rule.window * 1000;
  }

  private groupKey(event: SecurityEvent): string | null {
    const value = readField(event, this.rule.group_by);
    if (value === null || value === undefined || value === "") {
      return this.rule.condition.type === "match" ? "inconnu" : null;
    }
    return String(value);
  }

  private window(key: string, now: number): Entry[] {
    const entries = this.windows.get(key) ?? [];
    const cutoff = now - this.windowMs;
    let drop = 0;
    while (drop < entries.length && (entries[drop]?.time ?? 0) < cutoff) drop += 1;
    if (drop > 0) entries.splice(0, drop);
    if (entries.length > MAX_ENTRIES_PER_KEY) entries.splice(0, entries.length - MAX_ENTRIES_PER_KEY);
    this.windows.set(key, entries);
    return entries;
  }

  process(event: SecurityEvent): Detection | null {
    const { condition, threshold } = this.rule;
    const now = event.timestamp.getTime();

    if (condition.type === "sequence") {
      if (this.where(event)) {
        const key = this.groupKey(event);
        if (key !== null) this.window(key, now).push({ time: now, event });
        return null;
      }
      if (this.then?.(event)) {
        const key = this.groupKey(event);
        if (key === null) return null;
        const failures = this.window(key, now);
        if (failures.length >= threshold) {
          const events = [...failures.map((entry) => entry.event), event];
          this.windows.delete(key);
          return { rule: this.rule, groupKey: key, events, trigger: event };
        }
      }
      return null;
    }

    if (!this.where(event)) return null;
    const key = this.groupKey(event);
    if (key === null) return null;
    if (condition.type === "match") return { rule: this.rule, groupKey: key, events: [event], trigger: event };

    const entries = this.window(key, now);
    if (condition.type === "threshold") {
      entries.push({ time: now, event });
      if (entries.length < threshold) return null;
    } else {
      const value = readField(event, condition.field);
      if (value === null || value === undefined || value === "") return null;
      entries.push({ time: now, event, value: String(value) });
      if (new Set(entries.map((entry) => entry.value)).size < threshold) return null;
    }
    const events = entries.map((entry) => entry.event);
    this.windows.delete(key); // reset: the next detection needs a fresh set of events
    return { rule: this.rule, groupKey: key, events, trigger: event };
  }

  sweep(now: number): void {
    for (const [key, entries] of this.windows) {
      const last = entries[entries.length - 1];
      if (!last || last.time < now - this.windowMs) this.windows.delete(key);
    }
  }
}

/** Evaluates every enabled rule against each event, using event time (ADR 0012). */
export class RuleEngine {
  private compiled: CompiledRule[] = [];
  private processed = 0;

  constructor(rules: Rule[] = []) {
    this.setRules(rules);
  }

  setRules(rules: Rule[]): void {
    this.compiled = rules.filter((rule) => rule.enabled).map((rule) => new CompiledRule(rule));
  }

  get rules(): Rule[] {
    return this.compiled.map((compiled) => compiled.rule);
  }

  process(event: SecurityEvent): Detection[] {
    this.processed += 1;
    if (this.processed % SWEEP_EVERY === 0) {
      for (const compiled of this.compiled) compiled.sweep(event.timestamp.getTime());
    }
    const detections: Detection[] = [];
    for (const compiled of this.compiled) {
      const detection = compiled.process(event);
      if (detection) detections.push(detection);
    }
    return detections;
  }
}
