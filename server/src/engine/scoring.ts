import type { ScoreBreakdown } from "../domain/alert.js";
import type { Severity } from "../domain/rule.js";

export const severityBase: Record<Severity, number> = { low: 20, medium: 40, high: 60, critical: 80 };
const REPUTATION_TTL_MS = 24 * 3600 * 1000;

interface Reputation {
  alerts: number;
  rules: Set<string>;
  lastSeen: number;
}

/** In-memory IP reputation: every alert raises the IP's reputation, which decays after 24 h of silence. */
export class IpReputation {
  private readonly entries = new Map<string, Reputation>();

  /** Bonus (0-20) for the alerts *already* seen from this IP, before recording the new one. */
  bonus(ip: string | null, now: number): number {
    if (!ip) return 0;
    const entry = this.entries.get(ip);
    if (!entry || now - entry.lastSeen > REPUTATION_TTL_MS) return 0;
    return Math.min(20, 2 * entry.alerts + 5 * (entry.rules.size - 1));
  }

  record(ip: string | null, ruleId: string, now: number): void {
    if (!ip) return;
    let entry = this.entries.get(ip);
    if (!entry || now - entry.lastSeen > REPUTATION_TTL_MS) {
      entry = { alerts: 0, rules: new Set(), lastSeen: now };
      this.entries.set(ip, entry);
    }
    entry.alerts += 1;
    entry.rules.add(ruleId);
    entry.lastSeen = now;
  }

  get size(): number {
    return this.entries.size;
  }
}

/** Score 0-100 = rule severity + repetition (log scale) + source IP reputation. */
export function computeScore(severity: Severity, occurrences: number, reputation: number): ScoreBreakdown {
  const base = severityBase[severity];
  const repeat = Math.min(15, Math.round(5 * Math.log2(Math.max(1, occurrences))));
  const rep = Math.max(0, Math.min(20, reputation));
  return { severity: base, occurrences: repeat, reputation: rep, total: Math.min(100, base + repeat + rep) };
}

export function severityFromScore(score: number, criticalThreshold: number): Severity {
  if (score >= criticalThreshold) return "critical";
  if (score >= 60) return "high";
  if (score >= 40) return "medium";
  return "low";
}
