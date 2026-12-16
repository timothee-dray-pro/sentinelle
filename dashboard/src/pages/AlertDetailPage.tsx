import { Link, useParams } from "react-router";
import { useAlert } from "../api/hooks";
import type { ScoreBreakdown } from "../api/types";
import { ExternalIcon } from "../components/icons";
import { ErrorMessage, PageHeader, ScoreMeter, ScrollArea, SeverityBadge, Spinner, StatusBadge } from "../components/ui";
import { formatDateTime, formatDuration } from "../lib/format";
import { mitreUrl, techniqueName } from "../lib/labels";

const scoreParts: { key: keyof Omit<ScoreBreakdown, "total">; label: string; help: string; color: string }[] = [
  { key: "severity", label: "Sévérité de la règle", help: "Base fixée par la sévérité déclarée dans la règle", color: "bg-teal-700 dark:bg-teal-500" },
  { key: "occurrences", label: "Volume", help: "Bonus logarithmique selon le nombre de déclenchements (15 max.)", color: "bg-amber-600 dark:bg-amber-400" },
  { key: "reputation", label: "Réputation de l'IP", help: "Alertes et règles distinctes déjà vues pour cette IP sur 24 h (20 max.)", color: "bg-red-700 dark:bg-red-400" },
];

function ScoreDetails({ breakdown }: { breakdown: ScoreBreakdown }) {
  return (
    <section className="card p-4" aria-labelledby="score-title">
      <h2 id="score-title" className="mb-3 font-semibold">
        Score détaillé : {breakdown.total} / 100
      </h2>
      <div aria-hidden="true" className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-panel-2">
        {scoreParts.map((part) =>
          breakdown[part.key] > 0 ? <span key={part.key} className={`h-full ${part.color}`} style={{ width: `${breakdown[part.key]}%` }} /> : null,
        )}
      </div>
      <table className="mt-3 w-full text-sm">
        <caption className="sr-only">Composantes du score</caption>
        <tbody>
          {scoreParts.map((part) => (
            <tr key={part.key} className="border-t border-line first:border-t-0">
              <th scope="row" className="py-2 pr-3 text-left font-normal">
                <span className="flex items-center gap-2">
                  <span aria-hidden="true" className={`size-2.5 rounded-sm ${part.color}`} />
                  <span>
                    {part.label}
                    <span className="block text-xs text-muted">{part.help}</span>
                  </span>
                </span>
              </th>
              <td className="py-2 text-right font-mono tabular-nums">+{breakdown[part.key]}</td>
            </tr>
          ))}
          <tr className="border-t border-line font-semibold">
            <th scope="row" className="py-2 text-left">
              Total (plafonné à 100)
            </th>
            <td className="py-2 text-right font-mono tabular-nums">{breakdown.total}</td>
          </tr>
        </tbody>
      </table>
    </section>
  );
}

export function AlertDetailPage() {
  const { id = "" } = useParams();
  const query = useAlert(id);
  if (query.isPending) return <Spinner />;
  if (query.isError) return <ErrorMessage error={query.error} />;
  const { alert, events, incident, rule } = query.data;

  return (
    <>
      <nav aria-label="Fil d'Ariane" className="mb-2 text-sm text-muted">
        <Link to="/incidents" className="underline underline-offset-4">
          Incidents
        </Link>
        {incident && (
          <>
            {" / "}
            <Link to={`/incidents/${incident.id}`} className="underline underline-offset-4">
              {incident.key}
            </Link>
          </>
        )}
        {" / "}
        <span className="text-ink">Alerte</span>
      </nav>
      <PageHeader
        title={alert.ruleTitle}
        description={`Déclenchée le ${formatDateTime(alert.triggeredAt)} · règle ${alert.ruleId}${rule ? ` (version ${rule.version})` : ""}`}
        actions={
          <div className="flex items-center gap-3">
            <SeverityBadge severity={alert.severity} />
            <ScoreMeter score={alert.score} />
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-4" aria-labelledby="context-title">
          <h2 id="context-title" className="mb-3 font-semibold">
            Contexte
          </h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted">Technique MITRE</dt>
            <dd>
              <a
                href={mitreUrl(alert.technique)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-accent underline underline-offset-4"
              >
                {alert.technique} · {techniqueName[alert.technique] ?? "ATT&CK"}
                <ExternalIcon />
                <span className="sr-only">(ouvre la matrice MITRE ATT&CK dans un nouvel onglet)</span>
              </a>
            </dd>
            <dt className="text-muted">Adresse IP</dt>
            <dd className="font-mono">{alert.ip ?? "—"}</dd>
            <dt className="text-muted">Compte</dt>
            <dd className="font-mono">{alert.user ?? "—"}</dd>
            <dt className="text-muted">Hôte</dt>
            <dd className="font-mono">{alert.host ?? "—"}</dd>
            <dt className="text-muted">Regroupement</dt>
            <dd>
              par <span className="font-mono">{alert.groupBy}</span> = <span className="font-mono">{alert.groupKey}</span>
            </dd>
            <dt className="text-muted">Période</dt>
            <dd>
              {formatDateTime(alert.firstSeen)} → {formatDateTime(alert.lastSeen)} ({formatDuration(alert.firstSeen, alert.lastSeen)})
            </dd>
            <dt className="text-muted">Déclenchements</dt>
            <dd>{alert.occurrences}</dd>
            {incident && (
              <>
                <dt className="text-muted">Incident</dt>
                <dd className="flex flex-wrap items-center gap-2">
                  <Link to={`/incidents/${incident.id}`} className="font-medium text-accent underline underline-offset-4">
                    {incident.title}
                  </Link>
                  <StatusBadge status={incident.status} />
                </dd>
              </>
            )}
          </dl>
          {rule && (
            <div className="mt-4 border-t border-line pt-4 text-sm">
              <h3 className="font-semibold">Règle déclenchée</h3>
              {rule.description && <p className="mt-1 text-muted">{rule.description}</p>}
              <p className="mt-2 font-mono text-xs">
                type {rule.condition.type}
                {rule.threshold !== undefined && ` · seuil ${rule.threshold}`}
                {rule.window !== undefined && ` · fenêtre ${rule.window} s`}
                {rule.cooldown !== undefined && ` · cooldown ${rule.cooldown} s`}
              </p>
            </div>
          )}
        </section>
        <ScoreDetails breakdown={alert.scoreBreakdown} />
      </div>

      <section className="card mt-6 overflow-hidden" aria-labelledby="events-title">
        <h2 id="events-title" className="border-b border-line px-4 py-3 font-semibold">
          Événements sources ({events.length}
          {alert.eventCount > events.length ? ` sur ${alert.eventCount}, les plus anciens ont pu expirer` : ""})
        </h2>
        <ScrollArea label="Tableau des événements sources">
          <table className="w-full min-w-[48rem]">
            <caption className="sr-only">Événements normalisés à l'origine de l'alerte</caption>
            <thead className="bg-panel-2">
              <tr>
                <th scope="col" className="table-head">Horodatage</th>
                <th scope="col" className="table-head">Source</th>
                <th scope="col" className="table-head">Action</th>
                <th scope="col" className="table-head">Statut</th>
                <th scope="col" className="table-head">Compte</th>
                <th scope="col" className="table-head">Ligne brute</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id} className="border-t border-line">
                  <td className="table-cell font-mono text-xs whitespace-nowrap">{formatDateTime(event.timestamp)}</td>
                  <td className="table-cell font-mono text-xs whitespace-nowrap">
                    {event.source}@{event.host}
                  </td>
                  <td className="table-cell font-mono text-xs">{event.action}</td>
                  <td className="table-cell font-mono text-xs">{event.status}</td>
                  <td className="table-cell font-mono text-xs">{event.user ?? "—"}</td>
                  <td className="table-cell">
                    {/* Rendered as text: React escapes it, log content is never interpreted as HTML. */}
                    <code className="block max-w-[40rem] font-mono text-xs break-all whitespace-pre-wrap">{event.raw}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollArea>
      </section>
    </>
  );
}
