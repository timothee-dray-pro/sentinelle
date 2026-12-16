import type { IncidentStatus, Role, Severity } from "../api/types";

export const severityLabel: Record<Severity, string> = {
  low: "Faible",
  medium: "Moyenne",
  high: "Élevée",
  critical: "Critique",
};

export const statusLabel: Record<IncidentStatus, string> = {
  open: "Ouvert",
  in_progress: "En cours",
  false_positive: "Faux positif",
  resolved: "Résolu",
};

export const roleLabel: Record<Role, string> = {
  reader: "Lecteur",
  analyst: "Analyste",
  admin: "Administrateur",
};

export const roleRank: Record<Role, number> = { reader: 0, analyst: 1, admin: 2 };

export function hasRole(role: Role | undefined, wanted: Role): boolean {
  return role !== undefined && roleRank[role] >= roleRank[wanted];
}

export const auditActionLabel: Record<string, string> = {
  "incident.status_changed": "Statut d'incident modifié",
  "rule.updated": "Règle modifiée",
  "user.created": "Utilisateur créé",
  "user.updated": "Utilisateur modifié",
  "agent_key.created": "Clé d'agent créée",
  "agent_key.revoked": "Clé d'agent révoquée",
};

/** MITRE ATT&CK link: T1110.003 -> https://attack.mitre.org/techniques/T1110/003/ */
export function mitreUrl(technique: string): string {
  const [base, sub] = technique.split(".");
  return `https://attack.mitre.org/techniques/${base ?? technique}/${sub ? `${sub}/` : ""}`;
}

export const techniqueName: Record<string, string> = {
  T1110: "Brute Force",
  "T1110.003": "Password Spraying",
  "T1595.003": "Wordlist Scanning",
  T1190: "Exploit Public-Facing Application",
  T1083: "File and Directory Discovery",
  T1078: "Valid Accounts",
  T1090: "Proxy",
};
