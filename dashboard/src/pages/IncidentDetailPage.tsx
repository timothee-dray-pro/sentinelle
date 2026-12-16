import { useState, type SubmitEvent } from "react";
import { Link, useParams } from "react-router";
import { useIncident, useUpdateIncidentStatus } from "../api/hooks";
import { incidentStatuses, type IncidentStatus } from "../api/types";
import { useAuth } from "../auth/auth";
import { ErrorMessage, PageHeader, ScoreMeter, SeverityBadge, Spinner, StatusBadge } from "../components/ui";
import { formatDateTime, formatDuration } from "../lib/format";
import { hasRole, statusLabel } from "../lib/labels";

function StatusForm({ id, current }: { id: string; current: IncidentStatus }) {
  const [status, setStatus] = useState<IncidentStatus>(current);
  const [comment, setComment] = useState("");
  const mutation = useUpdateIncidentStatus();
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    mutation.mutate({ id, status, comment: comment.trim() || undefined }, { onSuccess: () => setComment("") });
  };
  return (
    <form onSubmit={submit} className="card space-y-3 p-4" aria-labelledby="status-title">
      <h2 id="status-title" className="font-semibold">
        Changer le statut
      </h2>
      <div>
        <label htmlFor="incident-status" className="label">
          Nouveau statut
        </label>
        <select id="incident-status" className="field" value={status} onChange={(e) => setStatus(e.target.value as IncidentStatus)}>
          {incidentStatuses.map((s) => (
            <option key={s} value={s}>
              {statusLabel[s]}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="incident-comment" className="label">
          Commentaire (journal d'audit)
        </label>
        <textarea id="incident-comment" className="field min-h-20 py-2" maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
      </div>
      <button type="submit" className="btn-primary w-full" disabled={mutation.isPending || status === current}>
        {mutation.isPending ? "Enregistrement…" : "Appliquer"}
      </button>
      {mutation.isError && <ErrorMessage error={mutation.error} />}
      {mutation.isSuccess && (
        <p role="status" className="text-sm text-emerald-800 dark:text-emerald-300">
          Statut mis à jour.
        </p>
      )}
    </form>
  );
}

export function IncidentDetailPage() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const query = useIncident(id);
  if (query.isPending) return <Spinner />;
  if (query.isError) return <ErrorMessage error={query.error} />;
  const { incident, alerts } = query.data;

  return (
    <>
      <nav aria-label="Fil d'Ariane" className="mb-2 text-sm">
        <Link to="/incidents" className="text-muted underline underline-offset-4">
          Incidents
        </Link>
        <span aria-hidden="true" className="text-muted">
          {" "}
          /{" "}
        </span>
        <span>{incident.key}</span>
      </nav>
      <PageHeader
        title={incident.title}
        description={`Du ${formatDateTime(incident.firstSeen)} au ${formatDateTime(incident.lastSeen)} (${formatDuration(incident.firstSeen, incident.lastSeen)})`}
        actions={
          <div className="flex items-center gap-3">
            <SeverityBadge severity={incident.severity} />
            <StatusBadge status={incident.status} />
            <ScoreMeter score={incident.score} />
          </div>
        }
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="card overflow-hidden" aria-labelledby="alerts-title">
          <h2 id="alerts-title" className="border-b border-line px-4 py-3 font-semibold">
            {alerts.length} alerte{alerts.length > 1 ? "s" : ""} regroupée{alerts.length > 1 ? "s" : ""}
          </h2>
          <ol className="divide-y divide-line">
            {alerts.map((alert) => (
              <li key={alert.id}>
                <Link to={`/alerts/${alert.id}`} className="grid gap-1 px-4 py-3 hover:bg-panel-2 sm:grid-cols-[1fr_auto] sm:items-center">
                  <span>
                    <span className="font-medium">{alert.ruleTitle}</span>
                    <span className="ml-2 font-mono text-xs text-muted">{alert.technique}</span>
                    <span className="block text-xs text-muted">
                      {formatDateTime(alert.triggeredAt)} · {alert.eventCount} événement{alert.eventCount > 1 ? "s" : ""} · {alert.occurrences} déclenchement
                      {alert.occurrences > 1 ? "s" : ""}
                      {alert.user ? ` · compte ${alert.user}` : ""}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <SeverityBadge severity={alert.severity} />
                    <ScoreMeter score={alert.score} />
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
        <aside className="space-y-4">
          {hasRole(user?.role, "analyst") ? (
            <StatusForm key={incident.id} id={incident.id} current={incident.status} />
          ) : (
            <p className="card p-4 text-sm text-muted">Le rôle Lecteur ne permet pas de modifier le statut.</p>
          )}
          <dl className="card grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 p-4 text-sm">
            <dt className="text-muted">Clé</dt>
            <dd className="font-mono">{incident.key}</dd>
            <dt className="text-muted">Techniques</dt>
            <dd className="font-mono">{incident.techniques.join(", ")}</dd>
            <dt className="text-muted">Règles</dt>
            <dd className="font-mono">{incident.ruleIds.join(", ")}</dd>
            <dt className="text-muted">Critique</dt>
            <dd>{incident.critical ? "Oui" : "Non"}</dd>
          </dl>
        </aside>
      </div>
    </>
  );
}
