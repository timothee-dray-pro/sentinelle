import { OpenAPIRegistry, OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { ingestBatchSchema } from "../domain/event.js";
import * as s from "./schemas.js";

type Method = "get" | "post" | "put" | "patch" | "delete";

export interface DocumentedRoute {
  method: Method;
  path: string;
}

/** Builds the OpenAPI 3.1 document from the same zod schemas that validate requests. */
export function buildOpenApi(version: string) {
  const registry = new OpenAPIRegistry();
  registry.registerComponent("securitySchemes", "session", { type: "apiKey", in: "cookie", name: "sentinelle.sid" });
  registry.registerComponent("securitySchemes", "agentKey", { type: "http", scheme: "bearer", description: "Clé d'agent snt_<préfixe>_<secret>" });

  const json = (schema: z.ZodType, description: string) => ({ description, content: { "application/json": { schema } } });
  const error = (description: string) => json(s.errorSchema, description);
  const session = [{ session: [] }];
  const csrf = z.object({ "x-requested-with": z.literal("sentinelle") });
  const id = z.object({ id: z.string() });

  type PathConfig = Parameters<OpenAPIRegistry["registerPath"]>[0];
  const add = (config: PathConfig) => {
    const operationId =
      config.method +
      config.path
        .split("/")
        .filter((part) => part && part !== "api")
        .map((part) => (part.startsWith("{") ? "ById" : part.replace(/-(\w)/g, (_m, c: string) => c.toUpperCase())))
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join("");
    const responses = { ...config.responses };
    const secured = config.security?.some((scheme) => "session" in scheme || "agentKey" in scheme) ?? false;
    if (secured && !responses[401]) responses[401] = error("Non authentifié");
    registry.registerPath({ operationId, security: [], ...config, responses });
  };

  add({ method: "get", path: "/health", tags: ["Supervision"], summary: "Vivacité du processus", responses: { 200: json(z.object({ status: z.string() }), "OK") } });
  add({ method: "get", path: "/ready", tags: ["Supervision"], summary: "Disponibilité (PostgreSQL et MongoDB joignables)", responses: { 200: json(z.object({ status: z.string() }), "Prêt"), 503: json(z.object({ status: z.string() }), "Indisponible") } });
  add({ method: "get", path: "/metrics", tags: ["Supervision"], summary: "Métriques Prometheus", responses: { 200: { description: "Format texte Prometheus", content: { "text/plain": { schema: z.string() } } } } });

  add({
    method: "post", path: "/api/events", tags: ["Ingestion"], summary: "Ingestion d'un lot d'événements par l'agent",
    security: [{ agentKey: [] }], request: { body: { content: { "application/json": { schema: ingestBatchSchema } } } },
    responses: { 202: json(z.object({ accepted: z.number(), duplicates: z.number() }), "Lot accepté"), 400: error("Événement invalide"), 401: error("Clé absente, invalide ou révoquée"), 429: error("Limite de débit atteinte") },
  });

  add({ method: "post", path: "/api/auth/login", tags: ["Authentification"], summary: "Ouverture de session", request: { headers: csrf, body: { content: { "application/json": { schema: s.loginSchema } } } }, responses: { 200: json(z.object({ user: s.sessionUserSchema }), "Session ouverte (cookie httpOnly)"), 401: error("Identifiants invalides"), 429: error("Trop de tentatives") } });
  add({ method: "post", path: "/api/auth/logout", tags: ["Authentification"], summary: "Fermeture de session", security: session, request: { headers: csrf }, responses: { 204: { description: "Session fermée" } } });
  add({ method: "get", path: "/api/auth/me", tags: ["Authentification"], summary: "Utilisateur connecté", security: session, responses: { 200: json(z.object({ user: s.sessionUserSchema }), "Utilisateur"), 401: error("Non authentifié") } });
  add({ method: "get", path: "/api/auth/check", tags: ["Authentification"], summary: "Contrôle de rôle pour le relais nginx", security: session, request: { query: z.object({ role: z.enum(["reader", "analyst", "admin"]).optional() }) }, responses: { 204: { description: "Autorisé" }, 401: { description: "Non authentifié" }, 403: { description: "Rôle insuffisant" } } });

  add({ method: "get", path: "/api/alerts", tags: ["Alertes"], summary: "Liste paginée et filtrable des alertes", security: session, request: { query: s.alertQuerySchema }, responses: { 200: json(s.pageOf(s.alertSchema, "AlertPage"), "Page d'alertes"), 400: error("Filtre invalide"), 401: error("Non authentifié") } });
  add({ method: "get", path: "/api/alerts/{id}", tags: ["Alertes"], summary: "Détail d'une alerte avec ses événements sources", security: session, request: { params: id }, responses: { 200: json(z.object({ alert: s.alertSchema, events: z.array(s.storedEventSchema), incident: s.incidentSchema.nullable(), rule: z.record(z.string(), z.unknown()).nullable() }), "Alerte"), 404: error("Introuvable") } });

  add({ method: "get", path: "/api/incidents", tags: ["Incidents"], summary: "Liste des incidents", security: session, request: { query: s.incidentQuerySchema }, responses: { 200: json(s.pageOf(s.incidentSchema, "IncidentPage"), "Page d'incidents") } });
  add({ method: "get", path: "/api/incidents/{id}", tags: ["Incidents"], summary: "Incident et alertes regroupées", security: session, request: { params: id }, responses: { 200: json(z.object({ incident: s.incidentSchema, alerts: z.array(s.alertSchema) }), "Incident"), 404: error("Introuvable") } });
  add({ method: "patch", path: "/api/incidents/{id}", tags: ["Incidents"], summary: "Changement de statut (analyste ou admin, tracé dans l'audit)", security: session, request: { params: id, headers: csrf, body: { content: { "application/json": { schema: s.incidentPatchSchema } } } }, responses: { 200: json(s.incidentSchema, "Incident mis à jour"), 403: error("Rôle insuffisant"), 404: error("Introuvable") } });

  add({ method: "get", path: "/api/rules", tags: ["Règles"], summary: "Règles actives (analyste ou admin)", security: session, responses: { 200: json(z.array(s.storedRuleSchema), "Règles") } });
  add({ method: "get", path: "/api/rules/{id}", tags: ["Règles"], summary: "Une règle", security: session, request: { params: id }, responses: { 200: json(s.storedRuleSchema, "Règle"), 404: error("Introuvable") } });
  add({ method: "put", path: "/api/rules/{id}", tags: ["Règles"], summary: "Modification d'une règle (admin, validée par schéma, tracée)", security: session, request: { params: id, headers: csrf, body: { content: { "application/json": { schema: s.ruleSourceSchema } } } }, responses: { 200: json(s.storedRuleSchema, "Règle mise à jour"), 400: error("YAML ou schéma invalide"), 403: error("Rôle insuffisant") } });
  add({ method: "post", path: "/api/rules/validate", tags: ["Règles"], summary: "Validation d'une règle YAML (éditeur en temps réel)", security: session, request: { headers: csrf, body: { content: { "application/json": { schema: s.ruleSourceSchema } } } }, responses: { 200: json(s.ruleValidationSchema, "Résultat de validation") } });

  add({ method: "get", path: "/api/stats", tags: ["Statistiques"], summary: "Compteurs par sévérité, technique, heure et minute", security: session, responses: { 200: json(s.statsSchema, "Statistiques") } });

  add({ method: "get", path: "/api/admin/users", tags: ["Administration"], summary: "Utilisateurs", security: session, responses: { 200: json(z.array(s.userSchema), "Utilisateurs"), 403: error("Admin requis") } });
  add({ method: "post", path: "/api/admin/users", tags: ["Administration"], summary: "Création d'un utilisateur", security: session, request: { headers: csrf, body: { content: { "application/json": { schema: s.userCreateSchema } } } }, responses: { 201: json(s.userSchema, "Créé"), 409: error("E-mail déjà utilisé") } });
  add({ method: "patch", path: "/api/admin/users/{id}", tags: ["Administration"], summary: "Rôle, désactivation ou mot de passe", security: session, request: { params: id, headers: csrf, body: { content: { "application/json": { schema: s.userPatchSchema } } } }, responses: { 200: json(s.userSchema, "Mis à jour"), 404: error("Introuvable") } });
  add({ method: "get", path: "/api/admin/agent-keys", tags: ["Administration"], summary: "Clés d'agent (sans secret)", security: session, responses: { 200: json(z.array(s.agentKeySchema), "Clés") } });
  add({ method: "post", path: "/api/admin/agent-keys", tags: ["Administration"], summary: "Création d'une clé d'agent (secret affiché une seule fois, stocké haché)", security: session, request: { headers: csrf, body: { content: { "application/json": { schema: s.agentKeyCreateSchema } } } }, responses: { 201: json(s.agentKeyCreatedSchema, "Clé créée") } });
  add({ method: "delete", path: "/api/admin/agent-keys/{id}", tags: ["Administration"], summary: "Révocation d'une clé d'agent", security: session, request: { params: id, headers: csrf }, responses: { 204: { description: "Révoquée" }, 404: error("Introuvable") } });
  add({ method: "get", path: "/api/admin/audit", tags: ["Administration"], summary: "Journal d'audit", security: session, request: { query: s.auditQuerySchema }, responses: { 200: json(s.pageOf(s.auditEntrySchema, "AuditPage"), "Entrées d'audit") } });

  const document = new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: "3.1.0",
    info: {
      title: "Sentinelle API",
      version,
      description: "API REST de Sentinelle (IDS léger). Le temps réel passe par Socket.IO sur /socket.io (salons feed, config, admin).",
      license: { name: "MIT", identifier: "MIT" },
    },
    servers: [{ url: "http://localhost:4000", description: "Local (127.0.0.1 uniquement)" }],
  });
  const routes: DocumentedRoute[] = Object.entries(document.paths ?? {}).flatMap(([path, item]) =>
    (["get", "post", "put", "patch", "delete"] as const).filter((m) => (item as Record<string, unknown>)[m]).map((method) => ({ method, path })),
  );
  return { document, routes };
}
