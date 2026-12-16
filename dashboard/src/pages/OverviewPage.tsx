import { Link } from "react-router";
import { useAlerts, useIncidents, useStats } from "../api/hooks";
import { severities } from "../api/types";
import { EventsChart } from "../components/EventsChart";
import { LiveFeed } from "../components/LiveFeed";
import { EmptyState, ErrorMessage, PageHeader, ScoreMeter, SeverityBadge, Spinner, StatusBadge } from "../components/ui";
import { formatNumber, formatRelative } from "../lib/format";
import { severityLabel, techniqueName } from "../lib/labels";
import { useRealtime } from "../realtime/realtime";

function Kpi({ label, value, hint, tone = "default" }: { label: string; value: number; hint: string; tone?: "default" | "danger" }) {
  return (
    <div className="card p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className={`mt-1 text-3xl font-semibold tabular-nums ${tone === "danger" && value > 0 ? "text-red-700 dark:text-red-300" : ""}`}>{formatNumber(value)}</p>
      <p className="mt-1 text-xs text-muted">{hint}</p>
    </div>
  );
}

export function OverviewPage() {
  const stats = useStats();
  const alerts = useAlerts({ limit: 15 });
  const incidents = useIncidents({ status: "open,in_progress", limit: 5 });
  const { feed } = useRealtime();

  if (stats.isPending) return <Spinner />;
  if (stats.isError) return <ErrorMessage error={stats.error} />;
  const { totals, bySeverity, byTechnique, eventsPerMinute } = stats.data;
  const maxSeverity = Math.max(1, ...severities.map((s) => bySeverity[s]));

  return (
    <>
      <PageHeader title="Vue d'ensemble" description="Activité des dernières 24 heures, mise à jour en direct." />
      <section aria-label="Compteurs" className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Événements analysés" value={totals.events24h} hint="sur 24 heures" />
        <Kpi label="Alertes émises" value={totals.alerts24h} hint="sur 24 heures" />
        <Kpi label="Incidents ouverts" value={totals.openIncidents} hint="ouverts ou en cours" />
        <Kpi label="Incidents critiques" value={totals.criticalIncidents} hint="score ≥ seuil critique" tone="danger" />
      </section>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section className="card p-4" aria-labelledby="chart-title">
          <h2 id="chart-title" className="mb-3 font-semibold">
            Événements par minute
          </h2>
          <EventsChart data={eventsPerMinute} />
        </section>

        <section className="card p-4" aria-labelledby="severity-title">
          <h2 id="severity-title" className="mb-3 font-semibold">
            Alertes par sévérité
          </h2>
          <ul className="space-y-3">
            {[...severities].reverse().map((severity) => (
              <li key={severity} className="grid grid-cols-[6.5rem_1fr_3rem] items-center gap-3 text-sm">
                <SeverityBadge severity={severity} />
                <span aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-panel-2">
                  <span className="block h-full rounded-full bg-muted" style={{ width: `${(bySeverity[severity] / maxSeverity) * 100}%` }} />
                </span>
                <span className="text-right tabular-nums">
                  <span className="sr-only">{severityLabel[severity]} : </span>
                  {formatNumber(bySeverity[severity])}
                </span>
              </li>
            ))}
          </ul>
          <h3 className="mt-6 mb-2 text-sm font-semibold">Techniques MITRE ATT&CK observées</h3>
          {byTechnique.length === 0 ? (
            <p className="text-sm text-muted">Aucune technique détectée.</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {byTechnique.map(({ technique, count }) => (
                <li key={technique} className="flex justify-between gap-2 py-1.5">
                  <span>
                    <span className="font-mono">{technique}</span> <span className="text-muted">{techniqueName[technique] ?? ""}</span>
                  </span>
                  <span className="tabular-nums">{formatNumber(count)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section className="card overflow-hidden" aria-labelledby="feed-title">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 id="feed-title" className="font-semibold">
              Flux d'alertes en direct
            </h2>
            <span className="text-xs text-muted">{feed.length > 0 ? `${feed.length} message(s) reçu(s)` : "en attente"}</span>
          </div>
          {alerts.isError ? <ErrorMessage error={alerts.error} /> : <LiveFeed feed={feed} fetched={alerts.data?.items ?? []} />}
        </section>

        <section className="card overflow-hidden" aria-labelledby="incidents-title">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 id="incidents-title" className="font-semibold">
              Incidents à traiter
            </h2>
            <Link to="/incidents" className="text-sm font-medium text-accent underline-offset-4 hover:underline">
              Tout voir
            </Link>
          </div>
          {incidents.data && incidents.data.items.length === 0 && <EmptyState>Aucun incident ouvert.</EmptyState>}
          <ul className="divide-y divide-line" data-testid="open-incidents">
            {incidents.data?.items.map((incident) => (
              <li key={incident.id}>
                <Link to={`/incidents/${incident.id}`} className="block px-4 py-3 hover:bg-panel-2">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{incident.title}</span>
                    <ScoreMeter score={incident.score} />
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                    <StatusBadge status={incident.status} />
                    {incident.alertCount} alerte{incident.alertCount > 1 ? "s" : ""} · {incident.techniques.join(", ")} · {formatRelative(incident.lastSeen)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
