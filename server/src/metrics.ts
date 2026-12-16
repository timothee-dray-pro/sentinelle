import { Counter, Histogram, Registry, collectDefaultMetrics } from "prom-client";

export interface Metrics {
  registry: Registry;
  eventsReceived: Counter<"source">;
  eventsDuplicated: Counter;
  alertsEmitted: Counter<"rule" | "severity">;
  ingestionLatency: Histogram;
  httpRequests: Counter<"method" | "route" | "status">;
  httpErrors: Counter<"route" | "status">;
}

export function createMetrics({ defaults = false }: { defaults?: boolean } = {}): Metrics {
  const registry = new Registry();
  if (defaults) collectDefaultMetrics({ register: registry, prefix: "sentinelle_" });
  return {
    registry,
    eventsReceived: new Counter({ name: "sentinelle_events_received_total", help: "Événements reçus", labelNames: ["source"], registers: [registry] }),
    eventsDuplicated: new Counter({ name: "sentinelle_events_duplicated_total", help: "Événements déjà reçus (ignorés)", registers: [registry] }),
    alertsEmitted: new Counter({ name: "sentinelle_alerts_emitted_total", help: "Alertes émises", labelNames: ["rule", "severity"], registers: [registry] }),
    ingestionLatency: new Histogram({
      name: "sentinelle_ingestion_latency_seconds",
      help: "Durée de traitement d'un lot, de la réception à la diffusion des alertes",
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
      registers: [registry],
    }),
    httpRequests: new Counter({ name: "sentinelle_http_requests_total", help: "Requêtes HTTP", labelNames: ["method", "route", "status"], registers: [registry] }),
    httpErrors: new Counter({ name: "sentinelle_http_errors_total", help: "Réponses HTTP en erreur (>= 400) par route", labelNames: ["route", "status"], registers: [registry] }),
  };
}
