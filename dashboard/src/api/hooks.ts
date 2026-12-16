import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Query } from "./client";
import type {
  AgentKey,
  Alert,
  AlertDetail,
  AuditEntry,
  Incident,
  IncidentDetail,
  IncidentStatus,
  Page,
  Role,
  RuleValidation,
  Scenario,
  ScenarioRun,
  Stats,
  StoredRule,
  User,
} from "./types";

export const keys = {
  stats: ["stats"] as const,
  alerts: (query: Query) => ["alerts", query] as const,
  alert: (id: string) => ["alert", id] as const,
  incidents: (query: Query) => ["incidents", query] as const,
  incident: (id: string) => ["incident", id] as const,
  rules: ["rules"] as const,
  rule: (id: string) => ["rule", id] as const,
  users: ["admin", "users"] as const,
  agentKeys: ["admin", "agent-keys"] as const,
  audit: (page: number) => ["admin", "audit", page] as const,
  scenarios: ["simulator", "scenarios"] as const,
  runs: ["simulator", "runs"] as const,
};

export const useStats = () => useQuery({ queryKey: keys.stats, queryFn: () => api.get<Stats>("/api/stats"), refetchInterval: 30_000 });

export const useAlerts = (query: Query) =>
  useQuery({ queryKey: keys.alerts(query), queryFn: () => api.get<Page<Alert>>("/api/alerts", query), placeholderData: keepPreviousData });

export const useAlert = (id: string) => useQuery({ queryKey: keys.alert(id), queryFn: () => api.get<AlertDetail>(`/api/alerts/${encodeURIComponent(id)}`) });

export const useIncidents = (query: Query) =>
  useQuery({ queryKey: keys.incidents(query), queryFn: () => api.get<Page<Incident>>("/api/incidents", query), placeholderData: keepPreviousData });

export const useIncident = (id: string | null) =>
  useQuery({
    queryKey: keys.incident(id ?? ""),
    queryFn: () => api.get<IncidentDetail>(`/api/incidents/${encodeURIComponent(id ?? "")}`),
    enabled: id !== null,
  });

export function useUpdateIncidentStatus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status, comment }: { id: string; status: IncidentStatus; comment?: string }) =>
      api.patch<Incident>(`/api/incidents/${encodeURIComponent(id)}`, comment ? { status, comment } : { status }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["incidents"] }),
        client.invalidateQueries({ queryKey: ["incident"] }),
        client.invalidateQueries({ queryKey: keys.stats }),
      ]);
    },
  });
}

export const useRules = () => useQuery({ queryKey: keys.rules, queryFn: () => api.get<StoredRule[]>("/api/rules") });
export const useRule = (id: string) => useQuery({ queryKey: keys.rule(id), queryFn: () => api.get<StoredRule>(`/api/rules/${encodeURIComponent(id)}`) });
export const validateRule = (yaml: string) => api.post<RuleValidation>("/api/rules/validate", { yaml });

export function useSaveRule(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (yaml: string) => api.put<StoredRule>(`/api/rules/${encodeURIComponent(id)}`, { yaml }),
    onSuccess: async (rule) => {
      client.setQueryData(keys.rule(id), rule);
      await client.invalidateQueries({ queryKey: keys.rules });
    },
  });
}

export const useUsers = () => useQuery({ queryKey: keys.users, queryFn: () => api.get<User[]>("/api/admin/users") });
export const useAgentKeys = () => useQuery({ queryKey: keys.agentKeys, queryFn: () => api.get<AgentKey[]>("/api/admin/agent-keys") });
export const useAudit = (page: number) =>
  useQuery({ queryKey: keys.audit(page), queryFn: () => api.get<Page<AuditEntry>>("/api/admin/audit", { page, limit: 20 }), placeholderData: keepPreviousData });

function useAdminMutation<TInput, TOutput>(fn: (input: TInput) => Promise<TOutput>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["admin"] });
    },
  });
}

export const useCreateUser = () =>
  useAdminMutation((input: { email: string; displayName: string; password: string; role: Role }) => api.post<User>("/api/admin/users", input));
export const useUpdateUser = () =>
  useAdminMutation(({ id, ...patch }: { id: string; role?: Role; disabled?: boolean }) => api.patch<User>(`/api/admin/users/${encodeURIComponent(id)}`, patch));
export const useCreateAgentKey = () => useAdminMutation((name: string) => api.post<AgentKey & { key: string }>("/api/admin/agent-keys", { name }));
export const useRevokeAgentKey = () => useAdminMutation((id: string) => api.delete<undefined>(`/api/admin/agent-keys/${encodeURIComponent(id)}`));

export const useScenarios = () => useQuery({ queryKey: keys.scenarios, queryFn: () => api.get<Scenario[]>("/api/simulator/scenarios"), staleTime: Infinity });
export const useRuns = () => useQuery({ queryKey: keys.runs, queryFn: () => api.get<ScenarioRun[]>("/api/simulator/runs") });

export function useRunScenario() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, variant, attackerIp }: { id: string; variant: string; attackerIp?: string }) =>
      api.post<ScenarioRun>(`/api/simulator/scenarios/${encodeURIComponent(id)}/run`, attackerIp ? { variant, attacker_ip: attackerIp } : { variant }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: keys.runs });
    },
  });
}

export function useBenignTraffic() {
  return useMutation({ mutationFn: (minutes: number) => api.post<{ lines: number }>("/api/simulator/traffic/benign", { minutes }) });
}
